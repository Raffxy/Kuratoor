<div align="center">

# Kuratoor

**Aplikasi Desktop Penyortiran (*Photo Culling*) & Editing Foto Non-Destruktif Berkecepatan Tinggi**  
Dibangun dengan **Tauri v2**, **Rust**, **React + TypeScript**, dan **WebGL2 (GLSL 300 es)**

[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![Rust](https://img.shields.io/badge/Rust-2024_Edition-DEA584?style=flat-square&logo=rust&logoColor=black)](https://www.rust-lang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![WebGL2](https://img.shields.io/badge/WebGL2-GLSL_300_es-990000?style=flat-square&logo=webgl&logoColor=white)](https://www.khronos.org/webgl/)

</div>

---

**Kuratoor** dirancang untuk fotografer yang membutuhkan alur kerja kurasi ribuan foto sekaligus *color grading* non-destruktif tanpa beban aplikasi berat. Seluruh proses berat—pemindaian folder, pembuatan cache pratinjau, pembacaan EXIF, perhitungan ketajaman/blur, pengelompokan *burst*, hingga ekspor batch paralel—dijalankan secara *native* di **Rust**, sementara pratinjau pengeditan warna dirender secara *real-time* 60fps di GPU menggunakan **WebGL2**.

---

## Preview Antarmuka

<!-- Catatan: Masukkan file tangkapan layar aplikasi Anda ke folder docs/screenshots/ sesuai nama file di bawah ini -->

| Mode Sortir (Cull) & Analisis EXIF/Blur | Mode Grid Virtualisasi & Multi-Select |
| :---: | :---: |
| ![Mode Sortir](docs/screenshots/cull-mode.png) | ![Mode Grid](docs/screenshots/grid-mode.png) |

| Mode Develop v2.0 (WebGL2 60fps, 3D LUT `.cube`, HSL & Crop) |
| :---: |
| ![Mode Develop](docs/screenshots/develop-mode.png) |

---

## Fitur Utama

### 1. Mode Sortir (*Cull*) & Manajemen File Aman
- **Dukungan Folder Lokal & Google Drive for Desktop:** Memindai ribuan foto (`JPG`, `JPEG`, `PNG`, `WEBP`, `BMP`) dengan urutan natural (`IMG_2` sebelum `IMG_10`), opsi *Scan Subfolder*, dan pembacaan hemat *bandwidth* untuk Google Drive mode *Stream* maupun *Mirror*.
- **Staging Queue (Tunda Eksekusi):** Menandai foto ke **Slot 1–5** (folder tujuan dapat dikustomisasi per slot) atau ke **Recycle Bin** tanpa menyentuh file asli di disk sebelum tombol **Terapkan** ditekan, lengkap dengan riwayat **Undo / Redo** (`zundo`).
- **Operasi Disk Aman:** Pemindahan instan (`fs::rename`) dalam partisi yang sama, *fallback* otomatis lintas partisi disertai badge peringatan **Lintas Partisi**, penomoran otomatis anti-timpa (`_1`, `_2`) saat nama file bentrok, serta penghapusan aman ke **Recycle Bin Windows / Trash**.
- **Smart Preview & Auto-Orientasi:** Cache dua tingkat (`280px` untuk thumbnail & `1600px` untuk kanvas) dengan koreksi rotasi EXIF Portrait/Landscape otomatis, *progressive fallback*, pre-fetch terukur berbasis `Semaphore`, dan pemuatan file resolusi penuh (`HD`) otomatis saat zoom `> 1.5x`.
- **Auto-Save Sesi & Pemulihan Sleep / Reload:** Menyimpan draf antrean sortir dan resep edit secara berkala maupun instan sesaat sebelum laptop masuk mode *Sleep*, serta memulihkan folder aktif, posisi foto, mode tampilan, dan konteks GPU WebGL2 secara otomatis saat menyala kembali.

### 2. Mode Bandingkan (*Side-by-Side*) & Mode Grid Massal
- **Mode Bandingkan (`B`):** Menampilkan dua foto berdampingan lengkap dengan tombol **Pin Kiri** (mengunci foto referensi) dan **Sync Zoom & Pan** untuk mengecek perbandingan ekspresi atau fokus di koordinat yang sama persis.
- **Mode Grid Ter-virtualisasi (`G`):** Gulir ribuan foto tetap ringan berkat `@tanstack/react-virtual` (kepadatan 3–8 kolom), mendukung seleksi **Klik-Toggle** tanpa perlu menahan `Ctrl`, **`Shift + Klik`** untuk seleksi rentang, serta **Klik-Tahan Seret (*Marquee / Rubber-Band Selection*)** dengan *auto-scroll* tepi dan *Floating Bulk Action Bar*.

### 3. Analisis Gambar Native 100% Offline (Rust)
- **Info File & Metadata EXIF:** Menampilkan orientasi (`Portrait`, `Landscape`, `Square`), dimensi piksel aktual, ukuran file, merek/model kamera, lensa, baris eksposur ringkas (`focal length • aperture • shutter speed • ISO`), dan waktu pengambilan foto.
- **Histogram RGB / Luma & Deteksi Blur:** Grafik histogram 128-bin dengan peringatan *Shadow Clipping* & *Highlight Clipping* (`> 2%`), ditambah skor ketajaman berbasis **Laplacian Variance** (*Tajam*, *Sedang*, *Terindikasi Blur*) dengan ambang sensitivitas yang bisa dikalibrasi di menu Pengaturan.
- **Burst Grouping Otomatis:** Mengelompokkan foto beruntun menggunakan kombinasi *EXIF Timestamp* + **64-bit Perceptual Difference Hash (`dHash`)**, memberi mahkota emas **Tertajam** pada foto paling fokus di tiap grup, dan menyediakan tombol cepat **"Pilih Semua Kecuali Tertajam"** untuk membersihkan sisa foto burst dalam satu detik.

### 4. Tab Develop v2.0 — Editor Non-Destruktif WebGL2 & Parallel Export
- **10 Tahap Pipeline Warna Identik (WebGL2 GLSL 300 es & Rust Rayon):**
  1. **White Balance:** `Temperature` & `Tint`
  2. **Exposure:** `-3.00` hingga `+3.00 EV`
  3. **Tone Regions:** `Highlights`, `Shadows`, `Whites`, `Blacks` berbasis pembobotan *smoothstep luminance*
  4. **Contrast:** Kurva kontras halus di sekitar titik tengah
  5. **Presence:** `Vibrance` (melindungi saturasi warna kulit/warna jenuh) & `Saturation`
  6. **HSL Color Mixer:** 8 pita warna (*Red*, *Orange*, *Yellow*, *Green*, *Aqua*, *Blue*, *Purple*, *Magenta*) dengan kontrol `Hue`, `Saturation`, dan `Luminance` per warna
  7. **3D LUT (`.cube`):** Import file `.cube` (ukuran 17/33/65), *hardware linear 3D texture sampling* di GPU & *trilinear interpolation* di Rust, lengkap dengan slider `Intensity (0%–100%)`
  8. **Post-Crop Vignette:** Gelap/terang tepi mengikuti bingkai hasil *crop*
  9. **Sharpen:** *3×3 Unsharp Mask*
  10. **Film Grain:** Tekstur *grain* organik berbobot *midtone*
- **Live GPU Histogram & Before/After Split View:** Histogram RGB/Luma yang bergerak *real-time* saat slider digeser, garis pemisah **Before / After** interaktif, serta fitur tahan `\` untuk mengintip foto asli.
- **Interactive Crop & Straighten:** Kotak *crop* dengan grid *Rule of Thirds*, 8 titik *resize handle*, penguncian rasio (`Free`, `Original`, `1:1`, `4:5`, `16:9`, `3:2`), slider **Straighten** (`-45°..+45°` dengan *auto-zoom* otomatis bebas sudut hitam), rotasi 90°, dan *Flip H/V*.
- **Presets & Copy/Paste Resep Edit:** Dilengkapi 4 preset bawaan (*Clean Vivid*, *Cinematic Warm*, *Moody Street*, *B&W Contrast*), penyimpanan preset kustom, serta dialog **Copy / Paste Edit** selektif per kategori ke satu atau banyak foto sekaligus.
- **Parallel Batch Export (`rayon`):** Mengekspor *Foto Aktif*, *Semua Foto Teredit*, atau *Slot 1–5* secara paralel di semua core CPU ke format **JPEG**, **WebP**, atau **PNG**, lengkap dengan opsi *resize* `Lanczos3`, pola penamaan file (`{name}`, `{index}`), dan **Watermark Teks** portabel.

### 5. Tema Dinamis & Pengaturan Lengkap
- Mendukung 4 mode tema instan berbasis CSS Variables: **Dark Netral (`#121212`)**, **OLED Black (`#000000`)**, **Light (`#f5f5f5`)**, dan **Ikuti Sistem OS**.

---

## Pintasan Keyboard (*Keyboard Shortcuts*)

| Pintasan | Konteks | Fungsi |
| :--- | :--- | :--- |
| `←` / `→` | Global | Navigasi ke foto sebelumnya / berikutnya |
| `1` – `5` | Sortir / Grid / Develop | Tandai foto aktif (atau seluruh foto terpilih di Grid) ke Slot 1–5 |
| `X` atau `Delete` | Sortir / Grid / Develop | Tandai foto untuk dibuang ke Recycle Bin |
| `U` atau `Backspace` | Sortir / Grid / Develop | Batalkan tanda sortir pada foto aktif / foto terpilih |
| `D` | Global | Beralih antara tab **Sortir** dan tab **Develop** |
| `G` | Global | Beralih ke / keluar dari **Mode Grid** |
| `B` | Mode Sortir | Toggle **Mode Bandingkan** (*Side-by-Side*) |
| `+` / `-` / `0` | Kanvas Foto | Zoom In / Zoom Out / Reset ke *Fit* |
| `Spasi` | Kanvas Foto | Toggle cepat antara *Fit* (`100%`) dan Zoom `250%` |
| `Ctrl + A` | Mode Grid | Pilih semua foto yang sedang tampil pada filter aktif |
| `Shift + Klik` | Mode Grid | Pilih rentang foto dari foto terakhir ke foto yang diklik |
| `Klik-Tahan + Seret` | Mode Grid | Seleksi kotak *Marquee / Rubber-Band* dengan *auto-scroll* |
| `C` | Tab Develop | Buka / tutup **Mode Crop** interaktif |
| `Enter` | Mode Crop (Develop) | Terapkan *crop* dan keluar dari Mode Crop |
| `\` (Ketuk / Tahan) | Tab Develop | Ketuk: toggle **Split Before/After** • Tahan: intip foto asli sementara |
| `Double-Click` Slider | Tab Develop | Reset nilai slider tersebut kembali ke nilai *default* |
| `Ctrl + Shift + C` | Tab Develop | Buka dialog **Salin Pengaturan Edit** (pilih kategori) |
| `Ctrl + Shift + V` | Tab Develop | Tempel pengaturan edit ke foto aktif atau ke semua foto terpilih |
| `Ctrl + Z` / `Ctrl + Y` | Sortir & Develop | Undo / Redo (terpisah untuk antrean Sortir dan resep Develop) |
| `Ctrl + ,` | Global | Buka modal **Pengaturan** |
| `Escape` | Global | Tutup modal aktif, keluar dari Mode Crop, atau bersihkan seleksi Grid |

---

## Tech Stack & Arsitektur

| Lapisan | Teknologi | Peran Utama |
| :--- | :--- | :--- |
| **Desktop Shell** | Tauri v2 (`protocol-asset`, `plugin-dialog`) | Jembatan IPC aman, akses *filesystem* lokal, windowing ringan berbasis WebView2 |
| **Frontend UI** | React 19, TypeScript 6, Tailwind CSS v4, Vite 8 | Antarmuka responsif multi-tema, virtualisasi daftar ribuan foto (`@tanstack/react-virtual`) |
| **State & History** | Zustand 5 + `zundo` | Manajemen *staging queue*, resep Develop non-destruktif, *temporal Undo/Redo*, persistensi pengaturan |
| **GPU Rendering** | WebGL2 (`#version 300 es`, `TEXTURE_3D`) | Color grading 60fps, sampling 3D LUT `.cube`, *live offscreen FBO histogram*, pemulihan konteks GPU |
| **Backend Native** | Rust (2024 Edition), `tokio`, `rayon` | Pemindaian non-blocking, generator cache paralel berbatas `Semaphore`, *multi-threaded batch export* |
| **Imaging & File Ops** | `image`, `kamadak-exif`, `sha2`, `trash` | Decode/encode JPEG/PNG/WebP, pembacaan EXIF, *Laplacian blur*, *dHash burst*, integrasi Recycle Bin OS |

### Struktur Direktori Utama

```text
kuratoor/
├── src/
│   ├── components/
│   │   ├── develop/         # Workspace WebGL2, Sliders, Presets/LUT, HSL, Crop & Export Modal
│   │   ├── Filmstrip.tsx    # Strip thumbnail virtualisasi horizontal
│   │   ├── GridView.tsx     # Grid virtualisasi + klik-toggle & marquee selection
│   │   ├── HistogramPanel.tsx
│   │   ├── PhotoCanvas.tsx  # Kanvas Sortir + Side-by-Side Sync Zoom & Pin Kiri
│   │   ├── SettingsModal.tsx
│   │   ├── ShortcutSidebar.tsx
│   │   ├── SyncModal.tsx
│   │   └── TopBar.tsx
│   ├── hooks/               # useSortHotkeys & useAutoSave (sleep/reload recovery)
│   ├── lib/                 # Wrapper IPC Tauri (in-memory cache) & DevelopWebGLEngine
│   ├── store/               # useSortStore, useDevelopStore, useSettingsStore (+ Vitest)
│   └── types/               # Kontrak tipe ketat yang sinkron dengan struct Rust
└── src-tauri/
    └── src/commands/
        ├── scan.rs          # Pemindaian foto natural-sort non-blocking
        ├── thumbnail.rs     # Generator cache 280px/1600px + EXIF auto-orientasi
        ├── exif_info.rs     # Pembaca dimensi cepat & metadata kamera/lensa/eksposur
        ├── analysis.rs      # Histogram 128-bin, clipping, & Laplacian sharpness
        ├── burst.rs         # Pengelompokan foto burst (EXIF timestamp + 64-bit dHash)
        ├── batch.rs         # Eksekusi pemindahan anti-timpa & Recycle Bin
        ├── session.rs       # Penyimpanan draf sesi atomik & kalkulasi ukuran cache
        ├── lut.rs           # Parser & manajer file 3D LUT (.cube)
        └── export.rs        # Engine Batch Export paralel Rayon + bitmap watermark
```

---

## Panduan Instalasi & Build

### Prasyarat
1. **Node.js** (v20 LTS atau lebih baru) beserta `npm`
2. **Rust Toolchain** (`rustup`, `rustc`, `cargo`)
3. **Windows:** Microsoft Visual Studio C++ Build Tools & **Microsoft Edge WebView2 Runtime** (sudah bawaan di Windows 10/11 modern)

### Menjalankan Mode Development

```bash
# 1. Clone repositori
git clone https://github.com/Raffxy/Kuratoor.git
cd Kuratoor

# 2. Instal dependensi frontend
npm install

# 3. Jalankan aplikasi desktop Tauri (Vite HMR + Rust backend)
npm run tauri dev
```

### Menjalankan Pengujian (*Unit Tests*)

```bash
# Test store & logika frontend (Vitest)
npm test

# Test backend Rust (pemindaian, anti-overwrite move, Laplacian, dHash, EXIF time)
cd src-tauri
cargo test
```

### Membangun Installer Produksi (`.exe` / `.msi`)

```bash
npm run tauri build
```

Setelah proses kompilasi selesai, file installer siap distribusi berada di:
- **NSIS Setup (`.exe`):** `src-tauri/target/release/bundle/nsis/`
- **Windows Installer (`.msi`):** `src-tauri/target/release/bundle/msi/`

---

## Author & Lisensi

Dibuat oleh **[Raffxy](https://github.com/Raffxy)**.  
Dirilis untuk kebutuhan alur kerja kurasi dan pengeditan fotografi desktop modern.
