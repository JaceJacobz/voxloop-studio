"use strict";
// Clarity on small speakers (v2.46.0): the phone view, the voice-over-beat check on it, the harmonic lift, and the deeper beat dip.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine; load("studio.js"); load("fxplus.js");
const Fx = g.VLFxPlus.engine; let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const sr = 44100, N = (s) => Math.round(s * sr), db = (x) => 20 * Math.log10(Math.max(x, 1e-12));
const sine = (hz, amp, n, a0, a1) => { const y = new Float32Array(n); for (let i = a0 || 0; i < (a1 == null ? n : a1); i++) y[i] = amp * Math.sin(2 * Math.PI * hz * i / sr); return y; };
const rms = (x, a, b) => { let t = 0; for (let i = a; i < b; i++) t += x[i] * x[i]; return Math.sqrt(t / (b - a)); };

// 1. the phone view
const n6 = N(3), lowS = Fx.phoneView(sine(100, 0.3, n6), sr), midS = Fx.phoneView(sine(1000, 0.3, n6), sr), hiS = Fx.phoneView(sine(12000, 0.3, n6), sr);
check("a phone view drops a 100 Hz note by more than 15 dB", db(rms(lowS, N(1), n6)) < db(0.3 / Math.SQRT2) - 15, db(rms(lowS, N(1), n6) / (0.3 / Math.SQRT2)).toFixed(1) + " dB");
check("keeps 1 kHz within 2 dB", Math.abs(db(rms(midS, N(1), n6) / (0.3 / Math.SQRT2))) < 2, db(rms(midS, N(1), n6) / (0.3 / Math.SQRT2)).toFixed(1) + " dB");
check("and drops 12 kHz by more than 6 dB", db(rms(hiS, N(1), n6) / (0.3 / Math.SQRT2)) < -6, db(rms(hiS, N(1), n6) / (0.3 / Math.SQRT2)).toFixed(1) + " dB");

// 2. voice over beat on the phone view
const n = N(12), voice = new Float32Array(n), mk = (beatAmp) => { const b = sine(2200, beatAmp, n); return b; };
for (let s = 0; s < 12; s += 2) { const v = sine(2000, 0.2, n, N(s), N(s + 1.2)); for (let i = 0; i < n; i++) voice[i] += v[i]; }     // 1.2 s of voice every 2 s
const clear = Fx.clarityCheck(voice, mk(0.05), sr), buried = Fx.clarityCheck(voice, mk(0.25), sr);
check("a voice 12 dB over the beat reads about +12 dB", clear.medianDb !== null && Math.abs(clear.medianDb - 12) < 2, clear.medianDb && clear.medianDb.toFixed(1));
check("a voice under the beat reads negative", buried.medianDb !== null && buried.medianDb < 0, buried.medianDb && buried.medianDb.toFixed(1));
check("too little singing is not judged", Fx.clarityCheck(new Float32Array(N(1)), mk(0.1).subarray(0, N(1)), sr).medianDb === null);

// 3. the harmonic lift
const body = sine(500, 0.2, N(4)), lifted = Fx.harmonicLift([body], sr, {}).channels[0];
const band = (x, lo, hi) => Fx.phoneView ? (() => { const f = (() => { /* narrow measurement by a DFT bin sum */ let e = 0; for (let h = lo; h <= hi; h += 50) { let re = 0, im = 0; for (let i = N(1); i < N(3); i += 3) { re += x[i] * Math.cos(2 * Math.PI * h * i / sr); im += x[i] * Math.sin(2 * Math.PI * h * i / sr); } e += re * re + im * im; } return e; })(); return f; })() : 0;
const lowIn = band(body, 300, 900), lowOut = band(lifted, 300, 900), highIn = band(body, 1500, 4000), highOut = band(lifted, 1500, 4000);
check("the lift leaves the body of the voice (300-900 Hz) as it is", Math.abs(10 * Math.log10(lowOut / lowIn)) < 0.5, (10 * Math.log10(lowOut / lowIn)).toFixed(2) + " dB");
check("and adds harmonics at 1.5-4 kHz that were not there", highOut > highIn * 20 + 1e-9, "x" + (highOut / (highIn + 1e-12)).toFixed(0));
check("but gently: the added harmonics are well under the voice", 10 * Math.log10(highOut / lowOut) < -12, (10 * Math.log10(highOut / lowOut)).toFixed(1) + " dB under the body");
check("silence stays silent and the length is unchanged", Fx.harmonicLift([new Float32Array(N(2))], sr, {}).channels[0].every((v) => v === 0) && lifted.length === body.length);

// 4. the beat dip can go deeper when asked
const beat = [sine(3000, 0.2, N(6))], vmono = sine(1000, 0.3, N(6)), d1 = Fx.duckBeatMid(beat, vmono, sr, { depthDb: 4, maxDb: 4.5, centerHz: 3000, q: 1.2 }), d0 = Fx.duckBeatMid(beat, vmono, sr, { depthDb: 4, centerHz: 3000, q: 1.2 });
check("the dip is held to 3.2 dB unless a deeper limit is given", Math.abs(d0.depthDb - 3.2) < 0.01 && Math.abs(d1.depthDb - 4) < 0.01, d0.depthDb + " vs " + d1.depthDb);
console.log(bad ? "\n" + bad + " FAILED" : "\nall passed"); process.exit(bad ? 1 : 0);
