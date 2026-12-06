import * as THREE from 'three';
import { gnd, clamp } from './config.js';
import { buildModel } from './arsenal.js';
import { missileType } from './missileTypes.js';
import { materials, PartList, wheelGeos } from './launcher.js';
import { TEX } from '../engine/assets.js';
import { FX } from './particles.js';

// ---------------------------------------------------------------------------
// Tube launchers on a 6x6 truck (original designs). Local frame like the TEL: +X forward,
// +Y up, +Z right. A launcher holds several rounds in tubes on an elevating (and for the
// rocket launcher, traversing) mount, and runs its own sequence:
//   TRAVEL → DEPLOY (jacks) → AIM (traverse/elevate) → READY → FIRE … → STOW → RELOAD
// Interface shared with the TEL: order(), update(), state/statusText, queue, onLaunch, name.
// ---------------------------------------------------------------------------

export function truck(P, len = 10.4) {
    const x0 = -len / 2 - 0.4;
    // chassis rails, deck, fenders
    P.box('dark', len, 0.32, 0.2, x0 + len / 2, 1.05, 0.6);
    P.box('dark', len, 0.32, 0.2, x0 + len / 2, 1.05, -0.6);
    for (let i = 0; i < 6; i++) P.box('dark', 0.16, 0.22, 1.25, x0 + 0.5 + i * (len - 1) / 5, 1.05, 0);
    P.box('camo', len - 3.2, 0.12, 2.6, x0 + (len - 3.2) / 2, 1.3, 0);
    // conventional cab with a sloped windscreen
    const cab = new THREE.Shape();
    cab.moveTo(0, 0); cab.lineTo(2.3, 0); cab.lineTo(2.45, 0.85); cab.lineTo(2.1, 1.7); cab.lineTo(0.1, 1.78); cab.lineTo(0, 1.6); cab.closePath();
    const cg = new THREE.ExtrudeGeometry(cab, { depth: 2.5, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 });
    const cx = x0 + len - 2.45;
    P.add('camo', cg, cx, 1.25, -1.25);
    P.box('glass', 0.06, 0.6, 2.2, cx + 2.31, 2.55, 0, 0, 0, 0.42);
    for (const sd of [-1, 1]) {
        P.box('glass', 1.1, 0.5, 0.04, cx + 1.1, 2.6, sd * 1.32);
        P.cyl('lamp', 0.12, 0.12, 0.06, 12, cx + 2.5, 1.65, sd * 0.95, 0, 0, Math.PI / 2);
        P.box('dark', 0.04, 0.34, 0.2, cx + 1.9, 2.75, sd * 1.45);
        P.box('dark', 0.55, 0.06, 0.3, cx + 0.5, 1.3, sd * 1.36);
    }
    P.box('dark', 0.22, 0.3, 2.6, cx + 2.6, 1.05, 0);
    P.box('dark', 0.05, 0.5, 1.6, cx + 2.5, 1.35, 0);
    // fuel tank, tool lockers, tail lights
    P.cyl('dark', 0.32, 0.32, 1.2, 14, cx - 0.6, 1.0, 1.15, Math.PI / 2, 0, Math.PI / 2);
    P.box('camo', 1.2, 0.6, 0.35, cx - 0.7, 1.0, -1.15);
    for (const sd of [-1, 1]) P.box('tail', 0.05, 0.12, 0.22, x0 - 0.02, 1.25, sd * 1.15);
    // wheels: 3 axles
    const W = wheelGeos();
    const axles = [cx + 1.2, x0 + 2.6, x0 + 1.0];
    for (const ax of axles) for (const sd of [-1, 1]) {
        P.add('rubber', W.tire, ax, 0.78, sd * 1.22);
        P.add('hub', W.hub, ax, 0.78, sd * 1.22);
        P.add('dark', W.cap, ax, 0.78, sd * 1.22);
        P.box('camo', 1.7, 0.06, 0.62, ax, 1.62, sd * 1.22);
    }
    return { x0, cx };
}

export class TubeLauncher {
    constructor(scene, x, z, yaw, opts) {
        this.scene = scene;
        this.M = materials();
        this.root = new THREE.Group();
        this.root.position.set(x, gnd(x, z), z);
        this.root.rotation.y = yaw;
        this.yaw = yaw;
        this.body = new THREE.Group(); this.root.add(this.body);
        this.shadows = !!opts.shadows;
        this.name = opts.name;
        this.type = opts.type;
        this.spec = missileType(this.type);
        this.kind = opts.kind;
        this.queue = []; this.missile = null;
        this.state = 'TRAVEL'; this.t = 0; this.hold = 0; this.reloadT = 0;
        this.az = 0; this.el = 0; this.azWant = 0; this.elWant = 0; this.jackDown = 0;
        this.onLaunch = null;
        this.erectDur = 0;
        scene.add(this.root);
    }

    get worldPos() { return this.root.position; }
    get lastType() { return this.type; }
    get loaded() { return this.tubes.filter(tb => tb.model).length; }
    get capacity() { return this.tubes.length; }
    order(target, delay = 0, type) { this.queue.push({ target: target.clone(), delay, type: type || this.type }); }

    // a different round was ordered: the loaded ones come out, the new type is loaded tube by tube
    _swapType(type) {
        for (const tb of this.tubes) if (tb.model) { this.cradle.remove(tb.model.root); tb.model.dispose && tb.model.dispose(); tb.model = null; }
        this.type = type; this.spec = missileType(type);
        this.reloadT = 0;
    }

    _finish() {
        // beacon, jacks
        const P = new PartList();
        this.jackPos = this.jackPos || [[-3.8, 1.5], [-3.8, -1.5], [1.6, 1.5], [1.6, -1.5]];
        const J = new PartList();
        for (const [jx, jz] of this.jackPos) {
            P.box('camo', 0.36, 0.9, 0.36, jx, 1.3, jz);
            J.cyl('metal', 0.1, 0.1, 1.1, 10, jx, 0.55, jz);
            J.cyl('dark', 0.3, 0.34, 0.1, 14, jx, 0, jz);
        }
        this.body.add(P.build(this.M, this.shadows));
        this.jacks = J.build(this.M, this.shadows); this.body.add(this.jacks);
        this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.16, 10), this.M.beacon.clone());
        this.beacon.position.copy(this.beaconPos); this.body.add(this.beacon);
        this.beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffaa22, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
        this.beaconGlow.scale.setScalar(3); this.beaconGlow.position.copy(this.beaconPos); this.body.add(this.beaconGlow);
        this.headGlows = [];
        for (const sd of [-1, 1]) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xfff2d8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5 }));
            s.position.set(this.headX, 1.65, sd * 0.95); s.scale.setScalar(2); this.body.add(s); this.headGlows.push(s);
        }
        for (const tb of this.tubes) this._load(tb);
        this._pose();
    }

    _load(tb) {
        const m = buildModel(this.type);
        m.root.rotation.z = -Math.PI / 2;      // missile +Y → tube +X
        m.root.position.copy(tb.pos);
        this.cradle.add(m.root);
        tb.model = m;
        if (tb.cover) tb.cover.visible = true;
    }

    // world azimuth of the target → mount traverse angle relative to the truck
    _aimAt(target) {
        const p = this.root.position;
        const th = Math.atan2(-(target.z - p.z), target.x - p.x);
        let a = th - this.yaw;
        while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    _pose() {
        this.mount.rotation.y = this.az;
        this.cradle.rotation.z = this.el;
        const lift = this.jackDown * 0.12;
        this.body.position.y = lift;
        this.jacks.position.y = (1 - this.jackDown) * 0.65 - lift;
    }

    _fire(job) {
        const tb = this.tubes.find(x => x.model);
        if (!tb) return false;
        const m = tb.model; tb.model = null;
        m.root.updateWorldMatrix(true, false);
        // canister/tube cover blows off and a puff leaves the tube rear
        if (tb.cover) {
            tb.cover.visible = false;
            const c = new THREE.Vector3(); tb.cover.getWorldPosition(c);
            for (let i = 0; i < 6; i++) FX.spark.emit({ x: c.x, y: c.y, z: c.z, vx: (Math.random() - 0.5) * 12, vy: Math.random() * 10, vz: (Math.random() - 0.5) * 12, size: 0.25, size1: 0.05, life: 0.5, heat: 0.6, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1, wind: 0, grav: 9.8 });
        }
        if (tb.rear) {
            const r = new THREE.Vector3(); tb.rear.getWorldPosition(r);
            for (let i = 0; i < 10; i++) FX.smoke.emit({ x: r.x, y: r.y, z: r.z, vx: (Math.random() - 0.5) * 8, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 8, size: 1, size1: 6, life: 6 + Math.random() * 6, a: 0.5, r: 0.85, g: 0.84, b: 0.82, drag: 1.2, wind: 0.2, heat: 0.3, cool: 2 });
        }
        this.onLaunch && this.onLaunch(this, m, job.target);
        return true;
    }

    _go(s) { this.state = s; this.t = 0; }

    update(dt, t, night) {
        this.t += dt;
        const st = this.state;
        const rate = this.slewRate;
        const slew = () => {
            this.az += clamp(this.azWant - this.az, -rate * dt, rate * dt);
            this.el += clamp(this.elWant - this.el, -rate * 0.7 * dt, rate * 0.7 * dt);
            return Math.abs(this.azWant - this.az) < 0.004 && Math.abs(this.elWant - this.el) < 0.004;
        };
        const job = this.queue[0];
        const swap = job && job.type !== this.type;
        if (swap && st === 'READY') { this._go('STOW'); return; }
        if (st === 'TRAVEL') {
            if (job) {
                if (swap) { this._swapType(job.type); this._go('RELOAD'); }
                else if (job.delay > 0) job.delay -= dt;
                else this._go(this.loaded ? 'DEPLOY' : 'RELOAD');
            }
        } else if (st === 'DEPLOY') {
            this.jackDown = clamp(this.t / 1.6, 0, 1);
            if (this.t > 1.7) this._go('AIM');
        } else if (st === 'AIM') {
            if (job) { this.azWant = this.traverse ? this._aimAt(job.target) : 0; this.elWant = this.elevation; }
            if (slew()) this._go('READY');
        } else if (st === 'READY') {
            if (job) {
                if (job.delay > 0) job.delay -= dt;
                else if (!this.loaded) this._go('STOW');
                else {
                    const want = this.traverse ? this._aimAt(job.target) : 0;
                    if (Math.abs(want - this.az) > 0.01) { this._go('AIM'); }
                    else { this.queue.shift(); this._fire(job); this._go('FIRING'); }
                }
            } else if (this.t > 7) this._go('STOW');
        } else if (st === 'FIRING') {
            if (this.t > this.interval) this._go(this.queue.length ? 'AIM' : 'READY');
        } else if (st === 'STOW') {
            this.azWant = 0; this.elWant = 0;
            if (slew()) {
                this.jackDown = clamp(this.jackDown - dt / 1.2, 0, 1);
                if (this.jackDown <= 0) {
                    if (job && job.type !== this.type) this._swapType(job.type);
                    this._go(this.loaded < this.capacity ? 'RELOAD' : 'TRAVEL');
                }
            }
        } else if (st === 'RELOAD') {
            this.reloadT += dt;
            if (this.reloadT > this.reloadPer) {
                this.reloadT = 0;
                const tb = this.tubes.find(x => !x.model);
                if (tb) this._load(tb);
            }
            if (this.loaded === this.capacity || (this.queue.length && this.loaded >= Math.min(this.capacity, this.queue.length))) this._go(this.queue.length ? 'DEPLOY' : 'TRAVEL');
        }
        const moving = st === 'AIM' || st === 'STOW' || st === 'DEPLOY' || st === 'RELOAD';
        const pulse = moving ? Math.max(0, Math.sin(t * 9)) : 0;
        this.beacon.material.emissiveIntensity = pulse * 6;
        this.beaconGlow.material.opacity = pulse * (0.4 + night * 0.6);
        for (const g of this.headGlows) g.material.opacity = 0.12 + night * 0.6;
        this._pose();
    }

    get statusText() {
        const n = `${this.loaded}/${this.capacity}`;
        return ({ TRAVEL: `SIAGA ${n}`, DEPLOY: 'STABILISASI', AIM: 'MEMBIDIK', READY: `SIAP TEMBAK ${n}`, FIRING: `MENEMBAK ${n}`, STOW: 'MERAPIKAN', RELOAD: `ISI ULANG ${n}` })[this.state] || this.state;
    }
}

// Cruise-missile canister launcher: a box of four canisters that elevates to 35° over the rear
// of the truck; fixed in azimuth (the missiles turn after launch).
export class CanisterLauncher extends TubeLauncher {
    constructor(scene, x, z, yaw, opts) {
        super(scene, x, z, yaw, { ...opts, type: 'CRU', kind: 'KJ' });
        const P = new PartList();
        const { x0, cx } = truck(P, 12.0);
        this.headX = cx + 2.55;
        this.beaconPos = new THREE.Vector3(cx + 1.2, 3.12, 0.8);
        this.body.add(P.build(this.M, this.shadows));
        // the mount: fixed turntable plate; the cradle pivots at the rear of the deck
        this.mount = new THREE.Group(); this.mount.position.set(x0 + 0.6, 1.5, 0); this.body.add(this.mount);
        this.cradle = new THREE.Group(); this.mount.add(this.cradle);
        const C = new PartList();
        const L = 8.4, w = 0.74;
        // 2 x 2 canisters with ribs, rear plugs and front covers
        this.tubes = [];
        const coverMat = new THREE.MeshStandardMaterial({ color: 0x3d4033, roughness: 0.8 });
        for (const [cy, cz] of [[0.48, -0.4], [0.48, 0.4], [1.24, -0.4], [1.24, 0.4]]) {
            C.box('camo', L, w, w, L / 2, cy, cz);
            for (let i = 0; i < 5; i++) C.box('dark', 0.1, w + 0.06, w + 0.06, 0.6 + i * (L - 1.2) / 4, cy, cz);
            const pos = new THREE.Vector3(0.35, cy, cz);
            const cover = new THREE.Mesh(new THREE.BoxGeometry(0.06, w * 0.9, w * 0.9), coverMat);
            cover.position.set(L + 0.03, cy, cz); this.cradle.add(cover);
            const rear = new THREE.Object3D(); rear.position.set(-0.3, cy, cz); this.cradle.add(rear);
            this.tubes.push({ pos, model: null, cover, rear });
        }
        C.box('dark', 0.4, 1.7, 1.8, 0.1, 0.86, 0);       // rear frame
        C.box('dark', 6.5, 0.18, 0.16, 3.6, 0.04, 0.72); C.box('dark', 6.5, 0.18, 0.16, 3.6, 0.04, -0.72);
        this.cradle.add(C.build(this.M, this.shadows));
        // elevating ram
        this.ram = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1, 12), this.M.metal);
        this.ram.castShadow = this.shadows; this.body.add(this.ram);
        this.elevation = THREE.MathUtils.degToRad(35);
        this.traverse = false;
        this.slewRate = 0.45; this.interval = 2.2; this.reloadPer = 4.5;
        this._finish();
    }
    _pose() {
        super._pose();
        // ram from the deck to a point under the cradle
        const A = new THREE.Vector3(this.mount.position.x + 4.2, 1.45, 0);
        const c = Math.cos(this.el), s = Math.sin(this.el);
        const B = new THREE.Vector3(this.mount.position.x + 3.0 * c, this.mount.position.y + 3.0 * s, 0);
        const d = B.clone().sub(A);
        this.ram.position.copy(A).addScaledVector(d, 0.5);
        this.ram.scale.set(1, d.length(), 1);
        this.ram.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    }
}

// Guided-rocket launcher: a traversing, elevating pod of eight tubes (2 rows of 4).
export class RocketLauncher extends TubeLauncher {
    constructor(scene, x, z, yaw, opts) {
        super(scene, x, z, yaw, { ...opts, type: 'RKT', kind: 'RA' });
        const P = new PartList();
        const { x0, cx } = truck(P, 9.6);
        this.headX = cx + 2.55;
        this.beaconPos = new THREE.Vector3(cx + 1.2, 3.12, 0.8);
        this.body.add(P.build(this.M, this.shadows));
        // turntable at the rear of the deck
        this.mount = new THREE.Group(); this.mount.position.set(x0 + 2.6, 1.42, 0); this.body.add(this.mount);
        const T = new PartList();
        T.cyl('dark', 1.1, 1.1, 0.25, 24, 0, 0.12, 0);
        T.box('camo', 1.2, 1.4, 0.3, 0, 0.9, 1.0); T.box('camo', 1.2, 1.4, 0.3, 0, 0.9, -1.0);
        this.mount.add(T.build(this.M, this.shadows));
        this.cradle = new THREE.Group(); this.cradle.position.set(0, 1.5, 0); this.mount.add(this.cradle);
        const C = new PartList();
        const L = 5.4, r = 0.21;
        // pod frame centred on the trunnion, tubes run from x = -2.0 to x = +3.4
        C.box('camo', L, 1.0, 1.7, L / 2 - 2.0, 0.55, 0);
        C.box('dark', 0.12, 1.06, 1.76, -2.0, 0.55, 0); C.box('dark', 0.12, 1.06, 1.76, L - 2.0, 0.55, 0);
        C.cyl('metal', 0.1, 0.1, 2.0, 10, 0, 0, 0, Math.PI / 2, 0, 0);
        this.cradle.add(C.build(this.M, this.shadows));
        this.tubes = [];
        const capMat = new THREE.MeshStandardMaterial({ color: 0x2c2d25, roughness: 0.8 });
        for (const ty of [0.3, 0.8]) for (const tz of [-0.6, -0.2, 0.2, 0.6]) {
            const cap = new THREE.Mesh(new THREE.CircleGeometry(r * 0.95, 14), capMat);
            cap.rotation.y = Math.PI / 2; cap.position.set(L - 1.98, ty, tz); this.cradle.add(cap);
            const rear = new THREE.Object3D(); rear.position.set(-2.2, ty, tz); this.cradle.add(rear);
            this.tubes.push({ pos: new THREE.Vector3(-1.85, ty, tz), model: null, cover: cap, rear });
        }
        this.elevation = THREE.MathUtils.degToRad(50);
        this.traverse = true;
        this.slewRate = 0.7; this.interval = 0.65; this.reloadPer = 1.6;
        this.jackPos = [[-3.4, 1.45], [-3.4, -1.45], [0.4, 1.45], [0.4, -1.45]];
        this._finish();
    }
}
