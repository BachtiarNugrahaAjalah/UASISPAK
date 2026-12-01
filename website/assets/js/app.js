/* ==========================================================================
   Halaman Skrining — diagnosa, uji dataset, basis pengetahuan
   Semua inferensi memakai FuzzyAnemia (fuzzy-engine.js) langsung di browser.
   ========================================================================== */
(() => {
  "use strict";
  const $  = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const { esc, fmt, VAR_INFO, KAT, mfChart, mfChips } = window.HFUI;
  const F = window.FuzzyAnemia;
  const engine = F.createEngine({ threshold: 28.0 });
  const VARS = ["hb", "mcv", "mch", "mchc"];

  // Rentang input yang diterima (sama dengan versi Python/Flask).
  // Nilai di luar domain fuzzy tetap diterima dan dipotong oleh engine.
  const INPUT_RANGE = { hb: [1, 25], mcv: [40, 150], mch: [10, 50], mchc: [20, 45] };

  /* ------------------------------------------------------------------ */
  /* Koneksi ke server Python (FastAPI)                                 */
  /* ------------------------------------------------------------------ */
  const CFG = Object.assign({ API_BASE: "", FALLBACK_LOCAL: true, TIMEOUT_MS: 70000 }, window.HEMOFUZZY_CONFIG || {});
  // Dibuka langsung sebagai file (file://) tanpa API_BASE → tidak ada server yang bisa dihubungi
  const API_AVAILABLE = !(location.protocol === "file:" && !CFG.API_BASE);
  const apiUrl = (p) => `${CFG.API_BASE.replace(/\/$/, "")}${p}`;

  /** Galat dari server yang berisi pesan validasi (HTTP 400) — tidak memicu fallback. */
  class ServerInputError extends Error {
    constructor(msg, field) { super(msg); this.field = field; }
  }

  async function callApi(path, body) {
    if (!API_AVAILABLE) throw new Error("API tidak dikonfigurasi");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CFG.TIMEOUT_MS);
    try {
      const r = await fetch(apiUrl(path), {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 400 && data.error) throw new ServerInputError(data.error, data.field);
      if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP ${r.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  const statusEl = $("#server-status");
  function setStatus(state, text) {
    statusEl.dataset.state = state;
    statusEl.querySelector("span").textContent = text;
  }

  let serverInfo = null;
  async function checkServer() {
    if (!API_AVAILABLE) { setStatus("offline", "Mode offline · mesin lokal"); return false; }
    const slow = setTimeout(() => setStatus("checking", "Membangunkan server…"), 2500);
    try {
      serverInfo = await callApi("/api/health");
      setStatus("online", `Server Python aktif`);
      statusEl.title = `Python ${serverInfo.python} · NumPy ${serverInfo.numpy}`;
      return true;
    } catch (_) {
      setStatus("offline", CFG.FALLBACK_LOCAL ? "Server offline · mesin lokal" : "Server offline");
      return false;
    } finally {
      clearTimeout(slow);
    }
  }
  checkServer();   // sekaligus "membangunkan" server yang sedang tidur

  /**
   * Jalankan permintaan ke server Python; bila gagal (jaringan/server mati) dan
   * FALLBACK_LOCAL aktif, jalankan fungsi lokal. Galat validasi tetap dilempar.
   */
  async function viaServer(path, body, localFn) {
    try {
      const data = await callApi(path, body);
      setStatus("online", "Server Python aktif");
      return { data, source: "python" };
    } catch (e) {
      if (e instanceof ServerInputError) throw e;
      setStatus("offline", CFG.FALLBACK_LOCAL ? "Server offline · mesin lokal" : "Server offline");
      if (!CFG.FALLBACK_LOCAL) {
        throw new Error("Server Python tidak dapat dihubungi. Coba beberapa saat lagi.");
      }
      return { data: localFn(), source: "local" };
    }
  }

  function engineBadge(el, source, extra = "") {
    el.className = `engine-badge engine-${source}${el.classList.contains("engine-badge-block") ? " engine-badge-block" : ""}`;
    el.innerHTML = source === "python"
      ? `<i></i><span>Dihitung oleh <strong>server Python</strong> (fuzzy_anemia_engine.py)${extra}</span>`
      : `<i></i><span>Dihitung oleh <strong>mesin lokal JavaScript</strong> karena server tidak tersedia (hasil identik dengan Python)</span>`;
  }

  /* ------------------------------------------------------------------ */
  /* Validasi                                                           */
  /* ------------------------------------------------------------------ */
  class InputError extends Error {
    constructor(msg, field) { super(msg); this.field = field; }
  }

  function parseNumber(v, raw) {
    const s = String(raw ?? "").trim().replace(",", ".");
    if (s === "") throw new InputError(`${VAR_INFO[v].short} wajib diisi.`, v);
    const x = Number(s);
    if (!Number.isFinite(x)) throw new InputError(`${VAR_INFO[v].short} harus berupa angka.`, v);
    return x;
  }

  function checkRange(v, x) {
    const [lo, hi] = INPUT_RANGE[v];
    if (x >= lo && x <= hi) return;
    let msg = `${VAR_INFO[v].short} = ${String(x).replace(".", ",")} ${VAR_INFO[v].unit} di luar rentang yang diterima (${lo} – ${hi} ${VAR_INFO[v].unit}).`;
    if ((v === "hb" || v === "mchc") && x >= lo * 10 && x <= hi * 10) {
      msg += ` Sepertinya nilai ini dalam satuan g/L; bagi dengan 10 (≈ ${fmt(x / 10, 1)} g/dL).`;
    }
    throw new InputError(msg, v);
  }

  function parseGender(raw) {
    const v = String(raw ?? "").trim().toLowerCase();
    if (["male", "pria", "laki-laki", "l", "0", "0.0"].includes(v)) return "male";
    if (["female", "wanita", "perempuan", "p", "1", "1.0"].includes(v)) return "female";
    throw new InputError("Jenis kelamin harus Pria (0) atau Wanita (1).");
  }

  /* ------------------------------------------------------------------ */
  /* Tabs                                                               */
  /* ------------------------------------------------------------------ */
  function showTab(name) {
    $$(".tab").forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on);
    });
    $$(".panel").forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
    try { history.replaceState(null, "", `#${name}`); } catch (_) { /* abaikan */ }
    if (name === "pengetahuan") renderKnowledge();
  }
  $$(".tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));
  const initial = location.hash.slice(1);
  showTab($(`#tab-${initial}`) ? initial : "diagnosa");

  /* ------------------------------------------------------------------ */
  /* Diagnosa                                                           */
  /* ------------------------------------------------------------------ */
  const form = $("#form-diagnosa");
  const formError = $("#form-error");
  const outSize = () => (window.innerWidth < 640 ? { width: 380, height: 190 } : { width: 720, height: 220 });

  function showFormError(msg, field) {
    formError.textContent = msg || "";
    formError.hidden = !msg;
    $$(".input-unit").forEach((el) => el.classList.remove("invalid"));
    if (field) {
      const inp = $(`#in-${field}`);
      inp?.closest(".input-unit")?.classList.add("invalid");
      inp?.focus();
    }
  }

  $$(".chip[data-preset]").forEach((btn) => btn.addEventListener("click", () => {
    const [g, ...vals] = btn.dataset.preset.split(",");
    $(`#g-${g}`).checked = true;
    VARS.forEach((k, i) => { $(`#in-${k}`).value = vals[i].replace(".", ","); });
    form.requestSubmit();
  }));

  form.addEventListener("reset", () => {
    showFormError("");
    $("#result").hidden = true;
    $("#result-empty").hidden = false;
  });

  /** Inferensi lokal (JS) dalam format yang sama dengan respons /api/diagnosa. */
  function localDiagnosa(val, gender) {
    const r = engine.predict(val.hb, val.mcv, val.mch, val.mchc, gender);
    const step = Math.max(1, Math.floor((engine.z.length - 1) / 200));
    const aggregate = [];
    for (let i = 0; i < engine.z.length; i += step) aggregate.push([engine.z[i], r.aggregate[i]]);
    return { ...r, aggregate, input: { gender, ...val } };
  }

  let busy = false;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (busy) return;
    const gender = form.gender.value;
    const val = {};
    try {
      // Validasi di browser dulu agar umpan balik instan
      for (const v of VARS) {
        val[v] = parseNumber(v, $(`#in-${v}`).value);
        checkRange(v, val[v]);
      }
    } catch (e) {
      showFormError(e.message, e.field);
      return;
    }
    showFormError("");

    const btn = $("#btn-proses");
    busy = true; btn.disabled = true; btn.textContent = "Memproses…";
    const slow = setTimeout(() => { btn.textContent = "Menunggu server…"; }, 2500);
    try {
      const { data, source } = await viaServer("/api/diagnosa", { gender, ...val }, () => localDiagnosa(val, gender));
      renderResult(data, val, gender, source);
    } catch (e) {
      showFormError(e.message, e.field);
    } finally {
      clearTimeout(slow);
      busy = false; btn.disabled = false; btn.textContent = "Proses Diagnosa";
    }
  });

  function renderResult(r, input, gender, source) {
    $("#result-empty").hidden = true;
    const box = $("#result");
    box.hidden = false;
    box.classList.remove("pop"); void box.offsetWidth; box.classList.add("pop");

    const kat = r.kategori;
    $("#result-card").style.setProperty("--cat", `var(--${kat})`);
    $("#r-status").textContent = KAT[kat].label;
    $("#r-severity").textContent = KAT[kat].saran;
    $("#r-marker").style.left = `${Math.min(Math.max(r.score, 0), 100)}%`;
    $("#r-morph").textContent = r.morphology;
    $("#r-binary").innerHTML = r.pred_binary
      ? `<span class="badge badge-berat">1 · Anemia</span>`
      : `<span class="badge badge-normal">0 · Normal</span>`;

    // Ikon sel sesuai morfologi
    const cell = $("#r-cell");
    cell.className = "cell-ico";
    if (r.morphologyShape.startsWith("Mikrositik")) cell.classList.add("cell-small");
    if (r.morphologyShape.startsWith("Makrositik")) cell.classList.add("cell-big");
    if (r.morphologyShape.includes("Hipokromik")) cell.classList.add("cell-pale");

    // Cincin skor + animasi angka
    const C = 2 * Math.PI * 52;
    const ring = $("#r-ring-fg");
    ring.style.strokeDasharray = `${C}`;
    ring.style.strokeDashoffset = `${C}`;
    requestAnimationFrame(() => { ring.style.strokeDashoffset = `${C * (1 - r.score / 100)}`; });
    const scoreEl = $("#r-score");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) scoreEl.textContent = fmt(r.score);
    else {
      const t0 = performance.now();
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / 900);
        scoreEl.textContent = fmt(r.score * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    const clipKeys = Object.keys(r.clipped);
    const clipBox = $("#r-clip");
    clipBox.hidden = clipKeys.length === 0;
    clipBox.innerHTML = clipKeys.map((k) =>
      `<strong>${VAR_INFO[k].short}</strong> ${fmt(input[k], 1)} → ${fmt(r.clipped[k], 1)} ${VAR_INFO[k].unit}`).join(", ");
    if (clipKeys.length) clipBox.innerHTML = `ℹ Nilai di luar domain fuzzy dipotong ke batas terdekat sebelum fuzzifikasi: ${clipBox.innerHTML}.`;

    // 1. Fuzzifikasi
    const P = engine.inputParams(gender);
    $("#mf-grid").innerHTML = VARS.map((k) => `
      <div class="card mf-card">
        <div class="mf-head"><h4>${VAR_INFO[k].label}</h4>
          <span class="val">${fmt(input[k], 1)} ${VAR_INFO[k].unit}${r.clipped[k] !== undefined ? ` → ${fmt(r.clipped[k], 1)}` : ""}</span></div>
        ${mfChart({ domain: engine.domain[k], sets: P[k], value: input[k], memberships: r.memberships[k] })}
        <div class="mf-chips">${mfChips(P[k], r.memberships[k])}</div>
      </div>`).join("");

    // 2. Aturan aktif
    const rules = [...r.active_rules].sort((a, b) => b.alpha - a.alpha);
    $("#r-rules").innerHTML = rules.length ? rules.map((x) => `
      <tr><td><code>${esc(x.kode)}</code></td><td>${esc(x.teks)}</td>
        <td><div class="alpha"><div class="alpha-bar"><i style="width:${x.alpha * 100}%"></i></div>${fmt(x.alpha, 3)}</div></td>
        <td><span class="badge badge-${x.konsekuen}">${KAT[x.konsekuen].label}</span></td></tr>`).join("")
      : `<tr><td colspan="4" class="muted">Tidak ada aturan yang aktif.</td></tr>`;

    // 3. Agregasi & centroid (kurva [z, μ] dari server / mesin lokal)
    $("#out-chart").innerHTML = mfChart({
      domain: [0, 100], sets: engine.outputParams, area: r.aggregate, areaColor: `var(--${kat})`,
      centroid: r.score, ...outSize(),
    });
    engineBadge($("#r-engine"), source, r.waktu_ms !== undefined ? ` · ${fmt(r.waktu_ms, 1)} ms` : "");
    $("#out-caption").textContent =
      `Area berwarna adalah gabungan (MAX) kurva output yang dipotong α-predikat tiap aturan (implikasi MIN). ` +
      `Titik berat area tersebut (centroid) z* = ${fmt(r.score)}, sehingga hasilnya ${KAT[kat].label}.`;

    if (window.matchMedia("(max-width: 960px)").matches) {
      $("#result").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Uji dataset (CSV diproses di browser)                              */
  /* ------------------------------------------------------------------ */
  const fileInput = $("#in-file");
  const dz = $("#dropzone");
  let ds = null, page = 1;
  const PER_PAGE = 25;

  /** Parser CSV sederhana (mendukung kutip, pemisah koma atau titik koma). */
  function parseCsv(text) {
    text = text.replace(/^﻿/, "");
    const firstLine = text.split(/\r?\n/, 1)[0];
    const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
    const rows = [];
    let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.some((x) => x.trim() !== "")) rows.push(row);
        row = [];
      } else cell += c;
    }
    row.push(cell);
    if (row.some((x) => x.trim() !== "")) rows.push(row);
    return { rows, delim };
  }

  fileInput.addEventListener("change", () => {
    const f = fileInput.files[0];
    $("#dz-text").innerHTML = f
      ? `<strong>${esc(f.name)}</strong> <span class="muted">(${fmt(f.size / 1024, 1)} KB)</span>`
      : `<strong>Pilih file CSV</strong> atau seret ke sini`;
  });
  ["dragenter", "dragover"].forEach((e) => dz.addEventListener(e, (ev) => { ev.preventDefault(); dz.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((e) => dz.addEventListener(e, () => dz.classList.remove("drag")));
  dz.addEventListener("drop", (ev) => {
    ev.preventDefault();
    if (ev.dataTransfer.files.length) {
      fileInput.files = ev.dataTransfer.files;
      fileInput.dispatchEvent(new Event("change"));
    }
  });

  $("#form-dataset").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const err = $("#ds-error");
    err.hidden = true;
    const f = fileInput.files[0];
    if (!f) { err.textContent = "Pilih file CSV terlebih dahulu."; err.hidden = false; return; }
    if (f.size > 20 * 1024 * 1024) { err.textContent = "Ukuran file melebihi 20 MB."; err.hidden = false; return; }

    const btn = $("#btn-uji");
    btn.disabled = true; btn.textContent = "Memproses…";
    const slow = setTimeout(() => { btn.textContent = "Menunggu server…"; }, 2500);
    try {
      const rows = readCsvRows(await f.text());
      const t0 = performance.now();
      const { data, source } = await viaServer("/api/evaluasi", { rows }, () => evaluateRowsLocal(rows));
      ds = { ...data, nama: f.name, source, waktuTotal: (performance.now() - t0) / 1000 };
      page = 1;
      renderDataset();
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
      $("#ds-result").hidden = true;
    } finally {
      clearTimeout(slow);
      btn.disabled = false; btn.textContent = "Jalankan Pengujian";
    }
  });

  /** Baca CSV → daftar baris mentah {baris, gender, hb, mcv, mch, mchc, label}. */
  function readCsvRows(text) {
    const { rows } = parseCsv(text);
    if (rows.length < 2) throw new Error("File CSV kosong atau hanya berisi header.");
    const header = rows[0].map((h) => h.trim());
    const idx = {};
    header.forEach((h, i) => { idx[h.toLowerCase()] = i; });
    const col = (...names) => names.map((n) => idx[n]).find((i) => i !== undefined);
    const c = {
      gender: col("gender", "jenis_kelamin", "sex"), hb: col("hemoglobin", "hb"),
      mcv: col("mcv"), mch: col("mch"), mchc: col("mchc"), label: col("result", "label", "target"),
    };
    const missing = [["Gender", c.gender], ["Hemoglobin", c.hb], ["MCV", c.mcv], ["MCH", c.mch], ["MCHC", c.mchc]]
      .filter(([, i]) => i === undefined).map(([n]) => n);
    if (missing.length) {
      throw new Error(`Kolom wajib tidak ditemukan: ${missing.join(", ")}. Kolom di file: ${header.join(", ")}`);
    }

    const out = rows.slice(1).map((r, i) => ({
      baris: i + 2,
      gender: (r[c.gender] ?? "").trim(),
      hb: (r[c.hb] ?? "").trim(), mcv: (r[c.mcv] ?? "").trim(),
      mch: (r[c.mch] ?? "").trim(), mchc: (r[c.mchc] ?? "").trim(),
      label: c.label !== undefined ? (r[c.label] ?? "").trim() : null,
    }));
    if (out.length > 20000) throw new Error("Maksimal 20.000 baris data per pengujian.");
    return out;
  }

  /** Evaluasi lokal (JS) dalam format yang sama dengan respons /api/evaluasi. */
  function evaluateRowsLocal(rows) {
    const t0 = performance.now();
    const hasil = [], dilewati = [], yT = [], yP = [];
    rows.forEach((r) => {
      const baris = r.baris;
      try {
        const gender = parseGender(r.gender);
        const v = {};
        for (const k of VARS) { v[k] = parseNumber(k, r[k]); checkRange(k, v[k]); }
        let label = null;
        if (r.label !== null && r.label !== "") {
          label = Math.trunc(Number(String(r.label).replace(",", ".")));
          if (label !== 0 && label !== 1) throw new InputError("Label Result harus 0 atau 1.");
        }
        const p = engine.predict(v.hb, v.mcv, v.mch, v.mchc, gender);
        hasil.push({ baris, gender, ...v, label, pred: p.pred_binary, skor: p.score,
                     kategori: p.kategori, severity: p.severity, morphology: p.morphology });
        if (label !== null) { yT.push(label); yP.push(p.pred_binary); }
      } catch (e) {
        dilewati.push({ baris, alasan: e.message });
      }
    });
    const waktu = (performance.now() - t0) / 1000;

    let metrik = null;
    if (yT.length) {
      let TP = 0, TN = 0, FP = 0, FN = 0;
      yT.forEach((t, i) => {
        const p = yP[i];
        if (t === 1 && p === 1) TP++; else if (t === 0 && p === 0) TN++;
        else if (t === 0 && p === 1) FP++; else FN++;
      });
      const n = TP + TN + FP + FN;
      const precision = TP + FP ? TP / (TP + FP) : 0;
      const recall = TP + FN ? TP / (TP + FN) : 0;
      metrik = { TP, TN, FP, FN, n, akurasi: n ? (TP + TN) / n : 0, precision, recall,
                 f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 };
    }
    const distribusi = { normal: 0, ringan: 0, sedang: 0, berat: 0 };
    hasil.forEach((h) => { distribusi[h.kategori]++; });
    return { hasil, dilewati, metrik, distribusi, waktu };
  }

  function renderDataset() {
    $("#ds-result").hidden = false;
    engineBadge($("#ds-engine"), ds.source,
      ` · ${ds.hasil.length} data, inferensi ${fmt(ds.waktu, 2)} dtk (total ${fmt(ds.waktuTotal, 2)} dtk termasuk jaringan)`);

    const sk = $("#ds-skipped");
    sk.hidden = ds.dilewati.length === 0;
    sk.innerHTML = ds.dilewati.length
      ? `<strong>${ds.dilewati.length} baris dilewati</strong> karena datanya tidak valid: ` +
        ds.dilewati.slice(0, 5).map((x) => `baris ${x.baris} (${esc(x.alasan.replace(/\.$/, ""))})`).join("; ") +
        (ds.dilewati.length > 5 ? `; dan ${ds.dilewati.length - 5} lainnya.` : ".")
      : "";

    const m = ds.metrik;
    const card = (label, val, sub, cls = "") =>
      `<div class="card metric ${cls}"><span class="eyebrow">${label}</span><div class="num">${val}</div><div class="sub">${sub}</div></div>`;
    $("#ds-metrics").innerHTML = m
      ? card("Akurasi", `${fmt(m.akurasi * 100)}%`, `${m.TP + m.TN} dari ${m.n} benar`, "metric-hero") +
        card("Precision", `${fmt(m.precision * 100)}%`, "Ketepatan prediksi anemia") +
        card("Recall", `${fmt(m.recall * 100)}%`, "Kasus anemia yang tertangkap") +
        card("F1-Score", `${fmt(m.f1 * 100)}%`, "Rata-rata harmonis P &amp; R")
      : card("Data diproses", ds.hasil.length, esc(ds.nama), "metric-hero") +
        card("Terindikasi anemia", ds.hasil.length - ds.distribusi.normal, "Skor ≥ 28") +
        card("Normal", ds.distribusi.normal, "Skor &lt; 28") +
        card("Akurasi", "–", "Tidak ada kolom Result");

    $("#ds-cm-card").hidden = !m;
    if (m) {
      $("#ds-cm").innerHTML = `<div class="cm">
        <div></div><div class="h">Prediksi Normal</div><div class="h">Prediksi Anemia</div>
        <div class="h row">Aktual Normal</div>
        <div class="cell ok"><b>${m.TN}</b><span>TN</span></div><div class="cell bad"><b>${m.FP}</b><span>FP</span></div>
        <div class="h row">Aktual Anemia</div>
        <div class="cell bad"><b>${m.FN}</b><span>FN</span></div><div class="cell ok"><b>${m.TP}</b><span>TP</span></div>
      </div>`;
    }

    const total = Math.max(ds.hasil.length, 1);
    $("#ds-dist").innerHTML = Object.entries(ds.distribusi).map(([k, n]) => `
      <div class="dist-row"><span class="badge badge-${k}">${KAT[k].label}</span>
        <div class="dist-bar"><i style="width:${(n / total) * 100}%;background:var(--${k})"></i></div>
        <span class="n">${n}</span></div>`).join("") +
      `<p class="muted small">${ds.hasil.length} data diproses dalam ${fmt(ds.waktu, 2)} detik.</p>`;

    const hasLabel = !!m;
    $$("#ds-filter option[value=wrong], #ds-filter option[value=right]").forEach((o) => { o.disabled = !hasLabel; });
    if (!hasLabel && ["wrong", "right"].includes($("#ds-filter").value)) $("#ds-filter").value = "all";
    renderRows();
    $("#ds-result").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function filteredRows() {
    const f = $("#ds-filter").value;
    return ds.hasil.filter((h) =>
      f === "wrong" ? h.label !== null && h.label !== h.pred :
      f === "right" ? h.label !== null && h.label === h.pred :
      f === "anemia" ? h.pred === 1 : true);
  }

  function renderRows() {
    const rows = filteredRows();
    const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
    page = Math.min(page, pages);
    const slice = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    $("#ds-rows").innerHTML = slice.length ? slice.map((h) => {
      const wrong = h.label !== null && h.label !== h.pred;
      return `<tr class="${wrong ? "wrong" : ""}">
        <td>${h.baris}</td><td>${h.gender === "female" ? "W" : "P"}</td>
        <td>${fmt(h.hb, 1)}</td><td>${fmt(h.mcv, 1)}</td><td>${fmt(h.mch, 1)}</td><td>${fmt(h.mchc, 1)}</td>
        <td>${h.label === null ? "–" : h.label}</td><td><strong>${h.pred}</strong>${wrong ? " ✘" : ""}</td>
        <td>${fmt(h.skor)}</td><td><span class="badge badge-${h.kategori}">${KAT[h.kategori].label}</span></td>
        <td class="morph">${esc(h.morphology)}</td></tr>`;
    }).join("") : `<tr><td colspan="11" class="muted">Tidak ada data untuk filter ini.</td></tr>`;

    $("#ds-pager").innerHTML = `<span>Menampilkan ${slice.length ? (page - 1) * PER_PAGE + 1 : 0}–${
      (page - 1) * PER_PAGE + slice.length} dari ${rows.length} data</span>
      <div class="btns"><button class="btn btn-outline btn-sm" data-p="prev" ${page <= 1 ? "disabled" : ""}>‹ Sebelumnya</button>
      <span>Hal. ${page} / ${pages}</span>
      <button class="btn btn-outline btn-sm" data-p="next" ${page >= pages ? "disabled" : ""}>Berikutnya ›</button></div>`;
  }

  $("#ds-filter").addEventListener("change", () => { page = 1; renderRows(); });
  $("#ds-pager").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-p]");
    if (!b) return;
    page += b.dataset.p === "next" ? 1 : -1;
    renderRows();
  });

  function downloadCsv(name, rows) {
    const csv = rows.map((r) => r.map((v) => {
      const s = String(v ?? "");
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  $("#btn-download").addEventListener("click", () => {
    if (!ds) return;
    const head = ["Baris", "Gender", "Hemoglobin", "MCV", "MCH", "MCHC", "Result",
                  "pred_binary", "skor_risiko", "kategori", "severity", "morphology"];
    const body = ds.hasil.map((h) => [h.baris, h.gender === "female" ? 1 : 0, h.hb, h.mcv, h.mch, h.mchc,
      h.label ?? "", h.pred, h.skor, KAT[h.kategori].label, h.severity, h.morphology]);
    downloadCsv("hasil_prediksi.csv", [head, ...body]);
  });

  $("#btn-template").addEventListener("click", () => downloadCsv("contoh_data_anemia.csv", [
    ["Gender", "Hemoglobin", "MCH", "MCHC", "MCV", "Result"],
    [1, 10.2, 24.0, 30.5, 74.0, 1], [1, 13.0, 29.5, 33.5, 85.0, 0], [0, 14.5, 30.0, 34.0, 90.0, 0],
    [1, 11.5, 29.0, 33.0, 88.0, 1], [0, 10.8, 23.0, 29.0, 76.0, 1], [1, 6.5, 20.0, 28.0, 70.0, 1],
  ]));

  /* ------------------------------------------------------------------ */
  /* Basis pengetahuan                                                  */
  /* ------------------------------------------------------------------ */
  $("#kb-rules").innerHTML = F.RULES.map((r) => `
    <tr><td><code>${r.kode}</code></td><td>${esc(r.teks)}</td><td>${fmt(r.bobot, 2)}</td>
      <td><span class="badge badge-${r.konsekuen}">${KAT[r.konsekuen].label}</span></td></tr>`).join("");

  function renderKnowledge() {
    const g = $("#kb-gender input:checked").value;
    const P = engine.inputParams(g);
    $("#kb-mf").innerHTML = VARS.map((k) => `
      <div class="card mf-card">
        <div class="mf-head"><h4>${VAR_INFO[k].label}</h4>
          <span class="val">${engine.domain[k][0]} – ${engine.domain[k][1]} ${VAR_INFO[k].unit}</span></div>
        ${mfChart({ domain: engine.domain[k], sets: P[k] })}
        <div class="mf-chips">${mfChips(P[k])}</div>
      </div>`).join("");
    $("#kb-out").innerHTML = mfChart({ domain: [0, 100], sets: engine.outputParams, ...outSize() });
  }
  $$("#kb-gender input").forEach((i) => i.addEventListener("change", renderKnowledge));
})();
