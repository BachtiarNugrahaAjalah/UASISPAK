"""
==============================================================================
  MESIN INFERENSI — Fuzzy Logic Mamdani untuk Skrining Anemia (WHO 2024)
==============================================================================
Modul ini menyediakan:
  • Fungsi keanggotaan trapesium & segitiga
  • Kelas FuzzyAnemiaMamdani (fuzzifikasi, inferensi, agregasi, defuzzifikasi)
  • Pemetaan morfologi sel darah merah (RBC)

Referensi Klinis:
  - WHO (2024). Guideline on Haemoglobin Cutoffs to Define Anaemia.
  - MedlinePlus (2026). RBC Indices.
  - StatPearls / NCBI Bookshelf (2024). CBC with Differential; MCV.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Tuple

import math

import numpy as np

# np.trapz usang (deprecated) sejak NumPy 2.0 dan diganti np.trapezoid.
# Gunakan yang tersedia agar kompatibel dengan NumPy 1.x maupun 2.x.
_trapezoid = getattr(np, "trapezoid", None) or getattr(np, "trapz")

# Domain (semesta pembicaraan) tiap variabel input.
# Nilai di luar domain dipotong (clip) ke batas terdekat sebelum fuzzifikasi,
# sehingga Hb < 4.0 tetap dianggap "Berat" dan MCV > 120 tetap "Makrositik".
DOMAIN: Dict[str, Tuple[float, float]] = {
    "hb":   (4.0, 17.5),
    "mcv":  (55.0, 120.0),
    "mch":  (16.0, 40.0),
    "mchc": (26.0, 40.0),
}

# ==============================================================================
# 1. FUNGSI KEANGGOTAAN DASAR
# ==============================================================================

def trapmf(x: float | np.ndarray,
           a: float, b: float, c: float, d: float) -> float | np.ndarray:
    """Derajat keanggotaan kurva trapesium [a, b, c, d].

    Bentuk:
         __________
        /          \\
       /            \\
    --a---b--------c---d--
    """
    is_scalar = np.isscalar(x)
    arr = np.asarray(x, dtype=float)
    y = np.zeros_like(arr)

    # Sisi naik
    if b > a:
        mask = (arr > a) & (arr < b)
        y[mask] = (arr[mask] - a) / (b - a)
    else:
        y[arr == a] = 1.0

    # Puncak datar
    y[(arr >= b) & (arr <= c)] = 1.0

    # Sisi turun
    if d > c:
        mask = (arr > c) & (arr < d)
        y[mask] = (d - arr[mask]) / (d - c)
    else:
        y[arr == d] = 1.0

    return float(y.item()) if is_scalar else y


def trimf(x: float | np.ndarray,
          a: float, b: float, c: float) -> float | np.ndarray:
    """Derajat keanggotaan kurva segitiga [a, b, c]."""
    return trapmf(x, a, b, b, c)


# ==============================================================================
# 2. TIPE DATA HASIL
# ==============================================================================

@dataclass
class FuzzyResult:
    """Hasil lengkap inferensi Mamdani untuk satu pasien."""
    score: float                                     # Skor Risiko 0–100
    pred_binary: int                                 # 0 = Normal, 1 = Anemia
    severity: str                                    # Label keparahan
    morphology: str                                  # Indikasi morfologi RBC
    active_rules: List[Tuple[str, float, str]]       # (kode, alpha, konsekuen)
    memberships: Dict[str, Dict[str, float]]         # derajat keanggotaan tiap var


# ==============================================================================
# 3. MESIN FUZZY MAMDANI
# ==============================================================================

class FuzzyAnemiaMamdani:
    """Sistem Pakar Fuzzy Logic Mamdani — Skrining Anemia (WHO 2024).

    Parameter
    ----------
    decision_threshold : float
        Ambang batas skor risiko untuk biner anemia. Default 28.0.
    n_points : int
        Resolusi grid defuzzifikasi (lebih tinggi = lebih akurat). Default 501.
    """

    def __init__(self, decision_threshold: float = 28.0, n_points: int = 501) -> None:
        self.decision_threshold = decision_threshold
        self.z = np.linspace(0.0, 100.0, n_points)

        # --- Fungsi keanggotaan OUTPUT (domain skor 0–100) ---
        # Segitiga [a, b, c] ditulis sebagai trapesium [a, b, b, c].
        self.OUT_PARAMS: Dict[str, Tuple] = {
            "normal": (0.0,  0.0,  15.0, 30.0),
            "ringan": (20.0, 40.0, 40.0, 60.0),
            "sedang": (50.0, 70.0, 70.0, 85.0),
            "berat":  (75.0, 88.0, 100.0, 100.0),
        }
        self._out = {k: trapmf(self.z, *v) for k, v in self.OUT_PARAMS.items()}

    # ------------------------------------------------------------------
    # 3.1 Parameter fungsi keanggotaan INPUT
    # ------------------------------------------------------------------

    @staticmethod
    def _hb_params(gender: str) -> Dict[str, Tuple]:
        """Kurva Hb (g/dL) berdasarkan WHO 2024 — dewasa ≥15 tahun."""
        if gender == "male":
            return {
                "berat":  (4.0, 4.0,  7.0,  8.5),
                "sedang": (7.5, 8.5, 10.5, 11.3),
                "ringan": (10.7, 11.3, 12.6, 13.3),
                "normal": (12.7, 13.3, 17.5, 17.5),
            }
        # Wanita ≥15 tahun (tidak hamil)
        return {
            "berat":  (4.0, 4.0,  7.0,  8.5),
            "sedang": (7.5, 8.5, 10.5, 11.3),
            "ringan": (10.7, 11.2, 11.8, 12.3),
            "normal": (11.7, 12.3, 17.5, 17.5),
        }

    # Kurva MCV (fL) — NCBI StatPearls 2024
    _MCV_PARAMS: Dict[str, Tuple] = {
        "mikrositik":  (55.0, 55.0, 76.0, 82.0),
        "normositik":  (78.0, 82.0, 98.0, 102.0),
        "makrositik":  (98.0, 102.0, 120.0, 120.0),
    }

    # Kurva MCH (pg) — MedlinePlus 2026
    _MCH_PARAMS: Dict[str, Tuple] = {
        "rendah":  (16.0, 16.0, 25.0, 28.0),
        "normal":  (26.0, 28.0, 32.0, 34.0),
        "tinggi":  (32.0, 34.0, 40.0, 40.0),
    }

    # Kurva MCHC (g/dL) — MedlinePlus 2026
    _MCHC_PARAMS: Dict[str, Tuple] = {
        "rendah":  (26.0, 26.0, 30.5, 32.5),
        "normal":  (31.5, 32.5, 35.5, 36.5),
        "tinggi":  (35.5, 36.5, 40.0, 40.0),
    }

    # ------------------------------------------------------------------
    # 3.2 Fuzzifikasi
    # ------------------------------------------------------------------

    @staticmethod
    def _clip(var: str, value: float) -> float:
        """Potong nilai ke dalam domain variabel (lihat DOMAIN)."""
        lo, hi = DOMAIN[var]
        return min(max(float(value), lo), hi)

    def _fuzzify(self, hb: float, mcv: float, mch: float,
                 mchc: float, gender: str) -> Dict[str, Dict[str, float]]:
        """Hitung derajat keanggotaan semua variabel input."""
        hb   = self._clip("hb", hb)
        mcv  = self._clip("mcv", mcv)
        mch  = self._clip("mch", mch)
        mchc = self._clip("mchc", mchc)

        hb_p = self._hb_params(gender)
        mem: Dict[str, Dict[str, float]] = {}

        # Hemoglobin
        mem["hb"] = {k: trapmf(hb, *v) for k, v in hb_p.items()}

        # MCV
        mem["mcv"] = {k: trapmf(mcv, *v) for k, v in self._MCV_PARAMS.items()}

        # MCH
        mem["mch"] = {k: trapmf(mch, *v) for k, v in self._MCH_PARAMS.items()}

        # MCHC
        mem["mchc"] = {k: trapmf(mchc, *v) for k, v in self._MCHC_PARAMS.items()}

        return mem

    # ------------------------------------------------------------------
    # 3.3 Evaluasi Aturan (Basis Pengetahuan)
    # ------------------------------------------------------------------

    @staticmethod
    def _eval_rules(mem: Dict[str, Dict[str, float]]) -> List[Tuple[str, float, str]]:
        """Evaluasi 12 aturan IF-THEN, kembalikan daftar (kode, alpha, konsekuen)."""
        hb   = mem["hb"]
        mcv  = mem["mcv"]
        mch  = mem["mch"]
        mchc = mem["mchc"]

        # Fungsi pembantu singkat
        OR  = max
        AND = min

        rules: List[Tuple[str, float, str]] = []

        # R1: Hb Normal AND MCV Normositik AND MCH Normal → Normal
        alpha = AND(hb["normal"], mcv["normositik"], mch["normal"])
        if alpha > 0:
            rules.append(("R1", alpha, "normal"))

        # R1b: Hb Normal (bobot 0.75) → Normal (fallback)
        alpha = hb["normal"] * 0.75
        if alpha > 0:
            rules.append(("R1b", alpha, "normal"))

        # R2: Hb Normal AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah) *bobot 0.45*
        alpha = AND(hb["normal"], mcv["mikrositik"],
                    OR(mch["rendah"], mchc["rendah"])) * 0.45
        if alpha > 0:
            rules.append(("R2", alpha, "ringan"))

        # R3: Hb Ringan AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah) → Anemia Ringan
        alpha = AND(hb["ringan"], mcv["mikrositik"],
                    OR(mch["rendah"], mchc["rendah"]))
        if alpha > 0:
            rules.append(("R3", alpha, "ringan"))

        # R4: Hb Ringan AND MCV Normositik → Anemia Ringan
        alpha = AND(hb["ringan"], mcv["normositik"])
        if alpha > 0:
            rules.append(("R4", alpha, "ringan"))

        # R5: Hb Ringan AND MCV Makrositik → Anemia Ringan
        alpha = AND(hb["ringan"], mcv["makrositik"])
        if alpha > 0:
            rules.append(("R5", alpha, "ringan"))

        # R5b: Hb Ringan (bobot 0.85) → Anemia Ringan (fallback)
        alpha = hb["ringan"] * 0.85
        if alpha > 0:
            rules.append(("R5b", alpha, "ringan"))

        # R6: Hb Sedang AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah) → Anemia Sedang
        alpha = AND(hb["sedang"], mcv["mikrositik"],
                    OR(mch["rendah"], mchc["rendah"]))
        if alpha > 0:
            rules.append(("R6", alpha, "sedang"))

        # R7: Hb Sedang AND MCV Normositik → Anemia Sedang
        alpha = AND(hb["sedang"], mcv["normositik"])
        if alpha > 0:
            rules.append(("R7", alpha, "sedang"))

        # R8: Hb Sedang AND MCV Makrositik → Anemia Sedang
        alpha = AND(hb["sedang"], mcv["makrositik"])
        if alpha > 0:
            rules.append(("R8", alpha, "sedang"))

        # R8b: Hb Sedang (bobot 0.85) → Anemia Sedang (fallback)
        alpha = hb["sedang"] * 0.85
        if alpha > 0:
            rules.append(("R8b", alpha, "sedang"))

        # R9: Hb Berat (semua MCV/MCH/MCHC) → Anemia Berat
        alpha = hb["berat"]
        if alpha > 0:
            rules.append(("R9", alpha, "berat"))

        return rules

    # ------------------------------------------------------------------
    # 3.4 Agregasi + Defuzzifikasi Centroid
    # ------------------------------------------------------------------

    def aggregate(self, rules: List[Tuple[str, float, str]]) -> np.ndarray:
        """Implikasi MIN + Agregasi MAX → kurva output gabungan pada grid self.z."""
        aggregated = np.zeros_like(self.z)

        for _, alpha, konsekuen in rules:
            # Pemotongan (implication MIN): potong kurva output pada alpha
            cut = np.minimum(alpha, self._out[konsekuen])
            # Agregasi MAX
            aggregated = np.maximum(aggregated, cut)

        return aggregated

    def _aggregate_and_defuzz(self, rules: List[Tuple[str, float, str]]) -> float:
        """Agregasi MAX + Defuzzifikasi Centroid (Center of Gravity)."""
        aggregated = self.aggregate(rules)

        total_area = _trapezoid(aggregated, self.z)
        if total_area == 0.0:
            return 0.0

        centroid = _trapezoid(aggregated * self.z, self.z) / total_area
        return float(centroid)

    # ------------------------------------------------------------------
    # 3.5 Pemetaan Morfologi RBC
    # ------------------------------------------------------------------

    @staticmethod
    def _morphology(mem: Dict[str, Dict[str, float]], anemic: bool) -> str:
        """Tentukan indikasi morfologi sel darah merah dari indeks eritrosit.

        Bentuk sel ditentukan dari MCV (ukuran) dan MCH/MCHC (warna).
        Indikasi penyebab hanya disebutkan bila Hb menunjukkan anemia;
        bila Hb normal, kelainan indeks ditandai sebagai hal yang perlu dipantau.
        """
        mcv  = mem["mcv"]
        mch  = mem["mch"]
        mchc = mem["mchc"]

        is_micro  = mcv["mikrositik"] >= 0.5
        is_macro  = mcv["makrositik"] >= 0.5
        is_hypo   = (mch["rendah"] >= 0.5) or (mchc["rendah"] >= 0.5)

        if is_micro and is_hypo:
            bentuk, indikasi = "Mikrositik Hipokromik", "Def. Besi / Thalassemia"
        elif is_micro:
            bentuk, indikasi = ("Mikrositik Normokromik",
                                "Def. Besi Tahap Awal / Thalassemia Minor")
        elif is_macro:
            bentuk, indikasi = "Makrositik", "Def. Vit-B12 / As. Folat"
        elif is_hypo:
            bentuk, indikasi = ("Normositik Hipokromik",
                                "Def. Besi Tahap Awal / Anemia Campuran")
        else:
            bentuk, indikasi = ("Normositik Normokromik",
                                "Anemia Penyakit Kronis / Perdarahan Akut")

        if anemic:
            return f"{bentuk} (Indikasi: {indikasi})"
        if bentuk == "Normositik Normokromik":
            return "Normositik Normokromik (Indeks eritrosit dalam batas normal)"
        return f"{bentuk} tanpa penurunan Hb (Perlu dipantau: {indikasi})"

    # ------------------------------------------------------------------
    # 3.6 Pemetaan Skor → Label Keparahan
    # ------------------------------------------------------------------

    def _severity_label(self, score: float) -> str:
        # Batas Normal mengikuti decision_threshold agar label keparahan
        # selalu konsisten dengan prediksi biner.
        if score < self.decision_threshold:
            return "Normal (Tidak Terindikasi Anemia)"
        if score < 55.0:
            return "Anemia Ringan — Evaluasi pola makan / pemeriksaan lanjutan"
        if score < 80.0:
            return "Anemia Sedang — Disarankan konsultasi dokter"
        return "Anemia Berat — Prioritas rujukan medis segera"

    # ------------------------------------------------------------------
    # 3.7 Antarmuka Publik
    # ------------------------------------------------------------------

    def input_params(self, gender: str) -> Dict[str, Dict[str, Tuple]]:
        """Parameter kurva trapesium semua variabel input (untuk visualisasi)."""
        return {
            "hb":   self._hb_params(gender),
            "mcv":  dict(self._MCV_PARAMS),
            "mch":  dict(self._MCH_PARAMS),
            "mchc": dict(self._MCHC_PARAMS),
        }

    def predict(self, hb: float, mcv: float, mch: float,
                mchc: float, gender: str = "female") -> FuzzyResult:
        """Jalankan inferensi lengkap untuk satu pasien.

        Parameter
        ----------
        hb     : Hemoglobin (g/dL)
        mcv    : Mean Corpuscular Volume (fL)
        mch    : Mean Corpuscular Hemoglobin (pg)
        mchc   : Mean Corpuscular Hemoglobin Concentration (g/dL)
        gender : "male" atau "female"

        Kembalikan
        ----------
        FuzzyResult dengan skor, label, morfologi, dan detail aturan aktif.
        """
        gender = gender.strip().lower()
        if gender not in ("male", "female"):
            raise ValueError("gender harus 'male' atau 'female'")
        for nama, nilai in (("hb", hb), ("mcv", mcv), ("mch", mch), ("mchc", mchc)):
            if nilai is None or not math.isfinite(float(nilai)):
                raise ValueError(f"Nilai {nama} tidak valid: {nilai!r}")

        mem          = self._fuzzify(hb, mcv, mch, mchc, gender)
        active_rules = self._eval_rules(mem)
        score        = self._aggregate_and_defuzz(active_rules)
        pred_binary  = int(score >= self.decision_threshold)
        severity     = self._severity_label(score)
        morphology   = self._morphology(mem, anemic=bool(pred_binary))

        return FuzzyResult(
            score=round(score, 4),
            pred_binary=pred_binary,
            severity=severity,
            morphology=morphology,
            active_rules=active_rules,
            memberships=mem,
        )
