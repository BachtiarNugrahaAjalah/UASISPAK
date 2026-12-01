/* ==========================================================================
   MESIN INFERENSI — Fuzzy Logic Mamdani untuk Skrining Anemia (WHO 2024)
   --------------------------------------------------------------------------
   Port JavaScript dari fuzzy_anemia_engine.py. Logika, parameter kurva,
   aturan, dan teks keluaran dibuat identik dengan versi Python, sehingga
   hasil web = hasil CLI. (Diverifikasi dengan uji paritas ribuan data acak.)

   Dapat dipakai di browser (window.FuzzyAnemia) maupun Node.js (require).
   ========================================================================== */
(function (root) {
  "use strict";

  /* ---------------- 1. Domain & fungsi keanggotaan dasar ---------------- */

  // Nilai di luar domain dipotong (clip) ke batas terdekat sebelum fuzzifikasi.
  const DOMAIN = {
    hb:   [4.0, 17.5],
    mcv:  [55.0, 120.0],
    mch:  [16.0, 40.0],
    mchc: [26.0, 40.0],
  };

  /** Derajat keanggotaan kurva trapesium [a, b, c, d]. */
  function trapmf(x, a, b, c, d) {
    let y = 0;
    // Sisi naik
    if (b > a) { if (x > a && x < b) y = (x - a) / (b - a); }
    else if (x === a) y = 1;
    // Puncak datar
    if (x >= b && x <= c) y = 1;
    // Sisi turun
    if (d > c) { if (x > c && x < d) y = (d - x) / (d - c); }
    else if (x === d) y = 1;
    return y;
  }

  /** Derajat keanggotaan kurva segitiga [a, b, c]. */
  const trimf = (x, a, b, c) => trapmf(x, a, b, b, c);

  /* ---------------- 2. Parameter fungsi keanggotaan ---------------- */

  /** Kurva Hb (g/dL) berdasarkan WHO 2024 — dewasa ≥ 15 tahun. */
  function hbParams(gender) {
    if (gender === "male") {
      return {
        berat:  [4.0, 4.0, 7.0, 8.5],
        sedang: [7.5, 8.5, 10.5, 11.3],
        ringan: [10.7, 11.3, 12.6, 13.3],
        normal: [12.7, 13.3, 17.5, 17.5],
      };
    }
    // Wanita ≥ 15 tahun (tidak hamil)
    return {
      berat:  [4.0, 4.0, 7.0, 8.5],
      sedang: [7.5, 8.5, 10.5, 11.3],
      ringan: [10.7, 11.2, 11.8, 12.3],
      normal: [11.7, 12.3, 17.5, 17.5],
    };
  }

  // MCV (fL) — NCBI StatPearls 2024
  const MCV_PARAMS = {
    mikrositik: [55.0, 55.0, 76.0, 82.0],
    normositik: [78.0, 82.0, 98.0, 102.0],
    makrositik: [98.0, 102.0, 120.0, 120.0],
  };
  // MCH (pg) — MedlinePlus 2026
  const MCH_PARAMS = {
    rendah: [16.0, 16.0, 25.0, 28.0],
    normal: [26.0, 28.0, 32.0, 34.0],
    tinggi: [32.0, 34.0, 40.0, 40.0],
  };
  // MCHC (g/dL) — MedlinePlus 2026
  const MCHC_PARAMS = {
    rendah: [26.0, 26.0, 30.5, 32.5],
    normal: [31.5, 32.5, 35.5, 36.5],
    tinggi: [35.5, 36.5, 40.0, 40.0],
  };
  // Output Skor Risiko 0–100 (segitiga [a,b,c] ditulis [a,b,b,c])
  const OUT_PARAMS = {
    normal: [0.0, 0.0, 15.0, 30.0],
    ringan: [20.0, 40.0, 40.0, 60.0],
    sedang: [50.0, 70.0, 70.0, 85.0],
    berat:  [75.0, 88.0, 100.0, 100.0],
  };

  // Basis aturan (untuk ditampilkan; evaluasinya ada di evalRules)
  const RULES = [
    { kode: "R1",  teks: "Hb Normal AND MCV Normositik AND MCH Normal", konsekuen: "normal", bobot: 1 },
    { kode: "R1b", teks: "Hb Normal", konsekuen: "normal", bobot: 0.75 },
    { kode: "R2",  teks: "Hb Normal AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah)", konsekuen: "ringan", bobot: 0.45 },
    { kode: "R3",  teks: "Hb Ringan AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah)", konsekuen: "ringan", bobot: 1 },
    { kode: "R4",  teks: "Hb Ringan AND MCV Normositik", konsekuen: "ringan", bobot: 1 },
    { kode: "R5",  teks: "Hb Ringan AND MCV Makrositik", konsekuen: "ringan", bobot: 1 },
    { kode: "R5b", teks: "Hb Ringan", konsekuen: "ringan", bobot: 0.85 },
    { kode: "R6",  teks: "Hb Sedang AND MCV Mikrositik AND (MCH Rendah OR MCHC Rendah)", konsekuen: "sedang", bobot: 1 },
    { kode: "R7",  teks: "Hb Sedang AND MCV Normositik", konsekuen: "sedang", bobot: 1 },
    { kode: "R8",  teks: "Hb Sedang AND MCV Makrositik", konsekuen: "sedang", bobot: 1 },
    { kode: "R8b", teks: "Hb Sedang", konsekuen: "sedang", bobot: 0.85 },
    { kode: "R9",  teks: "Hb Berat (semua nilai MCV/MCH/MCHC)", konsekuen: "berat", bobot: 1 },
  ];
  const RULE_TEXT = Object.fromEntries(RULES.map((r) => [r.kode, r.teks]));

  /* ---------------- 3. Mesin Mamdani ---------------- */

  function createEngine(opts = {}) {
    const threshold = opts.threshold ?? 28.0;
    const nPoints = opts.nPoints ?? 501;

    // Grid output = np.linspace(0, 100, nPoints)
    const z = Array.from({ length: nPoints }, (_, i) => (100 * i) / (nPoints - 1));
    const outCurves = {};
    for (const [k, p] of Object.entries(OUT_PARAMS)) outCurves[k] = z.map((v) => trapmf(v, ...p));

    const clip = (v, x) => Math.min(Math.max(Number(x), DOMAIN[v][0]), DOMAIN[v][1]);

    function inputParams(gender) {
      return { hb: hbParams(gender), mcv: MCV_PARAMS, mch: MCH_PARAMS, mchc: MCHC_PARAMS };
    }

    function fuzzify(hb, mcv, mch, mchc, gender) {
      const P = inputParams(gender);
      const vals = { hb: clip("hb", hb), mcv: clip("mcv", mcv), mch: clip("mch", mch), mchc: clip("mchc", mchc) };
      const mem = {};
      for (const v of Object.keys(P)) {
        mem[v] = {};
        for (const [k, p] of Object.entries(P[v])) mem[v][k] = trapmf(vals[v], ...p);
      }
      return mem;
    }

    function evalRules(mem) {
      const { hb, mcv, mch, mchc } = mem;
      const AND = Math.min, OR = Math.max;
      const out = [];
      const add = (kode, alpha, kons) => { if (alpha > 0) out.push([kode, alpha, kons]); };

      add("R1",  AND(hb.normal, mcv.normositik, mch.normal), "normal");
      add("R1b", hb.normal * 0.75, "normal");
      add("R2",  AND(hb.normal, mcv.mikrositik, OR(mch.rendah, mchc.rendah)) * 0.45, "ringan");
      add("R3",  AND(hb.ringan, mcv.mikrositik, OR(mch.rendah, mchc.rendah)), "ringan");
      add("R4",  AND(hb.ringan, mcv.normositik), "ringan");
      add("R5",  AND(hb.ringan, mcv.makrositik), "ringan");
      add("R5b", hb.ringan * 0.85, "ringan");
      add("R6",  AND(hb.sedang, mcv.mikrositik, OR(mch.rendah, mchc.rendah)), "sedang");
      add("R7",  AND(hb.sedang, mcv.normositik), "sedang");
      add("R8",  AND(hb.sedang, mcv.makrositik), "sedang");
      add("R8b", hb.sedang * 0.85, "sedang");
      add("R9",  hb.berat, "berat");
      return out;
    }

    /** Implikasi MIN + agregasi MAX → kurva output gabungan pada grid z. */
    function aggregate(rules) {
      const agg = new Array(z.length).fill(0);
      for (const [, alpha, kons] of rules) {
        const curve = outCurves[kons];
        for (let i = 0; i < z.length; i++) {
          const cut = Math.min(alpha, curve[i]);
          if (cut > agg[i]) agg[i] = cut;
        }
      }
      return agg;
    }

    const trapezoid = (y) => {
      let s = 0;
      for (let i = 1; i < z.length; i++) s += (z[i] - z[i - 1]) * (y[i] + y[i - 1]) / 2;
      return s;
    };

    /** Defuzzifikasi centroid (center of gravity). */
    function centroid(agg) {
      const area = trapezoid(agg);
      if (area === 0) return 0;
      return trapezoid(agg.map((m, i) => m * z[i])) / area;
    }

    function morphology(mem, anemic) {
      const isMicro = mem.mcv.mikrositik >= 0.5;
      const isMacro = mem.mcv.makrositik >= 0.5;
      const isHypo = mem.mch.rendah >= 0.5 || mem.mchc.rendah >= 0.5;
      let bentuk, indikasi;
      if (isMicro && isHypo) [bentuk, indikasi] = ["Mikrositik Hipokromik", "Def. Besi / Thalassemia"];
      else if (isMicro) [bentuk, indikasi] = ["Mikrositik Normokromik", "Def. Besi Tahap Awal / Thalassemia Minor"];
      else if (isMacro) [bentuk, indikasi] = ["Makrositik", "Def. Vit-B12 / As. Folat"];
      else if (isHypo) [bentuk, indikasi] = ["Normositik Hipokromik", "Def. Besi Tahap Awal / Anemia Campuran"];
      else [bentuk, indikasi] = ["Normositik Normokromik", "Anemia Penyakit Kronis / Perdarahan Akut"];

      if (anemic) return { bentuk, teks: `${bentuk} (Indikasi: ${indikasi})`, indikasi };
      if (bentuk === "Normositik Normokromik") {
        return { bentuk, teks: "Normositik Normokromik (Indeks eritrosit dalam batas normal)", indikasi: null };
      }
      return { bentuk, teks: `${bentuk} tanpa penurunan Hb (Perlu dipantau: ${indikasi})`, indikasi };
    }

    function severity(score) {
      if (score < threshold) return "Normal (Tidak Terindikasi Anemia)";
      if (score < 55.0) return "Anemia Ringan — Evaluasi pola makan / pemeriksaan lanjutan";
      if (score < 80.0) return "Anemia Sedang — Disarankan konsultasi dokter";
      return "Anemia Berat — Prioritas rujukan medis segera";
    }

    function kategori(score) {
      if (score < threshold) return "normal";
      if (score < 55.0) return "ringan";
      if (score < 80.0) return "sedang";
      return "berat";
    }

    /**
     * Inferensi lengkap untuk satu pasien.
     * @returns {{score, pred_binary, kategori, severity, morphology, morphologyShape,
     *            active_rules, memberships, aggregate, clipped}}
     */
    function predict(hb, mcv, mch, mchc, gender = "female") {
      gender = String(gender).trim().toLowerCase();
      if (gender !== "male" && gender !== "female") throw new Error("gender harus 'male' atau 'female'");
      const raw = { hb, mcv, mch, mchc };
      for (const [k, v] of Object.entries(raw)) {
        if (v === null || v === undefined || v === "" || !Number.isFinite(Number(v))) {
          throw new Error(`Nilai ${k} tidak valid: ${v}`);
        }
      }
      const mem = fuzzify(hb, mcv, mch, mchc, gender);
      const rules = evalRules(mem);
      const agg = aggregate(rules);
      const score = centroid(agg);
      const pred = score >= threshold ? 1 : 0;
      const morph = morphology(mem, pred === 1);
      const clipped = {};
      for (const [k, v] of Object.entries(raw)) {
        const c = clip(k, v);
        if (c !== Number(v)) clipped[k] = c;
      }
      return {
        score: Math.round(score * 1e4) / 1e4,
        pred_binary: pred,
        kategori: kategori(score),
        severity: severity(score),
        morphology: morph.teks,
        morphologyShape: morph.bentuk,
        active_rules: rules.map(([kode, alpha, kons]) => ({ kode, alpha, konsekuen: kons, teks: RULE_TEXT[kode] })),
        memberships: mem,
        aggregate: agg,
        clipped,
      };
    }

    return {
      threshold, z, predict, fuzzify, evalRules, aggregate, centroid, inputParams, clip,
      outputParams: OUT_PARAMS, domain: DOMAIN,
    };
  }

  const api = { createEngine, trapmf, trimf, DOMAIN, OUT_PARAMS, RULES, hbParams, MCV_PARAMS, MCH_PARAMS, MCHC_PARAMS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FuzzyAnemia = api;
})(typeof window !== "undefined" ? window : globalThis);
