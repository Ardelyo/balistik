import * as THREE from 'three';
import { gnd, clamp, lerp } from '../game/config.js';

// Camera rig with four modes + desktop & touch input + physically timed shake.
//  FREE   : walk/fly (WASD/QE or joystick), drag to look, wheel/pinch zoom
//  FOLLOW : chase the newest missile, then hold on its impact
//  TEL    : orbit the launch battery
//  TARGET : observation post near the selected target

export const MODES = ['FREE', 'FOLLOW', 'TEL', 'TARGET'];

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
        this._bindInput();
    }

    setMode(m) {
        if (m === 'FREE' && this.mode !== 'FREE') {
            // continue from the current view
            this.pos.copy(this.cam.position);
            const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion);
            this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(clamp(d.y, -1, 1));
        }
        this.mode = m; this.follow.init = false;
    }
    cycle() { this.setMode(MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]); return this.mode; }

    addShake(a) { this.shake = Math.min(2.5, this.shake + a); }

    _look(dx, dy) {
        if (this.mode === 'FREE') { this.yaw -= dx; this.pitch = clamp(this.pitch - dy, -1.45, 1.45); }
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
        el.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY }; });
        window.addEventListener('mouseup', () => { drag = null; });
        window.addEventListener('mousemove', e => {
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
                const left = t.clientX < window.innerWidth * 0.42 && this.mode === 'FREE';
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
        const cam = this.cam;
        let look = null;
        if (this.mode === 'FREE') {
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
                    F.pos.copy(F.ground); F.look.copy(m.pos);
                }
                F.off = null;
                F.pos.lerp(F.ground, 1 - Math.exp(-dt * 2.5));
                const lookAt = m.pos.clone().lerp(m.target, 0.45);
                F.look.lerp(lookAt, 1 - Math.exp(-dt * 5));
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
                // chase from the side and slightly below so the missile is framed against the sky
                // Smooth a missile-relative offset (not an absolute position) so the camera keeps
                // pace with a 300+ m/s vehicle and stays beside the trail instead of inside it.
                const below = m.phase === 'BOOST' ? 5 : -8;
                const wantOff = new THREE.Vector3().addScaledVector(v, -20).addScaledVector(side, 46);
                wantOff.y += below;
                if (!F.init || !F.off) { F.off = cam.position.clone().sub(m.pos); F.look.copy(m.pos); F.init = true; }
                F.off.lerp(wantOff, 1 - Math.exp(-dt * 1.4));
                F.pos.copy(m.pos).add(F.off);
                const gy = gnd(F.pos.x, F.pos.z) + 3; if (F.pos.y < gy) F.pos.y = gy;
                F.look.lerp(m.pos.clone().addScaledVector(v, 8), 1 - Math.exp(-dt * 6));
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
        const targetFov = this.mode === 'FREE' ? this.fov : (this.mode === 'FOLLOW' ? 58 : 50);
        cam.fov = lerp(cam.fov, targetFov, 1 - Math.exp(-dt * 6));
        cam.updateProjectionMatrix();
    }
}
