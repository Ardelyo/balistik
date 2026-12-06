import * as THREE from 'three';
import { gnd, overpressure } from './config.js';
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
        this.spots = {}; this.parts = []; this.anims = []; this.status = {};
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
        this.parts.push({ kind: 'building', name: 'RSUD UTARA', g, c: V(P.x, gnd(P.x, P.z - 27) + 6, P.z - 27), r: 20, state: 0 });
    }
    _camp(P) {
        const g = new THREE.Group();
        const canvas = [std(0x2f5c9a, 0.95), std(0xe8e2d0, 0.95), std(0x3a6b3a, 0.95)];
        const tentG = new THREE.CylinderGeometry(0.01, 3.4, 3, 4, 1); tentG.rotateY(Math.PI / 4);
        let k = 0;
        this.tents = [];
        for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
            const tg = new THREE.Group(); tg.position.set(-16 + c * 8, 0, -10 + r * 8); g.add(tg);
            const t = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 4.5), canvas[k % 3]); t.position.y = 1.1; tg.add(t);
            const roof = new THREE.Mesh(tentG, canvas[k % 3]); roof.position.y = 3.6; roof.scale.set(1.25, 0.8, 0.95); tg.add(roof);
            this.tents.push(tg); this.parts.push({ kind: 'tent', name: 'POSKO PENGUNGSIAN', g: tg, c: V(P.x + tg.position.x, gnd(P.x, P.z + 30) + 1, P.z + 30 + tg.position.z), r: 3, state: 0 });
            k++;
        }
        // registration desk under a canopy at the entrance, and the medical tent
        this._box(g, std(0x1d4f91, 0.9), -4, 2.6, -13.5, 6, 0.15, 3.5);
        for (const [x, z] of [[-6.8, -15], [-1.2, -15], [-6.8, -12], [-1.2, -12]]) this._box(g, std(0x888888), x, 1.3, z, 0.1, 2.6, 0.1);
        this._box(g, std(0xe8e4da), -4, 0.75, -13.8, 4.5, 0.08, 1.0);
        const reg = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 0.7), new THREE.MeshBasicMaterial({ map: sign('PENDATAAN PENGUNGSI', null, '#1d4f91', '#fff', 512, 80), side: THREE.DoubleSide }));
        reg.position.set(-4, 2.2, -15.3); g.add(reg);
        const med = new THREE.Mesh(new THREE.BoxGeometry(8, 2.6, 6), std(0xf2f2ee, 0.9)); med.position.set(-26, 1.3, -2); g.add(med);
        const crossT = tex(128, 128, (c) => { c.fillStyle = '#f2f2ee'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#d0101e'; c.fillRect(48, 14, 32, 100); c.fillRect(14, 48, 100, 32); });
        const mc = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: crossT })); mc.position.set(-26, 1.6, -5.02); mc.rotation.y = Math.PI; g.add(mc);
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
        // where evacuees go once they are off the bus: the desk, the tents, the kitchen, the medics
        this.spots.register = V(P.x - 4, 0, P.z + 30 - 12.6);
        this.spots.tents = this.tents.map(t => V(P.x + t.position.x + 3.6, 0, P.z + 30 + t.position.z + 0.5));
        this.spots.kitchen = V(P.x + 24, 0, P.z + 30 - 2);
        this.spots.medic = V(P.x - 26, 0, P.z + 30 - 6);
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
        this.parts.push({ kind: 'building', name, g, c: V(P.x, gnd(P.x, P.z - 15) + 2.5, P.z - 15), r: 8 * scale, state: 0 });
    }
    // a green assembly-point sign where a village gathers for the buses
    assembly(p, name) {
        const g = new THREE.Group();
        const t = tex(256, 192, (c) => {
            c.fillStyle = '#0a7a3a'; c.fillRect(0, 0, 256, 192); c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(6, 6, 244, 180);
            // four people gathering, the international assembly-point pictogram, simplified
            c.fillStyle = '#fff'; for (const [x, y] of [[88, 60], [168, 60], [88, 120], [168, 120]]) { c.beginPath(); c.arc(x, y - 14, 9, 0, 6.28); c.fill(); c.fillRect(x - 7, y - 4, 14, 22); }
            c.beginPath(); c.moveTo(128, 70); c.lineTo(118, 90); c.lineTo(138, 90); c.fill();
            c.font = '900 26px Arial'; c.textAlign = 'center'; c.fillText('TITIK KUMPUL', 128, 176);
        });
        const s = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.05), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide })); s.position.y = 2.4; g.add(s);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), std(0x9a9a9a, 0.4, { metalness: 0.6 })); pole.position.y = 1.2; g.add(pole);
        g.position.set(p.x, gnd(p.x, p.z), p.z); g.rotation.y = Math.random() * 6;
        this.scene.add(g); this.signs = this.signs || []; this.signs.push(g);
        this.parts.push({ kind: 'sign', name, g, c: g.position.clone(), r: 1, state: 0 });
        return g;
    }

    // ------------------------------------------------------------ blast damage
    // peak overpressure at each part: buildings lose their windows at ~15 kPa and collapse
    // above ~45 kPa; tents and signs are blown away at a few kPa; roadblocks are knocked flat
    blast(p, W, t, fx) {
        const ps = (q, r) => overpressure(Math.max(1, Math.hypot(q.x - p.x, q.z - p.z) - r), W);
        for (const P of this.parts) {
            if (P.state >= 2) continue;
            const k = ps(P.c, P.r), at = t + Math.hypot(P.c.x - p.x, P.c.z - p.z) / 343;
            if (P.kind === 'building') {
                if (k > 45) { P.state = 2; this.status[P.name] = 'RUSAK BERAT'; this.anims.push({ type: 'collapse', P, at, fx }); }
                else if (k > 15 && P.state < 1) { P.state = 1; this.status[P.name] = this.status[P.name] || 'RUSAK'; this.anims.push({ type: 'windows', P, at, fx }); }
            } else if ((P.kind === 'tent' && k > 6) || (P.kind === 'sign' && k > 8)) {
                P.state = 2; if (P.kind === 'tent') this.status[P.name] = 'TENDA RUSAK';
                const a = V(P.c.x - p.x, 0, P.c.z - p.z).normalize(), imp = Math.min(14, 2 + k * 0.25);
                this.anims.push({ type: 'fly', P, at, vel: V(a.x * imp, imp * 0.6, a.z * imp), w: V(Math.random() * 4 - 2, Math.random() * 2, Math.random() * 4 - 2), fire: k > 25 ? fx : null });
            }
        }
        for (const b of this.blocks) {
            if (b.userData.down) continue;
            const k = ps(b.position, 1);
            if (k > 5) { b.userData.down = true; const a = V(b.position.x - p.x, 0, b.position.z - p.z).normalize(); this.anims.push({ type: 'knock', g: b, a, at: t + Math.hypot(b.position.x - p.x, b.position.z - p.z) / 343, u: 0 }); }
        }
    }
    update(dt, t) {
        for (let i = this.anims.length - 1; i >= 0; i--) {
            const A = this.anims[i]; if (t < A.at) continue;
            if (A.type === 'windows') {
                A.P.g.traverse(o => { if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; o.material = ms.map(m => { if (!m.map || m.isMeshBasicMaterial) return m; const c = m.clone(); c.color.setScalar(0.55); return c; }); if (o.material.length === 1) o.material = o.material[0]; } });
                if (A.fx && Math.random() < 0.4) A.fx.addFire(A.P.c.clone(), A.P.r * 0.25, 30 + Math.random() * 40, 0.6);
                this.anims.splice(i, 1);
            } else if (A.type === 'collapse') {
                if (!A.u) {
                    A.u = 0.001; A.y0 = A.P.g.position.y;
                    A.P.g.traverse(o => { if (o.isMesh && o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; const out = ms.map(m => { const c = m.clone(); if (c.color) c.color.multiplyScalar(0.28); return c; }); o.material = out.length === 1 ? out[0] : out; } });
                    if (A.fx) for (let k = 0; k < 4; k++) A.fx.addFire(A.P.c.clone().add(V((Math.random() - 0.5) * A.P.r, -2, (Math.random() - 0.5) * A.P.r)), A.P.r * 0.3, 60 + Math.random() * 60, 1.0);
                }
                A.u = Math.min(1, A.u + dt / 2.6);
                const e = A.u * A.u; A.P.g.scale.y = 1 - 0.68 * e; A.P.g.rotation.z = 0.05 * e;
                if (A.u >= 1) this.anims.splice(i, 1);
            } else if (A.type === 'fly') {
                const g = A.P.g; A.vel.y -= 9.81 * dt;
                // world-space motion of a child group: move its local position (the camp group is not rotated)
                g.position.addScaledVector(A.vel, dt); g.rotation.x += A.w.x * dt; g.rotation.z += A.w.z * dt;
                const wy = g.parent === this.scene ? g.position.y - gnd(g.position.x, g.position.z) : g.position.y;
                if (wy < 0 && A.vel.y < 0) {
                    A.vel.multiplyScalar(0.3); A.vel.y = Math.abs(A.vel.y) * 0.3; A.w.multiplyScalar(0.4);
                    if (A.vel.lengthSq() < 0.5) { g.position.y = g.parent === this.scene ? gnd(g.position.x, g.position.z) : 0; g.scale.y = 0.35; g.rotation.x = Math.PI / 2 * Math.sign(A.w.x || 1) * 0.9; if (A.fire) A.fire.addFire(A.P.c.clone(), 2, 30, 0.7); this.anims.splice(i, 1); }
                }
            } else if (A.type === 'knock') {
                A.u = Math.min(1, A.u + dt * 2.2);
                const ax = V(A.a.z, 0, -A.a.x);
                A.g.setRotationFromAxisAngle(ax, A.u * A.u * Math.PI / 2 * 0.95);
                A.g.rotateY(Math.atan2(A.a.x, A.a.z));
                if (A.u >= 1) this.anims.splice(i, 1);
            }
        }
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
