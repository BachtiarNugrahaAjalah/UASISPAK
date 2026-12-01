"""
==============================================================================
  API SISTEM PAKAR — Skrining Anemia (Fuzzy Mamdani, WHO 2024)
==============================================================================
Server FastAPI yang menjalankan fuzzy_anemia_engine.py (Python) dan sekaligus
menyajikan website statis di folder ../website.

Jalankan (lokal, dari folder proyek):
    uvicorn api.main:app --reload
lalu buka  http://127.0.0.1:8000        (website)
           http://127.0.0.1:8000/docs   (dokumentasi API interaktif)

Endpoint:
  GET  /api/health      Status server & versi engine
  GET  /api/config      Parameter fungsi keanggotaan (per jenis kelamin)
  POST /api/diagnosa    Inferensi satu pasien
  POST /api/evaluasi    Prediksi + metrik untuk banyak data sekaligus
==============================================================================
"""
from __future__ import annotations

import math
import os
import platform
import sys
import time
from pathlib import Path
from typing import List, Optional, Union

import numpy as np
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from fuzzy_anemia_engine import DOMAIN, FuzzyAnemiaMamdani  # noqa: E402

THRESHOLD = 28.0
ENGINE_VERSION = "1.0.0"
MAX_BATCH = 20_000

engine = FuzzyAnemiaMamdani(decision_threshold=THRESHOLD)

app = FastAPI(
    title="HemoFuzzy API — Sistem Pakar Skrining Anemia",
    description=("Inferensi **Fuzzy Logic Mamdani** untuk skrining anemia berdasarkan ambang batas "
                 "hemoglobin **WHO 2024**. Seluruh perhitungan dijalankan oleh "
                 "`fuzzy_anemia_engine.py`.\n\n"
                 "⚠ Alat bantu skrining edukatif, bukan pengganti diagnosis medis."),
    version=ENGINE_VERSION,
)

# CORS — diperlukan hanya bila website di-host terpisah dari API
# (mis. website di GitHub Pages, API di Render). Atur lewat env ALLOWED_ORIGINS.
_origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type"])

# ==============================================================================
# VALIDASI
# ==============================================================================

INPUT_RANGE = {"hb": (1.0, 25.0), "mcv": (40.0, 150.0), "mch": (10.0, 50.0), "mchc": (20.0, 45.0)}
LABEL = {"hb": "Hemoglobin", "mcv": "MCV", "mch": "MCH", "mchc": "MCHC"}
SATUAN = {"hb": "g/dL", "mcv": "fL", "mch": "pg", "mchc": "g/dL"}

RULE_TEXT = {
    "R1":  "Hb Normal AND MCV Normositik AND MCH Normal",
    "R1b": "Hb Normal",
    "R2":  "Hb Normal AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah)",
    "R3":  "Hb Ringan AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah)",
    "R4":  "Hb Ringan AND MCV Normositik",
    "R5":  "Hb Ringan AND MCV Makrositik",
    "R5b": "Hb Ringan",
    "R6":  "Hb Sedang AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah)",
    "R7":  "Hb Sedang AND MCV Normositik",
    "R8":  "Hb Sedang AND MCV Makrositik",
    "R8b": "Hb Sedang",
    "R9":  "Hb Berat (semua nilai MCV/MCH/MCHC)",
}


class InputError(ValueError):
    def __init__(self, message: str, field: Optional[str] = None):
        super().__init__(message)
        self.field = field


def _fmt(x: float) -> str:
    return f"{x:g}".replace(".", ",")


def parse_gender(value) -> str:
    v = str(value).strip().lower()
    if v in ("male", "pria", "laki-laki", "l", "0", "0.0"):
        return "male"
    if v in ("female", "wanita", "perempuan", "p", "1", "1.0"):
        return "female"
    raise InputError("Jenis kelamin harus Pria (0) atau Wanita (1).", "gender")


def parse_number(var: str, value) -> float:
    if value is None or str(value).strip() == "":
        raise InputError(f"{LABEL[var]} wajib diisi.", var)
    try:
        x = float(str(value).strip().replace(",", "."))
    except ValueError:
        raise InputError(f"{LABEL[var]} harus berupa angka.", var) from None
    if not math.isfinite(x):
        raise InputError(f"{LABEL[var]} harus berupa angka.", var)
    lo, hi = INPUT_RANGE[var]
    if not lo <= x <= hi:
        pesan = (f"{LABEL[var]} = {_fmt(x)} {SATUAN[var]} di luar rentang yang diterima "
                 f"({_fmt(lo)} – {_fmt(hi)} {SATUAN[var]}).")
        if var in ("hb", "mchc") and lo * 10 <= x <= hi * 10:
            pesan += f" Sepertinya nilai ini dalam satuan g/L; bagi dengan 10 (≈ {_fmt(round(x / 10, 1))} g/dL)."
        raise InputError(pesan, var)
    return x


def kategori(score: float) -> str:
    if score < THRESHOLD:
        return "normal"
    if score < 55.0:
        return "ringan"
    if score < 80.0:
        return "sedang"
    return "berat"


def morphology_shape(text: str) -> str:
    """'Mikrositik Hipokromik (Indikasi: …)' → 'Mikrositik Hipokromik'."""
    return text.split(" (")[0].replace(" tanpa penurunan Hb", "")


# ==============================================================================
# MODEL REQUEST
# ==============================================================================

Num = Union[float, str, None]


class DiagnosaIn(BaseModel):
    gender: Union[str, int] = Field(..., description="'female'/'male' (atau 1/0)", examples=["female"])
    hb: Num = Field(None, description="Hemoglobin (g/dL)", examples=[10.2])
    mcv: Num = Field(None, description="Mean Corpuscular Volume (fL)", examples=[74])
    mch: Num = Field(None, description="Mean Corpuscular Hemoglobin (pg)", examples=[24])
    mchc: Num = Field(None, description="Mean Corpuscular Hb Concentration (g/dL)", examples=[30.5])


class BarisIn(BaseModel):
    baris: Optional[int] = Field(None, description="Nomor baris pada file asal (opsional)")
    gender: Union[str, int, float, None] = None
    hb: Num = None
    mcv: Num = None
    mch: Num = None
    mchc: Num = None
    label: Union[int, float, str, None] = Field(None, description="Ground truth 0/1 (opsional)")


class EvaluasiIn(BaseModel):
    rows: List[BarisIn] = Field(..., description=f"Maksimal {MAX_BATCH} baris")


# ==============================================================================
# ENDPOINT
# ==============================================================================

@app.exception_handler(RequestValidationError)
async def _validation_error(_: Request, exc: RequestValidationError):
    return JSONResponse(status_code=400, content={
        "ok": False, "error": "Format permintaan tidak valid.", "detail": exc.errors()[:5]})


@app.exception_handler(InputError)
async def _input_error(_: Request, exc: InputError):
    return JSONResponse(status_code=400, content={"ok": False, "error": str(exc), "field": exc.field})


@app.get("/api/health", tags=["Server"])
def health():
    """Cek apakah server & engine Python aktif."""
    return {"ok": True, "engine": "python", "engine_version": ENGINE_VERSION,
            "python": platform.python_version(), "numpy": np.__version__, "threshold": THRESHOLD}


@app.get("/api/config", tags=["Basis Pengetahuan"])
def config(gender: str = "female"):
    """Parameter kurva trapesium seluruh variabel input & output."""
    g = parse_gender(gender)
    return {"ok": True, "gender": g, "domain": DOMAIN, "input_params": engine.input_params(g),
            "output_params": engine.OUT_PARAMS, "rules": RULE_TEXT, "threshold": THRESHOLD}


@app.post("/api/diagnosa", tags=["Inferensi"])
def diagnosa(data: DiagnosaIn):
    """Inferensi Fuzzy Mamdani untuk satu pasien, lengkap dengan langkah perhitungannya."""
    t0 = time.perf_counter()
    gender = parse_gender(data.gender)
    nilai = {v: parse_number(v, getattr(data, v)) for v in ("hb", "mcv", "mch", "mchc")}

    res = engine.predict(nilai["hb"], nilai["mcv"], nilai["mch"], nilai["mchc"], gender)

    agg = engine.aggregate(res.active_rules)
    step = max(1, (len(engine.z) - 1) // 200)
    curve = [[round(float(z), 3), round(float(m), 5)] for z, m in zip(engine.z[::step], agg[::step])]
    clipped = {v: engine._clip(v, x) for v, x in nilai.items() if engine._clip(v, x) != x}

    return {
        "ok": True,
        "engine": "python",
        "waktu_ms": round((time.perf_counter() - t0) * 1000, 2),
        "input": {"gender": gender, **nilai},
        "clipped": clipped,
        "score": float(res.score),
        "pred_binary": int(res.pred_binary),
        "kategori": kategori(res.score),
        "severity": res.severity,
        "morphology": res.morphology,
        "morphologyShape": morphology_shape(res.morphology),
        "memberships": {v: {k: float(m) for k, m in d.items()} for v, d in res.memberships.items()},
        "active_rules": [{"kode": k, "alpha": float(a), "konsekuen": c, "teks": RULE_TEXT.get(k, "")}
                         for k, a, c in res.active_rules],
        "aggregate": curve,
    }


@app.post("/api/evaluasi", tags=["Inferensi"])
def evaluasi(data: EvaluasiIn):
    """Prediksi banyak data sekaligus. Jika `label` tersedia, dihitung akurasi, precision, recall, F1."""
    if len(data.rows) > MAX_BATCH:
        raise InputError(f"Maksimal {MAX_BATCH} baris per permintaan.")
    t0 = time.perf_counter()
    hasil, dilewati = [], []
    tp = tn = fp = fn = 0

    for i, row in enumerate(data.rows):
        baris = row.baris if row.baris is not None else i + 2
        try:
            gender = parse_gender(row.gender)
            v = {k: parse_number(k, getattr(row, k)) for k in ("hb", "mcv", "mch", "mchc")}
            label = None
            if row.label is not None and str(row.label).strip() != "":
                try:
                    label = int(float(str(row.label).replace(",", ".")))
                except ValueError:
                    label = -1
                if label not in (0, 1):
                    raise InputError("Label Result harus 0 atau 1.")
            res = engine.predict(v["hb"], v["mcv"], v["mch"], v["mchc"], gender)
        except InputError as exc:
            dilewati.append({"baris": baris, "alasan": str(exc)})
            continue

        pred = int(res.pred_binary)
        hasil.append({"baris": baris, "gender": gender, **v, "label": label, "pred": pred,
                      "skor": float(res.score), "kategori": kategori(res.score),
                      "severity": res.severity, "morphology": res.morphology})
        if label is not None:
            if label == 1 and pred == 1: tp += 1
            elif label == 0 and pred == 0: tn += 1
            elif label == 0 and pred == 1: fp += 1
            else: fn += 1

    n = tp + tn + fp + fn
    metrik = None
    if n:
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        metrik = {"TP": tp, "TN": tn, "FP": fp, "FN": fn, "n": n,
                  "akurasi": (tp + tn) / n, "precision": precision, "recall": recall,
                  "f1": 2 * precision * recall / (precision + recall) if precision + recall else 0.0}

    distribusi = {k: 0 for k in ("normal", "ringan", "sedang", "berat")}
    for h in hasil:
        distribusi[h["kategori"]] += 1

    return {"ok": True, "engine": "python", "waktu": round(time.perf_counter() - t0, 4),
            "hasil": hasil, "dilewati": dilewati, "metrik": metrik, "distribusi": distribusi}


# ==============================================================================
# WEBSITE STATIS (didaftarkan terakhir agar tidak menimpa rute /api)
# ==============================================================================
WEBSITE = ROOT / "website"
if WEBSITE.is_dir():
    app.mount("/", StaticFiles(directory=WEBSITE, html=True), name="website")
