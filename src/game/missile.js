import * as THREE from 'three';
import { CFG, gnd, windAt, airDensity, tempAt, addCoriolis, ENV, clamp, smoothstep, rand, lerp } from './config.js';
import { FX } from './particles.js';
import { TEX } from '../engine/assets.js';
import { MISSILE_TYPES } from './missileTypes.js';

// ---------------------------------------------------------------------------
// Model (metres). Local +Y is the nose direction, origin at the base of the airframe.
// A generic liquid-fuelled short-range ballistic missile (original design): engine bay
// with four clipped-delta fins and air rudders, graphite jet vanes in the nozzle exit,
// fuel and oxidiser tanks with joint rings, a cable raceway, an instrument section
// with access hatches, and a separable ablative re-entry vehicle.
// ---------------------------------------------------------------------------
// liquid round dimensions (the detailed builder below is written for these numbers)
const LIQ = MISSILE_TYPES.LIQ;
const M_R = LIQ.r;
const RV_Y = LIQ.rvY, RV_LEN = LIQ.rvLen;

function missileSkin() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 2048;
    const g = c.getContext('2d');
    const W = 1024, Hh = 2048;
    // olive-drab enamel with weathering
    g.fillStyle = '#5a5f44'; g.fillRect(0, 0, W, Hh);
    for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '18,18,8' : '125,125,98'},${Math.random() * 0.045})`;
        g.fillRect(Math.random() * W, Math.random() * Hh, 2 + Math.random() * 22, 1 + Math.random() * 60);
    }
    // vertical run-down streaks from rivet lines
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(30,28,18,${Math.random() * 0.08})`; g.fillRect(Math.random() * W, Math.random() * Hh, 1 + Math.random() * 2, 40 + Math.random() * 220); }
    // V maps body height: y 1.0 (bottom of texture) .. 7.6 (top). helper: body height → texture row
    const row = (h) => Hh * (1 - (h - 1.0) / 6.6);
    // panel joints: tank joints, hatches and longitudinal seams
    g.strokeStyle = 'rgba(12,12,6,0.6)'; g.lineWidth = 3;
    for (const h of [1.6, 2.6, 4.0, 5.4, 6.6, 7.35]) { g.beginPath(); g.moveTo(0, row(h)); g.lineTo(W, row(h)); g.stroke(); }
    g.lineWidth = 2;
    for (let x = 0; x < W; x += 256) { g.beginPath(); g.moveTo(x + 40, 0); g.lineTo(x + 40, Hh); g.stroke(); }
    // rivet rows along every joint
    g.fillStyle = 'rgba(200,200,170,0.25)';
    for (const h of [1.6, 2.6, 4.0, 5.4, 6.6, 7.35]) for (let x = 6; x < W; x += 14) { g.fillRect(x, row(h) - 7, 2, 2); g.fillRect(x, row(h) + 6, 2, 2); }
    // access hatches with fasteners (engine bay + instrument section)
    const hatch = (x, h, w, hh) => {
        const y = row(h);
        g.strokeStyle = 'rgba(10,10,5,0.75)'; g.lineWidth = 2.5; g.strokeRect(x, y, w, hh);
        g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x, y, w, hh);
        g.fillStyle = 'rgba(210,210,180,0.35)';
        for (let i = 0; i <= 4; i++) { g.fillRect(x + i * w / 4 - 1, y + 3, 3, 3); g.fillRect(x + i * w / 4 - 1, y + hh - 6, 3, 3); }
    };
    hatch(140, 2.3, 120, 70); hatch(660, 2.25, 90, 110); hatch(400, 7.25, 150, 60); hatch(820, 7.2, 70, 70);
    // roll-pattern quadrants (black/white) used by tracking cameras
    for (let q = 0; q < 4; q++) {
        g.fillStyle = q % 2 ? '#e8e6dc' : '#151510';
        g.fillRect(q * 256, row(1.55), 256, row(1.05) - row(1.55));
        g.fillStyle = q % 2 ? '#151510' : '#e8e6dc';
        g.fillRect(q * 256, row(7.55), 256, row(7.4) - row(7.55));
    }
    // stencils
    g.fillStyle = 'rgba(232,230,215,0.88)'; g.font = 'bold 54px monospace';
    g.save(); g.translate(600, row(3.2)); g.rotate(-Math.PI / 2); g.fillText('KB-07  ▲  1-2', 0, 0); g.restore();
    g.font = 'bold 26px monospace';
    g.fillText('OKSIDATOR', 150, row(6.1)); g.fillText('BAHAN BAKAR', 150, row(4.7));
    g.fillText('JANGAN INJAK', 700, row(3.3));
    g.fillStyle = '#b52a1c'; g.fillRect(80, row(6.4), 90, 22); g.fillRect(80, row(4.95), 90, 22);
    g.fillStyle = '#d8b02a'; for (let i = 0; i < 6; i++) g.fillRect(860 + i * 24, row(1.95), 12, 30);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
}

function rvSkin() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const g = c.getContext('2d');
    // carbon-phenolic heat shield: dark, mottled, with a lighter spin-reference stripe
    g.fillStyle = '#3a352e'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '10,9,8' : '95,88,76'},${Math.random() * 0.08})`; g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 6, 1 + Math.random() * 6); }
    g.fillStyle = 'rgba(205,198,180,0.75)'; g.fillRect(0, 0, 26, 512); g.fillRect(256, 0, 10, 512);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2;
    for (const y of [120, 300, 450]) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    g.fillStyle = 'rgba(220,214,195,0.8)'; g.font = 'bold 22px monospace'; g.fillText('RV-2', 120, 420);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}

let SHARED = null;
function shared() {
    if (SHARED) return SHARED;
    const body = new THREE.MeshStandardMaterial({ map: missileSkin(), roughness: 0.55, metalness: 0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23241d, roughness: 0.6, metalness: 0.5 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a8a84, roughness: 0.35, metalness: 0.9 });
    const nozzle = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.4, metalness: 0.85, side: THREE.DoubleSide });
    const graphite = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.8, metalness: 0.2 });
    const fin = new THREE.MeshStandardMaterial({ color: 0x4d523a, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
    const rvMap = rvSkin();

    const seg = 32;
    const bodyGeo = new THREE.CylinderGeometry(M_R, M_R, 6.6, seg, 1, true); bodyGeo.translate(0, 1.0 + 3.3, 0);
    const skirtGeo = new THREE.CylinderGeometry(M_R, M_R * 1.12, 0.6, seg, 1, true); skirtGeo.translate(0, 0.7, 0);
    const baseGeo = new THREE.RingGeometry(0.24, M_R * 1.12, seg); baseGeo.rotateX(Math.PI / 2); baseGeo.translate(0, 0.4, 0);
    // joint rings: engine bay / fuel / oxidiser / instrument section / RV adapter
    const ring = (y, h, r) => { const g = new THREE.CylinderGeometry(r, r, h, seg); g.translate(0, y, 0); return g; };
    const ringGeos = [ring(1.6, 0.06, M_R * 1.012), ring(2.6, 0.1, M_R * 1.015), ring(5.4, 0.1, M_R * 1.015), ring(7.7, 0.22, M_R * 1.01)];
    // cable raceway along the body (sits in the plane of one fin gap)
    const racewayGeo = new THREE.BoxGeometry(0.11, 6.0, 0.07); racewayGeo.translate(M_R + 0.035, 4.55, 0);
    // lifting lugs and umbilical plate
    const lugGeo = new THREE.BoxGeometry(0.06, 0.18, 0.12); lugGeo.translate(M_R + 0.03, 0, 0);
    const umbGeo = new THREE.BoxGeometry(0.05, 0.3, 0.22); umbGeo.translate(M_R + 0.02, 1.9, 0);
    // bell nozzle (lathe), throat → exit
    const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(0.15 + Math.pow(t, 1.5) * 0.2, 0.42 - t * 0.56)); }
    const nozGeo = new THREE.LatheGeometry(pts, 28);
    // graphite jet vanes in the exhaust (pivot at their root, rotate about the radial axis)
    const vaneGeo = new THREE.BoxGeometry(0.16, 0.34, 0.03); vaneGeo.translate(-0.08, -0.17, 0);
    // clipped-delta fin: fixed part + trailing air rudder hinged at y = 0.05
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0.05); finShape.lineTo(0.66, 0.05); finShape.lineTo(0.66, 0.45); finShape.lineTo(0, 1.6); finShape.closePath();
    const ext = { depth: 0.035, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.01, bevelSegments: 1 };
    const finGeo = new THREE.ExtrudeGeometry(finShape, ext); finGeo.translate(M_R * 1.05, 0.55, -0.0175);
    const rudShape = new THREE.Shape();
    rudShape.moveTo(0.12, 0); rudShape.lineTo(0.66, 0); rudShape.lineTo(0.66, -0.3); rudShape.lineTo(0.12, -0.3); rudShape.closePath();
    const rudGeo = new THREE.ExtrudeGeometry(rudShape, ext); rudGeo.translate(M_R * 1.05, 0, -0.0175);
    // RV: blunt ogive heat-shield cone, metallic nose tip, adapter ring at its base
    const rvPts = [new THREE.Vector2(0, 0)];
    for (let i = 0; i <= 24; i++) {
        const t = i / 24; const y = t * RV_LEN;
        const r = M_R * Math.pow(1 - t, 0.62) * (1 - 0.06 * t);
        rvPts.push(new THREE.Vector2(Math.max(r, t > 0.97 ? 0.0 : 0.05), y));
    }
    rvPts.push(new THREE.Vector2(0, RV_LEN + 0.02));
    const rvGeo = new THREE.LatheGeometry(rvPts, seg);
    const tipGeo = new THREE.SphereGeometry(0.06, 12, 8); tipGeo.translate(0, RV_LEN - 0.04, 0);
    const rvRingGeo = new THREE.CylinderGeometry(M_R * 1.005, M_R * 1.005, 0.08, seg); rvRingGeo.translate(0, 0.04, 0);
    SHARED = { body, dark, steel, nozzle, graphite, fin, rvMap, bodyGeo, skirtGeo, baseGeo, ringGeos, racewayGeo, lugGeo, umbGeo, nozGeo, vaneGeo, finGeo, rudGeo, rvGeo, tipGeo, rvRingGeo };
    return SHARED;
}

function buildLiquidModel(spec) {
    const S = shared();
    const root = new THREE.Group();
    const booster = new THREE.Group();
    const add = (geo, mat, parent, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; parent.add(m); return m; };
    add(S.bodyGeo, S.body, booster);
    add(S.skirtGeo, S.dark, booster);
    add(S.baseGeo, S.dark, booster, false);
    for (const g of S.ringGeos) add(g, S.dark, booster, false);
    const rw = add(S.racewayGeo, S.dark, booster, false); rw.rotation.y = Math.PI / 2;
    for (const y of [3.3, 6.2]) for (const a of [0, Math.PI]) { const l = add(S.lugGeo, S.steel, booster, false); l.position.y = y; l.rotation.y = a; }
    const um = add(S.umbGeo, S.steel, booster, false); um.rotation.y = -Math.PI / 2;
    add(S.nozGeo, S.nozzle, booster);
    // jet vanes at 0/90/180/270°, fins and rudders at 45° offsets
    const vanes = [], rudders = [];
    for (let i = 0; i < 4; i++) {
        const piv = new THREE.Group(); piv.rotation.y = i * Math.PI / 2; booster.add(piv);
        const v = new THREE.Group(); v.position.set(0.36, -0.12, 0); piv.add(v);
        add(S.vaneGeo, S.graphite, v, false);
        vanes.push(v);
        const fpiv = new THREE.Group(); fpiv.rotation.y = i * Math.PI / 2 + Math.PI / 4; booster.add(fpiv);
        add(S.finGeo, S.fin, fpiv);
        const r = new THREE.Group(); r.position.y = 0.6; fpiv.add(r);
        add(S.rudGeo, S.fin, r);
        rudders.push(r);
    }
    const rv = new THREE.Group();
    const rvMat = new THREE.MeshStandardMaterial({ map: S.rvMap, color: 0xffffff, roughness: 0.75, metalness: 0.1, emissive: 0x000000 });
    add(S.rvGeo, rvMat, rv);
    add(S.tipGeo, S.steel, rv, false);
    add(S.rvRingGeo, S.dark, rv, false);
    rv.position.y = RV_Y;
    root.add(booster); root.add(rv);
    return { spec, root, booster, rv, rvMat, vanes, rudders, nozzle: null };
}

// ---------------------------------------------------------------------------
// Solid-motor round: one filament-wound motor case (no tank joints), a flared aft skirt with
// four small all-moving fins, a gimballed nozzle instead of jet vanes, and a slimmer conical RV.
// ---------------------------------------------------------------------------
function solidSkin(spec) {
    const K = spec.skin || {};
    const c = document.createElement('canvas'); c.width = 1024; c.height = 2048;
    const g = c.getContext('2d');
    const W = 1024, Hh = 2048;
    // two-tone: sand-grey motor case, darker forward section
    g.fillStyle = K.base || '#8c8a78'; g.fillRect(0, 0, W, Hh);
    g.fillStyle = K.fwd || '#6d6c5c'; g.fillRect(0, 0, W, Hh * 0.18);
    for (let i = 0; i < 7000; i++) {
        g.fillStyle = `rgba(${Math.random() < 0.5 ? '30,30,22' : '170,168,150'},${Math.random() * 0.04})`;
        g.fillRect(Math.random() * W, Math.random() * Hh, 2 + Math.random() * 18, 1 + Math.random() * 50);
    }
    // faint helical winding of the composite case
    g.strokeStyle = 'rgba(60,58,46,0.08)'; g.lineWidth = 3;
    for (let y = -W; y < Hh; y += 38) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + W * 0.55); g.stroke(); }
    g.strokeStyle = 'rgba(12,12,8,0.6)'; g.lineWidth = 3;
    for (const f of [0.18, 0.93]) { g.beginPath(); g.moveTo(0, Hh * f); g.lineTo(W, Hh * f); g.stroke(); }
    // roll-reference stripes and stencils
    g.fillStyle = '#1a1a14'; g.fillRect(0, Hh * 0.94, 256, Hh * 0.04); g.fillRect(512, Hh * 0.94, 256, Hh * 0.04);
    g.fillStyle = 'rgba(25,25,18,0.85)'; g.font = 'bold 58px monospace';
    g.save(); g.translate(560, Hh * 0.62); g.rotate(-Math.PI / 2); g.fillText(K.label || spec.name, 0, 0); g.restore();
    g.font = 'bold 26px monospace'; g.fillText('MOTOR PADAT', 140, Hh * 0.45); g.fillText('BAHAYA · KELAS 1.1', 140, Hh * 0.49);
    g.fillStyle = '#c23a20'; g.fillRect(800, Hh * 0.3, 70, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
}

const SHARED_SOL = new Map();
function sharedSolid(spec) {
    if (SHARED_SOL.has(spec.id)) return SHARED_SOL.get(spec.id);
    const R = spec.r, seg = 32;
    const body = new THREE.MeshStandardMaterial({ map: solidSkin(spec), roughness: 0.6, metalness: 0.15 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a24, roughness: 0.6, metalness: 0.5 });
    const nozzle = new THREE.MeshStandardMaterial({ color: 0x222020, roughness: 0.5, metalness: 0.7, side: THREE.DoubleSide });
    const fin = new THREE.MeshStandardMaterial({ color: 0x5e5d4f, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
    const y0 = 0.9, y1 = spec.rvY;
    const bodyGeo = new THREE.CylinderGeometry(R, R, y1 - y0, seg, 1, true); bodyGeo.translate(0, (y0 + y1) / 2, 0);
    const skirtGeo = new THREE.CylinderGeometry(R, R * 1.18, 0.55, seg, 1, true); skirtGeo.translate(0, y0 - 0.275, 0);
    const baseGeo = new THREE.RingGeometry(0.2, R * 1.18, seg); baseGeo.rotateX(Math.PI / 2); baseGeo.translate(0, y0 - 0.55, 0);
    const ringGeo = new THREE.CylinderGeometry(R * 1.01, R * 1.01, 0.16, seg); ringGeo.translate(0, y1 - 0.08, 0);
    const tunnelGeo = new THREE.BoxGeometry(0.09, (y1 - y0) * 0.85, 0.06); tunnelGeo.translate(R + 0.03, (y0 + y1) / 2, 0);
    // short bell nozzle, pivoted at its throat (y = 0)
    const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.13 + Math.pow(t, 1.4) * 0.2, 0.05 - t * 0.5)); }
    const nozGeo = new THREE.LatheGeometry(pts, 28);
    // small trapezoidal all-moving fin, hinged at its root mid-chord
    const fs = new THREE.Shape();
    fs.moveTo(0, -0.28); fs.lineTo(0.42, -0.18); fs.lineTo(0.42, 0.06); fs.lineTo(0, 0.3); fs.closePath();
    const finGeo = new THREE.ExtrudeGeometry(fs, { depth: 0.03, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.008, bevelSegments: 1 });
    finGeo.translate(R * 1.12, 0, -0.015);
    // conical RV with a small blunted nose
    const L = spec.rvLen, rvPts = [new THREE.Vector2(0, 0)];
    for (let i = 0; i <= 20; i++) { const t = i / 20; rvPts.push(new THREE.Vector2(Math.max(R * (1 - t) * (1 - 0.04 * t), t > 0.98 ? 0 : 0.04), t * L)); }
    rvPts.push(new THREE.Vector2(0, L + 0.02));
    const rvGeo = new THREE.LatheGeometry(rvPts, seg);
    const tipGeo = new THREE.SphereGeometry(0.045, 12, 8); tipGeo.translate(0, L - 0.03, 0);
    const S = { body, dark, nozzle, fin, steel: shared().steel, rvMap: shared().rvMap, bodyGeo, skirtGeo, baseGeo, ringGeo, tunnelGeo, nozGeo, finGeo, rvGeo, tipGeo };
    SHARED_SOL.set(spec.id, S);
    return S;
}

function buildSolidModel(spec) {
    const S = sharedSolid(spec);
    const root = new THREE.Group(), booster = new THREE.Group();
    const add = (geo, mat, parent, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; parent.add(m); return m; };
    add(S.bodyGeo, S.body, booster);
    add(S.skirtGeo, S.dark, booster);
    add(S.baseGeo, S.dark, booster, false);
    add(S.ringGeo, S.dark, booster, false);
    const tn = add(S.tunnelGeo, S.dark, booster, false); tn.rotation.y = Math.PI / 2;
    const nozzle = new THREE.Group(); nozzle.position.y = 0.35; booster.add(nozzle);
    add(S.nozGeo, S.nozzle, nozzle);
    const rudders = [];
    for (let i = 0; i < 4; i++) {
        const piv = new THREE.Group(); piv.rotation.y = i * Math.PI / 2 + Math.PI / 4; booster.add(piv);
        const r = new THREE.Group(); r.position.y = 0.75; piv.add(r);
        add(S.finGeo, S.fin, r);
        rudders.push(r);
    }
    const rv = new THREE.Group();
    const rvMat = new THREE.MeshStandardMaterial({ map: S.rvMap, color: 0xffffff, roughness: 0.75, metalness: 0.1, emissive: 0x000000 });
    add(S.rvGeo, rvMat, rv);
    add(S.tipGeo, S.steel, rv, false);
    if (spec.skin && spec.skin.band) {
        // dispenser RV: conventional-munition yellow band and the fairing split lines
        const band = new THREE.Mesh(new THREE.CylinderGeometry(spec.r * 0.93, spec.r * 1.0, 0.18, 32, 1, true), new THREE.MeshStandardMaterial({ color: spec.skin.band, roughness: 0.6 }));
        band.position.y = 0.35; rv.add(band);
    }
    rv.position.y = spec.rvY;
    root.add(booster); root.add(rv);
    return { spec, root, booster, rv, rvMat, vanes: null, rudders, nozzle };
}

// ---------------------------------------------------------------------------
// Boost-glide round: the solid booster carries a flat-bottomed wedge glider under a two-piece
// conical shroud; the shroud halves are thrown off at separation.
// ---------------------------------------------------------------------------
let GLIDER = null;
function gliderGeo(spec) {
    if (GLIDER) return GLIDER;
    const L = spec.rvLen;
    // cross-section: flat bottom, faceted top; scaled from full width at the base to a point
    const g = new THREE.BufferGeometry();
    const sec = (y, k) => { const w = 0.62 * k, h = 0.34 * k; return [[-w, y, -h * 0.35], [w, y, -h * 0.35], [w * 0.45, y, h * 0.65], [-w * 0.45, y, h * 0.65]]; };
    const a = sec(0.05, 1), b = sec(L * 0.82, 0.18), tip = [0, L, 0.02];
    const pos = [];
    const tri = (p, q, r) => pos.push(...p, ...q, ...r);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(a[i], a[j], b[j]); tri(a[i], b[j], b[i]); tri(b[i], b[j], tip); }
    tri(a[0], a[2], a[1]); tri(a[0], a[3], a[2]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    // two small tail fins
    const fin = new THREE.BoxGeometry(0.03, 0.42, 0.3); fin.translate(0, 0.22, 0.32);
    // shroud: half cone shells
    const half = (s0) => { const c = new THREE.CylinderGeometry(0.02, spec.r, L, 24, 1, true, s0, Math.PI); c.translate(0, L / 2, 0); return c; };
    GLIDER = { body: g, fin, shroudA: half(0), shroudB: half(Math.PI) };
    return GLIDER;
}

function buildGlideModel(spec) {
    const m = buildSolidModel(spec);
    const G = gliderGeo(spec);
    // replace the conical RV with the glider and its shroud
    while (m.rv.children.length) m.rv.remove(m.rv.children[0]);
    const mat = new THREE.MeshStandardMaterial({ color: 0x2d2a26, roughness: 0.7, metalness: 0.25, emissive: 0x000000 });
    const glider = new THREE.Mesh(G.body, mat); glider.castShadow = true; m.rv.add(glider);
    for (const sx of [0.3, -0.3]) { const f = new THREE.Mesh(G.fin, mat); f.position.x = sx; f.rotation.y = sx * 0.6; m.rv.add(f); }
    const shMat = new THREE.MeshStandardMaterial({ color: 0x4a4c46, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
    m.shroud = [new THREE.Mesh(G.shroudA, shMat), new THREE.Mesh(G.shroudB, shMat)];
    for (const s of m.shroud) { s.castShadow = true; m.rv.add(s); }
    m.rvMat = mat;
    return m;
}

// ---------------------------------------------------------------------------
// Guided artillery rocket: one slim body (no separation), wrap-around tail fins and four
// canards that steer it; launched from an inclined tube.
// ---------------------------------------------------------------------------
const ROCKETS = new Map();
function buildRocketModel(spec) {
    let ROCKET = ROCKETS.get(spec.id);
    if (!ROCKET) {
        const sk = spec.skin || {};
        const R = spec.r, L = spec.len, seg = 20;
        const c = document.createElement('canvas'); c.width = 256; c.height = 1024;
        const g = c.getContext('2d');
        g.fillStyle = sk.base || '#56593f'; g.fillRect(0, 0, 256, 1024);
        for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '20,20,10' : '140,140,110'},${Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 1024, 1 + Math.random() * 8, 1 + Math.random() * 30); }
        g.fillStyle = sk.band || '#d8b02a'; g.fillRect(0, 150, 256, 18);
        if (sk.band2) { g.fillStyle = sk.band2; g.fillRect(0, 60, 256, 70); }
        g.fillStyle = 'rgba(230,228,210,0.85)'; g.font = 'bold 26px monospace';
        g.save(); g.translate(150, 700); g.rotate(-Math.PI / 2); g.fillText(sk.label || 'RA-300 ▲', 0, 0); g.restore();
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        const pts = [new THREE.Vector2(0.06, 0), new THREE.Vector2(R, 0.08)];
        pts.push(new THREE.Vector2(R, L - 0.9));
        for (let i = 1; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(R * Math.cos(t * Math.PI / 2) ** 0.7, L - 0.9 + t * 0.9)); }
        const bodyGeo = new THREE.LatheGeometry(pts, seg);
        const noz = new THREE.CylinderGeometry(Math.min(0.07, R * 0.55), Math.min(0.1, R * 0.8), Math.min(0.16, R * 1.4), 12, 1, true); noz.translate(0, -Math.min(0.05, R * 0.4), 0);
        // wrap-around fins: curved strips hinged at the tail
        const fz = sk.fin || [0.28, 0.42];
        const finGeo = new THREE.BoxGeometry(fz[0], fz[1], 0.015); finGeo.translate(R + fz[0] / 2, fz[1] * 0.6, 0);
        // a long guide stick trailing behind (old black-powder rockets)
        const stickGeo = sk.stick ? new THREE.CylinderGeometry(0.025, 0.025, sk.stick, 6).translate(R * 0.6, -sk.stick / 2, 0) : null;
        const cs = Math.min(1, R / 0.16); const canGeo = new THREE.BoxGeometry(0.16 * cs, 0.14 * cs, 0.012); canGeo.translate(R + 0.08 * cs, 0, 0);
        ROCKET = {
            body: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.25, emissive: 0x000000 }),
            dark: new THREE.MeshStandardMaterial({ color: 0x23241d, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide }),
            bodyGeo, noz, finGeo, canGeo, stickGeo,
            wood: new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.9 }),
        };
        ROCKETS.set(spec.id, ROCKET);
    }
    const S = ROCKET;
    const root = new THREE.Group(), booster = new THREE.Group(), rv = new THREE.Group();
    const add = (geo, mat, parent, shadow = true) => { const mm = new THREE.Mesh(geo, mat); mm.castShadow = shadow; parent.add(mm); return mm; };
    const rvMat = S.body.clone();
    add(S.bodyGeo, rvMat, booster);
    add(S.noz, S.dark, booster, false);
    if (S.stickGeo) add(S.stickGeo, S.wood, booster, false);
    const nf = (spec.skin && spec.skin.fins === 0) ? 0 : 4;
    for (let i = 0; i < nf; i++) { const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2; booster.add(p); add(S.finGeo, S.dark, p, false); }
    const rudders = [];
    // unguided era rockets carry no steering canards
    const sk = spec.skin || {};
    const guided = !sk.noCanard && (spec.era === 'UTAMA' || !spec.era || spec.termAcc > 0);
    for (let i = 0; i < (guided ? 4 : 0); i++) {
        const p = new THREE.Group(); p.rotation.y = i * Math.PI / 2 + Math.PI / 4; booster.add(p);
        const r = new THREE.Group(); r.position.y = Math.max(spec.len * 0.6, spec.len - 1.05); p.add(r); add(S.canGeo, S.dark, r, false);
        rudders.push(r);
    }
    root.add(booster); root.add(rv);
    return { spec, root, booster, rv, rvMat, vanes: null, rudders, nozzle: null, canards: true };
}

export function buildBallisticModel(spec) {
    if (spec.model === 'solid') return buildSolidModel(spec);
    if (spec.model === 'hgv') return buildGlideModel(spec);
    if (spec.model === 'rocket') return buildRocketModel(spec);
    return buildLiquidModel(spec);
}

// ---------------------------------------------------------------------------
// Exhaust plume: two nested additive cones with shock diamonds & flicker
// ---------------------------------------------------------------------------
const plumeVert = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz); gl_Position = projectionMatrix * viewMatrix * wp; }`;
const plumeFrag = /* glsl */`
uniform float time, intensity, core, thin, solid; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float v = 1.0 - vUv.y;                // 0 at nozzle, 1 at tail
  float rim = abs(dot(normalize(vN), vV));
  float body = pow(rim, mix(1.6, 3.5, core));
  float along = pow(1.0 - v, mix(1.2, 2.8, core));
  float diamonds = mix(1.0, 0.65 + 0.35 * cos(v * 46.0 - time * 3.0), core * (1.0 - smoothstep(0.0, 0.45, v)) * (1.0 - thin) * (1.0 - 0.7 * solid));
  float flick = 0.85 + 0.15 * sin(time * 63.0 + v * 20.0) * sin(time * 37.0);
  vec3 hot = vec3(1.0, 0.97, 0.9), mid = vec3(1.0, 0.62, 0.22), cool = vec3(0.95, 0.28, 0.06);
  vec3 col = mix(hot, mid, smoothstep(0.0, mix(0.35, 0.12, core), v));
  col = mix(col, cool, smoothstep(0.3, 0.9, v));
  col = mix(col, vec3(0.55, 0.7, 1.0), thin * 0.5 * smoothstep(0.2, 1.0, v) * (1.0 - solid));
  // burning aluminium in a solid motor: a whiter, more opaque, longer bright core
  col = mix(col, mix(vec3(1.0, 0.96, 0.85), vec3(1.0, 0.75, 0.4), smoothstep(0.2, 1.0, v)), solid * 0.75);
  float a = body * along * diamonds * flick * intensity;
  gl_FragColor = vec4(col * a * mix(0.55, 2.4, core), 1.0);
}`;

export function makePlume(spec = LIQ) {
    const grp = new THREE.Group();
    const mk = (r0, r1, len, core) => {
        const g = new THREE.CylinderGeometry(r1, r0, len, 20, 8, true);
        g.translate(0, -len / 2, 0);
        const m = new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, intensity: { value: 1 }, core: { value: core }, thin: { value: 0 }, solid: { value: spec.plume.solid } },
            vertexShader: plumeVert, fragmentShader: plumeFrag,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
    };
    const inner = mk(...spec.plume.inner, 1.0);
    // outer envelope widens downstream (narrow at the nozzle exit, wide at the tail), as a real
    // under-expanded plume does; seen end-on from the body camera it no longer forms a hard disc
    const outer = mk(...spec.plume.outer, 0.0);
    grp.add(outer); grp.add(inner);
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: spec.plume.flare, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    flare.scale.setScalar(14);
    grp.add(flare);
    return { grp, inner, outer, flare };
}

// ---------------------------------------------------------------------------
// Flight physics
//  - fixed 240 Hz sub-steps (semi-implicit Euler): identical trajectories at any frame rate
//  - variable mass: propellant flow at a constant rate, thrust rises with altitude as the
//    back-pressure on the nozzle exit falls (F = F_vac - p_a·A_e)
//  - drag from a Mach-dependent drag coefficient (transonic drag rise), wind-relative
//  - normal force from angle of attack, aerodynamic weathervaning after burnout
//  - swept collision: the airframe is tested as a segment between sub-steps, so a fast
//    warhead can no longer pass through a thin building or vehicle between two frames
// World distances are compressed (see CFG.DISPLAY_SCALE); telemetry converts.
// ---------------------------------------------------------------------------
export const SUBSTEP = 1 / 240;
// per-type mass, thrust and drag constants come from the spec (missileTypes.js)
const K_TUMBLE_AX = 0.0003, K_TUMBLE_BROAD = 0.0024;

// speed of sound in the displayed atmosphere: a = √(γRT), T from the weather's surface temperature
// with the standard lapse rate up to the tropopause
export function soundSpeedDisplay(hd) { return 20.05 * Math.sqrt(tempAt(hd)); }
export function machOf(speed, agl) { return speed * CFG.DISPLAY_SCALE / 2.2 / soundSpeedDisplay(Math.max(0, agl) * CFG.DISPLAY_SCALE); }

// slender body: flat subsonic, transonic drag rise peaking just above Mach 1, falling with M
export function cdBody(M) {
    if (M < 0.8) return 0.28;
    if (M < 1.08) return 0.28 + (M - 0.8) / 0.28 * 0.27;
    if (M < 1.3) return 0.55 - (M - 1.08) / 0.22 * 0.07;
    return 0.18 + 0.3 / (M - 0.3);
}
// blunted cone re-entry vehicle
export function cdRV(M) {
    if (M < 0.8) return 0.16;
    return 0.12 + 0.15 / Math.max(1, M) + 0.24 * Math.exp(-(((M - 1.1) / 0.45) ** 2));
}
const CD_BODY_REF = cdBody(8), CD_RV_REF = cdRV(8);
export const kFull = (S, M, mass) => S.kFull * cdBody(M) / CD_BODY_REF * (S.mRef / mass);
const kRV = (S, M) => S.kRV * cdRV(M) / CD_RV_REF;

const _w = { x: 0, y: 0, z: 0 }, _wv = { x: 0, y: 0, z: 0 };
export function dragAccel(pos, vel, k, t, out) {
    windAt(pos.y, t, _w, pos.x, pos.z);
    const rx = vel.x - _w.x, ry = vel.y - _w.y, rz = vel.z - _w.z;
    const sp = Math.sqrt(rx * rx + ry * ry + rz * rz);
    const f = -k * airDensity(pos.y) * sp;
    out.set(rx * f, ry * f, rz * f);
    return out;
}

// Required launch velocity to reach `to` from `from` at flight path angle theta (vacuum)
function solveVel(from, to, theta, out) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const R = Math.hypot(dx, dz) + 0.01, dh = to.y - from.y;
    const c = Math.cos(theta), s = Math.sin(theta);
    const den = 2 * c * c * (R * (s / c) - dh);
    if (den <= 0) return null;
    const v = Math.sqrt(CFG.GRAVITY * R * R / den);
    out.set(dx / R * v * c, v * s, dz / R * v * c);
    return out;
}

const _pp = new THREE.Vector3(), _pv = new THREE.Vector3(), _pa = new THREE.Vector3();
// Forward-integrate the unpowered flight with the same drag model the missile flies:
// the full stack until separation, then the re-entry vehicle alone.
// floorY: altitude at which the flight ends (an airburst fuze), default the ground
function predictImpact(S, p0, v0, t0, mass, stackLeft, out, floorY = -Infinity) {
    _pp.copy(p0); _pv.copy(v0);
    const dt = 0.05;
    let tt = 0;
    for (let i = 0; i < 3000; i++) {
        const M = machOf(_pv.length(), _pp.y - gnd(_pp.x, _pp.z));
        dragAccel(_pp, _pv, tt < stackLeft ? kFull(S, M, mass) : kRV(S, M), t0, _pa);
        addCoriolis(_pv, _pa);
        _pv.x += _pa.x * dt; _pv.y += (_pa.y - CFG.GRAVITY) * dt; _pv.z += _pa.z * dt;
        _pp.addScaledVector(_pv, dt);
        tt += dt;
        if (_pv.y < 0 && _pp.y < Math.max(gnd(_pp.x, _pp.z), floorY)) break;
    }
    return out.copy(_pp);
}

// ---------------------------------------------------------------------------
// Missile
// ---------------------------------------------------------------------------
const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _des = new THREE.Vector3(), _tipPrev = new THREE.Vector3(), _tip = new THREE.Vector3(), _base = new THREE.Vector3(), _hitP = new THREE.Vector3();
let NEXT_ID = 1;
const SEP_DELAY = 1.2, TAIL = 0.55;

export class Missile {
    constructor(scene, model, worldMatrix, target, lights, launcherPos) {
        this.id = NEXT_ID++;
        const S = this.spec = model.spec;
        this.scene = scene; this.lights = lights;
        this.model = model;
        // take ownership of the model in world space
        scene.attach(model.root);
        model.root.matrixWorld.decompose(model.root.position, model.root.quaternion, model.root.scale);
        this.pos = model.root.position;               // shared reference: base of the missile
        this.att = model.root.quaternion.clone();      // body attitude, integrated (never rebuilt → no flips)
        this.dir = UP.clone().applyQuaternion(this.att).normalize();
        this.vel = new THREE.Vector3();
        this.target = target.clone();
        this.aimOffset = new THREE.Vector3();
        this.launchPos = this.pos.clone();
        this.age = 0; this.phase = 'IGNITION'; this.alive = true;
        // solid propellant burns faster when the grain is warm (pressure exponent σp ≈ 0.18 %/K
        // around 21 °C): a hot day gives more thrust for a shorter burn, a cold night the reverse
        this.kT = S.plume && S.plume.solid ? Math.exp(0.0018 * (ENV.T0K - 294.15)) : 1;
        this.burnMax = (S.burnMax || 0) / this.kT; this.burnT = 0; this.thrusting = true;
        this.mass = S.mass0; this.throttle = 0; this.thrustN = 0;
        const R = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
        const th = S.theta || [70, 70, 70];
        this.theta = THREE.MathUtils.degToRad(R < 400 ? th[0] : R < 900 ? th[1] : th[2]);
        this.predT = 0; this.vReq = new THREE.Vector3();
        this.apogee = 0; this.heat = 0; this.heatLoad = 0; this.char = 0;
        // telemetry
        this.mach = 0; this.q = 0; this.maxQ = 0; this.maxQAt = -1; this.gLoad = 1; this.aoa = 0;
        this.rollRate = 0; this.steer = new THREE.Vector3(); this.vane = [0, 0, 0, 0];
        this.simAcc = 0; this.coastT = 0;
        this.plume = makePlume(S);
        scene.add(this.plume.grp);
        this.light = lights.acquire(this);
        this.lastNozzle = this.pos.clone();
        this.trailAcc = 0;
        this.booster = null; // separated booster debris
        this.rvGlow = null;
        this.launcherPos = launcherPos ? launcherPos.clone() : this.pos.clone();
    }

    get alt() { return this.pos.y; }
    // rocket motor running (drives the motor sound); the cruise missile overrides this
    get rocketBurning() { return this.thrusting && this.phase !== 'COAST'; }
    get speed() { return this.vel.length(); }
    get bodyLen() { return this.phase === 'IGNITION' || this.phase === 'BOOST' || this.phase === 'COAST' ? this.spec.len : this.spec.rvLen; }

    update(dt, t, hooks) {
        this.age += dt;
        if (this.phase === 'IGNITION') {
            // turbopumps spool up on the pad, missile held down by the launch table
            this.throttle = Math.min(0.35, this.age * 0.7);
            this._exhaust(dt, t, 0.5 + this.age * 0.8, true);
            if (this.age > (this.spec.unitary ? 0.15 : 0.55)) { this.phase = 'BOOST'; this._liftoffBurst(); hooks.onLiftoff && hooks.onLiftoff(this); }
            return;
        }
        // fixed sub-steps: physics, guidance and collision are frame-rate independent
        this.simAcc = Math.min(this.simAcc + dt, 0.25);
        while (this.simAcc >= SUBSTEP && this.alive) { this.simAcc -= SUBSTEP; this._step(SUBSTEP, t, hooks); }
        if (!this.alive) return;
        this.model.root.quaternion.copy(this.att);
        this._animate(dt);

        if (this.phase === 'BOOST') this._exhaust(dt, t, this.throttle, false);
        else if (this.phase === 'COAST' && this.coastT < TAIL) {
            // motor tail-off: the plume shrinks and sputters for half a second
            const k = 1 - this.coastT / TAIL;
            this._exhaust(dt, t, 0.15 + 0.85 * k * k * (0.75 + 0.25 * Math.random()), false);
        } else this.plume.grp.visible = false;
        if (this.phase === 'BOOST') this._vaporCone();
        if (this.phase === 'REENTRY' || this.phase === 'TERMINAL') this._reentryFX(dt, t);
        if (this.booster) this._updateBooster(dt, t, hooks);
    }

    // ---- one physics sub-step ------------------------------------------------
    _step(h, t, hooks) {
        _tipPrev.copy(this.dir).multiplyScalar(this.bodyLen).add(this.pos);
        const agl = this.pos.y - gnd(this.pos.x, this.pos.z);
        const rho = airDensity(this.pos.y);
        const sp = this.vel.length();
        this.mach = machOf(sp, agl);
        const acc = _d.set(0, 0, 0);

        if (this.phase === 'BOOST') this._boost(h, t, rho, acc);
        if (this.phase !== 'BOOST') this._unpowered(h, t, hooks, rho, agl, acc);

        // aerodynamics: Mach-dependent drag + normal force from angle of attack
        const stack = this.phase === 'BOOST' || this.phase === 'COAST';
        const S = this.spec;
        const k = stack ? kFull(S, this.mach, this.mass) : kRV(S, this.mach);
        acc.add(dragAccel(this.pos, this.vel, k, t, _a));
        // normal force from the angle of attack against the AIR (wind and gusts included): a
        // crosswind at lift-off shows up as incidence the steering has to fly through
        const va = this.airVel(t, _b), sa = va.length();
        if (sa > 2) {
            const vh = va.divideScalar(sa);
            const cosA = clamp(this.dir.dot(vh), -1, 1);
            this.aoa = Math.acos(cosA);
            const n = _c.copy(this.dir).addScaledVector(vh, -cosA);
            const nl = n.length();
            if (nl > 1e-4) acc.addScaledVector(n, S.kNormal * rho * sa * sa * Math.min(nl, 0.5) / nl * (stack ? S.mRef / this.mass : 0.3));
        }
        this.gLoad = acc.length() / CFG.GRAVITY;
        addCoriolis(this.vel, acc);
        acc.y -= CFG.GRAVITY;

        // dynamic pressure in display units (kPa) → max-Q
        const vd = sp * CFG.DISPLAY_SCALE / 2.2;
        this.q = 0.5 * 1.225 * rho * vd * vd / 1000;
        if (this.phase === 'BOOST' && this.q > this.maxQ) { this.maxQ = this.q; this.maxQAt = this.age; }

        // semi-implicit Euler
        this.vel.addScaledVector(acc, h);
        if (this.phase === 'BOOST' && this.burnT < 0.3 && this.vel.y < 0) this.vel.y = 0; // still on the table
        this.pos.addScaledVector(this.vel, h);
        this.apogee = Math.max(this.apogee, this.pos.y);
        if (this.rollRate) { _q.setFromAxisAngle(UP, this.rollRate * h); this.att.multiply(_q).normalize(); }
        this.dir.copy(UP).applyQuaternion(this.att).normalize();

        this._collide(hooks);
    }

    // velocity relative to the moving air at the missile
    airVel(t, out) {
        windAt(this.pos.y, t, _wv, this.pos.x, this.pos.z);
        return out.set(this.vel.x - _wv.x, this.vel.y - _wv.y, this.vel.z - _wv.z);
    }

    _turnToward(desired, maxAngle) {
        const ang = this.dir.angleTo(desired);
        if (ang < 1e-6) return 0;
        const f = Math.min(1, maxAngle / ang);
        _c.copy(this.dir).lerp(desired, f).normalize();
        _q.setFromUnitVectors(this.dir, _c);
        this.att.premultiply(_q).normalize();
        this.dir.copy(UP).applyQuaternion(this.att).normalize();
        return ang;
    }

    _boost(h, t, rho, acc) {
        this.burnT += h;
        const S = this.spec;
        const MASS0 = S.mass0, PROP = S.prop;
        const F_SL = S.twr * MASS0 * this.kT, F_VAC = F_SL * S.vacGain;
        const mdot = PROP / this.burnMax;
        this.throttle = 0.35 + 0.65 * smoothstep(0, 0.9, this.burnT);
        this.mass = Math.max(MASS0 - PROP, this.mass - mdot * this.throttle * h);
        // nozzle exit back-pressure: thrust grows ~13 % from sea level to vacuum
        this.thrustN = (F_VAC - (F_VAC - F_SL) * rho) * this.throttle;
        const aT = this.thrustN / this.mass;
        const desired = _a;
        let cut = this.mass <= MASS0 - PROP + 1e-6;
        if (this.burnT < S.vertT) {
            desired.set(0, 1, 0); // vertical rise off the erector
        } else {
            // velocity-to-be-gained steering with predictive drag correction
            this.predT -= h;
            const aim = _c.copy(this.target).add(this.aimOffset);
            if (!solveVel(this.pos, aim, this.theta, this.vReq)) this.vReq.copy(this.dir).multiplyScalar(this.vel.length() + 5);
            const vg = _b.copy(this.vReq).sub(this.vel);
            const vgLen = vg.length();
            if (this.predT <= 0) {
                this.predT = 0.2;
                // drag on the coast depends on the mass left at burnout: estimate it
                const mEnd = Math.max(MASS0 - PROP, this.mass - mdot * this.throttle * (vgLen / Math.max(1, aT)));
                const imp = predictImpact(S, this.pos, this.vReq, t, mEnd, SEP_DELAY, _hitP, this.burstAlt);
                this.aimOffset.x += (this.target.x - imp.x) * 0.85;
                this.aimOffset.z += (this.target.z - imp.z) * 0.85;
            }
            if (S.fullBurn && this.vel.length() >= (this.vMax || S.vMax)) cut = true;   // thrust termination: energy target reached
            if (S.fullBurn) {
                // burn to depletion (boost-glide): once the required velocity is reached keep
                // accelerating along it; the glide spends the surplus energy
                if (vgLen < aT * 0.5 || vg.dot(this.dir) < 0) desired.copy(this.vReq).normalize().multiplyScalar(aT).add(_c.set(0, CFG.GRAVITY, 0)).normalize();
                else desired.copy(vg).normalize().multiplyScalar(aT).add(_c.set(0, CFG.GRAVITY, 0)).normalize();
            } else {
                if ((vgLen < aT * h * 1.5 && this.burnT > 2) || (vg.dot(this.dir) < 0 && this.burnT > 3)) cut = true;
                desired.copy(vg).normalize().multiplyScalar(aT).add(_c.set(0, CFG.GRAVITY, 0)).normalize();
            }
        }
        if (cut) {
            // guidance cut-off (or propellant depletion)
            this.thrusting = false; this.phase = 'COAST'; this.coastT = 0; this.thrustN = 0; this.steer.set(0, 0, 0);
            // thrust tail-off: the light dies away instead of snapping off (no sudden black frame)
            if (this.light) { this.lights.fade(this.light, 0.9); this.light = null; }
            return;
        }
        // turn-rate limited thrust vectoring (jet vanes); remember the command for the vanes
        const rate = this.burnT < 3 ? S.turnRate[0] : S.turnRate[1];
        const ang = this._turnToward(desired, rate * h);
        if (ang > 1e-6) this.steer.crossVectors(this.dir, desired).normalize().multiplyScalar(Math.min(1, ang / (rate * 0.4)));
        else this.steer.multiplyScalar(0.9);
        // roll programme: align the trajectory plane with the pitch axis
        this.rollRate = 0.45 * smoothstep(1.8, 2.4, this.burnT) * (1 - smoothstep(4.6, 5.2, this.burnT));
        acc.addScaledVector(this.dir, aT);
    }

    _unpowered(h, t, hooks, rho, agl, acc) {
        // proximity / height-of-burst fuze (airburst warheads): absolute burst altitude for a
        // nuclear RV (its trajectory is aimed through the burst point), height above ground for
        // the thermobaric rocket's fuel dispersal
        if (this.vel.y < 0 && this.phase !== 'COAST' && ((this.burstAlt !== undefined && this.pos.y <= this.burstAlt) || (this.burstAgl !== undefined && agl <= this.burstAgl))) {
            this.alive = false;
            hooks.onAirburst && hooks.onAirburst(this.pos.clone(), this);
            this.dispose();
            return;
        }
        if (this.phase === 'COAST') {
            this.coastT += h;
            this.rollRate *= Math.exp(-h * 2);
            if (this.coastT > SEP_DELAY) { if (this.spec.unitary) this.phase = 'RV'; else this._separate(hooks); }
        }
        if (this.phase === 'RV' && this.vel.y < 0) this.phase = 'REENTRY';
        if (this.phase === 'REENTRY' || this.phase === 'TERMINAL') {
            // stagnation heating ∝ √ρ v³; the ablative shield chars with the integrated heat load
            const v = this.vel.length();
            const target = clamp(Math.sqrt(rho) * Math.pow(v / 80, 3) - 0.3, 0, 2.2);
            this.heat += (target - this.heat) * Math.min(1, h * 2);
            this.heatLoad += this.heat * h;
            this.char = 1 - Math.exp(-this.heatLoad / 4);
            if (agl < 380 && this.phase === 'REENTRY') {
                this.phase = 'TERMINAL';
                if (this.spec.cluster) {
                    // ballistic wind correction for the dispenser: open upwind of the aim point by
                    // the drift the high-drag bomblets will pick up on the way down (~2.5 s of wind)
                    windAt(this.target.y + 60, t, _wv, this.target.x, this.target.z);
                    this.target.x -= _wv.x * 2.5; this.target.z -= _wv.z * 2.5;
                }
            }
            if (this.phase === 'TERMINAL') this._terminalGuidance(acc);
            if (this.spec.cluster && agl < this.spec.cluster.agl && this.vel.y < 0) { this._dispense(hooks); return; }
        }
        // aerodynamically stable bodies weathervane into the relative wind (air-relative velocity)
        const va = this.airVel(t, _des), sp = va.length();
        if (sp > 1) {
            const rate = this.phase === 'COAST' ? 0.6 : 2.0 * Math.max(0.15, rho);
            const vh = va.divideScalar(sp);
            this._turnToward(vh, this.dir.angleTo(vh) * Math.min(1, rate * h));
        }
    }

    _terminalGuidance(acc) {
        // proportional navigation (N=3) with a manoeuvre limit: manoeuvring RV
        const r = _a.copy(this.target).sub(this.pos);
        const dist = r.length(); if (dist < 5) return;
        const vRel = _b.copy(this.vel).negate();
        const losRate = _c.copy(r).cross(vRel).divideScalar(dist * dist); // ω = r×v / |r|²
        const a = losRate.cross(this.vel).multiplyScalar(this.spec.termN); // a = N (ω × v)
        if (a.length() > this.spec.termAcc) a.setLength(this.spec.termAcc);
        acc.add(a);
    }

    // cluster dispenser: the RV splits open and releases its bomblets (handled by the game)
    _dispense(hooks) {
        this.alive = false;
        hooks.onDispense && hooks.onDispense(this.pos.clone(), this.vel.clone(), this);
        this.dispose();
    }

    // swept collision between the previous and current sub-step
    _collide(hooks) {
        if (!this.alive) return;
        if (this.phase === 'BOOST' && this.burnT < 0.6) return;
        _tip.copy(this.dir).multiplyScalar(this.bodyLen).add(this.pos);
        let p = null, hit = null;
        if (this.vel.y < 0) {
            const gT = gnd(_tip.x, _tip.z);
            if (_tip.y <= gT || this.pos.y <= gnd(this.pos.x, this.pos.z)) {
                // interpolate where the nose crossed the surface during this sub-step
                const h0 = _tipPrev.y - gnd(_tipPrev.x, _tipPrev.z), h1 = _tip.y - gT;
                const f = h0 > 0 && h0 !== h1 ? clamp(h0 / (h0 - h1), 0, 1) : 1;
                p = _hitP.copy(_tipPrev).lerp(_tip, f); p.y = gnd(p.x, p.z);
            }
        }
        if (hooks.hitTest) {
            const hs = hooks.hitTest(_tipPrev, _tip, this.pos);
            if (hs) { hit = hs; p = hs.point; }
        }
        if (!p) return;
        this.alive = false;
        hooks.onImpact(p.clone(), this, hit);
        this.dispose();
    }

    _separate(hooks) {
        this.phase = 'RV';
        const M = this.model;
        M.root.quaternion.copy(this.att);
        M.root.updateMatrixWorld(true);
        // booster becomes free tumbling debris
        this.scene.attach(M.booster);
        this.booster = {
            mesh: M.booster, pos: M.booster.position, q: M.booster.quaternion, smokeT: 0, acc: 0,
            vel: this.vel.clone().addScaledVector(this.dir, -2.0),
            w: new THREE.Vector3(rand(-0.25, 0.25), rand(-0.1, 0.1), rand(-0.25, 0.25)),
            rudders: M.rudders, len: this.spec.boosterLen,
        };
        // RV keeps flying: re-root the model at the RV
        const rvWorld = new THREE.Vector3(); M.rv.getWorldPosition(rvWorld);
        this.scene.attach(M.rv);
        this.scene.remove(M.root);
        M.root = M.rv;
        this.pos = M.rv.position;
        this.att.copy(M.rv.quaternion);
        this.mass = this.spec.rvMass;
        // spring separation + spin-up for gyroscopic stability during re-entry
        this.vel.addScaledVector(this.dir, 1.6);
        this.rollRate = 9;
        for (let i = 0; i < 14; i++) FX.smoke.emit({ x: rvWorld.x, y: rvWorld.y, z: rvWorld.z, vx: rand(-4, 4), vy: rand(-4, 4), vz: rand(-4, 4), size: 0.6, size1: 4, life: rand(3, 6), a: 0.5, r: 0.85, g: 0.85, b: 0.88, drag: 1.5, wind: 0.2 });
        for (let i = 0; i < 10; i++) FX.spark.emit({ x: rvWorld.x, y: rvWorld.y, z: rvWorld.z, vx: rand(-14, 14), vy: rand(-14, 14), vz: rand(-14, 14), size: 0.35, size1: 0.05, life: rand(0.3, 0.7), heat: 1, cool: 2, r: 1, g: 1, b: 1, a: 1, drag: 1.5, wind: 0 });
        // spin-up motors: four tangential jets around the RV base
        const side = _a.set(1, 0, 0).applyQuaternion(this.att), side2 = _b.crossVectors(this.dir, side);
        for (let i = 0; i < 4; i++) {
            const ang = i * Math.PI / 2, rx = Math.cos(ang), rz = Math.sin(ang);
            const ox = side.x * rx + side2.x * rz, oy = side.y * rx + side2.y * rz, oz = side.z * rx + side2.z * rz;
            const tx = -side.x * rz + side2.x * rx, ty = -side.y * rz + side2.y * rx, tz = -side.z * rz + side2.z * rx;
            for (let k = 0; k < 4; k++) FX.smoke.emit({ x: rvWorld.x + ox * 0.5, y: rvWorld.y + oy * 0.5, z: rvWorld.z + oz * 0.5, vx: tx * rand(6, 12), vy: ty * rand(6, 12), vz: tz * rand(6, 12), size: 0.2, size1: 1.6, life: rand(1.5, 3), a: 0.45, r: 0.9, g: 0.9, b: 0.92, drag: 2, wind: 0.2 });
        }
        hooks.onSeparation && hooks.onSeparation(rvWorld, this);
    }

    _updateBooster(dt, t, hooks) {
        const b = this.booster;
        const h = SUBSTEP * 2;
        b.acc = Math.min(b.acc + dt, 0.25);
        while (b.acc >= h) {
            b.acc -= h;
            const axis = _a.copy(UP).applyQuaternion(b.q);
            const sp = b.vel.length();
            const rho = airDensity(b.pos.y);
            if (sp > 0.5) {
                const vh = _b.copy(b.vel).divideScalar(sp);
                const cr = _c.crossVectors(axis, vh);
                const s = Math.min(1, cr.length());                 // sin(incidence)
                const M = machOf(sp, b.pos.y - gnd(b.pos.x, b.pos.z));
                // broadside the empty booster has ~8x the drag of nose-on flight
                const k = (K_TUMBLE_AX + (K_TUMBLE_BROAD - K_TUMBLE_AX) * s) * cdBody(M) / CD_BODY_REF;
                b.vel.add(dragAccel(b.pos, b.vel, k, t, _d).multiplyScalar(h));
                // fins at the tail try to point it nose-first; with empty tanks the restoring
                // moment is weak, so it oscillates and tumbles; aero damping slowly wins
                b.w.addScaledVector(cr, 0.0011 * rho * sp * sp * h);
                b.w.multiplyScalar(Math.exp(-(0.04 + 0.006 * rho * sp) * h));
            }
            b.vel.y -= CFG.GRAVITY * h;
            b.pos.addScaledVector(b.vel, h);
            const wl = b.w.length();
            if (wl > 1e-5) { _q.setFromAxisAngle(_c.copy(b.w).divideScalar(wl), wl * h); b.q.premultiply(_q).normalize(); }
        }
        // rudders flutter freely
        for (const r of b.rudders) r.rotation.x = Math.sin(t * 9 + r.id) * 0.2;
        b.smokeT += dt;
        if (b.smokeT > 0.12) {
            b.smokeT = 0;
            // residual propellant venting from the open engine bay
            const c = _a.copy(UP).applyQuaternion(b.q).multiplyScalar(b.len * 0.5).add(b.pos);
            FX.smoke.emit({ x: c.x, y: c.y, z: c.z, size: 0.8, size1: 3.5, life: rand(4, 7), a: 0.25, r: 0.5, g: 0.5, b: 0.52, drag: 1, wind: 0.4 });
        }
        const lowest = Math.min(b.pos.y, _a.copy(UP).applyQuaternion(b.q).multiplyScalar(b.len).add(b.pos).y);
        if (lowest < gnd(b.pos.x, b.pos.z) + 0.3) {
            hooks.onBoosterImpact && hooks.onBoosterImpact(b.pos.clone().setY(gnd(b.pos.x, b.pos.z)), b.vel.clone(), this);
            this.scene.remove(b.mesh);
            this.booster = null;
        }
    }

    // control surfaces follow the steering command; per-frame (visual only)
    _animate(dt) {
        const M = this.model;
        if ((!M.vanes && !M.nozzle && !M.canards) || M.booster.parent !== M.root) return;
        _qi.copy(this.att).invert();
        const s = _a.copy(this.steer).applyQuaternion(_qi); // turn axis in body frame (x, z)
        const k = 1 - Math.exp(-dt * 12);
        if (M.canards) {
            // canards deflect into the turn (they sit ahead of the centre of gravity)
            for (let i = 0; i < M.rudders.length; i++) {
                const th2 = i * Math.PI / 2 + Math.PI / 4;
                const want = clamp(-(s.x * Math.cos(th2) - s.z * Math.sin(th2)) * 0.5, -0.3, 0.3);
                M.rudders[i].rotation.x += (want - M.rudders[i].rotation.x) * k;
            }
            return;
        }
        if (!M.vanes) {
            // solid motor: the whole nozzle gimbals (opposite to the turn), fins trail it
            M.nozzle.rotation.x += (clamp(-s.x * 0.09, -0.08, 0.08) - M.nozzle.rotation.x) * k;
            M.nozzle.rotation.z += (clamp(-s.z * 0.09, -0.08, 0.08) - M.nozzle.rotation.z) * k;
            for (let i = 0; i < 4; i++) {
                const th2 = i * Math.PI / 2 + Math.PI / 4;
                M.rudders[i].rotation.x = clamp((s.x * Math.cos(th2) - s.z * Math.sin(th2)) * 0.25, -0.25, 0.25) * (this.thrusting ? 1 : 0.3);
            }
            return;
        }
        for (let i = 0; i < 4; i++) {
            const th = i * Math.PI / 2;
            const want = clamp((s.x * Math.cos(th) - s.z * Math.sin(th)) * 0.32, -0.3, 0.3);
            this.vane[i] += (want - this.vane[i]) * k;
            M.vanes[i].rotation.x = this.vane[i];
            const th2 = th + Math.PI / 4;
            M.rudders[i].rotation.x = clamp((s.x * Math.cos(th2) - s.z * Math.sin(th2)) * 0.25, -0.25, 0.25) * (this.thrusting ? 1 : 0.3);
        }
    }

    // condensation collar while the missile goes transonic in humid low air
    _vaporCone() {
        const rho = airDensity(this.pos.y);
        if (this.mach < 0.88 || this.mach > 1.18 || rho < 0.55) return;
        const k = 1 - Math.abs(this.mach - 1.02) / 0.17;
        if (Math.random() > k) return;
        const side = _a.set(1, 0, 0).applyQuaternion(this.att), side2 = _b.crossVectors(this.dir, side);
        const n = 10;
        for (let i = 0; i < n; i++) {
            const ang = Math.random() * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
            const L = this.spec.len, along = rand(L * 0.36, L * 0.65), r = this.spec.r + 0.25 + (L * 0.65 - along) * 0.22;
            const ox = side.x * c + side2.x * s, oy = side.y * c + side2.y * s, oz = side.z * c + side2.z * s;
            FX.smoke.emit({
                x: this.pos.x + this.dir.x * along + ox * r, y: this.pos.y + this.dir.y * along + oy * r, z: this.pos.z + this.dir.z * along + oz * r,
                vx: this.vel.x * 0.92 + ox * 1.5, vy: this.vel.y * 0.92 + oy * 1.5, vz: this.vel.z * 0.92 + oz * 1.5,
                size: 0.5, size1: 1.3, life: rand(0.12, 0.22), a: 0.5 * k, r: 0.95, g: 0.96, b: 1.0, drag: 0.5, wind: 0, fadeIn: 0.05,
            });
        }
    }

    // Liftoff: the exhaust that has been pooling under the missile is flung out as a ring of dust,
    // sized to the missile, and a burst of burning propellant sparks is shaken loose.
    _liftoffBurst() {
        const gx = this.launcherPos.x, gz = this.launcherPos.z, gy = gnd(gx, gz);
        const sc = clamp(this.spec.len / 12, 0.5, 1.5), N = Math.round(46 * Math.min(1, FX.smoke.max / 8000) + 14);
        for (let i = 0; i < N; i++) {
            const a = (i / N) * Math.PI * 2 + Math.random() * 0.2, sp = (22 + Math.random() * 26) * sc;
            FX.smoke.emit({
                x: gx + Math.cos(a) * 3, y: gy + 0.8, z: gz + Math.sin(a) * 3,
                vx: Math.cos(a) * sp, vy: 1 + Math.random() * 3, vz: Math.sin(a) * sp,
                size: 3 * sc, size1: (16 + Math.random() * 12) * sc, grow: 0.45, life: 10 + Math.random() * 10,
                a: 0.55, r: 0.64, g: 0.57, b: 0.47, drag: 1.3, buoy: 1.2, wind: 0.2, heat: 0.2, cool: 2, fadeIn: 0.1, rotV: rand(-0.3, 0.3),
            });
        }
        if (this.spec.plume.solid) for (let i = 0; i < 26; i++) {
            const a = Math.random() * Math.PI * 2, sp = rand(8, 26);
            FX.spark.emit({ x: gx, y: gy + 1, z: gz, vx: Math.cos(a) * sp, vy: rand(6, 22), vz: Math.sin(a) * sp, size: 0.35, size1: 0.08, life: rand(0.8, 1.8), heat: 1, cool: 1.1, r: 1, g: 1, b: 1, a: 1, drag: 0.5, wind: 0, grav: 9.8 });
        }
    }

    _exhaust(dt, t, power, onPad) {
        const P = this.plume;
        const rho = airDensity(this.pos.y);
        const thin = 1 - rho;
        const agl = this.pos.y - gnd(this.pos.x, this.pos.z);
        P.grp.visible = true;
        P.grp.position.copy(this.pos);
        P.grp.quaternion.copy(this.model.root.quaternion);
        // plume expands in thin air (under-expanded nozzle)
        const exp = 1 + thin * 4.5;
        P.outer.scale.set(exp, 1 + thin * 1.2, exp);
        P.inner.scale.set(1 + thin * 0.8, 1, 1 + thin * 0.8);
        const flick = 0.9 + Math.random() * 0.2;
        for (const m of [P.inner, P.outer]) {
            m.material.uniforms.time.value = t;
            m.material.uniforms.intensity.value = power * flick;
            m.material.uniforms.thin.value = thin;
        }
        P.flare.position.set(0, -0.6, 0);
        // seen from the onboard body camera a few metres away, the glare sprite would fill the
        // frame as a hard disc: keep it small and faint for the rider
        const ride = this.camRide ? 0.3 : 1;
        P.flare.scale.setScalar((5 + 2.5 * Math.random()) * power * (1 + thin * 1.5) * ride);
        P.flare.material.opacity = 0.55 * ride;

        // nozzle position (world)
        const noz = _a.copy(this.dir).multiplyScalar(-0.3).add(this.pos);
        const back = _b.copy(this.dir).negate();

        if (this.light) {
            this.light.l.position.copy(noz).addScaledVector(back, 3);
            this.light.l.color.setRGB(...this.spec.light);
            this.light.l.distance = 340;
            this.light.l.intensity = 9000 * power * flick;
        }

        // trail: interpolate along the path so fast motion leaves no gaps
        const seg = _c.copy(noz).sub(this.lastNozzle);
        const len = seg.length();
        const spacing = FX.smoke.max < 4000 ? 1.1 : 0.6;
        this.trailAcc += len;
        const n = Math.min(18, Math.floor(this.trailAcc / spacing));
        const T = this.spec.trail;
        const sizeK = (1 + thin * 3.0) * T.size;
        for (let i = 0; i < n; i++) {
            const f = (i + Math.random()) / Math.max(1, n);
            const x = this.lastNozzle.x + seg.x * f, y = this.lastNozzle.y + seg.y * f, z = this.lastNozzle.z + seg.z * f;
            const ev = 6 + Math.random() * 8;
            // dense white Al2O3 smoke, hot (lit orange by the plume) near the nozzle
            FX.smoke.emit({
                x: x + back.x * 2.5, y: y + back.y * 2.5, z: z + back.z * 2.5,
                vx: back.x * ev + rand(-1.5, 1.5), vy: back.y * ev + rand(-1.5, 1.5), vz: back.z * ev + rand(-1.5, 1.5),
                size: 1.4 * sizeK, size1: (7 + Math.random() * 5) * sizeK, grow: 0.6,
                life: (FX.smoke.max < 4000 ? 16 : 34) + Math.random() * 12,
                a: T.a * (0.6 + rho * 0.4), r: T.r, g: T.g, b: T.b,
                drag: 1.2, wind: 0.08 + thin * 0.05, heat: 0.55, cool: 2.4, rotV: rand(-0.2, 0.2), fadeIn: 0.12,
            });
        }
        if (n > 0) { this.trailAcc -= n * spacing; this.lastNozzle.copy(noz); }
        if (len > spacing * 18) this.lastNozzle.copy(noz);
        // solid propellant sheds burning slag and aluminium droplets that arc away from the plume
        if (this.spec.plume.solid && rho > 0.15 && Math.random() < 0.55 * power) {
            const ev = 12 + Math.random() * 25;
            FX.spark.emit({
                x: noz.x + back.x * 2, y: noz.y + back.y * 2, z: noz.z + back.z * 2,
                vx: back.x * ev + this.vel.x * 0.5 + rand(-9, 9), vy: back.y * ev + this.vel.y * 0.5 + rand(-9, 9), vz: back.z * ev + this.vel.z * 0.5 + rand(-9, 9),
                size: 0.3, size1: 0.06, life: rand(0.7, 1.6), heat: 1, cool: 1.3, r: 1, g: 1, b: 1, a: 1, drag: 0.6, wind: 0, grav: 9.8,
            });
        }
        // hot exhaust core particles, spread along this frame's path segment
        for (let i = 0; i < 3; i++) {
            const ev = 30 + Math.random() * 25, f = Math.random();
            FX.fire.emit({
                x: noz.x + back.x * 1.5 - seg.x * f, y: noz.y + back.y * 1.5 - seg.y * f, z: noz.z + back.z * 1.5 - seg.z * f,
                vx: back.x * ev + this.vel.x * 0.6 + rand(-2, 2), vy: back.y * ev + this.vel.y * 0.6 + rand(-2, 2), vz: back.z * ev + this.vel.z * 0.6 + rand(-2, 2),
                size: 1.0 * power, size1: 2.6 * sizeK, life: 0.14 + Math.random() * 0.1, heat: 1, cool: 6, r: 1, g: 0.9, b: 0.8, a: 0.45, drag: 3, wind: 0,
            });
        }
        // ground blast: exhaust deflected along the ground → billowing dust/smoke clouds
        if (agl < 45) {
            const k = 1 - agl / 45;
            const cnt = Math.ceil(5 * k * power);
            const gx = this.launcherPos.x, gz = this.launcherPos.z, gy = gnd(gx, gz);
            for (let i = 0; i < cnt; i++) {
                const a = Math.random() * Math.PI * 2, sp = (18 + Math.random() * 26) * k;
                FX.smoke.emit({
                    x: gx + Math.cos(a) * 2, y: gy + 0.8, z: gz + Math.sin(a) * 2,
                    vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 3, vz: Math.sin(a) * sp,
                    size: 2.5, size1: 14 + Math.random() * 10, grow: 0.5, life: 12 + Math.random() * 14,
                    a: 0.6, r: 0.62, g: 0.55, b: 0.46, drag: 0.9, buoy: 2.0, wind: 0.15, heat: onPad ? 0.28 : 0.18, cool: 2.2, fadeIn: 0.2,
                });
            }
            if (Math.random() < 0.6 * k) FX.spark.emit({ x: gx, y: gy + 0.5, z: gz, vx: rand(-25, 25), vy: rand(2, 14), vz: rand(-25, 25), size: 0.3, size1: 0.1, life: rand(0.4, 1.0), heat: 1, cool: 1.5, r: 1, g: 1, b: 1, a: 1, drag: 0.8, wind: 0, grav: 9.8 });
        }
    }

    _reentryFX(dt, t) {
        const h = this.heat;
        const M = this.model;
        // ablative shield darkens (chars) with the integrated heat load; glows while hot
        const c = 1 - 0.62 * this.char;
        M.rvMat.color.setRGB(c, c * 0.97, c * 0.94);
        M.rvMat.emissive.setRGB(1.0, 0.45 + h * 0.2, 0.15 + h * 0.12);
        M.rvMat.emissiveIntensity = h * 5;
        if (!this.rvGlow) {
            this.rvGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.flare, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
            this.scene.add(this.rvGlow);
        }
        const tip = _a.copy(this.dir).multiplyScalar(this.spec.rvLen * 0.84).add(this.pos);
        this.rvGlow.position.copy(tip);
        this.rvGlow.scale.setScalar(12 + h * 40);
        this.rvGlow.material.opacity = Math.min(1, 0.4 + h * 0.8);
        this.rvGlow.material.color.setRGB(1, 0.6 + h * 0.15, 0.35 + h * 0.2);
        if (h > 0.05) {
            // ionised plasma wake (a meteor-like streak) + ablation smoke
            const n = Math.ceil(4 + h * 10);
            for (let i = 0; i < n; i++) {
                const f = Math.random() * 1.5;
                FX.fire.emit({
                    x: this.pos.x - this.vel.x * dt * f, y: this.pos.y + 1.2 - this.vel.y * dt * f, z: this.pos.z - this.vel.z * dt * f,
                    vx: this.vel.x * 0.2, vy: this.vel.y * 0.2, vz: this.vel.z * 0.2,
                    size: 2.2 + h * 3.5, size1: 0.4, life: 0.45 + h * 0.6, heat: Math.min(1, 0.55 + h * 0.3), cool: 2.2, r: 1, g: 1, b: 1, a: 0.85, drag: 2.5, wind: 0,
                });
            }
            if (Math.random() < 0.3 + h * 0.6) FX.smoke.emit({
                x: this.pos.x, y: this.pos.y + 1, z: this.pos.z, size: 0.8, size1: 3 + h * 4, life: 8 + Math.random() * 8,
                a: 0.3 * Math.min(1, 0.3 + h), r: 0.62, g: 0.6, b: 0.58, drag: 1.5, wind: 0.2, heat: 0.6, cool: 3,
            });
            // incandescent flakes of heat-shield material shed into the wake
            if (h > 0.7 && Math.random() < (h - 0.7) * 1.5) {
                const s = this.vel.length();
                FX.spark.emit({
                    x: this.pos.x + rand(-0.4, 0.4), y: this.pos.y + 1.5, z: this.pos.z + rand(-0.4, 0.4),
                    vx: this.vel.x * 0.55 + rand(-1, 1) * s * 0.05, vy: this.vel.y * 0.55 + rand(-1, 1) * s * 0.05, vz: this.vel.z * 0.55 + rand(-1, 1) * s * 0.05,
                    size: rand(0.3, 0.6), size1: 0.1, life: rand(0.3, 0.8), heat: 1, cool: 1.8, r: 1, g: 1, b: 1, a: 1, drag: 3.5, wind: 0, grav: 9.8,
                });
            }
        }
    }

    dispose() {
        this.scene.remove(this.plume.grp);
        this.scene.remove(this.model.root);
        if (this.rvGlow) this.scene.remove(this.rvGlow);
        if (this.light) { this.lights.release(this.light); this.light = null; }
    }
}
