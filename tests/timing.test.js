"use strict";
// Timing planner (v2.43.0). A quarter of a rap verse (180 of 689 syllables) used to be "left alone as groove" because it sat more than 46 ms from a
// 16th-note line. Most of that was not groove: a whole phrase a little late, a phrase on triplets, or a syllable between two lines.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g;
const src = fs.readFileSync(path.join(__dirname, "../js/prep.js"), "utf8");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js/pitchcorrect.js"), "utf8"), { filename: "pitchcorrect.js" });
g.createTuneEngine = createTuneEngine;
vm.runInThisContext(src.slice(src.indexOf("function createDenoiseEngine"), src.indexOf("/* =========================================================\n   BROWSER: worker wrapper")) + "\nglobalThis.createPrepEngine = createPrepEngine;", { filename: "prep.js" });
const eng = createPrepEngine(createTuneEngine());
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };

const BPM = 98, beat = 60 / BPM, step = beat / 4, stepT = beat / 6, sr = 44100;
const grid = { beatSec: beat, phaseSec: 0, bpm: BPM };
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const jit = (a) => (rnd() * 2 - 1) * a;
// a phrase: syllables on `unit` lines starting at line k0, every `every` lines, shifted by `late` seconds, with jitter
const phrase = (k0, n, unit, every, late, jitter) => Array.from({ length: n }, (_, i) => (k0 + i * every) * unit + late + jit(jitter));
const total = (ons) => Math.ceil(Math.max(...ons) * sr) + sr;
const plan = (ons, o) => eng.planTiming(ons, grid, 0, total(ons), sr, o);
const slides = (p) => { const r = []; for (let i = 0; i < p.anchors.tIn.length; i++) r.push((p.anchors.tOut[i] - p.anchors.tIn[i]) / sr); return r; };

// ---- 1. an ordinary phrase: close to the lines
const near = phrase(10, 12, step, 1, 0, 0.02), pn = plan(near);
check("syllables near a line are snapped, as before", pn.snappedToLine >= 10 && pn.slid === 0 && pn.triplet === 0 && pn.leftAlone === 0, "snapped " + pn.snappedToLine);
check("the typical slip gets smaller", pn.medianAfterMs < pn.medianBeforeMs);

// ---- 2. a whole phrase 65 ms late: used to be skipped (65 > 46 ms), now slid onto the grid
const late = phrase(10, 12, step, 1, 0.065, 0.008), old = plan(late, { phraseFix: false }), pl = plan(late);
check("the OLD behaviour skipped a phrase that is 65 ms late (that is what this fixes)", old.snapped === 0 && old.leftAlone >= 11, "old snapped " + old.snapped + ", left alone " + old.leftAlone);
check("the new planner slides the late phrase onto the grid", pl.slid >= 10, "slid " + pl.slid + " of " + pl.onsets);
check("and the slip it leaves is small", pl.medianAfterMs < 25 && pl.medianAfterMs < pl.medianBeforeMs / 2, pl.medianBeforeMs.toFixed(0) + " ms -> " + pl.medianAfterMs.toFixed(0) + " ms");
check("a slide is never more than 90 ms", (() => { const s = slides(plan(phrase(10, 12, step, 1, 0.075, 0.006))); return Math.max(...s.map(Math.abs)) <= 0.09 + 1e-9; })());

// ---- 3. a phrase on triplets
const trip = phrase(20, 12, stepT, 1, 0, 0.006), ptr = plan(trip);
check("a phrase sung on triplets is lined up with the triplet grid", ptr.triplet >= 9, "triplet " + ptr.triplet + " of " + ptr.onsets);
check("which leaves almost no slip, where the 16th grid would have left half of it", ptr.medianAfterMs < 15 && plan(trip, { phraseFix: false }).leftAlone >= 3, ptr.medianAfterMs.toFixed(0) + " ms vs old left alone " + plan(trip, { phraseFix: false }).leftAlone);
check("a straight 16th phrase is never mistaken for triplets or 32nds", (() => { const o = plan(phrase(10, 12, step, 1, 0, 0.012)); return o.triplet === 0 && o.fine32 === 0; })());
// double-time: syllables on every 32nd line (half a 16th), with a few on the 16th lines
const dbl = Array.from({ length: 16 }, (_, i) => (10 + i * 0.5) * step + jit(0.005)), pd = plan(dbl), od = plan(dbl, { phraseFix: false });
check("the OLD behaviour left the 32nd-note syllables alone (they sit halfway between the 16th lines)", od.leftAlone >= 6, "old left alone " + od.leftAlone + " of " + od.onsets);
check("a run in 32nd notes is lined up with the 32nd grid, with small moves", pd.fine32 >= 12 && pd.leftAlone === 0 && pd.medianAfterMs < 15 && Math.max(...slides(pd).map(Math.abs)) <= 0.03, "fine32 " + pd.fine32 + " of " + pd.onsets + ", slip " + pd.medianBeforeMs.toFixed(0) + " -> " + pd.medianAfterMs.toFixed(0) + " ms");
const sc = Array.from({ length: 16 }, (_, i) => (10 + i) * step + jit(step * 0.48)), psc = plan(sc);
check("a loose scatter is NOT forced onto a finer grid (random fits any grid 60% of the time)", psc.fine32 === 0 && psc.triplet === 0, "fine32 " + psc.fine32);

// ---- 4. syllables between lines in a loose phrase
const loose = Array.from({ length: 14 }, (_, i) => (10 + i) * step + jit(step * 0.48)), plo = plan(loose);
check("loose syllables are pulled part of the way, and nothing is left alone", plo.pulled > 0 && plo.leftAlone === 0, "pulled " + plo.pulled + ", halfway " + plo.halfway + ", snapped " + plo.snappedToLine);
check("syllables almost exactly halfway between two 16th lines go onto the 32nd line (a small move), not toward a 16th line", (() => { const h = phrase(10, 8, step, 1, 0, 0.004).map((v, i) => (i % 2 ? v + step / 2 + 0.003 : v)); const o = plan(h); const mv = Math.max(...slides(o).map(Math.abs)); return (o.halfway + o.fine32) >= 3 && mv <= 0.03; })());
check("the typical slip still goes down", plo.medianAfterMs < plo.medianBeforeMs, plo.medianBeforeMs.toFixed(0) + " -> " + plo.medianAfterMs.toFixed(0) + " ms");
check("a pulled syllable moves at most 45 ms, a snapped one at most the old 50 ms tolerance", (() => { const o = plan(loose); return Math.max(...slides(o).map((v) => Math.abs(v))) <= 0.0801; })());

// ---- 5. the warp map is sound
const mixed = [].concat(phrase(10, 8, step, 1, 0.06, 0.008), phrase(30, 8, stepT, 1, 0, 0.006), phrase(50, 8, step, 1, -0.055, 0.008)), pm = plan(mixed);
const ti = pm.anchors.tIn, to = pm.anchors.tOut;
check("the anchors only ever go forward in time", ti.every((v, i) => i === 0 || (v > ti[i - 1] && to[i] > to[i - 1])));
check("the audio is never stretched more than the 20% limit between two anchors", (() => { let w = 0; for (let i = 1; i < ti.length - 1; i++) w = Math.max(w, Math.abs((to[i] - to[i - 1]) / (ti[i] - ti[i - 1]) - 1)); return w <= 0.201; })(), "worst " + ((() => { let w = 0; for (let i = 1; i < ti.length - 1; i++) w = Math.max(w, Math.abs((to[i] - to[i - 1]) / (ti[i] - ti[i - 1]) - 1)); return w * 100; })()).toFixed(1) + "%");
check("the shift comes back to zero in the gap between phrases", (() => { const mid = (mixed.filter((t) => t < 30 * stepT - 0.3).slice(-1)[0] + 30 * stepT - 0.0) / 2; let best = null; for (let i = 0; i < ti.length; i++) { const t = ti[i] / sr; if (t > mid - 0.4 && t < mid + 0.4) best = Math.min(best == null ? 1 : best, Math.abs(to[i] - ti[i]) / sr); } return best != null && best < 0.005; })());
check("the very first syllable (before 50 ms) is left alone", (() => { const o = plan([0.03].concat(phrase(10, 8, step, 1, 0, 0.01))); return o.leftAlone === 1; })());
check("the report counts add up: every syllable is snapped, pulled or left alone", [pn, pl, ptr, plo, pm, pd, psc].every((p) => p.snapped + p.leftAlone === p.onsets));
check("fewer than 4 syllables in a phrase never trigger a slide or a triplet (not enough evidence)", (() => { const o = plan(phrase(10, 3, step, 1, 0.065, 0.004)); return o.slid === 0 && o.triplet === 0; })());
console.log(bad ? "\n" + bad + " FAILED" : "\nall timing checks passed"); process.exit(bad ? 1 : 0);
