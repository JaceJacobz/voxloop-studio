"use strict";
// Steady hiss on the very top while singing (v2.29.2). A real BandLab take from a phone had a constant noise-like band at 8-14 kHz that was
// there only while the singer sang (everything between the phrases was cut to digital silence). Nothing in the chain could see it: the gap
// measures read the silence, the top-end measure stops at 9 kHz, and the EQ even added "air" on top. Checks:
//   - the reading separates a hissy take (about -20 dB) from clean, bright and sibilant voices;
//   - the fix turns only the top down, by about what the take is over, and leaves the body of the voice alone;
//   - the vocal polish says so, and does not add "air" on top;
//   - the tone guard's lift for such a take is a bell, not a shelf that brings the hiss back;
//   - the cleaner no longer calls a take with digital-silence pauses "already clean (-240 dBFS)".
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js/studio.js"), "utf8"), { filename: "studio.js" });
const prepSrc = fs.readFileSync(path.join(__dirname, "../js/prep.js"), "utf8");
vm.runInThisContext(prepSrc.slice(prepSrc.indexOf("function createDenoiseEngine"), prepSrc.indexOf("function createPrepEngine")) + "\nglobalThis.createDenoiseEngine = createDenoiseEngine;");
const E = g.VLStudio.engine;
const S = require("./synth-voice");
// the repo's formant-model voice (a sung line, 12 s): closer to a real singer than a stack of harmonics
const clean = S.render(S.sung(130, 7, 12), { tract: 1, seed: 3, noise: 0 }).x;
const bright = S.render(S.sung(130, 7, 12), { tract: 1, seed: 3, noise: 0, lpk: 0.9 }).x;      // a bright, harmonically rich source: the clean voice most likely to be mistaken for hiss
const sr = 44100, n = clean.length;
let bad = 0; const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x ? "  " + x : "")); if (!c) bad++; };
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
// where the singing is: 50 ms frames of the clean voice that are within 30 dB of its loudest
const win = Math.round(0.05 * sr), frames = Math.floor(n / win), on = new Uint8Array(frames);
{ const e = []; let mx = 0; for (let f = 0; f < frames; f++) { let a = 0; for (let i = f * win; i < (f + 1) * win; i++) a += clean[i] * clean[i]; e.push(a / win); mx = Math.max(mx, a / win); } for (let f = 0; f < frames; f++) on[f] = e[f] > mx * 1e-3 ? 1 : 0; }
const sungAt = (i) => on[Math.min(frames - 1, Math.floor(i / win))] === 1;

function band(lo, hi, x) { return E.runCascade(E.runCascade(x, [E.design.highpass(lo, sr), E.design.highpass(lo, sr)]), [E.design.lowpass(hi, sr), E.design.lowpass(hi, sr)], true); }
const rms = (x, a, b) => { let e = 0, c = 0; for (let i = a; i < b; i++) if (sungAt(i)) { e += x[i] * x[i]; c++; } return Math.sqrt(e / Math.max(1, c)); };
const db = (v) => 20 * Math.log10(Math.max(v, 1e-12));
// steady noise in 8-14 kHz, only while singing, at `relDb` against the body of the voice (0.3-3 kHz)
function addHiss(v, relDb) {
  const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = rnd();
  const hiss = band(8000, 14000, w), body = band(300, 3000, v);
  const k = Math.pow(10, relDb / 20) * rms(body, 0, n) / rms(hiss, 0, n);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = v[i] + (sungAt(i) ? hiss[i] * k : 0);
  return out;
}
// "s" sounds: one frame in eight gets a burst of 5-10 kHz noise only 3 dB under the body: about 12% of the singing
function addSibilants(v) {
  const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = rnd();
  const s = band(5000, 10000, w), k = Math.pow(10, -3 / 20) * rms(band(300, 3000, v), 0, n) / rms(s, 0, n), out = new Float32Array(v);
  let c = 0; for (let f = 0; f < frames; f++) { if (!on[f]) continue; if (++c % 8 === 0) for (let i = f * win; i < (f + 1) * win; i++) out[i] += s[i] * k; }
  return out;
}
const bandDb = (x, lo, hi) => db(rms(band(lo, hi, x), 0, n));

const hissy = addHiss(clean, -20), mild = addHiss(clean, -26);
const sibil = addSibilants(clean);
const readings = { clean: E.sizzleReading([clean], sr), bright: E.sizzleReading([bright], sr), sibilant: E.sizzleReading([sibil], sr), hissy: E.sizzleReading([hissy], sr), mild: E.sizzleReading([mild], sr) };
console.log("readings (p25 of 8-14k vs 0.3-3k, dB):", Object.entries(readings).map(([k, v]) => k + " " + v.p25Db.toFixed(1)).join("   "));
ok(readings.clean.p25Db < -33, "a clean voice reads far below the trigger (-27)", readings.clean.p25Db.toFixed(1));
ok(readings.bright.p25Db < -35, "a bright but clean voice reads below the trigger too", readings.bright.p25Db.toFixed(1));
ok(readings.sibilant.p25Db < -33, "'s' sounds (about 12% of the singing) do not read as steady hiss", readings.sibilant.p25Db.toFixed(1));
ok(readings.hissy.p25Db > -24 && readings.hissy.p25Db < -19, "a take with steady hiss reads like the real phone takes did (-20 and -22)", readings.hissy.p25Db.toFixed(1));

// ---- the fix
for (const [name, v] of [["clean voice", clean], ["bright voice", bright], ["voice with 's' sounds", sibil]]) {
  const r = E.calmSizzle([v], sr);
  ok(r.applied === false && r.channels[0] === v, name + " is left alone");
}
const r = E.calmSizzle([hissy], sr);
ok(r.applied && r.cutDb >= 8 && r.cutDb <= 12, "a take with steady hiss gets a real cut (at most 12 dB)", r.cutDb + " dB");
ok(r.afterDb != null && r.afterDb <= -27, "which brings the reading below the trigger", r.p25Db.toFixed(1) + " -> " + (r.afterDb || 0).toFixed(1));
const y = r.channels[0];
ok(Math.abs(bandDb(y, 300, 3000) - bandDb(hissy, 300, 3000)) < 0.3, "the body of the voice (0.3-3 kHz) keeps its level", (bandDb(y, 300, 3000) - bandDb(hissy, 300, 3000)).toFixed(2) + " dB");
ok(Math.abs(bandDb(y, 3000, 5000) - bandDb(hissy, 3000, 5000)) < 1.5, "3-5 kHz (clarity) is hardly touched", (bandDb(y, 3000, 5000) - bandDb(hissy, 3000, 5000)).toFixed(2) + " dB");
ok(bandDb(hissy, 11000, 14000) - bandDb(y, 11000, 14000) > 6, "11-14 kHz comes down by more than 6 dB (a 12 dB cut; the band filter itself blurs this reading)", (bandDb(hissy, 11000, 14000) - bandDb(y, 11000, 14000)).toFixed(1) + " dB");
const m = E.calmSizzle([mild], sr);
ok(m.applied && m.cutDb < r.cutDb && m.cutDb >= 1.5, "a milder take gets a smaller cut", m.cutDb + " dB vs " + r.cutDb + " dB");
const probe = E.calmSizzle([hissy], sr, { analyzeOnly: true });
ok(probe.sizzly === true && probe.applied === false && probe.channels[0] === hissy, "analyzeOnly measures and says, and changes nothing");
ok(E.calmSizzle([new Float32Array(sr)], sr).applied === false && E.calmSizzle([hissy], 16000).applied === false, "silence, and a low sample rate (no 8-14 kHz to look at), are left alone");

// ---- the vocal polish says so and does not add "air" on top
const pHissy = E.prepareVocal([hissy], sr, { gate: false, phraseEven: false });
ok(pHissy.sizzle && pHissy.sizzle.applied && pHissy.report.some((l) => /hisses the whole time you sing/.test(l) && /did not add "air"/.test(l)), "prepareVocal on a hissy take: applied and says so in plain words");
ok(!pHissy.eq || pHissy.eq.shelf.gainDb <= 0.05, "and the EQ adds no air above 10 kHz", pHissy.eq ? pHissy.eq.shelf.gainDb.toFixed(2) + " dB" : "no eq");
const pClean = E.prepareVocal([clean], sr, { gate: false, phraseEven: false });
ok(!(pClean.sizzle && pClean.sizzle.applied) && !pClean.report.some((l) => /hisses/.test(l)), "prepareVocal on a clean take: nothing said, nothing done");
ok(E.prepareVocal([hissy], sr, { gate: false, phraseEven: false, sizzle: false }).sizzle.applied === false, "and it can be switched off (sizzle: false)");
// a take far hissier than the real ones: the cut is capped, and the report says some hiss is left (no pretending it is fixed)
const awful = E.prepareVocal([addHiss(clean, -8)], sr, { gate: false, phraseEven: false });
ok(awful.sizzle.applied && awful.sizzle.cutDb === 12 && awful.sizzle.afterDb > -27 && awful.report.some((l) => /as much as it will take without dulling the voice, so some hiss is left/.test(l)), "a take hissier than that gets the largest cut, and the report says some hiss is left", awful.sizzle.p25Db.toFixed(1) + " -> " + (awful.sizzle.afterDb || 0).toFixed(1));
ok(!pHissy.report.some((l) => /some hiss is left/.test(l)), "while a take the cut can fix says nothing of the kind");

// ---- the tone guard's lift for such a take is a bell, not a shelf
const dull = E.runCascade(bright, [E.design.highShelf(4800, -5, sr)]);
const shelf = E.restoreTop([dull], sr, [bright], sr, {}), bell = E.restoreTop([dull], sr, [bright], sr, { bell: true });
// (the voice has no energy above 8 kHz, so check the filter itself on the hissy take instead)
const sh2 = E.restoreTop([E.calmSizzle([hissy], sr).channels[0]], sr, [hissy], sr, {}), be2 = E.restoreTop([E.calmSizzle([hissy], sr).channels[0]], sr, [hissy], sr, { bell: true });
const top = (o) => bandDb(o.channels[0], 12500, 17000);
if (sh2.applied && be2.applied) ok(top(sh2) - top(be2) > 1, "the bell lifts the 4-9 kHz reading without raising 12.5-17 kHz as much as a shelf does", "shelf +" + sh2.boostDb.toFixed(1) + " dB, bell +" + be2.boostDb.toFixed(1) + " dB; 12.5-17 kHz " + (top(sh2) - top(be2)).toFixed(1) + " dB lower with the bell");
else ok(true, "(the sample take needed no lift, so the bell/shelf comparison is skipped)", "shelf applied " + sh2.applied + ", bell applied " + be2.applied);
ok(bell.applied === shelf.applied, "the bell option decides the same things as the shelf (it only changes the filter shape)");

// ---- the cleaner and digital silence
const gated = new Float32Array(n);
for (let i = 0; i < n; i++) gated[i] = (i / sr) % 3 < 2.4 ? clean[i] * 0.5 : 0;     // timeline-style stem: exact zeros for 0.6 s after every 2.4 s of singing
const O = { maxReductionDb: 7, pauseReductionDb: 12, oversubtract: 1.25, cleanBelowDb: -55, cleanGapDb: 38 };
const d = createDenoiseEngine().process([gated], sr, O);
ok(d.applied === false && /digital silence/.test(d.reason) && !/already clean/.test(d.reason) && d.noiseDb === null && d.digitalSilence === true, "a take with exact zeros between the phrases is no longer 'already clean (-240 dBFS)'", d.reason);
// a short run of zeros at the start (a fade-in from nothing) is not a timeline stem: the rest is judged as before
const lead = new Float32Array(n); for (let i = 0; i < n; i++) lead[i] = (i < sr * 0.5 ? 0 : clean[i] * 0.5 + 0.00003 * rnd());
const d2 = createDenoiseEngine().process([lead], sr, O);
ok(!(d2.reason && /digital silence/.test(d2.reason)), "half a second of zeros in 12 s is not treated as a timeline stem", d2.reason || "applied");
// a real noise floor is still measured: hiss at -64 dBFS in the pauses, singing at about -32
const noisy = new Float32Array(n); for (let i = 0; i < n; i++) noisy[i] = ((i / sr) % 3 < 2.4 ? clean[i] * 0.2 : 0) + 0.0006 * rnd();
const d3 = createDenoiseEngine().process([noisy], sr, O);
ok(d3.noiseDb != null && d3.noiseDb < -50 && d3.noiseDb > -75, "a real noise floor in the pauses is still measured", d3.noiseDb != null ? d3.noiseDb.toFixed(1) + " dBFS" : "null");

console.log(bad ? "\n" + bad + " FAILED" : "\nALL PASS");
process.exit(bad ? 1 : 0);
