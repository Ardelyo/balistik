import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gnd, clamp, lerp } from './config.js';
import { FX } from './particles.js';

// ---------------------------------------------------------------------------
// Road vehicles: private cars and motorbikes... no, cars only (motorbikes would be too small to
// read), ambulances, police cars, fire engines, SAR trucks, army trucks and jeeps, evacuation
// buses. Each body is built from boxes and cylinders merged into one vertex-coloured mesh (one
// draw call), with the livery on decal planes and the light bar as two blinking parts. A vehicle
// follows a Path (roads.js) with a speed limit, slows for bends and for the car ahead, stops at
// the end and parks; emergency vehicles flash their lights. Near a blast it is wrecked.
// All markings and names are fictional.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V(), _b = V(), _t = V(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _col = new THREE.Color();
const BODY = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
const WRECK = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 1 });
const RED = new THREE.MeshBasicMaterial({ color: 0xff2020 }), BLUE = new THREE.MeshBasicMaterial({ color: 0x2a5cff }), AMBER = new THREE.MeshBasicMaterial({ color: 0xffb020 }), OFF = new THREE.MeshStandardMaterial({ color: 0x3a2a2a, roughness: 0.3 });

function part(geo, color, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = geo.clone().toNonIndexed();
    g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z);
    _col.set(color);
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([_col.r, _col.g, _col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    return g;
}
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const WHEEL = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 12);
const texCache = new Map();
function livery(key, w, h, draw) {
    if (texCache.has(key)) return texCache.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    texCache.set(key, t); return t;
}
function text(g, s, x, y, size, col, weight = 900) { g.fillStyle = col; g.font = `${weight} ${size}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); }

// body parts per type: length along +Z (front), width X, height Y; wheels and glass included
function bodyParts(type, color) {
    const P = [], wheels = (L, W, xs) => { for (const z of xs) for (const s of [-1, 1]) P.push(part(WHEEL, 0x151515, s * (W / 2 - 0.05), 0.36, z, 0, 0, Math.PI / 2)); };
    const glass = 0x223040;
    switch (type) {
        case 'car': {
            P.push(part(B(1.76, 0.62, 4.3), color, 0, 0.62, 0));
            P.push(part(B(1.58, 0.55, 2.2), color, 0, 1.2, -0.25));
            P.push(part(B(1.6, 0.47, 2.0), glass, 0, 1.2, -0.25));
            P.push(part(B(1.5, 0.1, 0.1), 0xfff6d0, 0, 0.75, 2.16)); P.push(part(B(1.5, 0.1, 0.06), 0xb01010, 0, 0.8, -2.16));
            wheels(4.3, 1.76, [1.35, -1.35]); return { P, L: 4.3, H: 1.5 };
        }
        case 'police': {
            P.push(part(B(1.78, 0.62, 4.5), 0xf2f2f2, 0, 0.62, 0));
            P.push(part(B(1.6, 0.55, 2.3), 0xf2f2f2, 0, 1.2, -0.25));
            P.push(part(B(1.62, 0.47, 2.1), glass, 0, 1.2, -0.25));
            P.push(part(B(1.8, 0.2, 4.52), 0x1c2c5a, 0, 0.62, 0));
            P.push(part(B(1.5, 0.1, 0.1), 0xfff6d0, 0, 0.75, 2.26));
            wheels(4.5, 1.78, [1.4, -1.4]); return { P, L: 4.5, H: 1.6, bar: [0, 1.56, -0.2, 1.2] };
        }
        case 'ambulance': {
            P.push(part(B(1.98, 2.0, 3.6), 0xf6f6f2, 0, 1.35, -0.75));
            P.push(part(B(1.96, 1.25, 1.6), 0xf6f6f2, 0, 0.98, 1.85));
            P.push(part(B(1.9, 0.6, 1.0), glass, 0, 1.6, 2.0));
            P.push(part(B(2.0, 0.24, 5.2), 0xe03020, 0, 1.0, 0.05));
            P.push(part(B(1.6, 0.1, 0.1), 0xfff6d0, 0, 0.8, 2.66));
            wheels(5.2, 1.98, [1.8, -1.6]); return { P, L: 5.3, H: 2.4, bar: [0, 2.42, 1.4, 1.5], side: 'amb' };
        }
        case 'damkar': {
            P.push(part(B(2.4, 2.1, 2.2), 0xc8141a, 0, 1.55, 2.6));
            P.push(part(B(2.36, 0.9, 1.0), glass, 0, 2.0, 3.25));
            P.push(part(B(2.5, 2.2, 5.6), 0xc8141a, 0, 1.6, -1.4));
            P.push(part(B(2.52, 0.18, 7.8), 0xe8e8e0, 0, 1.0, 0.4));
            for (const x of [-0.55, 0.55]) P.push(part(B(0.1, 0.1, 6.5), 0xc0c4c8, x, 2.95, -1.2));
            for (let z = -4; z < 1.8; z += 0.6) P.push(part(B(1.2, 0.06, 0.06), 0xc0c4c8, 0, 2.95, z));
            wheels(8, 2.4, [2.7, -2.4, -3.6]); return { P, L: 8, H: 3.1, bar: [0, 2.72, 2.4, 1.9], side: 'fire' };
        }
        case 'sar': {
            P.push(part(B(2.0, 1.15, 2.5), 0xe8641e, 0, 1.2, 1.2));
            P.push(part(B(1.96, 0.65, 2.3), glass, 0, 1.9, 1.15));
            P.push(part(B(2.0, 0.65, 2.4), 0xe8641e, 0, 0.95, -1.35));
            P.push(part(B(1.9, 0.9, 2.2), 0x2a3a4a, 0, 1.7, -1.35));       // gear under a tarpaulin
            P.push(part(B(2.02, 0.12, 5.0), 0xf2f2f2, 0, 1.05, 0));
            wheels(5, 2, [1.6, -1.6]); return { P, L: 5.2, H: 2.4, bar: [0, 2.3, 1.2, 1.5], side: 'sar' };
        }
        case 'army': {
            P.push(part(B(2.3, 1.7, 2.0), 0x4b5320, 0, 1.6, 2.6));
            P.push(part(B(2.26, 0.6, 0.9), glass, 0, 2.05, 3.25));
            P.push(part(B(2.4, 0.4, 5.2), 0x3d4419, 0, 1.15, -1.0));
            const cv = new THREE.CylinderGeometry(1.2, 1.2, 5.0, 10, 1, false, 0, Math.PI); cv.rotateZ(Math.PI / 2); cv.rotateY(Math.PI / 2);
            P.push(part(cv, 0x55603a, 0, 2.0, -1.0, 0, 0, 0));
            P.push(part(B(2.4, 0.9, 5.0), 0x55603a, 0, 1.75, -1.0));
            wheels(7.4, 2.3, [2.6, -1.6, -2.8]); return { P, L: 7.4, H: 3.2 };
        }
        case 'jeep': {
            P.push(part(B(1.85, 0.8, 4.0), 0x4b5320, 0, 0.85, 0));
            P.push(part(B(1.8, 0.7, 2.0), 0x3d4419, 0, 1.6, -0.5));
            P.push(part(B(1.6, 0.06, 0.9), glass, 0, 1.55, 0.7, -0.5));
            wheels(4, 1.85, [1.3, -1.3]); return { P, L: 4.0, H: 2.0 };
        }
        case 'bus': {
            P.push(part(B(2.5, 2.7, 11), 0xf2f2ee, 0, 1.75, 0));
            P.push(part(B(2.52, 0.9, 10.2), glass, 0, 2.35, -0.2));
            P.push(part(B(2.4, 1.2, 0.06), glass, 0, 2.2, 5.51));
            P.push(part(B(2.54, 0.35, 11.02), 0x1d4f91, 0, 1.1, 0));
            P.push(part(B(2.54, 0.12, 11.02), 0xe0661f, 0, 1.38, 0));
            wheels(11, 2.5, [3.8, -3.4]); return { P, L: 11, H: 3.1, side: 'bus' };
        }
    }
    return bodyParts('car', color);
}
const geoCache = new Map();
function bodyGeo(type, color) {
    const key = type + ':' + color;
    if (!geoCache.has(key)) { const b = bodyParts(type, color); geoCache.set(key, { g: mergeGeometries(b.P), ...b }); }
    return geoCache.get(key);
}
function sideTex(kind) {
    return livery('side:' + kind, 512, 128, (g, w, h) => {
        g.clearRect(0, 0, w, h);
        if (kind === 'amb') { text(g, 'AMBULANS', w / 2, 46, 58, '#d0101e'); text(g, 'RSUD UTARA · 119', w / 2, 98, 30, '#1d4f91', 800); }
        else if (kind === 'fire') { text(g, 'PEMADAM KEBAKARAN', w / 2, 50, 46, '#f4f4f0'); text(g, 'DAMKAR · 113', w / 2, 100, 30, '#f4f4f0', 800); }
        else if (kind === 'sar') { text(g, 'TIM SAR GABUNGAN', w / 2, 50, 46, '#f4f4f0'); text(g, 'RESCUE · 115', w / 2, 100, 30, '#1b2c4a', 800); }
        else if (kind === 'police') { text(g, 'POLISI', w / 2, 64, 72, '#1c2c5a'); }
        else if (kind === 'bus') { text(g, 'BUS EVAKUASI', w / 2, 46, 52, '#1d4f91'); text(g, 'PEMERINTAH DAERAH', w / 2, 98, 30, '#e0661f', 800); }
    });
}

export class Vehicle {
    constructor(sys, type, color) {
        this.sys = sys; this.type = type;
        const bg = bodyGeo(type, color ?? 0xffffff);
        this.L = bg.L; this.H = bg.H;
        this.root = new THREE.Group();
        this.body = new THREE.Mesh(bg.g, BODY); this.body.castShadow = true; this.root.add(this.body);
        const sk = bg.side || (type === 'police' ? 'police' : null);
        if (sk) {
            const t = sideTex(sk), W = type === 'bus' ? 2.55 : type === 'damkar' ? 2.53 : type === 'police' ? 1.8 : 2.02;
            const len = type === 'bus' ? 7 : type === 'damkar' ? 4.5 : type === 'police' ? 2.4 : 3.2, hh = len / 4;
            const y = type === 'bus' ? 1.65 : type === 'damkar' ? 1.95 : type === 'police' ? 0.65 : type === 'sar' ? 0.95 : 1.6;
            const z = type === 'damkar' ? -1.3 : type === 'sar' ? 0.6 : type === 'ambulance' ? -0.7 : 0;
            for (const s of [-1, 1]) {
                const m = new THREE.Mesh(new THREE.PlaneGeometry(len, hh), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
                m.position.set(s * W / 2, y, z); m.rotation.y = s * Math.PI / 2; this.root.add(m);
            }
        }
        // light bar: two halves that blink in turn
        this.lights = null;
        if (bg.bar) {
            const [x, y, z, w] = bg.bar, red = type === 'police' ? BLUE : RED, other = type === 'police' ? RED : type === 'sar' ? AMBER : type === 'damkar' ? RED : BLUE;
            const a = new THREE.Mesh(B(w / 2, 0.14, 0.3), red), b = new THREE.Mesh(B(w / 2, 0.14, 0.3), other);
            a.position.set(x - w / 4, y, z); b.position.set(x + w / 4, y, z); this.root.add(a, b);
            this.lights = [a, b, red, other];
        }
        this.pos = V(); this.yaw = 0; this.v = 0; this.s = 0; this.path = null; this.vmax = 12; this.sirens = false; this.wrecked = false;
        this.onArrive = null; this.tan = V(0, 0, 1);
        sys.scene.add(this.root);
    }
    place(p, yaw) { this.pos.copy(p); this.pos.y = gnd(p.x, p.z); this.yaw = yaw; this.path = null; this.v = 0; this._pose(0); return this; }
    drive(path, vmax, onArrive) { this.path = path; this.s = 0; this.vmax = vmax; this.onArrive = onArrive || null; return this; }
    get moving() { return !!this.path; }
    update(dt, t, others) {
        // smoke from a damaged engine or a burnt-out wreck
        if (this.smoke > 0 && t > (this.smokeT || 0) && FX.smoke) {
            this.smokeT = t + (this.fly ? 0.05 : 0.25);
            const p = this.root.position;
            FX.smoke.emit({ x: p.x + Math.sin(this.yaw) * this.L * 0.3, y: p.y + this.H * 0.7, z: p.z + Math.cos(this.yaw) * this.L * 0.3, vx: 0, vy: 1.5 + this.smoke, vz: 0,
                size: 0.8 + this.smoke * 0.8, size1: 4 + this.smoke * 5, life: 3 + this.smoke * 3, a: 0.25 + this.smoke * 0.25, r: 0.16, g: 0.15, b: 0.14, drag: 0.6, wind: 0.8 });
            if (t > this.smokeEnd) this.smoke = Math.max(0, this.smoke - 0.25);
        }
        if (this.fly) { this._fly(dt, t); return; }
        if (this.wrecked) return;
        if (this.path) {
            const P = this.path, left = P.len - this.s;
            // look ahead for bends and the end of the route
            P.at(this.s, _a, this.tan); P.at(this.s + 14, _b, _t);
            const bend = 1 - Math.max(0, this.tan.dot(_t));
            let want = this.vmax * clamp(1 - bend * 2.2, 0.4, 1);
            want = Math.min(want, Math.max(1.5, Math.sqrt(Math.max(0, left - 2) * 2 * 3.5)));
            // keep a gap to anything in front
            // only a vehicle moving the same way in the same lane holds us up (parked ones at a base
            // or a scene are passed; overlapping ones never lock each other); everything makes way
            // for a vehicle with its lights on
            const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
            for (const o of others) {
                if (o === this || o.wrecked || !o.moving || (this.sirens && !o.sirens)) continue;
                const dx = o.pos.x - this.pos.x, dz = o.pos.z - this.pos.z, d2 = dx * dx + dz * dz;
                if (d2 > 900) continue;
                const ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx), same = fx * Math.sin(o.yaw) + fz * Math.cos(o.yaw);
                if (ahead > 1 && side < 2.2 && same > 0.5) want = Math.min(want, Math.max(o.v * 0.9, (ahead - (this.L + o.L) / 2 - 4) * 0.8));
            }
            this.v = lerp(this.v, want, 1 - Math.exp(-dt * (want < this.v ? 3 : 1.3)));
            this.s += this.v * dt;
            P.at(this.s, this.pos);
            const yw = Math.atan2(this.tan.x, this.tan.z); let d = yw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
            this.yaw += d * (1 - Math.exp(-dt * 5));
            if (left < 2.5) { this.path = null; this.v = 0; const f = this.onArrive; this.onArrive = null; if (f) f(this); }
        }
        this._pose(t);
    }
    _pose(t) {
        const p = this.pos, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), h = this.L * 0.4;
        const H = this.sys.roads ? this.sys.roads : null, hy = (x, z) => H ? H.hy(x, z) : gnd(x, z);
        const gf = hy(p.x + fx * h, p.z + fz * h) + 0.2, gb = hy(p.x - fx * h, p.z - fz * h) + 0.2;
        p.y = (gf + gb) / 2;
        _e.set(-Math.atan2(gf - gb, 2 * h), this.yaw, 0, 'YXZ');
        this.root.position.copy(p); this.root.quaternion.setFromEuler(_e);
        if (this.lights) {
            const on = this.sirens, k = Math.floor(t * 5) % 2;
            this.lights[0].material = on && k === 0 ? this.lights[2] : OFF; this.lights[1].material = on && k === 1 ? this.lights[3] : OFF;
        }
    }
    // ------------------------------------------------------------ blast damage
    // the blast wave reaches the vehicle with peak overpressure ps (kPa), from point p:
    //   > 60 kPa   thrown and tumbling, lands on its side or roof, burns out
    //   35–60      wrecked where it stands: shoved, crumpled, roof pushed in, often on fire
    //   12–35      damaged: dented on the blast side, windows gone, engine smoking, stops
    //   3–12       windows blow in; the driver brakes hard
    // returns the damage level (0 none, 1 glass, 2 damaged, 3 wrecked, 4 thrown)
    hit(p, ps, t, fx) {
        if (this.thrownDone || ps < 3) return 0;
        const away = V(this.pos.x - p.x, 0, this.pos.z - p.z); const d = Math.max(1, away.length()); away.multiplyScalar(1 / d);
        const glass = () => { if (!FX.spark || this.glassGone) return; this.glassGone = true; const c = this.root.position; for (let k = 0; k < 14; k++) FX.spark.emit({ x: c.x + (Math.random() - 0.5) * this.L * 0.6, y: c.y + this.H * 0.75, z: c.z + (Math.random() - 0.5) * 1.6, vx: away.x * (3 + Math.random() * 5) + (Math.random() - 0.5) * 3, vy: Math.random() * 3, vz: away.z * (3 + Math.random() * 5) + (Math.random() - 0.5) * 3, size: 0.12, size1: 0.06, life: 0.6 + Math.random() * 0.6, heat: 0, cool: 1, r: 0.8, g: 0.9, b: 1, a: 0.9, drag: 0.6, grav: 9.8, wind: 0 }); };
        if (ps > 60 && !this.fly) {
            const imp = clamp(3 + ps * 0.06, 4, 24) * (this.L > 7 ? 0.55 : 1);
            this._ruin(away, 1);
            this.fly = { vel: V(away.x * imp, imp * (0.45 + Math.random() * 0.4), away.z * imp), w: V((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6), fx };
            this.smoke = 2; this.smokeEnd = t + 90; glass();
            return 4;
        }
        if (ps > 35) {
            this._ruin(away, 0.7);
            const shove = Math.min(4, ps / 15); this.pos.addScaledVector(away, shove); this._pose(t);
            const tilt = V(-away.z, 0, away.x); this.root.rotateOnWorldAxis(tilt, (Math.random() * 0.15 + 0.05));
            if (fx && Math.random() < 0.6) fx.addFire(this.root.position.clone().setY(this.root.position.y + 0.4), this.L * 0.25, 40 + Math.random() * 60, 0.8);
            this.smoke = 1.6; this.smokeEnd = t + 120; glass();
            return 3;
        }
        if (ps > 12) {
            if (!this.damaged) { this.damaged = true; this._dent(away, 0.12 + ps * 0.004); this.body.material = this._mat(0.7); this.vmax *= 0.5; }
            this.smoke = Math.max(this.smoke || 0, 0.7); this.smokeEnd = t + 60; glass();
            if (this.civil) { this.path = null; this.v = 0; this.abandoned = true; }
            return 2;
        }
        glass(); if (this.civil && this.moving) { this.v *= 0.2; this.path = null; }
        return 1;
    }
    _mat(k) { const m = BODY.clone(); m.color.setScalar(k); m.roughness = 0.85; m.metalness = 0.05; return m; }
    // crumple the body: vertices on the side facing the blast are pushed in (a position hash, so
    // the corners of neighbouring faces move together and the box does not tear apart)
    _dent(away, k, crush = 0) {
        const g = this.body.geometry.clone(), P = g.attributes.position;
        const inv = -this.yaw, dx = -(away.x * Math.cos(inv) + away.z * Math.sin(inv)), dz = -(-away.x * Math.sin(inv) + away.z * Math.cos(inv));
        const hash = (x, y, z) => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return v - Math.floor(v); };
        for (let i = 0; i < P.count; i++) {
            const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
            const facing = (x * dx + z * dz) / Math.max(0.5, Math.hypot(x, z));
            const n = hash(Math.round(x * 20), Math.round(y * 20), Math.round(z * 20));
            const m = k * Math.max(0, facing) * (0.4 + n);
            let ny = y; if (crush && y > this.H * 0.55) ny = y - (y - this.H * 0.55) * crush * (0.6 + n * 0.4);
            P.setXYZ(i, x - dx * m, ny - m * 0.2, z - dz * m);
        }
        g.computeVertexNormals(); this.body.geometry = g;
    }
    _ruin(away, k) {
        if (this.wrecked) return;
        this.wrecked = true; this.path = null; this.v = 0; this.sirens = false; this.onArrive = null;
        this._dent(away, 0.35 * k + 0.15, 0.35 * k); this.body.material = WRECK;
        for (const c of this.root.children) if (c !== this.body && c.material && c.material.color) { c.material = c.material.clone(); c.material.color.setScalar(0.12); }
        if (this.lights) this.lights[0].material = this.lights[1].material = OFF;
    }
    // a thrown vehicle: a tumbling rigid body until it comes to rest
    _fly(dt, t) {
        const F = this.fly, r = this.root;
        F.vel.y -= 9.81 * dt;
        r.position.addScaledVector(F.vel, dt);
        _q.setFromEuler(_e.set(F.w.x * dt, F.w.y * dt, F.w.z * dt, 'XYZ')); r.quaternion.multiply(_q);
        const gy = gnd(r.position.x, r.position.z), low = r.position.y - 0.9;
        if (low < gy) {
            r.position.y = gy + 0.9;
            if (F.vel.y < -2 && FX.smoke) {
                FX.smoke.emit({ x: r.position.x, y: gy + 0.4, z: r.position.z, size: 2, size1: 7, life: 4, a: 0.4, r: 0.55, g: 0.48, b: 0.38, drag: 2, wind: 0.3 });
                if (FX.spark) for (let k = 0; k < 8; k++) FX.spark.emit({ x: r.position.x, y: gy + 0.4, z: r.position.z, vx: (Math.random() - 0.5) * 12, vy: Math.random() * 6, vz: (Math.random() - 0.5) * 12, size: 0.3, size1: 0.1, life: 0.5, heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1, grav: 9.8, wind: 0 });
            }
            F.vel.y = -F.vel.y * 0.25; F.vel.x *= 0.55; F.vel.z *= 0.55; F.w.multiplyScalar(0.55);
            if (F.vel.lengthSq() < 0.6) {
                // settle on whichever face is nearest the ground: wheels, side or roof
                const up = V(0, 1, 0).applyQuaternion(r.quaternion), side = V(1, 0, 0).applyQuaternion(r.quaternion);
                const fwd = V(0, 0, 1).applyQuaternion(r.quaternion); fwd.y = 0; if (fwd.lengthSq() < 1e-3) fwd.set(1, 0, 0); fwd.normalize();
                const yaw = Math.atan2(fwd.x, fwd.z), roll = Math.abs(up.y) > Math.abs(side.y) ? (up.y > 0 ? 0 : Math.PI) : (side.y > 0 ? -Math.PI / 2 : Math.PI / 2);
                r.quaternion.setFromEuler(_e.set(0, yaw, roll, 'YXZ'));
                r.updateMatrixWorld(true);
                const box = new THREE.Box3().setFromObject(this.body); r.position.y += gy - box.min.y;
                this.pos.copy(r.position); this.yaw = yaw; this.fly = null; this.thrownDone = true;
                if (F.fx) F.fx.addFire(r.position.clone(), this.L * 0.3, 50 + Math.random() * 60, 1.0);
            }
        }
    }
    wreck() { this._ruin(V(1, 0, 0), 0.5); this._pose(0); }
    dispose() { this.sys.scene.remove(this.root); }
}
