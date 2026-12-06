import * as THREE from 'three';
import { gnd, clamp, rand, ENV } from './config.js';
import { FX } from './particles.js';
import { TEX } from '../engine/assets.js';
import { startBuzz, playLaser, playEMP, playExplosion } from '../engine/audio.js';
import { threatClass } from './defense.js';

// ---------------------------------------------------------------------------
// War mode, second wave of weapons. Everything here is arcade-level game logic with made-up
// numbers tuned for play, not a model of any real system.
//
// Enemy threats (class Threat, duck-typed like a Missile so the air defence engages them):
//   drone   swarm of slow cheap drones          buzz   old pulsejet flying bomb (engine cuts, dives)
//   arm     radar-hunter: homes on our radar while it emits (or on the jammer)
//   rod     orbital kinetic rod, arrives from the SOUTH late in the war
//   rv      extra warhead from a splitting missile            debris  harmless piece / decoy
// Our side:
//   LaserSite  burns slow threats, needs dwell time, weakened by rain and cloud, overheats
//   Jammer     pushes satellite-guided threats off course; attracts radar-hunters
//   Loitering drone   circles an area and dives on an enemy launcher it finds
//   EMP        one shot: stuns enemy launchers and drops their drones in a wide area for 30 s
// ---------------------------------------------------------------------------

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

function mat(c, e = 0) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0.3, emissive: e ? c : 0, emissiveIntensity: e }); }
const MATS = {};
function M(name) {
    if (MATS[name]) return MATS[name];
    const c = { drone: 0x77786c, buzz: 0x55594a, arm: 0xdedbd2, rod: 0x9aa0a6, rv: 0x3a3a36, debris: 0x4a4640, own: 0x6f7d58 }[name] || 0x777777;
    return (MATS[name] = mat(c));
}

function buildMesh(kind) {
    const g = new THREE.Group();
    const add = (geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
    if (kind === 'drone' || kind === 'own') {
        // delta wing with a pusher prop (generic)
        const m = M(kind);
        add(new THREE.CylinderGeometry(0.25, 0.25, 3.2, 8), m, 0, 0, 0, Math.PI / 2);
        const wing = new THREE.Shape(); wing.moveTo(0, 1.4); wing.lineTo(1.9, -1.2); wing.lineTo(-1.9, -1.2); wing.closePath();
        add(new THREE.ShapeGeometry(wing), m, 0, 0, -0.2, -Math.PI / 2);
        add(new THREE.BoxGeometry(0.06, 0.5, 0.5), m, 1.8, 0.2, -1.1); add(new THREE.BoxGeometry(0.06, 0.5, 0.5), m, -1.8, 0.2, -1.1);
        g.children[1].material = m.clone(); g.children[1].material.side = THREE.DoubleSide;
    } else if (kind === 'buzz') {
        const m = M('buzz');
        add(new THREE.CylinderGeometry(0.4, 0.3, 6, 10), m, 0, 0, 0, Math.PI / 2);
        add(new THREE.BoxGeometry(5.2, 0.08, 1.0), m, 0, 0, 0.4);
        add(new THREE.CylinderGeometry(0.22, 0.22, 3.4, 8), m, 0, 0.7, -2.4, Math.PI / 2);   // pulsejet tube on top
        add(new THREE.BoxGeometry(1.8, 0.06, 0.6), m, 0, 0, -2.7);
    } else if (kind === 'arm') {
        const m = M('arm');
        add(new THREE.CylinderGeometry(0.16, 0.16, 4, 8), m, 0, 0, 0, Math.PI / 2);
        add(new THREE.ConeGeometry(0.16, 0.6, 8), m, 0, 0, 2.3, Math.PI / 2);
        add(new THREE.BoxGeometry(1.0, 0.04, 0.5), m, 0, 0, 0.3); add(new THREE.BoxGeometry(0.04, 1.0, 0.5), m, 0, 0, 0.3);
    } else if (kind === 'rod') {
        add(new THREE.CylinderGeometry(0.2, 0.2, 6, 8), M('rod'), 0, 0, 0, Math.PI / 2);
    } else if (kind === 'rv') {
        add(new THREE.ConeGeometry(0.4, 2.2, 10), M('rv'), 0, 0, 0, Math.PI / 2);
    } else {
        add(new THREE.BoxGeometry(rand(0.6, 1.4), rand(0.4, 1), rand(1, 2.5)), M('debris'));
    }
    g.traverse(o => { if (o.isMesh) o.castShadow = false; });
    return g;
}

// ---------------------------------------------------------------- a threat
let NEXT_ID = 1;
export class Threat {
    // o: { kind, pos, target, speed, alt, W, scale, guide: 'gps'|'inertial'|'radar', harmless, vel }
    constructor(scene, o) {
        this.id = NEXT_ID++;
        this.scene = scene;
        this.kind = o.kind;
        this.alive = true; this.enemy = true; this.age = 0;
        this.pos = o.pos.clone();
        this.target = o.target.clone(); this.goal = this.target.clone();
        this.speed = o.speed || 40; this.alt = o.alt || 60;
        this.guide = o.guide || 'gps';
        this.harmless = !!o.harmless;
        const ballisticKind = o.kind === 'rod' || o.kind === 'rv' || o.kind === 'debris';
        this.spec = { kind: ballisticKind ? 'ballistic' : 'cruise', cls: o.kind, model: o.kind, warhead: { W: o.W ?? 30, scale: o.scale ?? 0.4 } };
        this.phase = ballisticKind ? 'TERMINAL' : 'CRUISE';
        this.vel = o.vel ? o.vel.clone() : _v.copy(this.target).sub(this.pos).setY(0).normalize().multiplyScalar(this.speed).clone();
        this.jamOff = new THREE.Vector3(); this.jamDir = rand(0, Math.PI * 2);
        this.weave = rand(0, 6.28);
        this.mesh = buildMesh(o.kind);
        if (o.kind === 'debris') this.spin = new THREE.Vector3(rand(-3, 3), rand(-3, 3), rand(-3, 3));
        scene.add(this.mesh);
        if (o.kind === 'rod' || o.kind === 'rv' || o.kind === 'arm') {
            this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: o.kind === 'arm' ? 0xffd090 : 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
            this.glow.scale.setScalar(o.kind === 'rod' ? 10 : 5);
            scene.add(this.glow);
        }
        this.engine = (o.kind === 'drone' || o.kind === 'buzz') ? startBuzz(this.pos.x, this.pos.y, this.pos.z, o.kind === 'buzz' ? 'pulse' : 'drone') : null;
        this._place();
    }

    get agl() { return this.pos.y - gnd(this.pos.x, this.pos.z); }

    _place() {
        this.mesh.position.copy(this.pos);
        if (this.spin) { this.mesh.rotation.x += this.spin.x * 0.016; this.mesh.rotation.y += this.spin.y * 0.016; }
        else if (this.vel.lengthSq() > 1) this.mesh.lookAt(_w.copy(this.pos).add(this.vel));
        if (this.glow) this.glow.position.copy(this.pos);
    }

    // where it will land, for the radar and the defence (ballistic pieces: a vacuum estimate)
    _predict() {
        if (this.spec.kind !== 'ballistic') return;
        const vy = this.vel.y, h = Math.max(0, this.agl);
        const t = (vy + Math.sqrt(vy * vy + 2 * 9.81 * h)) / 9.81;
        this.goal.set(this.pos.x + this.vel.x * t, 0, this.pos.z + this.vel.z * t);
        this.goal.y = gnd(this.goal.x, this.goal.z);
    }

    update(dt, ext) {
        if (!this.alive) return;
        this.age += dt;
        const k = this.kind;
        if (ext.stunned(this.pos) && (k === 'drone' || k === 'buzz')) {
            // EMP: the electronics die and it falls out of the sky
            this.phase = 'TERMINAL'; this.engine && (this.engine.stop(), this.engine = null);
            this.vel.y -= 9.81 * dt; this.harmless = true;
        } else if (k === 'drone' || k === 'buzz' || k === 'arm') this._fly(dt, ext);
        else {
            // ballistic piece
            this.vel.y -= 9.81 * dt;
            if (k === 'debris') this.vel.multiplyScalar(1 - (this.agl < 400 ? 0.35 : 0.04) * dt);    // light pieces slow in thick air
            if (k === 'rv') {
                // a warhead steers gently toward its aim point
                const tti = Math.max(0.5, this.agl / Math.max(30, -this.vel.y));
                _v.copy(this.target).sub(this.pos).divideScalar(tti);
                this.vel.x += (_v.x - this.vel.x) * Math.min(1, dt * 0.8);
                this.vel.z += (_v.z - this.vel.z) * Math.min(1, dt * 0.8);
            }
            if (k === 'debris' && this.decoy && this.agl < 380 && !this.decoyKnown) { this.decoyKnown = true; ext.onDecoyKnown && ext.onDecoyKnown(this); }
            this._predict();
            if (this.glow) this.glow.material.opacity = clamp(-this.vel.y / 300, 0.3, 1);
            if (k === 'rod' && Math.random() < dt * 30) FX.fire.emit({ x: this.pos.x, y: this.pos.y, z: this.pos.z, size: 2.5, size1: 0.5, life: 0.4, heat: 1, cool: 2, r: 1, g: 0.85, b: 0.6, a: 0.8, drag: 0, wind: 0 });
        }
        this.pos.addScaledVector(this.vel, dt);
        this._place();
        if (this.engine) this.engine.update(this.pos);
        if (this.agl <= 0.5) ext.impact(this);
    }

    _fly(dt, ext) {
        const k = this.kind;
        // guidance target
        let goal = this.target;
        if (k === 'arm') {
            const src = ext.emitter();
            if (src) { this.target.copy(src); this.lost = 0; }
            else {
                // the emitter went quiet: fly on to the remembered point, drifting more every second
                this.lost = (this.lost || 0) + dt;
                if (!this.driftDir) this.driftDir = rand(0, 6.28);
                this.target.x += Math.cos(this.driftDir) * 9 * dt; this.target.z += Math.sin(this.driftDir) * 9 * dt;
            }
            goal = this.target;
        }
        if (this.guide === 'gps' && ext.jamming(this.pos)) {
            // jammed: the satellite fix wanders off and the drone follows it
            this.jamOff.x += Math.cos(this.jamDir) * 14 * dt; this.jamOff.z += Math.sin(this.jamDir) * 14 * dt;
            this.jammed = true;
        }
        this.goal.copy(goal).add(this.jamOff); this.goal.y = gnd(this.goal.x, this.goal.z);
        const dx = this.goal.x - this.pos.x, dz = this.goal.z - this.pos.z, d = Math.hypot(dx, dz);
        if (this.phase === 'CRUISE') {
            // fly toward the goal at a set height, weaving a little
            this.weave += dt * 0.7;
            const hdg = Math.atan2(dz, dx) + (k === 'drone' ? Math.sin(this.weave) * 0.25 : 0);
            const want = _v.set(Math.cos(hdg) * this.speed, 0, Math.sin(hdg) * this.speed);
            const turn = k === 'buzz' ? 0.6 : 1.6;
            this.vel.x += (want.x - this.vel.x) * Math.min(1, dt * turn);
            this.vel.z += (want.z - this.vel.z) * Math.min(1, dt * turn);
            const hWant = gnd(this.pos.x, this.pos.z) + this.alt;
            this.vel.y = clamp((hWant - this.pos.y) * 0.8, -15, 15);
            const dive = k === 'buzz' ? 300 : k === 'arm' ? 260 : 70;
            if (d < dive) {
                this.phase = 'TERMINAL';
                if (k === 'buzz' && this.engine) { this.engine.stop(); this.engine = null; ext.say && ext.say('BOM TERBANG MESIN MATI · MENUKIK', true); }
            }
        } else {
            // terminal: dive at the goal (the pulsejet just glides down under gravity)
            if (k === 'buzz') { this.vel.y -= 9.81 * dt; this.vel.x += (dx / Math.max(1, d) * this.speed - this.vel.x) * dt * 0.3; this.vel.z += (dz / Math.max(1, d) * this.speed - this.vel.z) * dt * 0.3; }
            else {
                const sp = k === 'arm' ? this.speed * 1.2 : 60;
                _v.copy(this.goal).sub(this.pos).normalize().multiplyScalar(sp);
                this.vel.lerp(_v, Math.min(1, dt * 2.5));
            }
        }
        if (k === 'drone' && Math.random() < dt * 4) FX.smoke.emit({ x: this.pos.x, y: this.pos.y, z: this.pos.z, vx: 0, vy: 0, vz: 0, size: 0.3, size1: 1.2, life: 1.2, a: 0.15, r: 0.5, g: 0.5, b: 0.5, drag: 2, wind: 0.5, heat: 0.1, cool: 2 });
    }

    dispose() {
        this.alive = false;
        if (this.engine) { this.engine.stop(); this.engine = null; }
        this.scene.remove(this.mesh);
        if (this.glow) this.scene.remove(this.glow);
    }
}

// ---------------------------------------------------------------- our loitering drone
class Loiterer {
    constructor(scene, from, area) {
        this.scene = scene;
        this.pos = from.clone().setY(gnd(from.x, from.z) + 8);
        this.area = area.clone();
        this.vel = new THREE.Vector3(0, 30, 0);
        this.alive = true; this.age = 0; this.state = 'TRANSIT'; this.loiter = 0; this.ang = 0;
        this.mesh = buildMesh('own'); scene.add(this.mesh);
        this.engine = startBuzz(this.pos.x, this.pos.y, this.pos.z, 'drone');
    }
    update(dt, ext) {
        this.age += dt;
        const ground = gnd(this.pos.x, this.pos.z);
        let want;
        if (this.state === 'TRANSIT') {
            want = _v.copy(this.area).setY(ground + 170).sub(this.pos);
            if (Math.hypot(want.x, want.z) < 90) this.state = 'LOITER';
            want.normalize().multiplyScalar(70);
        } else if (this.state === 'LOITER') {
            this.loiter += dt; this.ang += dt * 0.55;
            const c = _w.set(this.area.x + Math.cos(this.ang) * 90, 0, this.area.z + Math.sin(this.ang) * 90);
            want = _v.set(c.x, ground + 160, c.z).sub(this.pos).normalize().multiplyScalar(45);
            // the seeker: any enemy launcher in view
            const prey = ext.findPrey(this.pos, 260);
            if (prey) { this.prey = prey; this.state = 'ATTACK'; ext.say('DRONE PEMBURU MENEMUKAN ' + prey.name + ' · MENYERANG'); }
            else if (this.loiter > 75) { this.state = 'ATTACK'; this.prey = null; ext.say('DRONE PEMBURU KEHABISAN BAHAN BAKAR', true); }
        } else {
            const tp = this.prey && !this.prey.dead ? this.prey.worldPos : null;
            want = tp ? _v.copy(tp).setY(tp.y + 1).sub(this.pos).normalize().multiplyScalar(85) : _v.set(this.vel.x * 0.5, -40, this.vel.z * 0.5);
        }
        this.vel.lerp(want, Math.min(1, dt * 1.5));
        this.pos.addScaledVector(this.vel, dt);
        this.mesh.position.copy(this.pos);
        this.mesh.lookAt(_w.copy(this.pos).add(this.vel));
        if (this.engine) this.engine.update(this.pos);
        if (this.pos.y - gnd(this.pos.x, this.pos.z) < 1.5 && this.age > 2) {
            ext.ownDroneHit(this.pos.clone(), !!this.prey);
            this.dispose();
        }
    }
    dispose() { this.alive = false; if (this.engine) { this.engine.stop(); this.engine = null; } this.scene.remove(this.mesh); }
}

// ---------------------------------------------------------------- laser emitter
const LASER_DWELL = { drone: 1.1, buzz: 1.6, rocket: 1.5, cruise: 2.4, arm: 2.2, debris: 3.5, rv: 6, ballistic: 6, glide: 7, rod: 99 };
class LaserSite {
    constructor(scene, x, z, name, shadows) {
        this.name = name; this.alive = true; this.hp = 1;
        this.root = new THREE.Group(); this.root.position.set(x, gnd(x, z), z);
        const box = (w, h, d, y, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.y = y; o.castShadow = shadows; this.root.add(o); return o; };
        const olive = new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.8, metalness: 0.3 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.3, metalness: 0.8 });
        box(5, 2.2, 3, 1.1, olive);            // power container
        this.head = new THREE.Group(); this.head.position.y = 3.1; this.root.add(this.head);
        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.2, 12), olive); ped.position.y = -0.4; this.head.add(ped);
        const turret = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), dark); turret.position.y = 0.5; this.head.add(turret);
        this.lens = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), new THREE.MeshBasicMaterial({ color: 0x66ccff }));
        this.lens.position.set(0, 0.5, 0.92); this.head.add(this.lens);
        scene.add(this.root);
        this.pos = this.root.position;
        this.heat = 0; this.over = false; this.target = null; this.dwell = 0; this.soundT = 0;
        // the beam: a thin additive line from the lens to the target
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
        this.beam = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x9fe0ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        this.beam.frustumCulled = false; this.beam.visible = false; scene.add(this.beam);
        this.spot = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffe0c0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        this.spot.scale.setScalar(6); this.spot.visible = false; scene.add(this.spot);
        this.range = 650;
    }
    kill() { this.alive = false; this.target = null; this.beam.visible = false; this.spot.visible = false; this.root.traverse(o => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0x151412, roughness: 1 }); }); }
}

// how much of the beam's power gets through the weather (rain and thick cloud scatter it)
export function laserWeather() {
    const w = ENV.w || {};
    return clamp(1 - 0.7 * (w.rain || 0) - 0.45 * Math.max(0, (w.cloud || 0) - 0.45) - 0.05 * (w.fog || 0), 0.15, 1);
}

// ---------------------------------------------------------------- the manager
export const PLUS = {
    lasers: [{ x: -320, z: 560, name: 'LASER SURYA' }, { x: 360, z: 640, name: 'LASER BAHARI' }],
    upper: [{ x: 60, z: 470, name: 'LAPIS ATAS' }],
    loiterers: 3, loiterRegen: 90, emp: 1,
    jammerPos: { x: 30, z: 420 }, jammerRange: 1100,
};

export class WarPlus {
    constructor(war, ctx) {
        this.war = war; this.ctx = ctx;
        this.list = [];              // enemy threats from this module
        this.own = [];               // our loitering drones
        this.lasers = PLUS.lasers.map(l => new LaserSite(ctx.scene, l.x, l.z, l.name, ctx.Q.shadows));
        this.radarOn = true;
        this.jammer = { on: false, energy: 1 };
        this.loiterers = PLUS.loiterers; this.loiterT = 0;
        this.emp = PLUS.emp;
        this.stuns = [];             // { x, z, r, until }
        this.enemyRadarStun = 0;
        this.armWarned = false;
        this.rods = 3;
    }

    // ---------------------------------------------------------------- queries for threats
    stunned(p) { const t = this.war.time; return this.stuns.some(s => t < s.until && Math.hypot(p.x - s.x, p.z - s.z) < s.r); }
    jamming(p) { return this.jammer.on && Math.hypot(p.x - PLUS.jammerPos.x, p.z - PLUS.jammerPos.z) < PLUS.jammerRange; }
    // what a radar-hunter homes on: the jammer while it transmits, else our radar while it emits
    emitter() {
        if (this.jammer.on) return new THREE.Vector3(PLUS.jammerPos.x, gnd(PLUS.jammerPos.x, PLUS.jammerPos.z), PLUS.jammerPos.z);
        const r = this.war.radar;
        return r.alive && this.radarOn ? r.center : null;
    }
    say(text, warn) { this.war.say(text, warn); }
    findPrey(p, r) {
        let best = null, bd = r;
        for (const t of this.war.enemy.tels) {
            if (t.dead) continue;
            const d = Math.hypot(t.worldPos.x - p.x, t.worldPos.z - p.z);
            if (d < bd) { bd = d; best = t; }
        }
        return best;
    }

    // ---------------------------------------------------------------- spawning
    spawn(o) { const t = new Threat(this.ctx.scene, o); this.list.push(t); return t; }

    // enemy waves of the new weapons, called on each enemy strike
    enemyTurn(I, targets, aim) {
        const W = this.war, time = W.time;
        const pickT = (f) => W._pick(targets, f);
        const northStart = (tx) => new THREE.Vector3(clamp(tx + rand(-500, 500), -1300, 1300), 0, -1350);
        // drone swarm
        if (time > 50 && Math.random() < 0.3 + I * 0.3) {
            const n = Math.round(5 + I * 9);
            const tg = pickT();
            if (tg) {
                for (let i = 0; i < n; i++) {
                    const p = northStart(tg.p.x); p.x += rand(-80, 80); p.z += rand(-60, 60); p.y = gnd(p.x, p.z) + 60;
                    this.spawn({ kind: 'drone', pos: p, target: aim(tg.p), speed: rand(36, 46), alt: rand(45, 75), W: 25, scale: 0.35, guide: 'gps' });
                }
                this.say(`KAWANAN ${n} DRONE MENDEKAT DARI UTARA`, true);
            }
        }
        // pulsejet flying bombs
        if (time > 80 && Math.random() < 0.22 + I * 0.15) {
            const n = 2 + Math.floor(Math.random() * 3);
            for (let i = 0; i < n; i++) {
                const tg = pickT(x => x.city) || pickT();
                if (!tg) break;
                const p = northStart(tg.p.x); p.y = gnd(p.x, p.z) + 120;
                this.spawn({ kind: 'buzz', pos: p, target: aim(tg.p), speed: 72, alt: 120, W: 220, scale: 0.75, guide: 'inertial' });
            }
            this.say(`${n} BOM TERBANG PULSEJET · DENGARKAN SUARANYA`, true);
        }
        // radar hunters
        if (time > 110 && W.radar.alive && Math.random() < 0.28) {
            const n = 1 + (I > 0.5 ? 1 : 0);
            for (let i = 0; i < n; i++) {
                const src = this.emitter() || W.radar.center;
                const p = northStart(src.x); p.y = gnd(p.x, p.z) + 220;
                this.spawn({ kind: 'arm', pos: p, target: src.clone(), speed: 120, alt: 220, W: 90, scale: 0.55, guide: 'radar' });
            }
            this.say('RUDAL PEMBURU RADAR · MATIKAN RADAR (K) SEBELUM IA DEKAT', true);
        }
        // orbital rods from the south, late
        if (time > 330 && this.rods > 0 && Math.random() < 0.25) {
            this.rods--;
            const tg = pickT(x => !x.city) || pickT();
            if (tg) {
                const t = aim(tg.p);
                const p = new THREE.Vector3(t.x + rand(-100, 100), 1900, t.z + 1500);
                const v = _v.copy(t).sub(p).normalize().multiplyScalar(520).clone();
                this.spawn({ kind: 'rod', pos: p, target: t, vel: v, W: 700, scale: 1.1, guide: 'inertial' });
                this.say('SERANGAN DARI ORBIT · DATANG DARI SELATAN!', true);
            }
        }
    }

    // an enemy ballistic missile just launched: some of them will split or break apart
    tagMissile(m, I) {
        if (m.spec.kind !== 'ballistic' || m.spec.cluster) return;
        if (m.spec.id === 'LIQ' && Math.random() < 0.6) m.splitMode = 'breakup';
        else if (m.spec.id === 'SOL' && I > 0.3 && Math.random() < 0.4) m.splitMode = 'multi';
    }
    _splits() {
        for (const m of this.ctx.missiles.list) {
            if (!m.alive || !m.enemy || !m.splitMode || m.splitDone || m.vel.y >= 0) continue;
            const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
            if (m.splitMode === 'breakup' && agl < 800) {
                // an old missile breaks up on the way down: pieces fall with it, only one is the warhead
                m.splitDone = true;
                for (let i = 0; i < 3; i++) this.spawn({ kind: 'debris', pos: m.pos, target: m.target, vel: _v.copy(m.vel).add(_w.set(rand(-22, 22), rand(-8, 8), rand(-22, 22))).clone(), harmless: true });
                this.say('RUDAL MUSUH PECAH DI UDARA · SERPIHAN DI RADAR', true);
            } else if (m.splitMode === 'multi' && agl < 1300) {
                m.splitDone = true;
                for (let i = 0; i < 2; i++) {
                    const a = rand(0, 6.28), r = rand(40, 90);
                    const t = new THREE.Vector3(m.target.x + Math.cos(a) * r, 0, m.target.z + Math.sin(a) * r); t.y = gnd(t.x, t.z);
                    this.spawn({ kind: 'rv', pos: m.pos, target: t, vel: _v.copy(m.vel).add(_w.set(rand(-12, 12), 0, rand(-12, 12))).clone(), W: 180, scale: 0.65 });
                }
                for (let i = 0; i < 3; i++) {
                    const d = this.spawn({ kind: 'debris', pos: m.pos, target: m.target, vel: _v.copy(m.vel).add(_w.set(rand(-25, 25), rand(-5, 5), rand(-25, 25))).clone(), harmless: true });
                    d.decoy = true;
                }
                this.say('HULU LEDAK GANDA + UMPAN · RADAR BELUM BISA MEMBEDAKAN', true);
            }
        }
    }
    onDecoyKnown() { if (!this._decoySaid || this.war.time - this._decoySaid > 6) { this._decoySaid = this.war.time; this.say('UMPAN TERIDENTIFIKASI · DIABAIKAN'); } }

    impact(t) {
        if (!t.alive) return;
        const p = t.pos.clone(); p.y = gnd(p.x, p.z);
        t.dispose();
        if (t.harmless) {
            // a piece of junk: a puff of dust
            for (let i = 0; i < 6; i++) FX.smoke.emit({ x: p.x, y: p.y + 0.5, z: p.z, vx: rand(-3, 3), vy: rand(1, 4), vz: rand(-3, 3), size: 1, size1: 5, life: rand(3, 6), a: 0.4, r: 0.6, g: 0.55, b: 0.45, drag: 2, wind: 0.4, heat: 0.1, cool: 2 });
            return;
        }
        const wh = t.spec.warhead;
        this.ctx.explosions.detonate(p, wh.scale, { W: wh.W, kind: 'ground' });
        this.ctx.onShock && this.ctx.onShock(p, wh.scale);
        this.war.onEnemyImpact(p);
    }

    // ---------------------------------------------------------------- player actions
    toggleRadar() { this.radarOn = !this.radarOn; return this.radarOn; }
    toggleJammer() {
        if (!this.jammer.on && this.jammer.energy < 0.15) return null;
        this.jammer.on = !this.jammer.on; return this.jammer.on;
    }
    launchLoiterer(area) {
        if (this.loiterers <= 0 || !area) return false;
        this.loiterers--;
        const from = this.ctx.battery.tels.find(t => !t.dead)?.worldPos || this.war.base;
        this.own.push(new Loiterer(this.ctx.scene, new THREE.Vector3(from.x + 6, 0, from.z + 6), area));
        return true;
    }
    ownDroneHit(p, armed) {
        this.ctx.explosions.detonate(p, armed ? 0.55 : 0.3, { W: armed ? 140 : 30, kind: 'ground' });
        this.ctx.onShock && this.ctx.onShock(p, 0.5);
    }
    fireEMP(at) {
        if (this.emp <= 0 || !at) return false;
        this.emp--;
        const p = new THREE.Vector3(at.x, gnd(at.x, at.z) + 900, at.z);
        // a sudden violet-white flash high over the area, then everything electronic below goes dark
        this.ctx.lights.flash(p.x, p.y, p.z, 0xd8d0ff, 4e6, 4000, 1.4, 'flash');
        for (let i = 0; i < 3; i++) FX.blast && FX.blast.emit({ x: p.x, y: p.y, z: p.z, size: 60, size1: 600, grow: 1, life: 1.6, a: 0.5, r: 0.75, g: 0.7, b: 1, drag: 0, buoy: 0, wind: 0, fadeIn: 0.01 });
        playEMP();
        const until = this.war.time + 30;
        this.stuns.push({ x: at.x, z: at.z, r: 650, until });
        let n = 0;
        for (const t of this.war.enemy.tels) if (!t.dead && Math.hypot(t.worldPos.x - at.x, t.worldPos.z - at.z) < 650) { t.ai.stunUntil = until; n++; }
        const er = this.war.enemyRadar?.center;
        if (er && Math.hypot(er.x - at.x, er.z - at.z) < 650) this.enemyRadarStun = until;
        this.say(n ? `EMP · ${n} PELUNCUR MUSUH LUMPUH 30 DETIK` : 'EMP · TIDAK ADA PELUNCUR DI AREA ITU', !n);
        return true;
    }

    // ---------------------------------------------------------------- tick
    update(dt) {
        const W = this.war;
        this._splits();
        for (const t of this.list) t.update(dt, this);
        this.list = this.list.filter(t => t.alive);
        for (const d of this.own) d.update(dt, this);
        this.own = this.own.filter(d => d.alive);
        if (this.loiterers < PLUS.loiterers) { this.loiterT += dt; if (this.loiterT > PLUS.loiterRegen) { this.loiterT = 0; this.loiterers++; } }
        // jammer energy
        const J = this.jammer;
        if (J.on) { J.energy -= dt / 40; if (J.energy <= 0) { J.energy = 0; J.on = false; this.say('JAMMER KEHABISAN DAYA', true); } }
        else J.energy = Math.min(1, J.energy + dt / 70);
        this._lasers(dt, W.threats);
    }

    _lasers(dt, threats) {
        const wx = laserWeather();
        for (const L of this.lasers) {
            L.beam.visible = false; L.spot.visible = false;
            if (!L.alive) continue;
            // cooling
            L.heat = Math.max(0, L.heat - dt * (L.target ? 0 : 0.18));
            if (L.over && L.heat < 0.3) L.over = false;
            if (L.over) { L.target = null; continue; }
            // keep the current target while it stays in range, else take the nearest worth burning
            if (!L.target || !L.target.alive || L.target.decoyKnown || L.target.pos.distanceTo(L.pos) > L.range) {
                L.target = null; L.dwell = 0;
                let best = null, bs = Infinity;
                for (const m of threats) {
                    if (!m.alive || m.decoyKnown || m.phase === 'IGNITION' || m.phase === 'BOOST') continue;
                    const d = m.pos.distanceTo(L.pos); if (d > L.range) continue;
                    const need = LASER_DWELL[threatClass(m)] ?? 6;
                    if (need > 20) continue;
                    const score = need * 120 + d;
                    if (score < bs) { bs = score; best = m; }
                }
                L.target = best;
            }
            const m = L.target;
            if (!m) continue;
            L.heat += dt / 9;
            if (L.heat >= 1) { L.over = true; L.target = null; this.say(`${L.name} TERLALU PANAS · PENDINGINAN`, true); continue; }
            const need = (LASER_DWELL[threatClass(m)] ?? 6) / wx;
            L.dwell += dt;
            // aim the head and draw the beam
            const from = _v.copy(L.lens.position).applyMatrix4(L.head.matrixWorld);
            L.head.lookAt(m.pos); L.root.updateMatrixWorld(true);
            const a = L.beam.geometry.attributes.position.array;
            a[0] = from.x; a[1] = from.y; a[2] = from.z; a[3] = m.pos.x; a[4] = m.pos.y; a[5] = m.pos.z;
            L.beam.geometry.attributes.position.needsUpdate = true;
            L.beam.visible = true; L.beam.material.opacity = 0.35 + 0.55 * wx;
            L.spot.visible = true; L.spot.position.copy(m.pos); L.spot.scale.setScalar(3 + 4 * (L.dwell / need));
            if (Math.random() < dt * 20) FX.spark.emit({ x: m.pos.x, y: m.pos.y, z: m.pos.z, vx: rand(-10, 10), vy: rand(-5, 10), vz: rand(-10, 10), size: 0.4, size1: 0.1, life: rand(0.3, 0.8), heat: 1, cool: 1.5, r: 1, g: 1, b: 1, a: 1, drag: 1, wind: 0, grav: 9.8 });
            L.soundT -= dt;
            if (L.soundT <= 0) { playLaser(L.pos.x, L.pos.y + 3, L.pos.z, 1.2); L.soundT = 1.2; }
            if (L.dwell >= need) {
                L.target = null; L.dwell = 0;
                this.war.killThreat(m, 'LASER');
            }
        }
    }

    // anything here near a blast takes damage (lasers are point targets)
    onBlast(p, hit) { for (const L of this.lasers) hit(L, (u, pos) => { u.kill(); this.war._wreckFire(pos); this.say(`${u.name} HANCUR`, true); }); }

    mapInfo() {
        return {
            lasers: this.lasers.map(L => ({ x: L.pos.x, z: L.pos.z, alive: L.alive, firing: !!L.target, over: L.over, tx: L.target?.pos.x, tz: L.target?.pos.z })),
            own: this.own.map(d => ({ x: d.pos.x, z: d.pos.z, ax: d.area.x, az: d.area.z, attack: d.state === 'ATTACK' })),
            stuns: this.stuns.filter(s => this.war.time < s.until).map(s => ({ x: s.x, z: s.z, r: s.r })),
            jam: this.jammer.on ? { x: PLUS.jammerPos.x, z: PLUS.jammerPos.z, r: PLUS.jammerRange } : null,
        };
    }
}

export { playExplosion };
