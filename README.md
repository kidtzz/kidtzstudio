# KidtzStudio

Aplikasi web lokal berbasis **FastAPI** untuk otomasi pembuatan konten **Clippers** (YouTube Clips & Live Clipper) dan **Affiliate** (Shopee Content → Threads, Instagram, Facebook Page).

## Fitur Utama

### 1. Clippers
- **Dashboard:** Monitoring channel YouTube target, status akun terhubung (YouTube & TikTok), serta analitik video.
- **YouTube Clips:** Potong klip vertikal (9:16) otomatis dari video YouTube menggunakan AI + subtitle per kata.
- **Live Clippers:** Deteksi momen terbaik dari YouTube Live stream dengan filter skor hook minimal `7/10` dan subtitle Whisper.
- **Auto Schedule & Riwayat:** Penjadwalan otomatis dan manajemen riwayat job Clippers.

### 2. Affiliate (`shoope_content`)
- **Dashboard:** Monitoring akun **Instagram**, **Facebook Page** (termasuk sync Page baru & CRUD Edit/Hapus postingan), dan **Threads**, plus tombol **Login Shopee (Browser)**.
- **Content:**
  - Terintegrasi dengan **Google Sheets** (menampilkan produk berstatus `new`, info harga/komisi/terjual/toko, serta **Import CSV**).
  - Ambil foto HD & video produk Shopee tanpa deteksi bot via **Tampermonkey** (`POST /api/affiliate/shopee/ingest`).
  - Generate caption AI bergaya hook + rekomendasi Community/Topic tag.
  - **Slide Hook (4:5):** Buat slide pembuka `1080x1350` dari foto produk asli dengan teks hook yang bisa diedit dan 4 preset gaya.
  - Upload langsung ke **Threads** (auto-reply link di komentar pertama + auto-update Google Sheets), **Facebook Page** (auto-comment link di komentar pertama), dan **Instagram** (Reels/Carousel).
- **History:** Riwayat job Affiliate lengkap dengan ukuran penyimpanan dan hapus job.

## Menjalankan Aplikasi

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

Buka browser ke `http://127.0.0.1:8000`.

## Struktur Direktori

```
kidtzstudio/
├── app.py                  # Backend FastAPI & API endpoints
├── core/                   # Uploader (YT, TikTok, Threads, IG, FB), LLM, FFmpeg, Slide Hook
├── modules/
│   ├── youtube_clips/      # Modul klip YouTube
│   ├── live_clipper/       # Modul klip YouTube Live
│   └── shoope_content/     # Modul konten Shopee Affiliate
├── static/
│   ├── index.html          # UI utama (Tab Clippers & Affiliate)
│   ├── app.js              # Core & Clippers frontend
│   └── js/affiliate.js     # Affiliate frontend
├── credentials/            # Token & konfigurasi lokal (diabaikan .gitignore)
└── assets/                 # Aset & avatar 2D
```
