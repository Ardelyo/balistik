import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gnd, smoothstep, clamp, rand } from './config.js';
import { buildModel } from './arsenal.js';
import { DEFAULT_TYPE, missileType, TYPE_ORDER, LAUNCHERS } from './missileTypes.js';
import { CanisterLauncher, RocketLauncher } from './racks.js';
import { EraLauncher, ERA_LAYOUT } from './eraLaunchers.js';
import { TEX } from '../engine/assets.js';

// ---------------------------------------------------------------------------
// 8x8 Transporter-Erector-Launcher (original design).
// Local frame: +X = forward (cab), +Y = up, +Z = right side.
// Static parts are merged per material (few draw calls, mobile friendly);
// erector, hydraulics, jacks and launch table are animated.
// ---------------------------------------------------------------------------

export function camoTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#8a7a58'; g.fillRect(0, 0, 512, 512);
    const cols = ['#6d6345', '#4f4a35', '#a39069', '#5c5a3c'];
    const blob = (x, y, r, col) => {
        g.fillStyle = col; g.beginPath();
        for (let a = 0; a <= 24; a++) {
            const t = a / 24 * Math.PI * 2, rr = r * (0.65 + 0.35 * Math.sin(t * 3 + x) * Math.cos(t * 2 + y));
            const px = x + Math.cos(t) * rr * 1.6, py = y + Math.sin(t) * rr;
            a ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.fill();
    };
    for (let i = 0; i < 60; i++) {
        const x = Math.random() * 512, y = Math.random() * 512, r = 18 + Math.random() * 46, col = cols[i % cols.length];
        for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) blob(x + ox, y + oy, r, col);
    }
    // grime / wear
    for (let i = 0; i < 4000; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.6 ? '30,25,15' : '200,190,160'},${Math.random() * 0.06})`;
        g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 6);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
}

function treadTexture() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#777'; g.fillRect(0, 0, 64, 256);
    g.fillStyle = '#111';
    for (let y = 0; y < 256; y += 16) {
        g.beginPath(); g.moveTo(4, y); g.lineTo(30, y + 7); g.lineTo(30, y + 12); g.lineTo(4, y + 5); g.fill();
        g.beginPath(); g.moveTo(60, y + 8); g.lineTo(34, y + 15); g.lineTo(34, y + 20); g.lineTo(60, y + 13); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

let MATS = null;
export function materials() {
    if (MATS) return MATS;
    const camo = new THREE.MeshStandardMaterial({ map: camoTexture(), roughness: 0.78, metalness: 0.12, normalMap: TEX.groundNor, normalScale: new THREE.Vector2(0.08, 0.08) });
    // triplanar camo + dust gradient in object space (consistent across all boxes)
    camo.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos; varying vec3 vObjN;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position; vObjN = normal;');
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos; varying vec3 vObjN;')
            .replace('#include <map_fragment>', `
                vec3 bw = pow(abs(normalize(vObjN)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
                vec3 p = vObjPos * 0.16;
                vec4 cx = texture2D(map, p.zy), cy = texture2D(map, p.xz), cz = texture2D(map, p.xy);
                vec4 camoC = cx * bw.x + cy * bw.y + cz * bw.z;
                float dust = smoothstep(2.2, 0.4, vObjPos.y);
                camoC.rgb = mix(camoC.rgb, vec3(0.55, 0.45, 0.32), dust * 0.55);
                diffuseColor *= camoC;`);
    };
    const tread = treadTexture();
    MATS = {
        camo,
        dark: new THREE.MeshStandardMaterial({ color: 0x2b2c25, roughness: 0.72, metalness: 0.45 }),
        metal: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.18, metalness: 1.0 }),
        rubber: new THREE.MeshStandardMaterial({ color: 0x1a1a19, roughness: 0.95, metalness: 0, bumpMap: tread, bumpScale: 2.5 }),
        hub: new THREE.MeshStandardMaterial({ color: 0x4a4b3c, roughness: 0.6, metalness: 0.5 }),
        glass: new THREE.MeshStandardMaterial({ color: 0x0a0f14, roughness: 0.06, metalness: 0.9, emissive: 0x05080c }),
        lamp: new THREE.MeshStandardMaterial({ color: 0xfff4dd, emissive: 0xfff0d0, emissiveIntensity: 2.5 }),
        tail: new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1100, emissiveIntensity: 1.6 }),
        beacon: new THREE.MeshStandardMaterial({ color: 0x664400, emissive: 0xffaa00, emissiveIntensity: 0 }),
    };
    return MATS;
}

export class PartList {
    constructor() { this.parts = {}; }
    add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
        const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        (this.parts[mat] ||= []).push(g);
    }
    box(mat, w, h, d, x, y, z, rx, ry, rz) { this.add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); }
    cyl(mat, r0, r1, h, seg, x, y, z, rx, ry, rz) { this.add(mat, new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, rx, ry, rz); }
    build(M, shadows) {
        const grp = new THREE.Group();
        for (const [k, list] of Object.entries(this.parts)) {
            const mesh = new THREE.Mesh(mergeGeometries(list), M[k]);
            mesh.castShadow = shadows && k !== 'glass' && k !== 'lamp';
            mesh.receiveShadow = shadows;
            grp.add(mesh);
        }
        return grp;
    }
}

export function wheelGeos() {
    const prof = [];
    const R = 0.78, W = 0.56, r = 0.5;
    prof.push(new THREE.Vector2(r, -W / 2));
    for (let i = 0; i <= 8; i++) { const a = -Math.PI / 2 + (i / 8) * Math.PI; prof.push(new THREE.Vector2(R - 0.1 + Math.cos(a) * 0.1, Math.sin(a) * (W / 2))); }
    prof.push(new THREE.Vector2(r, W / 2));
    const tire = new THREE.LatheGeometry(prof, 26);
    tire.rotateX(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(0.5, 0.5, 0.46, 18); hub.rotateX(Math.PI / 2);
    const cap = new THREE.CylinderGeometry(0.18, 0.22, 0.56, 10); cap.rotateX(Math.PI / 2);
    return { tire, hub, cap };
}

function cabProfile() {
    // side profile of one cab (XY), extruded along Z
    const s = new THREE.Shape();
    s.moveTo(0, 0); s.lineTo(2.25, 0); s.lineTo(2.35, 0.9); s.lineTo(2.05, 1.85); s.lineTo(0.25, 1.95); s.lineTo(0, 1.8); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.12, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 });
    return g;
}

export class TEL {
    constructor(scene, x, z, yaw, opts = {}) {
        const M = materials();
        this.scene = scene;
        this.root = new THREE.Group();
        this.root.position.set(x, gnd(x, z), z);
        this.root.rotation.y = yaw;
        this.body = new THREE.Group();
        this.root.add(this.body);
        const P = new PartList();
        const shadows = !!opts.shadows;

        // --- chassis frame
        P.box('dark', 14.6, 0.36, 0.22, -0.6, 1.12, 0.62);
        P.box('dark', 14.6, 0.36, 0.22, -0.6, 1.12, -0.62);
        for (let i = 0; i < 8; i++) P.box('dark', 0.18, 0.25, 1.3, -7.4 + i * 2.0, 1.1, 0);
        // deck plates
        P.box('camo', 9.0, 0.12, 3.0, -2.6, 1.36, 0);
        // fenders over each axle pair
        const axles = [5.0, 3.15, -2.9, -4.75];
        for (const side of [-1, 1]) {
            for (const ax of [4.07, -3.82]) {
                const f = new THREE.CylinderGeometry(0.98, 0.98, 0.66, 20, 1, true, -Math.PI / 2, Math.PI);
                f.rotateX(-Math.PI / 2); f.scale(1.95, 1, 1);
                P.add('camo', f, ax, 1.05, side * 1.25);
                P.box('camo', 3.7, 0.06, 0.68, ax, 1.36, side * 1.25);
            }
            // side skirts & lockers
            P.box('camo', 2.65, 0.9, 0.08, 0.28, 1.0, side * 1.55);
            P.box('camo', 1.5, 0.7, 0.4, -1.0, 1.77, side * 1.36);
            P.box('camo', 1.3, 0.7, 0.4, 0.55, 1.77, side * 1.36);
            for (const hx of [-1.0, 0.55]) P.box('metal', 0.25, 0.04, 0.04, hx, 1.9, side * 1.57);
            P.cyl('dark', 0.05, 0.05, 1.2, 8, -1.9, 2.6, side * 1.5); // light mast
        }
        // --- engine compartment between the cabs and the deck
        P.box('camo', 2.3, 0.6, 2.9, 3.05, 1.7, 0);
        for (let i = 0; i < 9; i++) P.box('dark', 0.06, 0.04, 0.8, 2.1 + i * 0.22, 2.02, 0.95);
        for (let i = 0; i < 9; i++) P.box('dark', 0.06, 0.04, 0.8, 2.1 + i * 0.22, 2.02, -0.95);
        P.cyl('dark', 0.11, 0.11, 1.5, 10, 2.35, 2.7, 1.32); // exhaust stack
        P.cyl('metal', 0.13, 0.11, 0.1, 10, 2.35, 3.48, 1.32);
        P.cyl('dark', 0.24, 0.24, 0.55, 14, 3.6, 2.28, -1.22);  // air filter
        // --- split cabs (left + right of the missile nose)
        const cab = cabProfile();
        for (const side of [-1, 1]) {
            const zc = side > 0 ? 0.42 : -1.54;
            P.add('camo', cab, 4.35, 1.35, zc);
            // windscreen + side windows
            P.box('glass', 0.06, 0.62, 0.9, 6.535, 2.85, side * 0.98, 0, 0, 0.31);
            P.box('glass', 1.25, 0.55, 0.04, 5.4, 2.85, side * 1.6);
            P.box('glass', 1.25, 0.55, 0.04, 5.4, 2.85, side * 0.355);
            // headlights + grille
            P.cyl('lamp', 0.13, 0.13, 0.06, 14, 6.72, 1.75, side * 1.3, 0, 0, Math.PI / 2);
            P.cyl('lamp', 0.09, 0.09, 0.06, 12, 6.72, 1.75, side * 0.62, 0, 0, Math.PI / 2);
            P.box('dark', 0.05, 0.4, 0.9, 6.74, 1.45, side * 0.98);
            P.box('metal', 0.04, 0.2, 0.15, 5.5, 3.1, side * 1.68); // mirror arm
            P.box('dark', 0.05, 0.38, 0.24, 5.55, 2.9, side * 1.78); // mirror
            P.box('dark', 0.6, 0.06, 0.35, 4.8, 1.45, side * 1.66); // step
        }
        // front bumper & tow hooks
        P.box('dark', 0.25, 0.32, 3.0, 6.85, 1.15, 0);
        P.box('dark', 0.15, 0.15, 0.15, 7.0, 1.15, 0.9); P.box('dark', 0.15, 0.15, 0.15, 7.0, 1.15, -0.9);
        // nose cradle between cabs (missile RV rests here in travel)
        P.box('dark', 1.0, 0.45, 0.7, 5.0, 2.05, 0);
        // rear: tail lights, mud flaps, ladder
        for (const side of [-1, 1]) {
            P.box('tail', 0.05, 0.12, 0.25, -7.92, 1.4, side * 1.3);
            P.box('rubber', 0.04, 0.6, 0.6, -5.7, 0.7, side * 1.25);
        }
        P.box('dark', 0.25, 0.3, 3.0, -7.85, 1.15, 0);
        for (let i = 0; i < 4; i++) P.box('metal', 0.04, 0.04, 0.5, -7.75, 0.6 + i * 0.3, 1.0);
        // antenna base + whip
        P.cyl('dark', 0.06, 0.08, 0.2, 8, 4.6, 3.45, -1.3);
        P.cyl('metal', 0.012, 0.02, 3.2, 6, 4.6, 5.0, -1.3);
        // --- wheels (static, merged)
        const W = wheelGeos();
        for (const ax of axles) for (const side of [-1, 1]) {
            P.add('rubber', W.tire, ax, 0.78, side * 1.25);
            P.add('hub', W.hub, ax, 0.78, side * 1.25);
            P.add('dark', W.cap, ax, 0.78, side * 1.25);
        }

        const staticGrp = P.build(M, shadows);
        this.body.add(staticGrp);

        // beacon (rotating amber warning light during erect)
        this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 10), M.beacon.clone());
        this.beacon.position.set(5.2, 3.42, 1.0);
        this.body.add(this.beacon);
        this.beaconGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffaa22, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
        this.beaconGlow.scale.setScalar(3); this.beaconGlow.position.copy(this.beacon.position);
        this.body.add(this.beaconGlow);
        // headlight glows
        this.headGlows = [];
        for (const side of [-1, 1]) for (const zz of [1.3, 0.62]) {
            const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xfff2d8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
            s.position.set(6.85, 1.75, side * zz); s.scale.setScalar(2.2);
            this.body.add(s); this.headGlows.push(s);
        }

        // --- erector (pivot at the rear)
        this.pivot = new THREE.Vector3(-6.9, 2.05, 0);
        this.erector = new THREE.Group();
        this.erector.position.copy(this.pivot);
        const E = new PartList();
        E.box('dark', 8.6, 0.3, 0.16, 4.3, 0, 0.58);
        E.box('dark', 8.6, 0.3, 0.16, 4.3, 0, -0.58);
        for (let i = 0; i < 7; i++) E.box('dark', 0.14, 0.2, 1.2, 0.3 + i * 1.35, 0, 0);
        for (let i = 0; i < 6; i++) E.box('dark', 1.45, 0.08, 0.08, 0.98 + i * 1.35, 0.0, 0, 0, 0.62 * (i % 2 ? 1 : -1), 0);
        // cradle saddles + clamp rings around the missile (axis at y=0.66)
        for (const cx of [1.6, 4.6, 7.8]) {
            E.box('camo', 0.35, 0.2, 1.2, cx, 0.1, 0);
            const ring = new THREE.TorusGeometry(0.5, 0.06, 6, 24, Math.PI * 1.15);
            E.add('dark', ring, cx, 0.66, 0, Math.PI, Math.PI / 2, 0);
        }
        E.box('camo', 0.6, 0.5, 1.4, 0.1, -0.05, 0); // pivot block
        E.cyl('metal', 0.12, 0.12, 1.6, 12, 0, 0, 0, Math.PI / 2, 0, 0); // pivot pin
        const eGrp = E.build(M, shadows);
        this.erector.add(eGrp);
        this.body.add(this.erector);
        // pivot brackets on chassis
        P.parts = {};

        // --- hydraulic telescoping cylinders (3 stages each side)
        this.cyls = [];
        const stageR = [0.17, 0.13, 0.095], stageMat = [M.camo, M.dark, M.metal];
        for (const side of [-1, 1]) {
            const stages = stageR.map((r, i) => {
                const g = new THREE.CylinderGeometry(r, r, 1, 14); g.translate(0, 0.5, 0);
                const m = new THREE.Mesh(g, stageMat[i]); m.castShadow = shadows; this.body.add(m); return m;
            });
            this.cyls.push({ side, stages, A: new THREE.Vector3(1.6, 1.45, side * 0.85), Bl: new THREE.Vector3(5.6, -0.22, side * 0.85) });
        }

        // --- stabiliser jacks
        const J = new PartList();
        this.jackPos = [[2.0, 1.62], [2.0, -1.62], [-6.0, 1.62], [-6.0, -1.62]];
        for (const [jx, jz] of this.jackPos) {
            P.box('camo', 0.42, 1.2, 0.42, jx, 1.45, jz);
            P.box('dark', 0.5, 0.08, 0.5, jx, 2.07, jz);
            J.cyl('metal', 0.12, 0.12, 1.25, 10, jx, 0.625, jz);
            J.cyl('dark', 0.34, 0.38, 0.1, 14, jx, 0.0, jz);
        }
        const housings = P.build(M, shadows); this.body.add(housings);
        this.jacks = J.build(M, shadows);
        this.body.add(this.jacks);
        this.jackDown = 0; // 0 = stowed (feet at y=1.0), 1 = planted (feet at ground)

        // --- launch table (swings down behind the truck)
        this.table = new THREE.Group();
        const T = new PartList();
        T.cyl('dark', 0.95, 0.95, 0.14, 24, 0, 0, 0);
        T.cyl('metal', 0.5, 0.5, 0.02, 20, 0, 0.08, 0);
        T.add('metal', new THREE.ConeGeometry(0.5, 0.5, 16), 0, -0.32, 0, Math.PI, 0, 0); // flame deflector
        for (const lz of [0.7, -0.7]) { T.cyl('dark', 0.08, 0.08, 2.4, 8, -0.65, -1.2, lz); T.cyl('dark', 0.22, 0.24, 0.06, 10, -0.65, -2.4, lz); }
        T.box('dark', 1.1, 0.12, 0.22, 0.45, -0.02, 0.8); T.box('dark', 1.1, 0.12, 0.22, 0.45, -0.02, -0.8);
        this.table.add(T.build(M, shadows));
        this.table.position.set(-7.56, 2.4, 0);
        this.body.add(this.table);

        scene.add(this.root);

        this.state = 'TRAVEL'; this.t = 0;
        this.erectAngle = 0; this.tableAngle = Math.PI / 2;
        this.queue = []; this.missile = null;
        this.reloadT = 0;
        this.onLaunch = null; // (tel, model, target) => Missile
        this.cooldown = 0;
        this.name = opts.name || 'TEL';
        this.lastType = opts.type && missileType(opts.type).launcher === 'TEL' ? opts.type : DEFAULT_TYPE;
        this.loadMissile();
        this._applyPose();
    }

    // the type the next round on the erector should be: the head of the queue, else the last
    get wantType() { return this.queue.length ? this.queue[0].type : this.lastType; }
    get erectDur() { return this.missile ? this.missile.spec.erectDur : 6.0; }

    loadMissile(type = this.wantType) {
        const m = buildModel(type);
        this.lastType = m.spec.id;
        // missile +Y → erector +X, base near pivot, axis resting on the cradle saddles
        m.root.rotation.z = -Math.PI / 2;
        m.root.position.set(0.55, 0.22 + m.spec.r, 0);
        this.erector.add(m.root);
        this.missile = m;
        this.missileSlide = 0;
    }

    get worldPos() { return this.root.position; }
    get busy() { return this.state !== 'TRAVEL' && this.state !== 'READY'; }

    // queue a missile at target; the TEL runs the whole sequence itself
    order(target, delay = 0, type = this.lastType) { this.queue.push({ target: target.clone(), delay, type }); }

    unloadMissile() { if (this.missile) { this.erector.remove(this.missile.root); this.missile = null; } }
    get wrongRound() { return !!(this.missile && this.queue.length && this.missile.spec.id !== this.queue[0].type); }

    _applyPose() {
        this.erector.rotation.z = this.erectAngle;
        this.table.rotation.z = this.tableAngle;
        // jacks: feet travel from stowed (y≈1.0) to the ground (y≈0) and lift the body slightly
        const lift = this.jackDown * 0.14;
        this.body.position.y = lift;
        this.jacks.position.y = (1 - this.jackDown) * 0.7 - lift;
        // hydraulic cylinders between chassis anchor A and erector anchor B
        const c = Math.cos(this.erectAngle), s = Math.sin(this.erectAngle);
        for (const cy of this.cyls) {
            const B = new THREE.Vector3(this.pivot.x + cy.Bl.x * c - cy.Bl.y * s, this.pivot.y + cy.Bl.x * s + cy.Bl.y * c, cy.Bl.z);
            const AB = B.clone().sub(cy.A); const L = AB.length(); const dir = AB.clone().normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
            const st = 3.6;
            // outer from A, inner from B (pointing back), middle centered
            const [o, mid, inn] = cy.stages;
            o.position.copy(cy.A); o.quaternion.copy(q); o.scale.set(1, Math.min(st, L), 1);
            inn.position.copy(B); inn.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate())); inn.scale.set(1, Math.min(st, L), 1);
            const midLen = Math.min(st, L);
            mid.position.copy(cy.A).addScaledVector(dir, Math.max(0, (L - midLen) / 2)); mid.quaternion.copy(q); mid.scale.set(1, midLen, 1);
        }
    }

    update(dt, t, night) {
        this.t += dt;
        this.cooldown = Math.max(0, this.cooldown - dt);
        const ease = (x) => x * x * (3 - 2 * x);
        const st = this.state;
        if (st === 'TRAVEL' || st === 'READY') {
            if (this.queue.length) {
                if (this.queue[0].delay > 0) this.queue[0].delay -= dt;
                else if (st === 'TRAVEL') {
                    // still stowed: swap the round in the cradle before setting up
                    if (this.wrongRound) { this.unloadMissile(); this.loadMissile(); }
                    this._go('JACKS');
                }
                else if (this.wrongRound) this._go('LOWER');   // erected with the wrong type: lower and reload
                else if (this.missile) this._go('IGNITE');
                else this._go('RELOAD');
            }
        } else if (st === 'JACKS') {
            this.jackDown = ease(clamp(this.t / 2.2, 0, 1));
            this.tableAngle = Math.PI / 2 * (1 - ease(clamp((this.t - 0.6) / 1.6, 0, 1)));
            if (this.t > 2.3) this._go('ERECT');
        } else if (st === 'ERECT') {
            const u = clamp(this.t / this.erectDur, 0, 1);
            this.erectAngle = (Math.PI / 2) * ease(u);
            if (u >= 1) this._go('READY');
        } else if (st === 'IGNITE') {
            // hand the missile over to the flight model
            const job = this.queue.shift();
            const model = this.missile; this.missile = null;
            model.root.updateWorldMatrix(true, false);
            this.onLaunch && this.onLaunch(this, model, job.target);
            this._go('POSTLAUNCH');
        } else if (st === 'POSTLAUNCH') {
            if (this.t > 3.0) this._go('LOWER');
        } else if (st === 'LOWER') {
            const u = clamp(this.t / 4.5, 0, 1);
            this.erectAngle = (Math.PI / 2) * (1 - ease(u));
            if (u >= 1) this._go('RELOAD');
        } else if (st === 'RELOAD') {
            // reload crane brings a new round (abstracted as a slide-in)
            if (this.wrongRound) this.unloadMissile();
            if (!this.missile) { this.loadMissile(); this.missile.root.position.x = -9; }
            const u = clamp(this.t / 3.5, 0, 1);
            this.missile.root.position.x = -9 + (0.55 + 9) * ease(u);
            if (u >= 1) { if (this.queue.length) this._go('ERECT'); else this._go('READY_LOW'); }
        } else if (st === 'READY_LOW') {
            if (this.queue.length) this._go(this.wrongRound ? 'RELOAD' : 'ERECT');
        }
        // beacon spins while the erector moves
        const moving = st === 'ERECT' || st === 'LOWER' || st === 'JACKS' || st === 'RELOAD';
        const pulse = moving ? Math.max(0, Math.sin(t * 9)) : 0;
        this.beacon.material.emissiveIntensity = pulse * 6;
        this.beaconGlow.material.opacity = pulse * (0.4 + night * 0.6);
        for (const g of this.headGlows) g.material.opacity = 0.15 + night * 0.65;
        this._applyPose();
    }

    _go(s) { this.state = s; this.t = 0; if (s === 'READY_LOW') this.state = 'READY_LOW'; }
    get statusText() {
        return ({ TRAVEL: 'SIAGA', JACKS: 'STABILISASI', ERECT: 'MENEGAKKAN', READY: 'SIAP TEMBAK', IGNITE: 'PENGAPIAN', POSTLAUNCH: 'MELUNCUR', LOWER: 'MENURUNKAN', RELOAD: 'ISI ULANG', READY_LOW: 'TERISI' })[this.state] || this.state;
    }
}

export class Battery {
    constructor(scene, opts) {
        const yaw = -Math.PI / 2 + 0.25; // trucks face north-ish (toward -Z)
        // a custom layout (enemy battery): [{ kind: 'TEL' | 'KJ' | 'RA', x, z, yaw, name }]
        if (opts.layout) {
            const C = { TEL, KJ: CanisterLauncher, RA: RocketLauncher };
            this.tels = opts.layout.map(l => new C[l.kind](scene, l.x, l.z, l.yaw, { ...opts, name: l.name, type: l.type }));
            for (const t of this.tels) t.family = t.kind || 'TEL';
            return;
        }
        this.tels = [
            new TEL(scene, 0, 40, yaw, { ...opts, name: 'TEL-1' }),
            new TEL(scene, -32, 58, yaw + 0.12, { ...opts, name: 'TEL-2' }),
            new TEL(scene, 30, 62, yaw - 0.1, { ...opts, name: 'TEL-3' }),
            // the tube launchers face the target area (north, −Z): the canisters fire over the cab
            new CanisterLauncher(scene, -66, 30, Math.PI / 2 + 0.12, { ...opts, name: 'KJ-1' }),
            new RocketLauncher(scene, 64, 34, Math.PI / 2 - 0.1, { ...opts, name: 'RA-1' }),
        ];
        // the era launchers: one of each design, parked in two rows behind (flag: extra)
        for (const [kind, x, z] of ERA_LAYOUT) {
            const type = TYPE_ORDER.find(id => missileType(id).launcher === kind);
            if (!type) continue;
            const l = new EraLauncher(scene, x, z, Math.PI / 2, { ...opts, name: LAUNCHERS[kind].name, type, kind });
            l.extra = true;
            this.tels.push(l);
        }
        for (const t of this.tels) t.family = t.kind || 'TEL';
    }
    set onLaunch(fn) { for (const t of this.tels) t.onLaunch = fn; }
    launchersFor(type) { const fam = missileType(type).launcher; return this.tels.filter(t => t.family === fam && !t.dead); }
    fire(targets, type) {
        // distribute rounds across the launchers that carry this type, ripple-fire with stagger
        const L = this.launchersFor(type);
        if (!L.length) return 0;
        targets.forEach((tg, i) => {
            const tel = L[i % L.length];
            const stagger = L.length > 1 && i < L.length ? i * 1.4 : 0;
            tel.order(tg, stagger + (tel.family === 'TEL' ? rand(0, 0.4) : 0), type);
        });
        return targets.length;
    }
    update(dt, t, night) { for (const tel of this.tels) if (!tel.dead) tel.update(dt, t, night); }
    get queued() { return this.tels.reduce((a, t) => a + t.queue.length, 0); }
}

export function scatterTargets(center, count, spread = 1) {
    const targets = [];
    const radius = count === 1 ? 0 : (10 + count * 3) * spread;
    for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rand(-0.4, 0.4);
        const r = count === 1 ? 0 : Math.sqrt(Math.random()) * radius;
        const x = center.x + Math.cos(a) * r, z = center.z + Math.sin(a) * r;
        targets.push(new THREE.Vector3(x, gnd(x, z), z));
    }
    return targets;
}
