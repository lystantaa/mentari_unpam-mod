# Changelog

## [2.6] - 2026-12-21

### Added

- **Pilihan Model Gemini** di tab Setting (`gemini-2.0-flash`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash-lite`, atau custom model).
- **Penyimpanan terisolasi `chrome.storage.local`** dengan bridge aman (`window.location.origin` + allowlist key) dan migrasi otomatis dari `localStorage`.
- **Upgrade Tab Catatan**: daftar seluruh catatan mata kuliah, timestamp pembaruan, editor inline, hapus catatan, serta **Export JSON/Markdown** dan **Import JSON**.
- **Toggle Background Custom** di tab Setting beserta upload gambar lokal (maks 2 MB) dan tombol Reset Default.
- **Peningkatan Gemini Assistant**: tombol **Stop** (`AbortController`), batas riwayat chat (maks 40 pesan), format error yang lebih jelas (`429`, `401/403`, `404`, `5xx`), dan render blok kode (` ``` ` / `` `code` ``).
- **Popup Ekstensi Aktif** (`pages/popup.html`) sebagai shortcut buka/tutup panel, info versi, model aktif, dan tautan cepat ke Mentari & MyUNPAM.
- **Utilitas Bersama** (`src/utils/common.js`) untuk menghindari duplikasi `escapeHtml`, `sanitizeHtml`, `safeUrl`, helper storage, dan konfigurasi model.

### Security & Fixes

- Sanitasi HTML/XSS pada `token.js`, `presensi.js`, `gemini.js`, `discus.js`, `quiz.js`, dan `apiKeyManager.js`.
- Penghapusan seluruh skrip & aset eksternal (`kit.fontawesome.com`, `giphy`, `icons8`, `raw.githubusercontent.com`) diganti inline SVG & aset lokal.
- Pembatasan `pw.js` hanya di `https://my.unpam.ac.id/login`.
- Menghapus `window.getAuthToken()`, raw token logging, duplikasi `copyToClipboard`/`showToast`, serta inline `onclick="toggleSection(...)"`.
- Dukungan format API key Google terbaru (`AQ...` & `AIza...`) dengan header `x-goog-api-key` dan `encodeURIComponent`.
- Mengubah ekstensi `crDroid-logo*.png` menjadi `.jpg` sesuai format JPEG aslinya.
- Memperbaiki trigger GitHub Actions `release.yml` agar hanya berjalan saat push tag (`v*`).

---

## [2.5] - 2025-08-24

### Changed

merapihkan struktur folder proyek agar lebih rapi dan terorganisir.

- Memindahkan file ke dalam folder baru (`src/auth`, `src/content`, `src/background`, `src/features`).
- Menambahkan folder `assets/icons` dan `assets/img` untuk pemisahan aset gambar dan ikon.
- Memindahkan file `popup.html` ke dalam folder `pages`.
- Memperbarui konfigurasi pada `manifest.json` agar sesuai dengan path file baru

### Tujuan

- Meningkatkan keterbacaan kode.
- Mempermudah pemeliharaan proyek.
- Menjaga konsistensi struktur proyek untuk pengembangan jangka panjang.

---
