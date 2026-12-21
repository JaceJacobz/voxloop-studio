"use strict";
// v2.44.0: backing parts (adlibs, tags) are widened by the VL Imager. It only widened files with ONE channel; a mono recording saved as a stereo file
// (the same signal in both channels) has no side signal, and the stereo path left it exactly as it was (measured on real adlibs: side energy -228 to
// -241 dB at 140% and at 190% width). Channels that are the same to within 1% of the power are now treated as the mono source they are.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js/fxrack-dsp.js"), "utf8"), { filename: "fxrack-dsp.js" });
const IM = g.VLFx.P.imager, sr = 44100, n = sr * 4;
let bad = 0; const check = (nm, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + nm + (x ? "  " + x : "")); };
let seed = 3; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
const voice = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr; voice[i] = 0.2 * (Math.sin(2 * Math.PI * 440 * t) + 0.6 * Math.sin(2 * Math.PI * 880 * t) + 0.4 * Math.sin(2 * Math.PI * 1320 * t)) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)) + 0.002 * rnd(); }
const p0 = Object.assign({}, ...IM.params.map((q) => ({ [q.k]: q.def })));
const sideMid = (c) => { let m = 0, s = 0; for (let i = 0; i < c[0].length; i++) { const a = (c[0][i] + c[1][i]) / 2, d = (c[0][i] - c[1][i]) / 2; m += a * a; s += d * d; } return 10 * Math.log10((s + 1e-20) / (m + 1e-20)); };
const monoLoss = (c, ref) => { let pm = 0, pr = 0; for (let i = 0; i < c[0].length; i++) { const a = (c[0][i] + c[1][i]) / 2; pm += a * a; pr += ref[i] * ref[i]; } return 10 * Math.log10(pm / pr); };
const run = (ch, o) => IM.process(ch.map((x) => Float32Array.from(x)), sr, Object.assign({}, p0, o)).channels;

const dual = [voice, Float32Array.from(voice)], one = [voice];
const rd = run(dual, { width: 140 }), r1 = run(one, { width: 140 });
check("a mono recording saved as a stereo file (identical channels) is now widened", sideMid(dual) < -100 && sideMid(rd) > -8, "side over mid " + sideMid(dual).toFixed(0) + " -> " + sideMid(rd).toFixed(1) + " dB");
check("it is widened just as a true one-channel file is (same path)", Math.abs(sideMid(rd) - sideMid(r1)) < 0.5, sideMid(rd).toFixed(1) + " vs " + sideMid(r1).toFixed(1) + " dB");
check("and it stays safe in mono: summing left and right loses under 1 dB", Math.abs(monoLoss(rd, voice)) < 1, monoLoss(rd, voice).toFixed(2) + " dB");
check("channels that differ by under 1% of the power (a rounding-level difference) count as the same", (() => { const b = Float32Array.from(voice); for (let i = 0; i < n; i++) b[i] += 0.001 * rnd(); return sideMid(run([voice, b], { width: 140 })) > -8; })());
// a genuinely stereo recording keeps the stereo path
const st = [voice, (() => { const d = new Float32Array(n); for (let i = 12; i < n; i++) d[i] = 0.9 * voice[i - 12]; return d; })()];
const s0 = sideMid(st), s140 = sideMid(run(st, { width: 140 })), s100 = sideMid(run(st, { width: 100 }));
check("a genuinely stereo recording is still handled as stereo: 100% leaves it alone, 140% widens it by about 3 dB", Math.abs(s100 - s0) < 0.6 && s140 > s0 + 2 && s140 < s0 + 4, s0.toFixed(1) + " / " + s100.toFixed(1) + " / " + s140.toFixed(1) + " dB");
check("silence (or a take with no signal at all) does not crash and stays silent", (() => { const z = run([new Float32Array(1000), new Float32Array(1000)], { width: 140 }); return z[0].every((v) => v === 0) && z[1].every((v) => v === 0); })());
check("the bass stays in the middle (mono below 150 Hz): a 60 Hz tone gets no side signal", (() => { const b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = 0.3 * Math.sin(2 * Math.PI * 60 * i / sr); const o = run([b, Float32Array.from(b)], { width: 140 }); return sideMid(o) < -15; })(), "side over mid " + (() => { const b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = 0.3 * Math.sin(2 * Math.PI * 60 * i / sr); return sideMid(run([b, Float32Array.from(b)], { width: 140 })).toFixed(1); })() + " dB");
console.log(bad ? "\n" + bad + " FAILED" : "\nall backing width checks passed"); process.exit(bad ? 1 : 0);
