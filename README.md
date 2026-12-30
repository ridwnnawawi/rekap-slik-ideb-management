# Rekap SLIK & Ideb Management 1.6.0

Aplikasi desktop Windows (Tauri 2 + Rust) untuk mengelola proses iDeb SLIK OJK di bank, BPR, BPRS dan koperasi: pengajuan marketing → persetujuan SPV → proses petugas di SLIK Web OJK → rekap dan analisis hasil iDeb untuk marketing.

Repositori ini **tidak berisi data nasabah**. Aplikasi mulai kosong; data tersimpan di komputer pemakai (`%APPDATA%`) atau di database SQL Server kantor Anda. "Data contoh" di Pengaturan hanya berisi debitur fiktif.

| Antrean petugas | Data untuk SLIK Web | Hasil untuk marketing |
|---|---|---|
| ![](docs/db-petugas.png) | ![](docs/salin-slik.png) | ![](docs/db-hasil-baru.png) |

## Fitur

- **Rekap hasil iDeb**: baca PDF/TXT/JSON iDeb (juga PDF berpassword), ringkasan per debitur, fasilitas dan riwayat kolektibilitas 24 bulan, agunan, analisis pembiayaan (DSR, batas kualitas), ekspor Excel dan PDF (Report 1–6, Analisis lengkap, Rekap semua).
- **Alur pengajuan iDeb**: marketing mengajukan, SPV menyetujui/menolak, petugas memproses di SLIK Web OJK (tombol salin per kolom), hasil otomatis ditautkan ke pengajuan, marketing menerima hasil dan file asli OJK. Register Excel bisa diimpor/diekspor.
- **Lampiran KTP dan keperluan (1.5)**: setiap nasabah wajib dilampiri KTP (JPG/PNG/PDF, maks. 5 MB, jenis file diperiksa dari isinya) dan keperluan pengajuan SLIK diketik sendiri (10–500 karakter). Petugas melihat KTP berdampingan dengan data ketikan marketing. Hak lihat KTP sama dengan hak lihat pengajuannya dan setiap unggah/lihat tercatat di Log aktivitas.
- **Nama kantor dan warna tema**: Pengaturan → Tampilan kantor berisi **Nama kantor** (menu samping, judul jendela, layar masuk, kepala laporan) dan **Warna tema** hijau, biru, merah, oranye, ungu atau grafit (terang dan gelap, kontras WCAG AA). Identitas kantor hanya dari pengaturan, tidak pernah ditulis di kode.
- **Keamanan database**: mode database memakai SQL Server kantor dengan login per pengguna (PBKDF2, akun terkunci 15 menit setelah 5 kali salah), sesi bertoken 30 menit, TLS wajib, dan login SQL khusus per PC yang hanya boleh menjalankan prosedur `api.*` (tidak bisa membaca tabel langsung). Pembatasan lihat per marketing/SPV dijalankan di server. Sandi SQL di PC disimpan terenkripsi Windows DPAPI.
- **Update aplikasi (1.6)**: Pengaturan → **Update aplikasi** menampilkan versi terpasang, tombol **Cek update**, catatan rilis, lalu **Unduh & pasang** dengan bilah kemajuan; aplikasi memasang ulang dirinya dan terbuka lagi. Cek otomatis saat aplikasi dibuka dan tiap 6 jam (bisa dimatikan); tanda **Update** muncul di tombol Pengaturan. Paket diambil dari GitHub Releases dan **diperiksa tanda tangannya** (kunci publik di dalam aplikasi) sebelum dipasang; paket yang diubah ditolak. Semua peran boleh memperbarui PC-nya sendiri.
  ![Update aplikasi](docs/update.png)
- **Mode lokal** tanpa server: satu PC, tanpa login, data di `%APPDATA%`.

## Unduh dan pasang

Halaman [Releases](../../releases): installer `Rekap-SLIK-Ideb-Management_<versi>_x64-setup.exe` (dipasang per pengguna, tanpa hak admin) atau portable `.rar`. Butuh Windows 10/11 x64 dengan WebView2 (sudah ada di Windows 11). `SHA256SUMS.txt` berisi sidik file rilis.

Pindah dari versi lama:
- **Rekap SLIK** (≤ 1.5) dan **iDeb Recap** (≤ 1.5) sekarang menjadi satu produk ini. Installer baru membersihkan program dan pintasan lama tanpa menghapus data. Data Rekap SLIK tetap di tempatnya; data iDeb Recap disalin sekali ke folder data produk ini saat pertama dibuka (folder lama tidak diubah).
- Installer versi lama tidak menerima update otomatis ke nama baru: pasang 1.6.0 sekali secara manual, setelah itu update berjalan dari menu aplikasi.
- Mode database: admin yang datang dari versi ≤ 1.4 menjalankan **Pengaturan → Atur koneksi → Siapkan komputer ini** sekali (menambah tabel KTP, skema 3). Bila aplikasi menampilkan "Database belum diperbarui", minta admin melakukan langkah ini.

## Alur iDeb di database kantor

1. **Admin** membuka **Pengaturan → Hubungkan ke database kantor**, mengisi server SQL Server (mis. `10.0.0.5,1433`), nama database (mis. `RekapSLIK`) dan login SQL, klik **Cek koneksi**, lalu **Siapkan komputer ini** (membuat tabel, prosedur `api.*` dan login SQL khusus PC ini) dan buat akun admin pertama. Aplikasi mulai ulang ke layar masuk. Ulangi pengaturan koneksi sekali di tiap PC pemakai (sandi SQL disimpan terenkripsi, hanya untuk PC itu).
2. Admin membuat pengguna di menu **Pengguna**: SPV dulu, lalu marketing (isi **nama AO persis seperti kolom AO di register**, mis. `AGUNG`, dan pilih SPV-nya), lalu petugas iDeb. Setiap pengguna mengganti sandi awal saat pertama masuk. Akun terkunci setelah 5 kali salah sandi; admin bisa membuka kuncinya.
3. **Marketing** klik **Ajukan iDeb**, isi nasabah (bisa beberapa sekaligus) beserta KTP masing-masing dan keperluan pengajuan SLIK, lalu **Kirim ke SPV**. Marketing hanya melihat pengajuan AO miliknya.
4. **SPV** melihat pengajuan timnya di **Beranda / Persetujuan**, lalu **Setujui** (masuk antrean, dapat nomor urut register) atau **Tolak** dengan alasan.
5. **Petugas iDeb** melihat **Antrean iDeb**, memproses di situs OJK, lalu **Unggah hasil iDeb** (atau seret file ke Beranda/Antrean). Hasil otomatis ditautkan ke pengajuan yang No. ID-nya sama, dan file aslinya disimpan di database.
6. **Marketing** melihat **Hasil baru**, membuka rekap, mencetak/ekspor PDF, dan mengunduh **File asli** OJK. Pembukaan pertama tercatat sebagai serah terima (AO penerima + tanggal diterima).
7. **Log aktivitas** (admin) mencatat masuk/keluar, gagal masuk, pengajuan, keputusan SPV, unggah, buka hasil, cetak, ekspor dan perubahan pengguna.

Register Excel "DAFTAR OJK CHEKING" tetap bisa diekspor (Semua pengajuan → Ekspor Excel) dan register lama bisa diimpor. Data yang tersimpan lokal di PC petugas bisa disalin ke database lewat **Pengaturan → Pindahkan data lokal komputer ini**.

Tanpa database kantor, aplikasi berjalan seperti versi 0.x (**mode lokal**, satu PC, tanpa login). 

Jalankan **Rekap SLIK & Ideb Management** dari menu Start (atau `rekap-slik-ideb.exe` versi portable) di Windows x64 dengan WebView2. Layar utama selalu dimulai tanpa debitur terpilih. Klik **Buka file SLIK** di tengah atau tekan **Ctrl+O**. Gunakan Ctrl atau Shift untuk memilih beberapa file dalam dialog Windows, atau seret semuanya ke jendela. Aplikasi menerima PDF, TXT, JSON dan IDEB. PDF berpassword akan meminta kata sandi.

## Dari permintaan marketing sampai pembiayaan

Pilih **Pengajuan SLIK** di kiri bawah. Angka di sebelah menu menghitung pengajuan yang belum dicatat sebagai diterima AO. Untuk melanjutkan pekerjaan, klik nama nasabah di tabel. Pencarian mencakup nama, nomor identitas, AO, nomor formulir, petugas, dan kode reff.

1. **Diajukan**. Marketing memilih **Formulir marketing**, mengisi AO dan tanggal, lalu memasukkan identitas nasabah. Gunakan **Tambah nasabah** untuk membuat satu formulir berisi beberapa nama. Nomor ID berupa 15 atau 16 digit. Simpan melalui **Ajukan permintaan**. Setiap nasabah diproses sendiri dengan nomor formulir yang sama.
2. **Tercatat**. Petugas memeriksa data, memasukkan nama petugas dan memilih **Catat pengajuan**. Nomor urut register diambil dari nomor terakhir pada bulan masuk. Jika tanggal masuk belum diisi, aplikasi memakai waktu komputer saat pencatatan. Klik **Ubah data** untuk melengkapi tempat lahir, kabupaten atau kota, jenis dokumen dan identitas.
3. **Proses iDeb**. Klik **Mulai proses iDeb**. Petugas melakukan pemeriksaan sendiri di situs iDeb OJK. Simpan kode reff dan catatan melalui **Simpan perubahan**. Aplikasi tidak masuk ke situs OJK dan tidak meminta kredensial OJK.
4. **Hasil jadi**. Klik **Buka file hasil** atau gunakan riwayat. Pilih laporan yang cocok, periksa nama, nomor laporan, posisi data dan tanggal, lalu pilih **Simpan hasil**. Hanya laporan dengan nomor identitas atau NPWP yang sesuai yang ditawarkan. Nama saja tidak dipakai untuk menautkan hasil. File yang diimpor akan tersedia juga di Riwayat rekap. Untuk beberapa hasil sekaligus, gunakan **Buka file SLIK** dan pilih pengajuannya dari ringkasan tiap debitur.
5. **Diterima AO**. Setelah hasil benar-benar diterima, isi AO penerima dan pilih **Catat serah terima**. Waktu jadi dan diterima bisa diisi manual atau mengikuti waktu klik tahap terkait. Marketing dapat membuka **Lihat rekap** dan **Analisis pembiayaan** untuk menyiapkan pengajuan. Keputusan pembiayaan tetap pada petugas yang berwenang.

### Pertukaran file dan rekap bulanan

- Pada komputer yang sama, formulir langsung masuk daftar. Untuk komputer terpisah, marketing memilih **Formulir Excel** saat selesai mengajukan. Kirim melalui jalur internal yang disetujui. Petugas memilih **Impor Excel** dan memeriksa pratinjau. File formulir hanya berisi isian marketing. Hasil dan catatan internal petugas tidak ikut di dalamnya.
- **Impor Excel** membaca berkas .xlsx hingga 8 MB dengan data pada lembar pertama dan judul kolom A–L seperti contoh November. Kolomnya berurutan dari NO, NO ID, NAMA, TEMPAT LAHIR, KAB/KOTA, AO, TANGGAL MASUK, KODE REFF, TANGGAL JADI, AO PENERIMA, TANGGAL DITERIMA hingga KELENGKAPAN. Gunakan tipe teks untuk NO ID agar angka nol di depan dan digit terakhir tetap utuh. Excel dengan banyak sheet perlu menyimpan register sebagai satu lembar terpisah terlebih dahulu.
- Periksa jumlah baris baru dan baris yang dilewati sebelum menekan **Impor**. Baris yang hanya berisi nomor diabaikan. Impor ulang melewati ID pengajuan yang sama atau nomor identitas dan waktu yang sama. Impor tidak menimpa catatan yang sudah ada. Tanggal tidak berurutan diberi tanda. Untuk register lama, tahap mengikuti tanggal dan AO penerima pada sumber, sedangkan tautan laporan harus dipilih sendiri.
- **Ekspor Excel** menyimpan salinan sesuai filter. Gunakan **Atur ulang** untuk menampilkan semuanya. Kolom A–L mengikuti format sumber, dilanjutkan catatan dan informasi proses. Pilih nama file baru bila ingin menyimpan rekap berikutnya. Hasil SLIK per nasabah bisa dibagikan lewat ekspor PDF yang tersedia pada halaman debitur.
- Aplikasi menyimpan data lokal pada profil Windows yang dipakai. Tidak ada sinkronisasi otomatis, akun marketing terpisah atau pembatasan akses berdasarkan peran. Batasi akses ke komputer dan salinan Excel atau PDF yang memuat identitas.

## Layar awal dan riwayat

- Pilih nama di **Riwayat rekap** untuk membuka hasil yang tersimpan. Cari nama atau NIK dengan **Ctrl+F**. Tombol di sebelah kolom pencarian membuka filter dan urutan riwayat. Pilih **Dibuka dalam sesi ini** untuk menampilkan laporan yang dibuka atau dipilih sejak aplikasi dijalankan atau sejak Clear terakhir.
- **Tampilkan semua**, **Tampilkan aktif**, dan **Tampilkan lunas** membuka daftar fasilitas debitur terpilih. **Filter & urutkan** menyediakan pilihan pelapor, kondisi lainnya, urutan nama, nilai, kualitas, tunggakan atau jatuh tempo. Gunakan **Atur ulang** lalu **Terapkan** untuk mengembalikan pilihan.
- **Lunas** mengikuti keterangan pelunasan atau kode 02 pada sumber. Hapus buku dan saldo nol saja tidak masuk daftar lunas. Pada rekap yang hanya menyediakan saldo, pilih **Filter & urutkan** lalu **Saldo nol**. Pilihan **Aktif** pada rekap tersebut menampilkan fasilitas bersaldo positif.
- Filter tampilan tidak mengubah nilai analisis dan tidak membatasi ekspor. Atur cakupan cetak di pratinjau laporan. **Rekap semua** mencakup semua hasil yang dapat dibaca di riwayat.
- Tekan **Clear** di kiri atas untuk kembali ke layar awal. Pilihan debitur, pencarian, filter, urutan, dan antrean PDF terkunci dikosongkan. Buka ulang file yang masih terkunci jika diperlukan. Riwayat, catatan analis, tema dan pengaturan tetap tersimpan. **Hapus debitur ini** pada tab Identitas adalah tindakan terpisah yang meminta konfirmasi.
- Data contoh tersedia di **Pengaturan**. Tangkapan layar dan contoh laporan dalam folder `pratinjau` menggunakan data rekaan.

## Membaca hasil

1. Cocokkan nama, identitas dan posisi data dengan laporan. Di **Identitas**, bandingkan data pokok dari masing-masing pelapor. Beberapa baris identitas dapat merujuk pada debitur yang sama.
2. Pada **Ringkasan**, cocokkan baki debet dengan angka sumber. Baki debet adalah sisa pokok. Tunggakan pokok, bunga atau imbalan, dan denda ditampilkan terpisah. Hindari menambahkan kembali tunggakan pokok ke baki debet. [Panduan membaca Informasi Debitur OJK](https://ojk.go.id/id/kanal/perbankan/Documents/Pages/Sistem-Layanan-Informasi-Keuangan-SLIK/Informasi%20Debitur.pdf#page=2)
3. Bandingkan kualitas fasilitas aktif dengan kualitas terburuk pada 24 periode pelaporan. Kode 1 berarti lancar, 2 dalam perhatian khusus, 3 kurang lancar, 4 diragukan, dan 5 macet. Kualitas dan jumlah hari mengikuti data pelapor. Bulan kosong menunjukkan data yang tidak tersedia. [Cara membaca informasi debitur SLIK](https://www.ojk.go.id/id/kanal/perbankan/Documents/Pages/Sistem-Layanan-Informasi-Keuangan-SLIK/Tata%20Cara%20Membaca%20Informasi%20Debitur%20SLIK.pdf)
4. Klik nama pelapor untuk melihat fasilitasnya. Di **Fasilitas & riwayat**, gunakan filter status atau tunggakan. Arahkan penunjuk ke grafik untuk melihat bulan, kualitas dan hari tunggakan. Klik fasilitas untuk memeriksa tanggal, plafon, bunga, kondisi, dan halaman sumber bila tersedia.
5. **Excel** menghasilkan lembar Ringkasan, Per pelapor, Fasilitas, Riwayat 24 bulan, dan Agunan. Urutan fasilitas menghubungkan baris riwayat dengan fasilitas saat nomor rekening kosong.

## Tema, cetak, dan ekspor PDF

Pilih **Terang**, **Gelap** atau **Sistem** di kiri bawah atau melalui **Pengaturan**. Aplikasi mengingat pilihan di komputer ini. Huruf Geist dibawa aplikasi. Token warna ada di `ui/theme.css` dan `ui/theme.js`, gaya komponen di `ui/brand.css`. Warna kolektibilitas 1–5 tetap hijau sampai merah. Lembar cetak tetap berlatar putih.

**Pengaturan → Tampilan kantor** berisi **Nama kantor** (tampil di menu samping, judul jendela, layar masuk dan kepala laporan; kosong berarti tidak tampil) dan **Warna tema** (hijau, biru, merah, oranye, ungu, grafit; varian terang dan gelap lolos kontras WCAG AA). Perubahan langsung terlihat dan tersimpan bersama pengaturan lain: mode lokal di `library.json`, mode database di pengaturan bersama yang hanya bisa diubah admin/petugas. Pemasangan baru memakai biru (`DEFAULT_ACCENT` di `ui/theme.js` dan `src/store.rs`); data kantor dari versi sebelum 1.4 yang belum punya pilihan warna tetap hijau.

1. Pilih debitur dan tekan **Ekspor PDF**, **Cetak** atau **Ctrl+P**. Untuk tabel lintas debitur, gunakan **Rekap semua** lalu **Ekspor PDF**. Urutannya mengikuti tabel di layar.
2. Pilih model. Pilihan awal mengikuti Report 3 di aplikasi lama. Aplikasi mengingat model terakhir. Pratinjau dapat diperbesar dan digulir. Pembagian halaman dan nomor halaman muncul saat cetak atau di PDF.
3. Report 1–6 menampilkan fasilitas berjalan saat pertama dibuka. Centang **Sertakan fasilitas nonaktif dan lunas** jika diperlukan. Tabel mengikuti pilihan ini. Ringkasan angsuran berjalan tetap memakai fasilitas aktif dan riwayat terburuk memasukkan seluruh fasilitas.
4. Di Report 3 perorangan, **Laporan pasangan** muncul bila ada laporan perorangan lain yang bisa dipilih. Pilih hanya pasangan yang sudah dikonfirmasi. Periksa identitas dan posisi data keduanya. Baki debet dan kewajiban berjalan dijumlahkan. DSR menggunakan penghasilan yang diisi pada pemohon. Periksa kembali jika ada fasilitas yang sama di dua laporan.
5. Klik **Ekspor PDF** di kanan bawah dan pilih lokasi file, atau klik **Cetak** untuk memilih printer. Simpan hasil yang memuat identitas dan informasi kredit di folder yang terlindungi. PDF hasil ekspor tidak diberi kata sandi.

| Model | Isi utama | Kertas |
| --- | --- | --- |
| Report 1 | Rincian kredit, kolektibilitas dan hari tunggakan per bulan selama 24 bulan | Legal mendatar |
| Report 2 | Rincian kredit, bunga, denda, restrukturisasi dan angsuran | Legal mendatar |
| Report 3 | Kredit dan agunan, klasifikasi Kol 1, 2, dan 3–5, pilihan laporan pasangan | Legal mendatar |
| Report 4 | Kelompok pelapor, kondisi, kolektibilitas dan jumlah rekening | A4 tegak |
| Report 5 | Daftar fasilitas, agunan, bukti dan nilai agunan bila tersedia | Letter mendatar |
| Report 6 | Jumlah rekening, plafon awal dan baki debet menurut kolektibilitas | Letter mendatar |
| Analisis lengkap | Identitas, seluruh fasilitas, grafik 24 bulan, agunan dan analisis pembiayaan | A4 tegak |
| Rekap semua | Daftar hasil SLIK, baki debet, angsuran, kualitas terburuk dan status tinjauan | Letter mendatar |

Report 1–3 juga memuat pengajuan, catatan analis dan ruang tanda tangan. Jangka waktu dihitung dari selisih bulan mulai dan jatuh tempo. Angsuran yang dihitung aplikasi diberi label **Estimasi**. Tanda pisah pada riwayat menunjukkan bulan yang tidak tersedia. Model ini mengadaptasi kolom dan ukuran kertas dari aplikasi terdahulu. Contoh di `pratinjau` memakai data simulasi.

## Dasar perhitungan

- Pada iDeb, tabel per pelapor menjumlahkan plafon dari rincian aktif. Plafon efektif dalam ringkasan sumber disajikan tersendiri. Laporan dapat mencakup fasilitas lunas dengan riwayat yang masih masuk dalam jendela 24 bulan.
- Pada rekap cetak mendatar, saldo positif dipakai sebagai tanda fasilitas berjalan. Aplikasi memakai plafon awal, angsuran tercetak, dan bulan terakhir yang berisi data. Kolom tunggakan pokok dan nilai agunan yang tidak tercantum dibiarkan kosong. Informasi kredit yang dicetak tersedia di detail.
- Angsuran manual dari analis mendapat prioritas. Jika angka sumber kosong, estimasi menggunakan baki debet dibagi sisa bulan ditambah bunga bulanan atas saldo. Untuk tanggal jatuh tempo kosong, asumsi aplikasi adalah 5% dari baki debet. Jika sudah jatuh tempo, estimasi sebesar baki debet. Batas analisis awal merupakan contoh dan bisa diubah lewat **Pengaturan**.
- Hasil pindai tanpa lapisan teks memerlukan file unduhan asli. Untuk susunan yang berbeda, periksa catatan impor. Status saldo cocok hanya memeriksa total baki debet.

## Data dan cadangan

Mode lokal menyimpan `library.json` (hasil SLIK + pengaturan), `pengajuan.json` (register) dan folder `ktp\` di folder data aplikasi (lokasinya tampil di **Pengaturan → Tentang aplikasi**). Tutup aplikasi sebelum menyalin cadangan, salin semuanya bersama-sama. Mode database: cadangkan database SQL Server-nya.

## Build dan tes

Butuh Windows, Rust MSVC (stable), Node.js 20+, WebView2. Dependensi Cargo terkunci di `Cargo.lock`.

```powershell
cargo test --release                       # unit test Rust
cargo build                                # build debug (dipakai tes database & update)
cargo build --release
npm exec --yes --package=@tauri-apps/cli@2.13.1 -- tauri bundle --bundles nsis --no-binary-patching
$env:REKAP_TEST_EXE = "$PWD\target\release\rekap-slik-ideb.exe"
node tests/e2e.mjs; node tests/theme.mjs; node tests/requests.mjs; node tests/exchange.mjs; node tests/filters.mjs; node tests/layouts.mjs
Remove-Item Env:REKAP_TEST_EXE
node tests/migrate.mjs                     # pindahan data versi publik lama, warna lama
$env:REKAP_TEST_SQLCMD = "lpc:.\SQLTEST"  # SQL Server uji lokal (Windows auth), REKAP_TEST_SQL = alamat TCP/DAC
node tests/database.mjs; node tests/upgrade.mjs
node tests/update.mjs                      # butuh REKAP_TEST_UPDATE_DIR, lihat kepala file
```

Tes database membuat lalu menghapus database `HSB_*` dan login `slik_*` di server uji; jangan arahkan ke server produksi. Tes update memakai server http lokal dan hanya berlaku di build debug (`REKAP_TEST_UPDATE_URL`); build rilis selalu memakai alamat update resmi.

Rilis: tulis `CATATAN-RILIS/v<versi>.txt`, naikkan versi di `Cargo.toml` dan `tauri.conf.json`, lalu `python tools/release.py` (build bertanda tangan, `latest.json`, portable, `SHA256SUMS.txt` di `RILIS/v<versi>`); `--publish` mengunggah ke GitHub Releases. Kunci tanda tangan update tidak pernah masuk repositori.

Kode: Tauri 2, Rust, JavaScript tanpa framework, CSS, PDF.js lokal, SQL Server (tiberius). [Distribusi Windows Tauri](https://v2.tauri.app/distribute/windows-installer/)

## Lisensi

Kode ini memakai **[PolyForm Noncommercial 1.0.0](LICENSE)**, © 2026 Ridwan Nawawi.

- **Boleh gratis:** belajar, riset, uji coba pribadi, serta pemakaian oleh lembaga pendidikan, amal, dan organisasi nirlaba.
- **Perlu lisensi komersial:** pemakaian oleh bank, BPR, BPRS, koperasi simpan pinjam, lembaga keuangan lain, atau perusahaan mana pun, termasuk pemakaian internal, modifikasi, maupun dijual ulang.

Untuk lisensi komersial, instalasi, dan dukungan, hubungi pemilik lewat [profil GitHub](https://github.com/ridwnnawawi).

## Pengembang

Dirancang, diuji, dan dirawat oleh **Ridwan Nawawi**. Sebagian kode ditulis dengan bantuan AI (Claude) dan ditinjau sebelum dirilis.
