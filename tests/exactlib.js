"use strict";
// (a test helper; the same tools live in the measurement folder) Shared tools to measure how EXACTLY the tuner lands a sung note on the key note, with a pitch estimator that is independent of the app's own tracker.
const fs = require("fs"), path = require("path"), vm = require("vm");
const P = path.join(__dirname, "..");
const S = require("./synth-voice.js");
const g = globalThis; g.window = g; g.self = g;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(P, "js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine; load("fxrack-dsp.js"); load("voiceid.js"); load("phrasebrain.js"); load("fxbrain.js");
const MINOR = [0, 2, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// --- independent estimator: harmonic comb over a window, search +-rangeC cents around a guess, parabolic refinement
function estCents(x, sr, i0, n, hz0, rangeC, H) {
  const seg = new Float64Array(n); for (let i = 0; i < n; i++) seg[i] = (x[i0 + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
  const score = (c) => { const f = hz0 * Math.pow(2, c / 1200); let s = 0; for (let h = 1; h <= H; h++) { const w = 2 * Math.PI * h * f / sr, cr = Math.cos(w), sn_ = Math.sin(w); let re = 0, im = 0, cc = 1, ss = 0; for (let i = 0; i < n; i++) { re += seg[i] * cc; im -= seg[i] * ss; const t = cc * cr - ss * sn_; ss = cc * sn_ + ss * cr; cc = t; } s += re * re + im * im; } return s; };
  let best = -rangeC, bs = -1; for (let c = -rangeC; c <= rangeC; c += 2) { const v = score(c); if (v > bs) { bs = v; best = c; } }
  let b2 = best, bs2 = -1; for (let c = best - 2; c <= best + 2; c += 0.25) { const v = score(c); if (v > bs2) { bs2 = v; b2 = c; } }
  const a = score(b2 - 0.25), b = bs2, cc3 = score(b2 + 0.25), d = a - 2 * b + cc3; return b2 + (d !== 0 ? 0.25 * 0.5 * (a - cc3) / d : 0);
}

// --- a test singer: sung notes whose designed target is a note of the key, with realistic faults
function makeSinger(o) {
  const r = rng(o.seed || 1), rootPc = o.rootPc, scale = o.scale === "major" ? MAJOR : MINOR, plan = [], truth = [];
  const lo = o.lo, hi = o.hi; let t = 0.35, inPhrase = 0, kk = 0;
  const pcs = []; for (let m = lo; m <= hi; m++) if (scale.indexOf(((m - rootPc) % 12 + 12) % 12) >= 0) pcs.push(m);
  let prev = pcs[Math.floor(pcs.length / 2)];
  for (let n = 0; n < (o.count || 60); n++) {
    let ix = pcs.indexOf(prev) + Math.floor(r() * 5) - 2; ix = Math.max(0, Math.min(pcs.length - 1, ix)); const target = pcs[ix]; prev = target;
    const fast = r() < 0.15, dur = fast ? 0.16 + r() * 0.06 : 0.3 + r() * 0.6;
    const small = r() < 0.25, off = (small ? (r() * 2 - 1) * 8 : (r() * 2 - 1) * 42);                 // cents the singer is off (a quarter of the notes only a little)
    const vib = r() < 0.5 ? (r() < 0.5 ? 12 : 26) : 0, vrate = 5 + r() * 1.6, scoop = r() < 0.4 ? -(40 + r() * 40) : 0, drift = (r() * 2 - 1) * 10;
    const vowel = Math.floor(r() * 5);
    const hz = (tt) => S.midiHz(target + (off + scoop * Math.max(0, 1 - tt / 0.09) + drift * (tt / dur) + vib * Math.sin(2 * Math.PI * vrate * tt) * Math.min(1, tt / 0.25)) / 100);
    plan.push({ t0: t, dur, vowel, hz });
    const sungMid = target + (off + drift * 0.5) / 100; let exp = target; pcs.forEach((m) => { if (Math.abs(m - sungMid) < Math.abs(exp - sungMid)) exp = m; });
    truth.push({ t0: t, t1: t + dur, target: exp, designed: target, off, vib, vrate, scoop, fast, small, dur, drift });
    t += dur + 0.03; if (++inPhrase >= 4 + Math.floor(r() * 3)) { inPhrase = 0; t += 0.55; }
  }
  const o2 = S.render(plan, { tract: o.tract || 1, sibHz: 5400, seed: 5, breath: 0.02, noise: o.noise == null ? 0.0008 : o.noise });
  return { x: o2.x, sr: o2.sr, truth, rootPc, scale: o.scale };
}
const tgtHz = (m) => S.midiHz(m);
// measure one processed vocal against the designed targets: per note, the centre error and the frame spread, in cents
function measure(audio, sr, truth) {
  const rows = [];
  truth.forEach((n) => {
    const a = n.t0 + (n.fast ? 0.07 : 0.12), b = n.t1 - (n.fast ? 0.03 : 0.05); if (b - a < (n.fast ? 0.06 : 0.10)) { rows.push({ n, skipped: true }); return; }
    const hz0 = tgtHz(n.target), i0 = Math.round(a * sr), len = Math.round((b - a) * sr);
    const ctr = estCents(audio, sr, i0, Math.min(len, Math.round(0.30 * sr)), hz0, 120, 5);          // the middle 300 ms at most
    const fr = []; const w = Math.min(Math.round(0.04 * sr), len), step = Math.round(0.02 * sr);
    for (let i = i0; i + w <= i0 + len; i += step) fr.push(estCents(audio, sr, i, w, hz0, 120, 4));
    rows.push({ n, ctr, fr });
  });
  return rows;
}
function summarise(rows, filter) {
  const R = rows.filter((r) => !r.skipped && (!filter || filter(r.n)));
  if (!R.length) return null;
  const ce = R.map((r) => Math.abs(r.ctr)), fe = [].concat(...R.map((r) => r.fr.map(Math.abs)));
  const pct = (a, c) => 100 * a.filter((v) => v <= c).length / a.length, mean = (a) => a.reduce((s, v) => s + v, 0) / a.length, mx = (a) => Math.max(...a);
  return { notes: R.length, ctrMean: mean(ce), ctrMax: mx(ce), ctr1: pct(ce, 1), ctr3: pct(ce, 3), ctr5: pct(ce, 5), ctr10: pct(ce, 10), frMean: mean(fe), fr5: pct(fe, 5), fr10: pct(fe, 10), fr25: pct(fe, 25) };
}
const fmt = (s) => s ? `n=${s.notes}  centre: mean ${s.ctrMean.toFixed(1)}c, max ${s.ctrMax.toFixed(1)}c, ≤1c ${s.ctr1.toFixed(0)}%, ≤3c ${s.ctr3.toFixed(0)}%, ≤5c ${s.ctr5.toFixed(0)}%, ≤10c ${s.ctr10.toFixed(0)}% | frames: mean ${s.frMean.toFixed(1)}c, ≤5c ${s.fr5.toFixed(0)}%, ≤10c ${s.fr10.toFixed(0)}%, ≤25c ${s.fr25.toFixed(0)}%` : "(none)";
module.exports = { S, P, rng, makeSinger, measure, summarise, fmt, estCents, MINOR, MAJOR, tgtHz };
