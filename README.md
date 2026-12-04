# KOMANDO BALISTIK (Ballistic Command)

Simulator rudal balistik 3D berbasis **three.js** dan **Web Audio API**. Satu baterai berisi tiga TEL (truk peluncur 8x8) menembakkan rudal ke kompleks sasaran. Simulator ini memodelkan fisika terbang tiap fase, re-entry hulu ledak, ledakan dengan kerusakan berbasis fisika, dan langit malam yang realistis. Berjalan di desktop maupun ponsel.

## Fitur

### Visual
- **Langit fisik**: langit Preetham untuk siang, senja dan fajar, peta bintang Bima Sakti asli dengan rotasi sidereal, bulan bertekstur dengan fase, cahaya bulan sebagai cahaya utama di malam hari, dan airglow di cakrawala.
- **Fase senja ("space jellyfish")**: asap rudal di ketinggian tetap disinari matahari walau tanah sudah gelap, seperti pada foto peluncuran saat senja.
- **Pipeline HDR**: tone mapping ACES, bloom dengan ambang yang mengikuti eksposur, grade film (vignette, grain, chromatic fringe), dan distorsi gelombang kejut.
- **Partikel berpencahayaan**: asap disinari matahari, langit, bulan, dan hingga 6 lampu titik (api roket, ledakan). Ada emisi panas *blackbody*, urutan kedalaman, dan atlas tekstur fBm.
- **Medan**: tekstur foto PBR (Poly Haven) tanpa pola berulang, lapisan kerusakan (hangus, tanah teraduk, bara yang berpendar), dan kawah yang mengubah bentuk mesh.

### Fisika
- **Terbang**: penyalaan, lalu *boost* dengan pemanduan *velocity-to-be-gained* dan koreksi drag prediktif, lalu *coast*, lalu pemisahan (booster jatuh berputar), lalu re-entry, lalu fase terminal dengan *proportional navigation*.
- **Atmosfer eksponensial**: drag bergantung pada kepadatan udara. Angin berubah arah dan kecepatan terhadap ketinggian, sehingga jejak asap terpuntir.
- **Re-entry**: pemanasan sebanding dengan √ρ·v³. Hulu ledak berpijar dan meninggalkan jejak plasma seperti meteor.
- **Ledakan**: kilat, bola api yang mendingin (warna blackbody) dan naik, cincin kejut, rok debu, semburan tanah, batu dan puing beton/logam dengan pantulan dan gesekan, serta kolom asap yang terbawa angin.
- **Kerusakan**: jarak terskala Hopkinson–Cranz *Z = R / W^(1/3)* menentukan rusak ringan, berat, atau hancur. Tangki BBM memicu ledakan sekunder. Suara dan guncangan kamera tiba sesuai kecepatan suara (343 m/s).

### Audio
- **Ledakan berlapis**: retakan gelombang kejut, dentuman sampel (dimulai tepat di transien sehingga terdengar bersamaan dengan kilatan), dentuman sub-bass, gemuruh panjang, hujan puing, dan gema luar ruang (reverb konvolusi).
- **Hulu ledak datang**: raungan hipersonik saat re-entry, siulan yang diatur agar berakhir tepat saat tumbukan, dan dentuman sonik ganda ("ba-boom") di fase terminal.
- **Mesin roket**: raungan, letupan supersonik, dan sub-bass yang mengikuti rudal, dengan *tail-off* saat mesin padam.
- Hitung mundur peluncur, nada konfirmasi perintah tembak, serta suasana angin dan jangkrik di malam hari.
- Jeda suara mengikuti jarak, tetapi dibatasi sekitar 0,3 detik agar ledakan tidak terasa terlambat.

### TEL (truk peluncur)
- Desain orisinal 8x8 dengan kabin terbelah, ruang mesin, spatbor, loker samping, dan kamuflase triplanar.
- Urutan peluncuran lengkap: dongkrak turun, erector hidrolik 3 tahap menegakkan rudal, meja peluncur, penyalaan, erector turun, lalu isi ulang.

### Antarmuka dan mobile
- HUD bertema kaca amber: status baterai, telemetri (ketinggian, Mach, jarak, waktu terbang, indikator pemanasan re-entry), dan peta taktis dengan relief, cincin jarak, sapuan radar, dan jejak rudal.
- **Responsif**: di ponsel, peta menjadi bilah bawah yang bisa dibuka layar penuh. Tersedia tata letak potret dan lanskap, target sentuh minimal 44 px, dan dukungan *safe-area* (notch).
- **Kontrol sentuh**: joystick virtual, geser untuk melihat, cubit untuk zoom.
- **Kualitas grafis**: preset LOW, MEDIUM, dan HIGH (LOW otomatis di ponsel) dan resolusi adaptif untuk menjaga frame rate.

## Kontrol

| Aksi | Desktop | Sentuh |
|---|---|---|
| Pilih sasaran | Klik peta taktis | Ketuk bilah peta, lalu ketuk sasaran |
| Tembak | `F` / `Spasi` / tombol **TEMBAK** | Tombol **TEMBAK** |
| Jumlah rudal | Tombol `−` / `+` | Tombol `−` / `+` |
| Mode kamera | `C`, atau `1` Bebas · `2` Ikuti · `3` TEL · `4` Sasaran · `5`/`V` FPV | Chip **KAM** |
| Gerak kamera bebas | `W A S D`, `Q`/`E` naik turun, `Shift` cepat | Joystick kiri |
| Arah pandang / zoom | Seret mouse / scroll | Geser / cubit |
| Waktu (malam, fajar, siang, senja) | `T` | Chip **WAKTU** |
| Peta | `M` | Tombol peta |

Kamera **FPV** (orang pertama) menempel pada rudal: kamera badan yang menghadap ke belakang saat fase dorong (seperti rekaman onboard peluncuran nyata), lalu kamera hidung pada hulu ledak setelah pemisahan, lengkap dengan kilau plasma saat re-entry dan layar **SINYAL HILANG** saat tumbukan. Sebelum peluncuran, kamera ini menampilkan rudal yang masih berdiri di peluncur.

Kamera **IKUTI** bekerja seperti siaran langsung: kamera darat di belakang baterai saat penyalaan, kamera kejar di samping jejak saat boost, lalu pengamat darat di dekat sasaran saat hulu ledak turun.

## Menjalankan

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # output ke dist/
```

Butuh browser dengan WebGL2. Suara aktif setelah menekan **MULAI**.

## Struktur

- `src/engine/`: renderer pendukung (langit, medan, post-processing, kumpulan lampu, audio, aset, kualitas).
- `src/game/`: rudal dan fisika terbang, TEL dan baterai, partikel, ledakan, puing, sasaran, konfigurasi dunia.
- `src/ui/`: rig kamera dan kontrol sentuh, peta taktis.
- `public/assets/`: tekstur dan audio (disalin apa adanya oleh Vite).
- `plans/phase_4_visual_overhaul.md`: tinjauan, catatan riset foto, dan rancangan teknis overhaul visual.

## Kredit aset

- Peta bintang Bima Sakti dan tekstur bulan: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0).
- Tekstur tanah (`dry_ground_rocks`, `aerial_sand`, `burned_ground_01`): [Poly Haven](https://polyhaven.com/) (CC0).
- Atlas asap, api, glow, dan bekas hangus: dibuat secara prosedural (fBm dengan *domain warping*) untuk proyek ini.
- Audio peluncuran dan ledakan: berkas audio yang sudah ada di repositori ini.

## Referensi riset visual

- Fenomena senja peluncuran roket ("space jellyfish" / *twilight phenomenon*): Wikipedia, NASA APOD.
- Citra uji terbang Minuteman III (USAF) untuk bentuk plume dan jejak asap malam hari.
- Tanda optik re-entry hulu ledak: laporan IDA (2015) dan arXiv:2010.13537.
