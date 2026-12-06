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
function spokedWheel(P, x, y, z, r) {
    P.cyl('woodDark', r, r, 0.1, 18, x, y, z, Math.PI / 2, 0, 0);
    P.cyl('iron', r + 0.03, r + 0.03, 0.08, 18, x, y, z, Math.PI / 2, 0, 0);
    P.cyl('wood', 0.12, 0.12, 0.2, 10, x, y, z, Math.PI / 2, 0, 0);
    for (let i = 0; i < 6; i++) P.box('wood', 0.05, r * 1.9, 0.05, x, y, z, 0, 0, i * Math.PI / 6);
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
        return { el: 38, traverse: false, slew: 0.5, interval: 0.07, reload: 0.25, lights: false };
    },
    FRAME(P, C, L) {
        sled(P, 3.0, 2.0);
        P.box('wood', 0.12, 2.2, 0.12, 0.6, 1.1, 1.0); P.box('wood', 0.12, 2.2, 0.12, 0.6, 1.1, -1.0); P.box('wood', 0.12, 0.12, 2.1, 0.6, 2.15, 0);
        L.mount.position.set(-0.8, 0.6, 0);
        C.box('wood', 2.6, 0.1, 1.8, 1.3, 0.0, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 3, dy: 0.36, dz: 0.55, y: 0.35, x0: 0.1, len: 2.4, r: 0.11, mat: 'iron', shape: 'trough' });
        return { el: 40, traverse: true, slew: 0.35, interval: 0.5, reload: 2.5, lights: false };
    },
    TRIPOD(P, C, L) {
        sled(P, 2.4, 2.4);
        for (const z of [-0.8, 0, 0.8]) for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; P.box('iron', 0.05, 1.3, 0.05, Math.cos(a) * 0.35, 0.75, z + Math.sin(a) * 0.35, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35); }
        L.mount.position.set(-0.5, 1.35, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 3, dy: 0, dz: 0.8, x0: 0, len: 2.0, r: 0.16, mat: 'iron' });
        return { el: 44, traverse: true, slew: 0.4, interval: 0.8, reload: 2.2, lights: false };
    },
    POLE(P, C, L) {
        cart(P, 3.0, 0.75);
        for (const sd of [-1, 1]) P.box('wood', 0.12, 3.2, 0.12, -0.6, 2.4, sd * 0.8);
        P.box('wood', 0.12, 0.12, 1.7, -0.6, 3.9, 0);
        L.mount.position.set(-0.9, 1.1, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 4, dy: 0.3, dz: 0.32, y: 0.3, x0: 0.1, len: 1.8, r: 0.07, mat: 'iron', shape: 'rail' });
        return { el: 68, traverse: false, slew: 0.4, interval: 0.3, reload: 1.2, lights: false };
    },
    MORTAR(P, C, L) {
        pit(P, 2.3);
        P.box('iron', 1.0, 0.1, 1.0, 0, 0.1, 0);
        L.mount.position.set(-0.3, 0.25, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0, len: 1.9, r: 0.3, mat: 'iron' });
        C.cyl('iron', 0.34, 0.34, 0.12, 14, 1.9, 0, 0, 0, 0, Math.PI / 2);
        return { el: 78, traverse: true, slew: 0.3, interval: 1, reload: 5, lights: false };
    },
    ERECT(P, C, L) {
        trailer(P, 11, -6);
        P.cyl('iron', 1.7, 1.8, 0.35, 20, -7.2, 0.18, 0);        // the round firing table on the ground
        for (let i = 0; i < 4; i++) P.box('iron', 0.18, 0.5, 0.18, -7.2 + Math.cos(i * 1.57) * 1.4, 0.4, Math.sin(i * 1.57) * 1.4);
        L.mount.position.set(-6.4, 1.45, 0);
        C.box('dark', 12.5, 0.16, 0.16, 6.2, -0.1, 0.62); C.box('dark', 12.5, 0.16, 0.16, 6.2, -0.1, -0.62);
        for (let i = 0; i < 6; i++) C.box('dark', 0.12, 0.12, 1.3, 1 + i * 2.2, -0.1, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0.2, len: 0.1, r: 0.6, y: 0.6, shape: 'none' });
        return { el: 90, traverse: false, slew: 0.14, interval: 3, reload: 28, lights: true, headX: 5.4 };
    },
    RAMP(P, C, L) {
        // long inclined rail on concrete supports with a blast plate at the rear
        const len = 13, el = D2R(28);
        for (let i = 0; i < 5; i++) { const x = -6.6 + i * 2.6, h = 0.6 + (x + 7.4) * Math.tan(el); if (x + 7.4 < len * Math.cos(el)) P.box('grey', 0.5, h, 1.8, x, h / 2, 0); }
        P.box('grey', 0.4, 2.4, 3.0, -8.0, 1.2, 0);
        L.mount.position.set(-7.4, 0.8, 0);
        // the rails are part of the fixed ramp (the round rises onto them when it is readied)
        for (const sd of [-1, 1]) P.box('iron', len, 0.25, 0.2, -7.4 + Math.cos(el) * len / 2, 0.8 + Math.sin(el) * len / 2, sd * 0.45, 0, 0, el);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0.4, len: 0.1, r: 0.3, y: 0.55, shape: 'none' });
        return { el: 28, traverse: false, slew: 0.5, interval: 2, reload: 18, lights: false };
    },
    RAIL(P, C, L) {
        const { x0, cx } = truck(P, 10.4);
        L.mount.position.set(x0 + 1.2, 1.5, 0);
        C.box('dark', 0.2, 1.0, 2.2, 0, 0.4, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 8, dy: 0.42, dz: 0.28, y: 0.5, x0: 0.1, len: 3.4, r: 0.08, mat: 'dark', shape: 'rail' });
        C.box('dark', 0.15, 0.15, 2.4, 2.6, 0.05, 0);
        return { el: 45, traverse: false, slew: 0.45, interval: 0.22, reload: 0.7, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
    SIX(P, C, L) {
        // two-wheeled carriage with split trail legs
        for (const sd of [-1, 1]) spokedWheel(P, 0, 0.62, sd * 0.85, 0.62);
        P.cyl('iron', 0.06, 0.06, 1.8, 8, 0, 0.62, 0, Math.PI / 2, 0, 0);
        for (const sd of [-1, 1]) P.box('iron', 2.4, 0.12, 0.12, -1.2, 0.35, sd * 0.4, 0, sd * 0.25, 0.25);
        L.mount.position.set(-0.4, 1.0, 0);
        L.tubes = tubeGrid(C, L.cradle, { ring: 6, dy: 0.34, y: 0.1, x0: 0, len: 1.5, r: 0.16, mat: 'iron' });
        C.cyl('iron', 0.06, 0.06, 1.6, 8, 0.75, 0.1, 0, 0, 0, Math.PI / 2);
        return { el: 44, traverse: true, slew: 0.5, interval: 0.55, reload: 1.8, lights: false };
    },
    TRACK(P, C, L) {
        tracked(P, 8.4);
        L.mount.position.set(-4.0, 1.85, 0);
        C.box('dark', 10.4, 0.18, 0.18, 5.1, -0.1, 0.55); C.box('dark', 10.4, 0.18, 0.18, 5.1, -0.1, -0.55);
        for (let i = 0; i < 4; i++) C.box('dark', 0.15, 0.6, 1.3, 1.5 + i * 2.5, 0.15, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0.2, len: 0.1, r: 0.5, y: 0.5, shape: 'none' });
        return { el: 90, traverse: false, slew: 0.22, interval: 3, reload: 24, lights: true, headX: 4.5 };
    },
    TRAILER(P, C, L) {
        const { x0, cx } = truck(P, 13);
        L.mount.position.set(x0 + 0.6, 1.5, 0);
        C.box('dark', 10.5, 0.2, 0.2, 5.25, 0, 0.5); C.box('dark', 10.5, 0.2, 0.2, 5.25, 0, -0.5);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, x0: 0.3, len: 0.1, r: 0.45, y: 0.6, shape: 'none' });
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
        return { el: 50, traverse: true, slew: 0.6, interval: 0.5, reload: 1.1, lights: true, headX: 4.2 };
    },
    BOX(P, C, L) {
        const { x0, cx } = truck(P, 12.4);
        // the container sits on the deck; its roof is hinged at the front and opens as the pack rises
        P.box('container', 7.0, 0.1, 2.5, x0 + 3.8, 1.42, 0);
        for (const sd of [-1, 1]) P.box('container', 7.0, 2.5, 0.06, x0 + 3.8, 2.65, sd * 1.24);
        P.box('container', 0.06, 2.5, 2.5, x0 + 7.28, 2.65, 0);
        for (let i = 0; i < 12; i++) for (const sd of [-1, 1]) P.box('container', 0.05, 2.4, 0.03, x0 + 0.6 + i * 0.58, 2.65, sd * 1.28);
        L.lidPivot = new THREE.Group(); L.lidPivot.position.set(x0 + 7.3, 3.9, 0); L.body.add(L.lidPivot);
        const lid = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.08, 2.5), L.M.container); lid.position.set(-3.5, 0, 0); lid.castShadow = true; L.lidPivot.add(lid);
        L.mount.position.set(x0 + 0.6, 1.6, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 2, cols: 2, dy: 0.76, dz: 0.8, y: 0.85, x0: 0, len: 7.9, r: 0.36, mat: 'grey' });
        return { el: 35, traverse: false, slew: 0.4, interval: 2.2, reload: 4.5, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
    LIGHT12(P, C, L) {
        const { x0, cx } = light4x4(P, 6.2);
        L.mount.position.set(x0 + 0.4, 1.35, 0);
        C.box('camo', 3.0, 0.9, 1.4, 1.5, 0.45, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 3, cols: 4, dy: 0.28, dz: 0.32, y: 0.45, x0: 0.05, len: 0.1, r: 0.12, shape: 'none' });
        for (const t of L.tubes) C.cyl('hole', 0.12, 0.12, 0.02, 10, 3.02, t.pos.y, t.pos.z, 0, 0, Math.PI / 2);
        return { el: 30, traverse: false, slew: 0.5, interval: 0.4, reload: 1, lights: true, headX: cx + 1.95 };
    },
    LIGHT2(P, C, L) {
        const { x0, cx } = light4x4(P, 6);
        L.mount.position.set(x0 + 1.6, 1.4, 0);
        L.turntable = true;
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 2, dy: 0, dz: 0.5, y: 0.45, x0: -1.4, len: 3.6, r: 0.18, mat: 'camo' });
        return { el: 35, traverse: true, slew: 0.8, interval: 0.8, reload: 2.4, lights: true, headX: cx + 1.95 };
    },
    RAILGUN(P, C, L) {
        const { x0, cx } = truck(P, 11);
        P.box('navy', 3.0, 1.5, 2.4, x0 + 5.6, 2.1, 0);                     // capacitor bank
        for (let i = 0; i < 4; i++) P.box('coil', 0.12, 1.5, 2.45, x0 + 4.4 + i * 0.8, 2.1, 0);
        L.mount.position.set(x0 + 2.2, 1.55, 0);
        L.turntable = true;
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
        P.box('navy', 5.0, 0.1, 2.5, x0 + 3.0, 1.42, 0);
        P.box('navy', 0.08, 2.0, 2.5, x0 + 5.5, 2.45, 0);
        for (const sd of [-1, 1]) P.box('navy', 5.0, 0.06, 1.0, x0 + 3.0, 1.42, sd * 1.75, sd * 0.1, 0, 0);
        L.mount.position.set(x0 + 0.6, 1.5, 0);
        C.box('navy', 5.0, 0.8, 0.8, 2.5, 0.45, 0);
        C.box('coil', 0.06, 0.82, 0.82, 5.02, 0.45, 0);
        L.tubes = tubeGrid(C, L.cradle, { rows: 1, cols: 1, dy: 0, dz: 0, y: 0.45, x0: 0.1, len: 0.1, r: 0.3, shape: 'none' });
        return { el: 50, traverse: false, slew: 0.45, interval: 2, reload: 6, lights: true, headX: cx + 2.55, beacon: [cx + 1.2, 3.12, 0.8], jacks: true };
    },
};

export class EraLauncher extends TubeLauncher {
    constructor(scene, x, z, yaw, opts) {
        super(scene, x, z, yaw, opts);
        this.M = mats();
        const P = new PartList(), C = new PartList();
        this.mount = new THREE.Group(); this.body.add(this.mount);
        this.cradle = new THREE.Group(); this.mount.add(this.cradle);
        const d = DESIGNS[opts.kind](P, C, this);
        if (this.turntable) {
            const T = new PartList(); T.cyl('dark', 1.0, 1.0, 0.2, 20, 0, -0.1, 0);
            this.mount.add(T.build(this.M, this.shadows));
        }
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
        if (this.lidPivot) this.lidPivot.rotation.z = Math.min(1.9, this.el * 3.4);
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
