"use strict";
// Low voices (v2.37.0). A baritone covering a song said his voice came out "thin and young". Run on his real takes, Voxloop:
//   - called a baritone at 152 Hz "tenor / low alto" (the line was at 150 Hz) and treated it like a light voice;
//   - used ONE tone target for every voice ("leaner low-mids"), never added body, and cut his strongest area (400-500 Hz) by 3 dB, and cut
//     harder when the beat was busy around 300 Hz (a cover has the original singer in the beat);
//   - put the low cut at 98 Hz, under his lowest notes at 125 Hz (that takes 1.4 dB off their fundamental);
//   - added an airy octave-up ghost layer, which on a low voice is exactly the "young" sound.
// Checks (synthetic source-filter voices, so this is a regression check on the wiring and the arithmetic, not a promise about any singer):
//   1. register: 152 Hz is a baritone (a low male voice); 200 Hz is not; the person's own "low voice" setting counts;
//   2. the tone plan: a low voice loses at most 1.5 dB below 500 Hz and may be given up to 2 dB of body; other voices are exactly as before;
//   3. the Resonance plan gives a low voice no octave-up ghost (Bold still does what was asked); other voices keep it;
//   4. Voice depth (the resonances move down, the pitch does not): on a voice with a known throat change the shifted take lands much closer to
//      the real longer-throat voice, the pitch moves by under 3 cents, the level is kept, hiss frames and silence pass untouched;
//   5. the depth decision (v2.37.1): nothing is applied by itself; A touch deeper (1), Deeper (1.5) and Much deeper (2.5) are what they say.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
const S = require("./synth-voice");
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
load("studio.js"); load("fxrack-dsp.js"); load("voiceid.js"); load("fxbrain.js"); load("resonance.js"); load("mixbrain.js");
const E = g.VLStudio.engine, V = g.VoiceID, eng = S.loadTuneEngine();
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const sr = 44100;

// ---- 1. register
const describe = (hz, seed) => {
  const { x } = S.render(S.sung(hz, seed, 12), { seed: 3, tract: 1, sibHz: 5400 });
  const tr = eng.trackClean(x, sr), notes = eng.segmentNotes(tr.midi);
  return V.describe({ mono: x, sr, midi: tr.midi, hop: tr.hop, notes });
};
// (the synthetic voice sings about 14% above the number it is given, so these measure as about 159, 137, 193 and 103 Hz)
const p152 = describe(140, 7), p125 = describe(120, 7), p200 = describe(170, 7), p90 = describe(80, 7);
check("a voice at about 159 Hz is a baritone and a low male voice (the old line at 150 Hz said 'tenor / low alto')", p152.f0.median > 152 && p152.register === "baritone" && p152.lowMale === true && p152.range === "low", p152.register + " lowMale " + p152.lowMale + " range " + p152.range + " f0 " + p152.f0.median.toFixed(0));
check("a 137 Hz baritone and a ~103 Hz bass are low male voices", p125.lowMale && p125.register === "baritone" && p90.lowMale && p90.register === "bass");
check("a 193 Hz voice is not a low male voice (it stays 'tenor / low alto')", !p200.lowMale && p200.register === "tenor / low alto", p200.register + " lowMale " + p200.lowMale);
check("'it is a low voice' set by the person counts; 'mid' and 'high' switch it off", V.applyOverride(p200, { range: "low" }).lowMale === true && V.applyOverride(p152, { range: "mid" }).lowMale === false && V.applyOverride(p152, { range: "high" }).lowMale === false);
const prof152 = { f0: p152.f0.median, range: p152.range, lowMale: p152.lowMale, delivery: "sung", quality: 0.9, voice: p152 };

// ---- 2. the tone plan
const C = E.BAND_CENTRES, T = E.TARGET_DB;
// a measured spectrum that is exactly the target, with the 200-500 Hz area `lowDb` louder (a low voice's own body, read against a general target)
const spec = (lowDb) => C.map((f, i) => T[i] + (f >= 200 && f <= 500 ? lowDb : 0));
const gainAt = (plan, f) => plan.bands.find((b) => b.f === f).gainDb;
const normal = E.planEq(spec(7), { cutStrength: 0.82, boostStrength: 0.5 }, sr), low = E.planEq(spec(7), { cutStrength: 0.82, boostStrength: 0.5, lowVoice: true }, sr);
const nMin = Math.min(gainAt(normal, 200), gainAt(normal, 320), gainAt(normal, 500)), lMin = Math.min(gainAt(low, 200), gainAt(low, 320), gainAt(low, 500));
check("strong low-mids: another voice loses more than 3 dB there (as before) and a low voice at most 1.5 dB", nMin < -3 && lMin >= -1.5 - 1e-9, "normal " + nMin.toFixed(1) + " dB, low voice " + lMin.toFixed(1) + " dB");
const lean = E.planEq(spec(-6), { cutStrength: 0.82, boostStrength: 0.5 }, sr), leanLow = E.planEq(spec(-6), { cutStrength: 0.82, boostStrength: 0.5, lowVoice: true }, sr);
const lMax = Math.max(gainAt(leanLow, 200), gainAt(leanLow, 320), gainAt(leanLow, 500)), nMax = Math.max(gainAt(lean, 200), gainAt(lean, 320), gainAt(lean, 500));
check("thin low-mids: another voice is never given body (as before); a low voice gets some, at most 2 dB", nMax === 0 && lMax >= 1 && lMax <= 2 + 1e-9, "normal " + nMax.toFixed(1) + ", low voice +" + lMax.toFixed(1) + " dB");
check("an on-target voice is left alone by both", E.planEq(spec(0), {}, sr).bands.every((b) => Math.abs(b.gainDb) < 1.2) && E.planEq(spec(0), { lowVoice: true }, sr).bands.every((b) => Math.abs(b.gainDb) < 1.2));
// the whole vocal polish: the report says nothing about a low-voice rule it did not use, and the multiband mud cut is smaller
const { x: bar } = S.render(S.sung(125, 7, 12), { seed: 3, tract: 1, sibHz: 5400 });
const polishNormal = E.prepareVocal([bar], sr, { highPassHz: 80 }), polishLow = E.prepareVocal([bar], sr, { highPassHz: 80, lowVoice: true });
const mudNum = (r) => { const m = r.report.find((l) => /multiband/.test(l)); return m ? parseFloat((m.match(/by up to ([\d.]+) dB/) || [0, 0])[1]) : 0; };
check("vocal polish: the multiband mud cut on a low voice is at most 2.5 dB", mudNum(polishLow) <= 2.5 + 1e-9, "normal " + mudNum(polishNormal) + " dB, low voice " + mudNum(polishLow) + " dB");

// ---- 3. Resonance
const RS = g.VLResonance, MB = g.VLMixBrain;
const vibe = { space: 0.5, busy: 0.4, energy: 0.5, bright: 0.5 };
const haloOf = (prof, mode, genreId) => { const r = RS.plan({ vibe, prof, genreId: genreId || "afrobeats", key: { rootPc: 5, scale: "minor" }, bpm: 100 }, mode); return r.use ? r.params.halo : "none"; };
if (RS && RS.ready()) {
  const light = Object.assign({}, prof152, { f0: 210, range: "mid", lowMale: false, voice: null });
  check("Resonance on a low voice: no octave-up ghost in Auto, Subtle or Natural", ["auto", "subtle", "natural"].every((m) => haloOf(prof152, m) === "off"), ["auto", "subtle", "natural"].map((m) => haloOf(prof152, m)).join("/"));
  check("...and Bold still does what was asked (an octave up)", haloOf(prof152, "bold") === "octave");
  check("...and the double and the echo are still there", RS.plan({ vibe, prof: prof152, genreId: "afrobeats", key: null, bpm: 100 }, "auto").params.dblOn === true);
  check("another voice keeps its octave-up ghost, exactly as before", haloOf(light, "auto") === "octave", haloOf(light, "auto"));
  check("the plan says why a low voice got none", /no octave-up ghost on a low voice/.test(RS.plan({ vibe, prof: prof152, genreId: "afrobeats", key: null, bpm: 100 }, "auto").notes.join(" ")));
} else check("Resonance is loaded", false, "VLResonance not ready");

// ---- 4. Voice depth
const plan0 = S.sung(150, 7, 14);
const orig = S.render(plan0, { tract: 1.0, seed: 3 }).x, longer = S.render(plan0, { tract: Math.pow(2, -1 / 12), seed: 3 }).x;
const sh = E.formantShift([orig], sr, 1, { f0: 150 }), y = sh.channels[0];
const bandsRe = (x) => { const b = E.bandSpectrum([x], sr); return b.map((v) => v - b[8]); };
const A = bandsRe(orig), B = bandsRe(longer), Y = bandsRe(y);
let dO = 0, dS = 0, n = 0; C.forEach((f, i) => { if (f >= 300 && f <= 6000) { dO += (A[i] - B[i]) ** 2; dS += (Y[i] - B[i]) ** 2; n++; } });
dO = Math.sqrt(dO / n); dS = Math.sqrt(dS / n);
check("Voice depth: applied, same length, the take's spectrum lands closer to the real longer-throat voice", sh.applied && y.length === orig.length && dS < 0.6 * dO, "distance " + dO.toFixed(2) + " dB -> " + dS.toFixed(2) + " dB");
const medi = (x) => { const tr = eng.trackClean(x, sr), v = []; for (const m of tr.midi) if (!isNaN(m)) v.push(m); v.sort((p, q) => p - q); return v[v.length >> 1]; };
const cents = (medi(y) - medi(orig)) * 100;
check("...the pitch does not move (under 3 cents)", Math.abs(cents) < 3, cents.toFixed(2) + " cents");
const rms = (x) => 20 * Math.log10(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length));
check("...the level of the take is kept (within 0.3 dB)", Math.abs(rms(y) - rms(orig)) < 0.3, (rms(y) - rms(orig)).toFixed(2) + " dB");
// the deeper the more: 2.5 st moves the spectrum further than 1 st does
const sh25 = E.formantShift([orig], sr, 2.5, { f0: 150 }).channels[0], Y25 = bandsRe(sh25);
let d1 = 0, d25 = 0; C.forEach((f, i) => { if (f >= 300 && f <= 6000) { d1 += (Y[i] - A[i]) ** 2; d25 += (Y25[i] - A[i]) ** 2; } });
check("...a bigger setting moves the voice further", d25 > 1.5 * d1, "moved " + Math.sqrt(d1 / n).toFixed(2) + " dB (1 st) vs " + Math.sqrt(d25 / n).toFixed(2) + " dB (2.5 st)");
// hiss and silence: a take that is only an "s" sound and digital silence comes back unchanged
const hiss = new Float32Array(sr * 2); let seed = 5; for (let i = sr * 0.5; i < sr * 1.5; i++) { seed = (seed * 16807) % 2147483647; hiss[i] = ((seed / 2147483647) * 2 - 1) * 0.1; }
// (white noise is not low-heavy, so no frame counts as voiced)
const hs = E.formantShift([hiss], sr, 2, { f0: 150 }).channels[0];
let dmax = 0, sil = 0; for (let i = 0; i < hiss.length; i++) { dmax = Math.max(dmax, Math.abs(hs[i] - hiss[i])); if (i < sr * 0.4 || i > sr * 1.6) sil = Math.max(sil, Math.abs(hs[i])); }
check("hiss frames pass untouched and silence stays silent", dmax < 2e-3 && sil < 1e-6, "largest change " + dmax.toExponential(1) + ", silence " + sil.toExponential(1));
check("a mono take saved as stereo comes back as two identical channels, and 0 semitones changes nothing", (() => { const r = E.formantShift([orig, orig], sr, 1, { f0: 150 }); const same = r.channels[0].every((v, i) => v === r.channels[1][i]); const z = E.formantShift([orig], sr, 0, {}); return same && z.applied === false && z.channels[0] === orig; })());
// the polish reports it, in plain words, once
const dep = E.prepareVocal([orig], sr, { highPassHz: 80, lowVoice: true, depthSemis: 1, f0: 150 });
check("vocal polish with depth: one plain line says what moved", dep.report.filter((l) => /^Voice depth: moved the voice's resonances down 1\.0 semitone/.test(l)).length === 1 && dep.depth && dep.depth.applied);
check("vocal polish without depth: no depth line", !E.prepareVocal([orig], sr, { highPassHz: 80 }).report.some((l) => /^Voice depth/.test(l)));

// ---- 5. the depth decision
const d = (ctx, mode) => MB.depth(ctx, mode);
check("nothing is applied by itself (v2.37.1): no mode, Off and the old Auto give a low voice and everyone else 0 and no note", [undefined, "off", "auto"].every((m) => d({ prof: prof152 }, m).semis === 0 && d({ prof: prof152 }, m).note === null && d({ prof: { lowMale: false, f0: 210 } }, m).semis === 0 && d(null, m).semis === 0));
check("A touch deeper is 1, Deeper is 1.5 and Much deeper is 2.5, for any voice, as asked", d({ prof: { lowMale: false } }, "touch").semis === 1 && d({ prof: prof152 }, "little").semis === 1.5 && d({ prof: prof152 }, "much").semis === 2.5 && d(null, "little").semis === 1.5);
check("each asked-for depth says so in a plain note", /you asked for a touch deeper, .*moved down 1 semitone, with the pitch unchanged/.test(d({}, "touch").note) && /you asked for deeper, .*1\.5 semitones/.test(d({}, "little").note) && /you asked for much deeper, .*2\.5 semitones/.test(d({}, "much").note));
check("an unknown mode does nothing", d({ prof: prof152 }, "sideways").semis === 0);

// ---- the brain's chain EQ on a low voice: cuts under 1 kHz are limited to 1.5 dB and a busy beat at 300 Hz carves nothing more out
const { x: lowx, sr: lsr } = S.render(S.sung(125, 7, 12), { seed: 3, tract: 1, sibHz: 5400 });
const busyBeat = { bpm: 100, key: { rootPc: 9, scale: "minor", label: "A minor", refCents: 0 }, genreId: "afrobeats", busy: 0.8, bright: 0.5, space: 0.5, bands: [-9, -8, -4.5, -8, -9, -10, -11, -12] };
(async () => {
  const r = await VLBrain.analyzeClip([lowx], lsr, { type: "main", style: "polished", beat: busyBeat });
  const eq = r.chain.find((c) => c.type === "eq");
  check("chain EQ on a 125 Hz baritone over a busy beat: the boxiness cut is no deeper than 1.5 dB", !eq || eq.params.mudG == null || eq.params.mudG >= -1.5 - 1e-9, "mudG " + (eq && eq.params.mudG));
  check("...and it does not say it left room around 300 Hz", !r.chain.some((c) => /room around 300 Hz/.test(c.why || c.reason || "")));
  console.log(bad ? bad + " FAILED" : "all passed");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
