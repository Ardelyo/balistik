import * as THREE from 'three';
import { CFG, gnd, airDensity, clamp, smoothstep, rand } from './config.js';
import { FX } from './particles.js';
import { TEX } from '../engine/assets.js';
import { Missile, SUBSTEP, machOf, kFull, dragAccel } from './missile.js';

// ---------------------------------------------------------------------------
// Subsonic cruise missile (original design). Local +Y is the nose, +Z the top of the airframe.
// A short solid booster sits under the tail; after it burns out it drops away, the wings and
// tail fins flick out, and a small turbojet (ventral intake) carries the airframe at treetop
// height, following the terrain, to a pop-up and dive on the target.
// ---------------------------------------------------------------------------
function cruiseSkin() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = '#7d8178'; g.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 4000; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '25,27,24' : '160,165,155'},${Math.random() * 0.04})`;
        g.fillRect(Math.random() * 512, Math.random() * 1024, 1 + Math.random() * 12, 1 + Math.random() * 30);
    }
    // panel lines, access panels, stencils
    g.strokeStyle = 'rgba(15,16,14,0.55)'; g.lineWidth = 2;
    for (const f of [0.12, 0.3, 0.55, 0.78]) { g.beginPath(); g.moveTo(0, 1024 * f); g.lineTo(512, 1024 * f); g.stroke(); }
    for (const [x, y, w, h] of [[60, 380, 90, 60], [300, 640, 70, 90], [180, 860, 110, 50]]) g.strokeRect(x, y, w, h);
    g.fillStyle = 'rgba(20,22,18,0.85)'; g.font = 'bold 34px monospace';
    g.save(); g.translate(250, 600); g.rotate(-Math.PI / 2); g.fillText('KJ-3  ✦  07', 0, 0); g.restore();
    g.font = 'bold 18px monospace'; g.fillText('SAYAP · JANGAN DORONG', 50, 300);
    g.fillStyle = '#c23a20'; g.fillRect(400, 160, 40, 40);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}

let SH = null;
function sharedCruise(spec) {
    if (SH) return SH;
    const R = spec.r, seg = 28, L = spec.airLen;
    const body = new THREE.MeshStandardMaterial({ map: cruiseSkin(), roughness: 0.5, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2c29, roughness: 0.55, metalness: 0.5 });
    const wing = new THREE.MeshStandardMaterial({ color: 0x737770, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
    const boost = new THREE.MeshStandardMaterial({ color: 0x4f5242, roughness: 0.65, metalness: 0.3 });
    const nozzle = new THREE.MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.45, metalness: 0.8, side: THREE.DoubleSide });
    // fuselage: tail cone, straight body, ogive nose
    const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(R * 0.55, 0), new THREE.Vector2(R * 0.92, 0.35), new THREE.Vector2(R, 0.6)];
    const noseStart = L - 0.95;
    pts.push(new THREE.Vector2(R, noseStart));
    for (let i = 1; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(R * Math.cos(t * Math.PI / 2) ** 0.8, noseStart + t * 0.95)); }
    const bodyGeo = new THREE.LatheGeometry(pts, seg);
    // ventral air intake (on -Z) and jet nozzle at the tail
    const intakeGeo = new THREE.BoxGeometry(0.22, 0.75, 0.16); intakeGeo.translate(0, 1.55, -R - 0.05);
    const lipGeo = new THREE.BoxGeometry(0.24, 0.04, 0.18); lipGeo.translate(0, 1.93, -R - 0.05);
    const jetGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.12, 16, 1, true); jetGeo.translate(0, -0.04, 0);
    // seeker window
    const winGeo = new THREE.SphereGeometry(0.07, 12, 8); winGeo.translate(0, L - 0.05, 0);
    // wing: root at the pivot, span along ±X, thin (Z) with a swept leading edge
    const ws = new THREE.Shape();
    ws.moveTo(0, 0.2); ws.lineTo(1.45, 0.05); ws.lineTo(1.45, -0.12); ws.lineTo(0, -0.2); ws.closePath();
    const wingR = new THREE.ExtrudeGeometry(ws, { depth: 0.03, bevelEnabled: false });
    wingR.translate(0, 0, -0.015); // span along X, chord along Y (forward), thickness Z
    const wingL = wingR.clone(); wingL.scale(-1, 1, 1);
    // tail fin (cruciform, X arrangement)
    const fs = new THREE.Shape();
    fs.moveTo(0, 0.3); fs.lineTo(0.42, 0.05); fs.lineTo(0.42, -0.08); fs.lineTo(0, -0.12); fs.closePath();
    const finGeo = new THREE.ExtrudeGeometry(fs, { depth: 0.02, bevelEnabled: false }); finGeo.translate(R * 0.9, 0, -0.01);
    // booster under the tail
    const bL = spec.boosterLen;
    const bGeo = new THREE.CylinderGeometry(R * 1.05, R * 1.05, bL - 0.25, seg); bGeo.translate(0, (bL - 0.25) / 2 + 0.25, 0);
    const bNozPts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; bNozPts.push(new THREE.Vector2(0.1 + t * t * 0.14, 0.3 - t * 0.35)); }
    const bNozGeo = new THREE.LatheGeometry(bNozPts, 20);
    const bFin = new THREE.Shape(); bFin.moveTo(0, 0); bFin.lineTo(0.26, 0.05); bFin.lineTo(0.26, 0.4); bFin.lineTo(0, 0.6); bFin.closePath();
    const bFinGeo = new THREE.ExtrudeGeometry(bFin, { depth: 0.02, bevelEnabled: false }); bFinGeo.translate(R * 1.05, 0.25, -0.01);
    SH = { body, dark, wing, boost, nozzle, bodyGeo, intakeGeo, lipGeo, jetGeo, winGeo, wingR, wingL, finGeo, bGeo, bNozGeo, bFinGeo };
    return SH;
}

export function buildCruiseModel(spec) {
    const S = sharedCruise(spec);
    const add = (geo, mat, parent, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; parent.add(m); return m; };
    const root = new THREE.Group();
    // booster (origin = base of the whole round)
    const booster = new THREE.Group();
    add(S.bGeo, S.boost, booster);
    add(S.bNozGeo, S.nozzle, booster, false);
    for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2 + Math.PI / 4; booster.add(p); add(S.bFinGeo, S.boost, p, false); }
    // airframe (the part that flies on: plays the role of the "RV" for the shared code)
    const air = new THREE.Group();
    const bodyMat = S.body;
    add(S.bodyGeo, bodyMat, air);
    add(S.intakeGeo, S.dark, air, false);
    add(S.lipGeo, S.dark, air, false);
    add(S.jetGeo, S.nozzle, air, false);
    add(S.winGeo, S.dark, air, false);
    const wings = [];
    for (const side of [1, -1]) {
        const piv = new THREE.Group(); piv.position.set(0, 3.0, spec.r * 0.9); air.add(piv);
        add(side > 0 ? S.wingR : S.wingL, S.wing, piv);
        piv.userData.side = side;
        wings.push(piv);
    }
    const fins = [];
    for (let i = 0; i < 4; i++) {
        const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2 + Math.PI / 4; p.position.y = 0.32; air.add(p);
        const f = new THREE.Group(); p.add(f); add(S.finGeo, S.wing, f, false);
        fins.push(f);
    }
    air.position.y = spec.boosterLen;
    root.add(booster); root.add(air);
    const m = { spec, root, booster, rv: air, rvMat: bodyMat, vanes: null, rudders: [], nozzle: null, wings, fins };
    setDeploy(m, 0);
    return m;
}

// 0 = wings folded along the body, fins retracted; 1 = fully deployed
function setDeploy(m, k) {
    const e = 1 - (1 - k) ** 3;
    for (const w of m.wings) w.rotation.z = -w.userData.side * (Math.PI / 2) * (1 - e);
    for (const f of m.fins) f.scale.set(0.15 + 0.85 * e, 1, 1);
}

// ---------------------------------------------------------------------------
// Flight. Boost: rocket thrust with a pitch programme toward the first waypoint. Cruise: an
// autopilot holds speed and a terrain-following height (looking ahead along the heading for
// the highest ground or structure), turning at a limited rate through an offset waypoint so
// a salvo fans out and arrives from different sides. Terminal: pop-up, then a steep dive.
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _tipPrev = new THREE.Vector3();

function rotateToward(v, desired, maxAng) {
    const ang = v.angleTo(desired);
    if (ang < 1e-6) return 0;
    v.lerp(_d.copy(desired), Math.min(1, maxAng / ang)).normalize();
    return ang;
}

export class CruiseMissile extends Missile {
    constructor(scene, model, worldMatrix, target, lights, launcherPos) {
        super(scene, model, worldMatrix, target, lights, launcherPos);
        const S = this.spec;
        this.burnMax = S.boostBurn;
        this.deploy = 0; this.bank = 0; this.prevHead = null;
        this.fuel = 1;
        // offset waypoint: swing out to one side so the approach is not a straight line
        const L = this.launchPos, T = this.target;
        const dx = T.x - L.x, dz = T.z - L.z, R = Math.hypot(dx, dz);
        const side = (this.id % 2 ? 1 : -1) * rand(0.18, 0.32);
        const wx = L.x + dx * 0.5 + (-dz / R) * R * side, wz = L.z + dz * 0.5 + (dx / R) * R * side;
        this.waypoints = [new THREE.Vector3(wx, 0, wz), new THREE.Vector3(T.x, 0, T.z)];
        this.wpIdx = 0;
        this.popUp = false;
        this.jetGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
        this.jetGlow.scale.setScalar(2.5);
        scene.add(this.jetGlow);
    }

    get bodyLen() { return this.phase === 'IGNITION' || this.phase === 'BOOST' ? this.spec.len : this.spec.airLen; }
    get rocketBurning() { return this.phase === 'IGNITION' || this.phase === 'BOOST'; }

    update(dt, t, hooks) {
        this.age += dt;
        if (this.phase === 'IGNITION') {
            this.throttle = Math.min(0.35, this.age * 0.7);
            this._exhaust(dt, t, 0.5 + this.age * 0.8, true);
            if (this.age > 0.45) { this.phase = 'BOOST'; hooks.onLiftoff && hooks.onLiftoff(this); }
            return;
        }
        this.simAcc = Math.min(this.simAcc + dt, 0.25);
        while (this.simAcc >= SUBSTEP && this.alive) { this.simAcc -= SUBSTEP; this._step(SUBSTEP, t, hooks); }
        if (!this.alive) return;
        this.model.root.quaternion.copy(this.att);
        if (this.phase === 'BOOST') this._exhaust(dt, t, this.throttle, false);
        else this.plume.grp.visible = false;
        if (this.phase !== 'BOOST') {
            this.deploy = Math.min(1, this.deploy + dt / 0.7);
            setDeploy(this.model, this.deploy);
            // fins follow bank and pitch commands
            for (let i = 0; i < 4; i++) this.model.fins[i].rotation.x = clamp(this.bank * 0.3 * (i % 2 ? 1 : -1), -0.2, 0.2);
            this._jetFX(dt, t);
        }
        if (this.booster) this._updateBooster(dt, t, hooks);
    }

    _step(h, t, hooks) {
        const S = this.spec;
        _tipPrev.copy(this.dir).multiplyScalar(this.bodyLen).add(this.pos);
        const agl = this.pos.y - gnd(this.pos.x, this.pos.z);
        const rho = airDensity(this.pos.y);
        const sp = this.vel.length();
        this.mach = machOf(sp, agl);
        const v0x = this.vel.x, v0y = this.vel.y, v0z = this.vel.z;

        if (this.phase === 'BOOST') {
            this.burnT += h;
            this.throttle = 0.4 + 0.6 * smoothstep(0, 0.4, this.burnT);
            this.mass = S.mass0 - S.boosterProp * clamp(this.burnT / S.boostBurn, 0, 1);
            this.thrustN = S.boostAcc * this.mass * this.throttle;
            // pitch programme: straight up off the rail, then over toward the first waypoint
            // at a shallow climb
            if (this.burnT > 0.35) {
                const wp = this.waypoints[0];
                const hd = _a.set(wp.x - this.pos.x, 0, wp.z - this.pos.z).normalize();
                const climb = 0.5 - 0.35 * smoothstep(0.8, S.boostBurn, this.burnT);
                const des = _b.copy(hd).multiplyScalar(Math.cos(climb)).addScaledVector(UP, Math.sin(climb)).normalize();
                const ang = this._turnToward(des, 1.1 * h);
                if (ang > 1e-6) this.steer.crossVectors(this.dir, des).normalize();
            }
            const acc = _c.copy(this.dir).multiplyScalar(this.thrustN / this.mass);
            acc.add(dragAccel(this.pos, this.vel, kFull(S, this.mach, this.mass), t, _a));
            acc.y -= CFG.GRAVITY;
            this.vel.addScaledVector(acc, h);
            if (this.burnT < 0.2 && this.vel.y < 0) this.vel.y = 0;
            this.pos.addScaledVector(this.vel, h);
            if (this.burnT >= S.boostBurn) this._separate(hooks);
        } else {
            this._autopilot(h, t, hooks, agl);
        }
        // telemetry
        const ax = (this.vel.x - v0x) / h, ay = (this.vel.y - v0y) / h + CFG.GRAVITY, az = (this.vel.z - v0z) / h;
        const gl = Math.sqrt(ax * ax + ay * ay + az * az) / CFG.GRAVITY;
        this.gLoad += (gl - this.gLoad) * Math.min(1, h * 6);
        const vd = sp * CFG.DISPLAY_SCALE / 2.2;
        this.q = 0.5 * 1.225 * rho * vd * vd / 1000;
        this.apogee = Math.max(this.apogee, this.pos.y);
        this._collide(hooks);
    }

    // highest ground (or standing structure) along the next stretch of the heading
    _clearance(hd, hooks) {
        let top = -Infinity;
        for (let i = 0; i <= 6; i++) {
            const d = i * 14;
            const x = this.pos.x + hd.x * d, z = this.pos.z + hd.z * d;
            let y = gnd(x, z);
            if (hooks.obstacleTop) y = Math.max(y, hooks.obstacleTop(x, z, 6));
            top = Math.max(top, y);
        }
        return top;
    }

    _autopilot(h, t, hooks, agl) {
        const S = this.spec;
        const T = this.target;
        const hdist = Math.hypot(T.x - this.pos.x, T.z - this.pos.z);
        // waypoint sequencing
        let wp = this.waypoints[this.wpIdx];
        if (this.wpIdx === 0 && Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z) < 45) { this.wpIdx = 1; wp = this.waypoints[1]; }
        if (this.phase === 'CRUISE' && hdist < 120 && this.wpIdx === 1) { this.phase = 'TERMINAL'; this.popUp = true; }
        let speedWant = S.vCruise;
        const hd = _a.set(wp.x - this.pos.x, 0, wp.z - this.pos.z);
        if (hd.lengthSq() < 1e-6) hd.set(this.dir.x, 0, this.dir.z);
        hd.normalize();
        let des;
        if (this.phase === 'TERMINAL' && (!this.popUp || hdist < 60)) {
            // dive: point straight at the target, accelerating under gravity
            this.popUp = false;
            des = _b.copy(T).sub(this.pos).normalize();
            speedWant = S.vCruise * 1.35;
            rotateToward(this.dir, des, 1.6 * h);
        } else {
            const want = this.popUp ? gnd(T.x, T.z) + 38 : this._clearance(hd, hooks) + S.cruiseAgl;
            const gamma = clamp(Math.atan2(want - this.pos.y, 45), -0.32, this.popUp ? 0.6 : 0.42);
            des = _b.copy(hd).multiplyScalar(Math.cos(gamma)).addScaledVector(UP, Math.sin(gamma)).normalize();
            // heading changes are rate-limited separately from pitch (gentle banked turns)
            const cur = _c.set(this.dir.x, 0, this.dir.z);
            if (cur.lengthSq() < 1e-6) cur.copy(hd); else cur.normalize();
            rotateToward(cur, hd, S.turnRate * h);
            const pitchNow = Math.asin(clamp(this.dir.y, -1, 1));
            const pitch = pitchNow + clamp(gamma - pitchNow, -0.7 * h, 0.7 * h);
            this.dir.copy(cur).multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch)).normalize();
        }
        // speed hold: turbojet thrust against drag, plus gravity along the path in a dive
        const sp = this.vel.length();
        const along = -CFG.GRAVITY * this.dir.y * (this.phase === 'TERMINAL' ? 1 : 0.15);
        const nsp = Math.max(4, sp + (clamp((speedWant - sp) * 1.2, -5, 5) + along) * h);
        this.vel.copy(this.dir).multiplyScalar(nsp);
        this.pos.addScaledVector(this.vel, h);
        this.fuel = Math.max(0, this.fuel - h / 400);
        this.mass = S.rvMass - 250 * (1 - this.fuel);
        this.thrustN = S.jetThrust * clamp(0.6 + (speedWant - sp) * 0.2, 0.4, 1.2);
        this.aoa = 0.03;
        // bank into the turn: roll proportional to the heading rate
        const head = Math.atan2(this.dir.x, this.dir.z);
        let rate = 0;
        if (this.prevHead !== null) { rate = head - this.prevHead; if (rate > Math.PI) rate -= Math.PI * 2; if (rate < -Math.PI) rate += Math.PI * 2; rate /= h; }
        this.prevHead = head;
        this.bank += (clamp(rate * 1.6, -0.9, 0.9) - this.bank) * Math.min(1, h * 3);
        // attitude from the flight direction and the bank angle (smoothed: no snap after boost)
        const f = this.dir;
        const right = _c.crossVectors(f, UP);
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0); else right.normalize();
        const up = _d.crossVectors(right, f).normalize();
        right.applyAxisAngle(f, this.bank); up.applyAxisAngle(f, this.bank);
        _m.makeBasis(right, f, up);
        _q.setFromRotationMatrix(_m);
        this.att.slerp(_q, 1 - Math.exp(-h * 5));
    }

    _separate(hooks) {
        this.phase = 'CRUISE';
        this.thrusting = true;
        const M = this.model;
        M.root.quaternion.copy(this.att);
        M.root.updateMatrixWorld(true);
        this.scene.attach(M.booster);
        this.booster = {
            mesh: M.booster, pos: M.booster.position, q: M.booster.quaternion, smokeT: 0, acc: 0,
            vel: this.vel.clone().addScaledVector(this.dir, -1.5),
            w: new THREE.Vector3(rand(-1.2, 1.2), rand(-0.3, 0.3), rand(-1.2, 1.2)),
            rudders: [], len: this.spec.boosterLen, small: true,
        };
        const p = new THREE.Vector3(); M.rv.getWorldPosition(p);
        this.scene.attach(M.rv);
        this.scene.remove(M.root);
        M.root = M.rv;
        this.pos = M.rv.position;
        this.att.copy(M.rv.quaternion);
        this.mass = this.spec.rvMass;
        if (this.light) { this.lights.fade(this.light, 0.5); this.light = null; }
        for (let i = 0; i < 8; i++) FX.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-3, 3), vy: rand(-3, 3), vz: rand(-3, 3), size: 0.4, size1: 2.5, life: rand(2, 4), a: 0.45, r: 0.88, g: 0.88, b: 0.9, drag: 1.5, wind: 0.2 });
        hooks.onSeparation && hooks.onSeparation(p, this);
    }

    // turbojet: a small hot glow at the tail and a faint heat-tinted exhaust, no smoke trail
    _jetFX(dt, t) {
        const tail = _a.copy(this.dir).multiplyScalar(-0.15).add(this.pos);
        this.jetGlow.position.copy(tail);
        const fl = 0.85 + Math.random() * 0.3;
        this.jetGlow.scale.setScalar(this.camRide ? 0.6 : 2.2 * fl);
        this.jetGlow.material.opacity = 0.55 * fl;
        if (Math.random() < 0.5) FX.fire.emit({
            x: tail.x, y: tail.y, z: tail.z,
            vx: -this.dir.x * 12 + this.vel.x * 0.7, vy: -this.dir.y * 12 + this.vel.y * 0.7, vz: -this.dir.z * 12 + this.vel.z * 0.7,
            size: 0.35, size1: 0.9, life: 0.12, heat: 0.7, cool: 6, r: 1, g: 0.9, b: 0.8, a: 0.25, drag: 3, wind: 0,
        });
    }

    dispose() {
        super.dispose();
        this.scene.remove(this.jetGlow);
    }
}
