// ---------------------------------------------------------------------------
// Civilians: the residents of the villages and towns. They stroll and chat; when a warhead is
// heard coming in or something goes off nearby they panic and run, some take cover, some stop
// and film it on a phone. A blast wave knocks them over as ragdolls through the same air-flow
// field (windAt) that throws the player; strong enough and they do not get up. Survivors run on,
// or kneel by someone who is down.
//
// Bodies share the player's 16-joint skeleton (player.js) and are drawn with a handful of
// InstancedMeshes, so a hundred people cost a few draw calls. The cinematic director can
// "feature" one person (a vlogger, someone filming, an interviewee): that one gets a face and
// follows a small script.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { CFG, ENV, gnd, windAt, windBase, clamp, lerp, smoothstep, rand } from './config.js';
import { J, NJ, MASS, DRAG, RAD, LINKS, MINS, REST, LEN, poseInto, ik, basis } from './player.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const STEP = 1 / 120;
const MAX = 170;          // instance capacity: residents + studio cast + responders on foot
const POP = 120;
const _a = V(), _b = V(), _c = V(), _d = V(), _p = V(), _s = V(1, 1, 1), _y = V(0, 1, 0), _wa = { x: 0, y: 0, z: 0 }, _wb = { x: 0, y: 0, z: 0 };
const _FACE_OFS = new THREE.Matrix4().makeTranslation(0, -0.03, 0).scale(new THREE.Vector3(1.1, 1.1, 1.1));
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _col = new THREE.Color();

const SHIRTS = [0xb8412f, 0x2f6fb8, 0xe0c35a, 0x3f8f5a, 0xf2f0ea, 0x8a4fa3, 0xd9772b, 0x4a4f57, 0x7fb0c9, 0xc7a27c, 0x223a5e, 0xe8a0a8];
const PANTS = [0x2b3a55, 0x3b342c, 0x1e1f22, 0x6b5a45, 0x4a5058, 0x5d4636, 0x2f4a3a];
const SKIN = [0xc8986f, 0xb07a52, 0x8d5a3b, 0xd8ae88, 0x9e6a45];
const HAIR = [0x1a1410, 0x2a1d14, 0x0e0d0c, 0x3b2a1c, 0x58483a];
const HIJAB = [0xe8e2d6, 0x2b3550, 0x8a3b4a, 0x4f6b5a, 0xd7b98a];
const FIRST_M = ['Budi', 'Agus', 'Rahmat', 'Joko', 'Hendra', 'Wahyu', 'Dedi', 'Slamet', 'Arif', 'Yusuf', 'Bayu', 'Rudi'];
const FIRST_F = ['Siti', 'Dewi', 'Rina', 'Wulan', 'Ani', 'Lestari', 'Nur', 'Ratna', 'Fitri', 'Yuni', 'Maya', 'Sari'];
const LAST = ['Santoso', 'Rahma', 'Wijaya', 'Hidayat', 'Saputra', 'Kurniawan', 'Pratama', 'Lestari', 'Setiawan', 'Utami', 'Nugroho', 'Handayani'];

// --------------------------------------------------------------------------- face (featured only)
function buildFace() {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xc8986f, roughness: 0.65 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15100d, roughness: 0.6 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.4 });
    const lip = new THREE.MeshStandardMaterial({ color: 0x8a4a3e, roughness: 0.6 });
    const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); g.add(o); return o; };
    // head: the basis is X right, Y up, Z back, so the face points to −Z
    const head = add(new THREE.SphereGeometry(0.108, 24, 18), skin, 0, 0, 0, 0.9, 1.1, 1.0);
    const cap = add(new THREE.SphereGeometry(0.114, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), hair, 0, 0.012, 0.008, 0.93, 1.08, 1.03);
    const back = add(new THREE.SphereGeometry(0.11, 18, 12), hair, 0, -0.01, 0.03, 0.92, 1.0, 0.9);
    for (const s of [-1, 1]) {
        add(new THREE.SphereGeometry(0.016, 12, 10), white, s * 0.036, 0.018, -0.088, 1.2, 0.8, 0.6);
        add(new THREE.SphereGeometry(0.008, 10, 8), dark, s * 0.036, 0.017, -0.097);
        add(new THREE.BoxGeometry(0.03, 0.006, 0.01), dark, s * 0.037, 0.043, -0.094).rotation.z = -s * 0.15;
        add(new THREE.SphereGeometry(0.02, 10, 8), skin, s * 0.097, 0, -0.005, 0.5, 1.0, 0.8);
    }
    const nose = add(new THREE.ConeGeometry(0.014, 0.04, 10), skin, 0, -0.005, -0.104); nose.rotation.x = -Math.PI / 2 - 0.3;
    const mouth = add(new THREE.BoxGeometry(0.034, 0.006, 0.01), dark, 0, -0.045, -0.094);
    add(new THREE.BoxGeometry(0.036, 0.007, 0.012), lip, 0, -0.038, -0.095);
    // glasses (experts) and a hand microphone (reporters) are parts of the face rig
    const frame = new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.4, metalness: 0.5 });
    const glasses = new THREE.Group();
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0025, 6, 18), frame); r.position.set(s * 0.036, 0.018, -0.104); glasses.add(r); }
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.003, 0.003), frame); br.position.set(0, 0.02, -0.105); glasses.add(br);
    g.add(glasses);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    g.userData = { skin, hair, mouth, cap, back, glasses };
    g.visible = false;
    return g;
}

// --------------------------------------------------------------------------- the crowd
export class Civilians {
    constructor(scene, targets) {
        this.scene = scene; this.targets = targets;
        this.list = []; this.blasts = []; this.t = 0;
        const std = (r = 0.85) => new THREE.MeshStandardMaterial({ roughness: r });
        const im = (geo, n, r) => { const m = new THREE.InstancedMesh(geo, std(r), n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = true; m.frustumCulled = false; m.count = 0; scene.add(m); return m; };
        this.I = {
            limb: im(new THREE.CylinderGeometry(1, 1, 1, 8), MAX * 9),
            ball: im(new THREE.SphereGeometry(1, 10, 8), MAX * 10),
            torso: im(new THREE.BoxGeometry(0.36, 0.5, 0.2), MAX),
            pelvis: im(new THREE.BoxGeometry(0.33, 0.2, 0.2), MAX),
            head: im(new THREE.SphereGeometry(0.105, 12, 10), MAX, 0.7),
            hair: im(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), MAX),
            shoe: im(new THREE.BoxGeometry(0.1, 0.08, 0.25), MAX * 2, 0.6),
            bag: im(new THREE.BoxGeometry(0.3, 0.32, 0.14), MAX, 0.9),          // what evacuees carry
            stretcher: im(new THREE.BoxGeometry(0.58, 0.06, 2.0), 24, 0.7),      // paramedics' stretcher
            sheet: im(new THREE.BoxGeometry(0.75, 0.16, 1.9), 40, 1.0),          // a cloth over the dead
        };
        this.facePool = [];
        this.featured = null;
        // a microphone for reporters, drawn at the right hand
        const micM = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.5, metalness: 0.3 });
        this.mic = new THREE.Group();
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.2, 10), micM); stick.position.y = 0.06;
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.9 })); ball.position.y = 0.17;
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.05), new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.6 })); flag.position.y = 0.12;
        this.mic.add(stick, ball, flag); this.mic.visible = false; this.mic.traverse(o => { o.frustumCulled = false; }); scene.add(this.mic);
        this.stats = { dead: 0, hurt: 0, fled: 0 };
    }

    // populate every civilian compound (villages; in war mode our towns too)
    populate() {
        this.clear();
        for (const c of this.targets.compounds) {
            if (!c.civilian) continue;
            const bs = c.structures.filter(s => s.alive);
            const n = Math.min(POP - this.list.length, Math.round(bs.length * (c.own ? 2.0 : 2.4)));
            for (let i = 0; i < n; i++) {
                const b = bs[i % bs.length];
                const ang = rand(0, Math.PI * 2), r = Math.max(b.size.x, b.size.z) * 0.5 + rand(1.5, 6);
                this._add(c, b.center.x + Math.cos(ang) * r, b.center.z + Math.sin(ang) * r);
            }
        }
    }
    clear() {
        for (const c of this.list) if (c.faceG) this._dropFace(c);
        this.list.length = 0; this.blasts.length = 0; this.featured = null;
        this.stats = { dead: 0, hurt: 0, fled: 0 };
        for (const k in this.I) this.I[k].count = 0;
    }

    _add(comp, x, z) {
        const fem = Math.random() < 0.5;
        const c = {
            id: this.list.length, comp, home: V(comp.x, 0, comp.z), fem,
            name: `${(fem ? FIRST_F : FIRST_M)[Math.floor(rand(0, 12))]} ${LAST[Math.floor(rand(0, 12))]}`, age: Math.floor(rand(19, 66)),
            pos: V(x, gnd(x, z), z), yaw: rand(0, Math.PI * 2), speed: 0, phase: rand(0, 6), c: 0,
            state: 'IDLE', stateT: rand(0, 6), goal: null, wish: 0, hp: 100, peak: 0, look: 0,
            joints: Array.from({ length: NJ }, () => V()), prev: Array.from({ length: NJ }, () => V()), snap: null,
            tall: rand(0.92, 1.06), film: false, script: null, frozen: false, knockT: -9,
            col: {
                shirt: SHIRTS[Math.floor(rand(0, SHIRTS.length))], pants: PANTS[Math.floor(rand(0, PANTS.length))],
                skin: SKIN[Math.floor(rand(0, SKIN.length))], hair: fem && Math.random() < 0.55 ? HIJAB[Math.floor(rand(0, HIJAB.length))] : HAIR[Math.floor(rand(0, HAIR.length))],
            },
        };
        c.hijab = fem && HIJAB.includes(c.col.hair);
        this._pose(c);
        this.list.push(c);
        return c;
    }

    // a detonation: everybody within earshot panics (the shock itself comes through windAt)
    onBlast(p, power = 1) {
        this.blasts.push({ p: p.clone(), t: this.t, power });
        for (const c of this.list) {
            if (c.studio || c.gone || c.state === 'RAGDOLL' || c.state === 'DEAD' || c.state === 'DOWN') continue;
            const d = c.pos.distanceTo(p);
            if (d < 1400 * Math.sqrt(power)) this._panic(c, p, d);
        }
    }
    // a warhead heard coming in toward p
    warn(p, radius = 700) {
        for (const c of this.list) {
            if (c.studio || (c.state !== 'IDLE' && c.state !== 'WALK' && c.state !== 'CHAT')) continue;
            if (c.pos.distanceTo(p) < radius) this._panic(c, p, c.pos.distanceTo(p));
        }
    }
    _panic(c, p, d) {
        if (c.script || c.gone || c.carried) return;
        if (c.evac && (c.state === 'GATHER' || c.state === 'BOARD') && d > 150) return;   // waiting for the bus: they stay
        if (c.worker) { if (d < 120) { c.state = 'COWER'; c.stateT = 8; c.danger = p.clone(); } return; }
        c.danger = p.clone();
        // far enough away, some people stop and film instead of running
        if (d > 230 && Math.random() < 0.28) { c.state = 'FILM'; c.stateT = 0; c.film = true; return; }
        if (c.state === 'PANIC' || c.state === 'COWER') { c.stateT = Math.min(c.stateT, 2); return; }
        c.state = Math.random() < 0.18 ? 'COWER' : 'PANIC'; c.stateT = 0; c.film = false;
        const away = _a.subVectors(c.pos, p).setY(0).normalize();
        const jit = rand(-0.7, 0.7), ca = Math.cos(jit), sa = Math.sin(jit);
        c.goal = V(c.pos.x + (away.x * ca - away.z * sa) * rand(50, 110), 0, c.pos.z + (away.x * sa + away.z * ca) * rand(50, 110));
        c.wish = rand(4.6, 6.3) * (c.age > 55 ? 0.6 : 1);
        if (!c.fled) { c.fled = true; this.stats.fled++; }
    }

    // ---------------------------------------------------------------- faces
    giveFace(c) {
        if (c.faceG) return c.faceG;
        const g = this.facePool.pop() || (() => { const f = buildFace(); this.scene.add(f); return f; })();
        const U = g.userData;
        U.skin.color.setHex(c.col.skin); U.hair.color.setHex(c.col.hair);
        U.glasses.visible = !!c.glasses;
        g.visible = true; c.faceG = g;
        return g;
    }
    _dropFace(c) { if (!c.faceG) return; c.faceG.visible = false; this.facePool.push(c.faceG); c.faceG = null; }
    // ---------------------------------------------------------------- featured person
    feature(c, script) {
        if (this.featured && this.featured !== c) this.unfeature();
        this.featured = c; c.script = script; script.t = 0;
        this.giveFace(c);
    }
    unfeature() {
        const c = this.featured; if (!c) return;
        if (!c.studio) { c.script = null; this._dropFace(c); }
        this.featured = null;
    }
    // studio / press-room people: fixed in place, always scripted, never part of the crowd
    addStaff(o) {
        const c = this._add({ civilian: true, structures: [], x: o.x, z: o.z, name: o.place || '' }, o.x, o.z);
        Object.assign(c, { studio: true, fixY: o.y, yaw: o.yaw, name: o.name, age: o.age ?? c.age, glasses: !!o.glasses, mic: !!o.mic, fem: o.fem ?? c.fem, tall: o.tall ?? 1, c: o.sit ? 0.42 : 0 });
        if (o.col) Object.assign(c.col, o.col);
        if (o.fem != null) c.hijab = o.fem && o.hijab;
        c.pos.set(o.x, o.y, o.z);
        c.script = { kind: o.kind || 'interview', talk: false, face: o.face || null, sit: !!o.sit };
        this.giveFace(c);
        this._pose(c);
        return c;
    }
    // people near a point, filtered
    near(p, rMin, rMax, ok) {
        const out = [];
        for (const c of this.list) { if (c.studio || c.gone || c.worker) continue; const d = c.pos.distanceTo(p); if (d >= rMin && d <= rMax && (!ok || ok(c, d))) out.push(c); }
        return out;
    }
    // emergency workers on foot at a scene: paramedics, SAR, police, soldiers. They walk between
    // their vehicle and the scene, kneel by the wounded, wave people back.
    responder(kind, at, scene) {
        if (this.list.length >= MAX - 2) return null;
        const U = { ambulance: [0xf2f2f2, 0x1f3f6a, 0xff6a1a], sar: [0xe8641e, 0x1f2a38, 0xe8641e], police: [0x5a4632, 0x3a2c20, 0x2a2a2a], army: [0x4b5320, 0x3d4419, 0x3d4419], damkar: [0x2a2c30, 0x2a2c30, 0xe0b020] }[kind] || [0x888888, 0x333333, 0x333333];
        const c = this._add({ civilian: false, structures: [], x: at.x, z: at.z, name: '' }, at.x + rand(-2, 2), at.z + rand(-2, 2));
        c.fem = kind === 'ambulance' && Math.random() < 0.35; c.hijab = false;
        Object.assign(c.col, { shirt: U[0], pants: U[1], hair: U[2] });     // the helmet / cap reads as the hair colour
        c.worker = kind; c.state = 'WORK'; c.stateT = 0; c.base = at.clone(); c.scene = scene.clone(); c.home = at.clone();
        c.goal = this._workGoal(c);
        return c;
    }
    _workGoal(c) {
        // half the time near the scene (searching, carrying), half back at the vehicle
        const toScene = Math.random() < 0.6, P = toScene ? c.scene : c.base, r = toScene ? rand(8, 26) : rand(1, 4), a = rand(0, 6.28);
        return V(P.x + Math.cos(a) * r, 0, P.z + Math.sin(a) * r);
    }
    // residents near a bus stop walk to the bus and get on
    board(comp, stop) {
        let n = 0;
        for (const c of this.list) {
            if (c.studio || c.worker || c.gone || c.comp !== comp || c.state === 'DEAD' || c.state === 'DOWN' || c.state === 'RAGDOLL' || c.script) continue;
            if (c.pos.distanceTo(stop) > 180 || n > 14) continue;
            c.state = 'BOARD'; c.stateT = 0; c.goal = stop.clone().add(V(rand(-1.5, 1.5), 0, rand(-1.5, 1.5))); n++;
        }
        return n;
    }
    clearWorkers() { this.list = this.list.filter(c => !c.worker); }

    // ---------------------------------------------------------------- people from vehicles
    // someone gets out of a damaged car: runs, or lies hurt / dead beside it
    spawnPerson(at, from, mode, comp) {
        if (this.list.length >= MAX - 2) return null;
        const c = this._add(comp || { civilian: true, structures: [], x: at.x, z: at.z, name: '' }, at.x, at.z);
        if (mode === 'flee') { c.stateT = 0; this._panic(c, from, c.pos.distanceTo(from)); return c; }
        c.peak = mode === 'dead' ? 200 : 75; this._knock(c, this.t);
        if (mode === 'dead') c.hp = -10; else c.hp = Math.min(c.hp, 25);
        return c;
    }

    // ---------------------------------------------------------------- evacuation
    // the order to evacuate a village: residents pick up a bag (some go home first) and walk to
    // the assembly point, where they wait for the buses
    evacOrder(comp, stop) {
        let n = 0;
        for (const c of this.list) {
            if (c.studio || c.worker || c.gone || c.comp !== comp || c.script || c.evac) continue;
            if (c.state === 'DEAD' || c.state === 'DOWN' || c.state === 'RAGDOLL' || c.state === 'GETUP') continue;
            c.evac = { stop: stop.clone(), home: Math.random() < 0.4 ? V(c.home.x + rand(-20, 20), 0, c.home.z + rand(-20, 20)) : null, t: rand(0, 6) };
            c.bag = Math.random() < 0.8 ? [0x2b3a55, 0x7a1f1f, 0x3d5a2a, 0x8a6a3a, 0x222222, 0xc77a2a][Math.floor(rand(0, 6))] : 0;
            c.state = 'EVAC'; c.stateT = -c.evac.t; c.goal = c.evac.home || this._gatherSpot(c); n++;
        }
        return n;
    }
    _gatherSpot(c) { const S = c.evac.stop, a = rand(0, 6.28), r = rand(2.5, 9); return V(S.x + Math.cos(a) * r, 0, S.z + Math.sin(a) * r); }
    // who is waiting at an assembly point
    waiting(stop, r = 30) { return this.list.filter(c => (c.state === 'GATHER' || c.state === 'EVAC') && !c.gone && c.evac && c.evac.stop.distanceTo(stop) < 1 && c.pos.distanceTo(stop) < r + 400); }
    // the next people in line walk to the bus door (n at most); returns them
    boardNext(stop, door, n, bus) {
        const q = this.list.filter(c => c.state === 'GATHER' && !c.gone && c.evac && c.evac.stop.distanceTo(stop) < 1).sort((a, b) => a.pos.distanceTo(door) - b.pos.distanceTo(door)).slice(0, n);
        for (const c of q) { c.state = 'BOARD'; c.stateT = 0; c.goal = door.clone(); c.bus = bus; }
        return q;
    }
    // a bus at the camp: its passengers step off one by one and walk to the registration desk
    alight(c, door, spots) {
        c.gone = false; c.frozen = false; c.pos.set(door.x + rand(-0.6, 0.6), gnd(door.x, door.z), door.z + rand(-0.6, 0.6));
        for (let i = 0; i < NJ; i++) { c.joints[i].set(c.pos.x, c.pos.y + 1, c.pos.z); c.prev[i].copy(c.joints[i]); }
        c.state = 'ARRIVE'; c.stateT = 0; c.goal = spots.register.clone().add(V(rand(-1.5, 1.5), 0, rand(-2.5, -0.8))); c.camp = spots; c.home = spots.poskoIn.clone();
        this._pose(c);
    }
    // the walking wounded go to an ambulance and get in
    toAmbulance(c, door, amb) { c.state = 'TOAMB'; c.stateT = 0; c.goal = door.clone(); c.amb = amb; }
    // two paramedics carry a casualty on a stretcher
    stretcher(a, b, victim, dest) { a.state = b.state = 'STRETCHER'; a.carry = b.carry = { a, b, victim, dest, picked: false, t: 0 }; a.stateT = b.stateT = 0; victim.claimed = true; }
    // the SAR team covers someone who died with a cloth
    cover(c) { c.covered = true; }
    get aliveCount() { return this.list.filter(c => c.state !== 'DEAD').length; }

    // ---------------------------------------------------------------- per frame
    update(dt, t, cam) {
        this.t = t;
        this.blasts = this.blasts.filter(b => t - b.t < 3);
        for (const c of this.list) {
            if (c.carried && !c.gone) this._carried(c);
            if (c.frozen) continue;
            // blast exposure (only near a fresh detonation): peak shock air speed at the pelvis
            if (c.studio) { this._alive(c, dt, t); continue; }
            if (this.blasts.length && c.state !== 'RAGDOLL' && c.state !== 'DEAD' && c.state !== 'DOWN') {
                let near = false;
                for (const b of this.blasts) if (b.p.distanceTo(c.pos) < 700 * Math.sqrt(b.power)) { near = true; break; }
                if (near) {
                    const pel = c.joints[J.PELVIS]; let us = 0;
                    const n = Math.max(1, Math.min(16, Math.ceil(dt / 0.003)));
                    for (let k = 1; k <= n; k++) {
                        const tt = t - dt + dt * k / n;
                        windAt(pel.y, tt, _wa, pel.x, pel.z); windBase(pel.y, tt, _wb, pel.x, pel.z);
                        us = Math.max(us, Math.hypot(_wa.x - _wb.x, _wa.y - _wb.y, _wa.z - _wb.z));
                    }
                    c.peak = Math.max(c.peak, us);
                    if (us > 13) this._knock(c, t);
                }
            }
            if (c.state === 'RAGDOLL') this._ragdoll(c, dt, t);
            else if (c.state === 'DEAD' || c.state === 'DOWN') { /* lying still */ }
            else if (c.state === 'GETUP') this._getup(c, dt);
            else this._alive(c, dt, t);
        }
        this._draw(cam);
    }

    // a casualty on a stretcher: the body keeps the shape it lay in, lifted to hip height between
    // the two bearers and turned along the stretcher
    _carried(c) {
        const K = c.carried, a = K.a.pos, b = K.b.pos;
        const mid = V((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.85, (a.z + b.z) / 2);
        const pel = c.joints[J.PELVIS], d = mid.sub(pel);
        for (let i = 0; i < NJ; i++) { c.joints[i].add(d); c.prev[i].copy(c.joints[i]); }
        c.pos.copy(c.joints[J.PELVIS]); c.pos.y -= 0.85;
    }
    _knock(c, t) {
        if (c.script) c.script.broken = true;
        this._pose(c);
        const v = V(Math.sin(-c.yaw) * c.speed, 0, -Math.cos(c.yaw) * c.speed);
        for (let i = 0; i < NJ; i++) c.prev[i].copy(c.joints[i]).addScaledVector(v, -STEP);
        c.state = 'RAGDOLL'; c.stateT = 0; c.rest = 0; c.knockT = t;
        // injury from the shock: ≈ 60 m/s hurts, ≈ 140 m/s and up is often fatal
        const dmg = clamp((c.peak - 30) * 0.9, 0, 200) * rand(0.7, 1.3);
        c.hp -= dmg;
        if (c.hp < 100) this.stats.hurt++;
    }

    _alive(c, dt, t) {
        c.stateT += dt;
        let wish = 0, yawTo = null, crouch = 0;
        const S = c.script;
        if (S && !S.broken) {
            S.t += dt;
            // scripted: stand on a mark, face a direction, talk or film
            if (S.mark) { _a.subVectors(S.mark, c.pos).setY(0); if (_a.length() > 0.4) { wish = 1.4; yawTo = Math.atan2(-_a.x, -_a.z); } }
            if (wish === 0 && S.face) { _a.subVectors(S.face, c.pos).setY(0); yawTo = Math.atan2(-_a.x, -_a.z); }
        } else switch (c.state) {
            case 'IDLE':
                if (c.stateT > 4 + (c.id % 5)) {
                    c.stateT = 0;
                    if (Math.random() < 0.55) { c.state = 'WALK'; const a = rand(0, 6.28), r = rand(6, 38); c.goal = V(c.home.x + Math.cos(a) * r, 0, c.home.z + Math.sin(a) * r); }
                }
                break;
            case 'WALK': {
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() < 1 || c.stateT > 40) { c.state = 'IDLE'; c.stateT = 0; break; }
                wish = c.age > 55 ? 0.9 : 1.3; yawTo = Math.atan2(-_a.x, -_a.z); break;
            }
            case 'PANIC': {
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() < 2 || c.stateT > 16) { c.state = 'COWER'; c.stateT = 0; break; }
                wish = c.wish * (c.hp < 70 ? 0.45 : 1); yawTo = Math.atan2(-_a.x, -_a.z); break;
            }
            case 'COWER':
                crouch = 1;
                if (c.danger) { _a.subVectors(c.pos, c.danger).setY(0); yawTo = Math.atan2(-_a.x, -_a.z); }
                if (c.stateT > 14) { c.state = c.worker ? 'WORK' : 'IDLE'; c.stateT = 0; }
                break;
            case 'FILM':
                if (c.danger) { _a.subVectors(c.danger, c.pos).setY(0); yawTo = Math.atan2(-_a.x, -_a.z); }
                if (c.stateT > 25) { c.state = 'IDLE'; c.stateT = 0; c.film = false; }
                break;
            case 'EVAC': {
                if (c.stateT < 0) break;                         // still packing
                _a.subVectors(c.goal, c.pos).setY(0);
                // blocked by a wall or a fence near the spot: close enough after a while
                if (_a.length() < 1.2 || (_a.length() < 18 && c.stateT > 20) || c.stateT > 70) {
                    if (c.evac.home) { c.evac.home = null; c.goal = this._gatherSpot(c); c.stateT = -rand(3, 8); break; }   // picking things up at home
                    c.state = 'GATHER'; c.stateT = 0; break;
                }
                wish = c.age > 60 ? 0.85 : c.hp < 70 ? 0.7 : 1.5 + (c.id % 3) * 0.25; yawTo = Math.atan2(-_a.x, -_a.z); break;
            }
            case 'GATHER': {
                // waiting at the assembly point, turned toward the road, shifting on their feet
                if (c.stateT > 6 + (c.id % 5)) { c.stateT = 0; if (Math.random() < 0.3) c.goal = this._gatherSpot(c); }
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() > 0.8) { wish = 0.8; yawTo = Math.atan2(-_a.x, -_a.z); }
                else { _a.subVectors(c.evac.stop, c.pos).setY(0); yawTo = Math.atan2(-_a.x, -_a.z) + Math.sin(t * 0.3 + c.id) * 0.6; }
                break;
            }
            case 'ARRIVE': {
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() < 1 || (_a.length() < 6 && c.stateT > 12) || c.stateT > 40) { c.state = 'REGISTER'; c.stateT = 0; break; }
                wish = c.age > 60 ? 0.8 : 1.2; yawTo = Math.atan2(-_a.x, -_a.z); break;
            }
            case 'REGISTER': {
                const R = c.camp.register; _a.subVectors(R, c.pos).setY(0); yawTo = Math.atan2(-_a.x, -_a.z);
                if (c.stateT > 3 + (c.id % 4)) {
                    c.registered = true; this.stats.registered = (this.stats.registered || 0) + 1;
                    c.state = 'SHELTER'; c.stateT = 0;
                    const sp = c.hp < 90 ? c.camp.medic : Math.random() < 0.3 ? c.camp.kitchen : c.camp.tents[c.id % c.camp.tents.length];
                    c.home = sp.clone(); c.goal = sp.clone().add(V(rand(-2, 2), 0, rand(-2, 2)));
                }
                break;
            }
            case 'SHELTER': {
                // life in the camp: near the tent, the kitchen queue, the medics; sometimes sitting
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() > 0.8) { wish = 1.0; yawTo = Math.atan2(-_a.x, -_a.z); }
                else { crouch = c.id % 3 === 0 ? 0.55 : 0; if (c.stateT > 10 + (c.id % 7)) { c.stateT = 0; c.goal = c.home.clone().add(V(rand(-3, 3), 0, rand(-3, 3))); } }
                break;
            }
            case 'TOAMB': {
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() < 1.3 || c.stateT > 50) { c.gone = true; c.frozen = true; if (c.amb) c.amb.load = (c.amb.load || 0) + 1; break; }
                wish = 0.75; yawTo = Math.atan2(-_a.x, -_a.z); break;
            }
            case 'MARSHAL': {
                // a police officer or soldier at the assembly point, waving people on
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() > 0.8) { wish = 1.6; yawTo = Math.atan2(-_a.x, -_a.z); }
                else if (c.face) { _a.subVectors(c.face, c.pos).setY(0); yawTo = Math.atan2(-_a.x, -_a.z) + Math.sin(t * 0.4 + c.id) * 0.7; }
                break;
            }
            case 'STRETCHER': {
                const K = c.carry, V0 = K.victim, lead = K.a === c;
                if (!V0 || V0.gone) { c.state = 'WORK'; c.stateT = 0; c.carry = null; break; }
                if (!K.picked) {
                    // walk to the casualty: one at the head, one at the feet
                    const head = V0.joints[J.HEAD], feet = V0.joints[J.LFO];
                    const tgt = lead ? head : feet; _a.subVectors(tgt, c.pos).setY(0);
                    if (_a.length() > 0.9) { wish = 2.8; yawTo = Math.atan2(-_a.x, -_a.z); }
                    else { crouch = 1; K[lead ? 'aAt' : 'bAt'] = true; if (K.aAt && K.bAt) { K.t += dt / 2; if (K.t > 1.6) { K.picked = true; V0.carried = K; } } }
                } else {
                    // carrying: the leader walks to the ambulance, the other keeps 2 m behind him
                    if (lead) { _a.subVectors(K.dest, c.pos).setY(0); if (_a.length() < 2.2) { V0.gone = true; V0.carried = null; if (K.amb) K.amb.load = (K.amb.load || 0) + 1; this.stats.carried = (this.stats.carried || 0) + 1; K.done = true; } else { wish = 1.3; yawTo = Math.atan2(-_a.x, -_a.z); } }
                    else { _a.subVectors(K.a.pos, c.pos).setY(0); const L = _a.length(); if (L > 2.1) { wish = Math.min(1.8, (L - 2) * 3); yawTo = Math.atan2(-_a.x, -_a.z); } else { yawTo = Math.atan2(-_a.x, -_a.z); } }
                    if (K.done) { c.state = 'WORK'; c.stateT = 0; c.carry = null; }
                }
                break;
            }
            case 'BOARD': {
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() < 1.6 || (_a.length() < 5 && c.stateT > 12) || c.stateT > 45) { c.gone = true; c.frozen = true; if (!c.fled) { c.fled = true; this.stats.fled++; } this.stats.evac = (this.stats.evac || 0) + 1; if (c.bus) { c.bus.riders = c.bus.riders || []; c.bus.riders.push(c); } break; }
                wish = c.age > 55 ? 1.1 : 1.8; yawTo = Math.atan2(-_a.x, -_a.z); break;
            }
            case 'WORK': {
                _a.subVectors(c.goal, c.pos).setY(0);
                if (_a.length() < 1.2) { crouch = c.worker === 'ambulance' || c.worker === 'sar' ? 1 : 0; if (c.stateT > rand(5, 9)) { c.stateT = 0; c.goal = this._workGoal(c); } }
                else { wish = c.worker === 'ambulance' ? 2.6 : 1.7; yawTo = Math.atan2(-_a.x, -_a.z); c.stateT = Math.min(c.stateT, 1); }
                break;
            }
            case 'HELP': {
                const v = c.helpee;
                if (!v) { c.state = 'IDLE'; break; }
                _a.subVectors(v.joints[J.CHEST], c.pos).setY(0);
                if (_a.length() > 1.0) { wish = 3.2; yawTo = Math.atan2(-_a.x, -_a.z); }
                else { crouch = 1; yawTo = Math.atan2(-_a.x, -_a.z); }
                if (c.stateT > 30) { c.state = 'IDLE'; c.stateT = 0; }
                break;
            }
        }
        // move
        c.speed = lerp(c.speed, wish, 1 - Math.exp(-dt * 4));
        if (yawTo != null) { let d = yawTo - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.yaw += d * (1 - Math.exp(-dt * 7)); }
        c.c = lerp(c.c, crouch, 1 - Math.exp(-dt * 6));
        c.pos.x += -Math.sin(c.yaw) * c.speed * dt; c.pos.z += -Math.cos(c.yaw) * c.speed * dt;
        if (!c.studio) { this._walls(c); c.pos.y = gnd(c.pos.x, c.pos.z); }
        else { c.pos.y = c.fixY; c.speed = 0; c.c = c.script && c.script.sit ? 0.42 : 0; }
        c.phase += c.speed * (c.speed > 3 ? 1.55 : 1.9) * dt;
        this._pose(c);
        // arms: a phone held up (filming / vlogging), hands talking (interview), panicking arms
        const fwd = _a.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw)), rgt = _b.set(Math.cos(c.yaw), 0, -Math.sin(c.yaw));
        const Jt = c.joints;
        if ((c.state === 'FILM' && !S) || (S && !S.broken && S.kind === 'film')) {
            _c.copy(Jt[J.HEAD]).addScaledVector(fwd, 0.36).addScaledVector(rgt, 0.05); _c.y -= 0.04;
            this._arm(c, true, _c);
            _d.copy(_c).addScaledVector(rgt, -0.1); this._arm(c, false, _d);
        } else if (S && !S.broken && S.kind === 'vlog') {
            // selfie: phone at arm's length in front of the face, slightly high
            _c.copy(Jt[J.HEAD]).addScaledVector(fwd, 0.55).addScaledVector(rgt, 0.12); _c.y += 0.04 + Math.sin(t * 1.7) * 0.015;
            this._arm(c, true, _c);
            if (S.talk) { _d.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.3).addScaledVector(rgt, -0.25); _d.y += 0.05 + Math.sin(t * 4.1) * 0.06; this._arm(c, false, _d); }
        } else if (S && !S.broken && S.kind === 'reporter') {
            _c.copy(Jt[J.HEAD]).addScaledVector(fwd, 0.2).addScaledVector(rgt, 0.04); _c.y -= 0.2;
            this._arm(c, true, _c);
            const g = Math.sin(t * 2.1) * 0.5 + Math.sin(t * 3.3) * 0.5;
            _d.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.25 + 0.05 * g).addScaledVector(rgt, -0.2); _d.y -= 0.05 - 0.05 * Math.max(0, g);
            this._arm(c, false, _d);
        } else if (S && !S.broken && S.kind === 'podium') {
            // hands resting on the lectern, one hand gesturing now and then
            const g = Math.max(0, Math.sin(t * 0.9)) * Math.sin(t * 3.1);
            _c.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.38).addScaledVector(rgt, 0.18); _c.y -= 0.22 - 0.12 * Math.max(0, g);
            this._arm(c, true, _c);
            _d.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.38).addScaledVector(rgt, -0.18); _d.y -= 0.24;
            this._arm(c, false, _d);
        } else if (S && !S.broken && S.kind === 'desk') {
            // anchor at the desk: hands on the desk, small gestures, papers
            const g = Math.sin(t * 1.7) * Math.sin(t * 0.6);
            _c.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.42).addScaledVector(rgt, 0.2); _c.y -= 0.28 - 0.06 * Math.max(0, g);
            this._arm(c, true, _c);
            _d.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.42).addScaledVector(rgt, -0.2); _d.y -= 0.3;
            this._arm(c, false, _d);
        } else if (S && !S.broken && S.kind === 'interview') {
            const g = Math.sin(t * 2.3) * 0.5 + Math.sin(t * 3.7) * 0.5;
            _c.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.3 + 0.05 * g).addScaledVector(rgt, 0.18); _c.y += 0.02 + 0.07 * Math.max(0, g);
            this._arm(c, true, _c);
            _d.copy(Jt[J.CHEST]).addScaledVector(fwd, 0.18).addScaledVector(rgt, -0.2); _d.y -= 0.12;
            this._arm(c, false, _d);
        } else if (c.state === 'MARSHAL') {
            // one arm up and waving people on toward the buses
            const w = Math.sin(t * 3 + c.id);
            _c.copy(Jt[J.HEAD]).addScaledVector(rgt, 0.35).addScaledVector(fwd, 0.15 + 0.15 * w); _c.y += 0.25; this._arm(c, true, _c);
        } else if (c.state === 'STRETCHER' && c.carry && (c.carry.picked || c.carry.t > 0)) {
            // both hands low on the stretcher handles
            const lead = c.carry.a === c, dir = lead ? -1 : 1;
            _c.copy(Jt[J.PELVIS]).addScaledVector(rgt, 0.28).addScaledVector(fwd, 0.1 * dir); _c.y += 0.05; this._arm(c, true, _c);
            _d.copy(Jt[J.PELVIS]).addScaledVector(rgt, -0.28).addScaledVector(fwd, 0.1 * dir); _d.y += 0.05; this._arm(c, false, _d);
        } else if (c.bag && (c.state === 'EVAC' || c.state === 'GATHER' || c.state === 'BOARD' || c.state === 'ARRIVE')) {
            // a bag in the right hand, the arm hanging under its weight
            _c.copy(Jt[J.RSH]).addScaledVector(rgt, 0.08); _c.y -= 0.6; this._arm(c, true, _c);
        } else if (c.state === 'PANIC' && c.stateT < 3 && c.id % 3 === 0) {
            // hands over the head while running
            _c.copy(Jt[J.HEAD]).addScaledVector(rgt, 0.12); _c.y += 0.08; this._arm(c, true, _c);
            _d.copy(Jt[J.HEAD]).addScaledVector(rgt, -0.12); _d.y += 0.08; this._arm(c, false, _d);
        }
        for (let i = 0; i < NJ; i++) c.prev[i].copy(c.joints[i]);
    }
    _arm(c, right, target) {
        const Jt = c.joints, sh = Jt[right ? J.RSH : J.LSH];
        const pole = V(0, -0.6, 0).add(V(Math.cos(c.yaw), 0, -Math.sin(c.yaw)).multiplyScalar(right ? 0.8 : -0.8));
        ik(sh, target, LEN.uarm, LEN.farm, pole, Jt[right ? J.REL : J.LEL], Jt[right ? J.RHA : J.LHA]);
    }
    _walls(c) {
        const r = 0.35;
        for (const s of c.comp.structures) {
            if (!s.alive) continue;
            const b = s.box, x = c.pos.x, z = c.pos.z;
            if (x < b.min.x - r || x > b.max.x + r || z < b.min.z - r || z > b.max.z + r) continue;
            const px0 = x - (b.min.x - r), px1 = (b.max.x + r) - x, pz0 = z - (b.min.z - r), pz1 = (b.max.z + r) - z;
            const m = Math.min(px0, px1, pz0, pz1);
            if (m === px0) c.pos.x = b.min.x - r; else if (m === px1) c.pos.x = b.max.x + r; else if (m === pz0) c.pos.z = b.min.z - r; else c.pos.z = b.max.z + r;
        }
    }
    _pose(c) {
        if (c.studio && c.script && c.script.sit) { this._sit(c); return; }
        poseInto({ x: c.pos.x, z: c.pos.z, gy: c.pos.y, yaw: c.yaw, speed: c.speed, c: c.c, phase: c.phase, air: false, pitch: c.look || 0, gfn: gnd }, c.joints);
        if (c.tall !== 1) {           // people come in different heights: scale about the ground
            for (const p of c.joints) p.y = c.pos.y + (p.y - c.pos.y) * c.tall;
        }
    }

    // seated upright on a chair (studio guests, the anchor, a guest at a desk): thighs level,
    // shins down to the floor, back straight with a slight lean towards the desk or the host
    _sit(c) {
        const Jt = c.joints, y = c.pos.y, sy = Math.sin(c.yaw), cy = Math.cos(c.yaw);
        const fx = -sy, fz = -cy, rx = cy, rz = -sy, lean = c.script.lean ?? 0.1;
        const ux = fx * Math.sin(lean), uy = Math.cos(lean), uz = fz * Math.sin(lean);
        const P = Jt[J.PELVIS].set(c.pos.x, y + 0.5, c.pos.z);
        Jt[J.CHEST].set(P.x + ux * 0.32, P.y + uy * 0.32, P.z + uz * 0.32);
        const N = Jt[J.NECK].set(Jt[J.CHEST].x + ux * 0.28, Jt[J.CHEST].y + uy * 0.28, Jt[J.CHEST].z + uz * 0.28);
        const hp = -(c.look || 0) * 0.5 + 0.02;
        Jt[J.HEAD].set(N.x + fx * Math.sin(hp) * 0.22, N.y + Math.cos(hp) * 0.22, N.z + fz * Math.sin(hp) * 0.22);
        for (let s = -1; s <= 1; s += 2) {
            const R = s > 0;
            Jt[R ? J.RSH : J.LSH].set(N.x - ux * 0.04 + rx * s * 0.205, N.y - uy * 0.04, N.z - uz * 0.04 + rz * s * 0.205);
            const hip = Jt[R ? J.RHIP : J.LHIP].set(P.x + rx * s * 0.11, P.y - 0.03, P.z + rz * s * 0.11);
            const spread = s * 0.03;
            const kn = Jt[R ? J.RKN : J.LKN].set(hip.x + fx * 0.43 + rx * spread, hip.y + 0.01, hip.z + fz * 0.43 + rz * spread);
            Jt[R ? J.RFO : J.LFO].set(kn.x + fx * 0.06, y + 0.08, kn.z + fz * 0.06);
            // resting arms until the script moves them
            Jt[R ? J.REL : J.LEL].set(hip.x + fx * 0.12 + rx * s * 0.08, hip.y + 0.2, hip.z + fz * 0.12 + rz * s * 0.08);
            Jt[R ? J.RHA : J.LHA].set(kn.x - fx * 0.1, kn.y + 0.06, kn.z - fz * 0.1);
        }
    }

    // ---------------------------------------------------------------- ragdoll (Verlet, cheaper than the player's)
    _ragdoll(c, dt, t) {
        c.stateT += dt;
        const n = Math.min(6, Math.max(1, Math.round(dt / STEP))), h = dt / n;
        const windy = c.stateT < 1.2;
        for (let s = 0; s < n; s++) {
            const tt = t - dt + h * (s + 1);
            const P = c.joints, Q = c.prev;
            for (let i = 0; i < NJ; i++) {
                const p = P[i], q = Q[i];
                _a.subVectors(p, q).multiplyScalar(1 / h); _a.y -= CFG.GRAVITY * h;
                if (windy) {
                    windAt(p.y, tt, _wa, p.x, p.z);
                    _b.set(_wa.x - _a.x, _wa.y - _a.y, _wa.z - _a.z);
                    const k = DRAG[i] * _b.length();
                    _a.addScaledVector(_b, 1 - Math.exp(-k * h));
                }
                _a.multiplyScalar(0.998);
                q.copy(p); p.addScaledVector(_a, h);
            }
            for (let it = 0; it < 4; it++) {
                for (let l = 0; l < LINKS.length; l++) { const [a, b, st] = LINKS[l]; pull(P[a], P[b], REST.links[l] * c.tall, 1 / MASS[a], 1 / MASS[b], st, false); }
                for (let l = 0; l < MINS.length; l++) { const [a, b] = MINS[l]; pull(P[a], P[b], REST.mins[l] * c.tall, 1 / MASS[a], 1 / MASS[b], 1, true); }
                for (let i = 0; i < NJ; i++) {
                    const p = P[i], gy = gnd(p.x, p.z) + RAD[i];
                    if (p.y < gy) {
                        const q = Q[i], vy = (p.y - q.y) / h;
                        p.y = gy; q.y = p.y - Math.max(0, -vy) * 0.2 * h;
                        if (-vy > 9) c.hp -= (-vy - 9) * MASS[i] * 0.1;
                        // ground friction
                        q.x = lerp(q.x, p.x, 0.12); q.z = lerp(q.z, p.z, 0.12);
                    }
                }
            }
        }
        let ke = 0; for (let i = 0; i < NJ; i++) ke += c.joints[i].distanceTo(c.prev[i]) / h; ke /= NJ;
        c.rest = ke < 0.6 ? (c.rest || 0) + dt : 0;
        if (c.stateT > 1.6 && c.rest > 0.8) {
            if (c.hp <= 0) { c.state = 'DEAD'; c.frozen = true; this.stats.dead++; this._callHelp(c); }
            else if (c.hp < 35) { c.state = 'DOWN'; c.frozen = true; this._callHelp(c); }
            else {
                c.state = 'GETUP'; c.stateT = 0; c.snap = c.joints.map(p => p.clone());
                const pel = c.joints[J.PELVIS]; c.pos.set(pel.x, gnd(pel.x, pel.z), pel.z); c.speed = 0; c.c = 0.5;
            }
        }
    }
    _getup(c, dt) {
        c.stateT += dt;
        const k = smoothstep(0, 1, c.stateT / 1.1);
        const tmp = c._tmp || (c._tmp = Array.from({ length: NJ }, () => V()));
        poseInto({ x: c.pos.x, z: c.pos.z, gy: c.pos.y, yaw: c.yaw, speed: 0, c: lerp(0.6, 0, k), phase: 0, air: false, pitch: 0, gfn: gnd }, tmp);
        for (let i = 0; i < NJ; i++) { c.joints[i].lerpVectors(c.snap[i], tmp[i], k); c.prev[i].copy(c.joints[i]); }
        if (c.stateT >= 1.1) {
            c.state = 'PANIC'; c.stateT = 0;
            const p = c.danger || c.home;
            _a.subVectors(c.pos, p).setY(0).normalize();
            c.goal = V(c.pos.x + _a.x * 80, 0, c.pos.z + _a.z * 80); c.wish = 3.5;
        }
    }
    // someone close by comes to help
    _callHelp(v) {
        let best = null, bd = 60;
        for (const c of this.list) {
            if (c === v || c.script || c.studio || c.state === 'RAGDOLL' || c.state === 'DEAD' || c.state === 'DOWN' || c.state === 'GETUP' || c.state === 'HELP') continue;
            const d = c.pos.distanceTo(v.joints[J.CHEST]);
            if (d < bd && Math.random() < 0.7) { bd = d; best = c; }
        }
        if (best) { best.state = 'HELP'; best.helpee = v; best.stateT = 0; }
    }

    // ---------------------------------------------------------------- drawing
    _draw(cam) {
        const I = this.I; let nl = 0, nb = 0, nt = 0, ns = 0;
        const put = (mesh, i, m, color) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, _col.setHex(color)); };
        for (const c of this.list) {
            if (c.dressed || c.gone) continue;          // people on air are drawn by ui/newsfigures.js; boarded ones are on the bus
            const Jt = c.joints, col = c.col;
            // limbs
            const limbs = [[J.LSH, J.LEL, 0.045, col.shirt], [J.RSH, J.REL, 0.045, col.shirt], [J.LEL, J.LHA, 0.037, col.skin], [J.REL, J.RHA, 0.037, col.skin],
                [J.LHIP, J.LKN, 0.07, col.pants], [J.RHIP, J.RKN, 0.07, col.pants], [J.LKN, J.LFO, 0.052, col.pants], [J.RKN, J.RFO, 0.052, col.pants], [J.NECK, J.HEAD, 0.045, col.skin]];
            // a selfie: the arm holding the phone is behind the lens, not in the picture
            const selfie = c === this.featured && c.script && c.script.kind === 'vlog' && !c.script.broken;
            for (const [a, b, r, cc] of limbs) {
                if (selfie && (b === J.REL || b === J.RHA)) { put(I.limb, nl++, _m.makeScale(0, 0, 0), cc); continue; }
                _a.subVectors(Jt[b], Jt[a]); const len = _a.length() || 1e-4;
                _q.setFromUnitVectors(_y, _a.multiplyScalar(1 / len)); _p.addVectors(Jt[a], Jt[b]).multiplyScalar(0.5);
                put(I.limb, nl++, _m.compose(_p, _q, _s.set(r, len, r)), cc);
            }
            const balls = [[J.LSH, 0.058, col.shirt], [J.RSH, 0.058, col.shirt], [J.LEL, 0.042, col.shirt], [J.REL, 0.042, col.shirt], [J.LHA, 0.042, col.skin], [J.RHA, 0.042, col.skin],
                [J.LHIP, 0.085, col.pants], [J.RHIP, 0.085, col.pants], [J.LKN, 0.06, col.pants], [J.RKN, 0.06, col.pants]];
            for (const [j, r, cc] of balls) put(I.ball, nb++, selfie && (j === J.REL || j === J.RHA) ? _m.makeScale(0, 0, 0) : _m.compose(Jt[j], _q.identity(), _s.set(r, r, r)), cc);
            // torso and pelvis frames
            _a.subVectors(Jt[J.RSH], Jt[J.LSH]); _b.subVectors(Jt[J.NECK], Jt[J.PELVIS]); basis(_a, _b, _m);
            _d.lerpVectors(Jt[J.CHEST], Jt[J.NECK], -0.08);
            put(I.torso, nt, _m2.copy(_m).setPosition(_d), col.shirt);
            put(I.pelvis, nt, _m2.copy(_m).setPosition(Jt[J.PELVIS]), col.pants);
            _a.subVectors(Jt[J.RSH], Jt[J.LSH]); _b.subVectors(Jt[J.HEAD], Jt[J.NECK]); basis(_a, _b, _m);
            _m2.copy(_m).setPosition(Jt[J.HEAD]);
            const featured = !!c.faceG;
            if (featured) {
                const F = c.faceG; F.matrixAutoUpdate = false; F.matrix.copy(_m2).multiply(_FACE_OFS); F.matrixWorldNeedsUpdate = true;
                const S = c.script, talk = S && S.talk && !S.broken ? Math.max(0, Math.sin(this.t * 13 + c.id) * Math.sin(this.t * 3.1 + c.id)) : 0;
                F.userData.mouth.scale.y = 1 + talk * 4;
            }
            if (c.mic) {
                const h = Jt[J.RHA]; _a.subVectors(Jt[J.RHA], Jt[J.REL]).normalize();
                this.mic.position.copy(h); this.mic.quaternion.setFromUnitVectors(_y, _b.copy(_a).lerp(_y, 0.6).normalize()); this.mic.visible = true;
            }
            // the featured face replaces the plain head
            put(I.head, nt, featured ? _m2.clone().scale(_s.set(0.001, 0.001, 0.001)) : _m2, col.skin);
            const hm = _m2.clone();
            if (c.hijab) hm.scale(_s.set(1.08, 1.12, 1.08));
            put(I.hair, nt, featured ? hm.scale(_s.set(0.001, 0.001, 0.001)) : hm, col.hair);
            nt++;
            for (let f = 0; f < 2; f++) {
                const kn = Jt[f ? J.RKN : J.LKN], fo = Jt[f ? J.RFO : J.LFO];
                _a.subVectors(Jt[J.RHIP], Jt[J.LHIP]); _b.subVectors(kn, fo); basis(_a, _b, _m);
                _c.set(0, -0.03, -0.06).applyMatrix4(_m2.copy(_m).setPosition(0, 0, 0)); _p.copy(fo).add(_c);
                put(I.shoe, ns++, _m2.copy(_m).setPosition(_p), 0x1c1a18);
            }
        }
        // bags, stretchers under carried casualties, cloths over the dead
        let ng = 0, nst = 0, nsh = 0;
        for (const c of this.list) {
            if (c.gone) continue;
            if (c.bag && !c.dressed && (c.state === 'EVAC' || c.state === 'GATHER' || c.state === 'BOARD' || c.state === 'ARRIVE' || c.state === 'REGISTER') && ng < MAX) {
                const h = c.joints[J.RHA]; _q.setFromAxisAngle(_y, c.yaw); put(I.bag, ng++, _m.compose(_p.set(h.x, h.y - 0.16, h.z), _q, _s.set(1, 1, 1)), c.bag);
            }
            if (c.carried && nst < 24) {
                const K = c.carried, a = K.a.pos, b = K.b.pos; _a.subVectors(a, b); const yw = Math.atan2(_a.x, _a.z);
                _q.setFromAxisAngle(_y, yw); put(I.stretcher, nst++, _m.compose(_p.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.78, (a.z + b.z) / 2), _q, _s.set(1, 1, 1)), 0xe8641e);
            }
            if (c.covered && c.state === 'DEAD' && nsh < 40) {
                const p0 = c.joints[J.PELVIS], hd = c.joints[J.HEAD]; _a.subVectors(hd, p0); const yw = Math.atan2(_a.x, _a.z);
                _q.setFromAxisAngle(_y, yw); put(I.sheet, nsh++, _m.compose(_p.set((p0.x + hd.x) / 2, gnd(p0.x, p0.z) + 0.1, (p0.z + hd.z) / 2), _q, _s.set(1, 1, 1)), 0xeeeeea);
            }
        }
        I.bag.count = ng; I.stretcher.count = nst; I.sheet.count = nsh;
        I.limb.count = nl; I.ball.count = nb; I.torso.count = nt; I.pelvis.count = nt; I.head.count = nt; I.hair.count = nt; I.shoe.count = ns;
        for (const k in I) { I[k].instanceMatrix.needsUpdate = true; if (I[k].instanceColor) I[k].instanceColor.needsUpdate = true; }
        if (!this.list.some(c => c.mic && !c.dressed)) this.mic.visible = false;
    }
}

function pull(a, b, len, wa, wb, k, onlyMin) {
    _c.subVectors(b, a); const d = _c.length() || 1e-6;
    if (onlyMin && d >= len) return;
    const diff = (d - len) / d * k, w = wa + wb;
    a.addScaledVector(_c, diff * wa / w); b.addScaledVector(_c, -diff * wb / w);
}
