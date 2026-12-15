"use strict";
// Tone Doctor + Take match (v2.40.0). A rapper's verse recorded on a phone came out boxy, dull and hissy next to the other singer's, and the
// EQ did almost nothing about it: a low voice could lose at most 1.5 dB in the low-mids and nothing could cut more than 1 dB above 5 kHz.
// Checks (synthetic spectra, so this is a regression check on the wiring and the arithmetic, not a promise about any singer):
//   1. diagnoseTone: a take that is boxy AND dull AND hissy is diagnosed as a recording fault; one symptom alone (a baritone's body) is not;
//   2. planEq without toneDoctor is exactly as before; with it, a diagnosed take may be cut harder, inside hard limits;
//   3. a low voice with ONLY strong low-mids (the baritone case) keeps its 1.5 dB limit even with toneDoctor on;
//   4. planMatch moves a take only part of the way, inside its caps, never below 250 Hz, and leaves takes that already sound alike alone;
//   5. the VL Match plugin exists with the parameters planMatch fills.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
const S = require("./synth-voice");
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
load("studio.js"); load("fxrack-dsp.js");
const E = g.VLStudio.engine, Fx = g.VLFx;
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const C = E.BAND_CENTRES, T = E.TARGET_DB, sr = 44100;
const spec = (fn) => C.map((f, i) => T[i] + fn(f));
const gainAt = (plan, f) => plan.bands.find((b) => b.f === f).gainDb;
const minLow = (plan) => Math.min(...plan.bands.filter((b) => b.f <= 500).map((b) => b.gainDb));

// ---- 1. diagnosis
const faulted = spec((f) => (f >= 300 && f <= 650 ? 8 : 0) + (f >= 1200 && f <= 3300 ? -5 : 0) + (f >= 6000 && f <= 13000 ? 6 : 0));
const dev = (s) => E.planEq(s, {}, sr).deviationDb;
const d1 = E.diagnoseTone(dev(faulted));
check("boxy + dull + hissy together is a recording fault", d1.trusted && d1.faults.map((x) => x.id).sort().join() === "boxy,dull,hissy", JSON.stringify(d1.faults));
const bodyOnly = spec((f) => (f >= 300 && f <= 650 ? 8 : 0));
check("a big low-mid body ALONE is the voice, not a fault", !E.diagnoseTone(dev(bodyOnly)).trusted);
check("an on-target take has no faults", !E.diagnoseTone(dev(spec(() => 0))).trusted && E.diagnoseTone(dev(spec(() => 0))).faults.length === 0);
check("two symptoms are enough (boxy + dull)", E.diagnoseTone(dev(spec((f) => (f >= 300 && f <= 650 ? 8 : 0) + (f >= 1200 && f <= 3300 ? -5 : 0)))).trusted);
check("a smooth recording colour reads as structure, a spiky voice does not", d1.structure > 0.5 && E.diagnoseTone(dev(spec((f, i) => ((Math.round(Math.log2(f) * 3)) % 2 ? 7 : -7)))).structure < d1.structure);

// ---- 2. the plan
const base = E.planEq(faulted, { lowVoice: true }, sr), off = E.planEq(faulted, { lowVoice: true, toneDoctor: false }, sr), on = E.planEq(faulted, { lowVoice: true, toneDoctor: true }, sr);
check("without toneDoctor nothing changes: low cut within 1.5 dB, hiss cut within 1 dB", minLow(base) >= -1.5 - 1e-9 && gainAt(base, 8000) >= -1 - 1e-9 && JSON.stringify(base.bands) === JSON.stringify(off.bands));
check("with toneDoctor a diagnosed low voice may lose more than 1.5 dB in the low-mids, never more than 3.5", minLow(on) < -1.5 && minLow(on) >= -3.5 - 1e-9, "low " + minLow(on).toFixed(1));
check("with toneDoctor the hiss may be cut more than 1 dB, never more than 4", gainAt(on, 8000) < -1 && gainAt(on, 8000) >= -4 - 1e-9 && gainAt(on, 5000) >= -4 - 1e-9, "8k " + gainAt(on, 8000).toFixed(1));
check("the top shelf may now come down (it could not before), never more than 3 dB", base.shelf.gainDb >= 0 && on.shelf.gainDb < 0 && on.shelf.gainDb >= -3 - 1e-9, "shelf " + on.shelf.gainDb.toFixed(1));
check("the combined curve still stays inside the total cut limit", Math.min(...on.curveDb) >= -6 - 1e-6, "min " + Math.min(...on.curveDb).toFixed(1));
check("planEq reports the diagnosis", on.tone && on.tone.trusted && off.tone === null);

// ---- 3. the baritone
const bar = spec((f) => (f >= 200 && f <= 500 ? 7 : 0));
const barOn = E.planEq(bar, { lowVoice: true, toneDoctor: true }, sr);
check("a low voice with only strong low-mids keeps its 1.5 dB limit, toneDoctor on", minLow(barOn) >= -1.5 - 1e-9 && !barOn.tone.trusted, "low " + minLow(barOn).toFixed(1));

// ---- 4. take match
const ref = spec((f) => (f >= 4000 ? -6 : 0));
const same = E.planMatch(ref, ref);
check("two takes that sound alike are left alone", !same.needed && Object.values(same.gains).every((v) => v === 0), "gap " + same.gapDb.toFixed(1));
const col = spec((f) => (f >= 300 && f <= 650 ? 9 : 0) + (f >= 6000 && f <= 13000 ? 8 : 0));
const m = E.planMatch(ref, col);
check("a coloured take is pulled toward the reference: low-mids and top come down", m.needed && m.gains.g500 < 0 && m.gains.g8000 < 0 && m.gains.air < 0, JSON.stringify(m.gains));
check("it moves only part of the way and inside the caps (down 4.5 dB, up 3 dB)", Object.entries(m.gains).every(([k, v]) => v >= -4.5 - 1e-9 && v <= 3 + 1e-9) && Math.abs(m.gains.g500) < 9);
const thin = spec((f) => (f < 250 ? -20 : 0)), full = spec(() => 0);
const lows = E.planMatch(thin, full);
check("it never touches anything below 250 Hz (a voice's own weight stays), whatever the reference does there", Object.keys(lows.gains).every((k) => k === "air" || +k.slice(1) >= 320) && lows.gains.g320 === 0, JSON.stringify(lows.gains));
const boost = E.planMatch(spec(() => 0), spec((f) => (f >= 1200 && f <= 3300 ? -9 : 0)));
check("a dull take gets presence back, capped at +3 dB, and the rest of the curve is left alone", boost.gains.g2000 > 0 && boost.gains.g2000 <= 3 + 1e-9 && boost.gains.g1300 <= 3 && boost.gains.g500 === 0 && boost.gains.g8000 === 0, JSON.stringify(boost.gains));

// ---- 5. the plugin
const P = Fx.P.match;
check("VL Match exists with its amount, eight band gains, air, high-pass and hum notch", !!P && P.params.length === 12 && ["amount", "g320", "g500", "g800", "g1300", "g2000", "g3200", "g5000", "g8000", "air", "hp", "hum"].every((id) => P.params.some((q) => q.k === id)));
check("every gain planMatch can fill is a parameter of the plugin", Object.keys(m.gains).every((k) => P.params.some((q) => q.k === k)));
console.log(bad ? "\n" + bad + " FAILED" : "\nall tone doctor checks passed"); process.exit(bad ? 1 : 0);
