// Stats page: charts of how the models are doing, from live Supabase data.
//
// The numbers come from one database function, looplabel_stats()
// (supabase/stats.sql), which returns totals only. The page never reads the
// prediction rows themselves. The sorting chart also reads the garments and
// sort_log, which the website key may read anyway. Charts are plain HTML/SVG,
// no chart library.
//
// Open stats.html?demo to see the page with made-up numbers.

import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { COLOUR_GROUPS } from "./analysis.js";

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
const COLOUR_NAMES = new Map([...COLOUR_GROUPS.map((c) => [c.code, c.name]), ["none", "No answer"]]);
const colourName = (code) => COLOUR_NAMES.get(code) ?? code;
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const fmt = (n) => Number(n).toLocaleString("en-GB", { maximumFractionDigits: 1 });

main();

async function main() {
  try {
    const demo = new URLSearchParams(location.search).has("demo")
      || SUPABASE_URL.includes("YOUR-");
    const [stats, sorting] = demo
      ? [demoStats(), demoSorting()]
      : await Promise.all([fetchStats(), fetchSorting().catch((err) => ({ error: err }))]);
    // Shown before drawing: the charts measure the space they have.
    $("status").hidden = true;
    $("content").hidden = false;
    render(stats);
    renderSorting(sorting);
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

// Every saved garment with its fibres, and every sort the station logged.
async function fetchSorting() {
  const base = `${SUPABASE_URL.replace(/\/$/, "")}/rest/v1`;
  const get = async (path) => {
    const res = await fetch(`${base}/${path}`, { headers: { apikey: SUPABASE_KEY } });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };
  const [garments, sorts] = await Promise.all([
    get("clothing?select=colour,fibre_unknown,garment_fibre(percentage,fibre(code))"),
    get("sort_log?select=decision,read_ok"),
  ]);
  return {
    garments: garments.map((g) => ({
      colour: g.colour,
      unknown: g.fibre_unknown,
      fibres: (g.garment_fibre || []).map((f) => ({ code: f.fibre?.code, pct: Number(f.percentage) })),
    })),
    sorts,
  };
}

function render(s) {
  const versions = s.versions.map((v) => ({ ...v, ...num(v, ["correct", "wrong", "crashed", "total"]) }));
  renderKpis(s, versions);
  renderVersions(versions);
  renderConfusion(s.confusion, versions, { model: "garment_type", noun: "type",
    ids: { sub: "confusion-sub", grid: "confusion", table: "confusion-table" } });
  renderConfusion(s.colour_confusion || [], versions, { model: "colour", noun: "colour", name: colourName,
    ids: { sub: "colour-sub", grid: "colour-confusion", table: "colour-table" } });
  renderCrashes(s.crashes, Number(s.crashes_restored) || 0);
  let width = innerWidth, timer;
  addEventListener("resize", () => {
    if (innerWidth === width) return; // phones fire resize when scrolling
    width = innerWidth;
    clearTimeout(timer);
    timer = setTimeout(fitSegmentLabels, 150);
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
  for (const m of ["garment_type", "fibres", "colour"]) {
    const v = latest(versions, m);
    // Accuracy when the model gave an answer: a crash isn't a right or wrong
    // answer, so it is reported next to it, not counted as a miss.
    const answered = v ? v.correct + v.wrong : 0;
    tiles.push(answered
      ? { label: `${modelName(m)} correct`, value: `${pct(v.correct, answered)}%`,
          note: `${fmt(v.correct)} of ${fmt(answered)} answers` +
            (v.crashed ? ` · ${fmt(v.crashed)} crash${v.crashed === 1 ? "" : "es"}` : "") + ", current version" }
      : { label: `${modelName(m)} correct`, value: "–", note: v ? "Only crashes so far" : "No guesses yet" });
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

  if (!versions.length) {
    empty("accuracy-all", "No guesses recorded yet.");
    $("accuracy-current").replaceChildren();
    return;
  }
  const models = MODEL_ORDER.filter((m) => versions.some((v) => v.model === m))
    .concat([...new Set(versions.map((v) => v.model))].filter((m) => !MODEL_ORDER.includes(m)));

  // Since the beginning: every version of a model added together.
  const all = models.map((m) => {
    const vs = versions.filter((v) => v.model === m);
    const sum = (k) => vs.reduce((n, v) => n + v[k], 0);
    return { model: m, correct: sum("correct"), wrong: sum("wrong"), crashed: sum("crashed"), total: sum("total"),
      note: `${vs.length} version${vs.length === 1 ? "" : "s"}` };
  });
  // The current version of each model: the one used most recently.
  const current = models.map((m) => ({ ...latest(versions, m), note: latest(versions, m).model_version }));

  $("accuracy-all").replaceChildren(...all.map((v) => outcomeRow(modelName(v.model), v.note, v)));
  $("accuracy-current").replaceChildren(...current.map((v) => outcomeRow(modelName(v.model), v.note, v)));
  fitSegmentLabels();

  const pcts = (v) => [`${pct(v.correct, v.correct + v.wrong)}%`, `${pct(v.correct, v.total)}%`];
  table("versions-table", ["Model", "Version", "Correct", "Wrong", "Crashed", "Total", "% correct of answers", "% correct overall"], [
    ...all.map((v) => [modelName(v.model), "All versions", v.correct, v.wrong, v.crashed, v.total, ...pcts(v)]),
    ...versions.map((v) => [modelName(v.model), v.model_version, v.correct, v.wrong, v.crashed, v.total, ...pcts(v)]),
  ], [2, 3, 4, 5, 6, 7]);
}

// One labelled bar: correct / wrong / crashed as shares of all guesses.
function outcomeRow(name, note, v) {
  const segs = OUTCOMES.filter((o) => v[o.key] > 0).map((o) => {
    const seg = el("div", { class: `seg ${o.key}`, tabindex: "0",
      style: `flex:${v[o.key]} 1 0;background:${o.colour}`,
      "aria-label": `${name}, ${o.name}: ${v[o.key]} of ${v.total} (${pct(v[o.key], v.total)}%)` });
    seg.dataset.share = `${pct(v[o.key], v.total)}%`;
    tip(seg, () => [`${pct(v[o.key], v.total)}%`, `${o.name}: ${v[o.key]} of ${v.total}`, `${name} · ${note}`]);
    return seg;
  });
  return el("div", { class: "vrow" }, [
    el("div", { class: "vrow-head" }, [
      el("span", { class: "ver" }, [el("strong", { text: name }), ` · ${note}`]),
      el("span", { class: "n", text: v.crashed
        ? `${pct(v.correct, v.correct + v.wrong)}% when it answered · ${pct(v.correct, v.total)}% overall · ${v.total}`
        : `${pct(v.correct, v.total)}% correct · ${v.total}` }),
    ]),
    el("div", { class: "stack" }, segs),
  ]);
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

// What a model guessed vs what was saved, as a grid. `ids` names the page's
// elements; `name` turns a stored value into the word shown (e.g. BLU -> Blue).
function renderConfusion(rows, versions, { model, ids, noun, name = (x) => x }) {
  const v = latest(versions, model);
  const data = rows.filter((r) => v && r.model_version === v.model_version)
    .map((r) => ({ ...r, n: Number(r.n), final: name(r.final), predicted: name(r.predicted) }));
  if (!data.length) {
    $(ids.sub).textContent = "";
    return empty(ids.grid, `No ${noun} guesses yet.`);
  }
  $(ids.sub).textContent = `Current version (${v.model_version}). Rows are the real ${noun}, ` +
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
  $(ids.grid).replaceChildren(el("div", { class: "confusion-wrap" }, [grid]), scale);

  table(ids.table, [`Real ${noun}`, "Guessed", "Garments", "Right?"],
    data.sort((a, b) => b.n - a.n).map((r) => [r.final, r.predicted, r.n, r.final === r.predicted ? "Yes" : "No"]), [2]);
}

// ---------------------------------------------------------------
// 3. Crashes
// ---------------------------------------------------------------

function renderCrashes(rows, restored) {
  const byCause = new Map();
  for (const r of rows) {
    const k = `${r.model}|${r.cause}|${!!r.probable}`;
    const e = byCause.get(k) || { model: r.model, cause: r.cause, probable: !!r.probable, n: 0, versions: new Set() };
    e.n += Number(r.n);
    e.versions.add(r.model_version);
    byCause.set(k, e);
  }
  const data = [...byCause.values()].sort((a, b) => a.probable - b.probable || b.n - a.n);
  const confirmed = data.filter((d) => !d.probable).reduce((n, d) => n + d.n, 0);
  const probable = data.filter((d) => d.probable).reduce((n, d) => n + d.n, 0);
  const notes = [`${confirmed} crash${confirmed === 1 ? "" : "es"} with an error recorded.`];
  if (probable) notes.push(`${probable} probable (striped): the label reader returned no text and no error;` +
    " until 5 Dec its library hid its own errors this way. These count as wrong in the accuracy chart.");
  if (restored) notes.push(`${restored} recorded crash${restored === 1 ? " was" : "es were"} restored from exports after the garments were deleted.`);
  notes.push("Crashes before 26 Nov, when logging began, aren't included.");
  $("crashes-note").textContent = notes.join(" ");
  if (!data.length) return empty("crashes", "No crashes recorded.");
  rankedBars("crashes", data.map((d) => ({
    label: d.cause, sub: `${modelName(d.model)}${d.probable ? " · probable" : ""}`, value: d.n, text: String(d.n),
    tip: [`${d.n} ${d.probable ? "probable crash" : "crash"}${d.n === 1 ? "" : "es"}`,
      `${modelName(d.model)}: ${d.cause}`, [...d.versions].join(", ")],
  })));
  $("crashes").querySelectorAll(".hbar-fill").forEach((fill, i) => {
    fill.classList.add(data[i].probable ? "probable" : "crash");
  });
  table("crashes-table", ["Model", "Cause", "Confirmed?", "Versions", "Crashes"],
    data.map((d) => [modelName(d.model), d.cause, d.probable ? "Probable" : "Yes", [...d.versions].join(", "), d.n]), [4]);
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
// 6. Sorting: mechanical-recycling feedstock
// ---------------------------------------------------------------

const DIRECTIONS = [
  { key: "right", name: "Feedstock (right)", colour: "var(--right)" },
  { key: "left",  name: "Not feedstock (left)", colour: "var(--left)" },
  { key: "level", name: "Manual check (level)", colour: "var(--level)" },
];
// The same rule as the station (decide() in src/nfc_station/main.cpp).
const FEEDSTOCK_FIBRES = [["CO", 80], ["PAN", 95], ["WO", 80]];

function sortGarment(g) {
  if (g.colour === "MLT") return { dir: "left", reason: "Multicoloured" };
  if (g.unknown || !g.fibres.length) return { dir: "level", reason: "Composition unknown" };
  if (FEEDSTOCK_FIBRES.some(([code, min]) => g.fibres.some((f) => f.code === code && f.pct >= min))) {
    return { dir: "right" };
  }
  return { dir: "left", reason: "Under 80% cotton, 95% acrylic or 80% wool" };
}

function renderSorting(data) {
  $("sort-legend").replaceChildren(...DIRECTIONS.map((d) =>
    el("span", {}, [el("i", { style: `background:${d.colour}` }), d.name])));
  if (data.error) {
    $("sort-reasons").replaceChildren();
    return empty("sorting", `Couldn't load the garments: ${data.error.message || data.error}`);
  }
  const results = data.garments.map(sortGarment);
  const saved = Object.fromEntries(DIRECTIONS.map((d) => [d.key, results.filter((r) => r.dir === d.key).length]));
  // A tag the station couldn't read stays level too.
  const sorted = Object.fromEntries(DIRECTIONS.map((d) => [d.key,
    data.sorts.filter((s) => (s.read_ok ? s.decision : "level") === d.key).length]));
  const unread = data.sorts.filter((s) => !s.read_ok).length;

  const rows = [
    { label: "Every saved garment", note: "if sorted by the rule", counts: saved },
    { label: "Sorted at the station", note: unread ? `${unread} tag${unread === 1 ? "" : "s"} unreadable, kept level` : "from sort_log", counts: sorted },
  ];
  $("sorting").replaceChildren(...rows.map((r) => {
    const total = DIRECTIONS.reduce((n, d) => n + r.counts[d.key], 0);
    const head = el("div", { class: "vrow-head" }, [
      el("span", { class: "ver", text: `${r.label} (${r.note})` }),
      el("span", { class: "n", text: total ? `${r.counts.right} of ${total} feedstock` : "none yet" }),
    ]);
    if (!total) return el("div", { class: "vrow" }, [head]);
    const segs = DIRECTIONS.filter((d) => r.counts[d.key] > 0).map((d) => {
      const n = r.counts[d.key];
      const seg = el("div", { class: `seg ${d.key}`, tabindex: "0",
        style: `flex:${n} 1 0;background:${d.colour}`,
        "aria-label": `${d.name}: ${n} of ${total} (${pct(n, total)}%)` });
      seg.dataset.share = String(n);
      tip(seg, () => [`${n} garment${n === 1 ? "" : "s"}`, d.name, `${pct(n, total)}% of ${r.label.toLowerCase()}`]);
      return seg;
    });
    return el("div", { class: "vrow" }, [head, el("div", { class: "stack" }, segs)]);
  }));
  fitSegmentLabels();

  const reasons = new Map();
  for (const r of results) if (r.dir === "left") reasons.set(r.reason, (reasons.get(r.reason) || 0) + 1);
  const reasonList = [...reasons].sort((a, b) => b[1] - a[1]);
  if (reasonList.length) {
    rankedBars("sort-reasons", reasonList.map(([reason, n]) => ({ label: reason, value: n, text: String(n),
      tip: [`${n} garment${n === 1 ? "" : "s"}`, reason] })));
    for (const fill of $("sort-reasons").querySelectorAll(".hbar-fill")) fill.style.background = "var(--left)";
  } else empty("sort-reasons", "Every garment so far is feedstock.");

  table("sorting-table", ["", "Feedstock (right)", "Not feedstock (left)", "Manual check (level)", "Total"],
    [
      ...rows.map((r) => [r.label, r.counts.right, r.counts.left, r.counts.level,
        r.counts.right + r.counts.left + r.counts.level]),
      ...reasonList.map(([reason, n]) => [`Left because: ${reason}`, "", n, "", ""]),
    ], [1, 2, 3, 4]);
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

function demoSorting() {
  const g = (colour, fibres, unknown = false) => ({ colour, unknown,
    fibres: fibres.map(([code, pct]) => ({ code, pct })) });
  return {
    garments: [
      ...Array(14).fill(g("BLU", [["CO", 100]])), ...Array(4).fill(g("GRY", [["WO", 85], ["PA", 15]])),
      ...Array(9).fill(g("BLK", [["CO", 60], ["PES", 40]])), ...Array(6).fill(g("MLT", [["CO", 100]])),
      ...Array(8).fill(g("RED", [["PES", 100]])), ...Array(3).fill(g("BLK", [], true)),
    ],
    sorts: [...Array(9).fill({ decision: "right", read_ok: true }), ...Array(6).fill({ decision: "left", read_ok: true }),
      { decision: "level", read_ok: false }],
  };
}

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
      { model: "fibres", model_version: "ppocr-v5-latin-mobile+parser-3", cause: "Returned no text", probable: true, n: 3 },
    ],
    crashes_restored: 4,
    colour_confusion: [["BLK","BLK",9],["BLU","BLU",5],["NVY","NVY",4],["WHT","WHT",4],["GRY","GRY",5],["PNK","PNK",3],["RED","RED",3],["BGE","BGE",4],
      ["NVY","BLK",3],["GRY","WHT",2],["WHT","PNK",2],["BLK","BLU",1],["BGE","MLT",1]]
      .map(([predicted, final, n]) => ({ model_version: "kmeans4-v1", predicted, final, n })),
    categories: [{ name: "T-shirt", n: 10 }, { name: "Jeans", n: 9 }, { name: "Dress", n: 6 }, { name: "Sweater", n: 6 }, { name: "Skirt", n: 5 }, { name: "Trousers", n: 4 }, { name: "Shirt", n: 3 }, { name: "Jacket", n: 3 }],
    fibres: [
      { code: "CO", name: "Cotton", garments: 31, share: 24.6 }, { code: "PES", name: "Polyester", garments: 18, share: 9.8 },
      { code: "EL", name: "Elastane", garments: 14, share: 0.9 }, { code: "VI", name: "Viscose", garments: 5, share: 3.2 },
      { code: "WO", name: "Wool", garments: 3, share: 2.1 }, { code: "PA", name: "Polyamide", garments: 2, share: 0.4 },
    ],
  };
}
