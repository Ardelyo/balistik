import * as THREE from 'three';
import { J, basis } from '../game/player.js';

// ---------------------------------------------------------------------------
// News figures: the people of the KBN broadcast, dressed and drawn in more detail than the crowd.
//
// The crowd shares a few instanced meshes; the dozen people on air each get their own rig here,
// following the same 16-joint skeleton that civilians.js poses (sitting at a desk, standing at
// a lectern, holding a microphone). Every person has a wardrobe:
//   top      blazer / suit (with tie) / batik shirt / plain shirt / doctor's coat / press vest /
//            agency field vest, drawn as a canvas texture on a tapered torso
//   head     a face with eyes that blink, brows, lips that move with the voice, ears, and a hair
//            style: short, side part, receding grey, bob, or a hijab draped over the shoulders
//   extras   glasses, a lapel microphone, an earpiece, a press card on a lanyard, a press helmet,
//            a stethoscope
// All people, names and institutions are fictional.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V(), _b = V(), _c = V(), _p = V(), _s = V(1, 1, 1), _y = V(0, 1, 0);
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _HEAD_OFS = new THREE.Matrix4().makeTranslation(0, -0.03, 0);

const texCache = new Map();
function canvasTex(key, w, h, draw) {
    if (texCache.has(key)) return texCache.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    texCache.set(key, t);
    return t;
}
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const shade = (n, k) => { const c = new THREE.Color(n); c.multiplyScalar(k); return '#' + c.getHexString(); };

// ---------------------------------------------------------------- fabrics
// Torso texture: the cylinder's u runs around the body with the front at u = 0.5 (−Z).
function drawBatik(g, w, h, base, ink, accent) {
    g.fillStyle = hex(base); g.fillRect(0, 0, w, h);
    // kawung: four ovals around a dot, on a diagonal grid
    const s = 22;
    for (let y = -s; y < h + s; y += s) for (let x = -s; x < w + s; x += s) {
        const ox = x + ((y / s) % 2 ? s / 2 : 0);
        g.fillStyle = hex(ink);
        for (let k = 0; k < 4; k++) {
            const a = k * Math.PI / 2 + Math.PI / 4;
            g.beginPath(); g.ellipse(ox + Math.cos(a) * 5.5, y + Math.sin(a) * 5.5, 5, 2.6, a, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = hex(accent); g.beginPath(); g.arc(ox, y, 1.6, 0, Math.PI * 2); g.fill();
    }
    // parang band at the hem
    g.strokeStyle = hex(accent); g.lineWidth = 3;
    for (let x = -h; x < w; x += 14) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 30, h - 30); g.stroke(); }
}
function torsoTex(o) {
    const key = `torso:${o.top}:${o.topCol}:${o.innerCol}:${o.tie || 0}:${o.text || ''}`;
    return canvasTex(key, 512, 256, (g, w, h) => {
        const cx = w / 2;
        const seam = (x) => { g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); };
        if (o.top === 'batik') {
            drawBatik(g, w, h, o.topCol, o.ink ?? 0x2a1608, o.accent ?? 0xd9b46a);
            // placket and buttons
            g.fillStyle = shade(o.topCol, 0.8); g.fillRect(cx - 6, 0, 12, h);
            g.fillStyle = '#e8dcc0'; for (let y = 30; y < h; y += 48) { g.beginPath(); g.arc(cx, y, 3.5, 0, Math.PI * 2); g.fill(); }
            // pocket
            g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(cx + 40, 58, 46, 52);
            return;
        }
        if (o.top === 'shirt') {
            g.fillStyle = hex(o.topCol); g.fillRect(0, 0, w, h);
            if (o.check) { g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 2; for (let x = 0; x < w; x += 14) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y < h; y += 14) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }
            g.fillStyle = shade(o.topCol, 0.85); g.fillRect(cx - 5, 0, 10, h);
            g.fillStyle = '#f2f2f2'; for (let y = 30; y < h; y += 46) { g.beginPath(); g.arc(cx, y, 3, 0, Math.PI * 2); g.fill(); }
            g.strokeStyle = 'rgba(0,0,0,.3)'; g.lineWidth = 2; g.strokeRect(cx + 38, 56, 44, 48);
            if (o.logo) { g.fillStyle = o.logo; g.fillRect(cx - 92, 62, 40, 14); }
            return;
        }
        if (o.top === 'pressvest' || o.top === 'fieldvest') {
            const vest = o.top === 'pressvest' ? 0x1b2c4a : 0xe8641e;
            // the shirt shows in the shoulders and at the neck
            g.fillStyle = hex(o.innerCol); g.fillRect(0, 0, w, h);
            g.fillStyle = hex(vest); g.fillRect(0, 22, w, h - 22);
            g.fillStyle = hex(o.innerCol); g.beginPath(); g.moveTo(cx - 40, 0); g.lineTo(cx, 60); g.lineTo(cx + 40, 0); g.fill();
            g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3;
            for (const x of [cx - 120, cx + 120, 6, w - 6]) seam(x);
            // pouches, velcro and reflective strip
            g.fillStyle = shade(vest, 0.75); for (const x of [cx - 110, cx + 50]) g.fillRect(x, 150, 60, 70);
            if (o.top === 'fieldvest') { g.fillStyle = '#d8dde0'; g.fillRect(0, 128, w, 12); g.fillRect(0, 200, w, 8); }
            const txt = o.text || (o.top === 'pressvest' ? 'PERS' : '');
            if (txt) {
                g.fillStyle = '#f4f4f0'; g.textAlign = 'center'; g.textBaseline = 'middle';
                g.font = '900 46px Arial'; g.fillText(txt, cx, 108);
                // back: the text is split over the seam at u = 0 / 1
                g.font = '900 60px Arial'; g.fillText(txt, 0, 120); g.fillText(txt, w, 120);
            }
            return;
        }
        if (o.top === 'coat') {
            // doctor's coat over a shirt and tie
            g.fillStyle = '#f4f5f2'; g.fillRect(0, 0, w, h);
            g.fillStyle = hex(o.innerCol); g.beginPath(); g.moveTo(cx - 34, 0); g.lineTo(cx, 120); g.lineTo(cx + 34, 0); g.fill();
            if (o.tie) { g.fillStyle = hex(o.tie); g.beginPath(); g.moveTo(cx - 6, 8); g.lineTo(cx + 6, 8); g.lineTo(cx + 9, 100); g.lineTo(cx, 116); g.lineTo(cx - 9, 100); g.fill(); }
            g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 3;
            g.beginPath(); g.moveTo(cx - 34, 0); g.lineTo(cx - 6, 128); g.lineTo(cx - 6, h); g.stroke();
            g.beginPath(); g.moveTo(cx + 34, 0); g.lineTo(cx + 6, 128); g.stroke();
            g.strokeRect(cx + 46, 78, 46, 40);
            g.fillStyle = '#2a5db0'; g.fillRect(cx + 52, 70, 5, 22);              // a pen in the pocket
            g.fillStyle = '#2a3a5a'; g.font = '700 13px Arial'; g.textAlign = 'center'; g.fillText('RSUD', cx - 70, 96);
            return;
        }
        // blazer / suit
        const jc = o.topCol;
        g.fillStyle = hex(jc); g.fillRect(0, 0, w, h);
        // a faint weave
        g.fillStyle = 'rgba(255,255,255,.025)'; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
        const depth = o.top === 'suit' ? 140 : 120;
        g.fillStyle = hex(o.innerCol); g.beginPath(); g.moveTo(cx - 46, 0); g.lineTo(cx, depth); g.lineTo(cx + 46, 0); g.fill();
        if (o.tie) {
            g.fillStyle = hex(o.tie); g.beginPath(); g.moveTo(cx - 7, 6); g.lineTo(cx + 7, 6); g.lineTo(cx + 10, depth - 22); g.lineTo(cx, depth - 6); g.lineTo(cx - 10, depth - 22); g.fill();
            g.fillStyle = shade(o.tie, 0.7); g.fillRect(cx - 7, 4, 14, 12);
            g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2; for (let y = 24; y < depth; y += 14) { g.beginPath(); g.moveTo(cx - 9, y); g.lineTo(cx + 9, y + 8); g.stroke(); }
        }
        // lapels
        g.fillStyle = shade(jc, 0.78);
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 46, 0); g.lineTo(cx + s * 70, 34); g.lineTo(cx + s * 50, 46); g.lineTo(cx + s * 6, depth); g.lineTo(cx + s * 2, depth - 6); g.fill(); }
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(cx, depth); g.lineTo(cx, h); g.stroke();
        // buttons, pocket flaps, breast pocket with a pin
        g.fillStyle = shade(jc, 0.5); for (const y of [depth + 22, depth + 70]) { g.beginPath(); g.arc(cx + 8, y, 5, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = shade(jc, 0.7); g.fillRect(cx - 120, depth + 60, 60, 8); g.fillRect(cx + 60, depth + 60, 60, 8); g.fillRect(cx - 104, 70, 48, 6);
        if (o.pin) { g.fillStyle = '#d4af37'; g.beginPath(); g.arc(cx - 80, 56, 6, 0, Math.PI * 2); g.fill(); g.fillStyle = '#b3172a'; g.fillRect(cx - 83, 54, 6, 3); }
        for (const x of [cx - 128, cx + 128]) seam(x);
    });
}
function helmetTex() {
    return canvasTex('helmet', 256, 128, (g, w, h) => {
        g.fillStyle = '#1b2c4a'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#f4f4f0'; g.font = '900 30px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('PERS', w * 0.5, h * 0.62); g.fillText('PERS', w * 0.0, h * 0.62); g.fillText('PERS', w * 1.0, h * 0.62);
        g.fillText('PERS', w * 0.25, h * 0.62); g.fillText('PERS', w * 0.75, h * 0.62);
    });
}
function cardTex(name) {
    return canvasTex('card:' + name, 128, 180, (g, w, h) => {
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, 40);
        g.fillStyle = '#fff'; g.font = '900 26px Arial'; g.textAlign = 'center'; g.fillText('KBN', w / 2, 30);
        g.fillStyle = '#c9ced6'; g.fillRect(34, 52, 60, 70);
        g.fillStyle = '#0b1424'; g.font = '700 12px Arial'; g.fillText(name, w / 2, 142); g.fillText('PERS', w / 2, 162);
    });
}

// ---------------------------------------------------------------- one person
const std = (color, rough = 0.7, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });

class Figure {
    constructor(scene, c, o) {
        this.c = c; this.o = o;
        this.root = new THREE.Group(); scene.add(this.root);
        this.blinkT = 2 + Math.random() * 3; this.blink = 0;
        this.nodT = Math.random() * 10;
        this.mat = {
            skin: std(o.skin, 0.62),
            top: new THREE.MeshStandardMaterial({ map: torsoTex(o), roughness: o.top === 'pressvest' || o.top === 'fieldvest' ? 0.9 : 0.75 }),
            sleeve: std(o.top === 'pressvest' || o.top === 'fieldvest' ? o.innerCol : o.top === 'coat' ? 0xf4f5f2 : o.topCol, 0.8),
            cuff: std(o.innerCol, 0.6),
            pants: std(o.pants, 0.8),
            shoe: std(0x15120f, 0.35, { metalness: 0.2 }),
            hair: std(o.hairCol, 0.75),
            hijab: std(o.hijabCol ?? 0xd9c3b0, 0.95),
            dark: std(0x120d0b, 0.5),
            white: std(0xf4f1ea, 0.35),
            iris: std(o.eye ?? 0x3a2414, 0.4),
            lip: std(o.lip ?? 0x9a5848, 0.55),
            black: std(0x111214, 0.45, { metalness: 0.3 }),
        };
        if (o.top === 'batik') this.mat.sleeve = new THREE.MeshStandardMaterial({ map: torsoTex(o), roughness: 0.75 });
        const M = this.mat;
        const mesh = (geo, mat, parent = this.root) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; parent.add(m); return m; };
        // ---- body
        const vest = o.top === 'pressvest' || o.top === 'fieldvest';
        const tg = new THREE.CylinderGeometry(1, 0.84, 1, 20, 1, false); tg.rotateY(Math.PI);   // seam at the back
        this.torso = mesh(tg, M.top);
        this.torsoS = vest ? V(0.215, 0.53, 0.135) : V(0.205, 0.52, 0.118);
        this.shoulder = [mesh(new THREE.SphereGeometry(1, 14, 10), M.sleeve), mesh(new THREE.SphereGeometry(1, 14, 10), M.sleeve)];
        this.pelvis = mesh(new THREE.CylinderGeometry(1, 1, 1, 16), M.pants);
        this.coatSkirt = o.top === 'coat' || o.long ? mesh(new THREE.CylinderGeometry(1, 1.12, 1, 16, 1, true), o.top === 'coat' ? std(0xf4f5f2, 0.8, { side: THREE.DoubleSide }) : std(o.topCol, 0.8, { side: THREE.DoubleSide })) : null;
        this.limbs = [];
        const lg = new THREE.CylinderGeometry(1, 0.9, 1, 12);
        // upper arm, forearm (sleeves), upper leg, lower leg
        for (let i = 0; i < 2; i++) this.limbs.push(mesh(lg, M.sleeve), mesh(lg, M.sleeve));
        for (let i = 0; i < 2; i++) this.limbs.push(mesh(lg, M.pants), mesh(lg, M.pants));
        this.elbow = [mesh(new THREE.SphereGeometry(1, 10, 8), M.sleeve), mesh(new THREE.SphereGeometry(1, 10, 8), M.sleeve)];
        this.knee = [mesh(new THREE.SphereGeometry(1, 10, 8), M.pants), mesh(new THREE.SphereGeometry(1, 10, 8), M.pants)];
        this.cuffs = [mesh(new THREE.CylinderGeometry(1, 1, 1, 12), M.cuff), mesh(new THREE.CylinderGeometry(1, 1, 1, 12), M.cuff)];
        this.hands = [];
        for (let i = 0; i < 2; i++) {
            const h = new THREE.Group(); this.root.add(h);
            mesh(new THREE.BoxGeometry(0.075, 0.09, 0.03), M.skin, h).position.set(0, -0.045, 0);
            const th = mesh(new THREE.BoxGeometry(0.022, 0.05, 0.022), M.skin, h); th.position.set(i ? -0.04 : 0.04, -0.035, -0.012); th.rotation.z = i ? -0.5 : 0.5;
            const fi = mesh(new THREE.BoxGeometry(0.07, 0.045, 0.026), M.skin, h); fi.position.set(0, -0.11, 0.004); fi.rotation.x = 0.35;
            this.hands.push(h);
        }
        this.shoes = [mesh(new THREE.BoxGeometry(0.1, 0.075, 0.27), M.shoe), mesh(new THREE.BoxGeometry(0.1, 0.075, 0.27), M.shoe)];
        this.neck = mesh(new THREE.CylinderGeometry(1, 1.1, 1, 12), M.skin);
        // collar (shirt) and tie knot visible above the jacket
        this.collar = o.top !== 'pressvest' && o.top !== 'fieldvest' && o.hair !== 'hijab' ? mesh(new THREE.CylinderGeometry(0.058, 0.066, 0.045, 14, 1, true), std(o.innerCol, 0.6, { side: THREE.DoubleSide })) : null;
        // ---- head
        this.head = new THREE.Group(); this.root.add(this.head);
        this.buildHead();
        // ---- extras
        this.extras = new THREE.Group(); this.root.add(this.extras);       // on the torso frame
        if (o.lapel) { const m = mesh(new THREE.CapsuleGeometry(0.007, 0.016, 4, 8), M.black, this.extras); m.position.set(-0.06, 0.17, -0.125); }
        if (o.lanyard) {
            const r = mesh(new THREE.TorusGeometry(0.1, 0.006, 6, 24, Math.PI * 0.9), std(0xc8102e, 0.7), this.extras); r.position.set(0, 0.2, -0.1); r.rotation.set(-0.35, 0, Math.PI * 1.05);
            const card = mesh(new THREE.PlaneGeometry(0.06, 0.085), new THREE.MeshStandardMaterial({ map: cardTex(o.card || 'KBN'), roughness: 0.4 }), this.extras); card.position.set(0, 0.05, -0.142); card.rotation.y = Math.PI;
        }
        if (o.stetho) {
            const t = mesh(new THREE.TorusGeometry(0.085, 0.006, 6, 24, Math.PI * 1.2), std(0x1a1a1c, 0.5), this.extras); t.position.set(0, 0.2, -0.06); t.rotation.set(-1.0, 0, Math.PI * 0.4);
            const d = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 12), std(0xb8bcc2, 0.3, { metalness: 0.8 }), this.extras); d.position.set(0.05, 0.06, -0.125); d.rotation.x = Math.PI / 2;
        }
        if (o.mic) {
            // a hand microphone with the channel's cube on it
            this.micG = new THREE.Group(); this.root.add(this.micG);
            mesh(new THREE.CylinderGeometry(0.014, 0.011, 0.2, 12), M.black, this.micG).position.y = 0.04;
            mesh(new THREE.SphereGeometry(0.03, 14, 10), std(0x2a2b2e, 0.95), this.micG).position.y = 0.165;
            const cube = canvasTex('micflag', 128, 128, (g, w, h) => { g.fillStyle = '#c8102e'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 52px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KBN', w / 2, h / 2 + 3); });
            mesh(new THREE.BoxGeometry(0.06, 0.05, 0.06), new THREE.MeshStandardMaterial({ map: cube, roughness: 0.5 }), this.micG).position.y = 0.11;
        }
        if (o.hijab) {
            // the drape of a hijab over the neck and shoulders
            const dr = mesh(new THREE.CylinderGeometry(0.07, 0.175, 0.15, 22, 1, true), std(o.hijabCol, 0.95, { side: THREE.DoubleSide }), this.extras);
            dr.position.set(0, 0.29, 0.0); dr.scale.set(1, 1, 0.75);
            const fold = mesh(new THREE.ConeGeometry(0.1, 0.16, 18, 1, true), std(o.hijabCol, 0.95, { side: THREE.DoubleSide }), this.extras);
            fold.position.set(0, 0.15, -0.075); fold.rotation.x = Math.PI; fold.scale.set(1, 1, 0.45);
        }
    }

    buildHead() {
        const o = this.o, M = this.mat, H = this.head;
        const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1, p = H) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); k.scale.set(sx, sy, sz); k.frustumCulled = false; p.add(k); return k; };
        const S = (r, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);
        // skull, cheeks and jaw (face points to −Z)
        add(S(0.1, 26, 20), M.skin, 0, 0.012, 0.004, 0.86, 1.06, 1.0);
        add(S(0.07, 20, 14), M.skin, 0, -0.038, -0.02, 0.92, 0.84, 0.95);
        const chin = add(S(0.026, 14, 10), M.skin, 0, -0.084, -0.046, 1.25, 0.75, 1.0);
        if (!o.fem && o.beard) add(S(0.034, 14, 10), M.hair, 0, -0.092, -0.05, 1.32, 0.7, 1.02);
        for (const s of [-1, 1]) {
            add(S(0.019, 12, 10), M.skin, s * 0.088, 0.0, 0.0, 0.45, 1.0, 0.75);             // ear
            // eye: white, iris, pupil, and a lid that closes to blink
            add(S(0.0145, 14, 10), M.white, s * 0.032, 0.016, -0.083, 1.25, 0.72, 0.6);
            add(S(0.0075, 12, 10), M.iris, s * 0.032, 0.016, -0.0905, 1, 1, 0.5);
            add(S(0.0036, 8, 6), M.dark, s * 0.032, 0.016, -0.0935);
            const lid = add(new THREE.SphereGeometry(0.0158, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), M.skin, s * 0.032, 0.018, -0.082, 1.25, 0.25, 0.68);
            (this.lids ||= []).push(lid);
            const brow = add(new THREE.BoxGeometry(0.03, 0.0055, 0.008), M.hair, s * 0.034, 0.039, -0.091); brow.rotation.z = -s * 0.12;
            (this.brows ||= []).push(brow);
        }
        // nose: bridge, tip and wings
        const bridge = add(new THREE.BoxGeometry(0.014, 0.038, 0.016), M.skin, 0, 0.0, -0.095); bridge.rotation.x = -0.25;
        add(S(0.012, 12, 10), M.skin, 0, -0.018, -0.104, 1.1, 0.9, 1);
        for (const s of [-1, 1]) add(S(0.0085, 10, 8), M.skin, s * 0.011, -0.021, -0.098);
        // mouth: a dark opening between two lips; the lower lip and jaw drop as they speak
        this.mouth = add(new THREE.BoxGeometry(0.03, 0.004, 0.006), M.dark, 0, -0.049, -0.089);
        add(new THREE.BoxGeometry(0.033, 0.0065, 0.01), M.lip, 0, -0.0445, -0.091);
        this.lowLip = add(new THREE.BoxGeometry(0.03, 0.007, 0.01), M.lip, 0, -0.054, -0.09);
        this.chin = chin;
        // ---- hair
        const hs = o.hair;
        if (hs === 'hijab') {
            // a hijab: a close cover around the head that leaves the face open, pinned under the chin
            const cov = new THREE.SphereGeometry(0.118, 30, 20, Math.PI * 1.5 + 0.62, Math.PI * 2 - 1.24, 0, Math.PI * 0.86);
            add(cov, M.hijab, 0, 0.012, 0.012, 0.9, 1.12, 1.02);
            add(new THREE.TorusGeometry(0.072, 0.014, 8, 26, Math.PI), M.hijab, 0, -0.03, -0.052, 1.05, 1.25, 1).rotation.set(0, 0, Math.PI);
            add(S(0.024, 12, 8), M.hijab, 0, -0.11, -0.04, 1.6, 0.8, 1.1);
            // a band across the forehead
            add(new THREE.TorusGeometry(0.094, 0.009, 6, 26, Math.PI * 0.9), M.hijab, 0, 0.056, -0.012, 0.92, 1, 1).rotation.set(Math.PI / 2 - 0.25, 0, Math.PI * 0.05);
        } else if (hs === 'receding') {
            add(new THREE.SphereGeometry(0.104, 22, 12, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.32), M.hair, 0, 0.012, 0.02, 0.9, 1.07, 0.98);
            add(new THREE.SphereGeometry(0.104, 22, 10, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.12, Math.PI * 0.35), M.hair, 0, 0.012, 0.012, 0.9, 1.06, 1.0);
        } else if (hs === 'bob') {
            add(new THREE.SphereGeometry(0.112, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair, 0, 0.018, 0.006, 0.93, 1.06, 1.03);
            const back = add(new THREE.CylinderGeometry(0.105, 0.11, 0.11, 24, 1, true, Math.PI * 0.5 - 1.95, Math.PI * 2 - 2.2), std(o.hairCol, 0.75, { side: THREE.DoubleSide }), 0, -0.04, 0.008, 0.95, 1, 1);
            back.rotation.y = Math.PI;
            const fr = add(new THREE.BoxGeometry(0.13, 0.03, 0.03), M.hair, 0.012, 0.075, -0.08); fr.rotation.z = -0.25; fr.rotation.x = -0.3;
        } else if (hs === 'bun') {
            add(new THREE.SphereGeometry(0.11, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), M.hair, 0, 0.016, 0.004, 0.92, 1.05, 1.02);
            add(S(0.042, 14, 10), M.hair, 0, 0.03, 0.11);
        } else {
            // short, with a side part
            add(new THREE.SphereGeometry(0.108, 26, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), M.hair, 0, 0.02, 0.006, 0.92, 1.04, 1.02);
            add(new THREE.SphereGeometry(0.105, 22, 12, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.35, Math.PI * 0.3), M.hair, 0, 0.012, 0.004, 0.9, 1.03, 1.0);
            const q = add(new THREE.BoxGeometry(0.1, 0.022, 0.05), M.hair, -0.012, 0.096, -0.04); q.rotation.z = 0.18; q.rotation.x = -0.25;
            for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.008, 0.03, 0.03), M.hair, s * 0.087, 0.026, -0.008);  // sideburns
        }
        // ---- glasses: rectangular frames with temples
        if (o.glasses) {
            const fm = std(o.glassCol ?? 0x1b1b1d, 0.35, { metalness: 0.5 });
            const glass = new THREE.MeshStandardMaterial({ color: 0xcfe0ee, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.18 });
            for (const s of [-1, 1]) {
                const x = s * 0.033, z = -0.1;
                add(new THREE.BoxGeometry(0.036, 0.003, 0.003), fm, x, 0.031, z);
                add(new THREE.BoxGeometry(0.034, 0.0025, 0.003), fm, x, 0.002, z);
                add(new THREE.BoxGeometry(0.0028, 0.03, 0.003), fm, x - 0.0175, 0.016, z);
                add(new THREE.BoxGeometry(0.0028, 0.03, 0.003), fm, x + 0.0175, 0.016, z);
                add(new THREE.PlaneGeometry(0.034, 0.028), glass, x, 0.016, z - 0.001).rotation.y = Math.PI;
                add(new THREE.BoxGeometry(0.003, 0.003, 0.1), fm, s * 0.052, 0.026, -0.05);
            }
            add(new THREE.BoxGeometry(0.014, 0.0028, 0.003), fm, 0, 0.026, -0.101);
        }
        if (o.earpiece) {
            const w = add(new THREE.TorusGeometry(0.014, 0.0022, 5, 14, Math.PI * 1.4), std(0xe8e4dc, 0.3, { transparent: true, opacity: 0.75 }), 0.089, -0.012, 0.004);
            w.rotation.y = Math.PI / 2;
            add(new THREE.CylinderGeometry(0.0018, 0.0018, 0.12, 5), std(0xe8e4dc, 0.3, { transparent: true, opacity: 0.6 }), 0.084, -0.08, 0.02).rotation.x = 0.25;
        }
        if (o.helmet) {
            this.helmet = new THREE.Group(); H.add(this.helmet);
            const hm = new THREE.MeshStandardMaterial({ map: helmetTex(), roughness: 0.55 });
            add(new THREE.SphereGeometry(0.135, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hm, 0, 0.03, 0.01, 0.95, 1.0, 1.06, this.helmet);
            add(new THREE.CylinderGeometry(0.14, 0.145, 0.018, 26), std(0x14223c, 0.6), 0, 0.03, 0.01, 0.95, 1, 1.06, this.helmet);
            add(new THREE.BoxGeometry(0.004, 0.08, 0.012), std(0x111111, 0.7), 0.1, -0.03, 0.0, 1, 1, 1, this.helmet);
            add(new THREE.BoxGeometry(0.004, 0.08, 0.012), std(0x111111, 0.7), -0.1, -0.03, 0.0, 1, 1, 1, this.helmet);
            this.helmet.visible = false;
        }
    }

    // put a cylinder between two points
    seg(m, a, b, r, rb) {
        _a.subVectors(b, a); const len = _a.length() || 1e-4;
        _q.setFromUnitVectors(_y, _a.multiplyScalar(1 / len));
        _p.addVectors(a, b).multiplyScalar(0.5);
        m.position.copy(_p); m.quaternion.copy(_q); m.scale.set(r, len, rb ?? r);
    }
    ball(m, p, r) { m.position.copy(p); m.quaternion.identity(); m.scale.set(r, r, r); }

    update(t, dt, talk, voice) {
        const c = this.c, Jt = c.joints, o = this.o;
        this.root.visible = !c.hidden;
        if (!this.root.visible) return;
        // torso frame
        _a.subVectors(Jt[J.RSH], Jt[J.LSH]); _b.subVectors(Jt[J.NECK], Jt[J.PELVIS]); basis(_a, _b, _m);
        _c.lerpVectors(Jt[J.CHEST], Jt[J.NECK], -0.08);
        _m.decompose(_p, _q, _s);
        this.torso.position.copy(_c); this.torso.quaternion.copy(_q); this.torso.scale.copy(this.torsoS);
        this.extras.position.copy(_c); this.extras.quaternion.copy(_q); this.extras.scale.set(1, 1, 1);
        this.pelvis.position.copy(Jt[J.PELVIS]); this.pelvis.quaternion.copy(_q); this.pelvis.scale.set(0.165, 0.2, 0.11);
        if (this.coatSkirt) {
            this.coatSkirt.position.copy(Jt[J.PELVIS]).addScaledVector(_b.normalize(), -0.1); this.coatSkirt.quaternion.copy(_q); this.coatSkirt.scale.set(0.18, 0.32, 0.125);
        }
        // arms and legs
        const pairs = [[J.LSH, J.LEL, 0.05, 0.045], [J.LEL, J.LHA, 0.044, 0.036], [J.RSH, J.REL, 0.05, 0.045], [J.REL, J.RHA, 0.044, 0.036],
            [J.LHIP, J.LKN, 0.075, 0.068], [J.LKN, J.LFO, 0.058, 0.05], [J.RHIP, J.RKN, 0.075, 0.068], [J.RKN, J.RFO, 0.058, 0.05]];
        for (let i = 0; i < pairs.length; i++) {
            const [a, b, r] = pairs[i];
            // a sleeve stops short of the wrist so the cuff and hand show
            if (b === J.LHA || b === J.RHA) { _c.lerpVectors(Jt[a], Jt[b], 0.86); this.seg(this.limbs[i], Jt[a], _c, r); }
            else this.seg(this.limbs[i], Jt[a], Jt[b], r);
        }
        this.ball(this.shoulder[0], Jt[J.LSH], 0.052); this.ball(this.shoulder[1], Jt[J.RSH], 0.052);
        this.ball(this.elbow[0], Jt[J.LEL], 0.047); this.ball(this.elbow[1], Jt[J.REL], 0.047);
        this.ball(this.knee[0], Jt[J.LKN], 0.07); this.ball(this.knee[1], Jt[J.RKN], 0.07);
        for (let s = 0; s < 2; s++) {
            const el = Jt[s ? J.REL : J.LEL], ha = Jt[s ? J.RHA : J.LHA];
            _c.lerpVectors(el, ha, 0.86); _p.lerpVectors(el, ha, 0.93);
            this.seg(this.cuffs[s], _c, _p, 0.039);
            // the hand hangs from the wrist along the forearm, palm inwards
            const h = this.hands[s];
            _a.subVectors(ha, el).normalize();
            h.position.copy(ha).addScaledVector(_a, -0.02);
            _q.setFromUnitVectors(_y.set(0, -1, 0), _a); _y.set(0, 1, 0);
            h.quaternion.copy(_q);
            // shoes
            const kn = Jt[s ? J.RKN : J.LKN], fo = Jt[s ? J.RFO : J.LFO];
            _a.subVectors(Jt[J.RHIP], Jt[J.LHIP]); _b.subVectors(kn, fo); basis(_a, _b, _m2);
            _c.set(0, -0.03, -0.06).applyMatrix4(_m.copy(_m2).setPosition(0, 0, 0));
            _m2.decompose(_p, _q, _s);
            this.shoes[s].position.copy(fo).add(_c); this.shoes[s].quaternion.copy(_q);
        }
        // neck and head
        this.seg(this.neck, Jt[J.NECK], Jt[J.HEAD], 0.042);
        _a.subVectors(Jt[J.RSH], Jt[J.LSH]); _b.subVectors(Jt[J.HEAD], Jt[J.NECK]); basis(_a, _b, _m);
        _m2.copy(_m).setPosition(Jt[J.HEAD]).multiply(_HEAD_OFS);
        _m2.decompose(this.head.position, this.head.quaternion, _s);
        // small living motion: nods and turns while talking, a glance now and then
        this.nodT += dt;
        const k = this.nodT, tk = talk ? 1 : 0.35;
        _e.set(Math.sin(k * 1.7) * 0.035 * tk + Math.sin(k * 0.43) * 0.02, Math.sin(k * 0.61) * 0.05 + Math.sin(k * 1.3) * 0.02 * tk, Math.sin(k * 0.37) * 0.025);
        _q.setFromEuler(_e); this.head.quaternion.multiply(_q);
        this.head.scale.setScalar(0.97);
        if (this.collar) { this.collar.position.copy(Jt[J.NECK]).lerp(Jt[J.HEAD], 0.05); this.collar.quaternion.copy(this.torso.quaternion); }
        // blink
        this.blinkT -= dt;
        if (this.blinkT <= 0) { this.blink = 0.14; this.blinkT = 2.2 + Math.random() * 3.8; }
        this.blink = Math.max(0, this.blink - dt);
        const lid = this.blink > 0 ? 1 : 0.25;
        for (const l of this.lids) { l.scale.y = lid; l.position.y = lid > 0.5 ? 0.016 : 0.018; }
        // the mouth follows the voice (word boundaries) or a speech-like rhythm
        let open = 0;
        if (talk) {
            if (voice != null) open = Math.max(0, 1 - (t - voice) / 0.22) * (0.6 + 0.4 * Math.abs(Math.sin(t * 19)));
            else open = Math.max(0, Math.sin(t * 13 + c.id) * Math.sin(t * 3.1 + c.id * 1.7)) * 0.9 + Math.max(0, Math.sin(t * 21)) * 0.15;
        }
        this.mouth.scale.y = 1 + open * 3.2;
        this.lowLip.position.y = -0.054 - open * 0.006;
        this.chin.position.y = -0.088 - open * 0.004;
        const br = talk ? Math.max(0, Math.sin(t * 2.3 + c.id)) * 0.003 : 0;
        for (const b of this.brows) b.position.y = 0.039 + br;
        if (this.helmet) this.helmet.visible = !!c.helmetOn;
        if (this.micG) {
            const h = Jt[J.RHA]; _a.subVectors(Jt[J.RHA], Jt[J.REL]).normalize();
            this.micG.position.copy(h); this.micG.quaternion.setFromUnitVectors(_y, _b.copy(_a).lerp(_y, 0.6).normalize());
        }
    }
    dispose() {
        this.root.parent && this.root.parent.remove(this.root);
        this.root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); } });
    }
}

// ---------------------------------------------------------------- the cast
export class NewsFigures {
    constructor(scene) { this.scene = scene; this.list = []; }
    attach(c, outfit) {
        const old = this.list.find(f => f.c === c);
        if (old) { old.dispose(); this.list.splice(this.list.indexOf(old), 1); }
        const f = new Figure(this.scene, c, outfit);
        c.dressed = true;
        this.list.push(f);
        return f;
    }
    detachAll() { for (const f of this.list) { f.dispose(); f.c.dressed = false; } this.list.length = 0; }
    update(t, dt, voice) {
        for (const f of this.list) {
            const S = f.c.script, talk = !!(S && S.talk && !S.broken);
            f.update(t, dt, talk, talk && voice && voice.who === f.c ? voice.t : null);
        }
    }
}
