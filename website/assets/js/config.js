/* ==========================================================================
   Konfigurasi koneksi ke server Python (FastAPI)
   ========================================================================== */
window.HEMOFUZZY_CONFIG = {
  // Alamat server API.
  //   ""  → server yang sama dengan website (deploy satu layanan di Render / lokal uvicorn)
  //   "https://nama-app.onrender.com" → bila website di-host terpisah (mis. GitHub Pages)
  API_BASE: "",

  // Jika server tidak bisa dihubungi, hitung dengan mesin JavaScript lokal
  // (hasilnya identik dengan Python). Set false untuk mewajibkan server Python.
  FALLBACK_LOCAL: true,

  // Batas waktu permintaan (ms). Layanan gratis Render bisa butuh ±50 detik
  // untuk "bangun" setelah lama tidak dipakai.
  TIMEOUT_MS: 70000,
};
