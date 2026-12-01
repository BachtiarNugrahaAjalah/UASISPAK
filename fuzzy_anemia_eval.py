"""
==============================================================================
  SKRIP EVALUASI DATASET — Sistem Pakar Fuzzy Mamdani Skrining Anemia
==============================================================================
Mengevaluasi performa sistem pakar terhadap dataset Kaggle Anemia (Rao, 2022).

Kolom CSV yang diperlukan:
  Gender     : 0 = Pria, 1 = Wanita
  Hemoglobin : nilai Hb (g/dL)
  MCH        : nilai MCH (pg)
  MCHC       : nilai MCHC (g/dL)
  MCV        : nilai MCV (fL)
  Result     : ground-truth biner (0 = Normal, 1 = Anemia)

Cara Menjalankan:
  # Evaluasi penuh dengan file CSV Kaggle
  python fuzzy_anemia_eval.py --csv anemia.csv

  # Demo 10 kasus tanpa file CSV
  python fuzzy_anemia_eval.py --demo

  # Simpan prediksi ke file
  python fuzzy_anemia_eval.py --csv anemia.csv --out hasil_prediksi.csv
==============================================================================
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from typing import List

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fuzzy_anemia_engine import FuzzyAnemiaMamdani

# Data demo 10 kasus (berdasarkan studi kasus dokumen rancangan + variasi)
DEMO_DATA = [
    # gender  hb     mcv    mch    mchc   label_gt  deskripsi
    ("female", 10.2,  74.0,  24.0,  30.5,  1, "Anemia Sedang Mikrositik Hipokromik"),
    ("female", 13.0,  85.0,  29.5,  33.5,  0, "Normal Wanita"),
    ("male",   14.5,  90.0,  30.0,  34.0,  0, "Normal Pria"),
    ("female", 11.5,  88.0,  29.0,  33.0,  1, "Anemia Ringan Normositik"),
    ("male",   10.8,  76.0,  23.0,  29.0,  1, "Anemia Sedang Mikrositik"),
    ("female",  6.5,  70.0,  20.0,  28.0,  1, "Anemia Berat"),
    ("male",   12.5,  78.0,  25.0,  31.0,  1, "Borderline Anemia Ringan"),
    ("female", 11.0, 108.0,  32.0,  33.0,  1, "Anemia Ringan Makrositik"),
    ("male",    9.5,  72.0,  22.0,  28.5,  1, "Anemia Sedang Hipokromik"),
    ("female", 12.5,  82.0,  28.5,  33.5,  0, "Normal Wanita Borderline"),
]


# ==============================================================================
# UTILITAS METRIK (tanpa sklearn)
# ==============================================================================

def _confusion_matrix(y_true: List[int], y_pred: List[int]):
    TP = sum(1 for t, p in zip(y_true, y_pred) if t == 1 and p == 1)
    TN = sum(1 for t, p in zip(y_true, y_pred) if t == 0 and p == 0)
    FP = sum(1 for t, p in zip(y_true, y_pred) if t == 0 and p == 1)
    FN = sum(1 for t, p in zip(y_true, y_pred) if t == 1 and p == 0)
    return TP, TN, FP, FN


def _metrics(TP, TN, FP, FN):
    total     = TP + TN + FP + FN
    accuracy  = (TP + TN) / total if total else 0.0
    precision = TP / (TP + FP) if (TP + FP) else 0.0
    recall    = TP / (TP + FN) if (TP + FN) else 0.0
    f1        = (2 * precision * recall / (precision + recall)
                 if (precision + recall) else 0.0)
    return accuracy, precision, recall, f1


def _print_metrics(TP, TN, FP, FN, n_total: int, elapsed: float) -> None:
    accuracy, precision, recall, f1 = _metrics(TP, TN, FP, FN)

    print("\n" + "═" * 65)
    print("  LAPORAN EVALUASI SISTEM PAKAR".center(65))
    print("═" * 65)
    print(f"  Total Sampel     : {n_total:>6}")
    print(f"  Waktu Inferensi  : {elapsed:.2f} detik")
    if elapsed > 0:
        print(f"  Throughput       : {n_total / elapsed:>6.1f} sampel/detik")
    print("─" * 65)
    print(f"\n  CONFUSION MATRIX")
    print(f"  {'':>20}  {'Prediksi Normal':^14}  {'Prediksi Anemia':^14}")
    print(f"  {'Aktual Normal':>20}  {'TN = ' + str(TN):^14}  {'FP = ' + str(FP):^14}")
    print(f"  {'Aktual Anemia':>20}  {'FN = ' + str(FN):^14}  {'TP = ' + str(TP):^14}")
    print("\n  METRIK KINERJA")
    print(f"  Akurasi          : {accuracy * 100:>6.2f} %")
    print(f"  Precision        : {precision * 100:>6.2f} %")
    print(f"  Recall (Sens.)   : {recall * 100:>6.2f} %")
    print(f"  F1-Score         : {f1 * 100:>6.2f} %")
    print("═" * 65)


# ==============================================================================
# EVALUASI
# ==============================================================================

def run_demo(engine: FuzzyAnemiaMamdani) -> None:
    print("\n  MODE DEMO — 10 Kasus Contoh")
    print("─" * 65)
    header = f"  {'#':>2}  {'Gender':<7} {'Hb':>5} {'MCV':>6} {'MCH':>5} {'MCHC':>6}  {'GT':>3}  {'Pred':>4}  {'Skor':>7}  OK?"
    print(header)
    print("─" * 65)

    y_true, y_pred = [], []
    scores = []
    start = time.perf_counter()

    for i, (gender, hb, mcv, mch, mchc, gt, _desc) in enumerate(DEMO_DATA, 1):
        res = engine.predict(hb, mcv, mch, mchc, gender)
        match = "✔" if res.pred_binary == gt else "✘"
        g_label = "Wanita" if gender == "female" else "Pria  "
        print(f"  {i:>2}  {g_label}  {hb:>5.1f} {mcv:>6.1f} {mch:>5.1f} {mchc:>6.1f}  "
              f"{gt:>3}  {res.pred_binary:>4}  {res.score:>7.2f}  {match}")
        y_true.append(gt)
        y_pred.append(res.pred_binary)
        scores.append(res.score)

    elapsed = time.perf_counter() - start
    TP, TN, FP, FN = _confusion_matrix(y_true, y_pred)
    _print_metrics(TP, TN, FP, FN, len(DEMO_DATA), elapsed)


def run_csv(engine: FuzzyAnemiaMamdani, csv_path: str,
            out_path: str | None = None) -> None:
    import csv

    if not os.path.isfile(csv_path):
        print(f"\n  ✘  File tidak ditemukan: {csv_path}")
        print("     Unduh anemia.csv dari Kaggle (Rao, 2022) dan letakkan di folder ini.")
        return

    rows = []
    # utf-8-sig: aman untuk CSV yang disimpan Excel (diawali BOM)
    with open(csv_path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rows.append(row)

    if not rows:
        print("File CSV kosong.")
        return

    # Deteksi nama kolom (fleksibel terhadap kapitalisasi)
    sample = rows[0]
    col_map = {k.lower().strip(): k for k in sample.keys() if k is not None}

    def _get(row, *candidates):
        for c in candidates:
            if c in col_map:
                return row[col_map[c]]
        raise KeyError(f"Kolom tidak ditemukan: {candidates}")

    print(f"\n  Memproses {len(rows)} baris dari '{csv_path}' …")
    # Pastikan semua kolom wajib ada sebelum memproses
    try:
        for cands in (("gender",), ("hemoglobin", "hb"), ("mcv",), ("mch",),
                      ("mchc",), ("result", "label", "target")):
            _get(sample, *cands)
    except KeyError as exc:
        print(f"\n  ✘  {exc.args[0]}")
        print(f"     Kolom yang tersedia: {list(col_map.values())}")
        return

    y_true, y_pred = [], []
    out_rows = []
    skipped = []

    start = time.perf_counter()

    for i, row in enumerate(rows):
        try:
            gender_raw = float(_get(row, "gender"))      # 0 = Pria, 1 = Wanita
            gender = "female" if gender_raw == 1 else "male"
            hb   = float(_get(row, "hemoglobin", "hb"))
            mcv  = float(_get(row, "mcv"))
            mch  = float(_get(row, "mch"))
            mchc = float(_get(row, "mchc"))
            gt   = int(float(_get(row, "result", "label", "target")))
            res = engine.predict(hb, mcv, mch, mchc, gender)
        except (TypeError, ValueError) as exc:
            skipped.append((i + 2, str(exc)))   # +2: header + indeks mulai 1
            continue

        y_true.append(gt)
        y_pred.append(res.pred_binary)

        # Progress setiap 100 baris
        if (i + 1) % 100 == 0 or (i + 1) == len(rows):
            print(f"    … {i + 1}/{len(rows)} diproses", end="\r")

        if out_path:
            out_rows.append({
                **row,
                "pred_binary": res.pred_binary,
                "skor_risiko": f"{res.score:.4f}",
                "severity":    res.severity,
                "morphology":  res.morphology,
            })

    elapsed = time.perf_counter() - start
    print()

    if skipped:
        print(f"\n  ⚠  {len(skipped)} baris dilewati karena data tidak valid:")
        for line_no, msg in skipped[:10]:
            print(f"     - baris {line_no}: {msg}")
        if len(skipped) > 10:
            print(f"     … dan {len(skipped) - 10} baris lainnya")

    if not y_true:
        print("  Tidak ada baris valid untuk dievaluasi.")
        return

    TP, TN, FP, FN = _confusion_matrix(y_true, y_pred)
    _print_metrics(TP, TN, FP, FN, len(y_true), elapsed)

    # Simpan ke CSV output jika diminta
    if out_path and out_rows:
        import csv as csv_mod
        with open(out_path, "w", newline="", encoding="utf-8-sig") as f:  # BOM agar rapi di Excel
            writer = csv_mod.DictWriter(f, fieldnames=out_rows[0].keys())
            writer.writeheader()
            writer.writerows(out_rows)
        print(f"\n  Hasil prediksi disimpan ke: {out_path}")


# ==============================================================================
# ARGPARSE
# ==============================================================================

def _setup_console() -> None:
    """Paksa output UTF-8 agar karakter ─ ✔ ✘ tidak error di konsol Windows."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def main() -> None:
    _setup_console()
    parser = argparse.ArgumentParser(
        description="Evaluasi Sistem Pakar Fuzzy Mamdani Anemia (WHO 2024)"
    )
    parser.add_argument("--csv",  type=str, help="Path file CSV dataset Kaggle")
    parser.add_argument("--out",  type=str, help="Simpan prediksi ke file CSV ini")
    parser.add_argument("--demo", action="store_true", help="Jalankan 10 kasus demo")
    parser.add_argument("--threshold", type=float, default=28.0,
                        help="Ambang batas skor risiko (default: 28.0)")
    args = parser.parse_args()

    engine = FuzzyAnemiaMamdani(decision_threshold=args.threshold)

    if args.demo or not args.csv:
        run_demo(engine)
    if args.csv:
        run_csv(engine, args.csv, args.out)


if __name__ == "__main__":
    main()
