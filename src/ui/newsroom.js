import * as THREE from 'three';
import { gnd, clamp } from '../game/config.js';

// ---------------------------------------------------------------------------
// KBN newsroom: everything the live news channel needs beyond footage from the field.
//  - Sets, built far below the map and closed on every side: the studio (anchor desk, a guest
//    chair and a video wall showing a live picture of the battlefield), a press-conference room
//    and an office for guests joining by video call.
//  - Staff (residents with faces, see civilians.addStaff): the anchor, a professor, a government
//    spokesperson, a rotating video-call guest and a field reporter placed near the action.
//  - What they say: lines for every phase of the story (calm before anything happens, a launch,
//    the aftermath, war mode), filled with live figures. Shown as subtitles and, when the system
//    has an Indonesian voice, read aloud.
//  - Replay: the last seconds of the broadcast are kept as small frames; after a detonation the
//    channel runs them again in slow motion.
// All names, titles and institutions are fictional.
// ---------------------------------------------------------------------------

const Y0 = -3000;
export const SETS = {
    studio: new THREE.Vector3(0, Y0, 0),
    press: new THREE.Vector3(60, Y0, 0),
    office: new THREE.Vector3(120, Y0, 0),
};

function canvasTex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
}
const basic = (o) => new THREE.MeshBasicMaterial(o);

function room(group, o, w, d, h, wallCol, floorMat) {
    const wall = basic({ color: wallCol, side: THREE.BackSide });
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wall); box.position.set(o.x, o.y + h / 2, o.z); group.add(box);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.set(o.x, o.y + 0.005, o.z); group.add(floor);
}
function box(group, mat, x, y, z, w, h, d, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; group.add(m); return m;
}

// ---------------------------------------------------------------- lines
const L = {
    anchor: {
        open: [
            'Selamat datang di Laporan Khusus KBN. Saya Ratna Kusuma.',
            'Situasi di wilayah perbatasan utara masih tegang. Aktivitas militer terpantau sejak pagi.',
            'Sejumlah baterai rudal terlihat bersiaga di wilayah selatan.',
            'Warga di desa-desa sekitar diimbau tetap tenang dan mengikuti arahan petugas.',
            'Kami akan terus memperbarui perkembangan situasi secara langsung.',
            'Rekan kami di lapangan sudah bersiaga. Kita sapa sebentar lagi.',
            'Belum ada pernyataan resmi dari kedua belah pihak hingga saat ini.',
            'Di berbagai kota, warga mulai menyetok kebutuhan pokok sebagai berjaga-jaga.',
            'Penerbangan sipil di jalur utara dialihkan sebagai langkah pencegahan.',
            'Kami menayangkan laporan khusus ini sepanjang hari sampai situasi mereda.',
            'Pantauan satelit menunjukkan pergerakan kendaraan militer di dekat garis depan.',
            'Pemirsa, jangan sebarkan kabar yang belum jelas sumbernya. Ikuti informasi resmi di KBN.',
        ],
        bridge: [
            'Kita jeda sebentar. Setelah ini kami kembali dengan perkembangan terbaru.',
            'Tetap bersama KBN, kami terus memantau situasi.',
            'Kami kembali, dan situasi masih bergerak cepat.',
        ],
        calmHeads: [
            'SIAGA SATU DI PERBATASAN UTARA',
            'KETEGANGAN MEMUNCAK, DIPLOMASI BUNTU',
            'BATERAI RUDAL BERSIAGA, WARGA WASPADA',
            'LAPORAN KHUSUS: BAYANG-BAYANG PERANG',
            'MENANTI LANGKAH BERIKUTNYA',
        ],
        afterHeads: [
            'RUDAL HANTAM {target}, ASAP TEBAL MEMBUMBUNG',
            'LEDAKAN GUNCANG {target}, WARGA MENGUNGSI',
            'PASCA SERANGAN: SITUASI BELUM TERKENDALI',
            'DUNIA MENGECAM, PEMERINTAH SIAGA PENUH',
            'DAMPAK SERANGAN MELUAS, POSKO PENGUNGSIAN DIBUKA',
        ],
        breaking: [
            'Pemirsa, kami sela siaran ini dengan berita terkini.',
            'Peluncuran rudal baru saja terdeteksi.',
            'Kami segera hubungkan Anda dengan gambar langsung dari lapangan.',
        ],
        warBreaking: [
            'Pemirsa, sirene peringatan berbunyi di sejumlah kota.',
            'Rudal musuh dilaporkan mengarah ke wilayah kita.',
            'Warga diminta segera menuju tempat perlindungan terdekat.',
        ],
        after: [
            'Pemirsa, kita kembali ke perkembangan terbaru dari wilayah utara.',
            'Hingga saat ini tercatat {impacts} ledakan sejak siang tadi.',
            'Ribuan warga dilaporkan mengungsi ke balai desa dan sekolah terdekat.',
            'Asap tebal masih terlihat dari lokasi ledakan.',
            'Jalur menuju lokasi ditutup untuk kendaraan umum.',
        ],
        casualties: ['{dead} warga dilaporkan meninggal dunia dan {hurt} lainnya luka-luka.', 'Jumlah korban dikhawatirkan masih akan bertambah.'],
        toReplay: ['Mari kita lihat kembali detik-detik ledakan tersebut.', 'Berikut tayangan ulang saat ledakan terjadi.'],
        toExpert: ['Untuk membahas situasi ini, sudah bersama kami di studio Profesor Haryo Wibisono, pengamat militer.', 'Kita minta pandangan dari Profesor Haryo. Selamat siang, Prof.'],
        toPress: ['Kita beralih ke pernyataan resmi pemerintah yang baru saja disampaikan.', 'Juru bicara Kementerian Pertahanan memberikan keterangan pers.'],
        toCall: ['Sudah tersambung juga melalui panggilan video, {guestName}.', 'Kita sapa narasumber kami melalui sambungan video.'],
        toField: ['Kita langsung ke lokasi bersama rekan kami Andi Prasetyo. Andi, silakan.', 'Rekan kami sudah berada di lapangan. Andi, bagaimana situasi terkini?'],
    },
    reporter: {
        calm: [
            'Terima kasih, Ratna. Saya berada sekitar setengah kilometer dari lokasi.',
            'Situasi di sini masih relatif tenang, namun kewaspadaan sangat terasa.',
            'Sejak pagi warga terlihat beraktivitas seperti biasa.',
            'Petugas sudah menyiapkan jalur evakuasi bila sewaktu-waktu diperlukan.',
            'Kami akan terus memantau dari sini. Kembali ke studio.',
        ],
        after: [
            'Ratna, dari posisi saya asap hitam masih membumbung tinggi di belakang saya.',
            'Getaran ledakan terasa sampai ke tempat kami berdiri.',
            'Ambulans terus berdatangan, warga ikut membantu mengevakuasi korban.',
            'Akses menuju lokasi sudah ditutup, hanya petugas yang diizinkan masuk.',
            'Bau asap cukup menyengat hingga ke titik ini.',
            'Sebagian warga memilih bertahan di luar rumah karena takut ada ledakan susulan.',
            'Demikian laporan dari lokasi. Kembali ke studio.',
        ],
    },
    prof: {
        calm: [
            'Pengerahan baterai rudal seperti ini adalah sinyal yang sangat serius.',
            'Secara historis, ketegangan seperti ini bisa berubah sangat cepat.',
            'Yang paling penting sekarang, jalur diplomasi harus tetap terbuka.',
            'Rudal balistik jarak pendek sulit dicegat bila diluncurkan dalam jumlah banyak.',
            'Kedua pihak sedang saling mengukur kekuatan. Ini fase yang berbahaya.',
        ],
        after: [
            'Melihat rekaman tadi, ini serangan dengan tingkat presisi yang cukup tinggi.',
            'Yang saya khawatirkan adalah eskalasi. Satu serangan bisa memicu balasan.',
            'Hukum humaniter internasional jelas melindungi warga sipil.',
            'Permukiman yang sangat dekat dengan sasaran militer membuat risiko korban sipil sangat besar.',
            'Dalam beberapa jam ke depan kita perlu mencermati respons dari pihak lawan.',
            'Ini bukan lagi sekadar unjuk kekuatan. Ini sudah konflik terbuka.',
        ],
    },
    gov: {
        calm: [
            'Pemerintah terus memantau situasi selama dua puluh empat jam.',
            'Kami meminta masyarakat tidak terpancing informasi yang belum terverifikasi.',
            'Seluruh sistem pertahanan dalam keadaan siaga penuh.',
            'Kami tetap mengedepankan jalur diplomasi.',
        ],
        after: [
            'Pemerintah menyampaikan duka yang mendalam kepada keluarga korban.',
            'Kami telah memerintahkan evakuasi warga dalam radius tiga kilometer.',
            'Bantuan logistik dan tim medis sudah diberangkatkan ke lokasi.',
            'Investigasi menyeluruh sedang berlangsung.',
            'Kami akan mengambil langkah yang diperlukan untuk melindungi warga negara.',
        ],
        war: [
            'Sistem pertahanan udara kita berhasil mencegat sebagian rudal musuh.',
            'Warga di kota diminta segera menuju tempat perlindungan saat sirene berbunyi.',
            'Serangan terhadap kota-kota kita tidak akan dibiarkan.',
        ],
    },
    guests: [
        { key: 'law', name: 'DR. LARAS WIDYANINGRUM', role: 'Pakar Hukum Internasional', fem: true,
          calm: ['Setiap pihak wajib membedakan sasaran militer dan objek sipil.', 'Pengerahan senjata di dekat permukiman sudah menimbulkan pertanyaan hukum.', 'Dewan keamanan seharusnya bersidang sebelum situasi memburuk.'],
          after: ['Serangan yang mengenai warga sipil berpotensi melanggar hukum humaniter internasional.', 'Dunia internasional perlu segera mendorong gencatan senjata.', 'Dokumentasi seperti rekaman warga tadi bisa menjadi bukti penting.', 'Pelaku serangan terhadap sasaran sipil dapat dimintai pertanggungjawaban.'] },
        { key: 'bnpb', name: 'IR. BAMBANG SUSILO', role: 'Kepala Pusat Data Kebencanaan', fem: false,
          calm: ['Kami sudah menyiapkan dua belas posko pengungsian di wilayah selatan.', 'Persediaan logistik cukup untuk seminggu pertama.', 'Warga diminta mengenali jalur evakuasi di sekitar tempat tinggal.'],
          after: ['Kami mendata sedikitnya {fledN} warga sudah mengungsi.', 'Posko pengungsian dibuka di balai desa dan sekolah-sekolah terdekat.', 'Kebutuhan mendesak saat ini adalah air bersih, selimut, dan obat-obatan.', 'Kami minta warga tidak kembali ke rumah sebelum dinyatakan aman.'] },
        { key: 'rs', name: 'DR. ANDREAS SIREGAR', role: 'Direktur Rumah Sakit Daerah', fem: false,
          calm: ['Kami menyiagakan seluruh unit gawat darurat dan menambah stok darah.', 'Dokter dan perawat cadangan sudah dipanggil untuk berjaga.'],
          after: ['Rumah sakit kami menerima puluhan pasien sejak ledakan terjadi.', 'Sebagian besar luka akibat pecahan kaca dan reruntuhan bangunan.', 'Kami membutuhkan donor darah, terutama golongan O.', 'Tim medis kami bekerja tanpa henti sejak siang.'] },
        { key: 'eco', name: 'DR. MAYA ANGGRAINI', role: 'Ekonom Senior', fem: true,
          calm: ['Pasar saham sudah bereaksi, indeks turun hampir dua persen.', 'Harga bahan bakar mulai naik karena kekhawatiran jalur distribusi terganggu.', 'Investor cenderung menunggu dan menahan diri sampai situasinya jelas.'],
          after: ['Kerusakan infrastruktur akan membebani perekonomian daerah dalam waktu lama.', 'Nilai tukar tertekan, dan harga pangan di wilayah terdampak melonjak.', 'Pemulihan ekonomi bergantung pada seberapa cepat situasi keamanan terkendali.'] },
        { key: 'bmkg', name: 'IR. SURYA DHARMA', role: 'Pakar Meteorologi', fem: false,
          calm: ['Cuaca di wilayah utara cukup cerah, jarak pandang baik.', 'Angin bertiup lemah dari barat laut, kondisi ideal untuk operasi udara.'],
          after: ['Angin saat ini membawa asap ke arah timur, menjauhi permukiman padat.', 'Warga di arah angin sebaiknya menutup jendela dan memakai masker.', 'Partikel debu dari ledakan dapat bertahan beberapa jam di udara.'] },
        { key: 'diplo', name: 'DUBES (PURN.) WAHYU HARTONO', role: 'Mantan Duta Besar', fem: false,
          calm: ['Saluran komunikasi tidak resmi antara kedua pihak sebenarnya masih terbuka.', 'Negara-negara sahabat sudah menawarkan diri menjadi penengah.', 'Dalam situasi seperti ini, satu kesalahan bahasa bisa menjadi pemicu.'],
          after: ['Setelah korban jatuh, ruang untuk berunding menjadi jauh lebih sempit.', 'Pertemuan darurat dengan perwakilan negara sahabat sangat mungkin digelar.', 'Tekanan internasional harus diarahkan agar kedua pihak menahan diri.'] },
        { key: 'jend', name: 'MARSEKAL (PURN.) EKO SANTOSO', role: 'Analis Pertahanan', fem: false,
          calm: ['Penempatan peluncur di selatan menunjukkan postur pertahanan, bukan serangan.', 'Pertahanan udara berlapis adalah kunci melindungi kota-kota besar.', 'Kesiapan logistik sama pentingnya dengan jumlah rudal.'],
          after: ['Dari pola serangannya, lawan menargetkan fasilitas pendukung lebih dulu.', 'Pertahanan udara kita harus memprioritaskan radar dan pusat komando.', 'Membalas tanpa data akurat justru berisiko mengenai warga sipil.'] },
        { key: 'ngo', name: 'NINDYA PERMATA', role: 'Koordinator Bantuan Kemanusiaan', fem: true,
          calm: ['Kami menyiapkan tenda, dapur umum, dan layanan kesehatan keliling.', 'Relawan sudah mendaftar lebih dari lima ratus orang.'],
          after: ['Anak-anak dan lansia adalah kelompok yang paling rentan saat ini.', 'Dapur umum sudah berjalan, tetapi kebutuhan air bersih masih kurang.', 'Kami mengajak masyarakat menyumbang lewat kanal resmi saja.', 'Banyak keluarga terpisah, posko kami membuka layanan pencarian anggota keluarga.'] },
    ],
};
const pickN = (arr, n) => { const a = arr.slice(), out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(Math.random() * a.length), 1)[0]); return out; };

// ---------------------------------------------------------------- replay
class Replay {
    constructor() { this.frames = []; this.acc = 0; this.busy = false; this.play = null; }
    capture(canvas, t, dt) {
        this.acc += dt;
        if (this.acc < 1 / 15 || this.busy || this.play || typeof createImageBitmap !== 'function') return;
        this.acc = 0; this.busy = true;
        createImageBitmap(canvas, { resizeWidth: 640, resizeHeight: Math.round(640 * canvas.height / canvas.width), resizeQuality: 'low' })
            .then(b => { this.frames.push({ t, b }); while (this.frames.length && t - this.frames[0].t > 12) this.frames.shift().b.close?.(); })
            .catch(() => { }).finally(() => { this.busy = false; });
    }
    // play the frames around time tc at 0.5×
    start(tc) {
        const fr = this.frames.filter(f => f.t > tc - 3.2 && f.t < tc + 2.6);
        if (fr.length < 8) return false;
        this.play = { fr, t0: performance.now(), k: 0 };
        return true;
    }
    stop() { this.play = null; }
    draw(cv) {
        const P = this.play; if (!P || !cv) return;
        const el = (performance.now() - P.t0) / 1000 * 0.5;           // half speed
        const t = P.fr[0].t + el;
        let i = P.k; while (i < P.fr.length - 1 && P.fr[i + 1].t <= t) i++;
        P.k = i;
        const g = cv.getContext('2d'), W = cv.width, H = cv.height, b = P.fr[i].b;
        // a slow push in on the replay
        const z = 1 + el * 0.03;
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        g.drawImage(b, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z);
        if (t > P.fr[P.fr.length - 1].t) this.play.done = true;
    }
}

// ---------------------------------------------------------------- newsroom
export class Newsroom {
    constructor(scene, civ) {
        this.scene = scene; this.civ = civ;
        this.group = new THREE.Group(); scene.add(this.group);
        this.replay = new Replay();
        this.staff = {};
        this.guestIdx = 0;
        this.voice = null; this.speakOn = true;
        this._build();
        this.light = new THREE.PointLight(0xfff2e0, 60, 22, 1.6); this.light.position.copy(SETS.studio).add(new THREE.Vector3(0, 3.6, 3)); scene.add(this.light);
        this.fillLight = new THREE.PointLight(0xdfe8ff, 25, 18, 1.6); this.fillLight.position.copy(SETS.studio).add(new THREE.Vector3(-3, 2.5, 2)); scene.add(this.fillLight);
        if (typeof speechSynthesis !== 'undefined') {
            const pickV = () => { const v = speechSynthesis.getVoices(); this.voices = v.filter(x => /^id/i.test(x.lang)); };
            pickV(); speechSynthesis.onvoiceschanged = pickV;
        }
    }

    _build() {
        const G = this.group;
        // ---- studio
        const S = SETS.studio;
        room(G, S, 16, 12, 5.2, 0x1b2f55, new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 0.25, metalness: 0.4 }));
        // video wall: a live picture of the battlefield
        this.wallRT = new THREE.WebGLRenderTarget(640, 360, { colorSpace: THREE.SRGBColorSpace });
        this.wallCam = new THREE.PerspectiveCamera(38, 16 / 9, 1, 9000);
        this.wall = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.6), basic({ map: this.wallRT.texture, toneMapped: false }));
        this.wall.position.set(S.x, S.y + 2.45, S.z - 5.2); G.add(this.wall);
        const frameM = basic({ color: 0x05070c });
        box(G, frameM, S.x, S.y + 2.45, S.z - 5.25, 6.7, 3.9, 0.05);
        // LED side panels with the channel's identity
        const ident = canvasTex(256, 512, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#7a0a16'); gr.addColorStop(0.5, '#d8192b'); gr.addColorStop(1, '#5a0710');
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            g.strokeStyle = 'rgba(255,255,255,.12)'; for (let i = -h; i < h; i += 26) { g.beginPath(); g.moveTo(0, i); g.lineTo(w, i + w * 0.6); g.stroke(); }
            g.fillStyle = '#fff'; g.font = '900 92px Arial'; g.textAlign = 'center'; g.fillText('KBN', w / 2, h * 0.42);
            g.font = '700 26px Arial'; g.fillText('BERITA', w / 2, h * 0.52); g.fillText('NUSANTARA', w / 2, h * 0.58);
        });
        for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 4.2), basic({ map: ident })); p.position.set(S.x + s * 5.2, S.y + 2.3, S.z - 5.0); p.rotation.y = -s * 0.35; G.add(p); }
        const skyline = canvasTex(1024, 256, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0d2140'); gr.addColorStop(1, '#1c3c6b'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
            g.fillStyle = 'rgba(255,255,255,.05)'; for (let x = 0; x < w; x += 18) { const bh = 40 + Math.random() * 140; g.fillRect(x, h - bh, 14, bh); }
            g.fillStyle = 'rgba(255,220,150,.25)'; for (let i = 0; i < 260; i++) g.fillRect(Math.random() * w, h - Math.random() * 160, 2, 2);
        });
        const back = new THREE.Mesh(new THREE.PlaneGeometry(16, 4), basic({ map: skyline })); back.position.set(S.x, S.y + 2.6, S.z - 5.95); G.add(back);
        // ceiling light strips
        for (let i = -2; i <= 2; i++) box(G, basic({ color: 0xfff6e6 }), S.x + i * 2.8, S.y + 5.1, S.z, 0.25, 0.04, 10);
        // the desk: a shallow arc of panels, glossy top, a red lit front with the logo
        const deskTop = new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.2, metalness: 0.1 });
        const deskFront = basic({ map: canvasTex(512, 128, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#5a0710'); gr.addColorStop(0.5, '#e01c2f'); gr.addColorStop(1, '#5a0710');
            g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '900 64px Arial'; g.textAlign = 'center'; g.fillText('KBN', w / 2, h * 0.68);
        }) });
        for (let i = -2; i <= 2; i++) {
            const a = i * 0.22, r = 4.2, x = S.x + Math.sin(a) * r, z = S.z - 4.4 + Math.cos(a) * r;
            box(G, deskTop, x, S.y + 0.78, z, 1.0, 0.05, 0.75, a);
            box(G, i === 0 ? deskFront : basic({ color: 0x8a0d18 }), x + Math.sin(a) * 0.36, S.y + 0.39, z + Math.cos(a) * 0.36, 1.0, 0.76, 0.04, a);
        }
        // guest chair area: a small round table
        box(G, deskTop, S.x + 2.6, S.y + 0.6, S.z + 0.2, 0.7, 0.04, 0.7);
        box(G, basic({ color: 0x1a2236 }), S.x + 2.6, S.y + 0.3, S.z + 0.2, 0.12, 0.6, 0.12);
        // ---- press room
        const P = SETS.press;
        room(G, P, 12, 10, 4.2, 0x1d2f55, new THREE.MeshStandardMaterial({ color: 0x3a2f2a, roughness: 0.8 }));
        const emblem = (g, x, y, r) => {
            g.fillStyle = '#c9a43a'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#16294d'; g.beginPath(); g.arc(x, y, r * 0.8, 0, Math.PI * 2); g.fill();
            g.fillStyle = '#c9a43a'; g.beginPath();
            for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.3 : r * 0.62; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
            g.fill();
        };
        const pressWall = canvasTex(1024, 512, (g, w, h) => {
            g.fillStyle = '#16294d'; g.fillRect(0, 0, w, h);
            for (let y = 60; y < h; y += 150) for (let x = (y / 150 % 2) * 110 + 90; x < w; x += 250) {
                emblem(g, x, y, 34);
                g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '700 12px Arial'; g.textAlign = 'center'; g.fillText('KEMENTERIAN PERTAHANAN', x, y + 56);
            }
        });
        const pw = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.2), basic({ map: pressWall })); pw.position.set(P.x, P.y + 2.1, P.z - 4.95); G.add(pw);
        const podiumFront = basic({ map: canvasTex(256, 384, (g, w, h) => {
            g.fillStyle = '#1b2d52'; g.fillRect(0, 0, w, h); emblem(g, w / 2, h * 0.36, 70);
            g.fillStyle = '#fff'; g.font = '700 20px Arial'; g.textAlign = 'center'; g.fillText('KEMENTERIAN', w / 2, h * 0.68); g.fillText('PERTAHANAN', w / 2, h * 0.75);
        }) });
        box(G, basic({ color: 0x14223f }), P.x, P.y + 0.6, P.z - 2.0, 0.75, 1.2, 0.5);
        box(G, podiumFront, P.x, P.y + 0.6, P.z - 1.74, 0.72, 1.15, 0.01);
        box(G, basic({ color: 0x0d1626 }), P.x, P.y + 1.22, P.z - 2.0, 0.85, 0.05, 0.6);
        // a cluster of microphones on the lectern
        const micM = new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.5 });
        for (let i = 0; i < 6; i++) {
            const a = (i - 2.5) * 0.18, m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), micM);
            m.position.set(P.x + Math.sin(a) * 0.18, P.y + 1.42, P.z - 1.8); m.rotation.x = 0.5; m.rotation.z = -a; G.add(m);
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), basic({ color: [0xc8102e, 0x1e5bb8, 0xf2c230, 0x222222, 0x2c8a4b, 0xffffff][i] })); head.position.set(P.x + Math.sin(a) * 0.3, P.y + 1.58, P.z - 1.72); G.add(head);
        }
        // flags on poles (a generic navy standard with the emblem)
        const flagTex = canvasTex(256, 384, (g, w, h) => { g.fillStyle = '#1b2d52'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9a43a'; g.fillRect(0, h - 20, w, 20); emblem(g, w / 2, h * 0.42, 60); });
        for (const s of [-1, 1]) {
            box(G, basic({ color: 0xc9a43a }), P.x + s * 1.6, P.y + 1.3, P.z - 3.6, 0.04, 2.6, 0.04);
            const f = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.4), basic({ map: flagTex, side: THREE.DoubleSide })); f.position.set(P.x + s * 1.6 + 0.37 * s, P.y + 1.9, P.z - 3.6); G.add(f);
        }
        // ---- video-call office
        const O = SETS.office;
        room(G, O, 7, 6, 3.2, 0x2a2420, new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.7 }));
        const shelf = canvasTex(512, 384, (g, w, h) => {
            g.fillStyle = '#3a2718'; g.fillRect(0, 0, w, h);
            const cols = ['#7a1f1f', '#1f3f7a', '#2f6a3a', '#c9a43a', '#5a4a3a', '#8a6a4a', '#202020', '#e8e2d6'];
            for (let row = 0; row < 4; row++) {
                const y0 = 20 + row * 92; g.fillStyle = '#26170d'; g.fillRect(0, y0 + 74, w, 12);
                for (let x = 10; x < w - 10;) { const bw = 10 + Math.random() * 16, bh = 50 + Math.random() * 22; g.fillStyle = cols[Math.floor(Math.random() * cols.length)]; g.fillRect(x, y0 + 74 - bh, bw, bh); x += bw + 2; if (Math.random() < 0.06) x += 30; }
            }
        });
        const sh = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 3.0), basic({ map: shelf })); sh.position.set(O.x, O.y + 1.6, O.z - 2.95); G.add(sh);
        const plant = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10), new THREE.MeshStandardMaterial({ color: 0x2f6a3a, roughness: 0.9 })); plant.position.set(O.x - 1.4, O.y + 1.2, O.z - 2.4); G.add(plant);
        box(G, basic({ color: 0x6a4a30 }), O.x - 1.4, O.y + 0.45, O.z - 2.4, 0.4, 0.9, 0.4);
        // desks and chairs so sitting people sit on something
        const wood = new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.6 }), seat = new THREE.MeshStandardMaterial({ color: 0x1b1e26, roughness: 0.8 });
        box(G, wood, O.x, O.y + 0.74, O.z - 0.85, 1.5, 0.05, 0.7);
        box(G, wood, O.x, O.y + 0.37, O.z - 0.85, 1.4, 0.74, 0.04);
        box(G, seat, O.x, O.y + 0.38, O.z - 1.75, 0.5, 0.06, 0.5); box(G, seat, O.x, O.y + 0.72, O.z - 2.0, 0.5, 0.7, 0.06);
        const laptop = box(G, basic({ color: 0x15171b }), O.x + 0.35, O.y + 0.8, O.z - 0.85, 0.34, 0.012, 0.24);
        box(G, seat, S.x + 2.6, S.y + 0.38, S.z + 1.3, 0.5, 0.06, 0.5); box(G, seat, S.x + 2.62, S.y + 0.72, S.z + 1.55, 0.5, 0.7, 0.06);
        box(G, seat, S.x, S.y + 0.38, S.z - 1.45, 0.5, 0.06, 0.5); box(G, seat, S.x, S.y + 0.72, S.z - 1.7, 0.5, 0.7, 0.06);
        G.traverse(o => { o.frustumCulled = true; o.castShadow = false; o.receiveShadow = false; });
    }

    // (re)create the people, after the crowd has been repopulated
    ensureStaff() {
        if (this.staff.anchor && this.civ.list.includes(this.staff.anchor)) return;
        const S = SETS.studio, P = SETS.press, O = SETS.office;
        this.staff.anchor = this.civ.addStaff({ x: S.x, y: S.y, z: S.z - 1.15, yaw: Math.PI, name: 'RATNA KUSUMA', fem: true, hijab: true, age: 34, kind: 'desk', sit: true, col: { shirt: 0xb3172a, pants: 0x1e1f26, skin: 0xc8986f, hair: 0x23273a } });
        this.staff.prof = this.civ.addStaff({ x: S.x + 2.6, y: S.y, z: S.z + 0.95, yaw: Math.PI * 0.86, name: 'PROF. DR. HARYO WIBISONO', fem: false, age: 63, glasses: true, kind: 'interview', sit: true, col: { shirt: 0x2f3440, pants: 0x23262e, skin: 0xb07a52, hair: 0x8a8580 } });
        this.staff.gov = this.civ.addStaff({ x: P.x, y: P.y, z: P.z - 2.55, yaw: Math.PI, name: 'DIMAS ARYAPUTRA', fem: false, age: 48, kind: 'podium', col: { shirt: 0x1d2433, pants: 0x1d2433, skin: 0xb07a52, hair: 0x0e0d0c } });
        this.staff.guest = this.civ.addStaff({ x: O.x, y: O.y, z: O.z - 1.6, yaw: Math.PI, name: 'GUEST', fem: true, age: 45, glasses: true, kind: 'interview', sit: true, col: { shirt: 0x3a4a6a, pants: 0x2b2b30, skin: 0xc8986f, hair: 0x1a1410 } });
        this.staff.reporter = this.civ.addStaff({ x: 0, y: gnd(0, 0), z: 0, yaw: 0, name: 'ANDI PRASETYO', fem: false, age: 31, mic: true, kind: 'reporter', col: { shirt: 0x1f3a5a, pants: 0x2b2b30, skin: 0xb07a52, hair: 0x0e0d0c } });
    }
    // the reporter stands somewhere safe with the action behind him, facing the camera
    placeReporter(focus, from) {
        const r = this.staff.reporter; if (!r) return null;
        const dir = new THREE.Vector3().subVectors(from || new THREE.Vector3(0, 0, 400), focus).setY(0);
        if (dir.lengthSq() < 1) dir.set(0, 0, 1); dir.normalize();
        const d = 520 + Math.random() * 160, a = (Math.random() - 0.5) * 0.6;
        const x = focus.x + (dir.x * Math.cos(a) - dir.z * Math.sin(a)) * d, z = focus.z + (dir.x * Math.sin(a) + dir.z * Math.cos(a)) * d;
        r.pos.set(x, gnd(x, z), z); r.fixY = r.pos.y;
        return r;
    }
    guestByKey(k) { return L.guests.find(g => g.key === k) || L.guests[0]; }
    anchorHeads(ph) { return ph === 'after' ? L.anchor.afterHeads : L.anchor.calmHeads; }
    applyGuest(g) {
        const c = this.staff.guest, i = L.guests.indexOf(g);
        c.name = g.name; c.fem = g.fem; c.hijab = false; c.age = 38 + (i * 7) % 25;
        c.glasses = g.fem || i % 2 === 0;
        c.col.shirt = [0x3a4a6a, 0x5a2f4a, 0x2f4a3a, 0x4a3a2f, 0x2f3a4a, 0x6a2f2f, 0x3a3a3a, 0x2f5a5a][i % 8];
        c.col.hair = g.fem ? 0x2a1d14 : [0x1a1410, 0x3b3b3b, 0x58483a][i % 3];
        c.col.skin = [0xc8986f, 0xb07a52, 0x8d5a3b, 0xd8ae88][i % 4];
        if (c.faceG) { const U = c.faceG.userData; U.glasses.visible = c.glasses; U.hair.color.setHex(c.col.hair); U.skin.color.setHex(c.col.skin); }
    }
    // (older) the video-call guest changes with each call
    nextGuest() {
        const g = L.guests[this.guestIdx++ % L.guests.length], c = this.staff.guest;
        c.name = g.name; c.fem = g.fem; c.glasses = g.fem || Math.random() < 0.5;
        if (c.faceG) c.faceG.userData.glasses.visible = c.glasses;
        c.col.shirt = g.fem ? 0x5a2f4a : 0x2f3a4a; c.col.hair = g.fem ? 0x2a1d14 : 0x3b3b3b;
        if (c.faceG) c.faceG.userData.hair.color.setHex(c.col.hair);
        return g;
    }

    // ---------------------------------------------------------------- what is said
    fill(line, F) { return line.replace(/\{(\w+)\}/g, (_, k) => (F[k] != null ? F[k] : '')); }
    lines(kind, phase, F, war) {
        const n = (a, k) => pickN(a, k).map(l => this.fill(l, F));
        switch (kind) {
            case 'open': return n(L.anchor.open, 3);
            case 'breaking': return n(war ? L.anchor.warBreaking : L.anchor.breaking, 2);
            case 'anchorAfter': return [...n(L.anchor.after, 1), ...(F.dead > 0 ? n(L.anchor.casualties, 1) : []), ...n(L.anchor.after, 1)];
            case 'toReplay': return n(L.anchor.toReplay, 1);
            case 'toExpert': return n(L.anchor.toExpert, 1);
            case 'toPress': return n(L.anchor.toPress, 1);
            case 'toCall': return n(L.anchor.toCall, 1);
            case 'toField': return n(L.anchor.toField, 1);
            case 'reporter': return phase === 'calm' ? [L.reporter.calm[0], ...n(L.reporter.calm.slice(1, -1), 2), L.reporter.calm.at(-1)] : [L.reporter.after[0], ...n(L.reporter.after.slice(1, -1), 2), L.reporter.after.at(-1)];
            case 'prof': return n(phase === 'calm' ? L.prof.calm : L.prof.after, 3);
            case 'gov': return n(phase === 'calm' ? L.gov.calm : war ? [...L.gov.after, ...L.gov.war] : L.gov.after, 3);
            case 'guest': return n(phase === 'calm' ? F.guest.calm : F.guest.after, 3);
        }
        return [];
    }
    speak(text, who) {
        if (!this.speakOn || typeof speechSynthesis === 'undefined' || !text) return;
        try {
            speechSynthesis.cancel();
            if (!this.voices || !this.voices.length) return;
            const u = new SpeechSynthesisUtterance(text);
            u.lang = 'id-ID'; u.voice = this.voices[(who && who.fem ? 0 : this.voices.length - 1) % this.voices.length];
            u.rate = who && who.age > 55 ? 0.95 : 1.05; u.pitch = who && who.fem ? 1.1 : 0.9; u.volume = 0.9;
            speechSynthesis.speak(u);
        } catch (e) { /* no voice */ }
    }
    silence() { try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch (e) { } }

    // ---------------------------------------------------------------- per frame
    setLight(where) {
        const p = SETS[where] || SETS.studio;
        this.light.position.copy(p).add(new THREE.Vector3(0, 3.4, 3.2));
        this.fillLight.position.copy(p).add(new THREE.Vector3(-2.6, 2.4, 2.2));
    }
    // the studio video wall shows a live picture of where it is happening
    renderWall(renderer, scene, focus, t) {
        this._wf = (this._wf || 0) + 1;
        if (this._wf % 3) return;
        const f = focus || new THREE.Vector3(0, 0, -600);
        const a = t * 0.02;
        this.wallCam.position.set(f.x + Math.cos(a) * 900, gnd(f.x, f.z) + 260, f.z + Math.sin(a) * 900);
        this.wallCam.lookAt(f.x, gnd(f.x, f.z) + 40, f.z);
        const prev = renderer.getRenderTarget();
        this.wall.visible = false;
        renderer.setRenderTarget(this.wallRT); renderer.render(scene, this.wallCam); renderer.setRenderTarget(prev);
        this.wall.visible = true;
    }
}
