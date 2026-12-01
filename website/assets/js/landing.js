/* ==========================================================================
   Landing page — navigasi, animasi muncul, kartu pratinjau, demo interaktif
   ========================================================================== */
(() => {
  "use strict";
  const { fmt, mfChart, mfChips, KAT } = window.HFUI;
  const engine = window.FuzzyAnemia.createEngine();
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Navbar: latar saat digulir & menu mobile ---------- */
  const nav = document.getElementById("nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 24);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  const toggle = document.getElementById("nav-toggle");
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", open);
  });
  document.querySelectorAll("#nav-links a").forEach((a) =>
    a.addEventListener("click", () => { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", false); }));

  /* ---------- Animasi muncul saat digulir ---------- */
  const items = document.querySelectorAll(".reveal");
  if (reduceMotion || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("in"));
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    items.forEach((el, i) => {
      el.style.transitionDelay = `${(i % 4) * 70}ms`;
      io.observe(el);
    });
  }

  /* ---------- Kartu pratinjau hero: skor dihitung dari engine ---------- */
  const sample = engine.predict(10.2, 74, 24, 30.5, "female");   // studi kasus dokumen
  const scoreEl = document.getElementById("pc-score");
  const marker = document.getElementById("pc-marker");
  document.getElementById("pc-status").textContent = KAT[sample.kategori].label;
  if (reduceMotion) {
    scoreEl.textContent = fmt(sample.score);
    marker.style.left = `${sample.score}%`;
  } else {
    const t0 = performance.now(), dur = 1600;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      scoreEl.textContent = fmt(sample.score * e);
      marker.style.left = `${sample.score * e}%`;
      if (p < 1) requestAnimationFrame(tick);
    };
    setTimeout(() => requestAnimationFrame(tick), 500);
  }

  /* ---------- Demo interaktif fuzzifikasi Hb ---------- */
  const slider = document.getElementById("demo-hb");
  const out = document.getElementById("demo-hb-out");
  const chart = document.getElementById("demo-chart");
  const chips = document.getElementById("demo-chips");
  const result = document.getElementById("demo-result");

  function renderDemo() {
    const g = document.querySelector("input[name=demo-g]:checked").value;
    const hb = parseFloat(slider.value);
    out.textContent = fmt(hb, 1);
    // MCV, MCH, MCHC normal agar fokus pada pengaruh Hb
    const r = engine.predict(hb, 90, 30, 34, g);
    const params = engine.inputParams(g).hb;
    chart.innerHTML = mfChart({ domain: engine.domain.hb, sets: params, value: hb,
                                memberships: r.memberships.hb, width: 520, height: 210 });
    chips.innerHTML = mfChips(params, r.memberships.hb);
    const pct = ((hb - 4) / (17.5 - 4)) * 100;
    slider.style.setProperty("--pct", `${pct}%`);
    result.innerHTML = `
      <div class="dr-score dr-${r.kategori}">
        <span>Skor Risiko</span><b>${fmt(r.score)}</b>
      </div>
      <div class="dr-cat">
        <span class="badge badge-${r.kategori}">${KAT[r.kategori].label}</span>
        <small>${r.active_rules.length} aturan aktif: ${r.active_rules.map((x) => x.kode).join(", ")}</small>
      </div>`;
  }
  slider.addEventListener("input", renderDemo);
  document.querySelectorAll("input[name=demo-g]").forEach((i) => i.addEventListener("change", renderDemo));
  renderDemo();
})();
