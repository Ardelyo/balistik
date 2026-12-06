// ---------------------------------------------------------------------------
// Player: a full-body soldier you can walk around as (first or third person) and who is
// physically affected by every blast in the world.
//  - 16-joint skeleton. Alive: procedural walk cycle with two-bone IK for legs and arms, feet
//    placed on the terrain. Ragdoll: Verlet particles with distance constraints, ground and
//    building collision, friction, and aerodynamic drag toward the *local air velocity*, which
//    already contains every shock front (blast.js), so a blast throws the body for real.
//  - Injury: shock air speed (lung / whole-body translation), impact speed on landing or on
//    walls, falls. Knock-down above ~14 m/s of blast wind, ear ringing, death and respawn.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { CFG, ENV, gnd, windAt, windBase, clamp, lerp, smoothstep } from './config.js';
import { playFootstep, playBodyImpact, playEarRing } from '../engine/audio.js';

export const J = { HEAD: 0, NECK: 1, CHEST: 2, PELVIS: 3, LSH: 4, RSH: 5, LEL: 6, REL: 7, LHA: 8, RHA: 9, LHIP: 10, RHIP: 11, LKN: 12, RKN: 13, LFO: 14, RFO: 15 };
export const NJ = 16;
const STEP = 1 / 240;
export const MASS = [5, 12, 14, 14, 3, 3, 2, 2, 1, 1, 4, 4, 3, 3, 1.5, 1.5];
// frontal area of each node (m²): drag acceleration per node = ½·ρ·Cd·A / m · |Δu|·Δu
export const AREA = [0.04, 0.05, 0.13, 0.13, 0.03, 0.03, 0.025, 0.025, 0.015, 0.015, 0.05, 0.05, 0.04, 0.04, 0.025, 0.025];
export const RAD = [0.12, 0.13, 0.13, 0.13, 0.06, 0.06, 0.05, 0.05, 0.05, 0.05, 0.08, 0.08, 0.07, 0.07, 0.07, 0.07];
export const LEN = { uarm: 0.30, farm: 0.27, thigh: 0.43, shin: 0.42 };
export const DRAG = AREA.map((a, i) => 0.5 * 1.2 * 1.2 * a / MASS[i] * 4);   // ×4: reflected pressure on the facing side plus pressure-clearing lag (a torso is a flat plate to a shock)

// [a, b, stiffness]; rest length is measured from a reference standing pose
export const LINKS = [
    [J.HEAD, J.NECK, 1], [J.NECK, J.CHEST, 1], [J.CHEST, J.PELVIS, 1], [J.NECK, J.LSH, 1], [J.NECK, J.RSH, 1], [J.LSH, J.RSH, 1],
    [J.CHEST, J.LSH, 1], [J.CHEST, J.RSH, 1], [J.LSH, J.LEL, 1], [J.LEL, J.LHA, 1], [J.RSH, J.REL, 1], [J.REL, J.RHA, 1],
    [J.PELVIS, J.LHIP, 1], [J.PELVIS, J.RHIP, 1], [J.LHIP, J.RHIP, 1], [J.CHEST, J.LHIP, 1], [J.CHEST, J.RHIP, 1],
    [J.LHIP, J.LKN, 1], [J.LKN, J.LFO, 1], [J.RHIP, J.RKN, 1], [J.RKN, J.RFO, 1],
    [J.HEAD, J.CHEST, 0.5], [J.NECK, J.PELVIS, 0.8],
];
// minimum distances: keep limbs from folding flat through themselves
export const MINS = [[J.LHIP, J.LFO, 0.24], [J.RHIP, J.RFO, 0.24], [J.LSH, J.LHA, 0.2], [J.RSH, J.RHA, 0.2], [J.HEAD, J.PELVIS, 0.5]];

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _fwd = V(), _right = V(), _up = V(), _upH = V(), _a = V(), _b = V(), _c = V(), _d = V(), _mid = V(), _end = V();
const _wa = { x: 0, y: 0, z: 0 }, _wb = { x: 0, y: 0, z: 0 };

// two-bone IK: root a, target t, bone lengths l1, l2, bend toward pole. mid/end are outputs.
export function ik(a, t, l1, l2, pole, mid, end) {
    _d.subVectors(t, a);
    const dist = clamp(_d.length(), 0.05, l1 + l2 - 1e-3);
    _d.normalize();
    const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    _c.copy(pole).addScaledVector(_d, -pole.dot(_d));
    if (_c.lengthSq() < 1e-6) _c.set(0, 0, 1).addScaledVector(_d, -_d.z);
    _c.normalize();
    mid.copy(a).addScaledVector(_d, x).addScaledVector(_c, h);
    end.copy(a).addScaledVector(_d, dist);
}

// P: { x, z, gy, yaw, speed, c (crouch 0..1), phase, air, pitch, gfn }
export function poseInto(P, out) {
    const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
    _fwd.set(-sy, 0, -cy); _right.set(cy, 0, -sy);
    const sp01 = smoothstep(0.1, 1.6, P.speed), run = clamp(P.speed / 6, 0, 1);
    const stride = P.air ? 0 : clamp(0.06 + P.speed * 0.07, 0, 0.45) * sp01;
    const liftH = 0.04 + 0.08 * sp01;
    const bob = -0.03 * (0.5 + 0.5 * Math.cos(2 * P.phase)) * sp01;
    const hipH = lerp(0.80, 0.50, P.c);
    const py = P.gy + 0.08 + hipH + 0.02 + bob;
    out[J.PELVIS].set(P.x, py, P.z);
    // torso lean grows with speed and crouch
    const lean = 0.04 + 0.10 * run + 0.55 * P.c;
    _up.set(0, Math.cos(lean), 0).addScaledVector(_fwd, Math.sin(lean));
    const tw = Math.sin(P.phase) * 0.10 * sp01;
    _a.copy(_right).multiplyScalar(Math.cos(tw)).addScaledVector(_fwd, Math.sin(tw));        // twisted right axis
    const chest = out[J.CHEST].copy(out[J.PELVIS]).addScaledVector(_up, 0.32);
    const neck = out[J.NECK].copy(chest).addScaledVector(_up, 0.28);
    const ah = lean * 0.6 - clamp(P.pitch, -0.9, 0.9) * 0.5;
    _upH.set(0, Math.cos(ah), 0).addScaledVector(_fwd, Math.sin(ah));
    out[J.HEAD].copy(neck).addScaledVector(_upH, 0.22);
    for (let s = -1; s <= 1; s += 2) {
        const R = s > 0, side = s;
        const phLeg = P.phase + (R ? Math.PI : 0);
        // shoulder, hip
        const sh = out[R ? J.RSH : J.LSH].copy(neck).addScaledVector(_up, -0.04).addScaledVector(_a, side * 0.205);
        const hip = out[R ? J.RHIP : J.LHIP].copy(out[J.PELVIS]).addScaledVector(_right, side * 0.11); hip.y -= 0.02;
        // legs
        if (P.air) {
            _b.copy(hip); _b.y -= 0.60; _b.addScaledVector(_fwd, R ? 0.14 : -0.08);
        } else {
            const fo = Math.sin(phLeg) * stride, lift = Math.max(0, Math.cos(phLeg)) * liftH;
            const fx = P.x + _right.x * side * 0.11 + _fwd.x * fo, fz = P.z + _right.z * side * 0.11 + _fwd.z * fo;
            _b.set(fx, P.gfn(fx, fz) + 0.08 + lift, fz);
        }
        _c.copy(_fwd).addScaledVector(_right, side * 0.15);
        ik(hip, _b, LEN.thigh, LEN.shin, _c, _mid, _end);
        out[R ? J.RKN : J.LKN].copy(_mid); out[R ? J.RFO : J.LFO].copy(_end);
        // arms: ready position in front of the chest, swinging against the same-side leg
        const swing = Math.sin(phLeg + Math.PI) * 0.15 * sp01;
        _b.copy(sh).addScaledVector(_fwd, 0.40 + swing).addScaledVector(_up, -0.20).addScaledVector(_a, -side * 0.10);
        _c.set(0, 0, 0).addScaledVector(_up, -0.7).addScaledVector(_a, side * 0.7).addScaledVector(_fwd, -0.2);
        ik(sh, _b, LEN.uarm, LEN.farm, _c, _mid, _end);
        out[R ? J.REL : J.LEL].copy(_mid); out[R ? J.RHA : J.LHA].copy(_end);
    }
}

// rest lengths measured once from a flat standing pose
export const REST = (() => {
    const o = Array.from({ length: NJ }, () => V());
    poseInto({ x: 0, z: 0, gy: 0, yaw: 0, speed: 0, c: 0, phase: 0, air: false, pitch: 0, gfn: () => 0 }, o);
    const d = (a, b) => o[a].distanceTo(o[b]);
    return { links: LINKS.map(([a, b]) => d(a, b)), mins: MINS.map(([a, b, m]) => m) };
})();

// ---------------------------------------------------------------------------- model
function buildBody() {
    const g = new THREE.Group(); g.name = 'Player';
    const mat = (c, r = 0.85, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const M = { cloth: mat(0x4b5340), cloth2: mat(0x3f4636), vest: mat(0x2c312a, 0.9), skin: mat(0xc39370, 0.7), boot: mat(0x181615, 0.6), helmet: mat(0x3a4232, 0.7), glove: mat(0x201f1c, 0.8), strap: mat(0x171a16, 0.9) };
    const part = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.frustumCulled = false; g.add(o); return o; };
    const cyl = (rEnd, rStart, m) => part(new THREE.CylinderGeometry(rEnd, rStart, 1, 10), m);
    const ball = (r, m) => { const o = part(new THREE.SphereGeometry(1, 12, 10), m); o.userData.r = r; return o; };
    const B = {
        bones: [
            [J.LSH, J.LEL, 0.042, 0.052, M.cloth], [J.RSH, J.REL, 0.042, 0.052, M.cloth],
            [J.LEL, J.LHA, 0.036, 0.045, M.cloth2], [J.REL, J.RHA, 0.036, 0.045, M.cloth2],
            [J.LHIP, J.LKN, 0.062, 0.088, M.cloth], [J.RHIP, J.RKN, 0.062, 0.088, M.cloth],
            [J.LKN, J.LFO, 0.048, 0.064, M.cloth2], [J.RKN, J.RFO, 0.048, 0.064, M.cloth2],
            [J.NECK, J.HEAD, 0.045, 0.055, M.skin],
        ].map(([a, b, rEnd, rStart, m]) => ({ a, b, m: cyl(rEnd, rStart, m) })),
        balls: [],
    };
    for (const [j, r, m] of [[J.LSH, 0.062, M.cloth], [J.RSH, 0.062, M.cloth], [J.LEL, 0.048, M.cloth2], [J.REL, 0.048, M.cloth2], [J.LHA, 0.048, M.glove], [J.RHA, 0.048, M.glove],
        [J.LHIP, 0.09, M.cloth], [J.RHIP, 0.09, M.cloth], [J.LKN, 0.066, M.cloth2], [J.RKN, 0.066, M.cloth2]]) B.balls.push({ j, mesh: ball(r, m) });
    // torso, vest plate and pouches share the chest basis; pelvis has its own
    B.chest = part(new THREE.BoxGeometry(0.40, 0.50, 0.23), M.cloth);
    B.vest = part(new THREE.BoxGeometry(0.42, 0.40, 0.255), M.vest);
    B.pouches = [-0.12, 0, 0.12].map(x => { const p = part(new THREE.BoxGeometry(0.1, 0.12, 0.05), M.strap); p.userData.x = x; return p; });
    B.pelvis = part(new THREE.BoxGeometry(0.35, 0.22, 0.22), M.cloth2);
    B.belt = part(new THREE.BoxGeometry(0.37, 0.05, 0.235), M.strap);
    // head: face sphere + helmet cap + rim
    B.head = new THREE.Group(); g.add(B.head);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), M.skin); face.scale.set(0.92, 1.08, 1); face.castShadow = true;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), M.helmet); cap.position.y = 0.018; cap.castShadow = true;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.135, 0.02, 16), M.helmet); rim.position.y = 0.045;
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.006, 6, 16, Math.PI), M.strap); strap.rotation.set(Math.PI, 0, 0); strap.position.set(0, -0.02, -0.03);
    B.head.add(face, cap, rim, strap); B.head.traverse(o => { o.frustumCulled = false; });
    // boots
    B.boots = [0, 1].map(() => part(new THREE.BoxGeometry(0.105, 0.10, 0.28), M.boot));
    B.group = g;
    return B;
}
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _X = V(), _Y = V(), _Z = V(), _p = V(), _s = V(1, 1, 1), _yAxis = V(0, 1, 0);
export function basis(x, y, out) {     // right-handed frame: X = x, Y ⟂ x from y, Z = X × Y (points backwards)
    _X.copy(x).normalize(); _Z.crossVectors(_X, y).normalize(); _Y.crossVectors(_Z, _X);
    out.makeBasis(_X, _Y, _Z);
}

// ---------------------------------------------------------------------------- player
export class Player {
    constructor(scene, ctx) {
        this.scene = scene; this.ctx = ctx;        // ctx: { targets }
        this.joints = Array.from({ length: NJ }, () => V());
        this.prev = Array.from({ length: NJ }, () => V());
        this.body = buildBody(); this.body.group.visible = false; scene.add(this.body.group);
        this.spawned = false; this.thirdPerson = false;
        this.pos = V(); this.vel = V(); this.vy = 0; this.yaw = 0; this.air = false; this.c = 0; this.phase = 0; this.speed = 0;
        this.hp = 100; this.state = 'ALIVE';       // ALIVE | RAGDOLL | GETUP | DEAD
        this.t = 0; this.stateT = 0; this.rest = 0; this.lastHurt = -9; this.ringT = -9; this.sndT = 0; this.postIdx = 0;
        this.peakBlast = 0; this.injury = 0; this.snap = Array.from({ length: NJ }, () => V());
        this.camQ = new THREE.Quaternion(); this.spawnInfo = null; this._prevCos = [1, 1]; this._jumpHeld = false;
        this._hud = { hp: -1, st: '' };
    }

    get alive() { return this.hp > 0; }

    // ------------------------------------------------------------ spawning
    // posts: 0 = 120 m from the target, 1 = 400 m from the target, 2 = by the battery
    spawn(post, target, battery, camYaw) {
        let x, z, yaw;
        const tgt = target || battery, away = battery && target ? Math.atan2(battery.x - target.x, battery.z - target.z) : 0;
        if (post === 2 && battery) { x = battery.x + 18; z = battery.z + 22; yaw = camYaw ?? 0; }
        else {
            const d = post === 1 ? 400 : 120;
            x = tgt.x + Math.sin(away + 0.5) * d; z = tgt.z + Math.cos(away + 0.5) * d;
            yaw = Math.atan2(-(tgt.x - x), -(tgt.z - z));      // face the target (forward = (-sin, -cos))
        }
        this.spawnInfo = { post, target: target ? target.clone() : null, battery: battery ? battery.clone() : null };
        this.postIdx = post;
        this.pos.set(x, gnd(x, z), z); this.vel.set(0, 0, 0); this.vy = 0; this.yaw = yaw; this.air = false; this.c = 0; this.speed = 0;
        this.hp = 100; this.state = 'ALIVE'; this.stateT = 0; this.injury = 0;
        this.spawned = true; this.body.group.visible = true;
        this._pose(0);
        return { x, z, yaw };
    }

    knock(impulse) {              // go limp (blast, fall, or on request)
        if (this.state === 'RAGDOLL' || this.state === 'DEAD') return;
        this._pose(0);
        const v = V(this.vel.x, this.vy, this.vel.z);
        if (impulse) v.add(impulse);
        for (let i = 0; i < NJ; i++) this.prev[i].copy(this.joints[i]).addScaledVector(v, -STEP);
        this.state = 'RAGDOLL'; this.stateT = 0; this.rest = 0;
    }

    // ------------------------------------------------------------ per-frame
    // input: { keys, move: {x,y} (joystick), yaw, pitch }
    update(dt, t, input) {
        if (!this.spawned) return;
        this.t = t; this.fp = !!input.fp;
        this.injury = Math.max(0, this.injury - dt * 0.12);
        // ----- blast exposure (all shock fronts live inside windAt)
        // A conventional blast's positive phase lasts ~15 ms, shorter than a frame: sample the fields
        // finely inside the frame so the pulse is never missed.
        const pel = this.joints[J.PELVIS];
        let us = 0;
        const n = Math.max(1, Math.min(24, Math.ceil(dt / 0.002)));
        for (let k = 1; k <= n; k++) {
            ENV.now = t - dt + dt * k / n;
            windAt(pel.y, ENV.now, _wa, pel.x, pel.z); windBase(pel.y, ENV.now, _wb, pel.x, pel.z);
            us = Math.max(us, Math.hypot(_wa.x - _wb.x, _wa.y - _wb.y, _wa.z - _wb.z));
        }
        ENV.now = t;
        this.peakBlast = Math.max(us, this.peakBlast * Math.exp(-dt * 2));
        // injury per pulse: the peak air speed of the shock decides (≈ 100 m/s hurts, ≈ 250 m/s kills)
        const pu = this.pulse || (this.pulse = { on: false, max: 0, last: 0 });
        if (us > 25) { pu.on = true; pu.max = Math.max(pu.max, us); pu.last = t; }
        else if (pu.on && t - pu.last > 0.25) { this._hurt(clamp((pu.max - 40) * 0.45, 0, 160)); pu.on = false; pu.max = 0; }
        if (us > 14 && this.state !== 'RAGDOLL' && this.state !== 'DEAD') this.knock(null);
        if (us > 22 && t - this.ringT > 6) { this.ringT = t; playEarRing(clamp((us - 22) / 90, 0.15, 1)); }

        if (this.state === 'ALIVE') this._alive(dt, input);
        else if (this.state === 'GETUP') this._getup(dt, input);
        else this._ragdoll(dt);
        this._render();
        this._updateHud();
    }

    _hurt(d) {
        if (d <= 0 || this.state === 'DEAD') return;
        this.hp = Math.max(0, this.hp - d); this.injury = Math.min(1, this.injury + d / 40); this.lastHurt = this.t;
        if (this.hp <= 0) { this.knock(null); this.state = 'DEAD'; this.stateT = 0; }
    }

    // ------------------------------------------------------------ alive
    _alive(dt, input) {
        const k = input.keys || {};
        let mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + (input.move ? input.move.x : 0);
        let my = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + (input.move ? input.move.y : 0);
        const crouch = !!(k.KeyZ || k.ControlLeft);
        const sprint = !!(k.ShiftLeft || k.ShiftRight) && !crouch && my > 0;
        const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
        const sy = Math.sin(input.yaw), cy = Math.cos(input.yaw);
        const wish = (crouch ? 1.6 : sprint ? 6.2 : 3.3) * (l > 1 ? 1 : l);
        const dx = (-sy * my + cy * mx), dz = (-cy * my - sy * mx);
        const dl = Math.hypot(dx, dz) || 1;
        const tx = dx / dl * wish, tz = dz / dl * wish;
        const ra = this.air ? 1.2 : 9;
        this.vel.x = lerp(this.vel.x, tx, 1 - Math.exp(-ra * dt)); this.vel.z = lerp(this.vel.z, tz, 1 - Math.exp(-ra * dt));
        this.c = lerp(this.c, crouch ? 1 : 0, 1 - Math.exp(-9 * dt));

        // jump
        const jump = !!k.Space;
        if (jump && !this._jumpHeld && !this.air) { this.vy = 4.6; this.air = true; }
        this._jumpHeld = jump;

        this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
        this._collideWalls();
        const g = this._groundAt(this.pos.x, this.pos.z, this.pos.y);
        if (this.air || this.pos.y - g > 0.35) {
            this.air = true; this.vy -= CFG.GRAVITY * dt; this.pos.y += this.vy * dt;
            if (this.pos.y <= g) {
                const imp = -this.vy; this.pos.y = g; this.air = false; this.vy = 0;
                if (imp > 4) playBodyImpact(this.pos.x, this.pos.y, this.pos.z, clamp(imp / 14, 0.2, 1), true);
                if (imp > 9) this._hurt((imp - 9) * 8);
                if (this.state !== 'ALIVE') return;
                if (imp > 13) { this.knock(V(this.vel.x, 0, this.vel.z)); return; }
            }
        } else this.pos.y = lerp(this.pos.y, g, 1 - Math.exp(-18 * dt));

        const hs = Math.hypot(this.vel.x, this.vel.z);
        this.speed = hs;
        this.phase += hs * 1.8 * dt;
        // body turns toward where the camera looks once the difference gets large
        let dy = input.yaw - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += dy * (hs > 0.4 ? 1 - Math.exp(-10 * dt) : (Math.abs(dy) > 1.0 ? 1 - Math.exp(-5 * dt) : 0));
        this.camYaw = input.yaw; this.camPitch = input.pitch;
        this._pose(input.pitch);
        // footsteps when a foot lands
        if (!this.air && hs > 0.6) {
            for (let f = 0; f < 2; f++) {
                const c = Math.cos(this.phase + (f ? Math.PI : 0));
                if (this._prevCos[f] > 0 && c <= 0) playFootstep(this.pos.x, this.pos.y, this.pos.z, clamp(hs / 6, 0.25, 1), sprint ? 1 : 0);
                this._prevCos[f] = c;
            }
        }
    }

    _groundAt(x, z, feetY) {
        let g = gnd(x, z);
        for (const s of this.ctx.targets.structures) {
            if (!s.alive) continue;
            const b = s.box;
            if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.max.y <= feetY + 0.5 && b.max.y > g) g = b.max.y;
        }
        return g;
    }
    _collideWalls() {
        const r = 0.38, y0 = this.pos.y;
        for (const s of this.ctx.targets.structures) {
            if (!s.alive) continue;
            const b = s.box;
            if (b.max.y <= y0 + 0.5 || b.min.y > y0 + 1.7) continue;
            const x = this.pos.x, z = this.pos.z;
            if (x < b.min.x - r || x > b.max.x + r || z < b.min.z - r || z > b.max.z + r) continue;
            const px0 = x - (b.min.x - r), px1 = (b.max.x + r) - x, pz0 = z - (b.min.z - r), pz1 = (b.max.z + r) - z;
            const m = Math.min(px0, px1, pz0, pz1);
            if (m === px0) this.pos.x = b.min.x - r; else if (m === px1) this.pos.x = b.max.x + r;
            else if (m === pz0) this.pos.z = b.min.z - r; else this.pos.z = b.max.z + r;
        }
    }
    _pose(pitch) {
        poseInto({ x: this.pos.x, z: this.pos.z, gy: this.pos.y, yaw: this.yaw, speed: this.speed, c: this.c, phase: this.phase, air: this.air, pitch: pitch || 0, gfn: gnd }, this.joints);
        for (let i = 0; i < NJ; i++) this.prev[i].copy(this.joints[i]);
    }

    // ------------------------------------------------------------ ragdoll
    _ragdoll(dt) {
        this.stateT += dt;
        const n = Math.min(10, Math.max(1, Math.round(dt / STEP))), h = dt / n;
        let hit = 0;
        const U = this._air || (this._air = Array.from({ length: NJ }, () => V()));
        for (let s = 0; s < n; s++) {
            // air velocity at each joint at this substep's time (the shock passes within a few ms)
            ENV.now = this.t - dt + h * (s + 1);
            for (let i = 0; i < NJ; i++) { const p = this.joints[i]; windAt(p.y, ENV.now, _wa, p.x, p.z); U[i].set(_wa.x, _wa.y, _wa.z); }
            hit = Math.max(hit, this._step(h, U));
        }
        ENV.now = this.t;
        // sound + injury from the hardest contact this frame
        if (hit > 3 && this.t - this.sndT > 0.12) {
            this.sndT = this.t; const p = this.joints[J.CHEST];
            playBodyImpact(p.x, p.y, p.z, clamp(hit / 18, 0.15, 1), false);
        }
        // is it lying still?
        let ke = 0; for (let i = 0; i < NJ; i++) ke += this.joints[i].distanceTo(this.prev[i]) / STEP;
        ke /= NJ;
        this.rest = ke < 0.7 ? this.rest + dt : 0;
        if (this.state === 'RAGDOLL' && this.hp > 0 && this.stateT > 2.0 && this.rest > 0.9) {
            this.state = 'GETUP'; this.stateT = 0;
            for (let i = 0; i < NJ; i++) this.snap[i].copy(this.joints[i]);
            const pel = this.joints[J.PELVIS];
            this.pos.set(pel.x, gnd(pel.x, pel.z), pel.z); this.vel.set(0, 0, 0); this.vy = 0; this.air = false; this.speed = 0; this.c = 0.4; this.phase = 0;
            // face the way the head was looking so the view carries over
            const f = this._headLook(_b);
            this.yaw = Math.atan2(-f.x, -f.z); this.camYaw = this.yaw; this.camPitch = 0;
        }
    }

    _step(h, U) {
        const P = this.joints, Q = this.prev;
        let hit = 0;
        for (let i = 0; i < NJ; i++) {
            const p = P[i], q = Q[i];
            _a.subVectors(p, q).multiplyScalar(1 / h);                  // velocity
            _a.y -= CFG.GRAVITY * h;
            _b.subVectors(U[i], _a);                                    // air velocity relative to the body part
            const k = DRAG[i] * _b.length();      // quadratic drag: rate = ½ρ·Cd·A/m · |Δu|
            _a.addScaledVector(_b, 1 - Math.exp(-k * h));
            _a.multiplyScalar(0.9985);
            q.copy(p); p.addScaledVector(_a, h);
        }
        if (!this._touch) this._touch = new Uint8Array(NJ);
        this._touch.fill(0);
        for (let it = 0; it < 6; it++) {
            for (let l = 0; l < LINKS.length; l++) {
                const [a, b, st] = LINKS[l];
                this._pull(P[a], P[b], REST.links[l], 1 / MASS[a], 1 / MASS[b], st, false);
            }
            for (let l = 0; l < MINS.length; l++) { const [a, b] = MINS[l]; this._pull(P[a], P[b], REST.mins[l], 1 / MASS[a], 1 / MASS[b], 1, true); }
            hit = Math.max(hit, this._collide(h));
        }
        // Coulomb friction, once per step: a node resting on the ground loses μ·g·h of horizontal speed
        const dv = 0.7 * CFG.GRAVITY * h;
        for (let i = 0; i < NJ; i++) {
            if (!this._touch[i]) continue;
            const p = P[i], q = Q[i], vx = (p.x - q.x) / h, vz = (p.z - q.z) / h, sp = Math.hypot(vx, vz);
            if (sp < 1e-4) continue;
            const k = Math.max(0, sp - dv) / sp;
            q.x = p.x - vx * k * h; q.z = p.z - vz * k * h;
        }
        return hit;
    }
    _pull(a, b, len, wa, wb, k, onlyMin) {
        _c.subVectors(b, a); const d = _c.length() || 1e-6;
        if (onlyMin && d >= len) return;
        const diff = (d - len) / d * k, w = wa + wb;
        a.addScaledVector(_c, diff * wa / w); b.addScaledVector(_c, -diff * wb / w);
    }
    _collide(h) {
        let hit = 0;
        const P = this.joints, Q = this.prev, S = this.ctx.targets.structures;
        if (!this._touch) this._touch = new Uint8Array(NJ);
        for (let i = 0; i < NJ; i++) {
            const p = P[i], q = Q[i], r = RAD[i];
            // buildings and tanks: push out along the shallowest axis
            for (let s = 0; s < S.length; s++) {
                const st = S[s]; if (!st.alive) continue;
                const b = st.box;
                if (p.x < b.min.x - r || p.x > b.max.x + r || p.z < b.min.z - r || p.z > b.max.z + r || p.y < b.min.y - r || p.y > b.max.y + r) continue;
                const d = [p.x - (b.min.x - r), (b.max.x + r) - p.x, p.z - (b.min.z - r), (b.max.z + r) - p.z, (b.max.y + r) - p.y];
                let m = 0; for (let k = 1; k < 5; k++) if (d[k] < d[m]) m = k;
                const vx = (p.x - q.x) / h, vy = (p.y - q.y) / h, vz = (p.z - q.z) / h;
                let vn = 0;
                if (m === 0) { p.x = b.min.x - r; vn = vx; q.x = p.x + vx * h * 0.25; }
                else if (m === 1) { p.x = b.max.x + r; vn = -vx; q.x = p.x + vx * h * 0.25; }
                else if (m === 2) { p.z = b.min.z - r; vn = vz; q.z = p.z + vz * h * 0.25; }
                else if (m === 3) { p.z = b.max.z + r; vn = -vz; q.z = p.z + vz * h * 0.25; }
                else { p.y = b.max.y + r; vn = -vy; q.y = p.y + vy * h * 0.25; }
                if (vn > 6) { this._hurt((vn - 6) * MASS[i] * 0.12 * (this.state === 'DEAD' ? 0 : 1)); hit = Math.max(hit, vn); }
            }
            // terrain
            const gy = gnd(p.x, p.z) + r;
            if (p.y < gy) {
                const vy = (p.y - q.y) / h;
                p.y = gy;
                q.y = p.y - Math.max(0, -vy) * 0.22 * h;      // small bounce: 22 % of the vertical speed comes back
                this._touch[i] = 1;
                if (-vy > 7 && this.state !== 'DEAD') this._hurt((-vy - 7) * MASS[i] * 0.12);
                hit = Math.max(hit, -vy);
            }
        }
        return hit;
    }

    _headLook(out) {                // direction the head faces in ragdoll (-Z of the head basis)
        _a.subVectors(this.joints[J.RSH], this.joints[J.LSH]);
        _b.subVectors(this.joints[J.HEAD], this.joints[J.NECK]);
        _c.crossVectors(_a, _b).normalize();               // back direction
        return out.copy(_c).multiplyScalar(-1);
    }

    _getup(dt, input) {
        this.stateT += dt;
        const k = smoothstep(0, 1, this.stateT / 0.9);
        this.speed = 0; this.camYaw = input.yaw; this.camPitch = input.pitch;
        this.c = lerp(0.4, 0, k);
        const tmp = this._tmp || (this._tmp = Array.from({ length: NJ }, () => V()));
        poseInto({ x: this.pos.x, z: this.pos.z, gy: this.pos.y, yaw: this.yaw, speed: 0, c: this.c, phase: 0, air: false, pitch: 0, gfn: gnd }, tmp);
        for (let i = 0; i < NJ; i++) { this.joints[i].lerpVectors(this.snap[i], tmp[i], k); this.prev[i].copy(this.joints[i]); }
        if (this.stateT >= 0.9) { this.state = 'ALIVE'; this.yaw = input.yaw; }
    }

    // ------------------------------------------------------------ rendering
    _render() {
        const J_ = this.joints, B = this.body;
        const set = (mesh, m) => { mesh.matrix.copy(m); mesh.matrixAutoUpdate = false; mesh.matrixWorldNeedsUpdate = true; };
        for (const bn of B.bones) {
            const a = J_[bn.a], b = J_[bn.b];
            _a.subVectors(b, a); const len = _a.length() || 1e-4;
            _q.setFromUnitVectors(_yAxis, _a.multiplyScalar(1 / len));
            _p.addVectors(a, b).multiplyScalar(0.5); _s.set(1, len, 1);
            set(bn.m, _m.compose(_p, _q, _s));
        }
        for (const bl of B.balls) { const r = bl.mesh.userData.r; set(bl.mesh, _m.compose(J_[bl.j], _q.identity(), _s.set(r, r, r))); }
        // torso frame (chest, vest, pouches) and pelvis
        _a.subVectors(J_[J.RSH], J_[J.LSH]); _b.subVectors(J_[J.NECK], J_[J.PELVIS]);
        basis(_a, _b, _m);
        const place = (mesh, o, ox, oy, oz) => {
            _c.set(ox, oy, oz).applyMatrix4(_m2.copy(_m).setPosition(0, 0, 0)); _p.copy(o).add(_c);
            set(mesh, _m2.copy(_m).setPosition(_p));
        };
        _d.lerpVectors(J_[J.CHEST], J_[J.NECK], -0.1);
        place(B.chest, _d, 0, 0, 0); place(B.vest, _d, 0, -0.03, -0.015);
        B.pouches.forEach(pc => place(pc, _d, pc.userData.x, -0.10, -0.145));
        place(B.pelvis, J_[J.PELVIS], 0, 0, 0); place(B.belt, J_[J.PELVIS], 0, 0.1, 0);
        // head
        _a.subVectors(J_[J.RSH], J_[J.LSH]); _b.subVectors(J_[J.HEAD], J_[J.NECK]); basis(_a, _b, _m);
        set(B.head, _m2.copy(_m).setPosition(J_[J.HEAD]));
        // boots
        for (let f = 0; f < 2; f++) {
            const kn = J_[f ? J.RKN : J.LKN], fo = J_[f ? J.RFO : J.LFO];
            _a.subVectors(J_[J.RHIP], J_[J.LHIP]); _b.subVectors(kn, fo); basis(_a, _b, _m);
            _c.set(0, -0.03, -0.06).applyMatrix4(_m2.copy(_m).setPosition(0, 0, 0)); _p.copy(fo).add(_c);
            set(B.boots[f], _m2.copy(_m).setPosition(_p));
        }
        // the camera sits inside the head in first person, so hide it there
        B.head.visible = !this.fp;
    }

    // ------------------------------------------------------------ camera
    // first person (eye in the head) or third person (behind the shoulders)
    applyCamera(cam, dt, rig) {
        const J_ = this.joints;
        if (this.thirdPerson) {
            const pv = _c.copy(J_[J.CHEST]);
            const yaw = rig.yaw, pitch = rig.pitch;
            _d.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
            const dist = 3.0;
            _a.copy(pv).addScaledVector(_d, -dist);
            const g = gnd(_a.x, _a.z) + 0.3; if (_a.y < g) _a.y = g;
            cam.position.copy(_a); cam.lookAt(pv.x, pv.y + 0.15, pv.z);
            this.camQ.copy(cam.quaternion);
            return;
        }
        const head = J_[J.HEAD];
        if (this.state === 'ALIVE' || this.state === 'GETUP') {
            const yaw = rig.yaw, pitch = rig.pitch;
            cam.rotation.order = 'YXZ'; cam.rotation.set(pitch, yaw, 0);
            _d.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
            cam.position.copy(head).addScaledVector(_d, 0.11); cam.position.y += 0.035;
            this.camQ.copy(cam.quaternion);
        } else {
            // tumbling: the camera is rigidly attached to the head
            _a.subVectors(J_[J.RSH], J_[J.LSH]); _b.subVectors(head, J_[J.NECK]); basis(_a, _b, _m);
            _q.setFromRotationMatrix(_m);
            this.camQ.slerp(_q, 1 - Math.exp(-16 * dt));
            cam.quaternion.copy(this.camQ);
            _d.set(0, 0, -1).applyQuaternion(this.camQ);
            cam.position.copy(head).addScaledVector(_d, 0.11);
            // keep the eye above the ground
            const g = gnd(cam.position.x, cam.position.z) + 0.12; if (cam.position.y < g) cam.position.y = g;
            // hand the view back: yaw/pitch follow the head so standing up continues from here
            rig.yaw = Math.atan2(-_d.x, -_d.z); rig.pitch = clamp(Math.asin(clamp(_d.y, -1, 1)), -1.2, 1.2);
        }
    }

    // ------------------------------------------------------------ HUD
    _updateHud() {
        const hp = Math.round(this.hp), st = this.state === 'DEAD' ? 'DEAD' : (this.state === 'RAGDOLL' ? 'DOWN' : 'OK');
        const sig = hp + st + Math.round(this.injury * 20);
        if (this._hud.sig === sig && this.t - (this._hud.t || 0) < 0.1) return;
        this._hud = { sig, t: this.t };
        const root = document.getElementById('pl-hud'); if (!root) return;
        root.querySelector('#pl-hp i').style.width = hp + '%';
        root.querySelector('#pl-hp b').textContent = hp;
        root.querySelector('#pl-st').textContent = st === 'DEAD' ? 'GUGUR' : st === 'DOWN' ? 'TERJATUH' : (this.air ? 'MELAYANG' : '');
        const vig = document.getElementById('pl-vig');
        if (vig) vig.style.opacity = clamp(this.injury * 0.9 + (this.hp < 35 ? (35 - this.hp) / 60 : 0), 0, 0.85);
        const dead = document.getElementById('pl-dead'); if (dead) dead.hidden = st !== 'DEAD';
    }
}

