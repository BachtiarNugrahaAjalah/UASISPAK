# HemoFuzzy — Sistem Pakar Skrining Anemia

Sistem pakar skrining dini anemia berbasis **Fuzzy Logic Mamdani** dan ambang batas hemoglobin **WHO 2024**.
Inferensi dijalankan oleh `fuzzy_anemia_engine.py` (Python) melalui API **FastAPI**, dengan antarmuka web
(landing page + halaman skrining).

> ⚠ Alat bantu skrining edukatif, **bukan** pengganti diagnosis medis.

## Struktur

```
├── fuzzy_anemia_engine.py   Mesin inferensi Fuzzy Mamdani (Python)
├── fuzzy_anemia_app.py      Aplikasi CLI interaktif
├── fuzzy_anemia_eval.py     Evaluasi dataset via CLI
├── api/main.py              Server FastAPI: /api/* + menyajikan folder website/
├── website/                 Antarmuka web (HTML/CSS/JS)
│   └── assets/js/
│       ├── config.js        Alamat API & opsi fallback
│       └── fuzzy-engine.js  Port JS dari engine (cadangan bila server mati; hasil identik)
├── requirements.txt
└── render.yaml              Konfigurasi deploy Render
```

## Menjalankan di komputer sendiri

```bash
python -m pip install -r requirements.txt
uvicorn api.main:app --reload
```

- Website: http://127.0.0.1:8000
- Dokumentasi API interaktif: http://127.0.0.1:8000/docs

Versi CLI tetap bisa dipakai: `python fuzzy_anemia_app.py` dan `python fuzzy_anemia_eval.py --demo`.

## Endpoint API

| Metode | Path | Fungsi |
|---|---|---|
| GET  | `/api/health`   | Status server & versi Python/NumPy |
| GET  | `/api/config?gender=female` | Parameter fungsi keanggotaan & basis aturan |
| POST | `/api/diagnosa` | Inferensi satu pasien: `{"gender":"female","hb":10.2,"mcv":74,"mch":24,"mchc":30.5}` |
| POST | `/api/evaluasi` | Prediksi + metrik banyak data: `{"rows":[{"gender":1,"hb":10.2,…,"label":1}]}` |

## Deploy ke Render (gratis)

1. Unggah folder proyek ini ke repositori **GitHub** (file `.docx` otomatis diabaikan oleh `.gitignore`).
2. Masuk ke https://render.com, lalu pilih **New → Blueprint** dan hubungkan repositori tersebut.
   Render membaca `render.yaml` dan membuat layanan web `hemofuzzy` secara otomatis.
   (Atau **New → Web Service** dengan Build Command `pip install -r requirements.txt` dan
   Start Command `uvicorn api.main:app --host 0.0.0.0 --port $PORT`.)
3. Tunggu proses build selesai. Website dan API tersedia di satu alamat, misalnya `https://hemofuzzy.onrender.com`.

**Catatan paket gratis Render:** layanan "tidur" setelah ±15 menit tidak dipakai, sehingga akses pertama bisa
butuh ±30–60 detik. Halaman skrining otomatis membangunkan server saat dibuka (indikator di kanan atas). Selama
server belum siap, perhitungan memakai mesin JavaScript cadangan yang hasilnya identik. Tips: buka website
beberapa menit sebelum presentasi.

## Deploy ke Vercel (gratis)

Konfigurasi sudah disiapkan di `vercel.json`: folder `website/` disajikan sebagai situs statis, dan
`api/main.py` dijalankan sebagai *serverless function* Python untuk semua alamat `/api/*`.

**Lewat GitHub:**
1. Unggah proyek ke repositori GitHub.
2. Di https://vercel.com, pilih **Add New → Project**, lalu impor repositori tersebut.
3. Pada **Framework Preset**, pilih **Other**. Biarkan Build Command dan Output Directory apa adanya, karena
   nilainya sudah diambil dari `vercel.json`.
4. Klik **Deploy**. Website tersedia di alamat seperti `https://hemofuzzy.vercel.app`.

**Lewat terminal (tanpa GitHub):**
```bash
npm i -g vercel
vercel          # login, lalu jawab pertanyaan setup (Enter untuk default)
vercel --prod   # rilis ke alamat produksi
```

Setelah deploy, cek `https://<alamat-anda>/api/health`. Hasilnya harus `"engine":"python"`.
Vercel tidak "tidur" seperti Render. Akses pertama setelah lama tidak dipakai hanya butuh beberapa detik.

### Opsi: website & API di tempat terpisah

Misalnya website di GitHub Pages/Netlify dan API di Render:

1. Di `website/assets/js/config.js`, isi `API_BASE: "https://hemofuzzy.onrender.com"`.
2. Di Render, tambahkan environment variable `ALLOWED_ORIGINS` = alamat website
   (misalnya `https://username.github.io`).

Untuk mewajibkan perhitungan selalu oleh server Python (tanpa cadangan JS), set `FALLBACK_LOCAL: false`
di `config.js`.
