import * as THREE from 'three';
import { gnd, clamp, lerp, smoothstep } from '../game/config.js';

// ---------------------------------------------------------------------------
// Cinematic camera: an automatic director that films whatever is happening.
//
// It reads the world every frame and decides which "act" the story is in, most urgent first:
//   BLAST   a warhead just went off            (hard cut: far, silent flash, the sound follows)
//   IMPACT  something lands in the next seconds (black & white, the world goes quiet)
//   LAUNCH  one of our rounds just left         (hard cut at ignition)
//   FLIGHT  a round is in the air
//   AFTER   smoke and fire after an impact
//   PREP    a launcher is deploying / aiming
//   IDLE    establishing shots of the battery and the land
// Each act has a small library of shots (lens, height, move). A shot runs 4–7 s; shots inside an
// act are joined by a slow eased glide when the two cameras are close, otherwise by a cut, the
// way an editor would. Key beats (ignition, detonation, the last seconds before impact) always
// cut. The director also asks for: letterbox, grade (colour / black & white), fade, a short
// slow motion at detonation, an audio duck before impact, and a caption.
// ---------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const easeOut = (u) => 1 - Math.pow(1 - u, 3);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _box = new THREE.Box3();

const LAUNCHER_BUSY = new Set(['JACKS', 'ERECT', 'IGNITE', 'DEPLOY', 'AIM', 'FIRING', 'LOWER', 'STOW']);
const ACT_RANK = { BLAST: 7, IMPACT: 6, LAUNCH: 5, FLIGHT: 4, AFTER: 3, PREP: 2, IDLE: 1 };
// how a shot is "recorded": film (letterbox, grade), hand (film, hand-held and shaky), news, dash, onboard
const STYLE = { onboard: 'onboard', newsZoom: 'news', dashcam: 'dash', cctv: 'cctv', phone: 'phone', vlog: 'phone', interview: 'interview' };
const CIV_SHOTS = new Set(['phone', 'vlog', 'interview', 'crowd']);

// smooth pseudo-random wobble for a hand-held camera
function wobble(t, s) {
    return [Math.sin(t * 1.3 + s) * 0.6 + Math.sin(t * 2.9 + s * 2) * 0.3 + Math.sin(t * 7.1 + s * 3) * 0.1,
        Math.sin(t * 1.1 + s * 5) * 0.6 + Math.sin(t * 3.3 + s * 7) * 0.3 + Math.sin(t * 6.7 + s * 11) * 0.1];
}
// keep a camera above the ground and with a clear line to what it looks at
function clearView(pos, look, minH = 1.2) {
    pos.y = Math.max(pos.y, gnd(pos.x, pos.z) + minH);
    for (let k = 0; k < 12; k++) {
        let blocked = false;
        for (let i = 1; i < 10; i++) {
            const u = i / 10;
            _a.lerpVectors(pos, look, u);
            if (gnd(_a.x, _a.z) + 0.8 > _a.y) { blocked = true; break; }
        }
        if (!blocked) return pos;
        pos.y += 6;
    }
    return pos;
}
// is the line from the camera to what it frames blocked by another vehicle?
function occluded(pos, look, tels, self) {
    const seg = _a.subVectors(look, pos), L2 = seg.lengthSq();
    if (L2 < 1) return false;
    for (const tl of tels || []) {
        if (tl === self || tl.dead) continue;
        const info = tl._cine || launcherInfo(tl);
        const c = tl.root.position;
        const u = clamp(((c.x - pos.x) * seg.x + (c.y + info.h * 0.5 - pos.y) * seg.y + (c.z - pos.z) * seg.z) / L2, 0, 1);
        if (u > 0.97) continue;
        const dx = pos.x + seg.x * u - c.x, dy = pos.y + seg.y * u - (c.y + info.h * 0.5), dz = pos.z + seg.z * u - c.z;
        if (dx * dx + dy * dy + dz * dz < (info.r * 0.85) ** 2) return true;
    }
    return false;
}
// horizontal unit vector, falling back to a given direction
function flat(v, fb) { _b.set(v.x, 0, v.z); if (_b.lengthSq() < 1e-6) _b.copy(fb || _b.set(1, 0, 0)); return _b.normalize().clone(); }
const side = (h) => new THREE.Vector3(-h.z, 0, h.x);
// a launcher's frame and size (cached)
function launcherInfo(tel) {
    if (!tel._cine) {
        _box.setFromObject(tel.root);
        const s = _box.getSize(new THREE.Vector3());
        tel._cine = { r: Math.max(3, Math.max(s.x, s.z) * 0.5), h: Math.max(2, s.y) };
    }
    const yaw = Number.isFinite(tel.yaw) ? tel.yaw : tel.root.rotation.y;
    const fwd = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    return { c: tel.root.position, fwd, rgt: new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), ...tel._cine };
}
function heading(m) {
    if (m.vel && m.vel.lengthSq() > 1) return m.vel.clone().normalize();
    if (m.dir) return m.dir.clone();
    return new THREE.Vector3(1, 0, 0);
}
function targetOf(m) { return m.target || m.goal || null; }
function timeToImpact(m) {
    const T = targetOf(m); if (!T) return 99;
    const sp = m.vel ? m.vel.length() : 0;
    return sp > 1 ? m.pos.distanceTo(T) / sp : 99;
}

// ---------------------------------------------------------------- shots
// A shot is built once (it fixes its anchors) and evaluated every frame: ev(u, t) fills this.o
// with { pos, look, fov, roll, hand }. u runs 0 → 1 over the shot's duration.
class Shot {
    constructor(type, act, subj, dur) {
        this.type = type; this.act = act; this.subj = subj; this.dur = dur; this.t = 0;
        this.o = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, roll: 0, hand: 0, up: null };
        this.seed = Math.random() * 100;
        this.mono = 0; this.glide = true;
    }
    get alive() {
        const s = this.subj;
        // fixed cameras (CCTV, a dashcam, a news crew) keep rolling when their subject is gone
        if (this.style && WITNESS.has(this.style)) return s && s.cctvB ? s.cctvB.alive : true;
        if (s && s.m) return s.m.alive !== false;
        if (s && s.tel) return !s.tel.dead;
        if (s && s.cctvB) return s.cctvB.alive;
        return true;
    }
}

const SHOTS = {
    // ---- a launcher (PREP / IDLE)
    heroLow(S) {
        const L = launcherInfo(S.tel), a = rnd(-0.9, 0.9), d = L.r * rnd(1.6, 2.2);
        const dir = L.fwd.clone().multiplyScalar(Math.cos(a)).addScaledVector(L.rgt, Math.sin(a) * (S.sd || 1));
        const p0 = L.c.clone().addScaledVector(dir, d); p0.y = gnd(p0.x, p0.z) + 0.7;
        return (o, u) => {
            o.pos.copy(p0).lerp(L.c, 0.22 * ease(u)); o.pos.y = gnd(o.pos.x, o.pos.z) + 0.7 + u * 0.4;
            o.look.copy(L.c).addScaledVector(UP, L.h * 0.55);
            o.fov = 34; o.hand = 0.004;
        };
    },
    crane(S) {
        const L = launcherInfo(S.tel), sd = S.sd || 1;
        const base = L.c.clone().addScaledVector(L.fwd, -L.r * 1.4).addScaledVector(L.rgt, sd * L.r * 1.3);
        return (o, u) => {
            const e = ease(u);
            o.pos.copy(base).addScaledVector(L.rgt, sd * L.r * 0.3 * e); o.pos.y = gnd(base.x, base.z) + lerp(1.4, L.h * 2.6 + 4, e);
            o.look.copy(L.c).addScaledVector(UP, L.h * lerp(0.9, 0.4, e));
            o.fov = 42; o.hand = 0.0015;
        };
    },
    tele(S) {
        const L = launcherInfo(S.tel), a = rnd(0.6, 2.5) * (S.sd || 1), d = L.r * rnd(14, 22);
        const p0 = L.c.clone().addScaledVector(L.fwd, Math.cos(a) * d).addScaledVector(L.rgt, Math.sin(a) * d); p0.y = gnd(p0.x, p0.z) + 1.6;
        const look0 = L.c.clone().addScaledVector(UP, L.h * 0.5);
        clearView(p0, look0, 1.6);
        const pan = L.rgt.clone().multiplyScalar(L.r * 0.5 * (S.sd || 1));
        return (o, u) => {
            o.pos.copy(p0);
            o.look.copy(look0).addScaledVector(pan, ease(u) * 2 - 1);
            o.fov = clamp(2 * Math.atan(L.r * 1.5 / d) * 57.3, 5, 18); o.hand = 0.0007;
        };
    },
    detail(S) {
        const L = launcherInfo(S.tel);
        const cr = new THREE.Vector3(); (S.tel.cradle || S.tel.root).getWorldPosition(cr);
        const sd = S.sd || 1;
        const p0 = cr.clone().addScaledVector(L.rgt, sd * rnd(3.5, 5)).addScaledVector(L.fwd, rnd(-2, 2)); p0.y = Math.max(cr.y + rnd(-0.5, 1.2), gnd(p0.x, p0.z) + 0.8);
        const slide = L.fwd.clone().multiplyScalar(rnd(1.5, 2.5) * (S.sd || 1));
        return (o, u) => {
            o.pos.copy(p0).addScaledVector(slide, ease(u));
            o.look.copy(cr).addScaledVector(L.fwd, 1.5).addScaledVector(slide, ease(u) * 0.6);
            o.fov = 26; o.hand = 0.002;
        };
    },
    orbit(S) {
        const L = launcherInfo(S.tel), a0 = rnd(0, Math.PI * 2), sweep = rnd(0.5, 0.8) * (S.sd || 1), d = L.r * rnd(2.3, 3);
        return (o, u) => {
            const a = a0 + sweep * ease(u);
            o.pos.copy(L.c).addScaledVector(L.fwd, Math.cos(a) * d).addScaledVector(L.rgt, Math.sin(a) * d);
            o.pos.y = gnd(o.pos.x, o.pos.z) + L.h * 0.8 + 1;
            o.look.copy(L.c).addScaledVector(UP, L.h * 0.5);
            o.fov = 38; o.hand = 0.001;
        };
    },
    // ---- the battery and the land (IDLE)
    rowDolly(S) {
        const c = S.center, dirA = rnd(0, Math.PI * 2), h = new THREE.Vector3(Math.cos(dirA), 0, Math.sin(dirA)), sd = side(h);
        const p0 = c.clone().addScaledVector(sd, rnd(55, 80)).addScaledVector(h, -30);
        return (o, u) => {
            o.pos.copy(p0).addScaledVector(h, 60 * u); o.pos.y = gnd(o.pos.x, o.pos.z) + 2.2;
            o.look.copy(o.pos).addScaledVector(sd, -60); o.look.y = gnd(o.look.x, o.look.z) + 3;
            o.fov = 30; o.hand = 0.0012;
        };
    },
    vista(S) {
        const c = S.center, a = rnd(0, Math.PI * 2), d = rnd(380, 520);
        const p0 = c.clone().add(new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d)); p0.y = gnd(p0.x, p0.z) + rnd(40, 80);
        const drift = side(flat(c.clone().sub(p0))).multiplyScalar(rnd(40, 60) * (S.sd || 1));
        return (o, u) => {
            o.pos.copy(p0).addScaledVector(drift, u);
            o.look.copy(c); o.look.y += 4;
            o.fov = 32; o.hand = 0;
        };
    },
    // ---- a launch (LAUNCH)
    padLow(S) {
        const m = S.m, base = S.base.clone();
        const h = flat(heading(m)), sd = side(h).multiplyScalar(S.sd || 1);
        const p0 = base.clone().addScaledVector(sd, rnd(45, 70)).addScaledVector(h, rnd(-35, -15)); p0.y = gnd(p0.x, p0.z) + 1.3;
        return (o, u) => {
            o.pos.copy(p0);
            // keep the round in the upper third, and the pad in the frame as long as possible
            o.look.lerpVectors(base, m.alive ? m.pos : base, 0.72); o.look.y += 3;
            const ang = Math.atan2((m.alive ? m.pos.y : base.y) - p0.y, p0.distanceTo(base));
            o.fov = clamp(40 + ang * 30, 40, 72); o.hand = 0.003;
        };
    },
    teleTrack(S) {
        const m = S.m, base = S.base.clone();
        const h = flat(heading(m));
        const p0 = base.clone().addScaledVector(side(h), rnd(420, 640) * (S.sd || 1)).addScaledVector(h, rnd(-200, 50)); p0.y = gnd(p0.x, p0.z) + 2.5;
        clearView(p0, base, 2.5);
        const look = base.clone();
        return (o, u, dt) => {
            o.pos.copy(p0);
            if (m.alive) look.lerp(m.pos, 1 - Math.exp(-dt * 3));
            o.look.copy(look);
            o.fov = clamp(2 * Math.atan(28 / Math.max(50, p0.distanceTo(look))) * 57.3, 3, 20); o.hand = 0.0006;
        };
    },
    underChase(S) {
        const m = S.m, off = new THREE.Vector3(), sd0 = S.sd || 1;
        let init = false;
        return (o, u, dt) => {
            const v = heading(m);
            const s = side(flat(v)).multiplyScalar(sd0);
            const want = new THREE.Vector3().addScaledVector(v, -26).addScaledVector(s, 9); want.y -= 4;
            if (!init) { off.copy(want); init = true; }
            off.lerp(want, 1 - Math.exp(-dt * 2));
            o.pos.copy(m.pos).add(off);
            o.look.copy(m.pos).addScaledVector(v, 25);
            o.fov = 56; o.hand = 0.002; o.roll = Math.sin(u * 3) * 0.04;
        };
    },
    skyWide(S) {
        const m = S.m, base = S.base.clone();
        const h = flat(heading(m));
        const p0 = base.clone().addScaledVector(side(h), rnd(650, 850) * (S.sd || 1)).addScaledVector(h, rnd(100, 300)); p0.y = gnd(p0.x, p0.z) + 25;
        clearView(p0, base, 25);
        return (o, u) => {
            o.pos.copy(p0);
            o.look.lerpVectors(base, m.alive ? m.pos : base, 0.5); o.look.y += 60;
            o.fov = 52; o.hand = 0;
        };
    },
    // ---- in flight (FLIGHT)
    parallel(S) {
        const m = S.m, off = new THREE.Vector3(), sd0 = S.sd || 1;
        let init = false;
        return (o, u, dt) => {
            const v = heading(m);
            const s = side(flat(v)).multiplyScalar(sd0);
            const want = new THREE.Vector3().addScaledVector(s, 30).addScaledVector(v, lerp(-6, 8, u)); want.y += 5;
            if (!init) { off.copy(want); init = true; }
            off.lerp(want, 1 - Math.exp(-dt * 1.5));
            o.pos.copy(m.pos).add(off);
            const gy = gnd(o.pos.x, o.pos.z) + 3; if (o.pos.y < gy) o.pos.y = gy;
            o.look.copy(m.pos).addScaledVector(v, 10);
            o.fov = 44; o.hand = 0.0015; o.roll = sd0 * 0.05;
        };
    },
    overShoulder(S) {
        const m = S.m, off = new THREE.Vector3();
        let init = false;
        return (o, u, dt) => {
            const T = targetOf(m) || m.pos;
            const h = flat(new THREE.Vector3().subVectors(T, m.pos), flat(heading(m)));
            const want = new THREE.Vector3().addScaledVector(h, -36).addScaledVector(side(h), 12); want.y += 14;
            if (!init) { off.copy(want); init = true; }
            off.lerp(want, 1 - Math.exp(-dt * 1.4));
            o.pos.copy(m.pos).add(off);
            const gy = gnd(o.pos.x, o.pos.z) + 3; if (o.pos.y < gy) o.pos.y = gy;
            o.look.copy(m.pos).addScaledVector(h, 70); o.look.y -= 22;
            o.fov = 54; o.hand = 0.001;
        };
    },
    groundTele(S) {
        const m = S.m, T = (targetOf(m) || m.pos).clone();
        const h = flat(new THREE.Vector3().subVectors(T, m.pos), flat(heading(m)));
        const p0 = T.clone().addScaledVector(side(h), rnd(350, 600) * (S.sd || 1)).addScaledVector(h, rnd(-300, -100)); p0.y = gnd(p0.x, p0.z) + 2;
        const look = m.pos.clone();
        return (o, u, dt) => {
            o.pos.copy(p0);
            if (m.alive) look.lerp(m.pos, 1 - Math.exp(-dt * 4));
            o.look.copy(look);
            o.fov = clamp(2 * Math.atan(45 / Math.max(80, p0.distanceTo(look))) * 57.3, 2.5, 24); o.hand = 0.0008;
        };
    },
    flyBy(S) {
        // a camera waiting ahead on the path: the round comes at it and passes close by
        const m = S.m, v = heading(m);
        const sp = Math.max(30, m.vel ? m.vel.length() : 30);
        const p0 = m.pos.clone().addScaledVector(v, sp * 3.2).addScaledVector(side(flat(v)), rnd(18, 30) * (S.sd || 1));
        p0.y += rnd(-4, 6); p0.y = Math.max(p0.y, gnd(p0.x, p0.z) + 3);
        return (o) => {
            o.pos.copy(p0);
            o.look.copy(m.alive ? m.pos : p0.clone().addScaledVector(v, 40));
            o.fov = 40; o.hand = 0.001;
        };
    },
    // ---- the last seconds before impact (IMPACT): black and white, quiet
    targetWait(S) {
        const m = S.m, T = targetOf(m).clone();
        const h = flat(new THREE.Vector3().subVectors(T, m.pos), flat(heading(m)));
        const d = rnd(260, 380);
        const p0 = T.clone().addScaledVector(side(h), d * (S.sd || 1)).addScaledVector(h, -d * 0.35); p0.y = gnd(p0.x, p0.z) + 4;
        clearView(p0, T, 4);
        return (o, u) => {
            o.pos.copy(p0).lerp(T, 0.06 * ease(u));
            // horizon and target low in the frame, room above for the round to fall into
            o.look.copy(T); o.look.y += 14;
            o.fov = 2 * Math.atan(40 / d) * 57.3; o.hand = 0.0008;
        };
    },
    targetClose(S) {
        const m = S.m, T = targetOf(m).clone();
        const h = flat(new THREE.Vector3().subVectors(T, m.pos), flat(heading(m)));
        const p0 = T.clone().addScaledVector(h, rnd(90, 130)).addScaledVector(side(h), rnd(-40, 40)); p0.y = gnd(p0.x, p0.z) + 1.4;
        clearView(p0, T, 1.4);
        return (o, u) => {
            o.pos.copy(p0).lerp(T, 0.12 * ease(u));
            o.look.copy(T); o.look.y += 18;
            o.fov = 50; o.hand = 0.0025;
        };
    },
    // ---- the detonation (BLAST)
    blastFar(S) {
        const P = S.p.clone(), dirH = S.from ? flat(new THREE.Vector3().subVectors(S.from, P)) : new THREE.Vector3(Math.cos(rnd(0, 6.3)), 0, Math.sin(rnd(0, 6.3)));
        const d = rnd(750, 1050);
        const p0 = P.clone().addScaledVector(dirH, d).addScaledVector(side(dirH), rnd(-150, 150)); p0.y = gnd(p0.x, p0.z) + 6;
        const look0 = P.clone().addScaledVector(UP, 70);
        clearView(p0, P, 6);
        return (o, u) => {
            o.pos.copy(p0);
            o.look.copy(look0); o.look.y += u * 25;
            o.fov = 2 * Math.atan(120 / d) * 57.3; o.hand = 0.0006;
        };
    },
    blastLow(S) {
        const P = S.p.clone(), a = rnd(0, Math.PI * 2), d = rnd(230, 320);
        const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const p0 = P.clone().addScaledVector(dir, d); p0.y = gnd(p0.x, p0.z) + 1.1;
        clearView(p0, P, 1.1);
        return (o, u) => {
            o.pos.copy(p0).lerp(P, 0.1 * ease(u)); o.pos.y = Math.max(o.pos.y, gnd(o.pos.x, o.pos.z) + 1.1);
            o.look.copy(P); o.look.y += lerp(30, 60, u);
            o.fov = 40; o.hand = 0.002;
        };
    },
    blastOrbit(S) {
        const P = S.p.clone(), a0 = rnd(0, Math.PI * 2), sw = rnd(0.35, 0.5) * (S.sd || 1), d = rnd(420, 520);
        return (o, u) => {
            const a = a0 + sw * ease(u);
            o.pos.set(P.x + Math.cos(a) * d, 0, P.z + Math.sin(a) * d); o.pos.y = Math.max(gnd(o.pos.x, o.pos.z) + 30, P.y + 45);
            o.look.copy(P); o.look.y += 50;
            o.fov = 34; o.hand = 0;
        };
    },
    // ---- after the impact (AFTER)
    smokeWide(S) {
        const P = S.p.clone(), a = rnd(0, Math.PI * 2), d = rnd(800, 1000);
        const p0 = new THREE.Vector3(P.x + Math.cos(a) * d, 0, P.z + Math.sin(a) * d); p0.y = gnd(p0.x, p0.z) + 25;
        clearView(p0, P, 25);
        return (o, u) => {
            o.pos.copy(p0);
            o.look.copy(P); o.look.y += lerp(40, 110, ease(u));
            o.fov = 26; o.hand = 0;
        };
    },
    lowDrift(S) {
        const P = S.p.clone(), a = rnd(0, Math.PI * 2), d = rnd(130, 190);
        const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), s = side(dir).multiplyScalar(rnd(25, 40) * (S.sd || 1));
        return (o, u) => {
            o.pos.copy(P).addScaledVector(dir, d).addScaledVector(s, ease(u) * 2 - 1); o.pos.y = gnd(o.pos.x, o.pos.z) + 2.4;
            o.look.copy(P); o.look.y += 22;
            o.fov = 44; o.hand = 0.0022;
        };
    },
    highLook(S) {
        const P = S.p.clone(), a = rnd(0, Math.PI * 2);
        return (o, u) => {
            const r = lerp(320, 260, ease(u));
            o.pos.set(P.x + Math.cos(a) * r, 0, P.z + Math.sin(a) * r); o.pos.y = P.y + lerp(220, 180, u);
            o.look.copy(P);
            o.fov = 38; o.hand = 0;
        };
    },
    // ---- footage styles ---------------------------------------------------------------
    // ONBOARD: a camera bolted to the airframe. Rear-facing body cam while the motor burns (the
    // plume and the shrinking ground), nose cam on the warhead once it has separated.
    onboard(S) {
        const m = S.m, up = new THREE.Vector3();
        return (o) => {
            const q = m.model && m.model.root ? m.model.root.quaternion : null;
            const dir = m.dir ? m.dir.clone() : heading(m);
            // nose camera once it is coming down (the target grows in the frame); body camera looking back while it climbs
            const late = m.phase !== 'BOOST' && m.phase !== 'IGNITION' && m.vel && m.vel.y < -3;
            const sp = m.spec || { r: 0.3, camY: 3, noseCam: 4 };
            if (!late) {
                const out = q ? new THREE.Vector3(1, 0, 0).applyQuaternion(q).normalize() : side(flat(dir));
                o.pos.copy(m.pos).addScaledVector(dir, sp.camY ?? 3).addScaledVector(out, (sp.r || 0.3) + 0.7);
                o.look.copy(m.pos).addScaledVector(dir, -60).addScaledVector(out, 9);
                up.copy(out); o.fov = 78;
            } else {
                const f = heading(m);
                o.pos.copy(m.pos).addScaledVector(dir, sp.noseCam ?? 4);
                o.look.copy(o.pos).addScaledVector(f, 100); o.look.y -= 28 * (1 - Math.abs(f.y));   // nose cam tilted down a little
                const hd = flat(f); const w = smoothstep(0.75, 0.97, Math.abs(f.y));
                up.copy(UP).multiplyScalar(1 - w).addScaledVector(hd, w).normalize(); o.fov = 64;
            }
            o.up = up; o.hand = 0.0015;
        };
    },
    // NEWS: a broadcast crew on high ground far away, on a very long lens, re-framing by hand
    newsZoom(S) {
        const P0 = (S.m ? (targetOf(S.m) || S.m.pos) : S.p || S.center || (S.tel && S.tel.root.position)).clone();
        const a = rnd(0, Math.PI * 2), d = rnd(1100, 1600);
        const p0 = new THREE.Vector3(P0.x + Math.cos(a) * d, 0, P0.z + Math.sin(a) * d); p0.y = gnd(p0.x, p0.z) + rnd(25, 45);
        clearView(p0, P0, 25);
        const look = (S.m && S.m.alive ? S.m.pos : P0).clone();
        const frame = S.m ? 60 : 110;
        return (o, u, dt) => {
            o.pos.copy(p0);
            const want = S.m && S.m.alive ? S.m.pos : (S.p ? _a.copy(P0).add(new THREE.Vector3(0, 40, 0)) : P0);
            look.lerp(want, 1 - Math.exp(-dt * 1.6));          // the operator lags behind the subject
            o.look.copy(look);
            const dist = p0.distanceTo(look);
            // zoom: starts wide, pushes in, overshoots a little and settles, like a hand on the rocker
            const z = u < 0.35 ? lerp(2.2, 0.85, ease(u / 0.35)) : lerp(0.85, 1, smoothstep(0.35, 0.6, u));
            o.fov = clamp(2 * Math.atan(frame * z / Math.max(100, dist)) * 57.3, 1.2, 24);
            o.hand = 0.0022;
        };
    },
    // DASHCAM: a car driving past on a road near the action
    dashcam(S, D) {
        // a car on a road passing the scene. The dashcam is fixed to the windscreen: it looks
        // straight down the road (hood and dashboard in the bottom of the frame), the car pitches
        // on the road, brakes hard at a flash and jolts when the blast wave arrives. The road and
        // the car interior are drawn by ui/dashcar.js.
        const P = (S.m ? (targetOf(S.m) || S.m.pos) : S.p || S.center || (S.tel && S.tel.root.position)).clone();
        const near = S.m || S.p ? rnd(170, 280) : rnd(150, 210);
        const a0 = rnd(0, Math.PI * 2);
        const h = new THREE.Vector3(Math.cos(a0), 0, Math.sin(a0));
        const sd = side(h).multiplyScalar(S.sd || 1);
        // place the car so the scene sits ~20–26° off the road ahead when it matters (at the
        // impact, or now for a blast), well inside the wide lens
        const speed = rnd(14, 19);
        const tAhead = S.m ? clamp(timeToImpact(S.m), 0, 12) : S.p ? 1.5 : 3;
        const lead = near / Math.tan(rnd(0.36, 0.46)) + speed * tAhead;
        const start = P.clone().addScaledVector(sd, near).addScaledVector(h, -lead);
        const car = { speed, v: 0, pitch: 0, pv: 0, jolt: 0, braking: false, dist: 0, flashSeen: D ? D.blastT : -99 };
        car.v = car.speed; S._car = car; S._speed = car.speed;
        S._road = { start: start.clone(), h: h.clone(), len: 900, id: Math.random() };
        let tt = 0;
        return (o, u, dt) => {
            tt += dt;
            if (D && D.blastT > car.flashSeen) {
                car.flashSeen = D.blastT; car.braking = true;
                const d = D.blastP ? D.blastP.distanceTo(o.pos) : 400;
                car.waveAt = D.blastT + d / 343; car.waveK = clamp(500 / Math.max(80, d), 0.25, 1.4);
            }
            if (car.braking) { const dv = Math.min(car.v, 9 * dt); car.v -= dv; car.pv -= dv * 0.004; }
            else car.v = lerp(car.v, car.speed, 1 - Math.exp(-dt * 0.4));
            if (car.waveAt && D && D.t >= car.waveAt) { car.jolt = car.waveK; car.waveAt = 0; }
            car.jolt = Math.max(0, car.jolt - dt * 1.4);
            car.pv += (-car.pitch * 40 - car.pv * 7) * dt; car.pitch += car.pv * dt * 6;
            car.dist += car.v * dt; S._speed = car.v;
            o.pos.copy(start).addScaledVector(h, car.dist);
            const g0 = gnd(o.pos.x, o.pos.z), g1 = gnd(o.pos.x + h.x * 4, o.pos.z + h.z * 4);
            const slope = (g1 - g0) / 4, road = car.v / 18;
            o.pos.y = g0 + 1.3 + (Math.sin(tt * 9.3) * 0.012 + Math.sin(tt * 21.1) * 0.006) * road + Math.sin(tt * 47) * 0.03 * car.jolt;
            o.look.copy(o.pos).addScaledVector(h, 40);
            o.look.y = o.pos.y + slope * 40 - 1.6 + car.pitch * 40 + Math.sin(tt * 31) * 0.6 * car.jolt;
            o.fov = 64; o.hand = 0.0006 * road + car.jolt * 0.004;
            o.roll = Math.sin(tt * 1.3) * 0.004 * road + Math.sin(tt * 37) * 0.02 * car.jolt;
            o.near = 0.05;
        };
    },
    // CCTV: a security camera fixed high on the corner of a building near the action
    cctv(S) {
        const b = S.cctvB, P = S.cctvP.clone();
        const c = b.center, hx = b.size.x / 2, hz = b.size.z / 2;
        const sx = P.x > c.x ? 1 : -1, sz = P.z > c.z ? 1 : -1;
        const pos = new THREE.Vector3(c.x + sx * (hx + 0.35), b.box.max.y - 0.6, c.z + sz * (hz + 0.35));
        const look = P.clone(); look.y = gnd(P.x, P.z) + (S.m ? 18 : 6);
        const pan = side(flat(new THREE.Vector3().subVectors(look, pos))).multiplyScalar(S.m ? 0 : 25);
        return (o, u) => {
            o.pos.copy(pos);
            o.look.copy(look).addScaledVector(pan, Math.sin(u * Math.PI) - 0.5);
            o.fov = 70; o.hand = 0; o.roll = 0;
        };
    },
    // ---- residents ------------------------------------------------------------------
    // PHONE: a resident holding up a phone and filming toward the action (shown as vertical
    // amateur footage inside the news). If the blast knocks them over, the phone tumbles with
    // their hand.
    phone(S) {
        const c = S.civ, P = S.focusP.clone(), J = S.J;
        const look = (S.m && S.m.alive ? S.m.pos : P).clone();
        let zoom = 1, zt = 0;
        return (o, u, dt) => {
            const hand = c.joints[J.RHA], fa = new THREE.Vector3().subVectors(hand, c.joints[J.REL]).normalize();
            if (c.state === 'RAGDOLL' || c.state === 'DEAD' || c.state === 'DOWN' || (c.script && c.script.broken)) {
                // the phone is still in the hand: it looks wherever the forearm points
                o.pos.copy(hand).addScaledVector(fa, 0.08);
                o.look.copy(o.pos).addScaledVector(fa, 10);
                o.up = new THREE.Vector3().subVectors(c.joints[J.HEAD], c.joints[J.PELVIS]).normalize();
                o.fov = 62; o.hand = 0.002; o.near = 0.03;
                return;
            }
            const want = S.m && S.m.alive ? S.m.pos : (S.blasted ? _a.copy(P).add(new THREE.Vector3(0, 25, 0)) : P);
            look.lerp(want, 1 - Math.exp(-dt * 2.2));
            o.pos.copy(hand); o.pos.y += 0.04;
            o.look.copy(look);
            // pinch zoom in steps, the way people do
            zt += dt; if (zt > 2.2 && zoom > 0.45) { zt = 0; zoom *= 0.7; }
            const d = o.pos.distanceTo(look);
            o.fov = clamp(2 * Math.atan(Math.max(30, d * 0.45) * zoom / d) * 57.3, 8, 62);
            o.hand = 0.0045; o.near = 0.03;
        };
    },
    // VLOG: someone filming themselves, the action behind them. When it goes off they turn,
    // the phone swings round, and they run with it.
    vlog(S) {
        const c = S.civ, P = S.focusP.clone(), J = S.J;
        const look = c.joints[J.HEAD].clone();
        return (o, u, dt) => {
            const hand = c.joints[J.RHA], head = c.joints[J.HEAD];
            const scr = c.script;
            if (!scr || scr.broken || c.state === 'RAGDOLL') {
                const fa = new THREE.Vector3().subVectors(hand, c.joints[J.REL]).normalize();
                o.pos.copy(hand); o.look.copy(hand).addScaledVector(fa, 10);
                o.fov = 70; o.hand = 0.003; o.near = 0.03; return;
            }
            if (scr.kind === 'film') {
                // it went off: they flip the phone round and point it at the blast, shaking
                look.lerp(_a.copy(P).add(new THREE.Vector3(0, 30, 0)), 1 - Math.exp(-dt * 3));
                o.pos.copy(hand); o.look.copy(look); o.fov = 58; o.hand = 0.006; o.near = 0.03; return;
            }
            o.pos.copy(hand).addScaledVector(new THREE.Vector3().subVectors(hand, head).normalize(), 0.03);
            // the face sits low in the frame, the sky and the action above and behind it
            o.look.copy(head).addScaledVector(new THREE.Vector3().subVectors(head, o.pos).normalize(), 4); o.look.y += 0.9;
            o.fov = 72; o.hand = 0.0035; o.near = 0.03;
        };
    },
    // INTERVIEW: a news crew talks to a resident, the smoke behind them
    interview(S) {
        const c = S.civ, P = S.focusP.clone(), J = S.J;
        const away = new THREE.Vector3().subVectors(c.pos, P).setY(0).normalize();
        const sd = side(away).multiplyScalar(S.sd || 1);
        const camP = c.pos.clone().addScaledVector(away, 2.0).addScaledVector(sd, 0.55);
        if (c.script) c.script.face = camP.clone();
        return (o, u) => {
            const head = c.joints[J.HEAD];
            o.pos.copy(camP); o.pos.y = Math.max(gnd(camP.x, camP.z) + 1.0, head.y - 0.05);
            // subject on one third, looking across the frame; slow push in
            o.pos.lerp(head, 0.08 * ease(u));
            o.look.copy(head).addScaledVector(sd, 0.28); o.look.y -= 0.1;
            o.fov = 30; o.hand = 0.0009; o.near = 0.05;
        };
    },
    // CROWD: running alongside people fleeing down the street
    crowd(S) {
        const c = S.civ, J = S.J;
        const off = new THREE.Vector3(); let init = false;
        return (o, u, dt) => {
            const fwd = new THREE.Vector3(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
            const want = side(fwd).multiplyScalar(6 * (S.sd || 1)).addScaledVector(fwd, lerp(3, -2, u)); want.y = 1.5;
            if (!init) { off.copy(want); init = true; }
            off.lerp(want, 1 - Math.exp(-dt * 2));
            o.pos.copy(c.pos).add(off); o.pos.y = Math.max(o.pos.y, gnd(o.pos.x, o.pos.z) + 1.2);
            o.look.copy(c.joints[J.CHEST]).addScaledVector(fwd, 1.5);
            o.fov = 46; o.hand = 0.003; o.near = 0.05;
        };
    },
    // ---- war: an interceptor climbing to meet a threat
    interceptTele(S) {
        const r = S.m, p0 = r.pos.clone().add(new THREE.Vector3(rnd(-1, 1), 0, rnd(-1, 1)).normalize().multiplyScalar(rnd(260, 380)));
        p0.y = gnd(p0.x, p0.z) + 2;
        const look = r.pos.clone();
        return (o, u, dt) => {
            o.pos.copy(p0);
            if (r.alive) look.lerp(r.pos, 1 - Math.exp(-dt * 4));
            o.look.copy(look);
            o.fov = clamp(2 * Math.atan(60 / Math.max(80, p0.distanceTo(look))) * 57.3, 4, 40); o.hand = 0.0012;
        };
    },
};

// Each act is edited as a sequence: establish (wide), then come closer, then another point of
// view. A step lists the shots that can fill it; the first step opens the act.
const ACTS = {
    IDLE: { seq: [['vista'], ['rowDolly', 'tele'], ['heroLow', 'orbit', 'crane'], ['dashcam', 'tele'], ['detail', 'orbit']], dur: [6, 8] },
    PREP: { seq: [['tele', 'heroLow'], ['detail'], ['crane', 'orbit'], ['heroLow', 'newsZoom']], dur: [4.5, 6.5] },
    LAUNCH: { seq: [['padLow', 'teleTrack'], ['onboard', 'underChase'], ['skyWide', 'newsZoom'], ['dashcam', 'teleTrack']], dur: [4, 5.5] },
    FLIGHT: { seq: [['parallel', 'overShoulder'], ['groundTele', 'newsZoom'], ['onboard'], ['flyBy', 'underChase', 'parallel']], dur: [4.5, 6] },
    IMPACT: { seq: [['targetWait', 'newsZoom', 'vlog'], ['cctv', 'dashcam', 'phone', 'targetClose']], dur: [3, 4.5] },
    BLAST: { seq: [['blastFar'], ['phone', 'cctv', 'blastLow', 'dashcam'], ['crowd', 'newsZoom', 'blastOrbit']], dur: [4, 5.5] },
    AFTER: { seq: [['smokeWide'], ['newsZoom'], ['phone', 'crowd'], ['interview'], ['cctv', 'lowDrift', 'dashcam'], ['interview', 'highLook']], dur: [6, 7.5] },
};
for (const A of Object.values(ACTS)) A.shots = [...new Set(A.seq.flat())];
// a shot in these styles shows the moment of impact in its own footage before the film cuts away
const WITNESS = new Set(['cctv', 'dash', 'news', 'phone']);

export class Director {
    constructor() {
        this.cur = null; this.prev = null; this.blend = 1; this.blendDur = 1.8;
        this.act = ''; this.recent = [];
        this.seen = new WeakMap();           // missile → { t, base }
        this.lastImpactRef = null; this.blastT = -99; this.blastP = null;
        this.out = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 45, roll: 0 };
        // look requests read by the renderer / audio / sim each frame
        this.fx = { mono: 0, fade: 0, bars: 0, slow: 1, duck: 1, glitch: 0 };
        this.monoWant = 0; this.fadeWant = 0;
        this.caption = ''; this.capFresh = false;
        this.cutFlag = false;
        this.t = 0; this.handT = Math.random() * 50;
        this.style = 'film'; this.headline = ''; this.events = [];
        this.score = { tension: 0, riser: 0 }; this._lastBeat = 99;
    }

    reset() { this.cur = null; this.prev = null; this.act = ''; this.fx.bars = 0; this.fx.fade = 1; this.fadeWant = 0; }

    // ------------------------------------------------------------ story
    _subjects(W, t) {
        const ours = [], foes = [];
        for (const m of W.missiles || []) {
            if (!m.alive) continue;
            if (!this.seen.has(m)) this.seen.set(m, { t, base: m.pos.clone() });
            (m.enemy ? foes : ours).push(m);
        }
        if (W.war) for (const th of W.war.plus ? W.war.plus.list : []) if (th.alive) foes.push(th);
        return { ours, foes };
    }

    _decide(W, t) {
        // a new detonation
        const li = W.lastImpact;
        if (li && li !== this.lastImpactRef) {
            this.lastImpactRef = li;
            if (li.t <= t + 0.5) {
                this.blastT = t; this.blastP = li.p.clone();
                // a security camera, dashcam or news crew already on it: its own footage shows the
                // hit for a moment, then the film camera takes over
                if (this.cur && this.act === 'IMPACT' && WITNESS.has(this.cur.style)) { this.witnessUntil = t + 2.2; this.witnessP = li.p.clone(); }
                else { this.witnessUntil = 0; return { act: 'BLAST', subj: { p: li.p, from: this.cur ? this.cur.o.pos.clone() : null }, hard: true }; }
            }
        }
        if (this.witnessUntil) {
            if (t < this.witnessUntil && this.cur && (this.cur.alive || this.cur.style === 'cctv')) return { act: this.act, subj: this.cur.subj, witness: true };
            this.witnessUntil = 0;
            return { act: 'BLAST', subj: { p: this.witnessP, from: this.cur ? this.cur.o.pos.clone() : null }, hard: true };
        }
        if (this.act === 'BLAST' && t - this.blastT < 8.5) return { act: 'BLAST', subj: this.cur ? this.cur.subj : { p: this.blastP } };
        const { ours, foes } = this._subjects(W, t);
        // something lands in the next few seconds
        let soon = null, best = 6.5;
        for (const m of [...ours, ...foes]) {
            const ph = m.phase;
            if (!targetOf(m)) continue;
            const late = ph === 'RV' || ph === 'TERMINAL' || ph === 'REENTRY' || (ph !== 'BOOST' && ph !== 'IGNITION' && m.vel && m.vel.y < -5);
            if (!late) continue;
            const tti = timeToImpact(m);
            if (tti < best) { best = tti; soon = m; }
        }
        if (soon) return { act: 'IMPACT', subj: { m: soon }, hard: this.act !== 'IMPACT', tti: best };
        // one of ours just left
        let fresh = null;
        for (const m of ours) { const s = this.seen.get(m); if (t - s.t < 6 && (!fresh || s.t > this.seen.get(fresh).t)) fresh = m; }
        if (fresh) return { act: 'LAUNCH', subj: { m: fresh, base: this.seen.get(fresh).base }, hard: this.act !== 'LAUNCH' };
        // anything in the air (prefer the tracked round, then ours, then theirs)
        const air = (W.trackMissile && W.trackMissile.alive ? W.trackMissile : null) || ours[0] || foes[0];
        if (air) return { act: 'FLIGHT', subj: { m: air } };
        // interceptors climbing (war)
        const ir = (W.interceptors || []).find(r => r.alive && r.pos);
        if (ir) return { act: 'FLIGHT', subj: { m: ir }, only: 'interceptTele' };
        if (this.blastP && t - this.blastT < 22) return { act: 'AFTER', subj: { p: this.blastP } };
        const busy = (W.tels || []).filter(x => !x.dead && (LAUNCHER_BUSY.has(x.state) || (x.queue && x.queue.length)));
        if (busy.length) return { act: 'PREP', subj: { tel: busy[0] } };
        return { act: 'IDLE', subj: null };
    }

    _idleSubject(W, type) {
        const tels = (W.tels || []).filter(x => !x.dead);
        if (type === 'vista' || type === 'rowDolly' || !tels.length) return { center: W.batteryCenter };
        return { tel: pick(tels.filter(x => !x.extra).concat(pick(tels))) };
    }

    _focus(subj) {
        if (!subj) return null;
        if (subj.m) return targetOf(subj.m) || subj.m.pos;
        return subj.p || subj.center || (subj.tel && subj.tel.root.position) || null;
    }
    // a building near the action that could carry a security camera
    _cctvFor(W, P) {
        if (!P || !W.structures) return null;
        let best = null, bd = 1e9;
        for (const b of W.structures) {
            if (!b.alive || !b.size || b.size.y < 5 || (b.type && /radar|vehicle|tank/.test(b.type))) continue;
            const d = Math.hypot(b.center.x - P.x, b.center.z - P.z);
            if (d < 45 || d > 300) continue;
            const sc = Math.abs(d - 120) + Math.random() * 40;
            if (sc < bd) { bd = sc; best = b; }
        }
        return best;
    }
    // a resident for a shot near the action
    _civFor(type, W, P) {
        const C = W.civ; if (!C || !P) return null;
        const up = (c) => c.state !== 'RAGDOLL' && c.state !== 'DEAD' && c.state !== 'DOWN' && c.state !== 'GETUP';
        let L;
        if (type === 'phone') L = C.near(P, 110, 750, up);
        else if (type === 'vlog') L = C.near(P, 140, 650, (c) => up(c) && c.state !== 'PANIC');
        else if (type === 'interview') L = C.near(P, 120, 1600, up);
        else if (type === 'crowd') L = C.near(P, 40, 900, (c) => c.state === 'PANIC' && c.speed > 2.5);
        if (!L || !L.length) return null;
        L.sort((a, b) => a.pos.distanceTo(P) - b.pos.distanceTo(P));
        return L[Math.floor(Math.random() * Math.min(4, L.length))];
    }
    _feasible(type, subj, W) {
        const m = subj && subj.m;
        if (CIV_SHOTS.has(type)) return !!this._civFor(type, W, this._focus(subj) || (this.blastP));
        if (type === 'onboard') return !!(m && m.model);
        if (type === 'flyBy' || type === 'underChase') return !!(m && m.pos.y - gnd(m.pos.x, m.pos.z) < 350);
        if (type === 'cctv') return !!subj && !!this._cctvFor(W, this._focus(subj));
        if (['heroLow', 'crane', 'tele', 'detail', 'orbit'].includes(type)) return !!(subj && subj.tel);
        if (['targetWait', 'targetClose'].includes(type)) return !!(m && targetOf(m));
        if (['parallel', 'overShoulder', 'groundTele', 'padLow', 'teleTrack', 'skyWide'].includes(type)) return !!m;
        if (type.startsWith('blast') || type === 'smokeWide' || type === 'lowDrift' || type === 'highLook') return !!(subj && subj.p);
        return true;
    }

    _newShot(dec, W, t) {
        const A = ACTS[dec.act];
        if (dec.act !== this.act || dec.hard) { this.step = 0; this.sideSign = Math.random() < 0.5 ? -1 : 1; }
        else this.step = (this.step || 0) + 1;
        const n = A.seq.length;
        const stepIdx = this.step < n ? this.step : Math.max(0, n - 2 + ((this.step - n) % 2));
        const subjFor = (type) => (dec.act === 'IDLE' ? this._idleSubject(W, type) : dec.subj);
        const ok = (type) => this._feasible(type, subjFor(type), W);
        let list = dec.only ? [dec.only] : A.seq[stepIdx].filter(x => ok(x) && x !== (this.cur && this.cur.type));
        if (!list.length) list = A.shots.filter(x => ok(x) && !this.recent.includes(x));
        if (!list.length) list = A.shots.filter(ok);
        let type = list.length ? pick(list) : 'vista';
        if (this.force && SHOTS[this.force]) type = this.force;      // test hook
        const subj = Object.assign({}, subjFor(type) || { center: W.batteryCenter });
        subj.sd = this.sideSign || 1;
        if (type === 'cctv') { subj.cctvP = (this._focus(subj) || W.batteryCenter).clone(); subj.cctvB = this._cctvFor(W, subj.cctvP); }
        if (CIV_SHOTS.has(type)) {
            subj.focusP = (this._focus(subj) || this.blastP || W.batteryCenter).clone();
            subj.civ = this._civFor(type, W, subj.focusP); subj.J = W.civJ;
            subj.blasted = dec.act === 'BLAST' || dec.act === 'AFTER';
            const c = subj.civ;
            if (c && type !== 'crowd') {
                const P = subj.focusP;
                const script = { kind: type === 'phone' ? 'film' : type, talk: type !== 'phone', mark: null, face: null };
                if (type === 'phone') script.face = P.clone();
                if (type === 'vlog') script.face = c.pos.clone().multiplyScalar(2).sub(P);   // back to the action
                W.civ.feature(c, script);
            }
        }
        let dur = rnd(A.dur[0], A.dur[1]);
        // the last seconds: hold one camera, then cut to a second one for the very end
        if (dec.act === 'IMPACT') { const tti = dec.tti || 4; dur = this.step === 0 && tti > 4.2 ? tti - 2.2 : tti + 1.2; }
        if (type === 'interview') dur = 11.2;
        if (type === 'vlog') dur = Math.max(dur, 6);
        const sh = new Shot(type, dec.act, subj, dur);
        for (let k = 0; k < 8; k++) {
            sh.o.up = null; sh.o.roll = 0; sh.o.near = 0;
            try { sh.ev = SHOTS[sh.type](subj, this); sh.ev(sh.o, 0, 1 / 60); } catch (e) { sh.ev = null; if (this.debug) console.warn('[cine]', sh.type, e); }
            const free = sh.type === 'onboard' || sh.type === 'cctv' || sh.type === 'dashcam';
            if (sh.ev && Number.isFinite(sh.o.pos.x + sh.o.pos.y + sh.o.look.x) && (free || !occluded(sh.o.pos, sh.o.look, W.tels, subj && subj.tel))) break;
            sh.ev = null;
            if (k >= 3 && !dec.only && list.length > 1) sh.type = pick(list);
        }
        if (!sh.ev) { sh.subj = { center: W.batteryCenter, sd: 1 }; sh.ev = SHOTS.vista(sh.subj); sh.type = 'vista'; }
        sh.style = STYLE[sh.type] || 'film';
        if (sh.style === 'film' && ['padLow', 'blastLow', 'targetClose', 'lowDrift', 'heroLow', 'teleTrack'].includes(sh.type) && Math.random() < 0.45) sh.style = 'hand';
        sh.mono = sh.style !== 'film' && sh.style !== 'hand' ? 0 : dec.act === 'IMPACT' ? 1 : (dec.act === 'AFTER' && sh.type === 'lowDrift') ? 0.85 : (dec.act === 'PREP' && sh.type === 'detail') ? 0.7 : 0;
        this.recent.push(sh.type); if (this.recent.length > 3) this.recent.shift();
        return sh;
    }

    _caption(dec, sh, W) {
        const s = sh.subj || {};
        switch (dec.act) {
            case 'IDLE': return 'BATERAI KOMANDO · SIAGA';
            case 'PREP': return s.tel ? `${s.tel.name} · ${s.tel.statusText}` : '';
            case 'LAUNCH': return s.m && s.m.spec ? `PELUNCURAN · ${s.m.spec.name}` : 'PELUNCURAN';
            case 'FLIGHT': return s.m && s.m.spec ? `${s.m.spec.name}${s.m.enemy ? ' · MUSUH' : ''}` : (sh.type === 'interceptTele' ? 'PENCEGAT' : '');
            case 'IMPACT': return '';
            case 'BLAST': return '';
            case 'AFTER': return W.targetName ? `${W.targetName}` : 'SASARAN';
        }
        return '';
    }

    _interview(sh, W, t) {
        const c = sh.subj.civ, place = String((c.comp && c.comp.name) || 'DESA').replace(/^DESA /, '');
        const roles = c.age > 50 ? ['Ketua RT', 'Pedagang', 'Petani', 'Pensiunan Guru'] : ['Warga', 'Relawan', 'Pedagang', 'Mahasiswa', 'Sopir Ojek', 'Guru'];
        const role = roles[c.id % roles.length];
        const dead = W.civ ? W.civ.stats.dead : 0;
        const POOL = [
            'Kami dengar sirene, lalu langit tiba-tiba terang sekali.',
            'Tanahnya bergetar, kaca-kaca rumah pecah semua.',
            'Saya langsung tarik anak-anak masuk ke kolong meja.',
            'Suaranya datang belakangan, keras sekali. Telinga saya masih berdenging.',
            'Kami cuma warga biasa. Kami tidak tahu harus lari ke mana.',
            'Asapnya hitam, baunya menyengat sampai ke sini.',
            'Semua orang lari, ada yang jatuh, ada yang menangis.',
            'Saya mohon, tolong hentikan ini. Kami cuma ingin pulang.',
            'Rumah saya hanya beberapa ratus meter dari sana.',
        ];
        if (dead > 0) POOL.push('Tetangga saya belum ketemu sampai sekarang.', 'Banyak yang terluka. Kami tolong sebisanya sambil menunggu ambulans.');
        if (role === 'Relawan') POOL.push('Kami butuh tandu, air bersih, dan obat-obatan secepatnya.');
        if (role === 'Ketua RT') POOL.push('Warga sudah kami arahkan ke balai desa untuk sementara.');
        const lines = []; while (lines.length < 3 && POOL.length) lines.push(POOL.splice(Math.floor(Math.random() * POOL.length), 1)[0]);
        return { name: c.name.toUpperCase(), role: `${role} · ${c.age} tahun · ${place}`, lines, t0: t, line: '' };
    }

    _headline(act, sh, W) {
        const s = sh.subj || {}, tg = (W.targetName || 'SASARAN').toUpperCase(), nm = s.m && s.m.spec ? s.m.spec.name : 'RUDAL';
        const st = W.civ ? W.civ.stats : { dead: 0, hurt: 0 };
        const village = s.civ && s.civ.comp ? String(s.civ.comp.name).toUpperCase() : null;
        if (sh.type === 'interview') return `WARGA ${village || 'SEKITAR'} MENCERITAKAN DETIK-DETIK SERANGAN`;
        if (sh.style === 'phone') return act === 'IMPACT' ? `DETIK-DETIK RUDAL MENGHANTAM, DIREKAM WARGA ${village || ''}`.trim()
            : act === 'BLAST' ? `REKAMAN WARGA: LEDAKAN TERLIHAT DARI ${village || 'PERMUKIMAN'}` : `WARGA ${village || ''} BERHAMBURAN MENYELAMATKAN DIRI`.replace('  ', ' ');
        if (act === 'AFTER' && st.dead > 0) return `${st.dead} WARGA DILAPORKAN TEWAS, ${st.hurt} LUKA-LUKA`;
        if (sh.type === 'crowd') return 'WARGA PANIK, RIBUAN ORANG MENGUNGSI';
        return ({
            IDLE: 'BATERAI RUDAL BERSIAGA DI WILAYAH SELATAN',
            PREP: 'PELUNCUR TERLIHAT BERSIAP DI LAPANGAN TERBUKA',
            LAUNCH: 'PELUNCURAN TERPANTAU DARI BATERAI SELATAN',
            FLIGHT: s.m && s.m.enemy ? 'RUDAL MUSUH MENGARAH KE WILAYAH KITA' : `${nm} TERPANTAU MELINTAS`,
            IMPACT: `DETIK-DETIK MENJELANG HANTAMAN DI ${tg}`,
            BLAST: `LEDAKAN BESAR MENGGUNCANG ${tg}`,
            AFTER: `ASAP HITAM MEMBUMBUNG DI ${tg}`,
        })[act] || '';
    }

    // ------------------------------------------------------------ frame
    update(dt, t, W, cam) {
        this.t = t;
        const dec = this._decide(W, t);
        const cur = this.cur;
        const urgent = dec.hard || !cur || (ACT_RANK[dec.act] > ACT_RANK[cur.act] && dec.act !== 'AFTER');
        let change = false, hardCut = false;
        if (!cur) { change = true; hardCut = true; }
        else if (urgent && dec.act !== cur.act) { change = true; hardCut = true; }
        else if (dec.hard) { change = true; hardCut = true; }
        else if (dec.witness) { cur.dur = Math.max(cur.dur, cur.t + 0.1); }
        else if (!cur.alive && dec.act !== 'BLAST' && !(cur.style === 'cctv' && (cur.lost || 0) < 1.6)) { change = true; hardCut = true; }
        else if (cur.t >= cur.dur) change = true;
        if (change) {
            const sh = this._newShot(dec, W, t);
            sh.ev(sh.o, 0, dt);
            // glide between nearby cameras of the same act; cut when they are far apart, or on a beat
            const filmy = (x) => x.style === 'film' || x.style === 'hand';
            const near = cur && filmy(cur) && filmy(sh) && sh.o.pos.distanceTo(this.out.pos) < 140 && sh.act === cur.act && sh.act !== 'BLAST';
            if (!hardCut && near && Math.random() < 0.7) { this.prev = cur; this.blend = 0; }
            else { this.prev = null; this.blend = 1; this.cutFlag = true; }
            // changing scene from the aftermath back to calm: dip through black
            if (cur && (cur.act === 'AFTER' && (sh.act === 'IDLE' || sh.act === 'PREP'))) { this.fx.fade = 1; }
            // the braam lands with the blast sound, which reaches this camera late
            if (sh.act === 'BLAST' && dec.hard && this.blastP) this.events.push({ n: 'braam', d: Math.max(0, sh.o.pos.distanceTo(this.blastP) / 343 - 0.15) });
            if (this.prev) this.events.push({ n: 'whoosh', d: 0 });
            // switching between different feeds (CCTV, news, dashcam, onboard): a short signal glitch
            if (cur && cur.style !== sh.style && (!['film', 'hand'].includes(cur.style) || !['film', 'hand'].includes(sh.style))) this.fx.glitch = 1;
            if (sh.style === 'news' && t - (this.lastNewsT ?? -99) > 30) { this.events.push({ n: 'sting', d: 0 }); this.newsSting = t; }
            if (sh.style === 'news') this.lastNewsT = t;
            if (cur && cur.subj && cur.subj.civ && (!sh.subj || sh.subj.civ !== cur.subj.civ) && W.civ && W.civ.featured === cur.subj.civ) {
                const c = cur.subj.civ; W.civ.unfeature();
                if (c.state !== 'RAGDOLL' && c.state !== 'DEAD' && c.state !== 'DOWN' && cur.act !== 'IDLE' && c.danger) c.state = 'PANIC';
            }
            if (sh.type === 'interview') this.interview = this._interview(sh, W, t); else this.interview = null;
            if (sh.style === 'phone' && t - (this.lastPhoneT ?? -99) > 40) this.warnT = t;
            if (sh.style === 'phone') this.lastPhoneT = t;
            this.cur = sh; this.act = sh.act;
            this.style = sh.style; this.headline = this._headline(sh.act, sh, W);
            const tg = (W.targetName || 'SEKTOR UTARA').toUpperCase();
            this.subline = { IDLE: 'SITUASI TERKINI · WILAYAH SELATAN', PREP: 'LAPORAN LANGSUNG · BATERAI RUDAL', LAUNCH: 'LAPORAN LANGSUNG · BATERAI RUDAL',
                FLIGHT: `PEMANTAUAN UDARA · ARAH ${tg}`, IMPACT: `LAPORAN LANGSUNG · ${tg}`, BLAST: `LAPORAN LANGSUNG · ${tg}`, AFTER: `DAMPAK SERANGAN · ${tg}` }[sh.act] || '';
            if (sh.style === 'cctv') {
                const B = sh.subj.cctvB, nm = (B.compound && B.compound.name) || (B.compound && B.compound.label) || 'GEDUNG';
                const n = 1 + (Math.abs(Math.round(B.center.x * 7 + B.center.z * 3)) % 16);
                this.cctvName = `CAM ${String(n).padStart(2, '0')} · ${String(nm).toUpperCase()} · SUDUT ${B.center.z > sh.o.pos.z ? 'UTARA' : 'SELATAN'}`;
                this.cctvCh = `NVR-${String(n).padStart(2, '0')}`;
            }
            const cap = this._caption(dec, sh, W);
            if (cap !== this.caption) { this.caption = cap; this.capFresh = true; }
        }
        const sh = this.cur;
        sh.t += dt;
        if (sh.type === 'vlog' && sh.subj.civ && sh.subj.civ.script && this.blastT > t - 0.05 && !sh.reacted) {
            sh.reacted = true; const scr = sh.subj.civ.script;
            scr.face = sh.subj.focusP.clone(); scr.talk = false; scr.kind = 'film';
            sh.breakAt = t + 1.4;
        }
        if (sh.breakAt && t > sh.breakAt && sh.subj.civ && sh.subj.civ.script) { sh.subj.civ.script.broken = true; sh.subj.civ.state = 'PANIC'; sh.subj.civ.stateT = 0; sh.subj.civ.danger = sh.subj.focusP.clone(); sh.subj.civ.goal = sh.subj.civ.pos.clone().multiplyScalar(2).sub(sh.subj.focusP); sh.subj.civ.wish = 5.5; sh.breakAt = 0; }
        sh.o.up = null;
        try { sh.ev(sh.o, clamp(sh.t / sh.dur, 0, 1), dt); }
        catch (e) { sh.ev = SHOTS.vista({ center: W.batteryCenter }); sh.type = 'vista'; sh.ev(sh.o, 0, dt); }
        if (this.interview) {
            const iv = this.interview, k = Math.floor((t - iv.t0) / 3.6);
            iv.line = k < iv.lines.length ? iv.lines[k] : '';
        }
        if (this.act === 'IMPACT' && dec.tti != null) this.liveCaption = dec.tti < 9 ? `T − ${Math.max(0, dec.tti).toFixed(1)} DETIK` : '';
        else this.liveCaption = '';

        // blend from the previous camera (which keeps moving) to the current one
        const o = this.out;
        if (this.prev && this.blend < 1) {
            const p = this.prev;
            p.t += dt; if (p.alive) { p.o.up = null; try { p.ev(p.o, clamp(p.t / p.dur, 0, 1), dt); } catch (e) { /* keep its last frame */ } }
            this.blend = Math.min(1, this.blend + dt / this.blendDur);
            const k = ease(this.blend);
            o.pos.lerpVectors(p.o.pos, sh.o.pos, k);
            o.look.lerpVectors(p.o.look, sh.o.look, k);
            o.fov = lerp(p.o.fov, sh.o.fov, k); o.roll = lerp(p.o.roll, sh.o.roll, k);
            o.hand = lerp(p.o.hand, sh.o.hand, k);
            o.up = sh.o.up || p.o.up ? new THREE.Vector3().lerpVectors(p.o.up || UP, sh.o.up || UP, k).normalize() : null;
            if (this.blend >= 1) this.prev = null;
        } else {
            o.pos.copy(sh.o.pos); o.look.copy(sh.o.look); o.fov = sh.o.fov; o.roll = sh.o.roll; o.hand = sh.o.hand; o.up = sh.o.up;
        }
        if (sh.style === 'hand') o.hand = Math.max(o.hand, 0.002) * 3.2;
        o.near = sh.o.near || 0;
        // a security camera whose building is hit: the picture breaks up, then the signal is gone
        this.signalLost = false;
        if (sh.style === 'cctv' && sh.subj.cctvB) {
            const B = sh.subj.cctvB, bp = this.blastP;
            if (bp && t - this.blastT < 0.3 && bp.distanceTo(sh.o.pos) < 160) this.fx.glitch = 1;
            if (!B.alive || (bp && t - this.blastT < 3 && bp.distanceTo(sh.o.pos) < 45)) { sh.lost = (sh.lost || 0) + dt; this.signalLost = sh.lost > 0.25; }
            if ((sh.lost || 0) > 1.6) sh.dur = 0;
        }
        if (!Number.isFinite(o.pos.x + o.pos.y + o.pos.z + o.look.x + o.look.y + o.look.z + o.fov)) {
            // a shot produced garbage: drop it and frame the battery instead
            this.cur = this._newShot({ act: 'IDLE', subj: null }, W, t); this.cur.type = 'vista';
            this.cur.ev = SHOTS.vista({ center: W.batteryCenter }); this.cur.ev(this.cur.o, 0, dt); this.prev = null;
            o.pos.copy(this.cur.o.pos); o.look.copy(this.cur.o.look); o.fov = this.cur.o.fov; o.roll = 0; o.hand = 0;
        }
        o.pos.y = Math.max(o.pos.y, gnd(o.pos.x, o.pos.z) + 0.6);

        cam.up.copy(o.up || UP);
        cam.position.copy(o.pos);
        cam.lookAt(o.look);
        if (o.roll) cam.rotateZ(o.roll);
        if (o.hand) {
            this.handT += dt;
            const [wx, wy] = wobble(this.handT, sh.seed);
            cam.rotateX(wx * o.hand * 6); cam.rotateY(wy * o.hand * 6);
        }

        // ---- look requests
        const F = this.fx;
        const since = t - this.blastT;
        F.bars = Math.min(1, F.bars + dt / 0.9);
        F.mono = lerp(F.mono, sh.mono, 1 - Math.exp(-dt * (sh.act === 'BLAST' ? 30 : 2.5)));
        if (sh.act === 'BLAST') F.mono = 0;
        F.fade = Math.max(0, F.fade - dt / 0.7);
        F.glitch = Math.max(0, F.glitch - dt / 0.35);
        // a detonation: a moment of slow motion, then back to speed
        F.slow = since < 3.2 && (sh.style === 'film' || sh.style === 'hand') ? lerp(0.4, 1, smoothstep(1.4, 3.2, since)) : 1;
        // the world goes quiet in the last seconds before an impact; the blast sound comes back on
        // its own, delayed by distance
        const wantDuck = this.act === 'IMPACT' ? lerp(1, 0.18, smoothstep(5, 1.5, dec.tti ?? 5)) : 1;
        F.duck = lerp(F.duck, wantDuck, 1 - Math.exp(-dt * (wantDuck < F.duck ? 2 : 6)));
        // score: a low drone whose tension follows the story; real footage (news, dashcam,
        // onboard) carries less of it; it drops out at the flash and creeps back in after
        const base = { IDLE: 0.25, PREP: 0.45, LAUNCH: 0.75, FLIGHT: 0.55, IMPACT: 1, BLAST: 0.15, AFTER: 0.35 }[this.act] ?? 0.3;
        const real = sh.style === 'film' || sh.style === 'hand' ? 1 : 0.35;
        const sil = since < 2.6 ? 0 : smoothstep(2.6, 7, since);
        this.score.tension = lerp(this.score.tension, base * real * (since < 7 ? sil : 1), 1 - Math.exp(-dt * 1.5));
        this.score.riser = this.act === 'IMPACT' ? smoothstep(6, 0.3, dec.tti ?? 6) : 0;
        // a heartbeat in the last seconds
        if (this.act === 'IMPACT' && dec.tti != null) {
            const b = Math.ceil(dec.tti);
            if (b < this._lastBeat && b <= 5 && b >= 1) this.events.push({ n: 'beat', d: 0 });
            this._lastBeat = b;
        } else this._lastBeat = 99;
        return o;
    }
}
