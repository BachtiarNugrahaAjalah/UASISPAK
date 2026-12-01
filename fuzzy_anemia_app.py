"""
==============================================================================
  ANTARMUKA INTERAKTIF CLI — Sistem Pakar Skrining Anemia (WHO 2024)
==============================================================================
Jalankan:
    python fuzzy_anemia_app.py

Fitur:
  • Input jenis kelamin dan empat parameter CBC secara interaktif
  • Tampilan derajat keanggotaan tiap variabel
  • Tampilan aturan aktif beserta alpha-predikat
  • Hasil: Skor Risiko, Status Keparahan, Indikasi Morfologi RBC
  • Peringatan etis: bukan pengganti diagnosis medis
==============================================================================
"""
from __future__ import annotations

import os
import sys
from textwrap import dedent

# Pastikan engine dapat di-import dari direktori yang sama
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fuzzy_anemia_engine import FuzzyAnemiaMamdani, FuzzyResult


def _setup_console() -> None:
    """Siapkan konsol agar karakter Unicode (─ █ μ ✔) & warna ANSI tampil benar.

    Konsol Windows bawaan memakai encoding cp1252 yang tidak mendukung
    karakter tersebut sehingga memicu UnicodeEncodeError.
    """
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    if os.name == "nt":
        os.system("")  # aktifkan dukungan escape-code ANSI di konsol Windows

# ==============================================================================
# UTILITAS TAMPILAN
# ==============================================================================

WIDTH = 70

def _hr(char: str = "─") -> None:
    print(char * WIDTH)

def _header(title: str) -> None:
    _hr("═")
    print(f"  {title}".center(WIDTH))
    _hr("═")

def _section(title: str) -> None:
    _hr("─")
    print(f"  {title}")
    _hr("─")

def _bar(value: float, width: int = 30) -> str:
    """Visualisasi bilah (progress bar) untuk derajat keanggotaan 0–1."""
    filled = round(value * width)
    return "█" * filled + "░" * (width - filled)

def _membership_table(mem: dict) -> None:
    """Cetak tabel derajat keanggotaan semua variabel input."""
    var_labels = {
        "hb":   "Hemoglobin (Hb)",
        "mcv":  "MCV",
        "mch":  "MCH",
        "mchc": "MCHC",
    }
    for var_key, var_name in var_labels.items():
        print(f"\n  ▸ {var_name}")
        for label, mu in mem[var_key].items():
            bar = _bar(mu)
            print(f"      {label:<15} {bar}  μ = {mu:.4f}")

def _rules_table(active_rules: list) -> None:
    """Cetak tabel aturan aktif beserta alpha-predikat."""
    if not active_rules:
        print("  (tidak ada aturan aktif)")
        return
    print(f"  {'Kode':<6} {'Alpha':>7}  {'Konsekuen'}")
    _hr("·")
    for code, alpha, konsekuen in active_rules:
        bar = _bar(alpha, width=20)
        print(f"  {code:<6} {alpha:>7.4f}  [{bar}]  → {konsekuen.upper()}")

def _result_box(result: FuzzyResult) -> None:
    """Tampilkan kotak hasil inferensi dengan warna ANSI (opsional)."""
    score = result.score
    sev   = result.severity

    # Tentukan simbol & warna berdasarkan prediksi
    RESET  = "\033[0m"
    if result.pred_binary == 0:
        COLOR = "\033[92m"   # Hijau
        icon  = "✔  NORMAL"
    elif score < 55:
        COLOR = "\033[93m"   # Kuning
        icon  = "⚠  ANEMIA RINGAN"
    elif score < 80:
        COLOR = "\033[33m"   # Oranye
        icon  = "⚠  ANEMIA SEDANG"
    else:
        COLOR = "\033[91m"   # Merah
        icon  = "✘  ANEMIA BERAT"

    _hr("═")
    print(f"\n  {COLOR}{'HASIL INFERENSI':^{WIDTH - 4}}{RESET}")
    print(f"\n  Skor Risiko   : {COLOR}{score:>7.2f} / 100{RESET}")
    print(f"  Status        : {COLOR}{icon}{RESET}")
    print(f"\n  Keparahan     : {sev}")
    print(f"  Morfologi RBC : {result.morphology}")
    _hr("═")

# ==============================================================================
# INPUT PENGGUNA
# ==============================================================================

def _input_float(prompt: str, lo: float, hi: float) -> float:
    while True:
        try:
            val = float(input(f"  {prompt}: ").replace(",", "."))
            if lo <= val <= hi:
                return val
            print(f"    ⚠  Nilai harus antara {lo} dan {hi}. Coba lagi.")
        except ValueError:
            print("    ⚠  Masukkan angka yang valid (contoh: 12.5).")

def _input_gender() -> str:
    print("\n  Jenis Kelamin:")
    print("    [1] Pria  (≥ 15 tahun)")
    print("    [2] Wanita (≥ 15 tahun, tidak hamil)")
    while True:
        pilihan = input("  Pilih [1/2]: ").strip()
        if pilihan == "1":
            return "male"
        if pilihan == "2":
            return "female"
        print("    ⚠  Masukkan 1 atau 2.")

# ==============================================================================
# PROGRAM UTAMA
# ==============================================================================

def main() -> None:
    os.system("cls" if os.name == "nt" else "clear")

    _header("SISTEM PAKAR SKRINING ANEMIA  •  Fuzzy Mamdani  •  WHO 2024")
    print(dedent("""
      Sistem ini membantu skrining dini tingkat keparahan dan morfologi anemia
      berdasarkan hasil pemeriksaan darah lengkap (CBC) dengan metode Fuzzy
      Logic Mamdani dan ambang batas klinis WHO 2024.

      ⚠  PERINGATAN ETIS: Hasil sistem ini BUKAN pengganti diagnosis medis
         formal. Konsultasikan selalu dengan dokter atau tenaga kesehatan.
    """))

    engine = FuzzyAnemiaMamdani(decision_threshold=28.0)

    sesi = 1
    while True:
        _section(f"SESI #{sesi}  —  Masukkan Data Pasien")

        gender = _input_gender()
        print()

        # Rentang input = batas fisiologis yang masih masuk akal. Nilai di luar
        # domain fuzzy (mis. Hb < 4.0) otomatis dipotong ke batas domain oleh engine.
        hb   = _input_float("Hemoglobin  (Hb)   [1.0 – 25.0 g/dL]",    1.0,  25.0)
        mcv  = _input_float("MCV                [40.0 – 150.0 fL]",   40.0, 150.0)
        mch  = _input_float("MCH                [10.0 – 50.0 pg]",    10.0,  50.0)
        mchc = _input_float("MCHC               [20.0 – 45.0 g/dL]",  20.0,  45.0)

        print("\n  Memproses inferensi Fuzzy Mamdani …")

        result = engine.predict(hb, mcv, mch, mchc, gender)

        # --- Derajat Keanggotaan ---
        _section("FUZZIFIKASI  —  Derajat Keanggotaan Input")
        _membership_table(result.memberships)

        # --- Aturan Aktif ---
        _section("INFERENSI  —  Aturan Aktif (alpha-predikat > 0)")
        _rules_table(result.active_rules)

        # --- Hasil ---
        _result_box(result)

        print(dedent("""
          Keterangan Morfologi:
            • Mikrositik Hipokromik  → MCV rendah + MCH/MCHC rendah
                                       (indikasi def. besi / thalassemia)
            • Mikrositik Normokromik → MCV rendah, MCH/MCHC normal
                                       (indikasi def. besi tahap awal / thal. minor)
            • Normositik Hipokromik  → MCV normal, MCH/MCHC rendah
                                       (indikasi def. besi tahap awal / campuran)
            • Normositik Normokromik → MCV, MCH, MCHC normal, Hb turun
                                       (indikasi penyakit kronis / perdarahan akut)
            • Makrositik             → MCV tinggi
                                       (indikasi def. Vit-B12 / asam folat)
        """))

        lanjut = input("  Periksa pasien berikutnya? [y/n]: ").strip().lower()
        if lanjut not in ("y", "yes", "ya"):
            break
        sesi += 1
        print()

    print("\n  Terima kasih telah menggunakan Sistem Pakar Skrining Anemia.\n")


if __name__ == "__main__":
    _setup_console()
    try:
        main()
    except (KeyboardInterrupt, EOFError):
        print("\n\n  Program dihentikan oleh pengguna.\n")
