import * as THREE from 'three';
import { materials, PartList, wheelGeos } from './launcher.js';
import { TubeLauncher, truck } from './racks.js';
import { FX } from './particles.js';

// ---------------------------------------------------------------------------
// Launchers for the era weapons (original designs, loosely in the style of their period).
// Each one is a TubeLauncher (same TRAVEL → DEPLOY → AIM → READY → FIRE → STOW → RELOAD cycle)
// built from a small design table: a chassis (cart, sled, pit, trailer, ramp, truck, tracked
// hull, light 4x4) and a cradle of tubes, rails or troughs.
// Local frame: +X forward, +Y up, +Z right.
// ---------------------------------------------------------------------------

let EXTRA = null;
function mats() {
    if (EXTRA) return EXTRA;
    const base = materials();
    const std = (c, r = 0.8, m = 0.2) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    EXTRA = {
        ...base,
        wood: std(0x7a5a38, 0.92, 0), woodDark: std(0x4e3a24, 0.95, 0),
        iron: std(0x3b3a37, 0.6, 0.7), brass: std(0x9a7a3a, 0.4, 0.8),
        sand: std(0xa89470, 1, 0), grey: std(0x6b6e66, 0.7, 0.3),
        container: std(0x8a3b28, 0.75, 0.35), navy: std(0x39424e, 0.5, 0.5),
        coil: std(0x8a5a2a, 0.35, 0.9), hole: std(0x111110, 1, 0),
        canvas: std(0x6b6a50, 0.95, 0),
    };
    return EXTRA;
}

// ---------------------------------------------------------------- chassis
const _UP = new THREE.Vector3(0, 1, 0);
// an open wooden wheel: felloe ring, iron tyre, hub and 12 spokes (the wheel axis is Z)
function spokedWheel(P, x, y, z, r) {
    P.add('woodDark', new THREE.TorusGeometry(r - 0.06, 0.065, 6, 26), x, y, z);
    P.add('iron', new THREE.TorusGeometry(r - 0.005, 0.03, 4, 30), x, y, z);
    P.cyl('wood', 0.13, 0.13, 0.24, 12, x, y, z, Math.PI / 2, 0, 0);
    P.cyl('iron', 0.06, 0.06, 0.3, 8, x, y, z, Math.PI / 2, 0, 0);
    for (let i = 0; i < 6; i++) P.box('wood', 0.06, (r - 0.1) * 2, 0.05, x, y, z, 0, 0, i * Math.PI / 6);
}
// a straight member from point a to point b
function strut(P, mat, a, b, w = 0.06) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(_UP, d.divideScalar(len)));
    P.box(mat, w, len, w, (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2, e.x, e.y, e.z);
}
// an elevating ram / prop from a point on the mount (base, mount frame) to a point on the cradle
// (tip, cradle frame); it is re-aimed and stretched every pose. sleeveLen > 0 adds a hydraulic barrel.
function ram(L, base, tip, { mat = 'metal', r = 0.09, sleeve = 'dark', sleeveLen = 0 } = {}) {
    const mk = (rad, m) => { const me = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 1, 10), L.M[m]); me.castShadow = L.shadows; L.mount.add(me); return me; };
    const R = { rod: mk(r, mat), base: new THREE.Vector3(...base), tip: new THREE.Vector3(...tip) };
    if (sleeveLen) { R.sleeve = mk(r * 1.6, sleeve); R.sleeveLen = sleeveLen; }
    (L.rams ||= []).push(R);
}
// a roof split along its length into two doors hinged at the side walls; they swing up and out
// while the cradle rises (x = roof centre, len = roof length, y = top of the walls)
function clamshell(L, mat, x, len, y, halfW) {
    L.doors = [];
    for (const sd of [-1, 1]) {
        const piv = new THREE.Group(); piv.position.set(x, y, sd * halfW); L.body.add(piv);
        const d = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, halfW), L.M[mat]);
        d.position.set(0, 0.035, -sd * halfW / 2); d.castShadow = L.shadows; piv.add(d);
        for (let i = 0; i < Math.floor(len / 0.6); i++) {
            const rib = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, halfW - 0.04), L.M[mat]);
            rib.position.set(-len / 2 + 0.3 + i * 0.6, 0.085, -sd * halfW / 2); piv.add(rib);
        }
        L.doors.push({ piv, sd });
    }
}
function cart(P, len = 3.2, wheelR = 0.75) {
    P.box('wood', len, 0.12, 1.5, 0, wheelR + 0.1, 0);
    P.box('woodDark', len, 0.25, 0.08, 0, wheelR + 0.25, 0.72); P.box('woodDark', len, 0.25, 0.08, 0, wheelR + 0.25, -0.72);
    P.cyl('iron', 0.05, 0.05, 1.9, 8, -0.2, wheelR, 0, Math.PI / 2, 0, 0);
    for (const sd of [-1, 1]) spokedWheel(P, -0.2, wheelR, sd * 0.95, wheelR);
    // shafts for the horse, resting on a prop
    for (const sd of [-1, 1]) P.box('wood', 2.6, 0.08, 0.08, len / 2 + 1.2, wheelR - 0.2, sd * 0.45, 0, 0, -0.2);
    P.box('wood', 0.08, 0.6, 0.08, len / 2 + 2.2, 0.3, 0);
}
function sled(P, len = 2.6, w = 1.6) {
    for (const sd of [-1, 1]) P.box('woodDark', len, 0.16, 0.16, 0, 0.08, sd * w / 2);
    for (let i = 0; i < 4; i++) P.box('wood', 0.16, 0.08, w + 0.2, -len / 2 + 0.3 + i * (len - 0.6) / 3, 0.2, 0);
}
function pit(P, r = 2.4) {
    // a ring of sandbags around a shallow emplacement, open at the back
    for (let L = 0; L < 3; L++) for (let i = 0; i < 16; i++) {
        const a = Math.PI * 0.25 + (i + (L % 2) * 0.5) / 16 * Math.PI * 1.5;
        P.box('sand', 0.7, 0.28, 0.42, Math.cos(a) * r, 0.14 + L * 0.27, Math.sin(a) * r, 0, -a, 0);
    }
    P.cyl('woodDark', r - 0.3, r - 0.3, 0.06, 20, 0, 0.03, 0);
}
function trailer(P, len = 10, x0 = -5) {
    P.box('camo', len, 0.3, 2.3, x0 + len / 2, 1.2, 0);
    P.box('dark', len, 0.25, 0.18, x0 + len / 2, 0.95, 0.85); P.box('dark', len, 0.25, 0.18, x0 + len / 2, 0.95, -0.85);
    P.box('dark', 2.6, 0.15, 0.15, x0 + len + 1.2, 0.95, 0);
    const W = wheelGeos();
    for (const ax of [x0 + 1.0, x0 + 2.7]) for (const sd of [-1, 1]) { P.add('rubber', W.tire, ax, 0.78, sd * 1.22); P.add('hub', W.hub, ax, 0.78, sd * 1.22); }
    P.box('dark', 0.15, 1.0, 0.15, x0 + len + 2.3, 0.5, 0);
}
function tracked(P, len = 8) {
    const x0 = -len / 2;
    // hull with a sloped glacis
    P.box('camo', len, 1.1, 2.6, 0, 1.25, 0);
    P.box('camo', 1.4, 0.9, 2.6, len / 2 + 0.4, 1.05, 0, 0, 0, -0.5);
    P.box('glass', 0.05, 0.25, 0.9, len / 2 - 0.2, 1.75, -0.6);
    for (const sd of [-1, 1]) {
        P.box('rubber', len + 0.6, 0.85, 0.55, 0.1, 0.45, sd * 1.5);
        P.box('camo', len + 0.4, 0.08, 0.7, 0.1, 0.95, sd * 1.5);
        for (let i = 0; i < 6; i++) P.cyl('hub', 0.36, 0.36, 0.6, 14, x0 + 0.6 + i * (len - 1.2) / 5, 0.42, sd * 1.5, Math.PI / 2, 0, 0);
    }
    return { x0 };
}
function light4x4(P, len = 6) {
    const x0 = -len / 2;
    P.box('dark', len, 0.3, 1.4, 0, 0.95, 0);
    P.box('camo', len - 2.2, 0.12, 2.2, x0 + (len - 2.2) / 2, 1.2, 0);
    const cx = x0 + len - 2.0;
    P.box('camo', 1.9, 1.3, 2.2, cx + 0.95, 1.75, 0);
    P.box('glass', 0.05, 0.55, 1.9, cx + 1.92, 2.05, 0, 0, 0, 0.3);
    for (const sd of [-1, 1]) P.cyl('lamp', 0.1, 0.1, 0.05, 10, cx + 1.92, 1.4, sd * 0.8, 0, 0, Math.PI / 2);
    const W = wheelGeos();
    for (const ax of [cx + 1.0, x0 + 1.0]) for (const sd of [-1, 1]) { P.add('rubber', W.tire, ax, 0.78, sd * 1.05); P.add('hub', W.hub, ax, 0.78, sd * 1.05); }
    return { x0, cx };
}

// ---------------------------------------------------------------- tubes
// rows × cols of tubes along +X, starting at x0, centred on (y, 0); returns the tube slots
function tubeGrid(C, cradle, { rows, cols, dy, dz, x0 = 0, len, r, y = 0, mat = 'dark', open = false, shape = 'tube', ring = 0 }) {
    const tubes = [];
    const slots = [];
    if (ring) { for (let i = 0; i < ring; i++) { const a = i / ring * Math.PI * 2; slots.push([y + Math.cos(a) * dy, Math.sin(a) * dy]); } }
    else for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) slots.push([y + (i - (rows - 1) / 2) * dy, (j - (cols - 1) / 2) * dz]);
    for (const [ty, tz] of slots) {
        if (shape === 'tube') C.cyl(mat, r, r, len, 12, x0 + len / 2, ty, tz, 0, 0, Math.PI / 2);
        else if (shape === 'rail') { C.box(mat, len, 0.05, 0.05, x0 + len / 2, ty - r - 0.03, tz - r * 0.6); C.box(mat, len, 0.05, 0.05, x0 + len / 2, ty - r - 0.03, tz + r * 0.6); }
        else if (shape === 'trough') C.box(mat, len, 0.06, r * 2.4, x0 + len / 2, ty - r - 0.04, tz);
        const rear = new THREE.Object3D(); rear.position.set(x0 - 0.2, ty, tz); cradle.add(rear);
        tubes.push({ pos: new THREE.Vector3(x0 + 0.05, ty, tz), model: null, cover: null, rear, open });
    }
    return tubes;
}

// ---------------------------------------------------------------- designs
const D2R = THREE.MathUtils.degToRad;
const DESIGNS = {
    HIVE(P, C, L) {
        cart(P, 3.0, 0.7);
        L.mount.position.set(-0.4, 1.0, 0);
        // a wooden box drilled with 30 holes
        C.box('wood', 1.9, 1.0, 1.3, 0.95, 0.55, 0); C.box('woodDark', 0.08, 1.06, 1.36, 1.92, 0.55, 0);
        for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) C.cyl('hole', 0.06, 0.06, 0.02, 8, 1.97, 0.15 + i * 0.2, -0.5 + j * 0.2, 0, 0, Math.PI / 2);
        L.tubes = tubeGrid(C, L.cradle, { rows: 5, cols: 6, dy: 0.2, dz: 0.2, y: 0.55, x0: 0.1, len: 1.7, r: 0.05, shape: 'none' });
        // trunnion blocks at the pivot and a forked prop under the box
        for (const sd of [-1, 1]) { P.box('woodDark', 0.3, 0.3, 0.12, -0.4, 0.98, sd * 0.72); C.cyl('iron', 0.05, 0.05, 1.5, 8, 0, 0.05, 0, Math.PI / 2, 0, 0); }
        for (const sd of [-1, 1]) ram(L, [1.55, -0.12, sd * 0.4], [1.3, 0.05, sd * 0.4], { mat: 'wood', r: 0.05 });
        return { el: 38, traverse: false, slew: 0.5, interval: 0.07, reload: 0.25, lights: false };
    },
    FRAME(P, C, L) {
        sled(P, 3.0, 2.0);
        for (const sd of [-1, 1]) { P.box('wood', 0.12, 1.6, 0.12, 0.6, 0.83, sd * 1.0); strut(P, 'wood', [1.3, 0.24, sd * 1.0], [0.62, 1.2, sd * 1.0], 0.08); }
        P.box('woodDark', 0.12, 0.12, 2.12, 0.6, 1.63, 0);           // the board rests on this bar when raised
        P.box('woodDark', 0.24, 0.36, 1.9, -0.8, 0.42, 0);           // pivot block
        L.mount.position.set(-0.8, 0.6, 0);
        C.box('wood', 2.6, 0.1, 1.8, 1.3, 0.0, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 3, dy: 0.36, dz: 0.55, y: 0.35, x0: 0.1, len: 2.4, r: 0.11, mat: 'iron', shape: 'trough' });
        return { el: 40, traverse: false, slew: 0.35, interval: 0.5, reload: 2.5, lights: false };
    },
    TRIPOD(P, C, L) {
        sled(P, 2.4, 2.4);
        const H = 1.3;
        for (const z of [-1.0, 1.0]) for (const f of [[0.8, 0.24, z], [-0.62, 0.24, z - 0.32], [-0.62, 0.24, z + 0.32]]) strut(P, 'iron', f, [0, H, z], 0.06);
        P.cyl('iron', 0.05, 0.05, 2.2, 8, 0, H, 0, Math.PI / 2, 0, 0);
        for (const z of [-1.0, 1.0]) P.cyl('iron', 0.09, 0.09, 0.14, 10, 0, H, z, Math.PI / 2, 0, 0);
        L.mount.position.set(0, H + 0.21, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 3, dy: 0, dz: 0.7, x0: -1.0, len: 2.0, r: 0.16, mat: 'iron' });
        for (const z of [-0.7, 0, 0.7]) {
            for (const x of [-0.6, 0.6]) C.cyl('brass', 0.185, 0.185, 0.08, 14, x, 0, z, 0, 0, Math.PI / 2);
            C.box('iron', 0.12, 0.1, 0.12, 0, -0.17, z);                  // saddle on the bar
            C.cyl('iron', 0.19, 0.19, 0.06, 14, 1.0, 0, z, 0, 0, Math.PI / 2);  // muzzle ring
        }
        return { el: 44, traverse: false, slew: 0.4, interval: 0.8, reload: 2.2, lights: false };
    },
    POLE(P, C, L) {
        cart(P, 3.0, 0.75);
        for (const sd of [-1, 1]) { P.box('wood', 0.12, 1.6, 0.12, -0.25, 1.69, sd * 0.8); strut(P, 'wood', [0.6, 0.9, sd * 0.8], [-0.23, 2.1, sd * 0.8], 0.07); }
        P.box('woodDark', 0.12, 0.12, 1.72, -0.25, 2.49, 0);           // rest bar
        for (const sd of [-1, 1]) P.box('woodDark', 0.22, 0.24, 0.14, -0.9, 1.0, sd * 0.72);   // pivot cheeks
        L.mount.position.set(-0.9, 1.1, 0);
        C.box('wood', 1.8, 0.04, 1.4, 1.0, 0, 0);                       // backing board
        for (const x of [0.25, 1.75]) C.box('woodDark', 0.08, 0.06, 1.4, x, 0.03, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 4, dy: 0.3, dz: 0.32, y: 0.3, x0: 0.1, len: 1.8, r: 0.07, mat: 'iron', shape: 'rail' });
        return { el: 68, traverse: false, slew: 0.4, interval: 0.3, reload: 1.2, lights: false };
    },
    MORTAR(P, C, L) {
        pit(P, 2.3);
        P.box('iron', 1.0, 0.1, 1.0, 0, 0.1, 0);
        L.mount.position.set(-0.3, 0.25, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0, len: 1.9, r: 0.3, mat: 'iron' });
        C.cyl('iron', 0.34, 0.34, 0.12, 14, 1.9, 0, 0, 0, 0, Math.PI / 2);
        C.cyl('iron', 0.33, 0.33, 0.14, 14, 1.15, 0, 0, 0, 0, Math.PI / 2);
        C.cyl('iron', 0.36, 0.3, 0.18, 14, 0.05, 0, 0, 0, 0, Math.PI / 2);   // breech cap on the base plate
        for (const sd of [-1, 1]) ram(L, [1.05, -0.2, sd * 0.5], [1.15, -0.3, sd * 0.12], { mat: 'iron', r: 0.035 });
        return { el: 78, traverse: false, slew: 0.3, interval: 1, reload: 5, lights: false };
    },
    ERECT(P, C, L) {
        trailer(P, 11, -6);
        // rear extension carrying the erector pivot
        for (const sd of [-1, 1]) P.box('dark', 1.0, 0.25, 0.18, -6.4, 1.2, sd * 0.85);
        for (const sd of [-1, 1]) P.box('dark', 0.3, 0.4, 0.2, -6.7, 1.3, sd * 0.85);
        // the round firing table on the ground under the tail of the upright rocket
        P.cyl('iron', 1.1, 1.2, 0.35, 22, -7.12, 0.18, 0);
        P.cyl('dark', 0.5, 0.5, 0.36, 16, -7.12, 0.18, 0);
        for (let i = 0; i < 4; i++) P.box('iron', 0.16, 0.36, 0.16, -7.12 + Math.cos(i * 1.57 + 0.78) * 0.95, 0.18, Math.sin(i * 1.57 + 0.78) * 0.95);
        L.mount.position.set(-6.7, 1.45, 0);
        C.box('dark', 12.0, 0.16, 0.16, 5.4, -0.1, 0.62); C.box('dark', 12.0, 0.16, 0.16, 5.4, -0.1, -0.62);
        for (let i = 0; i < 6; i++) C.box('dark', 0.12, 0.12, 1.3, 0.6 + i * 2.0, -0.1, 0);
        for (const x of [2.5, 7.5]) for (const sd of [-1, 1]) C.box('dark', 0.25, 0.55, 0.1, x, 0.2, sd * 0.5);   // clamps
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: -1.15, len: 0.1, r: 0.44, y: 0.42, shape: 'none' });
        C.box('dark', 0.2, 0.2, 1.3, 4.2, -0.2, 0);
        ram(L, [2.4, -0.15, 0], [4.2, -0.25, 0], { r: 0.1, sleeveLen: 2.4 });
        return { el: 90, traverse: false, slew: 0.14, interval: 3, reload: 28, lights: false };
    },
    RAMP(P, C, L) {
        // long inclined rail on concrete supports with a blast plate at the rear
        const len = 13, el = D2R(28);
        for (let i = 0; i < 5; i++) { const x = -6.6 + i * 2.6, h = 0.6 + (x + 7.4) * Math.tan(el); if (x + 7.4 < len * Math.cos(el)) P.box('grey', 0.5, h, 1.8, x, h / 2, 0); }
        P.box('grey', 0.4, 2.4, 3.0, -8.0, 1.2, 0);
        L.mount.position.set(-7.4, 0.8, 0);
        // the rails are part of the fixed ramp (the round rises onto them when it is readied)
        for (const sd of [-1, 1]) P.box('iron', len, 0.25, 0.2, -7.4 + Math.cos(el) * len / 2, 0.8 + Math.sin(el) * len / 2, sd * 0.2, 0, 0, el);
        for (let i = 0; i < 9; i++) { const t = 0.6 + i * 1.5; P.box('dark', 0.25, 0.12, 1.4, -7.4 + Math.cos(el) * t, 0.8 + Math.sin(el) * t - 0.17, 0, 0, 0, el); }
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0.4, len: 0.1, r: 0.3, y: 0.38, shape: 'none' });
        return { el: 28, traverse: false, slew: 0.5, interval: 2, reload: 18, lights: false };
    },
    RAIL(P, C, L) {
        const { x0, cx } = truck(P, 10.4);
        L.mount.position.set(x0 + 1.2, 1.5, 0);
        C.box('dark', 0.2, 1.0, 2.2, 0, 0.4, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 8, dy: 0.42, dz: 0.28, y: 0.5, x0: 0.1, len: 3.4, r: 0.08, mat: 'dark', shape: 'rail' });
        C.box('dark', 0.15, 0.15, 2.4, 2.6, 0.05, 0);
        for (const sd of [-1, 1]) ram(L, [3.0, -0.12, sd * 0.5], [2.6, -0.03, sd * 0.5], { r: 0.07, sleeveLen: 0.9 });
        return { el: 45, traverse: false, slew: 0.45, interval: 0.22, reload: 0.7, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
    SIX(P, C, L) {
        // two-wheeled carriage with split trail legs
        for (const sd of [-1, 1]) spokedWheel(P, 0, 0.62, sd * 0.85, 0.62);
        P.cyl('iron', 0.06, 0.06, 1.8, 8, 0, 0.62, 0, Math.PI / 2, 0, 0);
        for (const sd of [-1, 1]) P.box('iron', 2.4, 0.12, 0.12, -1.2, 0.35, sd * 0.4, 0, sd * 0.25, 0.25);
        for (const sd of [-1, 1]) P.box('iron', 0.5, 0.62, 0.08, 0, 0.93, sd * 0.62);   // side plates from the axle to the trunnion
        P.box('iron', 0.5, 0.08, 1.3, -0.35, 0.62, 0);
        L.mount.position.set(0, 1.18, 0);
        L.tubes = tubeGrid(C, L.cradle, { ring: 6, dy: 0.34, y: 0, x0: -0.75, len: 1.5, r: 0.16, mat: 'iron' });
        C.cyl('iron', 0.06, 0.06, 1.6, 8, 0, 0, 0, 0, 0, Math.PI / 2);
        for (const x of [-0.5, 0.55]) C.cyl('iron', 0.53, 0.53, 0.07, 18, x, 0, 0, 0, 0, Math.PI / 2);  // clamping rings
        C.cyl('iron', 0.06, 0.06, 1.24, 8, 0, 0, 0, Math.PI / 2, 0, 0);      // trunnion pin
        return { el: 44, traverse: false, slew: 0.5, interval: 0.55, reload: 1.8, lights: false };
    },
    TRACK(P, C, L) {
        tracked(P, 8.4);
        P.box('dark', 0.5, 0.5, 1.7, -4.4, 1.75, 0);                    // rear pivot bracket
        P.cyl('iron', 0.6, 0.66, 0.3, 18, -5.02, 0.15, 0);              // firing table
        L.mount.position.set(-4.6, 1.85, 0);
        C.box('dark', 10.4, 0.18, 0.18, 5.1, -0.1, 0.55); C.box('dark', 10.4, 0.18, 0.18, 5.1, -0.1, -0.55);
        for (let i = 0; i < 4; i++) { C.box('dark', 0.15, 0.18, 1.3, 1.5 + i * 2.5, -0.1, 0); for (const sd of [-1, 1]) C.box('dark', 0.15, 0.55, 0.1, 1.5 + i * 2.5, 0.2, sd * 0.5); }
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: -1.6, len: 0.1, r: 0.42, y: 0.42, shape: 'none' });
        C.box('dark', 0.2, 0.2, 1.1, 4.6, -0.25, 0);
        ram(L, [2.6, -0.05, 0], [4.6, -0.3, 0], { r: 0.1, sleeveLen: 2.6 });
        return { el: 90, traverse: false, slew: 0.22, interval: 3, reload: 24, lights: true, headX: 4.5 };
    },
    TRAILER(P, C, L) {
        const { x0, cx } = truck(P, 13);
        L.mount.position.set(x0 + 0.6, 1.5, 0);
        C.box('dark', 9.8, 0.2, 0.2, 4.9, 0, 0.5); C.box('dark', 9.8, 0.2, 0.2, 4.9, 0, -0.5);
        for (const x of [1.0, 3.5, 5.5, 8.5]) C.box('dark', 0.18, 0.16, 1.2, x, -0.05, 0);
        for (const sd of [-1, 1]) P.box('dark', 0.4, 0.3, 0.3, x0 + 0.6, 1.5, sd * 0.5);   // pivot cheeks
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0.3, len: 0.1, r: 0.45, y: 0.5, shape: 'none' });
        ram(L, [4.4, -0.14, 0], [5.5, -0.13, 0], { r: 0.1, sleeveLen: 1.6 });
        return { el: 30, traverse: false, slew: 0.35, interval: 2, reload: 16, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
    PODS(P, C, L) {
        tracked(P, 7.6);
        L.mount.position.set(-1.6, 1.8, 0);
        L.turntable = true;
        C.box('camo', 4.4, 1.1, 0.95, 2.0, 0.55, 0.62); C.box('camo', 4.4, 1.1, 0.95, 2.0, 0.55, -0.62);
        const a = tubeGrid(C, L.cradle, { rows: 2, cols: 3, dy: 0.42, dz: 0.28, y: 0.55, x0: -0.1, len: 0.1, r: 0.12, shape: 'none' });
        a.forEach(t => { t.pos.z += 0.62; t.rear.position.z += 0.62; });
        const b = tubeGrid(C, L.cradle, { rows: 2, cols: 3, dy: 0.42, dz: 0.28, y: 0.55, x0: -0.1, len: 0.1, r: 0.12, shape: 'none' });
        b.forEach(t => { t.pos.z -= 0.62; t.rear.position.z -= 0.62; });
        for (const t of [...a, ...b]) C.cyl('hole', 0.12, 0.12, 0.02, 10, 4.21, t.pos.y, t.pos.z, 0, 0, Math.PI / 2);
        L.tubes = [...a, ...b];
        ram(L, [0.7, 0.05, 0], [1.6, 0.05, 0], { r: 0.1, sleeveLen: 0.8 });
        for (const sd of [-1, 1]) L.Mp.box('dark', 0.5, 0.3, 0.1, 0, 0.12, sd * 0.2);
        return { el: 50, traverse: true, slew: 0.6, interval: 0.5, reload: 1.1, lights: true, headX: 4.2 };
    },
    BOX(P, C, L) {
        const { x0, cx } = truck(P, 12.4);
        // the container sits on the deck; its roof is hinged at the front and opens as the pack rises
        const cx0 = x0 + 4.5, cl = 8.6;
        P.box('container', cl, 0.1, 2.5, cx0, 1.42, 0);
        for (const sd of [-1, 1]) P.box('container', cl, 2.5, 0.06, cx0, 2.65, sd * 1.24);
        P.box('container', 0.06, 2.5, 2.5, cx0 + cl / 2 - 0.02, 2.65, 0);
        for (let i = 0; i < 15; i++) for (const sd of [-1, 1]) P.box('container', 0.05, 2.4, 0.03, cx0 - cl / 2 + 0.3 + i * 0.57, 2.65, sd * 1.28);
        for (const sd of [-1, 1]) for (const yy of [1.45, 3.85]) P.box('dark', cl, 0.1, 0.1, cx0, yy, sd * 1.25);   // corner rails
        // rear doors swung round flat against the sides, with their locking bars
        for (const sd of [-1, 1]) {
            P.box('container', 1.24, 2.45, 0.05, cx0 - cl / 2 + 0.62, 2.65, sd * 1.335);
            for (const dz of [0.3, 0.9]) P.cyl('metal', 0.025, 0.025, 2.4, 6, cx0 - cl / 2 + dz, 2.65, sd * 1.37);
        }
        clamshell(L, 'container', cx0, cl, 3.9, 1.25);
        L.mount.position.set(x0 + 0.5, 1.6, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 2, dy: 0.76, dz: 0.8, y: 0.85, x0: 0, len: 8.0, r: 0.36, mat: 'grey' });
        for (const x of [0.6, 4.0, 7.4]) C.box('dark', 0.16, 1.7, 1.75, x, 0.85, 0);   // frames binding the four tubes
        ram(L, [3.0, -0.13, 0], [3.0, 0.08, 0], { r: 0.1, sleeveLen: 1.0 });
        return { el: 35, traverse: false, slew: 0.4, interval: 2.2, reload: 4.5, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
    LIGHT12(P, C, L) {
        const { x0, cx } = light4x4(P, 6.2);
        L.mount.position.set(x0 + 0.4, 1.35, 0);
        C.box('camo', 3.0, 0.9, 1.4, 1.5, 0.45, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 3, cols: 4, dy: 0.28, dz: 0.32, y: 0.45, x0: 0.05, len: 0.1, r: 0.12, shape: 'none' });
        for (const t of L.tubes) C.cyl('hole', 0.12, 0.12, 0.02, 10, 3.02, t.pos.y, t.pos.z, 0, 0, Math.PI / 2);
        for (const sd of [-1, 1]) { ram(L, [1.6, -0.08, sd * 0.45], [1.4, 0, sd * 0.45], { r: 0.06, sleeveLen: 0.5 }); P.box('dark', 0.3, 0.2, 1.5, x0 + 0.4, 1.3, 0); }
        return { el: 30, traverse: false, slew: 0.5, interval: 0.4, reload: 1, lights: true, headX: cx + 1.95 };
    },
    LIGHT2(P, C, L) {
        const { x0, cx } = light4x4(P, 6);
        L.mount.position.set(x0 + 0.95, 1.4, 0);
        L.turntable = 0.8;
        L.cradle.position.y = 0.32;
        for (const sd of [-1, 1]) L.Mp.box('camo', 0.42, 0.46, 0.08, 0, 0.23, sd * 0.5);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 2, dy: 0, dz: 0.5, y: 0.2, x0: -0.6, len: 3.6, r: 0.18, mat: 'camo' });
        C.box('camo', 0.7, 0.12, 0.88, 0, 0, 0);
        C.cyl('dark', 0.06, 0.06, 1.08, 8, 0, 0, 0, Math.PI / 2, 0, 0);
        for (const x of [-0.4, 2.8]) C.box('dark', 0.1, 0.42, 0.95, x, 0.2, 0);
        return { el: 35, traverse: true, slew: 0.8, interval: 0.8, reload: 2.4, lights: true, headX: cx + 1.95 };
    },
    RAILGUN(P, C, L) {
        const { x0, cx } = truck(P, 11);
        P.box('navy', 3.0, 1.0, 2.4, x0 + 5.6, 1.86, 0);                    // capacitor bank
        for (let i = 0; i < 4; i++) P.box('coil', 0.12, 1.0, 2.45, x0 + 4.4 + i * 0.8, 1.86, 0);
        for (let i = 0; i < 3; i++) P.cyl('dark', 0.05, 0.05, 2.0, 6, x0 + 4.8 + i * 0.8, 2.4, 0, Math.PI / 2, 0, 0);   // bus bars
        L.mount.position.set(x0 + 2.2, 1.55, 0);
        L.turntable = true;
        L.cradle.position.y = 0.4;
        L.Mp.box('navy', 1.2, 0.4, 1.2, 0, 0.2, 0);
        L.restEl = D2R(11);
        C.box('navy', 1.6, 1.0, 1.4, 0, 0.5, 0);
        C.box('grey', 9.0, 0.22, 0.5, 4.3, 0.75, 0); C.box('grey', 9.0, 0.22, 0.5, 4.3, 0.25, 0);
        for (let i = 0; i < 7; i++) C.box('coil', 0.18, 0.8, 0.7, 1.2 + i * 1.2, 0.5, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 4, dy: 0, dz: 0.001, y: 0.5, x0: 0.3, len: 0.1, r: 0.1, shape: 'none' });
        L.tubes.forEach((t, i) => { t.pos.x = 0.3 + i * 0.3; t.pos.z = 0; });
        L.muzzleX = 8.8;
        return { el: 22, traverse: true, slew: 0.5, interval: 1.6, reload: 3, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
    SWARM(P, C, L) {
        const { x0, cx } = truck(P, 10.4);
        // a box body with two fold-down side doors (open plates)
        const bx = x0 + 3.1, bl = 5.4;
        P.box('navy', bl, 0.1, 2.5, bx, 1.42, 0);
        for (const sd of [-1, 1]) { P.box('navy', bl, 2.0, 0.06, bx, 2.45, sd * 1.24); for (let i = 0; i < 6; i++) P.box('dark', 0.06, 2.0, 0.03, bx - bl / 2 + 0.4 + i * 0.92, 2.45, sd * 1.28); }
        P.box('navy', 0.08, 2.0, 2.5, bx + bl / 2 - 0.04, 2.45, 0);
        for (const sd of [-1, 1]) P.box('dark', bl, 0.08, 0.1, bx, 3.42, sd * 1.25);
        clamshell(L, 'navy', bx, bl, 3.45, 1.25);
        L.mount.position.set(x0 + 0.6, 1.5, 0);
        ram(L, [2.6, -0.03, 0], [2.5, 0.05, 0], { r: 0.09, sleeveLen: 1.0 });
        C.box('navy', 5.0, 0.8, 0.8, 2.5, 0.45, 0);
        C.box('coil', 0.06, 0.82, 0.82, 5.02, 0.45, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, y: 0.45, x0: 0.1, len: 0.1, r: 0.3, shape: 'none' });
        return { el: 50, traverse: false, slew: 0.45, interval: 2, reload: 6, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
};

const _T = new THREE.Vector3(), _D = new THREE.Vector3();
export class EraLauncher extends TubeLauncher {
    constructor(scene, x, z, yaw, opts) {
        super(scene, x, z, yaw, opts);
        this.M = mats();
        const P = new PartList(), C = new PartList();
        this.Mp = new PartList();       // parts that turn with the mount but do not elevate
        this.mount = new THREE.Group(); this.body.add(this.mount);
        this.cradle = new THREE.Group(); this.mount.add(this.cradle);
        const d = DESIGNS[opts.kind](P, C, this);
        if (this.turntable) { const tr = this.turntable === true ? 1.0 : this.turntable; this.Mp.cyl('dark', tr, tr, 0.2, 24, 0, -0.1, 0); }
        if (Object.keys(this.Mp.parts).length) this.mount.add(this.Mp.build(this.M, this.shadows));
        this.body.add(P.build(this.M, this.shadows));
        this.cradle.add(C.build(this.M, this.shadows));
        this.elevation = D2R(d.el); this.traverse = d.traverse;
        this.slewRate = d.slew; this.interval = d.interval; this.reloadPer = d.reload;
        this.headX = d.headX ?? 2;
        this.beaconPos = new THREE.Vector3(...(d.beacon || [0, 1.5, 0]));
        if (!d.jacks) this.jackPos = [];
        this._finish();
        if (!d.lights) for (const g of this.headGlows) g.visible = false;
        if (!d.beacon) { this.beacon.visible = false; this.beaconGlow.visible = false; }
    }
    _pose() {
        super._pose();
        // a cradle that cannot lie flat (it would hit the cab) rests at restEl and rises from there
        if (this.restEl) this.cradle.rotation.z = this.restEl + this.el * (1 - this.restEl / this.elevation);
        if (this.doors) {
            const f = Math.min(1, this.el / (0.35 * this.elevation));
            for (const d of this.doors) d.piv.rotation.x = d.sd * f * 2.1;
        }
        if (this.rams) {
            const e = this.cradle.rotation.z, c = Math.cos(e), s = Math.sin(e), cp = this.cradle.position;
            for (const R of this.rams) {
                _T.set(R.tip.x * c - R.tip.y * s + cp.x, R.tip.x * s + R.tip.y * c + cp.y, R.tip.z + cp.z);
                _D.subVectors(_T, R.base);
                const len = Math.max(0.01, _D.length()); _D.divideScalar(len);
                R.rod.quaternion.setFromUnitVectors(_UP, _D);
                R.rod.position.copy(R.base).addScaledVector(_D, len / 2); R.rod.scale.set(1, len, 1);
                if (R.sleeve) {
                    const sl = Math.min(R.sleeveLen, len);
                    R.sleeve.quaternion.copy(R.rod.quaternion);
                    R.sleeve.position.copy(R.base).addScaledVector(_D, sl / 2); R.sleeve.scale.set(1, sl, 1);
                }
            }
        }
    }
    _load(tb) {
        super._load(tb);
        // a round with a top side (the pulsejet's duct) rides on the rails top-up, not on its side
        if (this.spec.pulsejet) tb.model.root.rotation.set(0, -Math.PI / 2, -Math.PI / 2, 'ZYX');
    }
    _fire(job) {
        const ok = super._fire(job);
        if (ok && this.kind === 'RAILGUN') {
            // blue muzzle flash and ionised sparks, no smoke
            const m = new THREE.Vector3(this.muzzleX, 0.5, 0).applyMatrix4(this.cradle.matrixWorld);
            FX.fire.emit({ x: m.x, y: m.y, z: m.z, size: 3, size1: 9, life: 0.18, heat: 1, cool: 4, r: 0.55, g: 0.8, b: 1, a: 1, drag: 0, wind: 0 });
            for (let i = 0; i < 24; i++) FX.spark.emit({ x: m.x, y: m.y, z: m.z, vx: (Math.random() - 0.5) * 30, vy: Math.random() * 20, vz: (Math.random() - 0.5) * 30, size: 0.35, size1: 0.05, life: 0.5 + Math.random() * 0.5, heat: 1, cool: 2, r: 0.6, g: 0.85, b: 1, a: 1, drag: 1, wind: 0, grav: 9.8 });
        }
        return ok;
    }
}

// where the era launchers park in the battery (two rows behind the main trucks)
export const ERA_LAYOUT = [
    ['HIVE', -160, 125], ['FRAME', -120, 125], ['TRIPOD', -80, 125], ['POLE', -40, 125], ['MORTAR', 0, 132],
    ['ERECT', 40, 125], ['RAMP', 85, 125], ['RAIL', 130, 125], ['SIX', 165, 125],
    ['TRACK', -140, 170], ['TRAILER', -100, 170], ['PODS', -60, 170], ['BOX', -20, 170],
    ['LIGHT12', 20, 170], ['LIGHT2', 55, 170], ['RAILGUN', 95, 170], ['SWARM', 135, 170],
];
