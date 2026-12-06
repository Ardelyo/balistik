import * as THREE from 'three';
import { gnd, rand, clamp, overpressure, CFG } from './config.js';
import { TEX } from '../engine/assets.js';
import { FX } from './particles.js';

// ---------------------------------------------------------------------------------------
// Destructible target compounds.
//
// Damage is driven by the blast's peak overpressure (see config.overpressure) at each
// structural element, not by a single kill radius:
//  • BUILDINGS are grids of structural cells (one bay × one storey each). A cell fails when
//    the overpressure at it exceeds the strength of reinforced concrete; weaker pressure
//    cracks and chars it and shatters its windows. Cells that lose their support collapse
//    progressively from the bottom up (a floor can only span over one missing bay), so a
//    direct hit can bring down part of a building while the rest stands as a ruin. Exposed
//    interiors show floor slabs; rooftop plant (AC units, water tanks, masts, stair housings,
//    parapets) falls with the cell below it.
//  • HANGARS are arched segments that fail one by one.
//  • FUEL TANKS rupture into a fireball (BLEVE) and leave a burning pool.
//  • VEHICLES are thrown and tumble as rigid bodies, then burn with ammunition cooking off.
//  • RADAR TOWERS topple away from the blast and crash.
// ---------------------------------------------------------------------------------------

const FLOOR_H = 3.3;
// dynamic load factor of an elastic structure (natural period ~60 ms) under a triangular pulse of
// duration td: ≈ 2 for a long (quasi-static) load, small for a short impulse. Normalised to the
// ~15 ms pulse of the 450 kg warheads the strengths below were set for.
const T_STRUCT = 0.06;
function dlf(td) { return 2 * (1 - Math.exp(-2.2 * td / T_STRUCT)); }
const DLF_REF = dlf(0.0145);
const STRENGTH = { cell: 165, hangar: 45, tank: 60, vehicle: 45, radar: 30 }; // kPa

function buildingMat() {
    const m = new THREE.MeshStandardMaterial({ color: 0xb9b2a4, roughness: 0.92, metalness: 0.02, map: TEX.groundDiff, vertexColors: true });
    m.userData.uWin = { value: 0 };
    m.onBeforeCompile = (sh) => {
        sh.uniforms.uWin = m.userData.uWin;
        sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float aInt; attribute float aWin; varying float vInt; varying float vWin; varying vec3 vWP; varying vec3 vWN;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInt = aInt; vWin = aWin; vWP = (modelMatrix * vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);');
        sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', `#include <common>
                uniform float uWin; varying float vInt; varying float vWin; varying vec3 vWP; varying vec3 vWN;
                float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
            .replace('#include <map_fragment>', `
                vec3 an = abs(vWN);
                vec2 tuv = an.y > 0.5 ? vWP.xz : (an.x > an.z ? vWP.zy : vWP.xy);
                vec3 tex = texture2D(map, tuv * 0.11).rgb;
                float g = dot(tex, vec3(0.33));
                diffuseColor.rgb *= mix(vec3(0.75), vec3(1.15), g);
                float u = dot(vWP.xz, normalize(vec2(-vWN.z, vWN.x)));
                float fy = fract((vWP.y - 0.6) / ${FLOOR_H.toFixed(1)});
                float winMask = 0.0; float winLit = 0.0;
                if (vInt > 0.5) {
                    // exposed interior: bare slabs, columns, soot
                    diffuseColor.rgb *= 0.55;
                    float slab = step(fy, 0.09);
                    float col = step(0.92, fract(u / 4.5));
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.17, 0.16), max(slab, col) * 0.8);
                    diffuseColor.rgb *= 0.75 + 0.25 * hh(floor(vWP.xz * 3.0 + vWP.y * 2.0));
                } else if (an.y < 0.5) {
                    // facade: storey bands, grime streaks, window grid
                    float band = smoothstep(0.0, 0.04, fy) * (1.0 - smoothstep(0.08, 0.12, fy));
                    diffuseColor.rgb *= 1.0 - band * 0.25;
                    float streak = smoothstep(0.6, 1.0, hh(vec2(floor(u * 2.0), 3.0))) * 0.15;
                    diffuseColor.rgb *= 1.0 - streak;
                    vec2 cell = floor(vec2(u / 3.4, (vWP.y - 0.6) / ${FLOOR_H.toFixed(1)}));
                    vec2 f = fract(vec2(u / 3.4, fy));
                    winMask = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.75) * step(0.0, cell.y);
                    float frame = winMask * (1.0 - step(0.3, f.x) * step(f.x, 0.7) * step(0.35, f.y) * step(f.y, 0.7));
                    winLit = step(0.58, hh(cell + floor(vWP.xz / 40.0))) * vWin;
                    vec3 glass = mix(vec3(0.02, 0.025, 0.03), vec3(0.09, 0.1, 0.11), vWin * hh(cell * 1.7));
                    diffuseColor.rgb = mix(diffuseColor.rgb, glass, winMask * 0.92);
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3), frame * 0.6);
                } else {
                    // roof: tar membrane with seams
                    diffuseColor.rgb *= 0.62;
                    diffuseColor.rgb *= 0.9 + 0.1 * step(0.05, fract(vWP.x * 0.25));
                }`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                totalEmissiveRadiance += vec3(1.0, 0.72, 0.4) * winMask * winLit * uWin * 1.6;`);
    };
    return m;
}

function corrugatedTex() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    for (let x = 0; x < 256; x++) { const v = 120 + 40 * Math.sin(x * 0.5); g.fillStyle = `rgb(${v},${v + 4},${v - 6})`; g.fillRect(x, 0, 1, 64); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(90,60,30,${Math.random() * 0.12})`; g.fillRect(Math.random() * 256, Math.random() * 64, 3, 10); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

// face table for the cell mesher: normal, neighbour offset, 4 corners (unit cube −0.5..0.5)
const FACES = [
    { n: [1, 0, 0], o: [1, 0, 0], c: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { n: [-1, 0, 0], o: [-1, 0, 0], c: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, 1, 0], o: [0, 1, 0], c: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], o: [0, -1, 0], c: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
    { n: [0, 0, 1], o: [0, 0, 1], c: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], o: [0, 0, -1], c: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
];

const _v = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _seg = new THREE.Vector3(), _hp = new THREE.Vector3(), _ray = new THREE.Ray(), _inv = new THREE.Matrix4();
const _col = new THREE.Color();

export class Targets {
    constructor(scene, quality, debris, terrain, fx) {
        this.scene = scene; this.debris = debris; this.terrain = terrain; this.fx = fx;
        this.shadows = quality.shadows;
        this.detail = quality.name !== 'low';
        this.mats = {
            building: buildingMat(),
            metal: new THREE.MeshStandardMaterial({ color: 0xa8aaa6, roughness: 0.45, metalness: 0.75, map: corrugatedTex(), side: THREE.DoubleSide }),
            tank: new THREE.MeshStandardMaterial({ color: 0xd8d6cc, roughness: 0.4, metalness: 0.5 }),
            dark: new THREE.MeshStandardMaterial({ color: 0x33352e, roughness: 0.7, metalness: 0.5 }),
            steel: new THREE.MeshStandardMaterial({ color: 0x8c8e88, roughness: 0.4, metalness: 0.85 }),
            olive: new THREE.MeshStandardMaterial({ color: 0x4f5238, roughness: 0.8, metalness: 0.3 }),
            glass: new THREE.MeshStandardMaterial({ color: 0x1a2228, roughness: 0.15, metalness: 0.6 }),
            rubble: new THREE.MeshStandardMaterial({ color: 0x5a5650, roughness: 1, metalness: 0, map: TEX.burnDiff }),
            dish: new THREE.MeshStandardMaterial({ color: 0xe0e0dc, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }),
            red: new THREE.MeshBasicMaterial({ color: 0xff2200 }),
            wreck: new THREE.MeshStandardMaterial({ color: 0x1c1a17, roughness: 0.9, metalness: 0.4 }),
        };
        this.mats.metal.map.repeat.set(6, 1);
        this.geo = {
            box: new THREE.BoxGeometry(1, 1, 1),
            cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
            cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
        };
        this.structures = [];
        this.compounds = [];
        this.radars = [];
        this.bodies = [];    // thrown vehicles
        this.topples = [];   // falling towers
        this.buildings = []; // cell buildings with pending collapses
        const sites = [
            { x: 180, z: -880, name: 'DEPO ALFA' },
            { x: -620, z: -700, name: 'PANGKALAN BRAVO' },
            { x: 720, z: -480, name: 'KILANG CHARLIE' },
            { x: -260, z: -1280, name: 'RADAR DELTA' },
            { x: 900, z: -1150, name: 'HANGAR ECHO' },
            { x: -1050, z: -260, name: 'GUDANG FOXTROT' },
        ];
        sites.forEach((s, i) => this._compound(s, i));
        // civilian villages next to two of the military sites: protected, never a target
        this._village({ x: 300, z: -760, name: 'DESA SUKAMAJU' });
        this._village({ x: 610, z: -330, name: 'DESA KARANGSARI' });
    }

    _village(site, half = 1, gap = 0.22) {
        const { x: cx, z: cz } = site;
        const comp = { ...site, structures: [], civilian: true };
        const rot = rand(0, Math.PI);
        const c = Math.cos(rot), sn = Math.sin(rot);
        const tints = [[1.0, 0.92, 0.78], [0.94, 0.97, 1.0], [0.9, 1.0, 0.86], [1.0, 0.86, 0.8], [1.0, 1.0, 0.92]];
        const ground = (x, z, w, d) => Math.min(gnd(x - w / 2, z - d / 2), gnd(x + w / 2, z - d / 2), gnd(x - w / 2, z + d / 2), gnd(x + w / 2, z + d / 2), gnd(x, z));
        for (let gx = -half; gx <= half; gx++) for (let gz = -half; gz <= half; gz++) {
            if (Math.random() < gap) continue;
            const lx = gx * 22 + rand(-3, 3), lz = gz * 20 + rand(-3, 3);
            const x = cx + lx * c - lz * sn, z = cz + lx * sn + lz * c;
            // a town centre gets taller blocks
            const core = half > 1 && Math.abs(gx) + Math.abs(gz) <= 1;
            const w = rand(8, 11) + (core ? 3 : 0), d = rand(7, 9) + (core ? 2 : 0), floors = core ? 3 : (Math.random() < 0.3 ? 2 : 1);
            const b = this._building(comp, x, ground(x, z, w + 2, d + 2) - 0.3, z, w, d, floors, rot + rand(-0.15, 0.15), tints[Math.floor(rand(0, tints.length))]);
            b.civilian = true;
            if (site.own) b.own = true;
            comp.structures.push(b);
        }
        this.terrain.paintDamage(cx, cz, 50 * (half > 1 ? 1.6 : 1), 0, 0.8, 0);
        this.compounds.push(comp);
        return comp;
    }

    // war mode: our own territory in the south (two towns and the air-defence base with its radar)
    buildOwn(cities, base) {
        const out = { cities: cities.map(c => this._village({ ...c, own: true }, 2, 0.12)), base: null, radar: null };
        const comp = { ...base, structures: [], own: true };
        const rot = 0.3;
        const ground = (x, z, w, d) => Math.min(gnd(x - w / 2, z - d / 2), gnd(x + w / 2, z - d / 2), gnd(x - w / 2, z + d / 2), gnd(x + w / 2, z + d / 2), gnd(x, z));
        for (const [lx, lz, w, d, f] of [[-30, -10, 16, 12, 2], [10, -24, 14, 10, 1], [26, 12, 18, 12, 2]]) {
            const x = base.x + lx, z = base.z + lz;
            const b = this._building(comp, x, ground(x, z, w + 2, d + 2) - 0.3, z, w, d, f, rot);
            b.own = true; comp.structures.push(b);
        }
        const rx = base.x - 4, rz = base.z + 34;
        const radar = this._radar(comp, rx, ground(rx, rz, 4, 4), rz);
        radar.own = true; comp.structures.push(radar);
        this.terrain.paintDamage(base.x, base.z, 70, 0, 1.2, 0);
        this.compounds.push(comp);
        out.base = comp; out.radar = radar;
        return out;
    }

    _add(obj, type, opts = {}) {
        obj.traverse(o => { if (o.isMesh) { o.castShadow = this.shadows; o.receiveShadow = this.shadows; } });
        this.scene.add(obj);
        obj.updateMatrixWorld(true);
        const box = opts.box || new THREE.Box3().setFromObject(obj);
        const s = { mesh: obj, type, box, alive: true, hp: 1, center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()), fuel: !!opts.fuel, mat: opts.debrisMat || 'concrete', compound: opts.compound, damaged: false };
        this.structures.push(s);
        return s;
    }

    _mesh(geo, mat, parent, x, y, z, sx, sy, sz, ry = 0) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = ry;
        m.castShadow = this.shadows; m.receiveShadow = this.shadows;
        parent.add(m);
        return m;
    }

    // ---------------------------------------------------------------- construction
    _compound(site, idx) {
        const { x: cx, z: cz } = site;
        const comp = { ...site, structures: [] };
        const rot = rand(0, Math.PI);
        const place = (lx, lz) => { const c = Math.cos(rot), s = Math.sin(rot); return [cx + lx * c - lz * s, cz + lx * s + lz * c]; };
        const ground = (x, z, w, d) => Math.min(gnd(x - w / 2, z - d / 2), gnd(x + w / 2, z - d / 2), gnd(x - w / 2, z + d / 2), gnd(x + w / 2, z + d / 2), gnd(x, z));
        const kind = idx % 3;
        // buildings, laid out on a loose grid so they don't overlap
        const nB = 3 + (idx % 3);
        const slots = [[-42, -30], [0, -34], [42, -28], [-38, 18], [4, 14], [44, 20]].sort(() => Math.random() - 0.5);
        for (let i = 0; i < nB; i++) {
            const w = rand(12, 22), d = rand(10, 15), floors = [1, 2, 3, 4][Math.floor(rand(0, 4))];
            const [x, z] = place(slots[i][0] + rand(-4, 4), slots[i][1] + rand(-4, 4));
            const y0 = ground(x, z, w + 2, d + 2) - 0.3;
            comp.structures.push(this._building(comp, x, y0, z, w, d, floors, rot));
        }
        if (kind === 1 || idx === 4) {
            const [x, z] = place(rand(-20, 20), rand(60, 80));
            comp.structures.push(this._hangar(comp, x, ground(x, z, 22, 34) - 0.2, z, rot));
        }
        if (kind !== 1 || idx === 2) {
            const n = 2 + (idx % 3);
            for (let i = 0; i < n; i++) {
                const r = rand(3.5, 6), h = rand(6, 9);
                const [x, z] = place(-80 + i * 15, rand(-78, -64));
                comp.structures.push(this._tank(comp, x, ground(x, z, r * 2, r * 2), z, r, h));
            }
        }
        if (kind === 2 || idx === 3) {
            const [x, z] = place(rand(66, 84), rand(-10, 10));
            comp.structures.push(this._radar(comp, x, ground(x, z, 4, 4), z));
        }
        for (let i = 0; i < 3 + idx % 3; i++) {
            const [x, z] = place(rand(-40, 40), rand(-14, 14) + 52 * (i % 2 ? 1 : -1) + (i % 2 ? 0 : -6));
            comp.structures.push(this._vehicle(comp, x, z, rot + rand(-0.3, 0.3)));
        }
        this.terrain.paintDamage(cx, cz, 70, 0, 1.2, 0);
        this.compounds.push(comp);
    }

    _building(comp, x, y0, z, w, d, floors, rot, tint = null) {
        const nx = clamp(Math.round(w / 4.5), 2, 5), nz = clamp(Math.round(d / 4.5), 2, 4), ny = floors;
        const h = ny * FLOOR_H + 0.3;
        const grp = new THREE.Group(); grp.position.set(x, y0, z); grp.rotation.y = rot;
        const n = nx * ny * nz;
        const B = {
            nx, ny, nz, cw: w / nx, ch: h / ny, cd: d / nz, w, d, h,
            cells: new Uint8Array(n).fill(1), dmg: new Float32Array(n), win: new Float32Array(n).fill(1),
            pend: [], details: [], dirty: true, fallen: 0, rubble: null, s: null, grp, tint: tint || [1, 1, 1],
        };
        B.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mats.building);
        B.mesh.castShadow = this.shadows; B.mesh.receiveShadow = this.shadows;
        grp.add(B.mesh);
        this._rebuild(B);
        this._roofDetails(B);
        const s = this._add(grp, 'building', { compound: comp });
        s.B = B; B.s = s;
        this.buildings.push(B);
        return s;
    }

    idx(B, ix, iy, iz) { return ix + B.nx * (iz + B.nz * iy); }
    alive(B, ix, iy, iz) { return ix >= 0 && iy >= 0 && iz >= 0 && ix < B.nx && iy < B.ny && iz < B.nz && B.cells[this.idx(B, ix, iy, iz)] === 1; }
    cellCenter(B, ix, iy, iz, out) { return out.set(-B.w / 2 + (ix + 0.5) * B.cw, (iy + 0.5) * B.ch, -B.d / 2 + (iz + 0.5) * B.cd); }

    // Mesh only the visible faces of live cells; faces that border a destroyed cell show
    // the building's interior (aInt = 1).
    _rebuild(B) {
        const pos = [], nor = [], col = [], aInt = [], aWin = [], index = [];
        const c = new THREE.Vector3();
        for (let iy = 0; iy < B.ny; iy++) for (let iz = 0; iz < B.nz; iz++) for (let ix = 0; ix < B.nx; ix++) {
            const i = this.idx(B, ix, iy, iz);
            if (!B.cells[i]) continue;
            this.cellCenter(B, ix, iy, iz, c);
            const char = 1 - 0.78 * Math.min(1, B.dmg[i]);
            for (const F of FACES) {
                const jx = ix + F.o[0], jy = iy + F.o[1], jz = iz + F.o[2];
                if (this.alive(B, jx, jy, jz)) continue;
                if (F.o[1] === -1 && iy === 0) continue; // foundation face
                const inBounds = jx >= 0 && jy >= 0 && jz >= 0 && jx < B.nx && jy < B.ny && jz < B.nz;
                const interior = inBounds ? 1 : 0;
                const base = pos.length / 3;
                for (const k of F.c) {
                    pos.push(c.x + k[0] * B.cw, c.y + k[1] * B.ch, c.z + k[2] * B.cd);
                    nor.push(F.n[0], F.n[1], F.n[2]);
                    // soot is darker towards the top of a damaged cell
                    const ck = char * (k[1] > 0 ? 0.85 + 0.15 * char : 1);
                    col.push(ck * B.tint[0], ck * B.tint[1], ck * B.tint[2]);
                    aInt.push(interior); aWin.push(B.win[i]);
                }
                index.push(base, base + 1, base + 2, base, base + 2, base + 3);
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute('aInt', new THREE.Float32BufferAttribute(aInt, 1));
        g.setAttribute('aWin', new THREE.Float32BufferAttribute(aWin, 1));
        g.setIndex(index);
        g.computeBoundingSphere();
        B.mesh.geometry.dispose();
        B.mesh.geometry = g;
        for (const dt of B.details) dt.obj.visible = B.cells[dt.cell] === 1;
        B.dirty = false;
    }

    _roofDetails(B) {
        const M = this.mats, G = this.geo, top = B.ny - 1, roofY = B.h;
        const add = (obj, ix, iz, debris = 'metal') => { B.grp.add(obj); B.details.push({ obj, cell: this.idx(B, ix, top, iz), debris }); return obj; };
        // parapet along the outer edges of each top cell
        for (let ix = 0; ix < B.nx; ix++) for (let iz = 0; iz < B.nz; iz++) {
            const c = this.cellCenter(B, ix, top, iz, _v);
            const edges = [];
            if (ix === 0) edges.push([c.x - B.cw / 2 + 0.12, c.z, 0.25, B.cd]);
            if (ix === B.nx - 1) edges.push([c.x + B.cw / 2 - 0.12, c.z, 0.25, B.cd]);
            if (iz === 0) edges.push([c.x, c.z - B.cd / 2 + 0.12, B.cw, 0.25]);
            if (iz === B.nz - 1) edges.push([c.x, c.z + B.cd / 2 - 0.12, B.cw, 0.25]);
            for (const [px, pz, sx, sz] of edges) {
                const m = new THREE.Mesh(G.box, M.building); m.position.set(px, roofY + 0.45, pz); m.scale.set(sx, 0.9, sz);
                m.geometry = G.box; add(m, ix, iz, 'concrete');
            }
        }
        // the shared box geometry lacks the custom attributes: give parapets their own material
        const parapetMat = new THREE.MeshStandardMaterial({ color: 0x9a9488, roughness: 0.95, map: TEX.groundDiff });
        for (const d of B.details) d.obj.material = parapetMat;
        if (!this.detail && B.ny < 3) return;
        const pick = () => [Math.floor(rand(0, B.nx)), Math.floor(rand(0, B.nz))];
        // AC units with fan grilles
        for (let i = 0; i < 1 + Math.floor(rand(0, 3)); i++) {
            const [ix, iz] = pick(); const c = this.cellCenter(B, ix, top, iz, _v);
            const g = new THREE.Group(); g.position.set(c.x + rand(-1, 1), roofY, c.z + rand(-1, 1)); g.rotation.y = rand(0, 3) | 0;
            this._mesh(G.box, M.steel, g, 0, 0.55, 0, 1.8, 1.1, 1.2);
            this._mesh(G.cyl, M.dark, g, 0, 1.12, 0, 0.42, 0.06, 0.42);
            add(g, ix, iz);
        }
        // water tank on legs
        if (Math.random() < 0.7) {
            const [ix, iz] = pick(); const c = this.cellCenter(B, ix, top, iz, _v);
            const g = new THREE.Group(); g.position.set(c.x, roofY, c.z);
            for (const [lx, lz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) this._mesh(G.box, M.dark, g, lx, 0.65, lz, 0.12, 1.3, 0.12);
            this._mesh(G.cyl, M.tank, g, 0, 2.1, 0, 1.15, 1.6, 1.15);
            this._mesh(G.cyl, M.dark, g, 0, 2.95, 0, 1.2, 0.08, 1.2);
            add(g, ix, iz);
        }
        // stair / lift housing
        if (B.ny >= 2) {
            const [ix, iz] = pick(); const c = this.cellCenter(B, ix, top, iz, _v);
            const g = new THREE.Group(); g.position.set(c.x, roofY, c.z);
            const hm = new THREE.Mesh(G.box, parapetMat); hm.position.y = 1.3; hm.scale.set(Math.min(3, B.cw * 0.7), 2.6, Math.min(3, B.cd * 0.7)); g.add(hm);
            this._mesh(G.box, M.dark, g, 0, 1.05, Math.min(1.5, B.cd * 0.35) + 0.02, 0.9, 2.0, 0.06);
            add(g, ix, iz, 'concrete');
        }
        // antenna mast with a warning light
        if (Math.random() < 0.6) {
            const [ix, iz] = pick(); const c = this.cellCenter(B, ix, top, iz, _v);
            const g = new THREE.Group(); g.position.set(c.x + rand(-1, 1), roofY, c.z + rand(-1, 1));
            this._mesh(G.cyl6, M.steel, g, 0, 3.2, 0, 0.07, 6.4, 0.07);
            for (const y of [3.5, 5.2]) this._mesh(G.box, M.steel, g, 0, y, 0, 1.4, 0.05, 0.05);
            this._mesh(G.box, M.red, g, 0, 6.5, 0, 0.18, 0.18, 0.18);
            add(g, ix, iz);
        }
        // ground-floor door with canopy on the front face
        const ixd = Math.floor(B.nx / 2);
        const door = new THREE.Group(); door.position.set(this.cellCenter(B, ixd, 0, 0, _v).x, 0, -B.d / 2);
        this._mesh(G.box, M.glass, door, 0, 1.5, -0.04, 2.2, 2.4, 0.1);
        this._mesh(G.box, M.dark, door, 0, 2.95, -0.7, 3.0, 0.15, 1.4);
        B.grp.add(door); B.details.push({ obj: door, cell: this.idx(B, ixd, 0, 0), debris: 'metal' });
    }

    _hangar(comp, x, y, z, rot) {
        const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = rot;
        const R = 11, L = 34, N = 6, sl = L / N;
        const shell = new THREE.CylinderGeometry(R, R, sl, 24, 1, true, -Math.PI / 2, Math.PI); shell.rotateX(Math.PI / 2);
        const rib = new THREE.TorusGeometry(R + 0.05, 0.12, 6, 24, Math.PI); rib.rotateZ(0);
        const segs = [];
        for (let i = 0; i < N; i++) {
            const sg = new THREE.Group(); sg.position.z = -L / 2 + (i + 0.5) * sl;
            const m = new THREE.Mesh(shell, this.mats.metal); sg.add(m);
            const r = new THREE.Mesh(rib, this.mats.dark); r.position.z = -sl / 2; sg.add(r);
            grp.add(sg); segs.push({ g: sg, alive: true, dmg: 0, mat: null });
        }
        // end walls: front with a big sliding door, back plain
        const wallGeo = new THREE.CircleGeometry(R, 24, 0, Math.PI);
        const back = new THREE.Mesh(wallGeo, this.mats.metal); back.position.z = -L / 2; back.rotation.y = Math.PI; grp.add(back);
        const front = new THREE.Group(); front.position.z = L / 2;
        const fw = new THREE.Mesh(wallGeo, this.mats.metal); front.add(fw);
        this._mesh(this.geo.box, this.mats.dark, front, 0, 3.5, 0.08, 12, 7, 0.15);
        grp.add(front);
        const s = this._add(grp, 'hangar', { debrisMat: 'metal', compound: comp });
        s.H = { segs, back, front, sl, R, L };
        return s;
    }

    _tank(comp, x, y, z, r, h) {
        const grp = new THREE.Group(); grp.position.set(x, y, z);
        this._mesh(new THREE.CylinderGeometry(r, r, h, 28), this.mats.tank, grp, 0, h / 2, 0, 1, 1, 1);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 8, 0, Math.PI * 2, 0, 0.35), this.mats.tank);
        cap.position.y = h - r * Math.cos(0.35); grp.add(cap);
        // stiffening rings, ladder, inlet pipe, bund wall
        for (const yy of [h * 0.33, h * 0.66]) this._mesh(this.geo.cyl, this.mats.steel, grp, 0, yy, 0, r + 0.04, 0.12, r + 0.04);
        this._mesh(this.geo.box, this.mats.dark, grp, r + 0.25, h / 2 + 0.3, 0, 0.08, h + 0.6, 0.55);
        this._mesh(this.geo.cyl, this.mats.steel, grp, 0, 0.6, r + 1.2, 0.18, 1.2, 0.18);
        this._mesh(this.geo.box, this.mats.steel, grp, 0, 0.35, r + 2.0, 0.3, 0.3, 1.8);
        const s = this._add(grp, 'tank', { fuel: true, debrisMat: 'metal', compound: comp });
        s.T = { r, h };
        return s;
    }

    _radar(comp, x, y, z) {
        const grp = new THREE.Group(); grp.position.set(x, y, z);
        const M = this.mats;
        const leg = new THREE.CylinderGeometry(0.12, 0.18, 16, 6);
        for (let i = 0; i < 4; i++) { const l = new THREE.Mesh(leg, M.dark); const a = i * Math.PI / 2 + Math.PI / 4; l.position.set(Math.cos(a) * 1.6, 8, Math.sin(a) * 1.6); l.rotation.set(Math.sin(a) * 0.1, 0, -Math.cos(a) * 0.1); grp.add(l); }
        for (let k = 1; k < 5; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(3.4 - k * 0.3, 0.12, 3.4 - k * 0.3), M.dark); b.position.y = k * 3.3; grp.add(b); }
        // diagonal bracing
        for (let k = 0; k < 4; k++) for (let sgn = -1; sgn <= 1; sgn += 2) {
            const b = new THREE.Mesh(this.geo.box, M.dark); b.scale.set(0.06, 4.2, 0.06);
            b.position.set(sgn * 1.45, k * 3.3 + 1.9, 0); b.rotation.z = sgn * 0.7; grp.add(b);
        }
        const head = new THREE.Group(); head.position.y = 16.5;
        const dish = new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 10, 0, Math.PI * 2, 0, 0.7), M.dish);
        dish.rotation.x = -Math.PI / 2 + 0.35; dish.position.z = -1; head.add(dish);
        head.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.6), M.dark));
        this._mesh(this.geo.cyl6, M.steel, head, 0, 0, -3.2, 0.05, 0.05, 0.05).scale.set(0.05, 2.6, 0.05);
        grp.add(head);
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), M.red);
        light.position.y = 18.3; grp.add(light);
        // equipment shelter at the foot
        this._mesh(this.geo.box, M.olive, grp, 4.2, 1.3, 0, 3.2, 2.6, 2.4);
        const s = this._add(grp, 'radar', { debrisMat: 'metal', compound: comp });
        this.radars.push({ head, s });
        return s;
    }

    _vehicle(comp, x, z, ry) {
        const grp = new THREE.Group();
        const M = this.mats, G = this.geo;
        this._mesh(G.box, M.olive, grp, -0.8, 1.7, 0, 5.5, 2.2, 2.3);
        this._mesh(G.box, M.olive, grp, 2.8, 1.5, 0, 1.8, 1.8, 2.3);
        this._mesh(G.box, M.glass, grp, 3.71, 1.85, 0, 0.04, 0.7, 2.0);
        this._mesh(G.box, M.dark, grp, -0.8, 0.62, 0, 7.2, 0.25, 1.6);
        for (const wx of [-2.5, 0.2, 2.8]) for (const wz of [-1.1, 1.1]) { const w = this._mesh(G.cyl, M.dark, grp, wx, 0.5, wz, 0.5, 0.35, 0.5); w.rotation.x = Math.PI / 2; }
        grp.position.set(x, gnd(x, z), z); grp.rotation.y = ry;
        return this._add(grp, 'vehicle', { debrisMat: 'metal', compound: comp });
    }

    // ---------------------------------------------------------------- hit testing
    // Swept test: did the missile's nose travel through a structure between two physics
    // sub-steps (segment a→b), or is its body (base) already inside one? Buildings are
    // tested against their live cells, so a warhead can fly into a gap blown in a ruin.
    hitTest(a, b, base) {
        _seg.subVectors(b, a);
        const len = _seg.length();
        let best = null, bestT = Infinity;
        if (len > 1e-6) _ray.set(a, _seg.clone().divideScalar(len));
        for (const s of this.structures) {
            if (!s.alive && !s.B) continue;
            let tt = Infinity, point = null;
            if (len > 1e-6 && _ray.intersectBox(s.box, _hp)) { const d = a.distanceTo(_hp); if (d <= len) { tt = d; point = _hp.clone(); } }
            if (!point && (s.box.containsPoint(b) || (base && s.box.containsPoint(base)))) { tt = len; point = b.clone(); s.box.clampPoint(point, point); }
            if (!point) continue;
            if (s.B) {
                // march through the box checking the cell grid
                const p = this._cellHit(s.B, a, b);
                if (!p) continue;
                point = p; tt = a.distanceTo(p);
            } else if (!s.alive) continue;
            if (tt < bestT) { bestT = tt; best = { point, structure: s }; }
        }
        return best;
    }

    _cellAt(B, wp) {
        B.grp.updateMatrixWorld();
        _inv.copy(B.grp.matrixWorld).invert();
        const l = _u.copy(wp).applyMatrix4(_inv);
        const ix = Math.floor((l.x + B.w / 2) / B.cw), iy = Math.floor(l.y / B.ch), iz = Math.floor((l.z + B.d / 2) / B.cd);
        return this.alive(B, ix, iy, iz) ? this.idx(B, ix, iy, iz) : -1;
    }

    _cellHit(B, a, b) {
        const len = a.distanceTo(b);
        const steps = Math.max(2, Math.ceil(len / 0.5));
        // start a little before a: the nose may already be inside
        for (let i = 0; i <= steps; i++) {
            const p = _w.copy(a).lerp(b, i / steps);
            if (this._cellAt(B, p) >= 0) return p.clone();
        }
        return null;
    }

    nearest(x, z, maxD = 60, filter = null) {
        let best = null, bd = maxD;
        for (const c of this.compounds) for (const s of c.structures) {
            if (!s.alive || (filter && !filter(s))) continue;
            const d = Math.hypot(s.center.x - x, s.center.z - z);
            if (d < bd) { bd = d; best = s; }
        }
        return best;
    }

    // ---------------------------------------------------------------- damage
    // W in kg TNT-equivalent
    // filter (optional): only these structures (the nuclear damage wave applies the blast to each
    // structure as the shock front reaches it)
    applyBlast(p, W, direct, filter) {
        const destroyed = [];
        // beyond ~2 kPa (Z ≈ 60) nothing structural happens
        const reach = Math.max(400, 60 * Math.cbrt(W));
        for (const s of this.structures) {
            if (!s.alive && !s.B) continue;
            if (filter && !filter(s)) continue;
            const d = direct && direct.structure === s ? 0 : s.box.distanceToPoint(p);
            if (d > reach) continue;
            // structural response to the pulse: a long positive phase (large yield) loads a
            // structure quasi-statically and needs far less peak pressure than a short impulsive
            // one; long waves also wrap around a building, so its walls shield each other less
            const Z = Math.max(0.5, d) / Math.cbrt(W);
            const td = 0.0012 * Math.cbrt(W) * Math.sqrt(Math.max(0.5, Z));
            this.loadK = dlf(td) / DLF_REF;
            this.shieldBase = 0.42 + 0.5 * clamp((343 * td - 6) / 60, 0, 1);
            const ps = overpressure(Math.max(0.5, d), W) * this.loadK;
            let killed = false;
            if (s.type === 'building') killed = this._blastBuilding(s, p, W, direct && direct.structure === s);
            else if (s.type === 'hangar') killed = this._blastHangar(s, p, W);
            else if (!s.alive) continue;
            else if (ps > STRENGTH[s.type]) { this.destroy(s, p, ps); killed = true; }
            else if (ps > STRENGTH[s.type] * 0.45) this._damage(s, p, ps);
            if (killed) destroyed.push(s);
        }
        return destroyed;
    }

    _blastBuilding(s, p, W, direct) {
        const B = s.B;
        B.grp.updateMatrixWorld();
        const c = new THREE.Vector3();
        let changed = false, killedNow = 0;
        const hitCell = direct ? this._cellAt(B, p) : -1;
        _inv.copy(B.grp.matrixWorld).invert();
        const pl = new THREE.Vector3().copy(p).applyMatrix4(_inv);
        const cl = new THREE.Vector3();
        // blast shadowing: every intact cell between the burst and a cell soaks up part of the
        // wave (walls and slabs reflect/absorb it), so the far side of a building can survive
        const snap = B.cells.slice();
        for (let iy = 0; iy < B.ny; iy++) for (let iz = 0; iz < B.nz; iz++) for (let ix = 0; ix < B.nx; ix++) {
            const i = this.idx(B, ix, iy, iz);
            if (!B.cells[i]) continue;
            this.cellCenter(B, ix, iy, iz, c).applyMatrix4(B.grp.matrixWorld);
            cl.copy(c).applyMatrix4(_inv);
            const d = Math.max(0.5, c.distanceTo(p) - Math.min(B.cw, B.cd) * 0.45);
            const ps = overpressure(d, W) * (this.loadK || 1) * Math.pow(this.shieldBase || 0.42, this._shielding(B, snap, pl, cl, i, hitCell));
            if (ps > 3 && B.win[i] > 0) { B.win[i] = 0; changed = true; if (ps < 40 && Math.random() < 0.25) this._glass(c, p); }
            if (i === hitCell || ps > STRENGTH.cell) {
                this._killCell(B, ix, iy, iz, p, ps, false);
                killedNow++; changed = true;
            } else if (ps > STRENGTH.cell * 0.3) {
                B.dmg[i] = Math.min(1, B.dmg[i] + ps / STRENGTH.cell * 0.8); changed = true;
                if (ps > STRENGTH.cell * 0.6 && Math.random() < 0.15) this.fx.addFire(c.clone().setY(c.y - B.ch * 0.4), Math.min(B.cw, B.cd) * 0.35, rand(15, 40), 0.6);
            }
        }
        if (changed) { s.damaged = true; B.dirty = true; }
        if (killedNow) this._scheduleCollapse(B);
        return this._checkBuildingDead(s);
    }

    // number of intact cells crossed between a local point and a cell centre
    _shielding(B, cells, a, b, self, hit) {
        const len = a.distanceTo(b);
        const step = Math.min(B.cw, B.ch, B.cd) * 0.5;
        const n = Math.ceil(len / step);
        let last = -1, count = 0;
        for (let k = 1; k < n; k++) {
            const t = k / n;
            const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
            const ix = Math.floor((x + B.w / 2) / B.cw), iy = Math.floor(y / B.ch), iz = Math.floor((z + B.d / 2) / B.cd);
            if (ix < 0 || iy < 0 || iz < 0 || ix >= B.nx || iy >= B.ny || iz >= B.nz) continue;
            const j = this.idx(B, ix, iy, iz);
            if (j === last || j === self || j === hit || !cells[j]) continue;
            last = j; count++;
        }
        return count;
    }

    _glass(c, p) {
        // windows blown in: a glitter of tumbling shards
        const away = _u.copy(c).sub(p).normalize();
        for (let i = 0; i < 5; i++) FX.spark.emit({ x: c.x, y: c.y, z: c.z, vx: away.x * rand(4, 12) + rand(-2, 2), vy: rand(0, 4), vz: away.z * rand(4, 12) + rand(-2, 2), size: 0.12, size1: 0.08, life: rand(0.6, 1.4), heat: 0.15, cool: 0.5, r: 1, g: 1, b: 1, a: 0.8, drag: 0.6, grav: 9.8, wind: 0 });
    }

    // remove a cell: blown out (blast) or falling (collapse)
    _killCell(B, ix, iy, iz, p, ps, falling) {
        const i = this.idx(B, ix, iy, iz);
        if (!B.cells[i]) return;
        B.cells[i] = 0; B.fallen++; B.dirty = true;
        const c = this.cellCenter(B, ix, iy, iz, new THREE.Vector3()).applyMatrix4(B.grp.matrixWorld);
        const pool = this.debris.concrete;
        const n = falling ? 3 : 4;
        const vel = new THREE.Vector3(), scl = new THREE.Vector3(), pos = new THREE.Vector3();
        for (let k = 0; k < n; k++) {
            pos.set(c.x + rand(-0.4, 0.4) * B.cw, c.y + rand(-0.4, 0.4) * B.ch, c.z + rand(-0.4, 0.4) * B.cd);
            if (falling) vel.set(rand(-2, 2), rand(-3, 0), rand(-2, 2));
            else {
                const away = vel.copy(pos).sub(p); const dist = Math.max(2, away.length()); away.normalize();
                const imp = Math.min(60, 8 + Math.sqrt(ps) * 2.2) / (1 + dist * 0.03);
                vel.multiplyScalar(imp * rand(0.6, 1.2)); vel.y = Math.abs(vel.y) * 0.6 + rand(2, 8);
            }
            const k2 = rand(0.4, 0.75);
            scl.set(B.cw * k2 * rand(0.5, 0.9), B.ch * rand(0.12, 0.35), B.cd * k2 * rand(0.5, 0.9));
            pool.spawn(pos, vel, scl, !falling && Math.random() < 0.3 ? rand(1, 3) : 0, _col.setHSL(0, 0, rand(0.35, 0.75)));
        }
        // rebar / window frames
        if (Math.random() < 0.6) this.debris.metal.spawn(pos.copy(c), vel.set(rand(-6, 6), rand(2, 9), rand(-6, 6)), scl.set(rand(1, 2.4), 0.05, 0.05), 0);
        // pulverised concrete dust
        const nd = falling ? 3 : 2;
        for (let k = 0; k < nd; k++) FX.smoke.emit({
            x: c.x + rand(-1, 1) * B.cw * 0.5, y: falling ? c.y - B.ch * 0.4 : c.y, z: c.z + rand(-1, 1) * B.cd * 0.5,
            vx: rand(-4, 4), vy: falling ? rand(-1, 1) : rand(0, 3), vz: rand(-4, 4),
            size: 2.5, size1: rand(10, 16), grow: 0.6, life: rand(12, 22), a: 0.5, r: 0.66, g: 0.64, b: 0.6, drag: 1.2, buoy: 0.5, wind: 0.3, fadeIn: 0.1,
        });
        // details mounted on this cell fall with it
        for (const dt of B.details) if (dt.cell === i && dt.obj.visible) {
            dt.obj.visible = false;
            dt.obj.getWorldPosition(pos);
            (dt.debris === 'concrete' ? this.debris.concrete : this.debris.metal).spawn(pos, vel.set(rand(-5, 5), rand(1, 7), rand(-5, 5)), scl.set(rand(0.8, 1.6), rand(0.4, 0.9), rand(0.8, 1.4)), 0);
        }
        this._rubble(B);
    }

    // a cell stands if the one below stands, or if it can span from two supported neighbours
    _supported(B, ix, iy, iz) {
        if (iy === 0) return true;
        if (this.alive(B, ix, iy - 1, iz)) return true;
        let n = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (this.alive(B, ix + dx, iy, iz + dz) && this.alive(B, ix + dx, iy - 1, iz + dz)) n++;
        return n >= 2;
    }

    _scheduleCollapse(B) {
        for (let iy = 1; iy < B.ny; iy++) for (let iz = 0; iz < B.nz; iz++) for (let ix = 0; ix < B.nx; ix++) {
            const i = this.idx(B, ix, iy, iz);
            if (!B.cells[i] || B.pend.some(q => q.i === i)) continue;
            if (!this._supported(B, ix, iy, iz)) B.pend.push({ i, ix, iy, iz, t: 0.25 + rand(0, 0.35) + (iy - 1) * 0.12 });
        }
    }

    _checkBuildingDead(s) {
        const B = s.B;
        let live = 0; for (let i = 0; i < B.cells.length; i++) live += B.cells[i];
        const frac = live / B.cells.length;
        if (s.alive && frac < 0.45) {
            s.alive = false;
            this.terrain.paintDamage(s.center.x, s.center.z, Math.max(s.size.x, s.size.z) * 0.7, 0.8, 0.6, 0.6);
            for (let i = 0; i < 2; i++) this.fx.addFire(new THREE.Vector3(s.center.x + rand(-0.3, 0.3) * s.size.x, s.box.min.y + 0.6, s.center.z + rand(-0.3, 0.3) * s.size.z), Math.max(s.size.x, s.size.z) * 0.25, rand(30, 70), 0.9);
            return true;
        }
        return false;
    }

    _rubble(B) {
        // a debris mound that grows with every fallen cell
        if (!B.rubble) {
            const g = new THREE.IcosahedronGeometry(1, 2);
            const pp = g.attributes.position;
            for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); pp.setY(i, Math.max(-0.2, y) * (0.6 + Math.random() * 0.5)); pp.setX(i, pp.getX(i) * (0.85 + Math.random() * 0.3)); pp.setZ(i, pp.getZ(i) * (0.85 + Math.random() * 0.3)); }
            g.computeVertexNormals();
            B.rubble = new THREE.Mesh(g, this.mats.rubble);
            B.rubble.receiveShadow = this.shadows; B.rubble.castShadow = this.shadows;
            B.rubble.position.copy(B.grp.position); B.rubble.position.y += 0.2; B.rubble.rotation.y = B.grp.rotation.y;
            this.scene.add(B.rubble);
        }
        const f = B.fallen / B.cells.length;
        const k = Math.sqrt(f);
        B.rubble.scale.set(B.w * (0.35 + 0.3 * k), Math.max(0.4, Math.min(5, B.h * 0.3 * k)), B.d * (0.35 + 0.3 * k));
    }

    _blastHangar(s, p, W) {
        const H = s.H;
        let killed = 0, live = 0;
        s.mesh.updateMatrixWorld(true);
        const c = new THREE.Vector3();
        for (const sg of H.segs) {
            if (!sg.alive) continue;
            sg.g.getWorldPosition(c); c.y += H.R * 0.5;
            const ps = overpressure(Math.max(0.5, c.distanceTo(p) - H.R * 0.6), W) * (this.loadK || 1);
            if (ps > STRENGTH.hangar) {
                sg.alive = false; sg.g.visible = false; killed++;
                const away = new THREE.Vector3(), scl = new THREE.Vector3(), pos = new THREE.Vector3();
                for (let k = 0; k < 6; k++) {
                    const a = rand(0, Math.PI);
                    pos.set(Math.cos(a) * H.R, Math.sin(a) * H.R, 0).applyMatrix4(sg.g.matrixWorld);
                    away.copy(pos).sub(p).normalize().multiplyScalar(rand(10, 30)); away.y = Math.abs(away.y) + rand(4, 12);
                    this.debris.metal.spawn(pos, away, scl.set(rand(2, 4), 0.06, rand(1.5, 3)), Math.random() < 0.3 ? 2 : 0);
                }
                FX.smoke.emit({ x: c.x, y: c.y, z: c.z, vx: 0, vy: 2, vz: 0, size: 4, size1: 16, life: 14, a: 0.4, r: 0.5, g: 0.48, b: 0.45, drag: 1, buoy: 0.8, wind: 0.3 });
            } else if (ps > STRENGTH.hangar * 0.35 && !sg.mat) {
                sg.mat = this.mats.metal.clone(); sg.mat.color.multiplyScalar(0.5);
                sg.g.children[0].material = sg.mat; s.damaged = true;
            }
            if (sg.alive) live++;
        }
        if (killed) {
            if (!H.segs[0].alive) H.front.visible = false;
            if (!H.segs[H.segs.length - 1].alive) H.back.visible = false;
            this.fx.addFire(s.center.clone().setY(s.box.min.y + 0.5), 4, rand(20, 50), 0.8);
            s.damaged = true;
        }
        if (s.alive && live <= H.segs.length * 0.4) {
            s.alive = false;
            this.terrain.paintDamage(s.center.x, s.center.z, 20, 0.9, 0.5, 0.7);
            return true;
        }
        return false;
    }

    _damage(s, p, ps) {
        if (s.damaged) return;
        s.damaged = true;
        s.mesh.traverse((o) => {
            if (o.isMesh && o.material !== this.mats.red) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.55); }
        });
        const away = s.center.clone().sub(p).setY(0).normalize();
        if (s.type === 'vehicle') {
            // shoved sideways and rocked
            s.mesh.position.addScaledVector(away, Math.min(2.5, ps / 20));
            s.mesh.rotation.z += rand(-0.08, 0.08);
            this.fx.addFire(s.center.clone(), 1.2, rand(8, 20), 0.5);
        } else {
            s.mesh.rotation.x += away.z * 0.03; s.mesh.rotation.z -= away.x * 0.03;
            this.fx.addFire(s.center.clone().setY(s.box.max.y - 0.5), Math.max(s.size.x, s.size.z) * 0.25, rand(10, 25), 0.6);
        }
    }

    destroy(s, p, ps) {
        s.alive = false;
        const sz = s.size;
        const away = s.center.clone().sub(p); away.y = 0;
        const dist = Math.max(1, away.length()); away.normalize();
        if (s.type === 'vehicle') {
            // thrown: a tumbling rigid body that comes to rest burning
            const imp = Math.min(26, 4 + ps * 0.12) / Math.sqrt(1 + dist * 0.05);
            s.mesh.traverse(o => { if (o.isMesh && o.material !== this.mats.glass) o.material = this.mats.wreck; });
            this.bodies.push({ s, vel: new THREE.Vector3(away.x * imp, imp * rand(0.5, 0.9), away.z * imp), w: new THREE.Vector3(rand(-3, 3), rand(-2, 2), rand(-3, 3)), rest: 0 });
            this.fx.secondary(s.center.clone(), rand(0.05, 0.3), 0.5, 'vehicle');
            return;
        }
        if (s.type === 'radar') {
            // topple away from the blast around the base
            const axis = new THREE.Vector3(away.z, 0, -away.x).normalize();
            const pivot = new THREE.Group(); pivot.position.copy(s.mesh.position);
            this.scene.add(pivot); pivot.attach(s.mesh);
            this.topples.push({ s, pivot, axis, ang: 0.02, w: 0.15 + ps * 0.004, done: false });
            for (let i = 0; i < 6; i++) this.debris.metal.spawn(s.center.clone(), new THREE.Vector3(rand(-8, 8), rand(3, 10), rand(-8, 8)), new THREE.Vector3(rand(0.6, 1.4), 0.08, 0.08), 0);
            return;
        }
        // fuel tank: shell fragments rocket out, a crumpled stump and a burning pool remain
        this.scene.remove(s.mesh);
        const pos = new THREE.Vector3(), vel = new THREE.Vector3(), scl = new THREE.Vector3();
        for (let i = 0; i < 10; i++) {
            const a = rand(0, Math.PI * 2);
            pos.set(s.center.x + Math.cos(a) * sz.x * 0.4, s.box.min.y + rand(0.2, 0.9) * sz.y, s.center.z + Math.sin(a) * sz.z * 0.4);
            vel.set(Math.cos(a) * rand(10, 30), rand(10, 36), Math.sin(a) * rand(10, 30));
            this.debris.metal.spawn(pos, vel, scl.set(rand(1.5, 3.2), 0.07, rand(1.2, 2.6)), Math.random() < 0.5 ? rand(2, 4) : 0);
        }
        const stump = new THREE.Mesh(new THREE.CylinderGeometry(s.T.r * 1.02, s.T.r * 1.08, 1.4, 20, 1, true), this.mats.wreck);
        stump.position.set(s.center.x, s.box.min.y + 0.7, s.center.z); this.scene.add(stump);
        this.terrain.paintDamage(s.center.x, s.center.z, Math.max(sz.x, sz.z) * 1.6, 1, 0.4, 1);
        this.fx.addFire(new THREE.Vector3(s.center.x, s.box.min.y + 0.3, s.center.z), s.T.r * 1.3, rand(60, 110), 1.5);
        this.fx.secondary(s.center.clone(), rand(0.15, 0.6), 2.4, 'fuel');
    }

    // ---------------------------------------------------------------- simulation
    update(dt, t, night) {
        this.mats.building.userData.uWin.value = night;
        for (const r of this.radars) if (r.s.alive) r.head.rotation.y += dt * 0.8;
        // progressive collapse
        for (const B of this.buildings) {
            if (B.pend.length) {
                for (let i = B.pend.length - 1; i >= 0; i--) {
                    const q = B.pend[i];
                    q.t -= dt;
                    if (q.t > 0) continue;
                    B.pend.splice(i, 1);
                    if (B.cells[q.i] && !this._supported(B, q.ix, q.iy, q.iz)) {
                        this._killCell(B, q.ix, q.iy, q.iz, null, 0, true);
                        // the falling floor hammers the one below
                        if (q.iy > 1 && this.alive(B, q.ix, q.iy - 2, q.iz) && Math.random() < 0.3) this._killCell(B, q.ix, q.iy - 2, q.iz, null, 0, true);
                        this._scheduleCollapse(B);
                        this._checkBuildingDead(B.s);
                    }
                }
            }
            if (B.dirty) this._rebuild(B);
        }
        // thrown vehicles
        for (let i = this.bodies.length - 1; i >= 0; i--) {
            const b = this.bodies[i], m = b.s.mesh;
            b.vel.y -= CFG.GRAVITY * dt;
            m.position.addScaledVector(b.vel, dt);
            _q.setFromEuler(_e.set(b.w.x * dt, b.w.y * dt, b.w.z * dt)); m.quaternion.multiply(_q);
            const gy = gnd(m.position.x, m.position.z);
            if (m.position.y < gy + 0.6) {
                m.position.y = gy + 0.6;
                if (b.vel.y < -2) {
                    FX.smoke.emit({ x: m.position.x, y: gy + 0.5, z: m.position.z, size: 2, size1: 7, life: rand(3, 6), a: 0.45, r: 0.55, g: 0.48, b: 0.38, drag: 2, wind: 0.3 });
                    for (let k = 0; k < 6; k++) FX.spark.emit({ x: m.position.x, y: gy + 0.5, z: m.position.z, vx: rand(-6, 6), vy: rand(1, 6), vz: rand(-6, 6), size: 0.3, size1: 0.1, life: rand(0.3, 0.7), heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1, grav: 9.8, wind: 0 });
                }
                b.vel.y = -b.vel.y * 0.25; b.vel.x *= 0.6; b.vel.z *= 0.6; b.w.multiplyScalar(0.6);
                if (b.vel.lengthSq() < 0.5) {
                    // settle on its side or roof, whichever face is nearest the ground
                    this.bodies.splice(i, 1);
                    m.updateMatrixWorld(true);
                    const box = new THREE.Box3().setFromObject(m);
                    m.position.y += gy - box.min.y;
                    b.s.box.setFromObject(m); b.s.box.getCenter(b.s.center);
                    this.fx.addFire(b.s.center.clone().setY(gy + 0.5), 1.8, rand(30, 70), 1.0);
                    this.terrain.paintDamage(m.position.x, m.position.z, 5, 0.8, 0.3, 0.5);
                }
            }
        }
        // toppling towers: angular acceleration from gravity about the base
        for (let i = this.topples.length - 1; i >= 0; i--) {
            const T = this.topples[i];
            T.w += Math.sin(T.ang) * 1.1 * dt + 0.05 * dt;
            T.ang += T.w * dt;
            T.pivot.quaternion.setFromAxisAngle(T.axis, Math.min(T.ang, Math.PI / 2 - 0.08));
            if (T.ang >= Math.PI / 2 - 0.08) {
                this.topples.splice(i, 1);
                const tipDir = new THREE.Vector3(0, 1, 0).applyAxisAngle(T.axis, T.ang);
                const tip = T.pivot.position.clone().addScaledVector(tipDir, 14);
                for (let k = 0; k < 10; k++) FX.smoke.emit({ x: tip.x + rand(-6, 6), y: gnd(tip.x, tip.z) + 1, z: tip.z + rand(-6, 6), vx: rand(-5, 5), vy: rand(0.5, 2), vz: rand(-5, 5), size: 2.5, size1: rand(9, 14), life: rand(6, 12), a: 0.5, r: 0.6, g: 0.52, b: 0.4, drag: 1.6, wind: 0.3 });
                for (let k = 0; k < 8; k++) this.debris.metal.spawn(tip, new THREE.Vector3(rand(-10, 10), rand(2, 8), rand(-10, 10)), new THREE.Vector3(rand(0.6, 2), 0.1, rand(0.2, 0.6)), 0);
                this.fx.secondary(tip, 0.02, 0.25, 'vehicle');
                T.s.box.setFromObject(T.s.mesh); T.s.box.getCenter(T.s.center);
            }
        }
    }

    // military targets only; civilian losses are reported separately
    get stats() {
        let total = 0, destroyed = 0, civilian = 0, civilianLost = 0;
        for (const s of this.structures) {
            if (s.civilian) { civilian++; if (!s.alive) civilianLost++; }
            else { total++; if (!s.alive) destroyed++; }
        }
        return { total, destroyed, civilian, civilianLost };
    }
}
