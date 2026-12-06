# KOMANDO BALISTIK (Ballistic Command)

Simulator rudal balistik 3D berbasis **three.js** dan **Web Audio API**. Satu baterai berisi tiga TEL (truk peluncur 8x8) menembakkan rudal ke kompleks sasaran. Simulator ini memodelkan fisika terbang tiap fase, re-entry hulu ledak, ledakan dengan kerusakan berbasis fisika, dan langit malam yang realistis. Berjalan di desktop maupun ponsel.

Ada dua mode permainan: **Mode Misi** (enam misi bertahap dengan sasaran, rudal terbatas, batas waktu, dan bintang) dan **Mode Bebas** (sandbox tanpa batas).

## Fitur

### Mode Misi
- **Enam misi bertahap**, dibuka berurutan. Misi 1 adalah latihan dengan petunjuk langkah demi langkah.
  1. LATIHAN TEMBAK: tangki BBM Depo Alfa.
  2. BUTAKAN MATA: radar Radar Delta.
  3. SAYAP PATAH: hangar dan kendaraan Hangar Echo, dengan batas waktu.
  4. PRESISI: gedung Depo Alfa tanpa merobohkan satu pun rumah warga di desa sebelahnya.
  5. API DI KILANG: tangki dan radar Kilang Charlie, dengan batas waktu dan batas korban sipil.
  6. BADAI BAJA: tiga sektor sekaligus dalam lima menit.
- **Aturan**: rudal terbatas per misi, batas waktu (sebagian misi), dan batas korban sipil (sebagian misi). Misi gagal bila rudal habis, waktu habis, atau korban sipil melebihi batas.
- **Bintang**: ★ selesai, ★ hemat rudal (≤ batas par), ★ cepat (≤ waktu par). Rumah warga yang roboh membatasi hasil ke satu bintang. Skor memperhitungkan sisa rudal, waktu, dan korban sipil.
- **Desa sipil**: Desa Sukamaju dan Desa Karangsari berdiri di dekat dua kompleks militer. Rumahnya berwarna cat, ditandai hijau di peta, dan memicu peringatan saat dikunci sebagai sasaran.
- **Penanda sasaran**: chevron merah di atas setiap sasaran misi yang belum hancur, dan kotak merah berkedip di peta taktis.
- **Progres tersimpan** di browser (bintang, skor terbaik, waktu terbaik). Menu misi menjeda jam misi.

### Mode Perang (duel real-time)
Musuh kini membalas. Baterai musuh di utara (3 TEL 8×8 dan 1 peluncur roket) menembakkan rudal yang sama ke **wilayah kita di selatan**: Kota Surya, Kota Bahari, Pangkalan Garuda dengan radarnya, tiga situs pencegat, tiga CIWS, dan baterai TEL kita.
- **AI musuh**: memilih sasaran berdasarkan nilainya (radar dan pertahanan udara dulu, lalu peluncur, lalu kota makin sering seiring waktu). Musuh menembak salvo terkoordinasi untuk menjenuhkan pertahanan, dan setelah menembak **pindah posisi** (*shoot and scoot*).
- **Radar**: melacak rudal datang dan menggambar titik jatuh perkiraan di peta (X merah dengan hitungan detik). Peluncur musuh **terdeteksi saat menembak** (◆ merah). Ketuk ◆ untuk mengunci posisi dan membalas sebelum mereka pindah. Bila radar hancur, pertahanan buta: tidak ada prediksi titik jatuh, dan pencegat hanya memakai pelacakan optik (peluang kena ×0,4).
- **Pencegat (SAM)**: diluncurkan dari kanister, terbang dengan pemanduan pengejaran prediktif, dan meledak oleh sumbu jarak dekat. Peluang kena bergantung tipe sasaran: balistik 0,7, luncur hipersonik 0,35, jelajah 0,85, roket 0,8. Mode **AUTO** menembak dua pencegat per rudal yang mengarah ke wilayah berpenghuni dan mengabaikan rudal yang jatuh di luar. Mode **MANUAL** (tombol CEGAT / `I`) lebih hemat. Cadangan pencegat terbatas dan diisi pelan oleh konvoi.
- **CIWS**: senapan jarak dekat dengan peluru pelacak, lapis terakhir yang kuat melawan roket dan rudal jelajah.
- **Sumber daya**: rudal serang kita terbatas (14) dan bertambah satu tiap 40 detik.
- **Kerusakan**: kendaraan dan situs pertahanan memakai jarak berskala Z = R/W^⅓ dari setiap ledakan. Kota memakai bangunan yang bisa runtuh per sel. Hancurkan radar musuh di Radar Delta untuk membuat tembakan musuh lebih meleset.
- **Menang**: semua peluncur musuh hancur, atau stok rudal musuh habis. **Kalah**: lebih dari 50% kota hancur, atau semua peluncur kita hancur. Bintang: menang, kota ≥ 85%, dan selesai ≤ 8 menit.
- Kontrol: `I` cegat manual, `O` ganti AUTO/MANUAL.

### Tipe rudal dan peluncur
Pilih tipe di panel **PERSENJATAAN** (atau tekan **R**). Peluncur yang membawa tipe itu disorot di panel baterai. Semua desain generik dan orisinal. Parameternya ada di `src/game/missileTypes.js`.

| Tipe | Peluncur | Ciri | Hulu ledak |
|---|---|---|---|
| **KB-07 CAIR** | TEL 8×8 | Rudal balistik berbahan bakar cair: bakar panjang, kemudi *jet vane*, persiapan 6 detik | 450 kg |
| **KB-11 PADAT** | TEL 8×8 | Rudal balistik berbahan bakar padat: bakar singkat dan keras, asap putih pekat, nosel gimbal, RV bermanuver | 360 kg |
| **KB-11K KLASTER** | TEL 8×8 | Kepala dispenser membuka sekitar 150 m di atas sasaran dan menebar 20 bom kecil berpita. Titik buka digeser melawan angin sebesar perkiraan hanyutnya | 20 × 40 kg |
| **HV-2 HIPERSONIK** | TEL 8×8 | Booster dengan lintasan rendah, lalu wahana luncur berbentuk baji yang terbang dengan gaya angkat (L/D 2,6), meliuk, dan menukik di akhir | 300 kg |
| **KJ-3 JELAJAH** | Peluncur tabung (4 tabung miring) | Booster keluar dari tabung, sayap dan saluran udara membuka, lalu turbojet. Fisika 3-DOF: gaya angkat dari sudut serang, drag induksi, belok dengan memiringkan badan (*bank-to-turn*), mengikuti medan, rute memutar lewat *waypoint*, lalu *pop-up* dan menukik | 260 kg |
| **NK-1 NUKLIR** | TEL 8×8 | Hulu ledak nuklir taktis dengan daya 0,5 / 2 / 10 kt (pilih di panel). Meledak di udara pada ketinggian burst optimum (≈ 230·W^⅓ m). Peringatan muncul bila baterai sendiri berada di dalam cincin 5 psi atau 1 psi | 0,5–10 kt |
| **PB-9 PENEMBUS** | TEL 8×8 | Hulu ledak penembus bunker: menembus tanah dulu (persamaan Young, kedalaman bergantung kecepatan, massa, dan kekerasan tanah), lalu meledak terkubur dan membentuk kawah | 240 kg |
| **TB-5 TERMOBARIK** | Peluncur roket | Dua tahap: awan aerosol bahan bakar disebar sekitar 7 m di atas tanah, lalu menyala setelah jeda singkat. Gelombang tekan panjang dan fase negatif kuat, sehingga merusak bangunan dari dalam | 110 kg bahan bakar |
| **RA-300 ROKET** | Peluncur roket (8 tabung) | Roket artileri berpemandu satu badan dengan kemudi canard. Salvo beruntun tiap 0,65 detik | 90 kg |

TEL otomatis mengganti rudal di erektor bila tipe yang diperintahkan berbeda.

### Ledakan nuklir berbasis fisika
Rumus mengikuti *The Effects of Nuclear Weapons* (Glasstone & Dolan) dan data Kingery–Bulmash. Semua ditampilkan di peta taktis sebagai cincin area terdampak, dengan pratinjau putus-putus sebelum tembak.
- **Gelombang kejut** (`src/game/blast.js`): tekanan puncak dari kurva Mills, kecepatan muka gelombang dari relasi Rankine–Hugoniot, radius terhadap waktu diintegrasikan secara numerik, fase positif Friedlander, lalu fase negatif. Muka gelombang menambah kecepatan angin, sehingga asap, debu, hujan, bom kecil, dan rudal ikut terdorong.
- **Kerusakan** terhitung per struktur saat muka gelombang tiba, bukan seketika. Durasi pulsa ikut dihitung: pulsa panjang dari daya besar memuat struktur secara kuasi-statis sehingga butuh tekanan puncak lebih kecil daripada pulsa pendek.
- **Cincin**: bola api, 20 psi (struktur beton hancur), 5 psi (bangunan biasa runtuh), fluensi termal 8 cal/cm² (luka bakar tingkat tiga, api), 1 psi (kaca pecah).
- **Panas**: dua denyut termal, bola api benda hitam, pembakaran dan jelaga pada target di jangkauan.
- **Awan jamur**: tudung berputar (vorteks bola Hill), batang naik ditarik angin balik, kerucut kondensasi Wilson di udara lembap, dan dinding debu di tanah. Tinggi awan dari tabel Glasstone, hanyut terbawa angin lapisan atas.
- Suara dan guncangan kamera tiba setelah jeda sesuai jarak ke pusat ledakan.

### Efek dan suara rudal
- **Gelombang debu di tanah**: untuk ledakan ≥ 150 kg (termasuk nuklir dan termobarik), cincin debu menyapu tanah mengikuti muka gelombang kejut yang sama dengan yang dipakai fisika (radius dan waktu dari tabel Rankine–Hugoniot). Pada ledakan udara, cincin baru mulai saat muka gelombang menyentuh tanah di jarak √(Rs² − h²).
- **Peluncuran**: cincin debu dan percikan sisa bahan bakar saat rudal terangkat, ukurannya mengikuti panjang rudal. Motor padat juga melepas bunga api (terak dan tetesan aluminium) sepanjang bakar.
- **Suara mesin per keluarga**: cair (dalam dan halus), padat (kasar dan berderak), luncur hipersonik, dan roket artileri (tinggi dan tajam).
- **Gemuruh tanah**: gelombang seismik merambat sekitar 4× lebih cepat dari suara, jadi dentuman rendah tiba lebih dulu sebelum ledakan udara. Peledak penembus hampir semuanya dentuman tanah tanpa retakan, termobarik berupa "whoomph" panjang yang rendah.

### Lingkungan dunia nyata (cuaca, angin, atmosfer)
Pilih cuaca dengan chip **CUACA** (atau tombol **N**): CERAH, BERANGIN, BADAI, PANAS, DINGIN. HUD menampilkan suhu, tekanan, densitas udara, dan angin permukaan serta angin di ketinggian. Peta taktis menampilkan mawar angin.
- **Atmosfer**: densitas dihitung dengan hukum gas dari tekanan, suhu, dan kelembapan (suhu virtual, karena udara lembap lebih ringan). Tinggi skala bertambah saat suhu naik. Kecepatan suara mengikuti suhu (*a = √γRT*) dengan *lapse rate* standar sampai tropopause. Pada hari panas, drag lebih kecil dan gelombang ledak sampai lebih cepat.
- **Angin**: profil logaritmik di lapisan permukaan di atas medan kasar, belokan Ekman di lapisan batas, lalu angin menguat dan berbelok ke kanan di ketinggian.
- **Turbulensi**: pusaran beku dengan beberapa panjang gelombang yang terbawa angin, sehingga hembusan berbeda di tiap titik. Turbulensi terkuat di dekat tanah. Saat badai ada lonjakan hembusan (faktor hembusan sekitar 1,5), dan siang yang panas memunculkan termal naik.
- **Pengaruh pada semua benda**:
  - drag, sudut serang, dan *weathervaning* dihitung terhadap udara, bukan terhadap tanah
  - rudal jelajah terbang *crab* (hidung menghadap ke arah angin) dan menaikkan ketinggian aman saat turbulensi
  - bom kecil klaster, booster bekas, dan asap hanyut terbawa angin
  - hujan badai jatuh miring mengikuti hembusan
- **Bumi**: gravitasi dihitung dari lintang (rumus gravitasi normal WGS-84, sekitar 7° LS). Gaya Coriolis ikut dihitung dan juga masuk ke prediksi lintasan pemanduan.
- **Motor padat** peka suhu: pada hari panas daya dorongnya lebih besar dengan waktu bakar lebih singkat, pada malam dingin sebaliknya.
- **Visual cuaca**: tutupan awan, kabut, dan kekeruhan langit ikut berubah. Langit mendung menyembunyikan bintang dan bulan, dan badai meredupkan matahari.

### Visual
- **Langit fisik**: langit Preetham untuk siang, senja dan fajar, peta bintang Bima Sakti asli dengan rotasi sidereal, bulan bertekstur dengan fase, cahaya bulan sebagai cahaya utama di malam hari, dan airglow di cakrawala.
- **Fase senja ("space jellyfish")**: asap rudal di ketinggian tetap disinari matahari walau tanah sudah gelap, seperti pada foto peluncuran saat senja.
- **Pipeline HDR**: tone mapping ACES, bloom dengan ambang yang mengikuti eksposur, grade film (vignette, grain, chromatic fringe), dan distorsi gelombang kejut.
- **Partikel berpencahayaan**: asap disinari matahari, langit, bulan, dan hingga 6 lampu titik (api roket, ledakan). Ada emisi panas *blackbody*, urutan kedalaman, dan atlas tekstur fBm.
- **Medan**: tekstur foto PBR (Poly Haven) tanpa pola berulang, lapisan kerusakan (hangus, tanah teraduk, bara yang berpendar), dan kawah yang mengubah bentuk mesh.

### Fisika rudal
- **Integrator sub-langkah tetap 240 Hz**: lintasan, pemanduan, dan deteksi tumbukan identik di 20, 60, maupun 144 fps. Tumbukan dideteksi secara *swept* (segmen antar sub-langkah), sehingga hulu ledak tidak lagi bisa menembus bangunan tipis saat frame melambat.
- **Massa variabel**: propelan habis dengan laju konstan (6,4 t menjadi 3,0 t). Gaya dorong naik ±13 % dari permukaan laut ke vakum karena tekanan balik di mulut nosel turun (*F = F_vak − p_a·A_e*).
- **Aerodinamika**: koefisien drag bergantung bilangan Mach (lonjakan drag transonik di sekitar Mach 1,1), kecepatan suara turun terhadap ketinggian sampai tropopause, gaya normal dari sudut serang, dan angin yang berubah terhadap ketinggian. Saat melewati Mach 1 di udara rendah muncul *vapor cone*.
- **Fase terbang**: penyalaan, naik vertikal, program *roll*, belokan dengan *jet vane* (sirip grafit di semburan mesin terlihat bergerak mengikuti perintah kemudi), pemanduan *velocity-to-be-gained* yang memprediksi drag dengan model yang sama, *max-Q*, pemadaman mesin, pemisahan dengan pegas, hulu ledak diputar (spin) agar stabil, re-entry, lalu fase terminal dengan *proportional navigation*.
- **Booster bekas** jatuh berguling: drag bergantung sudut datang (melintang ±8× lebih besar), momen pemulih sirip yang lemah, dan redaman aerodinamis. Saat menghantam tanah, sisa oksidatornya melepaskan awan oranye-cokelat (NO₂).
- **Re-entry**: pemanasan ∝ √ρ·v³, perisai ablatif menghitam sesuai beban panas kumulatif, dan serpihan pijar terlepas ke jejak plasma.
- **Telemetri**: ketinggian, Mach, tekanan dinamis (kPa) dengan penanda MAX-Q, beban g, sudut serang, massa, dan gaya dorong.
- **Model**: ruang mesin dengan 4 sirip *clipped-delta* dan kemudi udara, *jet vane*, sambungan tangki, *raceway* kabel, *lifting lug*, pelat *umbilical*, kompartemen instrumen dengan palka, dan hulu ledak ablatif dengan ujung logam serta garis acuan putaran.

### Ledakan dan kerusakan
- **Sistem resep**: ledakan di tanah, di dalam bangunan (debu beton pucat), tangki BBM (*BLEVE*: bola api menggulung lambat, asap hitam pekat), kendaraan (amunisi meletup beberapa detik), dan booster jatuh.
- **Urutan**:
  1. Kilat, lalu bola api bergumpal yang mendingin mengikuti warna *blackbody* dan berubah menjadi jelaga tepat saat api padam.
  2. Cangkang kejut dan rok debu.
  3. Mahkota ejekta dan pecahan yang melesat dengan jejak asap gelap.
  4. Kolom asap dengan **topi jamur** (cincin vorteks: bagian atas bergulung keluar, bagian bawah ke dalam).
  5. *Base surge* debu yang menyebar dan mengendap.
  6. Kawah berasap selama satu menit dan api yang tersisa.
- **Kerusakan berbasis tekanan ledak**: tekanan puncak dihitung dengan rumus Mills (*Ps = 1772/Z³ − 114/Z² + 108/Z*, *Z = R / W^(1/3)*) di setiap elemen struktur.
- **Bangunan bersel**: setiap gedung tersusun dari sel struktural (satu bentang × satu lantai).
  - Sel gagal di atas ±165 kPa. Tekanan yang lebih rendah meretakkan dan menghitamkan sel serta memecahkan kaca jendela (lampu jendela padam, serpihan kaca berkilau).
  - Sel yang kehilangan penopang runtuh bertahap dari bawah ke atas, karena lantai hanya bisa membentang di atas satu bentang yang hilang. Akibatnya sebagian gedung bisa tetap berdiri sebagai reruntuhan dengan interior, pelat lantai, dan kolom yang terlihat.
  - **Bayangan ledakan**: setiap sel utuh di antara pusat ledakan dan sebuah sel meredam gelombang kejut (dinding dan pelat memantulkan/menyerapnya), sehingga sisi gedung yang jauh dari ledakan bisa bertahan.
  - Gundukan puing tumbuh setiap kali sel runtuh.
- **Detail bangunan**: parapet, unit AC, tangki air berkaki, rumah tangga, tiang antena berlampu, pintu dengan kanopi, pita lantai, dan bekas noda di fasad.
- **Struktur lain**:
  - **Hangar** runtuh per segmen lengkung.
  - **Tangki BBM** pecah dan lembaran logamnya terlempar, menyisakan tunggul hangus dan genangan api.
  - **Kendaraan** terlempar dan berguling sebagai benda tegar, lalu terbakar.
  - **Menara radar** roboh menjauhi ledakan.
- **Lanskap**:
  - Batu terlempar di atas 60 kPa, atau tergeser dan miring pada tekanan yang lebih rendah.
  - Semak menguap, rebah ke arah luar dan terbakar, atau hangus.
  - Sinar ejekta memancar dari kawah, dan kawah mengubah bentuk mesh medan.

### Audio spasial berbasis objek (gaya Atmos)
- **Setiap suara adalah objek 3D** dengan tingkat sumber nyata dalam dB SPL pada 1 m (ledakan 194 dB, mesin roket 180 dB, dentuman sonik 168 dB, dan seterusnya). Untuk setiap objek dihitung:
  - penyebaran bola (−20·log₁₀ r);
  - peredaman udara dalam dB per meter, ditambah *low-pass* sehingga ledakan jauh terdengar bergemuruh dan ledakan dekat terdengar retak;
  - jeda rambat;
  - reverb yang membesar dengan jarak.
- **Jangkauan suara**: objek di bawah ambang dengar dibuang. Peta taktis menggambar radius **140 dB** (merusak pendengaran) dan **120 dB** (ambang nyeri) di sekitar setiap ledakan, dan HUD menampilkan **TINGKAT SUARA** (dB SPL) yang sampai ke kamera.
- **Doppler alami**: panjang *delay line* tiap objek mengikuti jarak, sehingga nada hulu ledak berubah saat mendekat atau menjauh.
- **Gema dari perbukitan**: suara ledakan besar memantul dari beberapa arah dan kembali sebagai objek tersendiri, lebih lambat dan lebih gelap.
- **Output**: pilih lewat chip **AUDIO**.
  - **BINAURAL**: HRTF untuk headphone, termasuk ketinggian (suara di atas kepala terdengar dari atas).
  - **STEREO**.
  - **5.1 / 7.1**: panning VBAP ke bed multikanal diskret dengan kanal LFE, bila perangkat menyediakan kanal sebanyak itu.
- Catatan: browser tidak bisa mengeluarkan bitstream Dolby Atmos asli. Ini adalah *renderer* objek dengan prinsip yang sama, yang mengeluarkan binaural atau multikanal (dan bisa diteruskan ke spatializer sistem operasi).
- **Lapisan suara**:
  - Ledakan: retakan gelombang kejut, dentuman sampel, denyut sub-bass ke LFE, raungan bola api, gemuruh panjang, dan hujan puing.
  - Mesin roket: raungan *pink noise*, letupan *shock cell*, dan sub-bass.
  - Hulu ledak datang: raungan hipersonik saat re-entry, siulan yang berakhir tepat saat tumbukan, dan dentuman sonik ganda.
  - Lainnya: hitung mundur peluncur, suasana angin stereo yang lebar, dan jangkrik di malam hari.

### Peluncur
- **Truk peluncur tabung KJ-1** (6×6): 4 tabung miring 35°. Tutup depan terbuka saat menembak, ada semburan balik, dan isi ulang per tabung.
- **Peluncur roket RA-1** (6×6): 8 tabung pada dudukan yang bisa berputar, menembak salvo beruntun.
- Desain orisinal 8x8 dengan kabin terbelah, ruang mesin, spatbor, loker samping, dan kamuflase triplanar.
- Urutan peluncuran lengkap: dongkrak turun, erector hidrolik 3 tahap menegakkan rudal, meja peluncur, penyalaan, erector turun, lalu isi ulang.

### Mode PEMAIN (kamera orang pertama dengan karakter penuh)
Tekan `6` atau `P` (atau putar chip **KAM**). Kamu menjadi prajurit yang berjalan di medan, dengan badan penuh yang terlihat saat menunduk, dan bisa melihat tubuhmu sendiri dari orang ketiga (`B`). Pos awal: 120 m dari sasaran, 400 m, atau di dekat baterai (`G` untuk ganti).
- **Gerak**: `WASD`, `Shift` lari, `Spasi` lompat, `Z` jongkok. Di layar sentuh: joystick kiri, tombol LOMPAT dan JONGKOK. Gerak kaki memakai siklus jalan dengan IK dua tulang, kaki menapak di kontur medan, dan tubuh bertabrakan dengan bangunan.
- **Ragdoll**: tubuh punya 16 sendi dengan fisika Verlet (batas jarak, tabrakan tanah dan bangunan, gesekan Coulomb). Hambatan udara dihitung terhadap kecepatan udara lokal, yang sudah memuat semua gelombang kejut dari `blast.js`, jadi setiap ledakan melempar tubuh sesuai impulsnya. Ledakan 450 kg pada 20 m hanya menggeser sekitar 1–2 m (pulsanya hanya ±15 ms), sedangkan nuklir 2 kt pada 400 m menjatuhkan dan menggeser sekitar 5 m.
- **Cedera**: kecepatan udara puncak tiap pulsa, benturan ke tanah atau dinding, dan jatuh. Tumbang di atas ±14 m/s, bangun sendiri bila selamat, gugur bila HP habis (`Enter` atau ketuk untuk kembali). Kamera orang pertama menempel di kepala sehingga ikut berputar saat tumbang.
- **Suara**: langkah kaki di pasir, benturan badan, dan dengung telinga dengan peredaman suara dunia setelah ledakan dekat.

### Antarmuka dan mobile
- HUD bertema kaca amber: status baterai, telemetri (ketinggian, Mach, jarak, waktu terbang, indikator pemanasan re-entry), dan peta taktis dengan relief, cincin jarak, sapuan radar, dan jejak rudal.
- **Ringkas**: panel status atas-kiri terlipat jadi dua baris (ketuk judulnya untuk membuka), peta bisa dilipat ke header-nya, dan semuanya memudar saat rudal terbang dengan kamera sinematik. Tombol `H` menyembunyikan seluruh HUD. Pilihan tersimpan di browser.
- **Pemilih rudal ringkas**: satu bilah menampilkan tipe dan kesiapan peluncur. Ketuk untuk membuka kisi 9 tipe. Untuk rudal nuklir muncul pemilih daya ledak.
- **Responsif**: di ponsel, peta menjadi bilah bawah yang bisa dibuka layar penuh. Tersedia tata letak potret dan lanskap, target sentuh minimal 44 px, dan dukungan *safe-area* (notch).
- **Kontrol sentuh**: joystick virtual, geser untuk melihat, cubit untuk zoom.
- **Kualitas grafis**: preset LOW, MEDIUM, dan HIGH (LOW otomatis di ponsel) dan resolusi adaptif untuk menjaga frame rate.


## Rudal per era (Mode Bebas)

Pemilih rudal punya tab era. Setiap rudal punya peluncur sendiri yang diparkir dalam dua baris di belakang baterai utama. Semua desain dan nama orisinal, hanya meminjam gaya eranya, dan angkanya dibuat untuk permainan.

| Era | Rudal | Peluncur |
|---|---|---|
| KUNO | PA-1 Panah Api (salvo 30) · TB-2 Roket Tabung Besi (bertongkat) · TR-3 Roket Tripod | gerobak sarang lebah · rangka kayu · tripod besi |
| PD I | AB-14 Roket Antibalon · MP-17 Mortir Parit | gerobak rak tiang · lubang mortir berkarung pasir |
| PD II | A-4 Roket Cair Pertama · FZ-1 Bom Terbang (pulsejet) · RS-16 Salvo Rel · RW-6 Mortir Roket 6 Laras | trailer penegak + meja tembak · landasan ketapel · truk rel · kereta 6 laras |
| P. DINGIN | R-8 Rudal Taktis · SK-5 Jelajah Besar | kendaraan rantai penegak · trailer rel |
| MODERN | GR-12 Roket Presisi · PK-4 Rudal Kontainer · DR-12 Amunisi Melayang · LR-2 Rudal Ringan | rantai dua pod · truk peti kemas (atap membuka) · 4×4 12 tabung · 4×4 dua tabung |
| MASA DEPAN | EM-1 Railgun · KW-20 Pembawa Kawanan | truk railgun · truk peti lipat |

Peluncur era tidak ikut Mode Perang.

### Senjata tambahan (Mode Perang)

Ancaman musuh baru:
- **Kawanan drone**: puluhan drone lambat dan murah. Mubazir kalau dilawan pakai pencegat; serahkan ke laser dan CIWS.
- **Bom terbang pulsejet**: suaranya khas. Saat mesinnya mati, ia menukik dalam sunyi.
- **Rudal pemburu radar**: mengejar radar yang menyala. Matikan radar (`K`) sebelum ia dekat, atau nyalakan jammer untuk menariknya ke jammer.
- **Rudal yang pecah di udara**: rudal tua kadang pecah saat turun. Hanya satu bagian yang hulu ledak.
- **Hulu ledak ganda dan umpan**: satu rudal membawa beberapa hulu ledak plus umpan. Umpan baru dikenali di ketinggian rendah, jadi pencegat otomatis bisa terbuang.
- **Serangan dari orbit**: di akhir perang, batang logam jatuh sangat cepat dari arah **selatan**.

Sistem baru untuk kita:
- **Laser** (2 situs): murah dan hebat melawan drone, butuh waktu menyorot, lemah melawan hulu ledak balistik, dayanya turun saat hujan atau berawan, dan bisa kepanasan.
- **Pencegat lapis atas**: menembak ancaman balistik saat masih tinggi. Stoknya sedikit.
- **Jammer** (`J`): drone berpemandu satelit melenceng. Rudal tua tidak terpengaruh. Dayanya terbatas.
- **Drone pemburu** (`U`, ke sasaran terpilih): berputar di atas area, lalu menyerang peluncur musuh yang ditemukannya. 3 buah, terisi ulang.
- **EMP** (`Y`, ke sasaran terpilih): melumpuhkan peluncur musuh dan menjatuhkan drone dalam radius besar selama 30 detik. Hanya 1.

Semua angka di sini dibuat untuk keseimbangan permainan, bukan data sistem sungguhan.

## Kontrol

| Aksi | Desktop | Sentuh |
|---|---|---|
| Pilih sasaran | Klik peta taktis | Ketuk bilah peta, lalu ketuk sasaran |
| Tembak | `F` / `Spasi` / tombol **TEMBAK** | Tombol **TEMBAK** |
| Jumlah rudal | Tombol `−` / `+` | Tombol `−` / `+` |
| Mode kamera | `C`, atau `1` Bebas · `2` Ikuti · `3` TEL · `4` Sasaran · `5`/`V` FPV · `7` Sinematik | Chip **KAM** |
| Gerak kamera bebas | `W A S D`, `Q`/`E` naik turun, `Shift` cepat | Joystick kiri |
| Arah pandang / zoom | Seret mouse / scroll | Geser / cubit |
| Waktu (malam, fajar, siang, senja) | `T` | Chip **WAKTU** |
| Cuaca | `N` | Chip **CUACA** |
| Tipe rudal | `R` | Panel **PERSENJATAAN** |
| Mode pemain | `6` / `P` (di dalamnya: `B` pandang badan, `X` lemas, `G` ganti pos, `Z` jongkok, `Enter` bangkit) | Chip **KAM** |
| Peta | `M` | Tombol peta |
| Sembunyikan / tampilkan HUD | `H` | (belum ada) |
| Output audio (binaural, stereo, 5.1, 7.1) | Chip **AUDIO** | Chip **AUDIO** |
| Daftar misi / jeda | `Esc` | Chip **☰ MISI** |

Kamera **FPV** (orang pertama) menempel pada rudal: kamera badan yang menghadap ke belakang saat fase dorong (seperti rekaman onboard peluncuran nyata), lalu kamera hidung pada hulu ledak setelah pemisahan, lengkap dengan kilau plasma saat re-entry dan layar **SINYAL HILANG** saat tumbukan. Sebelum peluncuran, kamera ini menampilkan rudal yang masih berdiri di peluncur.

Kamera **IKUTI** bekerja seperti siaran langsung: kamera darat di belakang baterai saat penyalaan, kamera kejar di samping jejak saat boost, lalu pengamat darat di dekat sasaran saat hulu ledak turun.

Kamera **SINEMATIK** (`7`) adalah sutradara otomatis. Kamu bermain seperti biasa, dan ia memilih sendiri shot, lensa, potongan, dan luncuran kameranya (`src/ui/director.js`):

- **Babak cerita** (yang paling mendesak menang): ledakan → detik-detik sebelum jatuh → peluncuran → terbang → asap sesudahnya → peluncur bersiap → siaga.
- **Sekitar 25 shot**: kamera rendah mendorong pelan, crane, lensa tele dari jauh, close-up detail, orbit, kamera di samping rudal, kamera menunggu di depan jalur, kamera darat menatap jejak yang datang, ledakan dari 1 km (kilatan dulu, suara menyusul), dan asap dari jauh.
- **Tempo**: tiap shot 4–7 detik. Shot berdekatan disambung luncuran halus 1,8 detik; momen kunci (penyalaan, ledakan, detik terakhir) selalu potongan keras. Kamera menghindari kendaraan yang menghalangi.
- **Mudah diikuti**: tiap babak disunting berurutan, dari gambar lebar ke dekat lalu sudut lain. Kamera tetap di satu sisi aksi (aturan 180°). Kalau CCTV, dashcam, atau kru berita sedang merekam saat rudal jatuh, hantaman diperlihatkan dulu lewat rekaman itu selama dua detik, baru dipotong ke kamera film. Perpindahan antar-sumber rekaman diberi gangguan sinyal singkat.
- **Gaya rekaman**: film (layar lebar 2.39:1, grading dingin-hangat, grain) dan kamera tangan yang goyang, ditambah rekaman "asli" dari lokasi:
  - **Dashcam**: mobil yang melaju di jalan aspal dekat lokasi, dengan kap mesin dan dasbor di bawah layar. Pengemudi mengerem mendadak saat melihat kilatan, dan mobil terguncang saat gelombang ledakan tiba. Ada teks perekam (jam, km/jam, REC) dan suara mesin dari dalam kabin.
  - **Siaran berita KBN**: intro "BERITA TERKINI" dengan jingle, logo, label LANGSUNG dengan jam, judul dua baris yang berganti sesuai kejadian, dan teks berjalan. Operator kamera memakai lensa sangat panjang: mulai lebar, zoom masuk, sedikit kelewatan, lalu pas.
  - **CCTV gedung**: kamera keamanan di sudut gedung dekat sasaran, 12 fps, warna pucat, nama kamera dan jam. Kalau gedungnya kena, gambarnya pecah lalu muncul **TIDAK ADA SINYAL**.
  - **Kamera onboard**: menghadap belakang saat dorong, ke hidung saat menukik.
  - **Rekaman warga** (tampil di siaran berita sebagai video vertikal dengan sisi buram, label REKAMAN WARGA, dan peringatan "gambar mungkin mengganggu"): warga yang merekam dengan HP ke arah ledakan, atau vlog selfie dengan sasaran di belakangnya. Saat ledakan terjadi, perekam membalik HP ke arah ledakan lalu lari. Kalau perekamnya terhempas, HP-nya ikut berguling.
  - **Wawancara**: kru KBN mewawancarai warga dengan asap di belakangnya. Ada papan nama (nama, pekerjaan, umur, desa), kutipan bergiliran, dan wajah yang berbicara.
  - **Warga berlari**: kamera ikut berlari di samping warga yang mengungsi.
- **Momen sunyi**: menjelang jatuh, gambar menjadi hitam-putih, suara dunia meredup, hitungan mundur muncul, dan detak jantung terdengar. Saat ledakan ada gerak lambat sebentar, lalu dentuman dan *braam* tiba bersama suara ledakan.
- **Musik**: dengung rendah yang tegangannya mengikuti cerita, *riser* menjelang jatuh, desir halus saat kamera meluncur.

### Siaran berita langsung (kamera BERITA, tombol 8)

Stasiun fiktif **KBN Berita Nusantara** siaran terus sampai kamu meluncurkan sesuatu. Di mode ini semua gambar berasal dari kamera KBN sendiri. Tidak ada shot sinematik, gerak lambat langsung, atau musik film. File: `src/ui/newsdesk.js` (produser), `newscrew.js` (kru lapangan), `newsroom.js` (set dan pemeran), `newsfigures.js` (desain karakter), `newsscript.js` (naskah).

- **Karakter**: tiap orang punya busana sendiri. Ratna Kusuma (pembawa berita) memakai hijab dan blazer navy dengan mikrofon klip. Prof. Haryo Wibisono memakai batik, berkacamata, rambut beruban. Dimas Aryaputra (jubir Kemhan) memakai jas dan dasi dengan pin. Andi Prasetyo (reporter) memakai rompi dan helm PERS, earpiece, kartu pers, dan mikrofon berkubus KBN. Delapan narasumber video juga berbusana sesuai perannya, misalnya jas dokter dengan stetoskop, rompi relawan, atau batik. Wajah mereka berkedip, bibirnya bergerak mengikuti kata dari suara penyiar, dan kepalanya mengangguk saat bicara. Pembawa berita dan tamu studio saling menoleh saat berdialog.
- **Ruangan**:
  - Studio: meja lengkung dengan muka menyala, video wall berbingkai panel LED, kolom LED identitas KBN, rangka lampu, kamera pedestal dengan teleprompter (terlihat di shot lebar), kertas naskah, laptop, dan gelas.
  - Ruang pers: latar lambang, mimbar dengan mikrofon berbagai stasiun, bendera, deretan wartawan, dan kamera di tripod.
  - Ruang kerja narasumber: rak buku, jendela berkerai, ijazah, dan laptop. Kamera laptop itu menjadi sudut gambar sambungan video.
- **Alur dialog**: tiap cerita dibuka pembawa berita. Isinya cross ke reporter (tanya-jawab lalu "kembali ke studio"), tamu studio (pertanyaan, jawaban, lalu terima kasih), konferensi pers (pernyataan resmi lalu pertanyaan wartawan), dan sambungan video (sapaan, dua pertanyaan, lalu penutup). Kamera berpindah ke siapa pun yang bicara, dan papan nama muncul saat orang itu pertama tampil. Ada 6 cerita saat tenang dan 6 cerita pascaserangan, dengan sapaan yang mengikuti jam (pagi, siang, sore, malam), nama desa terdekat, jarak reporter, dan angka korban serta pengungsi yang langsung.
- **Interupsi**: saat ada peluncuran, tayangan berganti paket BERITA TERKINI (pita merah dan kilatan cahaya). Pembawa berita mengumumkannya, lalu siaran pindah ke lapangan.
- **Kru lapangan**:
  - Kamera di luar pangkalan menangkap peluncuran.
  - Kamera tele di dataran tinggi berjarak 1,2–1,7 km.
  - Helikopter KBN berputar dengan lensa bergyro.
  - Reporter siaran langsung dengan mobil OB van di belakangnya.
  - Kamera bahu yang berpaling ke langit.
  
  Operatornya telat mengikuti sasaran, zoom dengan tangan, dan kamera terguncang saat gelombang ledakan tiba sesuai jarak dan kecepatan suara. Di detik-detik terakhir, ruang kontrol menahan satu kamera. Reporter berkomentar langsung, lalu menoleh ke arah ledakan.
- **Tayang ulang**: setelah ledakan, gambar yang tadi disiarkan diputar ulang dalam gerak lambat 0.5×, dengan lingkaran merah di titik hantaman.
- **Grafis**: bug KBN, label LANGSUNG dan jam WIB, sumber kamera beserta jaraknya, papan nama, label BERITA TERKINI atau LAPORAN KHUSUS, judul, lokasi, teks berjalan, teks tertutup, bingkai sambungan video, dan label TAYANG ULANG. Tata letak menyesuaikan layar HP.
- **Suara**: kalimat dibacakan dengan suara bahasa Indonesia bawaan browser kalau tersedia. Tombol **B** mematikan suara.

- **Grafis data**: saat pembawa berita atau narasumber menyebut angka, muncul papan data layar penuh. Kadang papan itu tampil di video wall studio di belakang pembawa berita. Ada delapan jenis papan: korban, pengungsian, petugas di lokasi, peta situasi (zona 1 dan 2 km, unit yang bergerak secara langsung), RSUD, kronologi ledakan, pasar, serta arah angin dan asap. Angkanya langsung dari dunia game. Pertanyaan tidak memunculkan papan, yang memunculkan adalah jawabannya. File: `src/ui/newsgfx.js`.
- **Kru di jalan**: setelah ledakan, kamera "jalan menuju lokasi" merekam ambulans dan mobil polisi yang melaju, dan kamera "garis polisi" merekam petugas yang bekerja. Siaran lapangan bertahan sampai sekitar 45 detik selama petugas masih berdatangan. Reporter menyebut setiap layanan yang tiba, lalu siaran beralih ke tayang ulang. Di cerita pascaserangan, reporter berdiri di garis polisi.

### Jalan, lalu lintas, dan tanggap darurat

Dunia sekarang punya jaringan jalan dua lajur. Jalan ini menghubungkan baterai, desa, sasaran militer, kota di selatan, serta lima fasilitas: RSUD Utara (IGD dan ambulans), Posko Pengungsian Selatan (tenda, dapur umum, tandon), Polsek Simpang, Pos SAR Gabungan, dan Markas Batalyon 412. Semua nama fiktif.

- **Lalu lintas**: mobil warga berjalan di lajur kiri, melambat di tikungan, menjaga jarak, dan menepi untuk kendaraan bersirene. Setelah ada ledakan, mobil warga menghindari lokasi. Kendaraan yang terlalu dekat dengan ledakan hancur.
- **Pengerahan otomatis** setelah tiap ledakan, dengan jeda seperti dispatch sungguhan:
  - polisi memasang blokade dan menutup jalan;
  - ambulans mengangkut korban bolak-balik ke RSUD;
  - damkar, truk SAR, serta truk dan jip TNI datang ke lokasi;
  - bus evakuasi menjemput warga desa terdekat. Warga berjalan ke bus, naik, dan dibawa ke posko.

  Saat rudal terdengar datang, bus juga dikirim lebih dulu ke desa yang terancam. Petugas turun dari kendaraan: paramedis, tim SAR, polisi, dan prajurit berjalan bolak-balik antara kendaraan dan lokasi, lalu berlutut di dekat puing.
- **KIRIM BANTUAN** (panel kiri bawah): kirim ambulans, polisi, damkar, tim SAR, TNI, atau bus tambahan ke lokasi terakhir. Panel ini menampilkan jumlah unit yang sudah ada di lokasi.
- Semua kendaraan dibuat di kode dari kotak dan silinder dengan livery fiktif, misalnya AMBULANS · RSUD UTARA · 119, PEMADAM KEBAKARAN · 113, dan TIM SAR GABUNGAN. Setiap kendaraan digambar dengan satu draw call. Jalan dan kendaraan mengikuti permukaan tanah yang digambar, dan jalan dibangun ulang saat terkena kawah. File: `src/game/roads.js`, `facilities.js`, `vehicles.js`, `response.js`.

### Kontrol di HP

- **Pemilih kamera**: ketuk chip KAM untuk membuka kisi delapan kamera (Ikuti, Bebas, Peluncur, Sasaran, FPV, Pemain, Sinematik, Berita). Kamera aktif ditandai. Di keyboard, C tetap mengganti kamera berurutan dan angka 1–8 tetap berlaku.
- **Bilah kontrol di mode Sinematik dan Berita**: KELUAR, KAMERA, PENYIAR (hidup/bisu, hanya di mode Berita), PETA, dan TEMBAK. Di mode Berita bilah ini berdiri di tepi kanan, di antara jam dan lower third, supaya tidak menutupi grafis KBN.
- Di layar sentuh, peta taktis disembunyikan selama mode Sinematik dan Berita supaya tidak tersentuh tanpa sengaja, dan baru tampil lewat tombol PETA. TEMBAK tanpa sasaran langsung membuka peta.
- **HUD**: tombol HUD di menu ⚙ menyembunyikan HUD (sama dengan tombol H), dan tombol ◉ kecil di pojok menampilkannya lagi.
- Di HP tegak, subtitle siaran naik ke atas papan nama supaya tidak saling tumpuk.

### Dampak ledakan, evakuasi bertahap, dan liputan yang manusiawi

- **Kendaraan kena ledakan** menurut tekanan gelombang kejut di posisinya, yang tiba sesuai kecepatan suara:
  - di atas 60 kPa terlempar dan berguling, lalu jatuh miring atau terbalik dan terbakar;
  - 35–60 kPa hancur di tempat: terdorong, penyok, atap tertekan, sering terbakar;
  - 12–35 kPa rusak: penyok di sisi ledakan, kaca pecah, mesin berasap, kendaraan berhenti;
  - 3–12 kPa kaca pecah dan pengemudi mengerem.

  Penumpang mobil warga yang rusak keluar dan lari, atau tergeletak luka di sampingnya.
- **Bangunan dan perlengkapan**: kaca RSUD, polsek, pos SAR, dan markas pecah di atas 15 kPa, dan bangunannya runtuh serta terbakar di atas 45 kPa. Tenda posko, papan titik kumpul, dan blokade polisi bisa terlempar atau roboh.
- **Evakuasi bertahap**:
  1. Perintah evakuasi turun, lalu warga mengemas tas. Sebagian pulang dulu, lalu berjalan ke papan hijau TITIK KUMPUL di tepi jalan.
  2. Polisi dan TNI mengatur di titik kumpul.
  3. Keluarga yang punya mobil berangkat sendiri ke kota di selatan.
  4. Bus datang dan warga naik bergiliran (kapasitas terbatas). Bus berangkat setelah penuh, lalu kembali kalau masih ada yang menunggu.
  5. Di posko, penumpang turun satu per satu, mendaftar di meja PENDATAAN PENGUNGSI, lalu menuju tenda, dapur umum, atau tenda kesehatan.
- **Korban**:
  - dua paramedis mengangkut korban luka berat dengan tandu ke ambulans;
  - korban luka ringan berjalan sendiri ke ambulans;
  - ambulans berangkat ke RSUD setelah terisi;
  - tim SAR menutup jenazah dengan kain.
- **Breaking news yang manusiawi**:
  - Redaksi butuh beberapa detik. Pembawa berita berhenti di tengah kalimat karena ada suara di earpiece, menoleh ke luar kamera, lalu menyela: "Mohon maaf, pemirsa…".
  - Informasi awal disebut belum terkonfirmasi, lengkap dengan jumlah rudal dan arahnya. Konfirmasi Kemhan menyusul beberapa detik kemudian, dan judulnya ikut diperbarui.
  - Peralihan ke gambar lapangan kadang telat. Jawaban reporter tertunda karena jeda satelit, dan kadang suaranya putus-putus sehingga harus diulang.
- **Liputan menurut posisi kru**:
  - Jika kru berada dekat sasaran, kamera mereka menghadap langit. Gelombang ledakan menjatuhkan kamera, lalu GAMBAR TERPUTUS, pembawa berita memanggil, dan kru kembali mengudara.
  - Jika kru berada di posko, Sari Wulandari melapor dari posko.
  - Jika kru jauh, reporter melapor via telepon sampai van tiba.
  - Helikopter baru tersedia setelah lepas landas.
  - Operator kamera mencari rudal dulu sebelum menemukannya. Pan cepat membuat gambar kabur, fokus naik-turun setelah pergantian kamera, dan eksposur otomatis tersentak saat kilatan ledakan.
- **Segmen baru**:
  - *Liputan Khusus bersama Tim SAR*: Andi di samping truk SAR mewawancarai koordinator lapangan.
  - *Posko Pengungsian*: Sari mewawancarai seorang pengungsi dan koordinator posko.

  Angka di naskah diambil langsung dari simulasi, misalnya jumlah yang terdata, yang masih menunggu bus, perjalanan bus, korban yang ditandu, dan kendaraan hancur.

### Warga sipil

Desa (dan kota sendiri di Mode Perang) dihuni warga (`src/game/civilians.js`), maksimal 120 orang, digambar dengan *instancing*. Warga berjalan-jalan dan mengobrol. Saat terdengar hulu ledak datang atau ada ledakan, mereka panik dan berlari menjauh; sebagian berlindung, sebagian berhenti untuk merekam. Gelombang ledakan menghempaskan mereka sebagai ragdoll lewat medan aliran udara yang sama dengan pemain. Yang terluka parah tidak bangun lagi, dan warga lain datang menolong. Jumlah korban dan pengungsi tampil di teks berjalan berita.

## Menjalankan

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # output ke dist/
```

Butuh browser dengan WebGL2. Suara aktif setelah ketukan atau klik pertama.

## Struktur

- `src/engine/`: renderer pendukung (langit, medan, post-processing, kumpulan lampu, audio, aset, kualitas).
- `src/game/`: rudal dan fisika terbang, TEL dan baterai, partikel, ledakan, puing, sasaran, misi, konfigurasi dunia.
- `src/ui/`: rig kamera dan kontrol sentuh, peta taktis.
- `public/assets/`: tekstur dan audio (disalin apa adanya oleh Vite).
- `plans/phase_4_visual_overhaul.md`: tinjauan, catatan riset foto, dan rancangan teknis overhaul visual.

## Kredit aset

- Peta bintang Bima Sakti dan tekstur bulan: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0).
- Tekstur tanah (`dry_ground_rocks`, `aerial_sand`, `burned_ground_01`): [Poly Haven](https://polyhaven.com/) (CC0).
- Atlas asap, api, glow, dan bekas hangus: dibuat secara prosedural (fBm dengan *domain warping*) untuk proyek ini.
- Audio peluncuran dan ledakan: berkas audio yang sudah ada di repositori ini.
- Flipbook ledakan (`Explosion02HD`) dan bola api (`FireBall02`): [Unity Labs VFX image sequences](https://unity.com/blog/engine-platform/free-vfx-image-sequences-flipbooks) (CC0), dikonversi ke WebP.
- Sirene serangan udara: rekaman tes sirene di Praha oleh nooly, [Freesound #382611](https://freesound.org/people/nooly/sounds/382611/) (CC0), dipotong 14 detik.
- Karung pasir (`cement_bag`, tekstur diwarnai ulang jadi goni) dan drum BBM (`Barrel_01`): [Poly Haven](https://polyhaven.com/) (CC0), tekstur diperkecil ke 512 px.

## Referensi riset visual

- Fenomena senja peluncuran roket ("space jellyfish" / *twilight phenomenon*): Wikipedia, NASA APOD.
- Citra uji terbang Minuteman III (USAF) untuk bentuk plume dan jejak asap malam hari.
- Tanda optik re-entry hulu ledak: laporan IDA (2015) dan arXiv:2010.13537.
