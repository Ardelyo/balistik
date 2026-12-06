import * as THREE from 'three';
import { gnd, clamp, lerp, smoothstep } from '../game/config.js';
import { Director } from './director.js';
import { NewsDesk } from './newsdesk.js';

// Camera rig with four modes + desktop & touch input + physically timed shake.
//  FREE   : walk/fly (WASD/QE or joystick), drag to look, wheel/pinch zoom
//  FOLLOW : chase the newest missile, then hold on its impact
//  TEL    : orbit the launch battery
//  TARGET : observation post near the selected target
//  PLAYER : walk as a soldier (first or third person); the body ragdolls in blasts (game/player.js)
//  CINE   : automatic director (ui/director.js): picks shots, lenses, cuts and glides by itself
//  FPV    : first-person onboard camera: rear-facing body cam during boost (like real launch
//           footage), nose cam on the warhead after separation, "signal lost" at impact

export const MODES = ['FREE', 'FOLLOW', 'FPV', 'TEL', 'TARGET', 'PLAYER', 'CINE', 'NEWS'];
const UP = new THREE.Vector3(0, 1, 0);

export class CameraRig {
    constructor(camera, dom) {
        this.cam = camera; this.dom = dom;
        this.mode = 'TEL';
        this.yaw = 2.4; this.pitch = 0.05;
        this.pos = new THREE.Vector3(-30, 6, 10);
        this.fov = 60; this.baseFov = 60;
        this.keys = {};
        this.move = new THREE.Vector2(); // joystick
        this.orbit = { yaw: 2.3, pitch: 0.12, dist: 28 };
        this.follow = { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false };
        this.shake = 0; this.shakeT = 0;
        this.lookTarget = new THREE.Vector3();
        this.tmp = new THREE.Vector3();
        this.fpv = { active: false, lost: 0, heat: 0, kind: '', missile: null };
        this.fpvS = null;
        this.fovWant = 58;
        this.nearDefault = camera.near;
        this.director = new Director();
        this.desk = new NewsDesk(this.director);
        this._bindInput();
    }

    setMode(m) {
        if (m === 'FREE' && this.mode !== 'FREE') {
            // continue from the current view
            this.pos.copy(this.cam.position);
            const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
            this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(clamp(d.y, -1, 1));
        }
        if (m !== 'PLAYER' && document.pointerLockElement) document.exitPointerLock();
        if (m === 'CINE' && this.mode !== 'CINE') this.director.reset();
        if (m === 'NEWS' && this.mode !== 'NEWS') this.desk.reset();
        if (m !== 'NEWS' && this.mode === 'NEWS') this.desk.leave(this._world);
        this.mode = m; this.follow.init = false;
        this.fpvS = null;
    }
    cycle() { this.setMode(MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]); return this.mode; }

    addShake(a) { this.shake = Math.min(2.5, this.shake + a); }

    _look(dx, dy) {
        if (this.mode === 'FREE' || this.mode === 'PLAYER') { this.yaw -= dx; this.pitch = clamp(this.pitch - dy, -1.45, 1.45); }
        else { this.orbit.yaw -= dx * 1.2; this.orbit.pitch = clamp(this.orbit.pitch + dy, -0.1, 1.35); }
    }
    _zoom(f) {
        if (this.mode === 'FREE') this.fov = clamp(this.fov * f, 15, 85);
        else this.orbit.dist = clamp(this.orbit.dist * f, 18, 900);
    }

    _bindInput() {
        const el = this.dom;
        window.addEventListener('keydown', e => { this.keys[e.code] = true; });
        window.addEventListener('keyup', e => { this.keys[e.code] = false; });
        window.addEventListener('blur', () => { this.keys = {}; });
        // mouse drag look
        let drag = null;
        el.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY }; if (this.mode === 'PLAYER' && el.requestPointerLock && !document.pointerLockElement) el.requestPointerLock(); });
        window.addEventListener('mouseup', () => { drag = null; });
        window.addEventListener('mousemove', e => {
            if (document.pointerLockElement === el && this.mode === 'PLAYER') { this._look(e.movementX * 0.0025, e.movementY * 0.0025); return; }
            if (!drag) return;
            this._look((e.clientX - drag.x) * 0.0032, (e.clientY - drag.y) * 0.0032);
            drag = { x: e.clientX, y: e.clientY };
        });
        el.addEventListener('wheel', e => { e.preventDefault(); this._zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });

        // touch: joystick (left), look (right), pinch (two fingers)
        const touches = new Map();
        let pinch = null;
        this.joy = { id: null, ox: 0, oy: 0, el: document.getElementById('joy'), knob: document.getElementById('joy-knob') };
        el.addEventListener('touchstart', e => {
            e.preventDefault();
            for (const t of e.changedTouches) {
                const left = t.clientX < window.innerWidth * 0.42 && (this.mode === 'FREE' || this.mode === 'PLAYER');
                if (left && this.joy.id === null) {
                    this.joy.id = t.identifier; this.joy.ox = t.clientX; this.joy.oy = t.clientY;
                    if (this.joy.el) { this.joy.el.style.display = 'block'; this.joy.el.style.left = (t.clientX - 60) + 'px'; this.joy.el.style.top = (t.clientY - 60) + 'px'; }
                } else touches.set(t.identifier, { x: t.clientX, y: t.clientY });
            }
            if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
        }, { passive: false });
        el.addEventListener('touchmove', e => {
            e.preventDefault();
            for (const t of e.changedTouches) {
                if (t.identifier === this.joy.id) {
                    const dx = t.clientX - this.joy.ox, dy = t.clientY - this.joy.oy;
                    const l = Math.min(1, Math.hypot(dx, dy) / 55), a = Math.atan2(dy, dx);
                    this.move.set(Math.cos(a) * l, -Math.sin(a) * l);
                    if (this.joy.knob) this.joy.knob.style.transform = `translate(${Math.cos(a) * l * 40}px, ${Math.sin(a) * l * 40}px)`;
                } else if (touches.has(t.identifier)) {
                    const p = touches.get(t.identifier);
                    if (touches.size === 1) this._look((t.clientX - p.x) * 0.005, (t.clientY - p.y) * 0.005);
                    p.x = t.clientX; p.y = t.clientY;
                }
            }
            if (touches.size === 2 && pinch) {
                const [a, b] = [...touches.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
                this._zoom(pinch / d); pinch = d;
            }
        }, { passive: false });
        const end = e => {
            for (const t of e.changedTouches) {
                if (t.identifier === this.joy.id) {
                    this.joy.id = null; this.move.set(0, 0);
                    if (this.joy.el) this.joy.el.style.display = 'none';
                    if (this.joy.knob) this.joy.knob.style.transform = '';
                }
                touches.delete(t.identifier);
            }
            if (touches.size < 2) pinch = null;
        };
        el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    }

    update(dt, t, world) {
        const cam = this.cam; this._world = world;
        let look = null;
        this.fovWant = this.mode === 'FREE' ? this.fov : this.mode === 'PLAYER' ? 74 : (this.mode === 'FOLLOW' ? 58 : 50);
        this.fpv.active = this.mode === 'FPV';
        if (this.mode !== 'FPV') { cam.up.copy(UP); cam.near = this.mode === 'PLAYER' ? 0.1 : (this.mode === 'CINE' && this.director.out.near) ? this.director.out.near : (this.mode === 'NEWS' && this.desk.out.near) ? this.desk.out.near : this.nearDefault; this.fpv.lost = 0; this.fpv.heat = 0; }
        if (this.mode === 'CINE') {
            this.director.update(dt, t, world, cam);
            this.fovWant = this.director.out.fov;
        } else if (this.mode === 'NEWS') {
            this.desk.update(dt, t, world, cam);
            this.fovWant = this.desk.out.fov;
        } else if (this.mode === 'FPV') {
            this._fpvUpdate(dt, t, world);
        } else if (this.mode === 'FREE') {
            const sp = (this.keys.ShiftLeft || this.keys.ShiftRight) ? 60 : 16;
            const fwd = this.tmp.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
            const rgt = new THREE.Vector3(-fwd.z, 0, fwd.x);
            let mx = this.move.x, my = this.move.y;
            if (this.keys.KeyW || this.keys.ArrowUp) my += 1;
            if (this.keys.KeyS || this.keys.ArrowDown) my -= 1;
            if (this.keys.KeyA || this.keys.ArrowLeft) mx -= 1;
            if (this.keys.KeyD || this.keys.ArrowRight) mx += 1;
            this.pos.addScaledVector(fwd, my * sp * dt).addScaledVector(rgt, mx * sp * dt);
            if (this.keys.KeyE) this.pos.y += sp * dt;
            if (this.keys.KeyQ) this.pos.y -= sp * dt;
            const gy = gnd(this.pos.x, this.pos.z) + 1.8;
            if (this.pos.y < gy) this.pos.y = gy;
            cam.position.copy(this.pos);
            cam.rotation.order = 'YXZ'; cam.rotation.set(this.pitch, this.yaw, 0);
        } else if (this.mode === 'PLAYER' && world.player) {
            world.player.applyCamera(cam, dt, this);
        } else if (this.mode === 'TEL' || this.mode === 'TARGET') {
            const center = this.mode === 'TEL' ? world.batteryCenter : (world.target || world.batteryCenter);
            if (this.mode === 'TEL') this.orbit.yaw += dt * 0.025;
            const o = this.orbit;
            const dist = this.mode === 'TARGET' ? Math.max(o.dist, 160) : o.dist;
            const p = this.tmp.set(center.x + Math.sin(o.yaw) * Math.cos(o.pitch) * dist, 0, center.z + Math.cos(o.yaw) * Math.cos(o.pitch) * dist);
            p.y = Math.max(gnd(p.x, p.z) + 2, center.y + Math.sin(o.pitch) * dist + 3);
            cam.position.lerp(p, 1 - Math.exp(-dt * 4));
            look = this.lookTarget.lerp(new THREE.Vector3(center.x, center.y + (this.mode === 'TEL' ? 6 : 10), center.z), 1 - Math.exp(-dt * 4));
        } else if (this.mode === 'FOLLOW') {
            const m = world.trackMissile;
            const F = this.follow;
            const agl = m ? m.pos.y - gnd(m.pos.x, m.pos.z) : 0;
            if (m && (m.phase === 'REENTRY' || m.phase === 'TERMINAL') && agl < 560) {
                // ground observer near the target: watch the warhead streak in and impact
                if (!F.ground) {
                    const h = new THREE.Vector3(m.vel.x, 0, m.vel.z).normalize();
                    const side = new THREE.Vector3(-h.z, 0, h.x);
                    F.ground = m.target.clone().addScaledVector(side, 230).addScaledVector(h, -90);
                    F.ground.y = gnd(F.ground.x, F.ground.z) + 16;
                    // hard cut to the observer (a swoop from altitude would show the map edge)
                    F.pos.copy(F.ground);
                    F.look.copy(this._observerLook(F.ground, m));
                }
                F.off = null;
                F.pos.lerp(F.ground, 1 - Math.exp(-dt * 2.5));
                F.look.lerp(this._observerLook(F.pos, m), 1 - Math.exp(-dt * 4));
                this.fovWant = 64;
            } else if (m && (m.phase === 'IGNITION' || (m.phase === 'BOOST' && agl < 220))) {
                // launch: low camera beside the pad looking up at the rising missile
                if (!F.pad) {
                    // fixed observation point behind the battery, clear of the exhaust clouds
                    const c = world.batteryCenter;
                    F.pad = new THREE.Vector3(c.x - 40, 0, c.z + 130); F.pad.y = gnd(F.pad.x, F.pad.z) + 3.0;
                }
                if (!F.init) { F.pos.copy(F.pad); F.look.copy(m.pos); F.init = true; }
                F.off = null;
                F.pos.lerp(F.pad, 1 - Math.exp(-dt * 3));
                F.look.lerp(m.pos.clone().add(new THREE.Vector3(0, 6, 0)), 1 - Math.exp(-dt * 5));
            } else if (m) {
                F.ground = null;
                const v = m.vel.lengthSq() > 1 ? m.vel.clone().normalize() : m.dir.clone();
                const side = new THREE.Vector3(-v.z, 0, v.x);
                if (side.lengthSq() < 1e-4) side.set(1, 0, 0); else side.normalize();
                // Smooth a missile-relative offset (not an absolute position) so the camera keeps
                // pace with a 300+ m/s vehicle and stays beside the trail instead of inside it.
                const boost = m.phase === 'BOOST';
                const h = this.tmp.copy(m.target).sub(m.pos).setY(0);
                if (h.lengthSq() < 1) h.set(v.x, 0, v.z);
                h.normalize();
                const wantOff = new THREE.Vector3();
                let lookAt;
                if (boost) {
                    // beside the climbing missile, framed against the sky
                    wantOff.addScaledVector(v, -20).addScaledVector(side, 46); wantOff.y += 5;
                    lookAt = m.pos.clone().addScaledVector(v, 8);
                } else {
                    // midcourse / re-entry: behind and above the warhead, looking down the
                    // trajectory so the moonlit ground and the horizon glow stay in frame
                    // (an unlit warhead against black sky reads as a black screen)
                    const re = m.phase === 'REENTRY' || m.phase === 'TERMINAL';
                    wantOff.addScaledVector(h, -34).addScaledVector(side, re ? 26 : 14); wantOff.y += 12;
                    lookAt = m.pos.clone().addScaledVector(h, 60); lookAt.y -= 25;
                }
                if (!F.init || !F.off) { F.off = cam.position.clone().sub(m.pos); F.look.copy(lookAt); F.init = true; }
                F.off.lerp(wantOff, 1 - Math.exp(-dt * 1.4));
                F.pos.copy(m.pos).add(F.off);
                const gy = gnd(F.pos.x, F.pos.z) + 3; if (F.pos.y < gy) F.pos.y = gy;
                F.look.lerp(lookAt, 1 - Math.exp(-dt * 4));
                F.lastImpact = null;
            } else if (world.lastImpact && t - world.lastImpact.t < 9) {
                F.off = null;
                const c = world.lastImpact.p;
                const a = t * 0.12;
                const want = new THREE.Vector3(c.x + Math.sin(a) * 210, 0, c.z + Math.cos(a) * 210);
                want.y = Math.max(gnd(want.x, want.z) + 4, c.y + 40);
                F.pos.lerp(want, 1 - Math.exp(-dt * 1.5));
                F.look.lerp(new THREE.Vector3(c.x, c.y + 18, c.z), 1 - Math.exp(-dt * 2));
            } else {
                F.pos.lerp(world.batteryCenter.clone().add(new THREE.Vector3(-40, 14, 50)), 1 - Math.exp(-dt * 1.5));
                F.look.lerp(world.batteryCenter.clone().add(new THREE.Vector3(0, 8, 0)), 1 - Math.exp(-dt * 2));
            }
            cam.position.copy(F.pos);
            look = F.look;
        }
        if (look) cam.lookAt(look);

        // shake (from shock arrival); FOV kick
        this.shake *= Math.exp(-dt * 3.2);
        if (this.shake > 0.01) {
            this.shakeT += dt;
            const s = this.shake;
            cam.rotation.x += (Math.sin(this.shakeT * 71) + Math.sin(this.shakeT * 37)) * 0.006 * s;
            cam.rotation.y += (Math.sin(this.shakeT * 53) + Math.sin(this.shakeT * 29)) * 0.006 * s;
            cam.position.y += Math.sin(this.shakeT * 90) * 0.06 * s;
        }
        // the director owns its lens (a cut changes focal length at once)
        cam.fov = (this.mode === 'CINE' || this.mode === 'NEWS') ? this.fovWant : lerp(cam.fov, this.fovWant, 1 - Math.exp(-dt * 6));
        cam.updateProjectionMatrix();
    }

    // Ground-observer framing: horizon and target always in the lower part of the frame (a
    // view of only night sky reads as a black screen), the incoming warhead entering from above.
    _observerLook(from, m) {
        const toT = new THREE.Vector3().subVectors(m.target, from), toR = new THREE.Vector3().subVectors(m.pos, from);
        const yawT = Math.atan2(toT.x, toT.z), yawR = Math.atan2(toR.x, toR.z);
        let dy = yawR - yawT; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const yaw = yawT + clamp(dy * 0.5, -0.45, 0.45);
        const pT = Math.atan2(toT.y, Math.hypot(toT.x, toT.z));
        const pR = Math.atan2(toR.y, Math.hypot(toR.x, toR.z));
        const pitch = clamp(pR - 0.34, pT + 0.06, 0.34);
        const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
        return d.multiplyScalar(200).add(from);
    }

    // ---------------------------------------------------------------- FPV
    _fpvUpdate(dt, t, world) {
        const cam = this.cam;
        const S = this.fpvS || (this.fpvS = { m: null, lostT: -1, vib: new THREE.Vector3() });
        const fp = this.fpv;
        cam.near = 0.25;
        // lose the feed when the vehicle we ride is destroyed; hold the static, then hop to the
        // next missile still in the air (or back to the pad)
        if (S.m && !S.m.alive && S.lostT < 0) S.lostT = t;
        if (S.lostT >= 0) {
            const k = (t - S.lostT) / 1.6;
            fp.lost = k < 1 ? 1 : 0;
            if (k < 1) { fp.heat *= Math.exp(-dt * 4); return; }
            S.m = null; S.lostT = -1;
        }
        fp.lost = 0;
        if (!S.m) S.m = world.trackMissile || (world.missiles || []).find(x => x.alive) || null;
        const m = S.m;
        fp.missile = m;
        const vibK = m ? (m.thrusting ? 1 : 0.15 + Math.min(1, m.heat || 0) * 1.2) : 0;
        S.vib.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.0035 * vibK);

        if (m && (m.phase === 'IGNITION' || m.phase === 'BOOST' || m.phase === 'COAST' || m.model.booster.parent === m.model.root)) {
            // rear-facing body camera near the top of the airframe: the body runs along the
            // bottom of the frame, the plume and the shrinking ground behind it
            const q = m.model.root.quaternion;
            const out = this.tmp.set(1, 0, 0).applyQuaternion(q).normalize();
            const p = m.pos.clone().addScaledVector(m.dir, m.spec.camY).addScaledVector(out, m.spec.r + 0.71);
            cam.position.copy(p);
            cam.up.copy(out);
            // aim slightly outboard so the airframe sits along the bottom of the frame
            cam.lookAt(m.pos.clone().addScaledVector(m.dir, -60).addScaledVector(out, 9));
            fp.kind = 'BODY'; this.fovWant = 78;
            fp.heat = 0;
        } else if (m) {
            // nose camera on the re-entry vehicle, looking along the velocity
            const f = m.vel.lengthSq() > 1 ? m.vel.clone().normalize() : m.dir.clone();
            const p = m.pos.clone().addScaledVector(m.dir, m.spec.noseCam);
            cam.position.copy(p);
            // in a near-vertical dive "up" is ill-defined: blend continuously toward the
            // horizontal heading to the target instead of switching (no sudden roll flip),
            // and let the camera roll slowly with the RV's spin-stabilised body
            const hd = new THREE.Vector3().subVectors(m.target, m.pos).setY(0);
            if (hd.lengthSq() < 1) hd.copy(S.upSm || UP).setY(0);
            if (hd.lengthSq() < 1e-6) hd.set(0, 0, -1);
            hd.normalize();
            const w = smoothstep(0.75, 0.97, Math.abs(f.y));
            const upW = new THREE.Vector3().copy(UP).multiplyScalar(1 - w).addScaledVector(hd, w).normalize();
            if (!S.upSm) S.upSm = upW.clone();
            S.upSm.lerp(upW, 1 - Math.exp(-dt * 5)).normalize();
            cam.up.copy(S.upSm);
            cam.lookAt(p.clone().addScaledVector(f, 100));
            fp.kind = 'NOSE'; this.fovWant = 62;
            fp.heat = lerp(fp.heat, Math.min(1, (m.heat || 0) / 1.4), 1 - Math.exp(-dt * 3));
        } else if (world.padMissile) {
            // missile still on the erector: same body camera, looking down at the TEL
            const r = world.padMissile.root;
            r.updateWorldMatrix(true, false);
            const q = new THREE.Quaternion(), pos = new THREE.Vector3();
            r.matrixWorld.decompose(pos, q, new THREE.Vector3());
            const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
            const out = this.tmp.set(1, 0, 0).applyQuaternion(q).normalize();
            if (out.y < 0) out.negate();
            const ps = world.padMissile.spec;
            const p = pos.clone().addScaledVector(dir, ps.camY).addScaledVector(out, ps.r + 0.71);
            cam.position.copy(p); cam.up.copy(out);
            cam.lookAt(pos.clone().addScaledVector(dir, -60).addScaledVector(out, 9));
            fp.kind = 'PAD'; this.fovWant = 78; fp.heat = 0;
        } else {
            cam.up.copy(UP);
            const c = world.batteryCenter;
            cam.position.set(c.x - 14, gnd(c.x - 14, c.z + 22) + 1.7, c.z + 22);
            cam.lookAt(c.x, c.y + 4, c.z);
            fp.kind = 'PAD'; this.fovWant = 70; fp.heat = 0;
        }
        cam.rotation.x += S.vib.x; cam.rotation.y += S.vib.y; cam.rotation.z += S.vib.z;
    }
}
