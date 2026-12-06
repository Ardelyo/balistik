# Mode PERANG: duel real-time dengan musuh yang membalas

## Maksud
Sekarang semua sasaran diam. Pemilik ingin game ini benar-benar terasa seperti game: musuh punya kemampuan yang sama, menembakkan rudal ke wilayah kita, dan kita harus mencegatnya (pertahanan udara dan sistem lain) sambil membalas, sampai wilayah kita aman.

## Keputusan pemilik
- Bentuk: **duel real-time (A)**. Kedua pihak menembak bersamaan.
- Musuh bisa melakukan hal yang sama (peluncur, rudal, salvo).
- Ada pertahanan udara, rudal pencegat, dan sistem lain untuk membalas dan menjaga wilayah.
- Rancangan isi (peta, 3 lapis pertahanan, AI, sumber daya, menang/kalah) disetujui dengan "execute".

## Tujuan
- Mode baru **PERANG** di layar boot dan daftar misi. Mode Misi dan Mode Bebas tetap utuh.
- Wilayah sendiri di selatan: 2 kota, pangkalan dengan radar, 3 situs pencegat (SAM), 3 CIWS, dan baterai TEL yang sudah ada.
- Baterai musuh di utara: 3 TEL 8x8 dan 1 peluncur roket. AI membidik berdasarkan nilai sasaran, menembak salvo, lalu pindah posisi.
- Radar: menampilkan jalur rudal datang dan titik jatuh perkiraan. Peluncur musuh terdeteksi saat menembak. Kalau radar hancur, pertahanan buta.
- Pencegat otomatis atau manual dengan peluang kena yang realistis (bergantung tipe rudal). Rudal yang jatuh di luar area berpenghuni tidak dicegat.
- Menang: semua peluncur musuh hancur atau stok rudal musuh habis. Kalah: kota hancur lebih dari 50% (dihitung dari bagian bangunan yang masih berdiri) atau semua peluncur sendiri hancur.

## Bukan tujuan
- Multiplayer.
- Ekonomi beli-upgrade.

## Anti-tujuan
- Pencegat yang selalu kena (tidak ada tekanan).
- Musuh yang menembak acak tanpa logika.

## Pendekatan
1. **Pakai ulang sistem yang ada (dipilih).** Musuh memakai kelas TEL/RocketLauncher, MissileManager, fisika rudal, dan ledakan yang sama. Pertahanan menjadi modul baru (`defense.js`), AI dan aturan menjadi `war.js`. Murah dan konsisten, dan fisika tetap satu sumber.
2. Simulasi terpisah yang disederhanakan untuk musuh. Ditolak karena akan terlihat dan terasa beda.
3. Mengubah misi yang ada. Ditolak oleh pemilik (pilihan A).

## Keputusan pembangun
- Kerusakan aset titik (TEL, peluncur pencegat, CIWS) dihitung dari jarak berskala Z = R / W^(1/3). Kota dan radar memakai struktur `Targets` yang bisa runtuh.
- Ledakan apa pun dilewatkan ke perang lewat pembungkus `explosions.detonate` dan `nukes.detonate`.
- Pencegat memakai pemanduan proporsional dengan pemeriksaan jarak terdekat analitik per frame.
- Pk: balistik 0.7, luncur hipersonik 0.35, jelajah 0.85, roket 0.8. Tanpa radar: ×0.4.
- Radar musuh di RADAR DELTA: kalau dihancurkan, akurasi musuh turun (CEP ×2).
