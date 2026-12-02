"use strict";
// A quiet phone take with hiss (v2.29.1). Two things went wrong on a real BandLab recording from a phone:
//   1. the cleaner called it "already clean" because its hiss floor was low in absolute terms (-64 dBFS), although the hiss sat only ~30 dB under the voice;
//   2. the compressors (with make-up gain) then lifted the hiss between lines by ~29 dB while the singing rose by ~17 dB.
// Checks: the cleaner judges the gap under the voice, not the floor alone; the guard after the compressors decides from how far the gap closed.
// (The whole thing on a real recording is in tests/e2e/noisypipe.js.)
const fs = require("fs"), path = require("path"), vm = require("vm"), S = require("./synth-voice");
const g = globalThis; g.window = g; g.self = g;
const prepSrc = fs.readFileSync(path.join(__dirname, "../js/prep.js"), "utf8");
vm.runInThisContext(prepSrc.slice(prepSrc.indexOf("function createDenoiseEngine"), prepSrc.indexOf("function createPrepEngine")) + "\nglobalThis.createDenoiseEngine = createDenoiseEngine;");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js/mixbrain.js"), "utf8"), { filename: "mixbrain.js" });
const MB = g.VLMixBrain;
let bad = 0; const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x ? "  " + x : "")); if (!c) bad++; };
const db = (v) => 20 * Math.log10(Math.max(v, 1e-12));

// ---- a phone take: sung phrases with short gaps, singing at about -32 dBFS, hiss at -64 dBFS (gap ~32 dB)
function take(hissDb) {
  const sr = 44100, v = S.render(S.sung(130, 7, 12), { tract: 1, seed: 3, noise: 0 }).x;
  const seg = Math.round(3 * sr), gap = Math.round(0.9 * sr), out = new Float32Array(seg * 4 + gap * 3);
  for (let k = 0; k < 4; k++) out.set(v.subarray(Math.round(1 * sr), Math.round(1 * sr) + seg), k * (seg + gap));
  let e = 0, n = 0; for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 1e-4) { e += out[i] * out[i]; n++; }
  const k = Math.pow(10, -32 / 20) / Math.sqrt(e / n), nz = Math.pow(10, hissDb / 20) * Math.sqrt(3); let s = 11;
  for (let i = 0; i < out.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; out[i] = out[i] * k + (s / 4294967296 * 2 - 1) * nz; }
  return { x: out, sr };
}
const O = { maxReductionDb: 7, pauseReductionDb: 12, oversubtract: 1.25, cleanBelowDb: -55 };

const noisy = take(-64), clean = take(-88);
const old = createDenoiseEngine().process([noisy.x], noisy.sr, O);
ok(old.applied === false && /already clean/.test(old.reason), "old rule (floor only): a hiss at -64 dBFS is called 'already clean' and left alone", old.reason);
const fixed = createDenoiseEngine().process([noisy.x], noisy.sr, Object.assign({ cleanGapDb: 38 }, O));
ok(fixed.applied === true, "new rule: the same take is cleaned because the hiss is only ~32 dB under the voice", fixed.reason || "applied");
const quiet = createDenoiseEngine().process([clean.x], clean.sr, Object.assign({ cleanGapDb: 38 }, O));
ok(quiet.applied === false && /already clean/.test(quiet.reason), "a take that really is clean (hiss -88 dBFS, 56 dB under the voice) is still left alone", quiet.reason);
ok(/dB under the singing/.test(quiet.reason || ""), "and the reason says how far under the singing the noise is");
// the voice itself is not touched by more than the cleaner's own cap
if (fixed.applied) {
  const y = fixed.channels[0], seg = Math.round(3 * noisy.sr); let a = 0, b = 0; for (let i = Math.round(0.5 * noisy.sr); i < Math.round(2.5 * noisy.sr); i++) { a += noisy.x[i] * noisy.x[i]; b += y[i] * y[i]; }
  ok(Math.abs(db(Math.sqrt(b / a))) < 1.5, "the singing keeps its level through the cleaner (" + db(Math.sqrt(b / a)).toFixed(2) + " dB)");
}

// ---- the decision after the compressors
const guard = (before, after, busy) => MB.noiseGuard({ beforeDb: before, afterDb: after, vibe: { busy: busy == null ? 0.5 : busy }, beatMs: 526 });
const realCase = guard(33, 19);
ok(realCase.use === true && realCase.easeDb >= 1.5 && realCase.easeDb <= 9, "the real case (33 dB before the compressors, 19 after): act, by easing the compressors", "ease " + realCase.easeDb + " dB");
ok(/only 19 dB under the singing/.test(realCase.note) && /it was 33 dB before/.test(realCase.note), "and it says what it heard, in numbers");
ok(realCase.releaseMs >= 300 && realCase.releaseMs <= 700, "the gate for what is left lets go in time with the beat, never fast (" + realCase.releaseMs + " ms)");
ok(guard(46, 38).use === false, "a clean take that kept a big gap is left alone");
ok(guard(24, 22).use === false, "compressors that took only 2 dB of gap are not worth a correction");
ok(guard(30, 26, 0).use === false, "a gap that is still wide enough for the song is left alone");
ok(guard(36, 22, 0).easeDb > guard(36, 22, 1).easeDb || guard(36, 22, 1).use === false, "a full beat hides more hiss than an empty one, so it needs less correction");
ok(guard(40, 10).easeDb <= 9 && guard(40, 10).easeDb >= 1.5, "the correction is capped (it never un-compresses the take completely)", "ease " + guard(40, 10).easeDb);
ok(realCase.gate(0.5) === 0 && realCase.gate(4) === 4 && realCase.gate(25) === 10, "what is left to win back goes to the gate: nothing under 2 dB, never more than 10 dB");
ok(MB.noiseGuard(null).use === false && MB.noiseGuard({ beforeDb: NaN, afterDb: 10 }).use === false && MB.noiseGuard({}).use === false, "no reading, no action");
console.log(bad ? bad + " FAILED" : "all noise guard checks passed"); process.exit(bad ? 1 : 0);
