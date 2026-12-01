/* ==========================================================================
   Utilitas tampilan & grafik SVG (tanpa library eksternal)
   ========================================================================== */
(function (root) {
  "use strict";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (x, d = 2) => Number(x).toLocaleString("id-ID",
    { minimumFractionDigits: d, maximumFractionDigits: d });
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // Warna tiap himpunan fuzzy (token CSS)
  const SET_COLOR = {
    berat: "var(--berat)", sedang: "var(--sedang)", ringan: "var(--ringan)", normal: "var(--normal)",
    mikrositik: "var(--c1)", normositik: "var(--c2)", makrositik: "var(--c3)",
    rendah: "var(--c1)", tinggi: "var(--c3)",
  };

  const VAR_INFO = {
    hb:   { label: "Hemoglobin (Hb)", short: "Hemoglobin", unit: "g/dL" },
    mcv:  { label: "MCV",  short: "MCV",  unit: "fL" },
    mch:  { label: "MCH",  short: "MCH",  unit: "pg" },
    mchc: { label: "MCHC", short: "MCHC", unit: "g/dL" },
  };

  const KAT = {
    normal: { label: "Normal",        saran: "Tidak terindikasi anemia" },
    ringan: { label: "Anemia Ringan", saran: "Evaluasi pola makan / pemeriksaan lanjutan" },
    sedang: { label: "Anemia Sedang", saran: "Disarankan konsultasi dokter" },
    berat:  { label: "Anemia Berat",  saran: "Prioritas rujukan medis segera" },
  };

  function trapPoints([a, b, c, d], lo, hi) {
    return [[Math.max(a, lo), a === b ? 1 : 0], [b, 1], [c, 1], [Math.min(d, hi), c === d ? 1 : 0]];
  }

  function niceTicks(lo, hi, n = 6) {
    const raw = (hi - lo) / n;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  /**
   * Grafik fungsi keanggotaan.
   * opts: { domain:[lo,hi], sets:{nama:[a,b,c,d]}, value?, memberships?,
   *         area?:[[x,y]...], areaColor?, centroid?, width?, height? }
   */
  function mfChart(opts) {
    const W = opts.width || 360, H = opts.height || 160;
    const m = { l: 26, r: 10, t: 24, b: 22 };
    const [lo, hi] = opts.domain;
    const X = (v) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
    const Y = (v) => H - m.b - v * (H - m.t - m.b);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;

    [0, 0.5, 1].forEach((g) => {
      s += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(g)}" y2="${Y(g)}"/>`;
      s += `<text x="${m.l - 6}" y="${Y(g) + 3}" text-anchor="end">${g}</text>`;
    });
    s += `<line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}"/>`;
    niceTicks(lo, hi).forEach((t) => {
      s += `<text x="${X(t)}" y="${H - 6}" text-anchor="middle">${t}</text>`;
    });

    if (opts.area && opts.area.length) {
      const pts = opts.area.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`);
      s += `<polygon class="agg" points="${X(opts.area[0][0])},${Y(0)} ${pts.join(" ")} ${X(opts.area.at(-1)[0])},${Y(0)}"
              fill="${opts.areaColor}" fill-opacity=".35" stroke="${opts.areaColor}" stroke-width="2"/>`;
    }

    let lastLabelX = -Infinity, row = 0;
    Object.entries(opts.sets).forEach(([name, p]) => {
      const col = SET_COLOR[name] || "var(--muted)";
      const pts = trapPoints(p, lo, hi);
      const line = pts.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" ");
      const active = opts.memberships && opts.memberships[name] > 0;
      if (!opts.area) {
        s += `<polygon points="${X(pts[0][0])},${Y(0)} ${line} ${X(pts.at(-1)[0])},${Y(0)}"
                fill="${col}" fill-opacity="${active ? 0.16 : 0.07}"/>`;
      }
      const dash = opts.area ? ' stroke-dasharray="4 3" stroke-opacity=".7"' : "";
      s += `<polyline points="${line}" fill="none" stroke="${col}" stroke-width="${active ? 2.6 : 2}"${dash}/>`;
      const px = X((Math.max(p[1], lo) + Math.min(p[2], hi)) / 2);
      row = px - lastLabelX < 46 ? 1 - row : 0;
      lastLabelX = px;
      s += `<text x="${px}" y="${m.t - 4 - row * 11}" text-anchor="middle" style="fill:${col};font-weight:700">${cap(name)}</text>`;
    });

    const v = opts.value ?? opts.centroid;
    if (v !== undefined && v !== null) {
      const vx = X(Math.min(Math.max(v, lo), hi));
      s += `<line class="vline" x1="${vx}" x2="${vx}" y1="${Y(0)}" y2="${Y(1) - 2}"/>`;
      const anchor = vx > W - 60 ? "end" : vx < 70 ? "start" : "middle";
      const label = opts.centroid !== undefined ? `z* = ${fmt(v)}` : fmt(v, 1);
      s += `<text class="vlabel" x="${vx + (anchor === "start" ? 4 : anchor === "end" ? -4 : 0)}"
              y="${Y(0.55)}" text-anchor="${anchor}">${label}</text>`;
      if (opts.value !== undefined && opts.memberships) {
        Object.entries(opts.memberships).forEach(([name, mu]) => {
          if (mu > 0) s += `<circle cx="${vx}" cy="${Y(mu)}" r="4" fill="${SET_COLOR[name]}" stroke="var(--surface)" stroke-width="1.5"/>`;
        });
      }
    }
    return s + "</svg>";
  }

  function mfChips(params, memberships) {
    return Object.keys(params).map((name) => {
      const mu = memberships ? memberships[name] : null;
      return `<span class="mf-chip${mu > 0 ? " on" : ""}"><i style="background:${SET_COLOR[name]}"></i>${cap(name)}${
        mu !== null && mu !== undefined ? ` <b>μ = ${fmt(mu, 3)}</b>` : ""}</span>`;
    }).join("");
  }

  root.HFUI = { esc, fmt, cap, SET_COLOR, VAR_INFO, KAT, mfChart, mfChips };
})(window);
