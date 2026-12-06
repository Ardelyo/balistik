import * as THREE from 'three';
import { ENV } from '../game/config.js';
import { PLACES } from '../game/roads.js';

// ---------------------------------------------------------------------------
// KBN data graphics: the full-screen boards a news channel puts up while someone quotes numbers.
// The figures are live: they come from the world (Civilians, Response, the war), not from the
// script. Each board animates in (panels slide, numbers count up, bars grow) and is drawn on a
// 1280×720 canvas, shown full screen over the programme and on the studio video wall.
//
//   korban    casualty board: dead, injured, taken to hospital
//   evakuasi  evacuees, bus trips, the camp
//   unit      units on the scene by service, roads closed
//   peta      map of the area: roads, the blast with 1 and 3 km rings, hospital, camp, live units
//   rs        the hospital: patients received, emergency-room load, blood stock
//   ledakan   every detonation today with time and place
//   pasar     market board: index, exchange rate, rice and fuel prices
//   angin     wind and smoke direction over the map
// All names and figures are fictional.
// ---------------------------------------------------------------------------

const NAVY = '#0b1b3d', NAVY2 = '#132a5c', RED = '#d71920', WHITE = '#f7f8fa', GREY = '#9aa6bd', GOLD = '#f2b705';
const FONT = (w, s) => `${w} ${s}px Bahnschrift, 'Roboto Condensed', 'Arial Narrow', Arial, sans-serif`;
const ease = (u) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
const nf = (n) => Math.round(n).toLocaleString('id-ID');

// which board a line of the script asks for, by what it talks about
const CUES = [
    ['korban', /(meninggal|tewas|korban jiwa|luka-luka|korban luka)/i],
    ['rs', /(pasien|rumah sakit|donor darah|igd|tim medis)/i],
    ['evakuasi', /(mengungsi|pengungsi|posko|evakuasi warga|bus evakuasi|dievakuasi)/i],
    ['unit', /(ambulans|tim sar|pemadam|damkar|petugas gabungan|aparat keamanan|pasukan|kendaraan taktis|garis polisi|ditutup)/i],
    ['ledakan', /(\d+ ledakan|ledakan tercatat|titik ledakan)/i],
    ['pasar', /(indeks saham|nilai tukar|harga (bahan bakar|beras|pangan)|investor|pasar sudah)/i],
    ['angin', /(arah angin|angin (saat ini|bertiup)|asap .*arah|kualitas udara|partikel)/i],
    ['peta', /(radius|kilometer dari|zona (bahaya|evakuasi)|jalur evakuasi)/i],
];
export function cueOf(text) { for (const [k, re] of CUES) if (re.test(text)) return k; return null; }

export class NewsGfx {
    constructor() {
        this.c = document.createElement('canvas'); this.c.width = 1280; this.c.height = 720;
        this.g = this.c.getContext('2d');
        this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace;
        this.type = null; this.t0 = 0; this.D = null; this.last = {};
    }
    // put up a board; D = live figures and the world (see newsdesk._figures)
    show(type, D, t) { this.type = type; this.t0 = t; this.D = D; this.last[type] = t; }
    hide() { this.type = null; }
    recently(type, t, s = 40) { return this.last[type] != null && t - this.last[type] < s; }
    draw(t, out) {
        if (!this.type) return false;
        const g = this.g, u = t - this.t0, D = this.D;
        g.clearRect(0, 0, 1280, 720);
        this._bg(g, u);
        this['_' + this.type](g, u, D);
        this._foot(g, u, D);
        this.tex.needsUpdate = true;
        if (out) { const o = out.getContext('2d'); o.clearRect(0, 0, out.width, out.height); o.drawImage(this.c, 0, 0, out.width, out.height); }
        return true;
    }

    // ------------------------------------------------------------ frame
    _bg(g, u) {
        const gr = g.createLinearGradient(0, 0, 1280, 720); gr.addColorStop(0, '#0d2250'); gr.addColorStop(1, '#060f26');
        g.fillStyle = gr; g.fillRect(0, 0, 1280, 720);
        // a slow sweep of light and a fine grid, like a channel's graphics package
        g.globalAlpha = 0.06; g.strokeStyle = '#7fa6ff'; g.lineWidth = 1;
        for (let x = 0; x < 1280; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 720); g.stroke(); }
        for (let y = 0; y < 720; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(1280, y); g.stroke(); }
        g.globalAlpha = 0.08; const sx = ((u * 160) % 1800) - 300; const sw = g.createLinearGradient(sx, 0, sx + 260, 0);
        sw.addColorStop(0, 'rgba(255,255,255,0)'); sw.addColorStop(0.5, '#fff'); sw.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = sw; g.fillRect(0, 0, 1280, 720); g.globalAlpha = 1;
    }
    _title(g, u, kicker, title) {
        const k = ease(u / 0.45), x = -700 * (1 - k);
        g.fillStyle = RED; g.fillRect(70 + x, 64, 14, 86);
        g.fillStyle = GREY; g.font = FONT(700, 24); g.textAlign = 'left'; g.fillText(kicker, 100 + x, 90);
        g.fillStyle = WHITE; g.font = FONT(800, 52); g.fillText(title, 100 + x, 142);
        // KBN corner mark
        g.fillStyle = RED; g.fillRect(1120, 62, 92, 44); g.fillStyle = WHITE; g.font = FONT(900, 30); g.textAlign = 'center'; g.fillText('KBN', 1166, 95); g.textAlign = 'left';
    }
    _foot(g, u, D) {
        const k = ease((u - 0.3) / 0.5);
        g.globalAlpha = k;
        g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(70, 640, 1140, 1);
        g.fillStyle = GREY; g.font = FONT(600, 20); g.textAlign = 'left';
        g.fillText(`SUMBER: ${this.src || 'PUSAT DATA KBN'}  ·  DATA SEMENTARA PUKUL ${D.clock || '--.--'} WIB`, 70, 672);
        g.textAlign = 'right'; g.fillText('GRAFIS: KBN BERITA NUSANTARA', 1210, 672); g.textAlign = 'left';
        g.globalAlpha = 1;
    }
    _panel(g, x, y, w, h, u, delay, accent = RED) {
        const k = ease((u - delay) / 0.5); if (k <= 0) return 0;
        g.globalAlpha = k; const dy = 30 * (1 - k);
        g.fillStyle = 'rgba(11,27,61,.92)'; g.fillRect(x, y + dy, w, h);
        g.fillStyle = accent; g.fillRect(x, y + dy, 8, h);
        g.globalAlpha = 1; return k;
    }
    _big(g, x, y, w, u, delay, value, label, sub, accent = RED) {
        const k = this._panel(g, x, y, w, 300, u, delay, accent); if (!k) return;
        const n = value * ease((u - delay - 0.1) / 1.1);
        g.globalAlpha = k; g.fillStyle = WHITE; g.textAlign = 'center';
        g.font = FONT(900, 128); g.fillText(nf(n), x + w / 2, y + 170);
        g.font = FONT(800, 34); g.fillStyle = accent === RED ? '#ff8a8f' : GOLD; g.fillText(label, x + w / 2, y + 225);
        if (sub) { g.font = FONT(500, 22); g.fillStyle = GREY; g.fillText(sub, x + w / 2, y + 266); }
        g.textAlign = 'left'; g.globalAlpha = 1;
    }

    // ------------------------------------------------------------ boards
    _korban(g, u, D) {
        this.src = 'DINAS KESEHATAN DAN BPBD'; this._title(g, u, 'DATA KORBAN SEMENTARA', `KORBAN SERANGAN DI ${D.village.toUpperCase()}`);
        this._big(g, 70, 210, 360, u, 0.25, D.dead, 'MENINGGAL DUNIA', 'masih dapat bertambah');
        this._big(g, 460, 210, 360, u, 0.45, D.hurt, 'LUKA-LUKA', 'luka ringan hingga berat', '#f2b705');
        this._big(g, 850, 210, 360, u, 0.65, D.toHosp, 'DIRAWAT DI RS', `${D.trips} perjalanan ambulans`, '#f2b705');
        const k = ease((u - 1.2) / 0.5); g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(600, 26);
        g.fillText(`${nf(D.searching)} bangunan rusak masih disisir tim SAR gabungan`, 70, 570); g.globalAlpha = 1;
    }
    _evakuasi(g, u, D) {
        this.src = 'BADAN PENANGGULANGAN BENCANA DAERAH'; this._title(g, u, 'PENGUNGSIAN', 'WARGA MENGUNGSI KE POSKO SELATAN');
        this._big(g, 70, 210, 480, u, 0.25, D.evacN, 'JIWA MENGUNGSI', 'balai desa, sekolah, dan posko', '#f2b705');
        const rows = [['BUS EVAKUASI DIKERAHKAN', D.bus], ['RUMAH DITINGGALKAN', Math.round(D.evacN / 3.6)], ['POSKO DIBUKA', D.posko], ['DAPUR UMUM', Math.max(1, Math.round(D.posko / 2))]];
        rows.forEach(([l, v], i) => {
            const k = this._panel(g, 590, 210 + i * 78, 620, 66, u, 0.45 + i * 0.12, '#f2b705'); if (!k) return;
            g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(700, 28); g.fillText(l, 620, 254 + i * 78);
            g.textAlign = 'right'; g.font = FONT(900, 40); g.fillText(nf(v * ease((u - 0.6 - i * 0.12) / 0.9)), 1190, 258 + i * 78); g.textAlign = 'left'; g.globalAlpha = 1;
        });
        const k = ease((u - 1.3) / 0.5); g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(600, 26);
        g.fillText('Kebutuhan mendesak: air bersih · selimut · obat-obatan · popok bayi', 70, 590); g.globalAlpha = 1;
    }
    _unit(g, u, D) {
        this.src = 'POSKO GABUNGAN TANGGAP DARURAT'; this._title(g, u, 'PENANGANAN DI LOKASI', 'PETUGAS GABUNGAN DIKERAHKAN');
        const rows = [['AMBULANS', D.amb, '#ffffff', '#d0101e', '119'], ['POLISI', D.police, '#1c2c5a', '#f2f2f2', 'POL'], ['PEMADAM KEBAKARAN', D.damkar, '#c8141a', '#ffffff', '113'],
            ['TIM SAR GABUNGAN', D.sar, '#e8641e', '#ffffff', 'SAR'], ['TNI', D.army, '#4b5320', '#e6e2c8', 'TNI'], ['BUS EVAKUASI', D.bus, '#1d4f91', '#ffffff', 'BUS']];
        rows.forEach(([l, v, bg, fg, code], i) => {
            const col = i % 2, row = i >> 1, x = 70 + col * 580, y = 205 + row * 120;
            const k = this._panel(g, x, y, 560, 100, u, 0.25 + i * 0.1, bg === '#ffffff' ? '#d0101e' : bg); if (!k) return;
            g.globalAlpha = k;
            g.fillStyle = bg; g.fillRect(x + 30, y + 22, 80, 56); g.fillStyle = fg; g.font = FONT(900, 20); g.textAlign = 'center';
            g.font = FONT(900, 26); g.fillText(code, x + 70, y + 59);
            g.textAlign = 'left'; g.fillStyle = WHITE; g.font = FONT(700, 30); g.fillText(l, x + 135, y + 62);
            g.textAlign = 'right'; g.font = FONT(900, 52); g.fillText(nf(v * ease((u - 0.4 - i * 0.1) / 0.8)), x + 535, y + 70); g.textAlign = 'left';
            g.globalAlpha = 1;
        });
        const k = ease((u - 1.2) / 0.5); g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(600, 26);
        g.fillText(`${nf(D.blocks)} titik jalan ditutup  ·  ${nf(D.units)} unit kendaraan dikerahkan sejak ledakan pertama`, 70, 600); g.globalAlpha = 1;
    }
    _ledakan(g, u, D) {
        this.src = 'PUSAT DATA KBN'; this._title(g, u, 'KRONOLOGI', `${D.impacts} LEDAKAN TERCATAT HARI INI`);
        const L = (D.incidents || []).slice(-6);
        if (!L.length) L.push({ name: D.target, clock: D.clock, blasts: D.impacts || 1 });
        L.forEach((I, i) => {
            const k = this._panel(g, 70, 205 + i * 70, 1140, 58, u, 0.25 + i * 0.12); if (!k) return;
            g.globalAlpha = k; g.fillStyle = GOLD; g.font = FONT(900, 30); g.fillText(`${I.clock} WIB`, 100, 245 + i * 70);
            g.fillStyle = WHITE; g.font = FONT(700, 30); g.fillText(String(I.name).toUpperCase(), 290, 245 + i * 70);
            g.textAlign = 'right'; g.fillStyle = GREY; g.font = FONT(600, 24); g.fillText(I.blasts > 1 ? `${I.blasts} LEDAKAN` : '1 LEDAKAN', 1185, 244 + i * 70); g.textAlign = 'left';
            g.globalAlpha = 1;
        });
    }
    _rs(g, u, D) {
        this.src = 'RSUD UTARA'; this._title(g, u, 'LAYANAN KESEHATAN', 'RSUD UTARA TANGANI KORBAN');
        this._big(g, 70, 210, 400, u, 0.25, D.toHosp, 'PASIEN DITERIMA', 'sejak ledakan pertama', '#f2b705');
        const bars = [['KETERISIAN IGD', Math.min(0.98, 0.35 + D.toHosp * 0.04), '#d71920'], ['RUANG OPERASI', Math.min(0.95, 0.3 + D.toHosp * 0.025), '#f2b705'], ['STOK DARAH GOL. O', Math.max(0.12, 0.7 - D.toHosp * 0.03), '#2fae5e']];
        bars.forEach(([l, v, c], i) => {
            const k = this._panel(g, 510, 210 + i * 102, 700, 86, u, 0.45 + i * 0.12, c); if (!k) return;
            g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(700, 26); g.fillText(l, 540, 245 + i * 102);
            const w = 600 * v * ease((u - 0.6 - i * 0.12) / 0.9);
            g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(540, 258 + i * 102, 600, 18); g.fillStyle = c; g.fillRect(540, 258 + i * 102, w, 18);
            g.textAlign = 'right'; g.font = FONT(900, 30); g.fillStyle = WHITE; g.fillText(`${Math.round(v * 100)}%`, 1190, 245 + i * 102); g.textAlign = 'left';
            g.globalAlpha = 1;
        });
        const k = ease((u - 1.3) / 0.5); g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(600, 26);
        g.fillText('Warga diminta mendonorkan darah di unit transfusi terdekat', 70, 590); g.globalAlpha = 1;
    }
    _pasar(g, u, D) {
        this.src = 'BURSA EFEK NUSANTARA, BANK SENTRAL'; this._title(g, u, 'EKONOMI', 'PASAR BEREAKSI ATAS KETEGANGAN');
        const drop = D.impacts > 0 ? 2.6 + Math.min(4, D.impacts * 0.6) : 1.9;
        const k = this._panel(g, 70, 205, 700, 400, u, 0.25);
        if (k) {
            g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(700, 26); g.fillText('INDEKS SAHAM NUSANTARA (INS)', 100, 245);
            // the day's line: drifting, then the fall after the news
            const pts = 60, x0 = 100, x1 = 740, y0 = 280, y1 = 570, n = Math.floor(pts * ease((u - 0.4) / 1.4));
            g.strokeStyle = 'rgba(255,255,255,.1)'; g.lineWidth = 1; for (let i = 0; i < 5; i++) { const y = y0 + (y1 - y0) * i / 4; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); }
            g.strokeStyle = RED; g.lineWidth = 4; g.beginPath();
            let seed = 7;
            for (let i = 0; i <= n; i++) {
                seed = (seed * 9301 + 49297) % 233280; const r = seed / 233280 - 0.5;
                const v = 0.25 + r * 0.05 + (i > pts * 0.55 ? (i - pts * 0.55) / (pts * 0.45) * 0.6 : 0);
                const x = x0 + (x1 - x0) * i / pts, y = y0 + (y1 - y0) * v;
                i ? g.lineTo(x, y) : g.moveTo(x, y);
            }
            g.stroke(); g.globalAlpha = 1;
        }
        const rows = [['INS', `▼ ${drop.toFixed(2).replace('.', ',')}%`, RED], ['KURS NSR/USD', `▼ ${(drop * 0.4).toFixed(2).replace('.', ',')}%`, RED], ['BERAS MEDIUM /KG', `▲ ${(drop * 1.5).toFixed(1).replace('.', ',')}%`, GOLD], ['SOLAR /LITER', `▲ ${(drop * 1.1).toFixed(1).replace('.', ',')}%`, GOLD]];
        rows.forEach(([l, v, c], i) => {
            const k = this._panel(g, 800, 205 + i * 102, 410, 86, u, 0.5 + i * 0.12, c); if (!k) return;
            g.globalAlpha = k; g.fillStyle = WHITE; g.font = FONT(700, 24); g.fillText(l, 830, 242 + i * 102);
            g.fillStyle = c === RED ? '#ff6b70' : GOLD; g.font = FONT(900, 36); g.fillText(v, 830, 280 + i * 102); g.globalAlpha = 1;
        });
    }

    // ------------------------------------------------------------ maps
    _map(g, u, D, box) {
        const [mx, my, mw, mh] = box;
        // frame the area around the incident (or the whole north)
        const c = D.focus || { x: 100, z: -300 }, span = 3400;
        const X = (x) => mx + mw / 2 + (x - c.x) / span * mw, Y = (z) => my + mh / 2 + (z - c.z) / span * mw;
        const k = this._panel(g, mx - 10, my - 10, mw + 20, mh + 20, u, 0.2, '#2a5cff'); if (!k) return null;
        g.save(); g.beginPath(); g.rect(mx, my, mw, mh); g.clip(); g.globalAlpha = k;
        g.fillStyle = '#1a2b1f'; g.fillRect(mx, my, mw, mh);
        g.fillStyle = 'rgba(80,110,70,.25)'; for (let i = 0; i < 40; i++) { const sx = (i * 977) % mw, sy = (i * 631) % mh; g.beginPath(); g.arc(mx + sx, my + sy, 30 + (i % 5) * 12, 0, 6.28); g.fill(); }
        // roads
        if (D.roads) {
            g.strokeStyle = '#d8d2c0'; g.lineWidth = 4; g.lineCap = 'round';
            for (const e of D.roads.edges) { g.beginPath(); e.pts.forEach((p, i) => i ? g.lineTo(X(p.x), Y(p.z)) : g.moveTo(X(p.x), Y(p.z))); g.stroke(); }
        }
        // places
        const ico = { hospital: ['H', '#d0101e'], camp: ['P', '#e0661f'], police: ['POL', '#1c2c5a'], sar: ['SAR', '#e8641e'], army: ['TNI', '#4b5320'], village: ['', '#f2f2f2'], town: ['', '#f2f2f2'] };
        g.font = FONT(700, 18);
        for (const [key, p] of Object.entries(PLACES)) {
            if (!p.name) continue;
            const x = X(p.x), y = Y(p.z), I = ico[p.kind];
            if (I && I[0]) { g.fillStyle = I[1]; g.fillRect(x - 18, y - 12, 36, 24); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(I[0], x, y + 6); }
            else { g.fillStyle = I ? '#f2f2f2' : '#8a96a8'; g.beginPath(); g.arc(x, y, 6, 0, 6.28); g.fill(); }
            g.textAlign = 'left'; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText(p.name, x + 22, y + 6);
        }
        return { X, Y, end: () => { g.restore(); g.globalAlpha = 1; } };
    }
    _peta(g, u, D) {
        this.src = 'BPBD, POSKO GABUNGAN'; this._title(g, u, 'PETA SITUASI', `ZONA BAHAYA DI SEKITAR ${D.village.toUpperCase()}`);
        const M = this._map(g, u, D, [70, 200, 760, 420]); if (!M) return;
        const { X, Y } = M;
        if (D.focus) {
            const px = X(D.focus.x), py = Y(D.focus.z), s = 760 / 3400, pulse = (u * 1.2) % 1;
            for (const [r, a] of [[2000, 0.14], [1000, 0.26]]) { g.fillStyle = `rgba(215,25,32,${a})`; g.beginPath(); g.arc(px, py, r * s * ease((u - 0.5) / 0.8), 0, 6.28); g.fill(); g.strokeStyle = 'rgba(255,90,90,.7)'; g.lineWidth = 2; g.stroke(); }
            g.strokeStyle = `rgba(255,255,255,${1 - pulse})`; g.lineWidth = 3; g.beginPath(); g.arc(px, py, 8 + pulse * 40, 0, 6.28); g.stroke();
            g.fillStyle = RED; g.beginPath(); g.arc(px, py, 9, 0, 6.28); g.fill();
        }
        // live units, as blinking dots
        for (const v of D.vehicles || []) {
            if (v.civil || v.wrecked || v.idle) continue;
            const col = { police: '#4a7bff', ambulance: '#ffffff', damkar: '#ff3030', sar: '#ff8a1a', army: '#a8b46a', jeep: '#a8b46a', bus: '#ffd23a' }[v.kind] || '#fff';
            g.fillStyle = col; g.globalAlpha = 0.6 + 0.4 * Math.sin(u * 8 + v.pos.x); g.beginPath(); g.arc(X(v.pos.x), Y(v.pos.z), 5, 0, 6.28); g.fill(); g.globalAlpha = 1;
        }
        M.end();
        const leg = [['ZONA MERAH · RADIUS 1 KM', 'rgba(215,25,32,.6)'], ['ZONA WASPADA · RADIUS 2 KM', 'rgba(215,25,32,.3)'], ['AMBULANS', '#fff'], ['POLISI', '#4a7bff'], ['TIM SAR', '#ff8a1a'], ['TNI', '#a8b46a'], ['BUS EVAKUASI', '#ffd23a']];
        leg.forEach(([l, c], i) => {
            const k = ease((u - 0.6 - i * 0.08) / 0.4); g.globalAlpha = k;
            g.fillStyle = c; g.fillRect(870, 215 + i * 54, 34, 26); g.fillStyle = WHITE; g.font = FONT(700, 24); g.fillText(l, 920, 236 + i * 54); g.globalAlpha = 1;
        });
    }
    _angin(g, u, D) {
        this.src = 'BADAN METEOROLOGI'; this._title(g, u, 'CUACA DAN KUALITAS UDARA', 'ARAH SEBARAN ASAP DARI LOKASI LEDAKAN');
        const M = this._map(g, u, D, [70, 200, 760, 420]); if (!M) return;
        const { X, Y } = M, w = ENV.mean || { x: 4, z: 0 };
        const sp = Math.hypot(w.x, w.z) || 1, dx = w.x / sp, dz = w.z / sp;
        if (D.focus) {
            const px = X(D.focus.x), py = Y(D.focus.z), L = 320 * ease((u - 0.4) / 1.2);
            // the plume: a widening grey cone downwind
            const gr = g.createLinearGradient(px, py, px + dx * L, py + dz * L); gr.addColorStop(0, 'rgba(90,90,90,.85)'); gr.addColorStop(1, 'rgba(90,90,90,0)');
            g.fillStyle = gr; g.beginPath(); g.moveTo(px, py); g.lineTo(px + dx * L - dz * L * 0.35, py + dz * L + dx * L * 0.35); g.lineTo(px + dx * L + dz * L * 0.35, py + dz * L - dx * L * 0.35); g.closePath(); g.fill();
            g.fillStyle = RED; g.beginPath(); g.arc(px, py, 9, 0, 6.28); g.fill();
        }
        // wind arrows over the map
        g.strokeStyle = 'rgba(160,200,255,.8)'; g.lineWidth = 3;
        for (let i = 0; i < 12; i++) {
            const ax = 130 + (i % 4) * 190 + ((u * 40 * dx) % 60), ay = 250 + Math.floor(i / 4) * 130 + ((u * 40 * dz) % 60);
            g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + dx * 50, ay + dz * 50); g.stroke();
            g.beginPath(); g.moveTo(ax + dx * 50, ay + dz * 50); g.lineTo(ax + dx * 38 - dz * 8, ay + dz * 38 + dx * 8); g.lineTo(ax + dx * 38 + dz * 8, ay + dz * 38 - dx * 8); g.closePath(); g.fillStyle = 'rgba(160,200,255,.8)'; g.fill();
        }
        M.end();
        const dirs = ['UTARA', 'TIMUR LAUT', 'TIMUR', 'TENGGARA', 'SELATAN', 'BARAT DAYA', 'BARAT', 'BARAT LAUT'];
        const ang = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, toward = dirs[Math.round(ang / 45) % 8];
        const rows = [['KECEPATAN ANGIN', `${Math.round(sp * 3.6)} KM/JAM`], ['ASAP BERGERAK KE', toward], ['KUALITAS UDARA', D.impacts > 0 ? 'TIDAK SEHAT' : 'SEDANG'], ['JARAK PANDANG', D.impacts > 0 ? '3 KM' : '8 KM']];
        rows.forEach(([l, v], i) => {
            const k = this._panel(g, 870, 205 + i * 102, 340, 86, u, 0.5 + i * 0.12, '#2a5cff'); if (!k) return;
            g.globalAlpha = k; g.fillStyle = GREY; g.font = FONT(700, 22); g.fillText(l, 900, 240 + i * 102);
            g.fillStyle = WHITE; g.font = FONT(900, 34); g.fillText(v, 900, 278 + i * 102); g.globalAlpha = 1;
        });
    }
}
