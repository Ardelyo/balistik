// ---------------------------------------------------------------------------
// What KBN says on air. Everything is written the way an Indonesian news channel speaks: the
// anchor greets, reads, hands over and asks; guests answer questions one at a time; the
// reporter answers from the field and hands back to the studio; the ministry reads a statement
// and takes a question from the floor. Lines carry live figures through {placeholders}.
//
// A segment is a list of lines { who, text }. who is one of:
//   anchor · prof · gov · guest · reporter · press (a journalist asking from the floor, off camera)
// All people, names and institutions are fictional.
// ---------------------------------------------------------------------------

export const PEOPLE = {
    anchor: { name: 'RATNA KUSUMA', role: 'Pembawa Berita KBN' },
    prof: { name: 'PROF. DR. HARYO WIBISONO', role: 'Pengamat Militer, Universitas Nusa Bangsa' },
    gov: { name: 'DIMAS ARYAPUTRA', role: 'Juru Bicara Kementerian Pertahanan' },
    reporter: { name: 'ANDI PRASETYO', role: 'Reporter KBN' },
    sari: { name: 'SARI WULANDARI', role: 'Reporter KBN' },
    press: { name: '', role: '' },
};

// video-call guests: who they are, how the anchor addresses them, how they are dressed
export const GUESTS = [
    { key: 'law', name: 'DR. LARAS WIDYANINGRUM, S.H., LL.M.', role: 'Pakar Hukum Internasional', call: 'Ibu Laras', fem: true, age: 44,
      outfit: { top: 'blazer', topCol: 0x2c3e5c, innerCol: 0xf2efe6, hair: 'hijab', hijab: true, hijabCol: 0x9a6b5c, glasses: true, skin: 0xc99a74 } },
    { key: 'bnpb', name: 'IR. BAMBANG SUSILO, M.SI.', role: 'Kepala Pusat Data Kebencanaan', call: 'Pak Bambang', fem: false, age: 52,
      outfit: { top: 'shirt', topCol: 0xd9661f, innerCol: 0xd9661f, logo: '#1b2c4a', hair: 'short', hairCol: 0x2b2622, skin: 0xa8734c } },
    { key: 'rs', name: 'DR. ANDREAS SIREGAR, SP.B.', role: 'Direktur RSUD Utara', call: 'Dokter Andreas', fem: false, age: 49,
      outfit: { top: 'coat', innerCol: 0x9fb8d6, tie: 0x2a3550, stetho: true, hair: 'short', hairCol: 0x15110e, glasses: true, skin: 0x9a6a48 } },
    { key: 'eco', name: 'DR. MAYA ANGGRAINI', role: 'Ekonom Senior, Lembaga Kajian Ekonomi Nusantara', call: 'Ibu Maya', fem: true, age: 41,
      outfit: { top: 'blazer', topCol: 0x5a1e2e, innerCol: 0x1a1a1e, hair: 'bob', hairCol: 0x2a1d14, skin: 0xd2a47e, pin: true } },
    { key: 'bmkg', name: 'IR. SURYA DHARMA, M.SC.', role: 'Pakar Meteorologi', call: 'Pak Surya', fem: false, age: 57,
      outfit: { top: 'batik', topCol: 0x23405a, ink: 0x0f1d2c, accent: 0xc9d6e2, hair: 'receding', hairCol: 0x4a4744, glasses: true, skin: 0xb07a52 } },
    { key: 'diplo', name: 'WAHYU HARTONO', role: 'Duta Besar (Purn.)', call: 'Pak Wahyu', fem: false, age: 66,
      outfit: { top: 'suit', topCol: 0x23262e, innerCol: 0xf4f4f0, tie: 0x6a1a24, pin: true, hair: 'receding', hairCol: 0xcfccc6, skin: 0xb88a62 } },
    { key: 'jend', name: 'MARSEKAL (PURN.) EKO SANTOSO', role: 'Analis Pertahanan', call: 'Pak Eko', fem: false, age: 63,
      outfit: { top: 'batik', topCol: 0x5a3a1e, ink: 0x23140a, accent: 0xe0c27a, hair: 'short', hairCol: 0x8d8984, skin: 0x9e6a45 } },
    { key: 'ngo', name: 'NINDYA PERMATA', role: 'Koordinator Bantuan Kemanusiaan, Palang Kasih Nusantara', call: 'Mbak Nindya', fem: true, age: 33,
      outfit: { top: 'fieldvest', innerCol: 0xf2f2f2, text: 'RELAWAN', hair: 'hijab', hijab: true, hijabCol: 0x2b3550, skin: 0xc8986f } },
];

const pick0 = (a) => a[Math.floor(Math.random() * a.length)];
// lines that quote a live figure are only used once the world has it (no "0 ambulans")
const NEEDS = ['amb', 'sar', 'damkar', 'police', 'army', 'bus', 'trips', 'toHosp', 'blocks', 'units', 'dead', 'carried', 'covered', 'wrecked', 'busTrips', 'registered', 'byCar', 'gathering'];
let _F = null;
const usable = (t) => typeof t !== 'string' || !_F || NEEDS.every(k => !t.includes(`{${k}}`) || Number(_F[k]) > 0);
const pick = (a) => { const ok = a.filter(usable); return pick0(ok.length ? ok : a); };
const pickN = (arr, n) => { const a = arr.filter(usable).length >= n ? arr.filter(usable) : arr.slice(), out = []; while (out.length < n && a.length) out.push(a.splice(Math.floor(Math.random() * a.length), 1)[0]); return out; };
export const fill = (s, F) => s.replace(/\{(\w+)\}/g, (_, k) => (F[k] != null ? F[k] : ''));
const L = (who, text) => ({ who, text });

// ---------------------------------------------------------------- headlines
export const HEADS = {
    calm: [
        'SIAGA SATU DI PERBATASAN UTARA',
        'KETEGANGAN MENINGKAT, JALUR DIPLOMASI DIUPAYAKAN',
        'BATERAI RUDAL BERSIAGA, WARGA DIMINTA TENANG',
        'PEMERINTAH PASTIKAN PERTAHANAN UDARA SIAP',
        'WARGA PERBATASAN MULAI SIAPKAN TAS SIAGA',
        'HARGA BAHAN POKOK NAIK DI TENGAH KETEGANGAN',
    ],
    after: [
        'RUDAL HANTAM {target}, ASAP TEBAL MEMBUMBUNG',
        'LEDAKAN GUNCANG {target}, WARGA {village} MENGUNGSI',
        'PASCASERANGAN: {impacts} LEDAKAN TERCATAT HARI INI',
        'POSKO PENGUNGSIAN DIBUKA DI WILAYAH SELATAN',
        'PEMERINTAH TETAPKAN STATUS TANGGAP DARURAT',
        'RUMAH SAKIT DAERAH KEWALAHAN TANGANI KORBAN',
    ],
    war: [
        'SERANGAN RUDAL BERLANJUT, SIRENE TERUS BERBUNYI',
        'PERTAHANAN UDARA CEGAT RUDAL DI ATAS WILAYAH KITA',
        'WARGA KOTA BERLINDUNG DI BASEMEN DAN TEROWONGAN',
    ],
    casualties: '{dead} WARGA DILAPORKAN TEWAS, {hurt} LUKA-LUKA',
};
export const head = (ph, F) => {
    const pool = ph === 'calm' ? HEADS.calm : F.war ? [...HEADS.after, ...HEADS.war] : HEADS.after;
    if (ph !== 'calm' && F.dead > 0 && Math.random() < 0.35) return fill(HEADS.casualties, F);
    return fill(pick(pool), F);
};

// ---------------------------------------------------------------- the anchor
const OPEN = {
    calm: [
        ['Selamat {greet}, pemirsa. Anda menyaksikan Laporan Khusus KBN, saya Ratna Kusuma.',
            'Selamat {greet} dan selamat bergabung di KBN. Saya Ratna Kusuma, kembali menemani Anda dengan perkembangan situasi di perbatasan.'],
        ['Situasi di wilayah perbatasan utara masih tegang. Aktivitas militer terpantau sejak dini hari.',
            'Ketegangan di perbatasan utara belum mereda. Pergerakan kendaraan militer terlihat di sejumlah titik.',
            'Hingga {greet} ini belum ada pernyataan resmi dari pihak seberang terkait pengerahan pasukan mereka.'],
        ['Di wilayah selatan, sejumlah baterai rudal terlihat bersiaga di lapangan terbuka.',
            'Warga di desa-desa sekitar diimbau tetap tenang dan mengikuti arahan aparat setempat.',
            'Penerbangan sipil di jalur utara dialihkan sebagai langkah pencegahan.',
            'Di sejumlah pasar, warga mulai membeli kebutuhan pokok dalam jumlah lebih banyak dari biasanya.'],
    ],
    after: [
        ['Pemirsa, kita kembali ke perkembangan terbaru pascaserangan di wilayah utara.',
            'Pemirsa, KBN terus memantau situasi pascaledakan yang mengguncang {target}.',
            'Selamat {greet}, pemirsa. Kita lanjutkan laporan khusus pascaserangan rudal hari ini.'],
        ['Hingga saat ini tercatat {impacts} ledakan sejak serangan pertama.',
            'Asap tebal masih terlihat dari lokasi ledakan di {target}.',
            'Jalan menuju lokasi ditutup untuk kendaraan umum, hanya petugas dan ambulans yang diizinkan lewat.',
            'Sedikitnya {amb} ambulans, {sar} tim SAR, dan {damkar} unit pemadam kebakaran sudah dikerahkan ke lokasi.',
            'Polisi menutup {blocks} ruas jalan menuju lokasi. Hanya kendaraan petugas yang diizinkan melintas.'],
        ['Petugas mencatat sedikitnya {fledN} warga mengungsi ke balai desa dan sekolah terdekat.',
            'Tim SAR gabungan masih menyisir bangunan yang rusak di sekitar lokasi.',
            'Pemerintah daerah membuka posko pengungsian di wilayah selatan.',
            'Pemerintah daerah mengerahkan {bus} bus untuk mengevakuasi warga {village} ke posko pengungsian di wilayah selatan.',
            'RSUD Utara sejauh ini sudah menerima {toHosp} pasien yang dibawa dengan ambulans.'],
    ],
};
const CASUALTY = ['Data sementara mencatat {dead} warga meninggal dunia dan {hurt} lainnya luka-luka.', 'Korban jiwa tercatat {dead} orang. Jumlah ini masih bisa bertambah karena pencarian masih berlangsung.'];

function anchorOpen(ph, F) {
    const O = OPEN[ph];
    const out = [L('anchor', pick(O[0])), L('anchor', pick(O[1]))];
    if (ph === 'after' && F.dead > 0) out.push(L('anchor', pick(CASUALTY)));
    else out.push(L('anchor', pick(O[2])));
    return out.map(l => ({ ...l, raw: l.text, text: fill(l.text, F) }));
}

// ---------------------------------------------------------------- field: anchor ↔ reporter
const FIELD = {
    intro: ['Kita langsung menuju lokasi. Sudah bergabung rekan saya, Andi Prasetyo. Andi, bagaimana situasi terkini di sana?',
        'Untuk mengetahui kondisi di lapangan, kita sapa rekan kami Andi Prasetyo yang berada di sekitar {village}. Silakan, Andi.',
        'Rekan kami Andi Prasetyo sudah berada di lokasi. Andi, apa yang bisa Anda laporkan?'],
    calm: {
        open: ['Terima kasih, Ratna. Pemirsa, saat ini saya berada di pinggir desa {village}, sekitar {dist} dari kawasan yang dijaga ketat aparat.',
            'Ya, terima kasih Ratna. Saya melaporkan dari {village}. Situasi di sini terpantau relatif tenang, namun kewaspadaan sangat terasa.'],
        body: ['Sejak pagi warga masih beraktivitas, tetapi banyak yang memilih tidak pergi jauh dari rumah.',
            'Aparat desa sudah memasang papan penunjuk jalur evakuasi di beberapa persimpangan.',
            'Beberapa keluarga sudah menitipkan anak-anak mereka ke kerabat di wilayah selatan.',
            'Kendaraan militer sesekali melintas di jalan utama menuju utara.'],
        q: ['Andi, apakah sudah ada imbauan evakuasi dari aparat setempat?', 'Bagaimana kesiapan warga jika sewaktu-waktu situasi memburuk, Andi?', 'Andi, apa yang paling dikhawatirkan warga di sana?'],
        a: ['Sejauh ini belum ada perintah evakuasi, Ratna. Warga hanya diminta menyiapkan tas siaga berisi dokumen, obat, dan air minum.',
            'Kepala desa yang tadi kami temui mengatakan balai desa dan masjid sudah disiapkan sebagai tempat berkumpul.',
            'Yang paling dikhawatirkan warga adalah kepastian. Mereka ingin tahu apakah harus bertahan atau pergi.'],
    },
    after: {
        open: ['Ya Ratna, saat ini saya berada sekitar {dist} dari titik ledakan. Asap hitam masih membumbung tinggi di belakang saya.',
            'Terima kasih Ratna. Dari posisi kami, kepulan asap masih terlihat jelas. Getaran ledakan tadi terasa sampai ke tempat kami berdiri.'],
        body: ['Ambulans terus berdatangan, dan warga ikut membantu mengevakuasi korban.',
            'Akses menuju lokasi sudah ditutup. Hanya petugas yang diizinkan masuk.',
            'Bau asap cukup menyengat hingga ke titik ini, banyak warga menutup hidung dengan kain.',
            'Sebagian warga memilih bertahan di luar rumah karena khawatir ada ledakan susulan.',
            'Kaca-kaca rumah di sepanjang jalan ini pecah akibat gelombang ledakan.',
            'Di belakang saya terlihat ambulans dan mobil pemadam kebakaran yang terus berdatangan ke lokasi.',
            'Polisi sudah memasang garis pembatas dan menutup jalan ini. Kendaraan umum diminta putar balik.',
            'Truk-truk TNI baru saja melintas menuju lokasi untuk mengamankan area.',
            'Tim SAR gabungan dengan rompi oranye terlihat menyisir puing-puing bangunan.',
            'Sejak tadi sudah {trips} kali ambulans bolak-balik membawa korban ke RSUD Utara.'],
        q: ['Andi, apakah sudah ada informasi soal korban dari petugas di sana?', 'Bagaimana kondisi warga yang mengungsi, Andi?', 'Andi, apakah aparat sudah memperluas radius aman?', 'Andi, berapa banyak petugas yang sudah ada di lokasi?'],
        a: ['Petugas belum bisa memberi angka pasti, Ratna. Tetapi kami melihat sedikitnya beberapa korban dibawa dengan tandu.',
            'Warga dikumpulkan di balai desa. Mereka sangat membutuhkan air bersih, selimut, dan obat-obatan.',
            'Ya, aparat meminta semua orang menjauh setidaknya satu kilometer, termasuk kami para wartawan.',
            'Dari pantauan kami ada {amb} ambulans, {police} mobil polisi, dan {sar} tim SAR di lokasi, dibantu kendaraan TNI.'],
    },
    thanks: ['Baik Andi, terima kasih. Tetap utamakan keselamatan Anda dan tim.', 'Terima kasih Andi Prasetyo dari lokasi. Jaga keselamatan.'],
    signoff: ['Baik Ratna. Demikian laporan dari lokasi. Kembali ke studio.', 'Terima kasih Ratna. Andi Prasetyo, KBN, melaporkan dari {village}.'],
};
function fieldSeg(ph, F) {
    _F = F;
    const P = FIELD[ph];
    const [b1, b2] = pickN(P.body, 2), qi = pick0(P.q.map((_, i) => i).filter(i => usable(P.a[i] || '')));
    return [L('anchor', pick(FIELD.intro)), L('reporter', pick(P.open)), L('reporter', b1), L('reporter', b2),
        L('anchor', P.q[qi]), L('reporter', P.a[qi] || pick(P.a)), L('anchor', pick(FIELD.thanks)), L('reporter', pick(FIELD.signoff))]
        .map(l => ({ ...l, raw: l.text, text: fill(l.text, F) }));
}

// ---------------------------------------------------------------- studio guest: anchor ↔ professor
const PROF = {
    intro: ['Untuk membahas situasi ini, sudah bersama saya di studio Profesor Haryo Wibisono, pengamat militer dari Universitas Nusa Bangsa. Selamat {greet}, Prof.',
        'Kita bahas lebih dalam bersama Profesor Haryo Wibisono yang sudah hadir di studio. Selamat {greet}, Profesor.'],
    hello: ['Selamat {greet}, Mbak Ratna. Selamat {greet}, pemirsa.', 'Selamat {greet}. Terima kasih atas undangannya.'],
    calm: [
        ['Prof, bagaimana Anda membaca pengerahan baterai rudal di wilayah selatan ini?',
            ['Pengerahan seperti ini adalah sinyal yang sangat serius. Artinya kita bersiap pada skenario terburuk.', 'Tetapi perlu dicatat, posisinya lebih menunjukkan postur bertahan, bukan menyerang.']],
        ['Seberapa besar kemungkinan situasi ini berubah menjadi konflik terbuka?',
            ['Secara historis, ketegangan seperti ini bisa berubah sangat cepat. Satu insiden kecil saja bisa memicu eskalasi.', 'Karena itu jalur komunikasi militer antara kedua pihak harus tetap terbuka.']],
        ['Apakah sistem pertahanan udara kita cukup untuk melindungi kota-kota besar?',
            ['Pertahanan udara berlapis itu kuncinya. Tetapi rudal balistik dalam jumlah banyak tetap sulit dicegat semuanya.', 'Jadi perlindungan sipil, seperti sirene dan tempat berlindung, sama pentingnya.']],
    ],
    after: [
        ['Prof, dari rekaman yang tadi kita lihat, apa yang bisa Anda simpulkan?',
            ['Dari rekaman tadi, ini serangan dengan tingkat presisi yang cukup tinggi.', 'Yang saya khawatirkan adalah dampaknya bagi warga di sekitar. Permukiman sangat dekat dengan sasaran.']],
        ['Apakah serangan ini bisa memicu eskalasi yang lebih luas?',
            ['Itu kekhawatiran terbesar saya. Satu serangan bisa memicu balasan, lalu balasan berikutnya.', 'Dalam beberapa jam ke depan kita perlu mencermati respons dari pihak lawan.']],
        ['Bagaimana dengan perlindungan warga sipil dalam situasi seperti ini?',
            ['Hukum humaniter internasional jelas, warga sipil harus dilindungi dalam keadaan apa pun.', 'Pemerintah juga perlu segera memperluas zona evakuasi di sekitar sasaran militer.']],
    ],
    thanks: ['Baik, terima kasih Prof atas analisisnya.', 'Terima kasih Profesor Haryo. Kita akan kembali meminta pandangan Anda sebentar lagi.'],
    reply: ['Sama-sama, Mbak Ratna.', 'Terima kasih.'],
};
function expertSeg(ph, F) {
    const [a, b] = pickN(PROF[ph], 2);
    return [L('anchor', pick(PROF.intro)), L('prof', pick(PROF.hello)),
        L('anchor', a[0]), L('prof', a[1][0]), L('prof', a[1][1]),
        L('anchor', b[0]), L('prof', b[1][0]), L('prof', b[1][1]),
        L('anchor', pick(PROF.thanks)), L('prof', pick(PROF.reply))].map(l => ({ ...l, raw: l.text, text: fill(l.text, F) }));
}

// ---------------------------------------------------------------- press conference
const PRESS = {
    intro: ['Pemerintah melalui Kementerian Pertahanan baru saja menggelar konferensi pers. Kita ikuti keterangannya.',
        'Kita beralih ke Gedung Kementerian Pertahanan, di mana juru bicara kementerian sedang memberikan keterangan pers.'],
    hello: ['Selamat {greet}, rekan-rekan media.', 'Terima kasih rekan-rekan media atas kehadirannya.'],
    calm: ['Pemerintah terus memantau perkembangan situasi di perbatasan selama dua puluh empat jam.',
        'Seluruh sistem pertahanan udara berada dalam keadaan siaga penuh.',
        'Kami tetap mengedepankan jalur diplomasi dan berkomunikasi dengan negara-negara sahabat.',
        'Kami meminta masyarakat tidak terpancing informasi yang belum terverifikasi.'],
    after: ['Pemerintah menyampaikan duka yang mendalam kepada keluarga korban.',
        'Kami telah memerintahkan evakuasi warga dalam radius dua kilometer dari lokasi.',
        'Bantuan logistik dan tim medis sudah diberangkatkan ke lokasi sejak siang tadi.',
        'Investigasi menyeluruh sedang berlangsung untuk mengetahui asal serangan.',
        'Sebanyak {units} unit kendaraan, termasuk {amb} ambulans dan {sar} tim SAR, sudah kami kerahkan ke lokasi.',
        'Kami juga mengerahkan {bus} bus untuk mengevakuasi warga ke posko pengungsian di wilayah selatan.'],
    war: ['Sistem pertahanan udara kita berhasil mencegat sebagian rudal yang masuk.',
        'Warga diminta segera menuju tempat perlindungan terdekat setiap kali sirene berbunyi.',
        'Serangan terhadap kota-kota kita tidak akan dibiarkan.'],
    qa: {
        calm: [['Pak, apakah ada rencana evakuasi warga di perbatasan?', 'Rencana itu sudah ada dan siap dijalankan kapan saja. Untuk saat ini warga cukup bersiaga.'],
            ['Apakah pemerintah sudah berkomunikasi dengan pihak seberang?', 'Komunikasi melalui jalur diplomatik tetap berjalan. Detailnya belum bisa kami sampaikan.']],
        after: [['Pak, berapa jumlah korban sampai saat ini?', 'Data masih terus diperbarui oleh tim di lapangan. Kami akan sampaikan angka resmi secepatnya.'],
            ['Apakah pemerintah akan melakukan serangan balasan?', 'Kami tidak akan berspekulasi. Yang pasti, setiap langkah akan diukur dan mengutamakan keselamatan warga.']],
    },
    close: ['Demikian keterangan pers dari juru bicara Kementerian Pertahanan.', 'Itu tadi pernyataan resmi pemerintah yang disampaikan juru bicara Kementerian Pertahanan.'],
};
function pressSeg(ph, F) {
    const st = ph === 'calm' ? PRESS.calm : F.war ? [...pickN(PRESS.after, 1), ...pickN(PRESS.war, 2)] : PRESS.after;
    const [q, a] = pick(PRESS.qa[ph]);
    return [L('anchor', pick(PRESS.intro)), L('gov', pick(PRESS.hello)), ...pickN(st, 3).map(t => L('gov', t)),
        L('press', q), L('gov', a), L('anchor', pick(PRESS.close))].map(l => ({ ...l, raw: l.text, text: fill(l.text, F) }));
}

// ---------------------------------------------------------------- video call guest
const QA = {
    law: {
        calm: [['{call}, dari sisi hukum internasional, bagaimana pengerahan senjata di dekat permukiman ini?', 'Setiap pihak wajib membedakan sasaran militer dan objek sipil.', 'Menempatkan senjata terlalu dekat dengan permukiman sudah menimbulkan pertanyaan hukum.'],
            ['Apa yang seharusnya dilakukan dunia internasional saat ini?', 'Dewan keamanan seharusnya bersidang sebelum situasi memburuk.', 'Pencegahan selalu lebih murah daripada penyelesaian setelah korban jatuh.']],
        after: [['{call}, apakah serangan yang mengenai warga sipil ini bisa dikategorikan pelanggaran?', 'Serangan yang mengenai warga sipil berpotensi melanggar hukum humaniter internasional.', 'Pelakunya dapat dimintai pertanggungjawaban di forum internasional.'],
            ['Apa langkah hukum yang bisa ditempuh pemerintah?', 'Pertama, dokumentasi. Rekaman dan kesaksian warga hari ini bisa menjadi bukti penting.', 'Kedua, membawa persoalan ini ke forum multilateral sesegera mungkin.']],
    },
    bnpb: {
        calm: [['{call}, sejauh mana kesiapan posko pengungsian?', 'Kami sudah menyiapkan dua belas posko di wilayah selatan.', 'Persediaan logistik cukup untuk satu minggu pertama.'],
            ['Apa yang perlu disiapkan warga dari sekarang?', 'Kenali jalur evakuasi di sekitar tempat tinggal masing-masing.', 'Siapkan tas siaga berisi dokumen penting, obat, senter, dan air minum.']],
        after: [['{call}, berapa jumlah warga yang sudah mengungsi?', 'Data kami sementara mencatat sedikitnya {fledN} warga sudah mengungsi.', 'Kami sudah mengerahkan {bus} bus evakuasi dan membuka {posko} posko pengungsian.'],
            ['Apa kebutuhan paling mendesak di posko saat ini?', 'Air bersih, selimut, dan obat-obatan.', 'Kami juga minta warga tidak kembali ke rumah sebelum dinyatakan aman.']],
    },
    rs: {
        calm: [['{call}, bagaimana kesiapan rumah sakit menghadapi situasi darurat?', 'Seluruh unit gawat darurat kami siagakan dan stok darah sudah kami tambah.', 'Dokter dan perawat cadangan juga sudah dipanggil untuk berjaga.']],
        after: [['{call}, berapa pasien yang sudah diterima rumah sakit?', 'Sampai saat ini kami sudah menerima {toHosp} pasien sejak ledakan terjadi.', 'Sebagian besar mengalami luka akibat pecahan kaca dan reruntuhan bangunan.'],
            ['Apa yang paling dibutuhkan rumah sakit sekarang?', 'Kami sangat membutuhkan donor darah, terutama golongan O.', 'Tim medis kami bekerja tanpa henti sejak siang.']],
    },
    eco: {
        calm: [['{call}, bagaimana pasar merespons ketegangan ini?', 'Pasar sudah bereaksi. Indeks saham turun hampir dua persen hari ini.', 'Investor cenderung menahan diri sampai situasinya lebih jelas.'],
            ['Bagaimana dampaknya bagi harga kebutuhan pokok?', 'Harga bahan bakar dan beras mulai naik karena kekhawatiran distribusi terganggu.', 'Pemerintah perlu memastikan stok aman agar tidak terjadi aksi borong.']],
        after: [['{call}, seberapa besar dampak ekonomi dari serangan hari ini?', 'Kerusakan infrastruktur akan membebani perekonomian daerah dalam waktu yang lama.', 'Nilai tukar tertekan, dan harga pangan di wilayah terdampak langsung melonjak.']],
    },
    bmkg: {
        calm: [['{call}, bagaimana kondisi cuaca di wilayah utara saat ini?', 'Cuaca cukup cerah dengan jarak pandang yang baik.', 'Angin bertiup lemah dari barat laut.']],
        after: [['{call}, ke mana arah asap dari lokasi ledakan bergerak?', 'Angin saat ini membawa asap ke arah timur, menjauhi permukiman padat.', 'Warga yang berada di arah angin sebaiknya menutup jendela dan memakai masker.'],
            ['Berapa lama partikel asap ini bisa bertahan di udara?', 'Partikel debu dari ledakan bisa bertahan beberapa jam, tergantung angin.', 'Kami terus memantau kualitas udara di sekitar lokasi.']],
    },
    diplo: {
        calm: [['{call}, apakah masih ada ruang untuk diplomasi?', 'Saluran komunikasi tidak resmi antara kedua pihak sebenarnya masih terbuka.', 'Negara-negara sahabat juga sudah menawarkan diri menjadi penengah.']],
        after: [['{call}, setelah serangan ini, apakah perundingan masih mungkin?', 'Setelah korban jatuh, ruang untuk berunding menjadi jauh lebih sempit.', 'Tetapi justru saat seperti inilah diplomasi paling dibutuhkan.'],
            ['Langkah diplomatik apa yang mungkin diambil pemerintah?', 'Pertemuan darurat dengan perwakilan negara sahabat sangat mungkin digelar dalam waktu dekat.', 'Tekanan internasional harus diarahkan agar kedua pihak menahan diri.']],
    },
    jend: {
        calm: [['{call}, apa arti penempatan peluncur di wilayah selatan?', 'Penempatan itu menunjukkan postur pertahanan, bukan serangan.', 'Kesiapan logistik sama pentingnya dengan jumlah rudal.']],
        after: [['{call}, dari pola serangannya, apa yang bisa dibaca?', 'Lawan tampaknya menargetkan fasilitas pendukung lebih dulu.', 'Pertahanan udara kita harus memprioritaskan radar dan pusat komando.'],
            ['Apakah balasan harus segera dilakukan?', 'Membalas tanpa data yang akurat justru berisiko mengenai warga sipil.', 'Keputusan seperti itu harus diambil dengan sangat hati-hati.']],
    },
    ngo: {
        calm: [['{call}, apa yang sudah disiapkan relawan?', 'Kami menyiapkan tenda, dapur umum, dan layanan kesehatan keliling.', 'Relawan yang mendaftar sudah lebih dari lima ratus orang.']],
        after: [['{call}, bagaimana kondisi para pengungsi saat ini?', 'Anak-anak dan lansia adalah kelompok yang paling rentan.', 'Dapur umum sudah berjalan, tetapi kebutuhan air bersih masih kurang.'],
            ['Bagaimana masyarakat bisa membantu?', 'Kami mengajak masyarakat menyumbang lewat kanal resmi saja.', 'Kami juga membuka layanan pencarian anggota keluarga yang terpisah.']],
    },
};
const CALL = {
    intro: ['Sudah tersambung bersama kita melalui sambungan video, {gname}, {grole}. Selamat {greet}, {call}.',
        'Kita sapa narasumber kami melalui sambungan video, {gname}. Selamat {greet}, {call}.'],
    hello: ['Selamat {greet}, Mbak Ratna. Selamat {greet}, pemirsa.', 'Ya, selamat {greet}.'],
    thanks: ['Baik, terima kasih {call} atas waktu dan penjelasannya.', 'Terima kasih {call}. Semoga situasinya segera membaik.'],
    reply: ['Sama-sama, terima kasih.', 'Terima kasih, Mbak Ratna.'],
};
function callSeg(ph, F, g) {
    const P = QA[g.key], pool = (P[ph] && P[ph].length ? P[ph] : P.calm);
    const pairs = pickN(pool, 2), F2 = { ...F, gname: g.name.replace(/,.*$/, ''), grole: g.role.replace(/,.*$/, '').toLowerCase(), call: g.call };
    const out = [L('anchor', pick(CALL.intro)), L('guest', pick(CALL.hello))];
    for (const p of pairs) out.push(L('anchor', p[0]), L('guest', p[1]), L('guest', p[2]));
    out.push(L('anchor', pick(CALL.thanks)), L('guest', pick(CALL.reply)));
    return out.map(l => ({ ...l, raw: l.text, text: fill(l.text, F2) }));
}

// ---------------------------------------------------------------- breaking, live commentary, replay
export const BREAK = {
    own: ['Pemirsa, kami interupsi sejenak program ini. Berita terkini: peluncuran rudal baru saja terdeteksi dari baterai di wilayah selatan.',
        'Pemirsa, kami sela siaran ini dengan berita terkini. Peluncuran rudal baru saja terpantau dari wilayah selatan.'],
    war: ['Pemirsa, kami interupsi siaran ini. Sirene peringatan berbunyi di sejumlah kota. Rudal dilaporkan mengarah ke wilayah kita.',
        'Berita terkini, pemirsa. Sistem peringatan dini mendeteksi rudal yang masuk ke wilayah kita. Warga diminta segera berlindung.'],
    next: ['Kita langsung ke gambar langsung dari kru kami di lapangan.', 'Kami hubungkan Anda dengan kamera kami di lokasi.'],
};
// the anchor is cut off mid-programme: a voice in her earpiece, a glance off camera, then the news.
// The first facts are what the newsroom has in that minute: unconfirmed, a count, a direction.
BREAK.interrupt = ['Mohon maaf, pemirsa, saya harus memotong. Kami baru saja menerima informasi dari ruang redaksi.',
    'Pemirsa, maaf, kami sela sebentar. Ada informasi yang baru masuk ke meja redaksi kami.',
    'Sebentar, pemirsa. Saya baru mendapat kabar dari produser kami.'];
BREAK.unconf = ['Informasi ini masih sangat awal dan belum terkonfirmasi. {nM} terpantau, dan diperkirakan mengarah ke sekitar {village}.',
    'Yang kami ketahui sejauh ini: {nM} terdeteksi bergerak ke arah {village}. Kami masih menunggu konfirmasi resmi.',
    'Kami tegaskan, data ini belum diverifikasi. Laporan awal menyebut {nM}, dengan arah ke wilayah {village}.'];
BREAK.crew = {
    near: 'Kebetulan reporter kami, Andi Prasetyo, berada tidak jauh dari lokasi itu. Andi, apakah Anda bisa mendengar saya?',
    posko: 'Rekan kami Sari Wulandari saat ini masih berada di posko pengungsian. Sari, apa yang terjadi di sana?',
    here: 'Reporter kami Andi Prasetyo masih berada di sekitar lokasi kejadian sebelumnya. Andi, apa yang Anda lihat?',
    far: 'Kru kami sedang bergerak ke lokasi. Sambil menunggu, kita lihat gambar dari kamera kami yang terdekat.',
};
BREAK.confirm = ['Pemirsa, Kementerian Pertahanan baru saja mengonfirmasi: {nM} memang mengarah ke wilayah {village}. Warga diminta segera berlindung.',
    'Informasi terbaru: juru bicara Kemhan membenarkan adanya serangan ini. {intercept}',
    'Update dari Kemhan: serangan dikonfirmasi. Warga {village} dan sekitarnya diminta menjauhi area terbuka.'];
BREAK.confirmAfter = ['Pemirsa, Kementerian Pertahanan baru saja mengonfirmasi bahwa ledakan di {village} disebabkan oleh serangan rudal. {intercept}',
    'Informasi terbaru: Kemhan membenarkan ledakan tadi berasal dari serangan rudal. Warga diminta menjauhi lokasi dan mengikuti arahan petugas.'];
export function breakingLines(F, opts = {}) {
    const out = [];
    if (opts.interrupt) out.push(L('anchor', pick(BREAK.interrupt)));
    out.push(L('anchor', pick(F.war ? BREAK.war : BREAK.own)), L('anchor', pick(BREAK.unconf)));
    out.push(L('anchor', BREAK.crew[opts.crew] || pick(BREAK.next)));
    return out.map(l => ({ ...l, raw: l.text, text: fill(l.text, F) }));
}
// what the reporter says live over the field footage, by moment
export const LIVE = {
    start: ['Ratna, dari posisi kami, kami bisa melihat jejak asap di langit ke arah utara.',
        'Ya Ratna, warga di sekitar kami mulai berlarian. Kami diminta petugas menjauh dari area terbuka.',
        'Ratna, sirene baru saja berbunyi di sekitar kami. Warga bergegas masuk ke rumah.'],
    base: ['Pemirsa, ini gambar dari kamera kami di luar pangkalan. Rudal baru saja meluncur.',
        'Ini gambar langsung dari kamera kami. Terlihat jejak asap rudal yang baru diluncurkan.'],
    soon: ['Kami mendengar suara gemuruh di langit. Ratna, sepertinya sesuatu akan jatuh tidak jauh dari sini.',
        'Petugas berteriak agar semua orang tiarap. Kami tetap merekam dari posisi aman.'],
    blast: ['Ledakan! Ledakan besar baru saja terjadi di arah {village}!',
        'Ratna, ledakan baru saja terjadi! Getarannya terasa sangat kuat sampai ke posisi kami!'],
    after: ['Asap hitam membumbung tinggi. Kami bisa merasakan panasnya angin dari arah ledakan.',
        'Warga berteriak, sebagian berlari menjauh. Sirene ambulans dan mobil polisi mulai terdengar.',
        'Kami akan tetap di posisi aman ini dan terus memperbarui informasi. Kembali ke studio.'],
};
// how the reporter speaks depends on where the crew is when it happens
LIVE.ask = ['{rcall}, apakah Anda bisa mendengar saya? Apa yang terlihat dari posisi Anda?', '{rcall}, silakan. Apa situasi terkini di sana?'];
LIVE.near = ['Ya Ratna... kami sangat dekat! Kami mendengar suaranya di atas kami, kami harus berlindung!',
    'Ratna, ini sangat dekat dengan kami! Petugas meminta semua tiarap... kami tiarap sekarang!'];
LIVE.posko = ['Ya Ratna, kami masih di posko pengungsian. Sirene terdengar dari sini, warga panik, ibu-ibu memeluk anaknya.',
    'Ratna, di posko ini semua orang diminta merunduk. Relawan menenangkan para pengungsi, beberapa anak menangis.'];
LIVE.here = ['Ya Ratna, kami masih di dekat lokasi ledakan sebelumnya. Petugas di sini berteriak meminta semua orang berlindung.',
    'Ratna, dari sini kami melihat petugas SAR berhenti bekerja dan berlari mencari perlindungan.'];
LIVE.phone = ['Ratna, saya melaporkan lewat telepon karena kami masih di jalan. Dari mobil kami melihat jejak asap di langit.',
    'Ya Ratna, kami sedang menuju lokasi. Jalan mulai padat oleh warga yang keluar dari desa.'];
LIVE.arrive = ['Ratna, kami baru saja tiba. Kami akan mencoba mendekat, tetapi polisi menahan kami di sini.',
    'Kami sudah sampai, Ratna. Kami mengambil posisi aman di sini.'];
LIVE.lost = ['Andi? Andi, apakah Anda masih bersama kami? ...Sepertinya kita kehilangan sambungan dengan Andi.',
    'Andi... Andi? Kami kehilangan gambar dari lokasi. Kami berusaha menghubungi kembali kru kami.'];
LIVE.back = ['Ratna... maaf, kami terjatuh tadi. Kami semua selamat, tetapi ledakannya sangat dekat. Debu di mana-mana.',
    'Ratna, kami baik-baik saja. Kamera kami sempat jatuh. Ledakan itu terjadi tidak sampai satu kilometer dari kami.'];
LIVE.relief = ['Syukurlah, Andi. Tolong jaga keselamatan Anda dan tim.', 'Andi, utamakan keselamatan. Jangan ambil risiko.'];
LIVE.choppy = ['{rcall}, suara Anda putus-putus. Bisa diulangi?', 'Maaf {rcall}, sambungannya terputus-putus. Silakan diulangi.'];
// the reporter calls each service as it reaches the scene
LIVE.resp = [
    ['police', 'Ratna, mobil polisi baru saja tiba. Petugas langsung memasang garis pembatas dan menutup jalan.'],
    ['ambulance', 'Ambulans pertama sudah sampai di lokasi. Petugas medis berlari membawa tandu.'],
    ['damkar', 'Mobil pemadam kebakaran juga sudah tiba dan mulai menyemprotkan air ke titik api.'],
    ['sar', 'Tim SAR gabungan dengan rompi oranye baru saja turun dan mulai menyisir lokasi.'],
    ['army', 'Truk-truk TNI berdatangan. Prajurit mulai mengamankan area di sekitar lokasi.'],
    ['bus', 'Bus evakuasi terlihat menuju desa untuk menjemput warga.'],
];
export const REPLAY = {
    open: ['Pemirsa, kita lihat kembali detik-detik ledakan tersebut dalam tayangan ulang.', 'Berikut tayangan ulang saat ledakan terjadi, kami putar dalam gerak lambat.'],
    point: ['Perhatikan di bagian yang kami lingkari. Di titik inilah rudal menghantam.', 'Di sini terlihat jelas saat rudal jatuh, disusul kilatan dan gelombang ledakan.'],
};
export const lineOf = (arr, F) => fill(pick(arr), F);

// ---------------------------------------------------------------- embedded with the SAR team
// "Liputan khusus": Andi rides in with the SAR team and talks to their coordinator at the scene.
const EMBED = {
    intro: ['Pemirsa, kita saksikan liputan khusus. Reporter kami Andi Prasetyo ikut bersama tim SAR gabungan di lokasi. Andi, silakan.',
        'Kami hubungkan dengan Andi Prasetyo yang sejak tadi mengikuti kerja tim SAR di lokasi ledakan. Andi?'],
    open: ['Ya Ratna, saya bersama tim SAR gabungan yang sejak tadi menyisir puing-puing di {village}.',
        'Terima kasih Ratna. Di belakang saya, petugas SAR masih memeriksa bangunan yang runtuh satu per satu.'],
    body: ['Sejauh ini {carried} korban sudah dievakuasi dengan tandu ke ambulans. {covered} jenazah sudah ditutup kain dan ditandai.',
        'Ada {amb} ambulans yang bolak-balik ke RSUD Utara. Total {toHosp} pasien sudah dibawa ke rumah sakit.',
        '{wrecked} kendaraan hancur di sekitar lokasi. Petugas meminta warga tidak mendekat karena masih ada titik api.',
        'Petugas bekerja dengan alat seadanya. Mereka mendengarkan dengan saksama, kalau-kalau ada suara dari bawah puing.'],
    toSubj: ['Bersama saya ada {sname}, {srole}. Pak, bagaimana kondisi di lapangan saat ini?', 'Saya bersama {sname}. Pak, apa kendala terbesar tim saat ini?'],
    subj: ['Kami fokus pada pencarian korban yang mungkin masih tertimbun. Setiap menit sangat berharga.',
        'Kendalanya asap dan risiko ledakan susulan. Kami harus memastikan area aman sebelum masuk lebih dalam.',
        'Kami sudah membagi tim menjadi beberapa sektor. Ambulans standby, korban luka berat langsung kami bawa.'],
    ask: ['Apa pesan Bapak untuk warga yang mencari anggota keluarganya?', 'Sampai kapan pencarian ini akan dilakukan?'],
    ans: ['Silakan melapor ke posko informasi keluarga. Jangan datang ke lokasi, itu berbahaya dan mengganggu kerja kami.',
        'Kami akan bekerja sampai seluruh area tersisir, siang dan malam.'],
    thanks: ['Terima kasih, Pak. Selamat bertugas.', 'Baik, terima kasih Pak.'],
    signoff: ['Demikian liputan khusus dari lokasi bersama tim SAR gabungan. Andi Prasetyo, KBN, melaporkan dari {village}.',
        'Itu tadi gambaran kerja tim SAR di lapangan. Kembali ke studio, Ratna.'],
};
export const SUBJECTS = {
    sar: { name: 'HENDRA SAPUTRA', role: 'Koordinator Lapangan Tim SAR Gabungan', fem: false, age: 45,
        outfit: { top: 'fieldvest', innerCol: 0xe0661f, text: 'SAR', hair: 'short', hairCol: 0x15110e, helmet: true, skin: 0x9e6a45, pants: 0x2a2f3a } },
    posko: { name: 'WULAN PRATIWI', role: 'Koordinator Posko Pengungsian', fem: true, age: 38,
        outfit: { top: 'fieldvest', innerCol: 0xf2f2f2, text: 'RELAWAN', hair: 'hijab', hijab: true, hijabCol: 0x2b5a3a, skin: 0xc8986f } },
    warga: { name: 'SITI AMINAH', role: 'Warga {village}, Pengungsi', fem: true, age: 52,
        outfit: { top: 'shirt', topCol: 0x7a4a5a, innerCol: 0x7a4a5a, hair: 'hijab', hijab: true, hijabCol: 0x3a2a3a, skin: 0xb88a62 } },
};
function embedSeg(F) {
    _F = F; const S = SUBJECTS.sar, F2 = { ...F, sname: S.name.replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase()), srole: S.role.toLowerCase() };
    const [b1, b2] = pickN(EMBED.body.filter(usable).length >= 2 ? EMBED.body.filter(usable) : EMBED.body, 2), qi = Math.floor(Math.random() * EMBED.ask.length);
    return [L('anchor', pick(EMBED.intro)), L('reporter', pick(EMBED.open)), L('reporter', b1), L('reporter', b2),
        L('reporter', pick(EMBED.toSubj)), L('subject', pick(EMBED.subj)), L('reporter', EMBED.ask[qi]), L('subject', EMBED.ans[qi]),
        L('reporter', pick(EMBED.thanks)), L('reporter', pick(EMBED.signoff))].map(l => ({ ...l, raw: l.text, text: fill(l.text, F2) }));
}
// ---------------------------------------------------------------- the camp: Sari at the posko
const POSKO = {
    intro: ['Kita beralih ke posko pengungsian. Di sana sudah ada rekan kami, Sari Wulandari. Sari, silakan.',
        'Sementara itu, ribuan warga kini bertahan di posko pengungsian. Kita sapa Sari Wulandari di sana. Sari?'],
    open: ['Ya Ratna, saya berada di posko pengungsian. Bus-bus evakuasi terus berdatangan membawa warga dari desa-desa di utara.',
        'Terima kasih Ratna. Di belakang saya warga yang baru turun dari bus mengantre di meja pendataan.'],
    body: ['Sejauh ini {busTrips} perjalanan bus sudah mengantar warga ke sini. {registered} pengungsi sudah terdata di meja pendataan.',
        'Selain dengan bus, sedikitnya {byCar} warga mengungsi dengan kendaraan pribadi ke arah selatan.',
        'Masih ada sekitar {gathering} warga yang menunggu bus di titik-titik kumpul. Polisi dan TNI mengatur antrean di sana.',
        'Dapur umum sudah beroperasi. Tim medis memeriksa warga lansia dan anak-anak di tenda kesehatan.'],
    toWarga: ['Saya bersama Ibu Siti, warga {village} yang baru saja tiba. Bu, bagaimana tadi saat harus meninggalkan rumah?',
        'Ini Ibu Siti, salah satu pengungsi dari {village}. Bu, apa yang Ibu bawa saat mengungsi?'],
    warga: ['Kami takut sekali, Mbak. Sirenenya bunyi, lalu petugas datang menyuruh kami kumpul di titik kumpul. Saya cuma sempat bawa tas ini.',
        'Rumah kami tinggal begitu saja. Yang penting anak-anak selamat. Kami naik bus, berdesakan, tapi alhamdulillah sampai.'],
    toCoord: ['Kita tanyakan juga kepada Ibu Wulan, koordinator posko. Bu, apa yang paling dibutuhkan saat ini?'],
    coord: ['Kami butuh selimut, air bersih, popok bayi, dan obat-obatan. Tenda kami juga mulai penuh.',
        'Yang paling mendesak air bersih dan tenaga medis. Kami juga membuka layanan informasi keluarga untuk warga yang terpisah.'],
    thanks: ['Terima kasih, Bu.', 'Baik, terima kasih Ibu.'],
    signoff: ['Demikian laporan dari posko pengungsian. Sari Wulandari, KBN.', 'Kembali ke studio, Ratna.'],
};
function poskoSeg(F) {
    _F = F;
    const pool = POSKO.body.filter(usable), [b1, b2] = pickN(pool.length >= 2 ? pool : POSKO.body.slice(3), 2);
    return [L('anchor', pick(POSKO.intro)), L('sari', pick(POSKO.open)), L('sari', b1), L('sari', b2),
        { ...L('sari', pick(POSKO.toWarga)), subj: 'warga' }, { ...L('subject', pick(POSKO.warga)), subj: 'warga' },
        { ...L('sari', pick(POSKO.toCoord)), subj: 'posko' }, { ...L('subject', pick(POSKO.coord)), subj: 'posko' },
        L('sari', pick(POSKO.thanks)), L('sari', pick(POSKO.signoff))].map(l => ({ ...l, raw: l.text, text: fill(l.text, F) }));
}

// ---------------------------------------------------------------- a story: segments in order
// Each story is a short programme block: the anchor opens, then two items.
const CALM = [
    ['PERBATASAN', (F, G) => [['anchor', anchorOpen('calm', F)], ['field', fieldSeg('calm', F)], ['expert', expertSeg('calm', F)]]],
    ['DIPLOMASI', (F, G) => [['anchor', anchorOpen('calm', F)], ['press', pressSeg('calm', F)], ['call', callSeg('calm', F, G('diplo')), G.last]]],
    ['SIAGA WARGA', (F, G) => [['anchor', anchorOpen('calm', F)], ['call', callSeg('calm', F, G(pick(['bnpb', 'ngo', 'rs']))), G.last], ['field', fieldSeg('calm', F)]]],
    ['EKONOMI', (F, G) => [['anchor', anchorOpen('calm', F)], ['call', callSeg('calm', F, G('eco')), G.last], ['expert', expertSeg('calm', F)]]],
    ['PERTAHANAN', (F, G) => [['anchor', anchorOpen('calm', F)], ['expert', expertSeg('calm', F)], ['call', callSeg('calm', F, G('jend')), G.last]]],
    ['CUACA', (F, G) => [['anchor', anchorOpen('calm', F)], ['call', callSeg('calm', F, G('bmkg')), G.last], ['press', pressSeg('calm', F)]]],
];
const AFTER = [
    ['KORBAN', (F, G) => [['anchor', anchorOpen('after', F)], ['field', fieldSeg('after', F)], ['call', callSeg('after', F, G('rs')), G.last]]],
    ['RESPONS', (F, G) => [['anchor', anchorOpen('after', F)], ['press', pressSeg('after', F)], ['expert', expertSeg('after', F)]]],
    ['HUKUM', (F, G) => [['anchor', anchorOpen('after', F)], ['call', callSeg('after', F, G('law')), G.last], ['press', pressSeg('after', F)]]],
    ['PENGUNGSI', (F, G) => [['anchor', anchorOpen('after', F)], ['call', callSeg('after', F, G('bnpb')), G.last], ['field', fieldSeg('after', F)]]],
    ['ANALISIS', (F, G) => [['anchor', anchorOpen('after', F)], ['expert', expertSeg('after', F)], ['call', callSeg('after', F, G('jend')), G.last]]],
    ['KEMANUSIAAN', (F, G) => [['anchor', anchorOpen('after', F)], ['call', callSeg('after', F, G(pick(['ngo', 'bmkg', 'diplo']))), G.last], ['field', fieldSeg('after', F)]]],
    ['TIM SAR', (F, G) => [['anchor', anchorOpen('after', F)], ['embed', embedSeg(F)], ['call', callSeg('after', F, G('rs')), G.last]]],
    ['POSKO', (F, G) => [['anchor', anchorOpen('after', F)], ['posko', poskoSeg(F)], ['call', callSeg('after', F, G('ngo')), G.last]]],
    ['EVAKUASI', (F, G) => [['anchor', anchorOpen('after', F)], ['posko', poskoSeg(F)], ['embed', embedSeg(F)]]],
];
export function story(ph, F, last) {
    _F = F;
    const pool = (ph === 'calm' ? CALM : AFTER).filter(s => s[0] !== last);
    const [name, build] = pick(pool);
    const G = (k) => { const g = GUESTS.find(x => x.key === k) || GUESTS[0]; G.last = g; return g; };
    // guest segments name their guest; build each segment after the guest is chosen
    const segs = [];
    // a call segment carries its guest as the third element (G.last read right after G() chose it)
    for (const s of build(F, G)) segs.push({ kind: s[0], lines: s[1], guest: s[2] || null });
    return { name, segs };
}
