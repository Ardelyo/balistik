import * as THREE from 'three';
import { gnd } from './config.js';
import { PLACES } from './roads.js';

// ---------------------------------------------------------------------------
// Facilities the emergency services work from, and the props they put down at a scene.
//   RSUD Utara        the hospital: a three-storey block, emergency entrance with a canopy and a
//                     red-cross sign, an ambulance bay
//   Posko pengungsian the evacuation camp: rows of tents, a banner, a public kitchen, water tanks
//   Polsek, Pos SAR, Markas batalyon: small compounds with a sign, a flagpole and a yard
//   Roadblock         police barrier, cones and a sign, put across a road near a scene
// All names are fictional.
// ---------------------------------------------------------------------------

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const std = (color, r = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: r, ...extra });
function tex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function sign(text, sub, bg, fg = '#fff', w = 512, h = 128) {
    return tex(w, h, (g) => {
        g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
        g.fillStyle = fg; g.textAlign = 'center'; g.font = `900 ${sub ? 50 : 60}px Arial`; g.fillText(text, w / 2, sub ? 62 : 84);
        if (sub) { g.font = '700 28px Arial'; g.fillText(sub, w / 2, 104); }
    });
}
function windows(w, h, floors, base, glass = '#5f7f9a') {
    return tex(256, 64 * floors, (g, W, H) => {
        g.fillStyle = base; g.fillRect(0, 0, W, H);
        for (let f = 0; f < floors; f++) for (let x = 14; x < W - 20; x += 40) { g.fillStyle = glass; g.fillRect(x, f * 64 + 16, 26, 30); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x, f * 64 + 16, 26, 4); }
    });
}

export class Facilities {
    constructor(scene, opts = {}) {
        this.scene = scene; this.group = new THREE.Group(); scene.add(this.group);
        this.spots = {};
        this._hospital(PLACES.rsud);
        this._camp(PLACES.posko);
        this._post(PLACES.polsek, 'POLSEK SIMPANG', 'KEPOLISIAN', '#3a2a1a', 0xd8cdb4);
        this._post(PLACES.sar, 'POS SAR GABUNGAN', 'PENCARIAN & PERTOLONGAN', '#e0661f', 0xeae6dc);
        this._post(PLACES.barak, 'MARKAS BATALYON 412', 'TENTARA NUSANTARA', '#3d4a2a', 0xc9c2a8, 1.6);
        this.group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.blocks = [];
    }
    _place(o, x, z, ry = 0) { o.position.set(x, gnd(x, z), z); o.rotation.y = ry; this.group.add(o); return o; }
    _box(g, m, x, y, z, w, h, d) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; }

    _hospital(P) {
        const g = new THREE.Group(), ry = Math.PI;
        const wall = std(0xf1f1ec, 0.85), win = new THREE.MeshStandardMaterial({ map: windows(40, 12, 3, '#efefe9'), roughness: 0.7 });
        this._box(g, [win, win, std(0x9aa0a6), wall, win, win], 0, 6, 0, 40, 12, 16);
        this._box(g, std(0x2b6cb0, 0.5), 0, 12.3, 0, 40.5, 0.6, 16.5);
        // emergency entrance with its canopy and sign
        this._box(g, std(0xdadad4), 0, 4.2, -11, 14, 0.4, 6);
        for (const x of [-6.5, 6.5]) this._box(g, std(0xc8c8c2), x, 2.1, -13.6, 0.4, 4.2, 0.4);
        const s = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.6), new THREE.MeshBasicMaterial({ map: sign('IGD · GAWAT DARURAT', 'RSUD UTARA', '#c8102e') }));
        s.position.set(0, 5.3, -14.05); s.rotation.y = Math.PI; g.add(s);
        const big = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshBasicMaterial({ map: sign('RSUD UTARA', 'RUMAH SAKIT UMUM DAERAH', '#1d4f91') }));
        big.position.set(0, 10.4, -8.06); big.rotation.y = Math.PI; g.add(big);
        // a red cross on the roof edge
        const cross = tex(128, 128, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#d0101e'; c.fillRect(48, 14, 32, 100); c.fillRect(14, 48, 100, 32); });
        const cr = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: cross })); cr.position.set(15, 14, -8.1); cr.rotation.y = Math.PI; g.add(cr);
        // ambulance bay markings
        const bay = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4 }));
        bay.rotation.x = -Math.PI / 2; bay.position.set(0, 0.15, -18); g.add(bay);
        // the road node is in front of the entrance; the building stands behind it
        this._place(g, P.x, P.z - 27, ry);
        this.spots.rsud = V(P.x, 0, P.z - 9); this.spots.rsudDoor = V(P.x, 0, P.z - 13);
    }
    _camp(P) {
        const g = new THREE.Group();
        const canvas = [std(0x2f5c9a, 0.95), std(0xe8e2d0, 0.95), std(0x3a6b3a, 0.95)];
        const tentG = new THREE.CylinderGeometry(0.01, 3.4, 3, 4, 1); tentG.rotateY(Math.PI / 4);
        let k = 0;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
            const t = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 4.5), canvas[k % 3]); t.position.set(-16 + c * 8, 1.1, -10 + r * 8); g.add(t);
            const roof = new THREE.Mesh(tentG, canvas[k % 3]); roof.position.set(-16 + c * 8, 3.6, -10 + r * 8); roof.scale.set(1.25, 0.8, 0.95); g.add(roof);
            k++;
        }
        // banner on two poles
        for (const x of [-9, 9]) this._box(g, std(0x777777, 0.4, { metalness: 0.6 }), x, 2.5, -17, 0.15, 5, 0.15);
        const ban = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.2), new THREE.MeshBasicMaterial({ map: sign('POSKO PENGUNGSIAN', 'DAPUR UMUM · LAYANAN KESEHATAN · INFORMASI KELUARGA', '#e0661f', '#fff', 1024, 128), side: THREE.DoubleSide }));
        ban.position.set(0, 4.2, -17); g.add(ban);
        // public kitchen: an open tent with a long table, and water tanks
        this._box(g, std(0xc0392b, 0.9), 24, 3, 0, 8, 0.2, 6);
        for (const [x, z] of [[20.2, -2.8], [27.8, -2.8], [20.2, 2.8], [27.8, 2.8]]) this._box(g, std(0x888888), x, 1.5, z, 0.12, 3, 0.12);
        this._box(g, std(0x8a6a4a), 24, 0.8, 0, 6, 0.1, 1.4);
        for (const z of [8, 11]) { const tk = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.2, 16), std(0x2b6cb0, 0.6)); tk.position.set(24, 1.6, z); g.add(tk); }
        this._place(g, P.x, P.z + 30);
        this.spots.posko = V(P.x + 4, 0, P.z + 6);
        this.spots.poskoIn = V(P.x, 0, P.z + 30);
    }
    _post(P, name, sub, color, wallCol, scale = 1) {
        const g = new THREE.Group();
        const win = new THREE.MeshStandardMaterial({ map: windows(14, 4, 1, '#' + new THREE.Color(wallCol).getHexString()), roughness: 0.8 });
        this._box(g, [win, win, std(0x8a3a2a), std(wallCol), win, win], 0, 2.2, 0, 14 * scale, 4.4, 8);
        const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 9 * scale, 2.2, 4), std(0x8a3a2a, 0.7)); roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.65); roof.position.y = 5.5; g.add(roof);
        const s = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.5), new THREE.MeshBasicMaterial({ map: sign(name, sub, color) })); s.position.set(0, 3.6, -4.06); s.rotation.y = Math.PI; g.add(s);
        this._box(g, std(0xdddddd, 0.4, { metalness: 0.6 }), 9 * scale, 4, -6, 0.1, 8, 0.1);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.2), new THREE.MeshStandardMaterial({ map: tex(64, 42, (c) => { c.fillStyle = '#d0101e'; c.fillRect(0, 0, 64, 21); c.fillStyle = '#fff'; c.fillRect(0, 21, 64, 21); }), side: THREE.DoubleSide }));
        flag.position.set(9 * scale + 0.9, 7.3, -6); g.add(flag);
        this._place(g, P.x, P.z - 15, Math.PI);
    }

    // a police roadblock across the road at p, facing along heading h
    roadblock(p, h) {
        const g = new THREE.Group();
        const stripe = tex(256, 32, (c) => { for (let x = -32; x < 256; x += 32) { c.fillStyle = '#d0101e'; c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 16, 0); c.lineTo(x + 32, 0); c.lineTo(x + 16, 32); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x + 16, 32); c.lineTo(x + 32, 0); c.lineTo(x + 48, 0); c.lineTo(x + 32, 32); c.fill(); } });
        const bar = new THREE.Mesh(new THREE.BoxGeometry(6, 0.35, 0.12), new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 })); bar.position.y = 1.0; g.add(bar);
        for (const x of [-2.8, 2.8]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.8), std(0x333333)); l.position.set(x, 0.55, 0); g.add(l); }
        const cone = new THREE.ConeGeometry(0.22, 0.75, 12), cm = std(0xff6a00, 0.6);
        for (let i = -3; i <= 3; i++) { const c = new THREE.Mesh(cone, cm); c.position.set(i * 1.3, 0.37, -3); g.add(c); }
        const s = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.0), new THREE.MeshBasicMaterial({ map: sign('DILARANG MASUK', 'AREA DITUTUP POLISI', '#c8102e', '#fff', 256, 128), side: THREE.DoubleSide }));
        s.position.set(0, 1.8, 0.1); g.add(s);
        g.position.set(p.x, gnd(p.x, p.z), p.z); g.rotation.y = Math.atan2(h.x, h.z);
        g.traverse(o => { if (o.isMesh) o.castShadow = true; });
        this.scene.add(g); this.blocks.push(g);
        return g;
    }
    clearBlocks() { for (const b of this.blocks) this.scene.remove(b); this.blocks.length = 0; }
}
