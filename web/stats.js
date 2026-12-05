// Stats page: charts of how the models are doing, from live Supabase data.
//
// The numbers come from one database function, looplabel_stats()
// (supabase/stats.sql), which returns totals only. The page never reads the
// prediction rows themselves. Charts are plain HTML/SVG, no chart library.
//
// Open stats.html?demo to see the page with made-up numbers.

import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);

const MODELS = {
  garment_type: { name: "Garment type", short: "Type", colour: "#2340c8" },
  colour:       { name: "Colour", short: "Colour", colour: "#f47230" },
  fibres:       { name: "Care label (fibres)", short: "Label", colour: "#00b894" },
};
const MODEL_ORDER = ["garment_type", "fibres", "colour"];
const OUTCOMES = [
  { key: "correct", name: "Correct", colour: "var(--correct)" },
  { key: "wrong",   name: "Wrong",   colour: "var(--wrong)" },
  { key: "crashed", name: "Crashed", colour: "var(--crashed)" },
];
// Sequential blue, light to dark, for the confusion grid.
const RAMP = ["#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];

const modelName = (m) => MODELS[m]?.name ?? m;
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const fmt = (n) => Number(n).toLocaleString("en-GB", { maximumFractionDigits: 1 });

main();

async function main() {
  try {
    const demo = new URLSearchParams(location.search).has("demo")
      || SUPABASE_URL.includes("YOUR-");
    const stats = demo ? demoStats() : await fetchStats();
    // Shown before drawing: the charts measure the space they have.
    $("status").hidden = true;
    $("content").hidden = false;
    render(stats);
    if (demo) {
      $("status").hidden = false;
      $("status").textContent = "Demo: made-up numbers, not your data.";
    }
  } catch (err) {
    console.error(err);
    $("status").textContent = String(err.message || err).includes("looplabel_stats")
      ? "The stats function isn't set up yet: run supabase/stats.sql in the Supabase SQL Editor."
      : `Couldn't load the numbers: ${err.message || err}`;
    $("status").className = "error";
  }
}

async function fetchStats() {
  const res = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/looplabel_stats`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(res.status === 404 ? "looplabel_stats not found" : `${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

function render(s) {
  const versions = s.versions.map((v) => ({ ...v, ...num(v, ["correct", "wrong", "crashed", "total"]) }));
  renderKpis(s, versions);
  renderVersions(versions);
  renderConfusion(s.confusion, versions);
  renderCrashes(s.crashes);
  renderTrend(s.daily);
  let width = innerWidth, timer;
  addEventListener("resize", () => {
    if (innerWidth === width) return; // phones fire resize when scrolling
    width = innerWidth;
    clearTimeout(timer);
    timer = setTimeout(() => { renderTrend(s.daily); fitSegmentLabels(); }, 150);
  });
  renderCollection(s.categories, s.fibres, s.garments);
  $("updated").textContent = `Updated ${new Date(s.generated_at).toLocaleString("en-GB",
    { dateStyle: "medium", timeStyle: "short" })}. Reload the page for the latest numbers.`;
}

function num(o, keys) {
  return Object.fromEntries(keys.map((k) => [k, Number(o[k]) || 0]));
}

// The version of a model that was used most recently.
function latest(versions, model) {
  return versions.filter((v) => v.model === model)
    .sort((a, b) => new Date(b.last_seen) - new Date(a.last_seen))[0];
}

// ---------------------------------------------------------------
// Headline numbers
// ---------------------------------------------------------------

function renderKpis(s, versions) {
  const g = num(s.garments, ["total", "written", "pending"]);
  const tiles = [{ label: "Garments tagged", value: fmt(g.written),
    note: g.pending ? `${fmt(g.pending)} waiting for a tag` : `${fmt(g.total)} saved in total` }];
  for (const m of ["garment_type", "fibres"]) {
    const v = latest(versions, m);
    tiles.push(v
      ? { label: `${modelName(m)} correct`, value: `${pct(v.correct, v.total)}%`,
          note: `${fmt(v.correct)} of ${fmt(v.total)}, current version` }
      : { label: `${modelName(m)} correct`, value: "–", note: "No guesses yet" });
  }
  $("kpis").replaceChildren(...tiles.map((t) => el("div", {}, [
    el("p", { class: "kpi-label", text: t.label }),
    el("p", { class: "kpi-value", text: t.value }),
    el("p", { class: "kpi-note", text: t.note }),
  ])));
}

// ---------------------------------------------------------------
// 1. Correct / wrong / crashed per model version
// ---------------------------------------------------------------

function renderVersions(versions) {
  $("outcome-legend").replaceChildren(...OUTCOMES.map((o) =>
    el("span", {}, [el("i", { style: `background:${o.colour}` }), o.name])));

  if (!versions.length) return empty("versions", "No guesses recorded yet.");
  const groups = MODEL_ORDER.filter((m) => versions.some((v) => v.model === m))
    .concat([...new Set(versions.map((v) => v.model))].filter((m) => !MODEL_ORDER.includes(m)));

  $("versions").replaceChildren(...groups.map((m) => el("div", { class: "model-group" }, [
    el("p", { class: "model-name", text: modelName(m) }),
    ...versions.filter((v) => v.model === m).map((v) => {
      const segs = OUTCOMES.filter((o) => v[o.key] > 0).map((o) => {
        const seg = el("div", { class: `seg ${o.key}`, tabindex: "0",
          style: `flex:${v[o.key]} 1 0;background:${o.colour}`,
          "aria-label": `${o.name}: ${v[o.key]} of ${v.total} (${pct(v[o.key], v.total)}%)` });
        seg.dataset.share = `${pct(v[o.key], v.total)}%`;
        tip(seg, () => [`${pct(v[o.key], v.total)}%`, `${o.name}: ${v[o.key]} of ${v.total}`, v.model_version]);
        return seg;
      });
      return el("div", { class: "vrow" }, [
        el("div", { class: "vrow-head" }, [
          el("span", { class: "ver", text: v.model_version }),
          el("span", { class: "n", text: `${pct(v.correct, v.total)}% correct · ${v.total}` }),
        ]),
        el("div", { class: "stack" }, segs),
      ]);
    }),
  ])));
  fitSegmentLabels();

  table("versions-table", ["Model", "Version", "Correct", "Wrong", "Crashed", "Total", "% correct"],
    versions.map((v) => [modelName(v.model), v.model_version, v.correct, v.wrong, v.crashed, v.total,
      `${pct(v.correct, v.total)}%`]), [2, 3, 4, 5, 6]);
}

// A share is printed inside its segment only where it fits.
function fitSegmentLabels() {
  for (const seg of document.querySelectorAll(".seg")) {
    seg.textContent = "";
    const label = seg.dataset.share;
    if (seg.clientWidth >= label.length * 8 + 14) seg.textContent = label;
  }
}

// ---------------------------------------------------------------
// 2. Garment type: guessed vs actual
// ---------------------------------------------------------------

function renderConfusion(rows, versions) {
  const v = latest(versions, "garment_type");
  const data = rows.filter((r) => v && r.model_version === v.model_version)
    .map((r) => ({ ...r, n: Number(r.n) }));
  if (!data.length) {
    $("confusion-sub").textContent = "";
    return empty("confusion", "No garment-type guesses yet.");
  }
  $("confusion-sub").textContent = `Current version (${v.model_version}). Rows are the real type, ` +
    "columns the model's guess; the diagonal is where it was right.";

  const counts = new Map();
  const real = new Map(), guessed = new Map();
  for (const r of data) {
    counts.set(`${r.final}|${r.predicted}`, (counts.get(`${r.final}|${r.predicted}`) || 0) + r.n);
    real.set(r.final, (real.get(r.final) || 0) + r.n);
    guessed.set(r.predicted, (guessed.get(r.predicted) || 0) + r.n);
  }
  // One shared, alphabetical list for both axes keeps the diagonal straight.
  const types = [...new Set([...real.keys(), ...guessed.keys()])].sort();
  const max = Math.max(...counts.values());
  const colour = (n) => RAMP[Math.min(RAMP.length - 1, Math.floor((n / max) * (RAMP.length - 1e-9)))];

  const grid = el("div", { class: "confusion",
    style: `grid-template-columns: minmax(70px, 110px) repeat(${types.length}, minmax(26px, 1fr));` +
      `max-width:${110 + types.length * 56}px` });
  grid.append(el("div", { class: "row-head axis-title", text: "Real ↓  Guess →" }));
  for (const t of types) grid.append(el("div", { class: "col-head", text: t }));
  for (const r of types) {
    grid.append(el("div", { class: "row-head", text: r }));
    for (const g of types) {
      const n = counts.get(`${r}|${g}`) || 0;
      const fill = n ? colour(n) : null;
      const cell = el("div", { class: "cell", tabindex: n ? "0" : "-1",
        style: fill ? `background:${fill};color:${RAMP.indexOf(fill) >= 3 ? "#fff" : "#0b0b0b"}` : "",
        text: n ? String(n) : "",
        "aria-label": `Real ${r}, guessed ${g}: ${n}` });
      if (n) tip(cell, () => [String(n), r === g ? `${r}: right` : `Really ${r}, guessed ${g}`,
        `${pct(n, real.get(r))}% of all ${r}`]);
      grid.append(cell);
    }
  }
  const scale = el("div", { class: "scale" }, [
    "fewer", el("span", { class: "scale-bar" }, RAMP.map((c) => el("i", { style: `background:${c}` }))), "more",
  ]);
  $("confusion").replaceChildren(el("div", { class: "confusion-wrap" }, [grid]), scale);

  table("confusion-table", ["Real type", "Guessed", "Garments", "Right?"],
    data.sort((a, b) => b.n - a.n).map((r) => [r.final, r.predicted, r.n, r.final === r.predicted ? "Yes" : "No"]), [2]);
}

// ---------------------------------------------------------------
// 3. Crashes
// ---------------------------------------------------------------

function renderCrashes(rows) {
  const byCause = new Map();
  for (const r of rows) {
    const k = `${r.model}|${r.cause}`;
    const e = byCause.get(k) || { model: r.model, cause: r.cause, n: 0, versions: new Set() };
    e.n += Number(r.n);
    e.versions.add(r.model_version);
    byCause.set(k, e);
  }
  const data = [...byCause.values()].sort((a, b) => b.n - a.n);
  if (!data.length) return empty("crashes", "No crashes recorded.");
  rankedBars("crashes", data.map((d) => ({
    label: d.cause, sub: modelName(d.model), value: d.n, text: String(d.n),
    tip: [`${d.n} crash${d.n === 1 ? "" : "es"}`, `${modelName(d.model)}: ${d.cause}`,
      [...d.versions].join(", ")],
  })));
  table("crashes-table", ["Model", "Cause", "Versions", "Crashes"],
    data.map((d) => [modelName(d.model), d.cause, [...d.versions].join(", "), d.n]), [3]);
}

// ---------------------------------------------------------------
// 4. Share correct per day
// ---------------------------------------------------------------

function renderTrend(rows) {
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const models = MODEL_ORDER.filter((m) => rows.some((r) => r.model === m));
  $("trend-legend").replaceChildren(...models.map((m) =>
    el("span", {}, [el("i", { class: "line", style: `background:${MODELS[m].colour}` }), modelName(m)])));
  if (days.length < 2) {
    $("trend-legend").replaceChildren();
    return empty("trend", "The trend appears once there are guesses from at least two days.");
  }
  const value = new Map(rows.map((r) => [`${r.model}|${r.day}`,
    { p: pct(Number(r.correct), Number(r.total)), n: Number(r.total), c: Number(r.correct) }]));

  // Drawn at the real width, so text stays at its real size on a phone.
  const W = Math.max(300, $("trend").clientWidth || 680), H = W < 500 ? 240 : 300;
  const L = 40, R = 92, T = 12, B = 34;
  const x = (i) => L + (days.length === 1 ? 0 : (i / (days.length - 1)) * (W - L - R));
  const y = (p) => T + (1 - p / 100) * (H - T - B);
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Share of guesses correct per day, per model. The same numbers are in the table below.");
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    svg.append(n);
    return n;
  };
  for (const p of [0, 25, 50, 75, 100]) {
    add("line", { x1: L, x2: W - R, y1: y(p), y2: y(p), stroke: p ? "var(--grid)" : "var(--axis)", "stroke-width": 1 });
    add("text", { x: L - 8, y: y(p) + 4, "text-anchor": "end" }, `${p}%`);
  }
  const step = Math.max(1, Math.ceil(days.length / 6));
  days.forEach((d, i) => {
    if (i % step && i !== days.length - 1) return;
    add("text", { x: x(i), y: H - 10, "text-anchor": "middle" },
      new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
  });
  const ends = [];
  for (const m of models) {
    const pts = days.map((d, i) => [i, value.get(`${m}|${d}`)]).filter(([, v]) => v);
    if (!pts.length) continue;
    add("path", { d: pts.map(([i, v], k) => `${k ? "L" : "M"}${x(i)},${y(v.p)}`).join(""),
      fill: "none", stroke: MODELS[m].colour, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" });
    const [li, lv] = pts[pts.length - 1];
    add("circle", { cx: x(li), cy: y(lv.p), r: 4, fill: MODELS[m].colour, stroke: "#fff", "stroke-width": 2 });
    ends.push({ m, y: y(lv.p), x: x(li), p: lv.p });
  }
  // End labels, nudged apart a little if two lines finish close together.
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 16);
  for (const e of ends) add("text", { x: e.x + 10, y: e.y + 4, class: "end-label" }, `${MODELS[e.m]?.short ?? e.m} ${e.p}%`);

  // Crosshair: snaps to the nearest day and lists every model.
  const cross = add("line", { y1: T, y2: H - B, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" });
  const hit = add("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent", tabindex: "0" });
  let focusIndex = days.length - 1;
  const show = (i, evt) => {
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    const date = new Date(`${days[i]}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
    showTip(evt, [date, ...models.map((m) => {
      const v = value.get(`${m}|${days[i]}`);
      return { colour: MODELS[m].colour, text: v ? `${v.p}%  ${modelName(m)} (${v.c}/${v.n})` : `–  ${modelName(m)}` };
    })]);
  };
  const nearest = (evt) => {
    const box = svg.getBoundingClientRect();
    const px = ((evt.clientX - box.left) / box.width) * W;
    let best = 0;
    days.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; });
    return best;
  };
  hit.addEventListener("pointermove", (e) => show(nearest(e), e));
  hit.addEventListener("pointerdown", (e) => show(nearest(e), e));
  hit.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); hideTip(); });
  hit.addEventListener("focus", () => show(focusIndex, null));
  hit.addEventListener("blur", () => { cross.setAttribute("visibility", "hidden"); hideTip(); });
  hit.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") focusIndex = Math.max(0, focusIndex - 1);
    else if (e.key === "ArrowRight") focusIndex = Math.min(days.length - 1, focusIndex + 1);
    else return;
    e.preventDefault();
    show(focusIndex, null);
  });
  $("trend").className = "trend";
  $("trend").replaceChildren(svg);

  table("trend-table", ["Day", ...models.map(modelName)],
    days.map((d) => [d, ...models.map((m) => {
      const v = value.get(`${m}|${d}`);
      return v ? `${v.p}% (${v.c}/${v.n})` : "–";
    })]), models.map((_, i) => i + 1));
}

// ---------------------------------------------------------------
// 5. What was tagged
// ---------------------------------------------------------------

function renderCollection(categories, fibres, garments) {
  const cats = categories.map((c) => ({ name: c.name, n: Number(c.n) }));
  const fibs = fibres.map((f) => ({ ...f, share: Number(f.share), garments: Number(f.garments) }));
  if (cats.length) {
    rankedBars("categories", cats.map((c) => ({ label: c.name, value: c.n, text: String(c.n),
      tip: [`${c.n} garment${c.n === 1 ? "" : "s"}`, c.name] })));
  } else empty("categories", "Nothing tagged yet.");
  const unknown = Number(garments.fibres_unknown) || 0;
  if (fibs.length) {
    rankedBars("fibres", fibs.map((f) => ({ label: f.name, sub: f.code, value: f.share, text: fmt(f.share),
      tip: [fmt(f.share), `${f.name}: in ${f.garments} garment${f.garments === 1 ? "" : "s"}`] })));
  } else empty("fibres", "No fibres recorded yet.");
  if (unknown) $("fibres").append(el("p", { class: "hint", text:
    `${unknown} garment${unknown === 1 ? "" : "s"} with composition unknown not included.` }));

  table("collection-table", ["Kind", "Name", "Garments", "Garment equivalents"], [
    ...cats.map((c) => ["Garment type", c.name, c.n, ""]),
    ...fibs.map((f) => ["Fibre", `${f.name} (${f.code})`, f.garments, fmt(f.share)]),
  ], [2, 3]);
}

// ---------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------

function rankedBars(id, items) {
  const max = Math.max(...items.map((i) => i.value)) || 1;
  $(id).replaceChildren(...items.map((it) => {
    const fill = el("div", { class: "hbar-fill", tabindex: "0",
      style: `width:${(it.value / max) * 82}%`, "aria-label": `${it.label}: ${it.text}` });
    tip(fill, () => it.tip);
    return el("div", { class: "hbar" }, [
      el("div", { class: "hbar-label" }, [it.label, ...(it.sub ? [el("small", { text: it.sub })] : [])]),
      el("div", { class: "hbar-track" }, [fill, el("span", { class: "hbar-value", text: it.text })]),
    ]);
  }));
}

function table(id, headers, rows, numeric = []) {
  const t = el("table", {}, [
    el("thead", {}, [el("tr", {}, headers.map((h, i) =>
      el("th", { class: numeric.includes(i) ? "num-cell" : "", text: h })))]),
    el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c, i) =>
      el("td", { class: numeric.includes(i) ? "num-cell" : "", text: String(c) }))))),
  ]);
  $(id).replaceChildren(el("div", { class: "table-wrap" }, [t]));
}

function empty(id, text) {
  $(id).replaceChildren(el("p", { class: "empty", text }));
}

// Elements are built with textContent only: names come from the database.
function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") n.textContent = v;
    else if (v !== "" && v != null) n.setAttribute(k, v);
  }
  for (const c of children) n.append(c);
  return n;
}

// Tooltip on hover, tap and keyboard focus. `lines()` returns
// [value, label, ...more]; a line may be { colour, text } for a keyed row.
function tip(node, lines) {
  node.addEventListener("pointerenter", (e) => showTip(e, lines()));
  node.addEventListener("pointermove", (e) => showTip(e, lines()));
  node.addEventListener("pointerdown", (e) => showTip(e, lines()));
  node.addEventListener("pointerleave", hideTip);
  node.addEventListener("focus", () => showTip({ target: node }, lines()));
  node.addEventListener("blur", hideTip);
}

function showTip(evt, lines) {
  const t = $("tooltip");
  t.replaceChildren(...lines.filter(Boolean).map((l, i) => {
    if (typeof l === "object") return el("div", { class: "tip-row" }, [el("i", { style: `background:${l.colour}` }), l.text]);
    return el(i === 0 ? "strong" : "div", { text: l });
  }));
  t.hidden = false;
  let cx, cy;
  if (evt && "clientX" in evt) { cx = evt.clientX; cy = evt.clientY; }
  else {
    const box = (evt?.target ?? document.activeElement).getBoundingClientRect();
    cx = box.left + box.width / 2; cy = box.top;
  }
  const w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2))}px`;
  t.style.top = `${cy - h - 14 < 8 ? cy + 18 : cy - h - 14}px`;
}

function hideTip() { $("tooltip").hidden = true; }
addEventListener("scroll", hideTip, { passive: true });

// ---------------------------------------------------------------
// Made-up numbers for stats.html?demo
// ---------------------------------------------------------------

function demoStats() {
  const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const conf = (ver, list) => list.map(([predicted, final, n]) => ({ model_version: ver, predicted, final, n }));
  const V1 = "marqo-fashionCLIP/prompts-1a2b3c4d", V2 = "marqo-fashionCLIP/prompts-56e204c1";
  return {
    generated_at: new Date().toISOString(),
    garments: { total: 46, written: 44, pending: 2, fibres_unknown: 3 },
    versions: [
      { model: "garment_type", model_version: V1, correct: 16, wrong: 4, crashed: 5, total: 25, first_seen: day(9), last_seen: day(6) },
      { model: "garment_type", model_version: V2, correct: 19, wrong: 2, crashed: 0, total: 21, first_seen: day(4), last_seen: day(0) },
      { model: "fibres", model_version: "ppocr-v5-latin-mobile+parser-3", correct: 11, wrong: 6, crashed: 8, total: 25, first_seen: day(9), last_seen: day(6) },
      { model: "fibres", model_version: "ppocr-v5-latin-mobile@1280px+parser-4", correct: 16, wrong: 5, crashed: 0, total: 21, first_seen: day(4), last_seen: day(0) },
      { model: "colour", model_version: "kmeans4-v1", correct: 37, wrong: 9, crashed: 0, total: 46, first_seen: day(9), last_seen: day(0) },
    ],
    confusion: [
      ...conf(V1, [["Jeans", "Jeans", 4], ["Jeans", "Skirt", 2], ["Jeans", "Jacket", 1], ["T-shirt", "T-shirt", 5], ["Sweater", "Sweater", 3], ["Dress", "Dress", 4], ["Jeans", "Trousers", 1]]),
      ...conf(V2, [["Jeans", "Jeans", 5], ["Skirt", "Skirt", 3], ["Jeans", "Skirt", 1], ["T-shirt", "T-shirt", 4], ["Sweater", "Sweater", 3], ["Dress", "Dress", 2], ["Trousers", "Trousers", 2], ["Shirt", "T-shirt", 1]]),
    ],
    crashes: [
      { model: "fibres", model_version: "ppocr-v5-latin-mobile+parser-3", cause: "Ran out of memory", n: 7 },
      { model: "garment_type", model_version: V1, cause: "Ran out of memory", n: 5 },
      { model: "fibres", model_version: "ppocr-v5-latin-mobile+parser-3", cause: "Failed while loading the label reader", n: 1 },
    ],
    daily: [9, 8, 7, 6, 4, 3, 2, 1, 0].flatMap((d, i) => [
      { day: day(d), model: "garment_type", total: 5, correct: [3, 3, 4, 3, 4, 5, 4, 5, 5][i] },
      { day: day(d), model: "fibres", total: 5, correct: [2, 2, 3, 2, 3, 4, 4, 4, 5][i] },
      { day: day(d), model: "colour", total: 5, correct: [4, 4, 4, 3, 4, 4, 5, 4, 4][i] },
    ]),
    categories: [{ name: "T-shirt", n: 10 }, { name: "Jeans", n: 9 }, { name: "Dress", n: 6 }, { name: "Sweater", n: 6 }, { name: "Skirt", n: 5 }, { name: "Trousers", n: 4 }, { name: "Shirt", n: 3 }, { name: "Jacket", n: 3 }],
    fibres: [
      { code: "CO", name: "Cotton", garments: 31, share: 24.6 }, { code: "PES", name: "Polyester", garments: 18, share: 9.8 },
      { code: "EL", name: "Elastane", garments: 14, share: 0.9 }, { code: "VI", name: "Viscose", garments: 5, share: 3.2 },
      { code: "WO", name: "Wool", garments: 3, share: 2.1 }, { code: "PA", name: "Polyamide", garments: 2, share: 0.4 },
    ],
  };
}
