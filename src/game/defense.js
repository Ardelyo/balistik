import * as THREE from 'three';
import { gnd, clamp, rand } from './config.js';
import { FX } from './particles.js';
import { TEX } from '../engine/assets.js';
import { playInterceptorLaunch, playCIWS } from '../engine/audio.js';

// ---------------------------------------------------------------------------
// Air defence for war mode.
//  - SamSite: a trailer with four canisters raised toward the threat sector. Fires interceptors.
//  - Interceptor: boosts out of the canister, then flies a predictive-pursuit course (aim at the
//    threat's position one time-to-go ahead) with a lateral acceleration limit. A proximity fuze
//    checks the true closest approach between frames (closing speeds of ~400 m/s cover tens of
//    metres per frame), and the kill is a probability roll that depends on the threat type.
//  - Ciws: a close-in gun. While a threat is inside its envelope it fires tracer bursts and has a
//    kill hazard per second (high against rockets and cruise missiles, low against a fast RV).
// The radar (a structure from Targets) gates everything: without it the interceptors fly on
// optical tracking at a fraction of the kill probability and the map shows no impact prediction.
// ---------------------------------------------------------------------------

export const PK = { ballistic: 0.7, glide: 0.35, cruise: 0.85, rocket: 0.8, drone: 0.9, buzz: 0.85, arm: 0.75, rv: 0.6, rod: 0.12, debris: 0.7 };
const CIWS_HAZARD = { ballistic: 0.35, glide: 0.22, cruise: 1.1, rocket: 1.3, drone: 1.8, buzz: 1.4, arm: 0.9, rv: 0.3, rod: 0.05, debris: 0.35 };
// threats the upper tier engages high above the defended area
const UPPER_CLS = new Set(['ballistic', 'glide', 'rv', 'debris', 'rod']);
const FUZE = 9;            // proximity fuze radius (m)
const V_MAX = 290;         // interceptor top speed (world m/s; enemy RVs descend at ~150 m/s)
const A_LAT = 260;         // lateral acceleration limit (m/s²)
const BURN = 5.5;          // motor burn time (s)
const LIFE = 14;

export function threatClass(m) {
    const s = m.spec;
    if (s.cls) return s.cls;
    if (s.kind === 'glide') return 'glide';
    if (s.kind === 'cruise') return 'cruise';
    if (s.model === 'rocket') return 'rocket';
    return 'ballistic';
}

// can this round be engaged now? (not on the pad or in its boost, and on its way down)
export function engageable(m) {
    if (!m.alive || m.decoyKnown) return false;
    if (m.phase === 'IGNITION' || m.phase === 'BOOST') return false;
    if (m.spec.kind === 'cruise') return m.phase === 'CRUISE' || m.phase === 'TERMINAL';
    if (m.phase === 'GLIDE' || m.phase === 'TERMINAL') return true;
    return m.vel.y < 0;
}

// estimated seconds to impact
export function timeToImpact(m) {
    const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
    const g = m.goal || m.target;
    if (m.spec.kind === 'cruise' || m.phase === 'GLIDE') {
        const d = Math.hypot(g.x - m.pos.x, g.z - m.pos.z);
        return d / Math.max(30, Math.hypot(m.vel.x, m.vel.z));
    }
    if (m.vel.y >= 0) {
        // still climbing: time to apogee plus the fall from there (vacuum estimate)
        const up = m.vel.y / 9.81, hMax = agl + m.vel.y * m.vel.y / 19.62;
        return up + Math.sqrt(2 * Math.max(0, hMax) / 9.81);
    }
    return agl / Math.max(30, -m.vel.y);
}

// predicted ground impact point (what the radar's track filter reports)
export function impactPoint(m) { return m.goal || m.target; }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

function mats() {
    if (mats.m) return mats.m;
    mats.m = {
        olive: new THREE.MeshStandardMaterial({ color: 0x4d5236, roughness: 0.8, metalness: 0.3 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x2b2c27, roughness: 0.75, metalness: 0.5 }),
        steel: new THREE.MeshStandardMaterial({ color: 0x8c8e88, roughness: 0.4, metalness: 0.85 }),
        white: new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.45, metalness: 0.2 }),
        burnt: new THREE.MeshStandardMaterial({ color: 0x151412, roughness: 1, metalness: 0.2 }),
        glass: new THREE.MeshStandardMaterial({ color: 0x1a2228, roughness: 0.15, metalness: 0.6 }),
    };
    return mats.m;
}

function box(parent, mat, w, h, d, x, y, z, shadows) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = shadows; m.receiveShadow = shadows;
    parent.add(m); return m;
}
function cyl(parent, mat, r0, r1, h, seg, x, y, z, shadows) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat);
    m.position.set(x, y, z); m.castShadow = shadows; m.receiveShadow = shadows;
    parent.add(m); return m;
}

// burn a destroyed model: every mesh turns to char
export function charModel(root) {
    const M = mats();
    root.traverse(o => { if (o.isMesh && !o.userData.keep) o.material = M.burnt; });
}

// ---------------------------------------------------------------- launcher site
export class SamSite {
    constructor(scene, x, z, name, opts = {}) {
        const M = mats(), sh = !!opts.shadows;
        this.name = name;
        this.root = new THREE.Group();
        this.root.position.set(x, gnd(x, z), z);
        // canisters face north (−Z): local +X → world −Z
        this.root.rotation.y = Math.PI / 2;
        this.yaw = Math.PI / 2;
        // two-axle trailer
        box(this.root, M.olive, 7.2, 0.5, 2.4, 0, 1.1, 0, sh);
        box(this.root, M.dark, 1.6, 0.25, 0.25, 4.3, 0.95, 0, sh);
        for (const ax of [-2.2, -0.9]) for (const sd of [-1, 1]) {
            const w = cyl(this.root, M.dark, 0.48, 0.48, 0.35, 14, ax, 0.48, sd * 1.15, sh);
            w.rotation.x = Math.PI / 2;
        }
        for (const [jx, jz] of [[-3.2, 1.3], [-3.2, -1.3], [2.8, 1.3], [2.8, -1.3]]) cyl(this.root, M.steel, 0.08, 0.08, 1.0, 8, jx, 0.5, jz, sh);
        // the canister pack on its elevating frame
        this.pack = new THREE.Group(); this.pack.position.set(-3.0, 1.4, 0);
        this.pack.rotation.z = THREE.MathUtils.degToRad(58);
        this.root.add(this.pack);
        this.tubes = [];
        for (const [cy, cz] of [[0.42, -0.45], [0.42, 0.45], [1.3, -0.45], [1.3, 0.45]]) {
            box(this.pack, M.olive, 6.4, 0.82, 0.82, 3.2, cy, cz, sh);
            for (let i = 0; i < 4; i++) box(this.pack, M.dark, 0.08, 0.88, 0.88, 0.4 + i * 1.9, cy, cz, sh);
            const cover = box(this.pack, M.white, 0.05, 0.74, 0.74, 6.43, cy, cz, sh);
            const mouth = new THREE.Object3D(); mouth.position.set(6.6, cy, cz); this.pack.add(mouth);
            this.tubes.push({ cover, mouth });
        }
        box(this.root, M.dark, 0.3, 1.4, 0.3, -0.4, 1.9, 0.9, sh); box(this.root, M.dark, 0.3, 1.4, 0.3, -0.4, 1.9, -0.9, sh);
        scene.add(this.root);
        this.root.updateMatrixWorld(true);
        this.upper = !!opts.upper;
        this.capacity = opts.cap || 4;
        this.loaded = this.capacity;
        if (this.upper) this.tubes.forEach(t => { t.cover.material = M.steel; });
        this.reloadT = 0;
        this.cool = 0;
        this.alive = true; this.hp = 1;
        this.pos = this.root.position;
        this._syncCovers();
    }
    _syncCovers() { this.tubes.forEach((t, i) => { t.cover.visible = i < this.loaded; }); }
    // mouth position and axis of the next loaded canister
    muzzle(outP, outDir) {
        const tb = this.tubes[this.capacity - this.loaded] || this.tubes[0];
        tb.mouth.getWorldPosition(outP);
        outDir.set(1, 0, 0).applyQuaternion(this.pack.getWorldQuaternion(new THREE.Quaternion())).normalize();
        return tb;
    }
    update(dt, defense) {
        this.cool = Math.max(0, this.cool - dt);
        if (!this.alive) return;
        // reload from the shared reserve, one round at a time
        const key = this.upper ? 'upperReserve' : 'reserve';
        if (this.loaded < this.capacity && defense[key] > 0) {
            this.reloadT += dt;
            if (this.reloadT > (this.upper ? 16 : 9)) { this.reloadT = 0; this.loaded++; defense[key]--; this._syncCovers(); }
        } else this.reloadT = 0;
    }
    kill() { this.alive = false; this.loaded = 0; charModel(this.root); this._syncCovers(); }
}

// ---------------------------------------------------------------- close-in gun
export class Ciws {
    constructor(scene, x, z, name, opts = {}) {
        const M = mats(), sh = !!opts.shadows;
        this.name = name;
        this.root = new THREE.Group();
        this.root.position.set(x, gnd(x, z), z);
        box(this.root, M.olive, 3.2, 1.2, 3.2, 0, 0.6, 0, sh);
        this.turret = new THREE.Group(); this.turret.position.set(0, 1.2, 0); this.root.add(this.turret);
        cyl(this.turret, M.white, 0.9, 1.0, 1.3, 16, 0, 0.65, 0, sh);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.white);
        dome.position.set(0, 1.9, 0); dome.castShadow = sh; this.turret.add(dome);
        this.gun = new THREE.Group(); this.gun.position.set(0, 1.0, 0); this.turret.add(this.gun);
        const barrel = cyl(this.gun, M.dark, 0.16, 0.16, 2.6, 10, 0, 0, 1.4, sh);
        barrel.rotation.x = Math.PI / 2;
        scene.add(this.root);
        this.pos = this.root.position;
        this.alive = true; this.hp = 1;
        this.ammo = 12;           // seconds of fire
        this.target = null;
        this.soundT = 0;
        this.range = 230;
    }
    kill() { this.alive = false; this.target = null; charModel(this.root); }
    muzzle(out) { return out.set(0, 0, 2.7).applyMatrix4(this.gun.matrixWorld); }
}

// ---------------------------------------------------------------- interceptor round
class Interceptor {
    constructor(scene, p, dir, threat, pk, vmax = V_MAX) {
        this.vmax = vmax;
        const M = mats();
        this.pos = p.clone(); this.prev = p.clone();
        this.vel = dir.clone().multiplyScalar(45);
        this.dir = dir.clone();
        this.threat = threat; this.pk = pk;
        this.age = 0; this.alive = true;
        this.mesh = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 2.6, 8), M.white); body.userData.keep = true;
        const nose = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.6, 8), M.white); nose.position.y = 1.6;
        this.mesh.add(body, nose);
        this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffd6a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
        this.glow.scale.setScalar(7);
        scene.add(this.mesh, this.glow);
        this.scene = scene;
        this._place();
    }
    _place() {
        this.mesh.position.copy(this.pos);
        this.mesh.quaternion.setFromUnitVectors(_a.set(0, 1, 0), this.dir);
        this.glow.position.copy(this.dir).multiplyScalar(-1.6).add(this.pos);
    }
    dispose() { this.scene.remove(this.mesh, this.glow); this.alive = false; }
}

// ---------------------------------------------------------------- the whole system
export class AirDefense {
    constructor(scene, opts) {
        this.scene = scene;
        this.lights = opts.lights;
        this.sites = opts.sites.map(s => new SamSite(scene, s.x, s.z, s.name, { ...opts, upper: false }));
        for (const u of opts.upper || []) this.sites.push(new SamSite(scene, u.x, u.z, u.name, { ...opts, upper: true, cap: 2 }));
        this.upperReserve = opts.upperReserve ?? 2;
        this.guns = opts.guns.map(s => new Ciws(scene, s.x, s.z, s.name, opts));
        this.reserve = opts.reserve ?? 16;
        this.rounds = [];
        this.auto = true;
        this.radarAlive = () => true;
        this.defended = () => true;
        this.onKill = null;      // (threat, how) => void
        this.onMiss = null;      // (threat) => void
        this.onFire = null;      // (site, threat) => void
        this.stats = { fired: 0, kills: 0, gunKills: 0 };
        // tracer pool: one line segment per tracer
        const N = 160;
        this.tr = { pos: new Float32Array(N * 6), list: [], N };
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(this.tr.pos, 3).setUsage(THREE.DynamicDrawUsage));
        g.setDrawRange(0, 0);
        this.tracers = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
        this.tracers.frustumCulled = false;
        scene.add(this.tracers);
    }

    get ready() { return this.sites.reduce((a, s) => a + (s.alive && !s.upper ? s.loaded : 0), 0); }
    get upperReady() { return this.sites.reduce((a, s) => a + (s.alive && s.upper ? s.loaded : 0), 0); }
    get sitesAlive() { return this.sites.filter(s => s.alive && !s.upper).length; }

    // fire one interceptor at a threat from the best site (closest to the predicted impact with a
    // round in a canister and its launch cool-down elapsed)
    engage(m, upper = false) {
        const ip = impactPoint(m);
        let best = null, bd = Infinity;
        for (const s of this.sites) {
            if (!s.alive || s.loaded <= 0 || s.cool > 0 || s.upper !== upper) continue;
            const d = Math.hypot(s.pos.x - ip.x, s.pos.z - ip.z) + Math.hypot(s.pos.x - m.pos.x, s.pos.z - m.pos.z) * 0.3;
            if (d < bd) { bd = d; best = s; }
        }
        if (!best) return false;
        const p = new THREE.Vector3(), dir = new THREE.Vector3();
        best.muzzle(p, dir);
        best.loaded--; best.cool = 0.7; best._syncCovers();
        const pk = (PK[threatClass(m)] ?? 0.6) * (this.radarAlive() ? 1 : 0.4) * (upper ? 0.85 : 1);
        const r = new Interceptor(this.scene, p, dir, m, pk, upper ? 470 : V_MAX);
        if (upper) r.upper = true;
        this.rounds.push(r);
        m._ad = m._ad || { assigned: 0 };
        m._ad.assigned++;
        this.stats.fired++;
        // launch blast: flash, smoke from the canister, the roar
        this.lights.flash(p.x, p.y, p.z, 0xffd0a0, 4e4, 200, 0.5, 'fire');
        for (let i = 0; i < 14; i++) FX.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-6, 6) - dir.x * 10, vy: rand(0, 4), vz: rand(-6, 6) - dir.z * 10, size: 1.2, size1: 7, life: rand(5, 9), a: 0.55, r: 0.86, g: 0.85, b: 0.82, drag: 1.5, wind: 0.25, heat: 0.4, cool: 2 });
        playInterceptorLaunch(p.x, p.y, p.z);
        this.onFire && this.onFire(best, m);
        return true;
    }

    // automatic engagement doctrine: threats whose predicted impact is in the defended area get
    // two interceptors (one for rockets and cruise missiles), launched once inside the envelope
    _auto(threats) {
        if (!this.radarAlive()) return;   // no fire-control solution without the radar
        const list = threats.filter(m => engageable(m) && this.defended(impactPoint(m)))
            .sort((a, b) => timeToImpact(a) - timeToImpact(b));
        for (const m of list) {
            const c = threatClass(m);
            const want = c === 'rocket' || c === 'cruise' ? 1 : 2;
            const tti = timeToImpact(m);
            const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
            if (tti > 11 || agl > 900) continue;
            m._ad = m._ad || { assigned: 0 };
            if (m._ad.assigned >= want) continue;
            if (!this.engage(m)) break;
        }
        // upper tier: one shot at a ballistic-class threat while it is still high
        for (const m of threats) {
            if (!engageable(m) || !UPPER_CLS.has(threatClass(m)) || !this.defended(impactPoint(m))) continue;
            const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
            if (agl < 650 || (m._ad && m._ad.upper)) continue;
            if (this.engage(m, true)) { m._ad.upper = 1; m._ad.assigned--; }
        }
    }

    // manual: one round at the most urgent threat that is not yet covered
    manual(threats) {
        const list = threats.filter(m => engageable(m)).sort((a, b) => ((a._ad && a._ad.assigned) || 0) - ((b._ad && b._ad.assigned) || 0) || timeToImpact(a) - timeToImpact(b));
        if (!list.length) return 'NONE';
        return this.engage(list[0]) ? 'OK' : 'EMPTY';
    }

    update(dt, t, threats) {
        // a resupply convoy brings a spare interceptor now and then
        this.resupplyT = (this.resupplyT || 0) + dt;
        if (this.resupplyT > 45) { this.resupplyT = 0; if (this.reserve < 24) this.reserve++; }
        for (const s of this.sites) s.update(dt, this);
        if (this.auto) this._auto(threats);
        this._rounds(dt, threats);
        this._guns(dt, t, threats);
        this._tracers(dt);
        // remember where every threat was, for next frame's closest-approach test
        for (const m of threats) (m._prevPos || (m._prevPos = new THREE.Vector3())).copy(m.pos);
    }

    _rounds(dt, threats) {
        for (const r of this.rounds) {
            if (!r.alive) continue;
            r.age += dt;
            r.prev.copy(r.pos);
            let m = r.threat;
            // the threat is gone (hit by the other round, or it landed): pick up another one nearby
            if (!m || !m.alive) {
                m = r.threat = threats.find(x => engageable(x) && x.pos.distanceTo(r.pos) < 700 && (!x._ad || x._ad.assigned < 2)) || null;
                if (m) { m._ad = m._ad || { assigned: 0 }; m._ad.assigned++; }
            }
            const speed = r.vel.length();
            if (r.age < 0.55 || !m) {
                // boost straight out of the canister (or fly on until self-destruct)
                r.vel.addScaledVector(r.dir, (r.age < BURN ? 140 : -8) * dt);
            } else {
                // predictive pursuit: aim one time-to-go ahead of the threat
                const tgo = clamp(m.pos.distanceTo(r.pos) / Math.max(80, speed + 40), 0, 6);
                const aim = _a.copy(m.vel).multiplyScalar(tgo).add(m.pos);
                const want = _b.copy(aim).sub(r.pos).normalize();
                const v = _c.copy(r.vel).normalize();
                // lateral acceleration toward the desired heading, capped
                const lat = _d.copy(want).addScaledVector(v, -want.dot(v));
                const latMag = Math.min(A_LAT, lat.length() * speed * 6);
                if (lat.lengthSq() > 1e-8) r.vel.addScaledVector(lat.normalize(), latMag * dt);
                const thrust = r.age < BURN ? 150 : 0;
                r.vel.addScaledVector(v, thrust * dt);
            }
            r.vel.y -= 9.81 * dt * 0.3;
            if (r.vel.length() > r.vmax) r.vel.setLength(r.vmax);
            r.vel.multiplyScalar(1 - 0.02 * dt);
            r.pos.addScaledVector(r.vel, dt);
            r.dir.copy(r.vel).normalize();
            r._place();
            r.glow.material.opacity = r.age < BURN ? 0.95 : 0.25;
            // exhaust trail
            if (r.age < BURN) {
                const tail = _a.copy(r.dir).multiplyScalar(-1.6).add(r.pos);
                FX.smoke.emit({ x: tail.x, y: tail.y, z: tail.z, vx: -r.dir.x * 6, vy: -r.dir.y * 6, vz: -r.dir.z * 6, size: 0.7, size1: 3.5, grow: 0.6, life: rand(3, 5), a: 0.42, r: 0.93, g: 0.92, b: 0.9, drag: 2.5, wind: 0.3, heat: 0.25, cool: 2, fadeIn: 0.02 });
                FX.fire.emit({ x: tail.x, y: tail.y, z: tail.z, vx: -r.dir.x * 20 + r.vel.x * 0.6, vy: -r.dir.y * 20 + r.vel.y * 0.6, vz: -r.dir.z * 20 + r.vel.z * 0.6, size: 0.6, size1: 1.4, life: 0.08, heat: 0.9, cool: 6, r: 1, g: 0.9, b: 0.75, a: 0.5, drag: 3, wind: 0 });
            }
            // proximity fuze: closest approach during this frame (both moved linearly)
            if (m && m.alive && m._prevPos) {
                const r0 = _a.copy(m._prevPos).sub(r.prev), r1 = _b.copy(m.pos).sub(r.pos);
                const dr = _c.copy(r1).sub(r0);
                const s = clamp(-r0.dot(dr) / Math.max(1e-6, dr.lengthSq()), 0, 1);
                const dmin = _d.copy(r0).addScaledVector(dr, s).length();
                if (dmin < FUZE) {
                    const at = r.prev.clone().lerp(r.pos, s);
                    this._burst(at);
                    r.dispose();
                    if (Math.random() < r.pk) { this.stats.kills++; this.onKill && this.onKill(m, 'SAM', at); }
                    else { if (m._ad) m._ad.assigned = Math.max(0, m._ad.assigned - 1); this.onMiss && this.onMiss(m); }
                    continue;
                }
            }
            const agl = r.pos.y - gnd(r.pos.x, r.pos.z);
            if (r.age > LIFE || (agl < 0 && r.age > 1)) {
                if (agl > 5) this._burst(r.pos);    // self-destruct in the air
                r.dispose();
                if (m && m._ad) m._ad.assigned = Math.max(0, m._ad.assigned - 1);
            }
        }
        this.rounds = this.rounds.filter(r => r.alive);
    }

    _burst(p) {
        this.lights.flash(p.x, p.y, p.z, 0xffe6c0, 6e4, 260, 0.3, 'flash');
        FX.fire.emit({ x: p.x, y: p.y, z: p.z, size: 6, size1: 14, life: 0.25, heat: 1, cool: 3, r: 1, g: 1, b: 1, a: 1, drag: 0, wind: 0 });
        if (FX.blast) FX.blast.emit({ x: p.x, y: p.y, z: p.z, size: 7, size1: 19, grow: 1.6, life: 1.6, a: 1, r: 1, g: 1, b: 1, drag: 2, buoy: 0.5, wind: 0.3, fadeIn: 0.02 });
        for (let i = 0; i < 22; i++) FX.spark.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-60, 60), vy: rand(-40, 60), vz: rand(-60, 60), size: 0.5, size1: 0.1, life: rand(0.5, 1.4), heat: 1, cool: 1.2, r: 1, g: 1, b: 1, a: 1, drag: 1.2, wind: 0, grav: 9.8 });
        for (let i = 0; i < 6; i++) FX.smoke.emit({ x: p.x, y: p.y, z: p.z, vx: rand(-8, 8), vy: rand(-3, 5), vz: rand(-8, 8), size: 3, size1: 11, life: rand(8, 14), a: 0.5, r: 0.3, g: 0.29, b: 0.27, drag: 2, wind: 0.3, heat: 0.4, cool: 1.5 });
        this.burst && this.burst(p);
    }

    _guns(dt, t, threats) {
        for (const g of this.guns) {
            if (!g.alive) continue;
            // pick the closest threat inside the envelope
            let best = null, bd = g.range;
            for (const m of threats) {
                if (!engageable(m)) continue;
                const d = m.pos.distanceTo(g.pos);
                const agl = m.pos.y - gnd(m.pos.x, m.pos.z);
                if (d < bd && agl > 4) { bd = d; best = m; }
            }
            g.ammo = Math.min(12, g.ammo + (best ? 0 : dt * 0.3));
            g.target = best && g.ammo > 0 ? best : null;
            if (!g.target) { g.soundT = 0; continue; }
            const m = g.target;
            g.ammo -= dt;
            // slew the turret and barrel at the threat (lead it a little)
            const lead = _a.copy(m.vel).multiplyScalar(bd / 900).add(m.pos);
            const dx = lead.x - g.pos.x, dz = lead.z - g.pos.z, dy = lead.y - (g.pos.y + 2.2);
            g.turret.rotation.y = Math.atan2(dx, dz);
            g.gun.rotation.x = -Math.atan2(dy, Math.hypot(dx, dz));
            g.root.updateMatrixWorld(true);
            // tracers: ~25 visible per second, each a short streak flying at 1000 m/s with spread
            const mz = g.muzzle(_b);
            const n = Math.random() < dt * 25 ? 1 : 0;
            for (let i = 0; i < n + (dt > 0.03 ? 1 : 0); i++) {
                const dir = _c.copy(lead).sub(mz).normalize();
                dir.x += rand(-0.02, 0.02); dir.y += rand(-0.02, 0.02); dir.z += rand(-0.02, 0.02); dir.normalize();
                this.tr.list.push({ p: mz.clone(), v: dir.clone().multiplyScalar(1000), life: 0.35 });
            }
            if (g.soundT <= 0) { playCIWS(g.pos.x, g.pos.y + 2, g.pos.z, 0.9); g.soundT = 0.85; }
            g.soundT -= dt;
            this.lights.flash(mz.x, mz.y, mz.z, 0xffc070, 3000, 60, 0.06, 'flash');
            // kill hazard
            const hz = (CIWS_HAZARD[threatClass(m)] ?? 0.5) * (this.radarAlive() ? 1 : 0.6) * clamp(1.4 - bd / g.range, 0.3, 1);
            if (Math.random() < 1 - Math.exp(-hz * dt)) {
                this.stats.gunKills++;
                this._burst(m.pos.clone());
                this.onKill && this.onKill(m, 'CIWS', m.pos.clone());
            }
        }
    }

    _tracers(dt) {
        const T = this.tr;
        let k = 0;
        for (const s of T.list) {
            s.life -= dt; s.p.addScaledVector(s.v, dt);
            if (s.life <= 0 || k >= T.N) continue;
            const e = _a.copy(s.v).multiplyScalar(-0.012).add(s.p);
            T.pos.set([s.p.x, s.p.y, s.p.z, e.x, e.y, e.z], k * 6); k++;
        }
        T.list = T.list.filter(s => s.life > 0);
        if (T.list.length > T.N) T.list.splice(0, T.list.length - T.N);
        this.tracers.geometry.setDrawRange(0, k * 2);
        this.tracers.geometry.attributes.position.needsUpdate = true;
    }
}
