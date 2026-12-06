import * as THREE from 'three';
import { gnd } from '../game/config.js';
import { NewsFigures } from './newsfigures.js';
import { GUESTS } from './newsscript.js';

// ---------------------------------------------------------------------------
// KBN newsroom: the places and people of the live news channel.
//  - Sets, built far below the map and closed on every side:
//      studio   a curved anchor desk with a lit front, a video wall behind it, LED columns, a
//               lighting truss, pedestal cameras with prompters (seen in the wide shot); the
//               studio guest sits at the end of the desk, turned towards the anchor
//      press    the ministry's briefing room: emblem backdrop, lectern with a cluster of station
//               microphones, flags, rows of journalists and a line of cameras on tripods
//      office   a guest's study for video calls: bookshelf, window blinds, framed diploma, desk,
//               laptop (the "webcam" the call is seen through)
//  - People (see newsfigures.js for how they are dressed and drawn): anchor, studio guest,
//    ministry spokesperson, a video-call guest who changes with the story, a field reporter
//    in a press vest, with the channel's outside-broadcast van parked behind him.
//  - Voice: lines are read with the browser's Indonesian voice when there is one; the lips
//    follow its word boundaries.
//  - Replay: frames of the field footage are kept with their camera, so after a detonation the
//    channel can run it again in slow motion and circle the point of impact.
// All names, titles and institutions are fictional.
// ---------------------------------------------------------------------------

const Y0 = -3000;
export const SETS = {
    studio: new THREE.Vector3(0, Y0, 0),
    press: new THREE.Vector3(60, Y0, 0),
    office: new THREE.Vector3(120, Y0, 0),
};
// where the people sit and stand, relative to their set
export const SPOTS = {
    anchor: { x: 0, z: -2.05, yaw: Math.PI },
    prof: { x: 1.38, z: -2.38, yaw: Math.PI - 0.42 },
    gov: { x: 0, z: -2.55, yaw: Math.PI },
    guest: { x: 0, z: -1.62, yaw: Math.PI },
    webcam: { x: 0.02, y: 1.02, z: -0.66 },
};

function canvasTex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}
const basic = (o) => new THREE.MeshBasicMaterial(o);
const stdM = (color, roughness = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

function room(group, o, w, d, h, wallCol, floorMat, ceilCol = 0x0a0d14) {
    const walls = [basic({ color: wallCol, side: THREE.BackSide }), basic({ color: wallCol, side: THREE.BackSide }), basic({ color: ceilCol, side: THREE.BackSide }),
        basic({ color: 0x050608, side: THREE.BackSide }), basic({ color: wallCol, side: THREE.BackSide }), basic({ color: wallCol, side: THREE.BackSide })];
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), walls); box.position.set(o.x, o.y + h / 2, o.z); group.add(box);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.set(o.x, o.y + 0.005, o.z); group.add(floor);
}
function box(group, mat, x, y, z, w, h, d, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; group.add(m); return m;
}
function cyl(group, mat, x, y, z, rt, rb, h, seg = 16) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); group.add(m); return m;
}
// the channel's logo, drawn on a canvas
function logo(g, x, y, s, light = true) {
    g.save(); g.translate(x, y);
    const gr = g.createLinearGradient(-s, -s * 0.5, s, s * 0.5); gr.addColorStop(0, '#e31b23'); gr.addColorStop(1, '#9c0b14');
    g.fillStyle = gr; g.beginPath(); g.roundRect(-s, -s * 0.46, s * 2, s * 0.92, s * 0.12); g.fill();
    g.fillStyle = '#fff'; g.font = `900 ${s * 0.78}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KBN', 0, s * 0.04);
    if (light) { g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.roundRect(-s, -s * 0.46, s * 2, s * 0.3, s * 0.12); g.fill(); }
    g.restore();
}
function emblem(g, x, y, r) {
    g.fillStyle = '#c9a43a'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#16294d'; g.beginPath(); g.arc(x, y, r * 0.82, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#c9a43a'; g.lineWidth = r * 0.06; g.beginPath(); g.arc(x, y, r * 0.7, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#c9a43a'; g.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.24 : r * 0.55; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.fill();
    // a wing on each side of the star
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(x + s * r * (0.28 + i * 0.09), y + r * 0.3 + i * r * 0.04, r * 0.05, r * 0.16, s * 0.6, 0, Math.PI * 2); g.fill(); }
}

// ---------------------------------------------------------------- replay
class Replay {
    constructor() { this.frames = []; this.acc = 0; this.busy = false; this.play = null; }
    capture(canvas, t, dt, cam, src) {
        this.acc += dt;
        if (this.acc < 1 / 15 || this.busy || this.play || typeof createImageBitmap !== 'function') return;
        this.acc = 0; this.busy = true;
        // keep the camera with the picture, so the point of impact can be found on it later
        const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        createImageBitmap(canvas, { resizeWidth: 640, resizeHeight: Math.round(640 * canvas.height / canvas.width), resizeQuality: 'low' })
            .then(b => { this.frames.push({ t, b, vp, src }); // keep the last 12 s, and the seconds around the detonation (the field can stay on for a while)
                const K = this.keep;
                this.frames = this.frames.filter(f => { const ok = t - f.t <= 12 || (K != null && f.t > K - 4.5 && f.t < K + 7); if (!ok) f.b.close?.(); return ok; }); })
            .catch(() => { }).finally(() => { this.busy = false; });
    }
    // play the frames around time tc at 0.5×, circling point p from the moment it is hit
    start(tc, p) {
        const fr = this.frames.filter(f => f.t > tc - 3.4 && f.t < tc + 3.0);
        if (fr.length < 8) return false;
        this.play = { fr, t0: performance.now(), k: 0, tc, p: p ? p.clone() : null };
        return true;
    }
    stop() { this.play = null; }
    get src() { const P = this.play; return P ? P.fr[P.k].src : ''; }
    get circled() { const P = this.play; return !!(P && P.fr[P.k].t >= P.tc); }
    draw(cv) {
        const P = this.play; if (!P || !cv) return;
        const el = (performance.now() - P.t0) / 1000 * 0.5;           // half speed
        const t = P.fr[0].t + el;
        let i = P.k; while (i < P.fr.length - 1 && P.fr[i + 1].t <= t) i++;
        P.k = i;
        const g = cv.getContext('2d'), W = cv.width, H = cv.height, f = P.fr[i];
        const z = 1 + el * 0.025;                                       // a slow push in
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        g.drawImage(f.b, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
        // telestrator: a red circle around the point of impact
        if (P.p && f.t >= P.tc - 0.15) {
            const v = new THREE.Vector4(P.p.x, P.p.y + 6, P.p.z, 1).applyMatrix4(f.vp);
            if (v.w > 0) {
                const nx = v.x / v.w, ny = v.y / v.w;
                if (Math.abs(nx) < 1.2 && Math.abs(ny) < 1.2) {
                    const cx = W / 2 + (nx * W / 2) * z, cy = H / 2 - (ny * H / 2) * z;
                    const k = Math.min(1, (f.t - P.tc + 0.15) / 0.5), r = H * (0.16 - 0.05 * k);
                    g.lineWidth = H * 0.009; g.strokeStyle = 'rgba(255,255,255,.85)';
                    g.beginPath(); g.ellipse(cx, cy, r * 1.25 + 3, r + 3, -0.08, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * k); g.stroke();
                    g.lineWidth = H * 0.006; g.strokeStyle = '#e31b23';
                    g.beginPath(); g.ellipse(cx, cy, r * 1.25, r, -0.08, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * k); g.stroke();
                }
            }
        }
        if (t > P.fr[P.fr.length - 1].t) this.play.done = true;
    }
}

// ---------------------------------------------------------------- newsroom
export class Newsroom {
    constructor(scene, civ) {
        this.scene = scene; this.civ = civ;
        this.group = new THREE.Group(); scene.add(this.group);
        this.replay = new Replay();
        this.figures = new NewsFigures(scene);
        this.staff = {};
        this.voices = []; this.speakOn = true; this.voice = null; this.now = 0; this.speaking = false; this.spokeDone = true;
        this._build();
        this.key = new THREE.PointLight(0xfff1de, 9, 20, 1.5); scene.add(this.key);
        this.fill = new THREE.PointLight(0xdfe8ff, 4, 16, 1.6); scene.add(this.fill);
        this.rim = new THREE.PointLight(0xbfd4ff, 6, 14, 1.6); scene.add(this.rim);
        this.setLight('studio');
        this.van = this._buildVan(); scene.add(this.van); this.van.visible = false;
        if (typeof speechSynthesis !== 'undefined') {
            const pickV = () => { this.voices = speechSynthesis.getVoices().filter(x => /^id/i.test(x.lang)); };
            pickV(); speechSynthesis.addEventListener?.('voiceschanged', pickV);
        }
    }

    _build() {
        const G = this.group;
        // =============================================================== studio
        const S = SETS.studio;
        room(G, S, 18, 14, 6, 0x0d1830, new THREE.MeshStandardMaterial({ color: 0x0a0e18, roughness: 0.18, metalness: 0.5 }));
        // video wall
        this.wallRT = new THREE.WebGLRenderTarget(768, 432, { colorSpace: THREE.SRGBColorSpace });
        this.wallCam = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 9000);
        this.wall = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.6), basic({ map: this.wallRT.texture, toneMapped: false }));
        this.wall.position.set(S.x, S.y + 2.6, S.z - 5.4); G.add(this.wall);
        box(G, basic({ color: 0x030407 }), S.x, S.y + 2.6, S.z - 5.46, 6.62, 3.82, 0.06);
        // the seams between LED tiles
        const seams = canvasTex(512, 288, (g, w, h) => { g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.5; for (let x = 0; x <= w; x += w / 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += h / 4.5) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } });
        const sm = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.6), basic({ map: seams, transparent: true, depthWrite: false })); sm.position.set(S.x, S.y + 2.6, S.z - 5.39); G.add(sm);
        // LED columns with the channel's identity, angled towards the desk
        const ident = canvasTex(256, 640, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#071433'); gr.addColorStop(0.55, '#0f2c66'); gr.addColorStop(1, '#071433');
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            g.strokeStyle = 'rgba(120,170,255,.16)'; g.lineWidth = 2; for (let i = -h; i < h; i += 22) { g.beginPath(); g.moveTo(0, i); g.lineTo(w, i + w * 0.7); g.stroke(); }
            g.fillStyle = 'rgba(227,27,35,.85)'; g.fillRect(0, h * 0.62, w, 8);
            logo(g, w / 2, h * 0.42, 74);
            g.fillStyle = '#e9eef7'; g.font = '700 22px Arial'; g.textAlign = 'center'; g.fillText('BERITA NUSANTARA', w / 2, h * 0.53);
        });
        for (const s of [-1, 1]) {
            const p = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 4.6), basic({ map: ident })); p.position.set(S.x + s * 4.9, S.y + 2.45, S.z - 5.0); p.rotation.y = -s * 0.38; G.add(p);
            box(G, basic({ color: 0x030407 }), S.x + s * 4.93, S.y + 2.45, S.z - 5.05, 2.12, 4.72, 0.05, -s * 0.38);
        }
        // night skyline behind everything
        const skyline = canvasTex(2048, 512, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#050c1d'); gr.addColorStop(0.7, '#13305c'); gr.addColorStop(1, '#2a4c80'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
            for (let x = 0; x < w;) {
                const bw = 30 + Math.random() * 70, bh = 80 + Math.random() * 300;
                g.fillStyle = `rgba(${8 + Math.random() * 10},${16 + Math.random() * 14},${34 + Math.random() * 20},1)`; g.fillRect(x, h - bh, bw, bh);
                g.fillStyle = 'rgba(255,214,150,.55)';
                for (let yy = h - bh + 8; yy < h - 6; yy += 10) for (let xx = x + 4; xx < x + bw - 4; xx += 7) if (Math.random() < 0.28) g.fillRect(xx, yy, 3, 4);
                x += bw + 2;
            }
            g.fillStyle = 'rgba(255,60,60,.9)'; for (let i = 0; i < 12; i++) g.fillRect(Math.random() * w, h - 300 - Math.random() * 80, 3, 3);
        });
        const back = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 8.6, 5.4, 48, 1, true, Math.PI - 1.1, 2.2), basic({ map: skyline, side: THREE.BackSide })); back.position.set(S.x, S.y + 2.9, S.z + 2.0); G.add(back);
        // lighting truss with fresnel lamps
        const truss = basic({ color: 0x1a1d24 }), lamp = stdM(0x202228, 0.4, { metalness: 0.6 }), lens = basic({ color: 0xfff4e0 });
        for (const z of [-3.6, -0.6, 2.4]) {
            box(G, truss, S.x, S.y + 5.3, S.z + z, 14, 0.12, 0.12);
            for (let x = -5; x <= 5; x += 2.5) {
                const l = cyl(G, lamp, S.x + x, S.y + 5.0, S.z + z + 0.2, 0.17, 0.2, 0.42, 14); l.rotation.x = 0.7;
                const g2 = new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), lens); g2.position.set(S.x + x, S.y + 4.84, S.z + z + 0.36); g2.rotation.x = Math.PI / 2 + 0.7; G.add(g2);
            }
        }
        // the anchor desk: a curved lit front, a glossy top
        const DZ = S.z - 4.6, R = 3.6, TH = 1.4;
        const front = canvasTex(1536, 192, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#0a1838'); gr.addColorStop(0.5, '#123a86'); gr.addColorStop(1, '#0a1838');
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            g.fillStyle = '#e31b23'; g.fillRect(0, h - 22, w, 8);
            g.fillStyle = 'rgba(255,255,255,.75)'; g.fillRect(0, 8, w, 3);
            g.strokeStyle = 'rgba(120,170,255,.18)'; g.lineWidth = 2; for (let x = -h; x < w; x += 26) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); }
            logo(g, w / 2, h * 0.48, 58);
        });
        const df = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.76, 64, 1, true, -TH / 2, TH), basic({ map: front })); df.position.set(S.x, S.y + 0.39, DZ); G.add(df);
        const topG = new THREE.RingGeometry(R - 0.82, R + 0.06, 64, 1, -Math.PI / 2 - TH / 2, TH); topG.rotateX(-Math.PI / 2);
        const dt = new THREE.Mesh(topG, stdM(0xd2d6de, 0.3, { metalness: 0.05, side: THREE.DoubleSide })); dt.position.set(S.x, S.y + 0.785, DZ); G.add(dt);
        const edge = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.06, R + 0.06, 0.05, 64, 1, true, -TH / 2, TH), stdM(0xd8dbe2, 0.2, { metalness: 0.4 })); edge.position.set(S.x, S.y + 0.785, DZ); G.add(edge);
        // under-desk glow on the floor
        const glow = new THREE.Mesh(new THREE.RingGeometry(R + 0.05, R + 0.5, 64, 1, -Math.PI / 2 - TH / 2, TH), basic({ color: 0x2a5bd8, transparent: true, opacity: 0.35, depthWrite: false })); glow.rotation.x = -Math.PI / 2; glow.position.set(S.x, S.y + 0.01, DZ); G.add(glow);
        // on the desk: the anchor's papers and a pen, a laptop, a mug; the guest's glass of water
        const paper = stdM(0xf7f7f2, 0.9);
        const pa = box(G, paper, S.x + 0.05, S.y + 0.815, S.z - 1.55, 0.21, 0.006, 0.3, 0.08);
        box(G, stdM(0x111111, 0.4), S.x + 0.22, S.y + 0.815, S.z - 1.5, 0.012, 0.012, 0.14, 0.3);
        const lap = new THREE.Group(); lap.position.set(S.x - 0.62, S.y + 0.81, S.z - 1.62); lap.rotation.y = 0.35; G.add(lap);
        box(lap, stdM(0xb8bcc4, 0.3, { metalness: 0.7 }), 0, 0, 0, 0.32, 0.014, 0.22);
        const lid = box(lap, stdM(0xb8bcc4, 0.3, { metalness: 0.7 }), 0, 0.11, -0.12, 0.32, 0.22, 0.012); lid.rotation.x = -0.25;
        const lidLogo = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.05), basic({ map: canvasTex(128, 64, (g, w, h) => logo(g, w / 2, h / 2, 50)) })); lidLogo.position.set(0, 0.11, -0.112); lidLogo.rotation.x = -0.25; lap.add(lidLogo);
        cyl(G, stdM(0xffffff, 0.3), S.x + 0.45, S.y + 0.85, S.z - 1.62, 0.04, 0.035, 0.1, 16);
        cyl(G, new THREE.MeshStandardMaterial({ color: 0xdfefff, roughness: 0.05, transparent: true, opacity: 0.35 }), S.x + 1.1, S.y + 0.86, S.z - 1.95, 0.035, 0.03, 0.13, 16);
        box(G, paper, S.x + 1.25, S.y + 0.815, S.z - 1.78, 0.21, 0.006, 0.3, -0.3);
        // chairs: high-backed, on a pedestal
        const chair = stdM(0x15171c, 0.55), chrome = stdM(0xc0c4cc, 0.2, { metalness: 0.9 });
        const putChair = (x, z, yaw) => {
            const g = new THREE.Group(); g.position.set(x, S.y, z); g.rotation.y = yaw; G.add(g);
            box(g, chair, 0, 0.42, 0, 0.5, 0.08, 0.5); box(g, chair, 0, 0.82, -0.27, 0.48, 0.72, 0.07);
            cyl(g, chrome, 0, 0.2, 0, 0.03, 0.03, 0.4, 10); cyl(g, chrome, 0, 0.02, 0, 0.28, 0.28, 0.03, 20);
            return g;
        };
        // a chair's back is behind the person: it faces the way they face
        putChair(S.x + SPOTS.anchor.x, S.z + SPOTS.anchor.z - 0.08, SPOTS.anchor.yaw - Math.PI);
        putChair(S.x + SPOTS.prof.x, S.z + SPOTS.prof.z - 0.05, SPOTS.prof.yaw - Math.PI);
        // pedestal cameras with prompters (they appear in the studio wide shot)
        const camBody = stdM(0x2a2d33, 0.45, { metalness: 0.4 }), camDark = stdM(0x111214, 0.5);
        for (const [x, z, ry] of [[-3.3, 3.4, 0.25], [3.4, 3.1, -0.3], [-0.2, 4.6, 0]]) {
            const g = new THREE.Group(); g.position.set(S.x + x, S.y, S.z + z); g.rotation.y = ry; G.add(g);
            cyl(g, camDark, 0, 0.08, 0, 0.42, 0.45, 0.14, 3);
            cyl(g, chrome, 0, 0.7, 0, 0.07, 0.09, 1.1, 12);
            box(g, camBody, 0, 1.38, 0.05, 0.3, 0.3, 0.6);
            box(g, camDark, 0, 1.38, -0.42, 0.42, 0.36, 0.26);                       // prompter hood
            const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.3), new THREE.MeshStandardMaterial({ color: 0x8fb4d8, roughness: 0.05, metalness: 0.8, transparent: true, opacity: 0.55 }));
            glass.position.set(0, 1.38, -0.56); glass.rotation.x = 0.6; g.add(glass);
            const tally = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.02), basic({ color: 0xff2020 })); tally.position.set(0, 1.58, -0.4); g.add(tally);
            for (const s of [-1, 1]) { const hnd = cyl(g, chrome, s * 0.35, 1.25, 0.35, 0.015, 0.015, 0.5, 8); hnd.rotation.x = 1.1; }
        }
        // floor monitors and a jib arm at the back
        box(G, camDark, S.x - 6.5, S.y + 1.6, S.z + 1, 0.06, 3.2, 0.06);
        const arm = box(G, chrome, S.x - 5.7, S.y + 3.0, S.z + 1.3, 0.08, 0.08, 3.0); arm.rotation.y = 0.9; arm.rotation.x = 0.25;
        // =============================================================== press room
        const P = SETS.press;
        room(G, P, 12, 10, 4.2, 0x1a2848, new THREE.MeshStandardMaterial({ color: 0x5a2a2a, roughness: 0.95 }), 0x14161c);
        const pressWall = canvasTex(1536, 640, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#132650'); gr.addColorStop(1, '#0d1c3e'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
            for (let y = 70; y < h; y += 170) for (let x = (Math.round(y / 170) % 2) * 130 + 100; x < w; x += 260) {
                emblem(g, x, y, 38);
                g.fillStyle = 'rgba(255,255,255,.88)'; g.font = '700 13px Arial'; g.textAlign = 'center'; g.fillText('KEMENTERIAN PERTAHANAN', x, y + 62);
            }
        });
        const pw = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.2), basic({ map: pressWall })); pw.position.set(P.x, P.y + 2.1, P.z - 4.95); G.add(pw);
        // a raised stage under the lectern
        box(G, stdM(0x23324f, 0.8), P.x, P.y + 0.1, P.z - 3.3, 7, 0.2, 3.2);
        const podiumFront = basic({ map: canvasTex(256, 384, (g, w, h) => {
            g.fillStyle = '#1b2d52'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9a43a'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6);
            emblem(g, w / 2, h * 0.36, 72);
            g.fillStyle = '#fff'; g.font = '700 21px Arial'; g.textAlign = 'center'; g.fillText('KEMENTERIAN', w / 2, h * 0.69); g.fillText('PERTAHANAN', w / 2, h * 0.76);
        }) });
        const PZ = P.z - 1.95;
        box(G, stdM(0x14223f, 0.6), P.x, P.y + 0.2 + 0.58, PZ, 0.78, 1.16, 0.5);
        box(G, podiumFront, P.x, P.y + 0.2 + 0.58, PZ + 0.255, 0.74, 1.12, 0.01);
        const pt = box(G, stdM(0x0d1626, 0.4), P.x, P.y + 0.2 + 1.18, PZ - 0.04, 0.88, 0.05, 0.62); pt.rotation.x = -0.12;
        // microphones from different stations, on goosenecks and stands
        const micM = stdM(0x18191c, 0.5), stations = [['KBN', '#c8102e'], ['TVN', '#1e5bb8'], ['RNI', '#f2c230'], ['NTV', '#222222'], ['BNT', '#2c8a4b'], ['MTN', '#ffffff'], ['SRT', '#8a2be2']];
        stations.forEach(([nm, col], i) => {
            const a = (i - 3) * 0.16, x = P.x + Math.sin(a) * 0.16, z = PZ + 0.2;
            const m = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.42, 8), micM); m.position.set(x, P.y + 1.62, z); m.rotation.x = 0.55; m.rotation.z = -a * 1.2; G.add(m);
            const tex = canvasTex(96, 96, (g, w, h) => { g.fillStyle = col; g.fillRect(0, 0, w, h); g.fillStyle = col === '#ffffff' || col === '#f2c230' ? '#111' : '#fff'; g.font = '900 32px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(nm, w / 2, h / 2 + 2); });
            const cube = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.06), basic({ map: tex })); cube.position.set(x + Math.sin(a) * 0.12, P.y + 1.76, z + 0.12); G.add(cube);
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), stdM(0x2a2b2e, 0.95)); head.position.set(x + Math.sin(a) * 0.17, P.y + 1.83, z + 0.17); G.add(head);
        });
        // flags on poles, a navy standard with the emblem
        const flagTex = canvasTex(256, 384, (g, w, h) => { g.fillStyle = '#1b2d52'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9a43a'; g.fillRect(0, h - 22, w, 22); for (let x = 0; x < w; x += 16) g.fillRect(x, h - 30, 8, 8); emblem(g, w / 2, h * 0.42, 66); });
        const gold = stdM(0xc9a43a, 0.3, { metalness: 0.8 });
        for (const s of [-1, 1]) {
            cyl(G, gold, P.x + s * 1.8, P.y + 0.2 + 1.35, P.z - 3.9, 0.02, 0.02, 2.7, 8);
            cyl(G, gold, P.x + s * 1.8, P.y + 0.2 + 2.75, P.z - 3.9, 0.04, 0.0, 0.12, 8);
            const f = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 1.45, 8, 1), stdM(0xffffff, 0.9, { map: flagTex, side: THREE.DoubleSide }));
            const pos = f.geometry.attributes.position; for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 7) * 0.04);
            f.geometry.computeVertexNormals(); f.position.set(P.x + s * 1.8 + s * 0.37, P.y + 0.2 + 1.95, P.z - 3.9); G.add(f);
        }
        // journalists' chairs and cameras on tripods
        const seat = stdM(0x2b3240, 0.8);
        for (let row = 0; row < 2; row++) for (let i = -3; i <= 3; i++) {
            if (i === 0) continue;
            const x = P.x + i * 0.75, z = P.z + 0.8 + row * 1.1;
            box(G, seat, x, P.y + 0.45, z, 0.45, 0.06, 0.45); box(G, seat, x, P.y + 0.75, z + 0.22, 0.45, 0.55, 0.05);
        }
        for (let i = -4; i <= 4; i++) {
            if (Math.abs(i) < 1) continue;
            const x = P.x + i * 0.62, z = P.z + 3.4;
            for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3, l = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.45, 6), micM); l.position.set(x + Math.cos(a) * 0.18, P.y + 0.7, z + Math.sin(a) * 0.18); l.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25); G.add(l); }
            box(G, camBody, x, P.y + 1.52, z, 0.18, 0.2, 0.42);
            box(G, camDark, x, P.y + 1.52, z - 0.26, 0.12, 0.12, 0.14);
        }
        // =============================================================== office (video call)
        const O = SETS.office;
        room(G, O, 6, 5, 3, 0x3a3029, new THREE.MeshStandardMaterial({ color: 0x5a3e2a, roughness: 0.7 }), 0x2a241f);
        const shelf = canvasTex(768, 512, (g, w, h) => {
            g.fillStyle = '#3a2718'; g.fillRect(0, 0, w, h);
            const cols = ['#7a1f1f', '#1f3f7a', '#2f6a3a', '#c9a43a', '#5a4a3a', '#8a6a4a', '#202020', '#e8e2d6', '#9a3b2a', '#3a5a7a'];
            for (let row = 0; row < 5; row++) {
                const y0 = 16 + row * 100; g.fillStyle = '#26170d'; g.fillRect(0, y0 + 82, w, 14);
                for (let x = 10; x < w - 10;) {
                    if (Math.random() < 0.05) { g.fillStyle = '#d8d0c0'; g.beginPath(); g.arc(x + 20, y0 + 62, 18, 0, Math.PI * 2); g.fill(); x += 48; continue; }
                    const bw = 10 + Math.random() * 18, bh = 52 + Math.random() * 26; g.fillStyle = cols[Math.floor(Math.random() * cols.length)]; g.fillRect(x, y0 + 82 - bh, bw, bh);
                    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x + 2, y0 + 82 - bh + 8, bw - 4, 3);
                    x += bw + 2; if (Math.random() < 0.05) x += 36;
                }
            }
        });
        const sh = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 2.7), basic({ map: shelf })); sh.position.set(O.x - 0.3, O.y + 1.5, O.z - 2.45); G.add(sh);
        // a window with blinds, daylight coming through
        const blinds = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#fff8ea'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(160,140,110,.55)'; for (let y = 0; y < h; y += 12) g.fillRect(0, y, w, 4); g.fillStyle = '#d9cdb8'; g.fillRect(0, 0, w, 6); g.fillRect(0, h - 6, w, 6); });
        const win = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.6), basic({ map: blinds })); win.position.set(O.x + 2.95, O.y + 1.6, O.z - 0.9); win.rotation.y = -Math.PI / 2; G.add(win);
        // framed diploma and a photo
        const dip = canvasTex(256, 192, (g, w, h) => { g.fillStyle = '#5a3a1e'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4efe2'; g.fillRect(14, 14, w - 28, h - 28); g.fillStyle = '#8a6a2a'; g.font = '700 16px Georgia'; g.textAlign = 'center'; g.fillText('IJAZAH', w / 2, 60); g.fillStyle = '#666'; for (let y = 80; y < 150; y += 12) g.fillRect(50, y, w - 100, 3); g.fillStyle = '#c9a43a'; g.beginPath(); g.arc(w - 60, h - 50, 14, 0, Math.PI * 2); g.fill(); });
        const dp = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.45), basic({ map: dip })); dp.position.set(O.x + 1.5, O.y + 2.1, O.z - 2.44); G.add(dp);
        const plant = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10), stdM(0x2f6a3a, 0.9)); plant.position.set(O.x - 1.6, O.y + 1.15, O.z - 2.0); plant.scale.y = 1.3; G.add(plant);
        cyl(G, stdM(0xe8e2d6, 0.6), O.x - 1.6, O.y + 0.38, O.z - 2.0, 0.22, 0.17, 0.76, 16);
        // desk, chair, laptop (the webcam), lamp, mug, books
        const wood = stdM(0x6a4a30, 0.5);
        box(G, wood, O.x, O.y + 0.74, O.z - 0.85, 1.6, 0.05, 0.75);
        box(G, wood, O.x - 0.7, O.y + 0.37, O.z - 0.85, 0.05, 0.74, 0.7); box(G, wood, O.x + 0.7, O.y + 0.37, O.z - 0.85, 0.05, 0.74, 0.7);
        const oc = new THREE.Group(); oc.position.set(O.x, O.y, O.z - 1.72); G.add(oc);
        box(oc, stdM(0x1b1e26, 0.7), 0, 0.42, 0, 0.52, 0.08, 0.5); box(oc, stdM(0x1b1e26, 0.7), 0, 0.85, -0.28, 0.5, 0.8, 0.07);
        const ol = new THREE.Group(); ol.position.set(O.x + SPOTS.webcam.x, O.y + 0.77, O.z - 0.62); G.add(ol);
        box(ol, stdM(0x2a2c30, 0.4, { metalness: 0.5 }), 0, 0, -0.1, 0.34, 0.014, 0.24);
        const scr = box(ol, stdM(0x2a2c30, 0.4, { metalness: 0.5 }), 0, 0.12, 0.02, 0.34, 0.23, 0.01); scr.rotation.x = 0.2;
        const lampG = new THREE.Group(); lampG.position.set(O.x + 0.6, O.y + 0.77, O.z - 1.0); G.add(lampG);
        cyl(lampG, stdM(0x222222, 0.4), 0, 0.01, 0, 0.08, 0.08, 0.02, 14); cyl(lampG, stdM(0x222222, 0.4), 0, 0.22, 0, 0.012, 0.012, 0.42, 8);
        const shade = cyl(lampG, stdM(0xe8dcc0, 0.8), 0, 0.45, 0, 0.07, 0.13, 0.14, 16); shade.material.emissive = new THREE.Color(0x553a18);
        cyl(G, stdM(0x8a2a2a, 0.4), O.x - 0.45, O.y + 0.82, O.z - 0.9, 0.04, 0.035, 0.1, 14);
        for (let i = 0; i < 3; i++) box(G, stdM([0x1f3f7a, 0x7a1f1f, 0xe8e2d6][i], 0.7), O.x - 0.62, O.y + 0.79 + i * 0.035, O.z - 1.05, 0.22, 0.03, 0.3, 0.1 * i);
        G.traverse(o => { o.frustumCulled = true; o.castShadow = false; o.receiveShadow = false; });
    }

    // the channel's outside-broadcast van, parked behind the reporter
    _buildVan() {
        const g = new THREE.Group();
        const livery = canvasTex(1024, 384, (c, w, h) => {
            c.fillStyle = '#f4f5f7'; c.fillRect(0, 0, w, h);
            const gr = c.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#0f2c66'); gr.addColorStop(1, '#123a86');
            c.fillStyle = gr; c.beginPath(); c.moveTo(0, h * 0.62); c.lineTo(w, h * 0.38); c.lineTo(w, h); c.lineTo(0, h); c.fill();
            c.fillStyle = '#e31b23'; c.beginPath(); c.moveTo(0, h * 0.58); c.lineTo(w, h * 0.34); c.lineTo(w, h * 0.38); c.lineTo(0, h * 0.62); c.fill();
            logo(c, w * 0.3, h * 0.3, 90);
            c.fillStyle = '#0f2c66'; c.font = '800 40px Arial'; c.textAlign = 'left'; c.fillText('BERITA NUSANTARA', w * 0.45, h * 0.32);
            c.fillStyle = '#fff'; c.font = '700 28px Arial'; c.fillText('SIARAN LANGSUNG · OB VAN 03', w * 0.5, h * 0.86);
        });
        const body = new THREE.MeshStandardMaterial({ map: livery, roughness: 0.4 });
        const white = stdM(0xf4f5f7, 0.4), dark = stdM(0x15171b, 0.5), glass = stdM(0x1a2230, 0.1, { metalness: 0.6 });
        const b = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.3, 2.1), [white, white, white, white, body, body]);   // box faces read correctly from outside on both sides b.position.set(-0.6, 1.55, 0); b.rotation.y = Math.PI / 2; g.add(b);
        box(g, white, 0, 1.15, 2.2, 2.1, 1.5, 1.2);                     // cab
        box(g, glass, 0, 1.45, 2.81, 1.9, 0.6, 0.02);
        for (const [x, z] of [[-0.95, 1.9], [0.95, 1.9], [-0.95, -1.6], [0.95, -1.6]]) { const w = cyl(g, dark, x, 0.4, z, 0.4, 0.4, 0.28, 16); w.rotation.z = Math.PI / 2; }
        // the dish on the roof, pointed at the sky
        const dish = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 10, 0, Math.PI * 2, 0, 0.75), stdM(0xe9ebef, 0.35, { side: THREE.DoubleSide }));
        dish.position.set(0, 3.15, -0.6); dish.rotation.x = -2.2; g.add(dish);
        cyl(g, dark, 0, 2.85, -0.6, 0.06, 0.08, 0.4, 10);
        cyl(g, dark, 0, 3.0, -0.2, 0.02, 0.02, 0.7, 6).rotation.x = 0.9;
        // a mast with a light
        cyl(g, stdM(0x9aa0a8, 0.3, { metalness: 0.8 }), -0.8, 3.3, 1.2, 0.04, 0.05, 1.6, 8);
        g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
        return g;
    }

    // ------------------------------------------------------------ the cast
    // (re)create the people, after the crowd has been repopulated
    ensureStaff() {
        if (this.staff.anchor && this.civ.list.includes(this.staff.anchor)) return;
        this.figures.detachAll();
        const S = SETS.studio, P = SETS.press, O = SETS.office, A = SPOTS;
        const add = (o, outfit) => {
            const c = this.civ.addStaff(o);
            this.civ._dropFace(c);
            this.figures.attach(c, { pants: 0x24262c, skin: 0xc8986f, hairCol: 0x15110e, ...outfit });
            return c;
        };
        this.staff.anchor = add({ x: S.x + A.anchor.x, y: S.y, z: S.z + A.anchor.z, yaw: A.anchor.yaw, name: 'RATNA KUSUMA', fem: true, hijab: true, age: 34, kind: 'desk', sit: true },
            { top: 'blazer', topCol: 0x1c2a4e, innerCol: 0xf3efe7, hair: 'hijab', hijab: true, hijabCol: 0xc48e84, lapel: true, skin: 0xd2a17b, lip: 0xa5525a, eye: 0x2a170c });
        this.staff.anchor.script.lean = 0.12;
        this.staff.prof = add({ x: S.x + A.prof.x, y: S.y, z: S.z + A.prof.z, yaw: A.prof.yaw, name: 'PROF. DR. HARYO WIBISONO', fem: false, age: 63, glasses: true, kind: 'interview', sit: true },
            { top: 'batik', topCol: 0x6b4423, ink: 0x26140a, accent: 0xd8b46a, hair: 'receding', hairCol: 0xbab5ad, glasses: true, glassCol: 0x4a3018, lapel: true, skin: 0xb07a52, pants: 0x2a2a2e, beard: false });
        this.staff.gov = add({ x: P.x + A.gov.x, y: P.y + 0.2, z: P.z + A.gov.z, yaw: A.gov.yaw, name: 'DIMAS ARYAPUTRA', fem: false, age: 48, kind: 'podium' },
            { top: 'suit', topCol: 0x1a1f2b, innerCol: 0xf4f4f0, tie: 0x1f3d7a, pin: true, hair: 'short', hairCol: 0x0e0d0c, skin: 0xa87650, pants: 0x1a1f2b });
        this.staff.guest = add({ x: O.x + A.guest.x, y: O.y, z: O.z + A.guest.z, yaw: A.guest.yaw, name: 'GUEST', fem: false, age: 50, kind: 'interview', sit: true }, GUESTS[1].outfit);
        this.staff.reporter = add({ x: 0, y: gnd(0, 0), z: 0, yaw: 0, name: 'ANDI PRASETYO', fem: false, age: 31, mic: true, kind: 'reporter' },
            { top: 'pressvest', innerCol: 0x8fb3d9, hair: 'short', hairCol: 0x0e0d0c, earpiece: true, helmet: true, mic: true, lanyard: true, card: 'ANDI P.', skin: 0xa8734c, pants: 0x3a3a3e });
        this.staff.reporter.hidden = true;
        this.staff.sari = add({ x: 0, y: gnd(0, 0), z: 0, yaw: 0, name: 'SARI WULANDARI', fem: true, hijab: true, age: 29, mic: true, kind: 'reporter' },
            { top: 'pressvest', innerCol: 0xe8d9c4, hair: 'hijab', hijab: true, hijabCol: 0x6a2a3a, earpiece: true, mic: true, lanyard: true, card: 'SARI W.', skin: 0xc8986f, pants: 0x2e2e34, lip: 0x9a4a52 });
        this.staff.sari.hidden = true;
        // the person a reporter interviews in the field (dressed for the role each time)
        this.staff.subject = add({ x: 0, y: gnd(0, 0), z: 0, yaw: 0, name: 'NARASUMBER', fem: false, age: 45, kind: 'interview' }, { top: 'shirt', topCol: 0x6a6a6a });
        this.staff.subject.hidden = true; this.subjKey = null;
        // journalists in the press room, seen from behind in the wide shot
        this.journos = [];
        const jc = [0x2f3a4a, 0x6a6a6a, 0xe8e2d6, 0x1f3f7a, 0x3a2f2a, 0x8a3b4a];
        [[-2, 0], [-1, 0], [1, 0], [3, 0], [-3, 1], [-1, 1], [2, 1]].forEach(([i, row], k) => {
            const c = this.civ.addStaff({ x: P.x + i * 0.75, y: P.y, z: P.z + 0.8 + row * 1.1 - 0.05, yaw: Math.PI, name: 'WARTAWAN', fem: k % 3 === 1, hijab: k % 3 === 1, age: 25 + k * 4, kind: 'listen', sit: true, col: { shirt: jc[k % jc.length], pants: 0x23262e } });
            this.civ._dropFace(c);
            this.journos.push(c);
        });
        this.guestKey = 'bnpb';
    }
    // dress the video-call guest for the story
    applyGuest(g) {
        if (this.guestKey === g.key) return;
        this.guestKey = g.key;
        const c = this.staff.guest;
        c.name = g.name; c.fem = g.fem; c.age = g.age;
        this.figures.attach(c, { pants: 0x24262c, skin: 0xc8986f, hairCol: 0x15110e, lapel: false, earpiece: g.key.length % 2 === 0, ...g.outfit });
    }
    dressSubject(key, S) {
        if (this.subjKey === key) return this.staff.subject;
        this.subjKey = key; const c = this.staff.subject;
        c.name = S.name; c.fem = S.fem; c.age = S.age;
        this.figures.attach(c, { pants: 0x2a2a30, skin: 0xc8986f, hairCol: 0x15110e, ...S.outfit });
        return c;
    }
    // a reporter and the person they interview, side by side at 'at', both turned toward the camera
    // (which stands toward 'cam' from them); the place is behind them
    placeInterview(rep, at, focus, subj) {
        const d = new THREE.Vector3(focus.x - at.x, 0, focus.z - at.z); if (d.lengthSq() < 1) d.set(0, 0, 1); d.normalize();
        const sd = new THREE.Vector3(-d.z, 0, d.x);
        rep.pos.set(at.x, gnd(at.x, at.z), at.z); rep.fixY = rep.pos.y; rep.hidden = false; rep.yaw = Math.atan2(d.x, d.z) + (subj ? 0.5 : 0);
        if (subj) {
            const sx = at.x + sd.x * 1.15 + d.x * 0.3, sz = at.z + sd.z * 1.15 + d.z * 0.3;
            subj.pos.set(sx, gnd(sx, sz), sz); subj.fixY = subj.pos.y; subj.hidden = false; subj.yaw = Math.atan2(d.x, d.z) - 0.55;
        }
        const vx = at.x + sd.x * -8 + d.x * 5, vz = at.z + sd.z * -8 + d.z * 5;
        this.van.position.set(vx, gnd(vx, vz), vz); this.van.rotation.y = Math.atan2(sd.x, sd.z) + 0.3; this.van.visible = true;
        return rep;
    }
    hideField() { for (const k of ['reporter', 'sari', 'subject']) if (this.staff[k]) this.staff[k].hidden = true; this.van.visible = false; }
    // the reporter stands somewhere safe, with a clear view of the place behind him
    placeReporter(focus, from, at) {
        const r = this.staff.reporter; if (!r) return null;
        if (at) return this._putReporter(r, focus, { x: at.x, z: at.z });
        const dir = new THREE.Vector3().subVectors(from || new THREE.Vector3(0, 0, 400), focus).setY(0);
        if (dir.lengthSq() < 1) dir.set(0, 0, 1); dir.normalize();
        let best = null, bs = -1e9;
        for (let k = 0; k < 9; k++) {
            const d = 560 + Math.random() * 200, a = (Math.random() - 0.5) * 1.2;
            const x = focus.x + (dir.x * Math.cos(a) - dir.z * Math.sin(a)) * d, z = focus.z + (dir.x * Math.sin(a) + dir.z * Math.cos(a)) * d;
            const y = gnd(x, z) + 1.6;
            // can we see the sky above the place from here?
            let clear = 0;
            for (let i = 1; i < 12; i++) { const u = i / 12, px = x + (focus.x - x) * u, pz = z + (focus.z - z) * u, py = y + (gnd(focus.x, focus.z) + 30 - y) * u; if (gnd(px, pz) < py - 1) clear++; }
            const sc = clear * 10 - Math.abs(a) * 5 + Math.random() * 3;
            if (sc > bs) { bs = sc; best = { x, z }; }
        }
        return this._putReporter(r, focus, best);
    }
    _putReporter(r, focus, best) {
        r.pos.set(best.x, gnd(best.x, best.z), best.z); r.fixY = r.pos.y; r.hidden = false;
        const d = new THREE.Vector3(focus.x - best.x, 0, focus.z - best.z).normalize();
        // he faces the camera, his back to the action
        r.yaw = Math.atan2(d.x, d.z);
        // the van parks a few metres behind and to one side of him
        const sd = new THREE.Vector3(-d.z, 0, d.x);
        const vx = best.x + sd.x * 7 + d.x * 4, vz = best.z + sd.z * 7 + d.z * 4;
        this.van.position.set(vx, gnd(vx, vz), vz); this.van.rotation.y = Math.atan2(sd.x, sd.z) + 0.3; this.van.visible = true;
        return r;
    }

    // ------------------------------------------------------------ voice
    speak(text, who) {
        this.spokeDone = true; this.speaking = false;
        if (!this.speakOn || typeof speechSynthesis === 'undefined' || !text) return false;
        try {
            speechSynthesis.cancel();
            if (!this.voices.length) return false;
            const u = new SpeechSynthesisUtterance(text);
            u.lang = 'id-ID';
            const male = this.voices.filter(v => /andika|ardi|male|pria|laki/i.test(v.name)), female = this.voices.filter(v => !male.includes(v));
            const fem = !!(who && who.fem);
            u.voice = (fem ? female[0] : male[0]) || this.voices[0];
            const solo = fem ? !female.length : !male.length;       // only the other voice: shift its pitch
            u.rate = who && who.age > 58 ? 0.96 : who === this.staff.anchor ? 1.04 : 1.0;
            u.pitch = solo ? (fem ? 1.35 : 0.7) : fem ? 1.05 : 0.95; u.volume = 0.95;
            u.onboundary = () => { this.voice = { who, t: this.now }; };
            u.onend = u.onerror = () => { this.speaking = false; this.spokeDone = true; };
            this.speaking = true; this.spokeDone = false; this.voice = { who, t: this.now };
            speechSynthesis.speak(u);
            return true;
        } catch (e) { this.speaking = false; this.spokeDone = true; return false; }
    }
    silence() { this.speaking = false; this.spokeDone = true; try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch (e) { } }

    // ------------------------------------------------------------ per frame
    update(t, dt) {
        this.now = t;
        const v = this.voice && this.speaking ? this.voice : null;
        this.figures.update(t, dt, v);
    }
    setLight(where) {
        const p = SETS[where] || SETS.studio;
        const L = where === 'office' ? [[0.9, 2.2, 0.6], [-1.6, 1.8, 0.8], [1.5, 2.4, -1.4]] : where === 'press' ? [[0.6, 3.6, 1.8], [-2.4, 2.8, 1.0], [0, 3.2, -4.2]] : [[0.4, 3.8, 1.6], [-2.6, 2.6, 0.8], [1.2, 3.6, -4.4]];
        this.key.position.copy(p).add(new THREE.Vector3(...L[0]));
        this.fill.position.copy(p).add(new THREE.Vector3(...L[1]));
        this.rim.position.copy(p).add(new THREE.Vector3(...L[2]));
        this.key.color.setHex(where === 'office' ? 0xffe2c0 : 0xfff1de);
    }
    // the studio video wall shows a live picture: the battlefield, a guest, the reporter
    renderWall(renderer, scene, pose) {
        this._wf = (this._wf || 0) + 1;
        if (this._wf % 3 || !pose) return;
        this.wallCam.position.copy(pose.pos); this.wallCam.fov = pose.fov || 38; this.wallCam.updateProjectionMatrix();
        this.wallCam.up.set(0, 1, 0); this.wallCam.lookAt(pose.look);
        const prev = renderer.getRenderTarget();
        this.wall.visible = false;
        renderer.setRenderTarget(this.wallRT); renderer.render(scene, this.wallCam); renderer.setRenderTarget(prev);
        this.wall.visible = true;
    }
}
