# Panduan Proyek Vellum

Dokumen ini menjelaskan keadaan Vellum saat ini: apa yang dibuat, bagaimana susunannya, dan bagaimana cara mengubah lalu merilisnya. Riwayat perubahan per versi ada di `README.md` (dua versi terbaru) dan `CHANGELOG.md` (versi sebelumnya). Aturan tampilan ada di `docs/DESIGN.md`.

**Cara memperbarui dokumen ini:** ubah `docs/GUIDE.md`, lalu jalankan `python scripts/guide.py`. PDF dibuat ulang dari berkas itu, dan nomor versinya diambil dari `package.json`. Jangan menyunting PDF-nya.

## 1. Produk

Vellum adalah aplikasi desktop Windows 10/11 (x64) yang menyatukan to-do, notes, calendar, focus timer, dan sound. Semuanya dapat tampil sebagai satu Dashboard di atas wallpaper atau sebagai widget terpisah (mode Floating).

| Pokok | Keputusan |
|---|---|
| Pengguna | Satu orang di satu PC. Tidak ada akun, sinkronisasi, atau multi-user. |
| Data | Hanya tersimpan di PC pengguna. Tidak ada telemetry. |
| Akses internet | Saat pengguna mengunduh lagu, menekan **Check for updates** atau **Update now**, serta saat mulai dan satu kali sehari untuk menanyakan versi terbaru ke GitHub. Pertanyaan itu tidak mengirim data pengguna dan berhenti jika **Tell me about new versions** dimatikan. Isi note tidak pernah mengambil apa pun dari internet; gambar dari web ditampilkan sebagai penanda, dan alamatnya tetap tersimpan. |
| Bahasa UI | Inggris, singkat. |
| Di luar cakupan | macOS, Linux, mobile, cloud, dan update yang terpasang tanpa persetujuan pengguna. |

### Fitur dan kriteria selesai

| Fitur | Dianggap benar jika |
|---|---|
| To-Do | Task memiliki tag, deadline, pengingat, pengulangan, dan urutan hasil drag yang bertahan setelah restart. Daftar juga dapat diurutkan menurut deadline. |
| Notes | Teks tersimpan sendiri, terhubung dengan task, dan dapat diarsipkan otomatis atau manual. Note baru ditulis di editor yang sama dan langsung terbuka setelah Save. |
| Calendar | Deadline dan task yang selesai tampil pada harinya, termasuk yang terlambat. Task di card hari itu dapat diklik untuk dibuka di To-Do. |
| Focus timer | Timer mengecil menjadi pil dan berbunyi saat sesi atau break selesai. |
| Sound | 136 lagu gratis dapat diunduh, folder lagu sendiri dapat dibuka, dan tersedia 19 suara ambient. |
| Keyboard | Semua dialog dan pilihan tanggal dapat dipakai tanpa mouse. Di Dashboard, widget dipindah dengan panah saat header-nya difokus dan diubah ukurannya dengan Shift+panah; bar Sound juga, hanya lebarnya yang berubah. Di Calendar, panah memindah hari dan Page Up/Page Down memindah bulan. |
| Floating | Tiap widget memiliki window sendiri, dan semuanya memakai data yang sama. |
| Pengingat | Ringkasan harian dan **Remind on** muncul satu kali. Keduanya tetap muncul setelah Quit jika **Also remind when Vellum is closed** aktif. |
| Update | Versi baru diberitahukan saat Vellum mulai dan satu kali sehari, di kartu Dashboard atau melalui notifikasi di mode Floating dan saat Vellum hanya ada di tray. Pengguna memilih **Update now**, diingatkan lagi besok, 3 hari, atau seminggu lagi, atau mematikannya. Setelah unduhan selesai, Vellum baru ditutup saat pengguna menekan **Restart now**. Installer hanya dijalankan jika SHA-256-nya sama dengan yang diumumkan GitHub, dan hanya untuk versi yang lebih baru. |
| Undo | Task, note, dan tag yang dihapus dapat dikembalikan utuh selama 8 detik dengan tombol **Undo** atau Ctrl+Z di widget yang sama. Waktunya berhenti selama Undo difokus atau ditunjuk pointer. Satu task atau note dihapus tanpa pertanyaan. |
| Backup | Copy dibuat otomatis setiap hari (7 terakhir), sebelum import, dan sebelum Factory Reset (masing-masing 5 terakhir). Salinan harian juga dapat disimpan di folder kedua, misalnya USB drive atau OneDrive. |
| Import dan Factory Reset | Berhasil seluruhnya atau tidak mengubah apa pun. |
| Gagal menyimpan | Pengguna diberi tahu, dan teks yang sudah diketik tidak hilang. |

## 2. Teknologi dan susunan kode

| Lapisan | Teknologi |
|---|---|
| Native | Tauri 2 dan Rust |
| Page | React 19, TypeScript, Vite, dan Tailwind CSS 4 |
| State | Zustand, satu store yang dipakai bersama oleh semua window |
| Database | SQLite melalui `tauri-plugin-sql` |
| Editor notes | TinyMCE 8, disertakan di dalam aplikasi |
| Tes | Vitest untuk page dan `cargo test` untuk Rust |

### Lokasi kode

| Lokasi | Isi |
|---|---|
| `src/components/` | Semua widget, dialog, dan bagian UI. Bagian yang dipakai bersama ada di `ui.tsx`. |
| `src/store/useAppStore.ts` | State utama dan semua aksi atas task, note, tag, dan setelan. |
| `src/store/db.ts` | Semua perintah SQL dan perubahan skema. |
| `src/store/backup.ts`, `backupIO.ts` | Format dan pemeriksaan backup, serta penulisan filenya. |
| `src/store/shared.ts` | Berbagi store dari window utama ke window widget. |
| `src/utils/` | Logika tanpa UI: pengingat, pengulangan, layout, timer, dan update. |
| `src-tauri/src/lib.rs` | Window, tray, shortcut, autostart, notifikasi, dan scheduled task. |
| `src-tauri/src/database.rs` | `run_transaction`: beberapa perintah SQL sebagai satu kesatuan. `replace_damaged`: menukar database yang rusak dengan salinan. |
| `src-tauri/src/second_copy.rs` | Salinan harian di folder kedua. |
| `src-tauri/src/update.rs` | Mengunduh installer versi baru, memeriksanya, lalu menjalankannya. |
| `src-tauri/src/albums.rs`, `music.rs`, `tags.rs` | Unduhan lagu gratis dan pembacaan lagu milik pengguna. |
| `src-tauri/src/switcher.rs`, `icon.rs` | Alt+Tab dan taskbar di mode Floating, serta ukuran ikon window. |
| `scripts/` | Pembuat ikon, daftar album, lisensi, panduan ini, dan desktop tersembunyi untuk tes. |

### Aturan yang harus dijaga

1. **Hanya window utama yang mengubah data.** Window widget memanggil aksi milik window utama melalui `fromMain`. Array dan object baru dibuat di dalam aksi store, bukan di window widget.
2. **Perubahan yang terdiri atas beberapa langkah memakai `allOrNothing`** agar tidak pernah berhenti di tengah.
3. **Kegagalan menyimpan selalu ditampilkan** (`told` di `useAppStore.ts`).
4. **Kolom baru ditambahkan dengan `addColumn` di `initSchema`**, hanya jika belum ada, dan backup lama harus tetap dapat diimpor. `SCHEMA` di `db.ts` (`PRAGMA user_version`) dinaikkan hanya jika versi lama akan salah membaca data; database dengan angka lebih tinggi ditolak dan tidak diubah.
5. **Setelan baru yang harus bertahan setelah restart ditambahkan ke `SAVED`** di `useAppStore.ts`.

## 3. Alur utama

| Tindakan | Yang terjadi |
|---|---|
| Vellum dibuka pertama kali | Pengguna memilih mode tampilan dan lagu gratis, lalu Vellum terbuka dalam mode tersebut. |
| Klik kiri ikon tray | Vellum tampil. Klik kanan membuka menu Show/Hide, Ghost Mode, dan Quit. |
| Tombol Floating di Dock | Dashboard diganti oleh widget dengan window sendiri dan Dock. |
| Semua task milik sebuah note selesai | Vellum menanyakan pengarsipan note tersebut, sesuai **Settings → General → Notes**. |
| Task berulang selesai | Task berikutnya dibuat dan tetap terhubung dengan note yang sama. |
| Vellum dibuka lagi saat sudah berjalan | Window yang ada ditampilkan, bukan dibuat baru. |
| Jam pengingat tiba saat Vellum tertutup | Scheduled task `Vellum Daily Reminder` menjalankan `vellum.exe --reminder`, menampilkan notifikasi, lalu menutupnya kembali. |
| Database tidak dapat dibuka | To-Do, Notes, dan Calendar menampilkan pesan, penyebabnya, dan tombol **Try again**, bukan daftar kosong. Jika filenya rusak, tersedia juga **Put back a copy**. Data dari versi yang lebih baru ditolak tanpa diubah. |

## 4. Data

Lokasi data pada PC pengguna: `%APPDATA%\com.osvaldo.vellum\`.

| Lokasi | Isi |
|---|---|
| `productivity.db` | Seluruh task, note, tag, dan log. Dev build memakai `productivity-dev.db`. |
| `productivity-damaged-<tanggal>.db` | Database rusak yang sudah diganti dengan salinan. Tidak pernah dihapus oleh Vellum. |
| `backups\` | Backup otomatis dalam format JSON. |
| `music\` | Lagu yang diunduh. |
| localStorage milik WebView2 | Setelan, posisi widget, dan draft note. |

### Tabel

| Tabel | Kolom |
|---|---|
| `Categories` | ID, Name (tag, tidak boleh kembar) |
| `Tasks` | ID, Category_ID (tag utama), Title, Deadline_Date, Completion_Date, Status, Position, Reminder_Date, Repeat, Repeat_From (task sebelumnya), Reminded_Date |
| `Task_Tags` | Task_ID, Tag_ID (semua tag, termasuk tag utama) |
| `Notes` | ID, Title, Content (HTML), Position, Archived |
| `Note_Task_Tags` | Note_ID, Task_ID (hubungan note dan task) |
| `Logs` | ID, Timestamp, Action_Type, Detail, Entity_Type, Entity_ID |

Menghapus tag, task, atau note juga menghapus hubungannya melalui `ON DELETE CASCADE`. Kolom baru pada `Tasks` atau `Notes` harus ikut ditambahkan ke `DUMP` di `db.ts` dan ke pemeriksaan di `backup.ts`; tes di `db.test.ts` gagal jika salah satunya terlupa.

## 5. Mengubah dan menguji

Kebutuhan: Node.js, Rust stable, dan Visual Studio Build Tools (C++).

| Keperluan | Perintah |
|---|---|
| Memasang dependency | `npm ci` |
| Menjalankan dev build | `npm run tauri dev` |
| Memeriksa tipe | `npx tsc --noEmit` |
| Menjalankan tes page | `npm test` |
| Menjalankan tes Rust | `cargo test` di dalam `src-tauri` |
| Memeriksa dependency | `npm audit` |
| Membuat installer lokal | `npm run tauri build` |

Urutan kerja untuk setiap perubahan:

1. Tulis tes yang gagal karena perilakunya belum ada.
2. Tulis kodenya, lalu jalankan semua tes dan pemeriksaan tipe.
3. Coba di aplikasi asli dengan salinan tes. Bangun dengan identifier `com.vellum.floattest` dan productName `VellumFloatTest` agar data pengguna tidak tersentuh, lalu jalankan melalui `scripts/hidden.py`.
4. Untuk perubahan tampilan, ikuti `docs/DESIGN.md` dan periksa tema gelap serta terang.
5. Commit perubahan yang kecil dengan pesan yang menjelaskan perilakunya.

## 6. Merilis versi baru

1. Ganti nomor versi di `package.json`, `src-tauri/tauri.conf.json`, dan `src-tauri/Cargo.toml`. Periksa dengan `node scripts/check-version.mjs vX.Y.Z`.
2. Tambahkan bagian **What's New** di `README.md`, lalu pindahkan bagian yang paling lama ke `CHANGELOG.md`.
3. Jalankan `node scripts/licenses.mjs` jika dependency yang ikut di dalam aplikasi berubah.
4. Perbarui panduan ini jika fitur, tabel, atau alurnya berubah, lalu jalankan `python scripts/guide.py`.
5. Catat bug yang diketahui, hal yang belum diperbaiki, dan hal yang belum dites. Rilis dilakukan setelah pemilik proyek menyetujui daftar tersebut.
6. Push `main` beserta tag `vX.Y.Z`. Tag dengan awalan `v` menjalankan workflow **Release** di GitHub, yang mencocokkan tag dengan ketiga nomor versi, menjalankan tes page dan tes Rust, membangun installer, dan membuat draft release.
7. Unduh installer dari draft, cocokkan SHA-256, buat backup data, lalu pasang di atas versi lama dan bandingkan datanya. Uji dua cara: silent, dan dengan mengklik installer seperti pengguna, karena halaman bawaannya dapat menjalankan uninstaller versi lama. `src-tauri/installer.nsh` mengganti halaman itu dengan satu pertanyaan, sehingga Start with Windows, pengingat, dan shortcut tetap ada.
8. Isi judul dan catatan rilis, lalu publish sebagai **Latest**. Vellum di PC pengguna membaca rilis tersebut, sehingga pemberitahuan versi baru muncul dalam satu hari. Nama file installer harus `Vellum_X.Y.Z_x64-setup.exe`, dan filenya tidak boleh diganti setelah dipublikasikan.

Rilis `music-v1` berisi 136 lagu yang diunduh oleh aplikasi. Rilis itu tidak boleh dihapus dan tidak boleh ditandai sebagai Latest.

## 7. Batasan dan pekerjaan berikutnya

### Batasan yang diketahui

- Installer memakai sertifikat self-signed, sehingga Windows dapat menampilkan peringatan.
- Jika proses page crash di mode Floating, Vellum harus ditutup dari tray lalu dibuka lagi.
- To-Do dengan 400 task yang masing-masing memiliki 5 note memerlukan 0,5 sampai 0,8 detik untuk terbuka.
- Jika Vellum ditutup saat pilihan lagu pertama masih terbuka, pilihan mode Floating tidak tersimpan.
- Empat peringatan Dependabot untuk library Rust tetap terbuka. Dua library tidak masuk ke build Windows, satu hanya dipakai saat build, dan satu lagi hanya bermasalah pada sistem dengan `fork`.

### Belum diuji langsung

- Pengingat setelah PC bangun dari sleep.
- Setelan startup yang ditolak oleh Windows.
- Monitor yang dicabut saat mode Floating aktif.

### Perlu keputusan

- Tag yang hanya dimiliki satu task belum membuat note ikut terhubung ke task baru.
- Batas opacity terendah untuk tampilan Glass, karena 50% di atas wallpaper terang sulit dibaca.
