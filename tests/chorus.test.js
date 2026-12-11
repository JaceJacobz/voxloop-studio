// v2.40.0: the FX Rack has a real Chorus plugin (VL Chorus), and the adlib "Wide chorus" look is that same chorus.
//   export NODE_PATH=$(npm root -g); node tests/chorus.test.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
load("fxrack-dsp.js"); load("autopolicy.js");
const Fx = g.VLFx, POL = g.VLAutoPolicy;
// the backing module with NO rack around it: its own copy of the chorus (the same sound)
const BKplain = require("../js/backing.js");
const sr = 44100, n = sr * 2;
const voice = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i / sr; voice[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)) + 0.1 * Math.sin(2 * Math.PI * 1320 * t); }
const rms = (x) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / x.length); };
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));
const maxDiff = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

(async () => {
  // ---- it is in the rack and Autopilot knows what to do with it
  check("VL Chorus is in the rack, in the Space group, with an icon", !!Fx.P.chorus && Fx.ORDER.indexOf("chorus") >= 0 && Fx.P.chorus.cat === "Space" && /p-chorus/.test(fs.readFileSync(path.join(__dirname, "../js/icons.js"), "utf8")));
  check("every plugin in the rack has a line in Autopilot's policy (chorus included)", POL.missing(Fx.ORDER).length === 0, POL.missing(Fx.ORDER).join(","));
  check("Autopilot treats it as a hand tool: never added to a clip, never changed", POL.modeOf("chorus") === "hand" && POL.isHand("chorus"));
  check("every preset stays inside the sliders' ranges", Object.entries(Fx.P.chorus.presets).every(([nm, pr]) => { const p = Fx.withPreset("chorus", nm); return Fx.P.chorus.params.every((q) => p[q.k] >= q.min && p[q.k] <= q.max); }));

  // ---- what it does
  const d = Fx.defaults("chorus");
  const out = (await Fx.P.chorus.process([voice], sr, d)).channels;
  check("a mono voice comes out stereo, the same length, no NaN", out.length === 2 && out[0].length === n && out.every((c) => c.every(Number.isFinite)));
  check("the two sides are not the same (the copies are spread)", maxDiff(out[0], out[1]) > 0.02, "max diff " + maxDiff(out[0], out[1]).toFixed(3));
  const flat = (await Fx.P.chorus.process([voice], sr, Object.assign({}, d, { spread: 0 }))).channels;
  check("spread 0 puts the same sound on both sides", maxDiff(flat[0], flat[1]) < 1e-6);
  const off = (await Fx.P.chorus.process([voice], sr, Object.assign({}, d, { mix: 0 }))).channels;
  check("chorus level 0 leaves the voice exactly as it was", maxDiff(off[0], voice) < 1e-7 && maxDiff(off[1], voice) < 1e-7);
  const lift = db(rms(out[0])) - db(rms(voice));
  check("at the default level it adds body without a big jump in loudness (under +2.5 dB)", lift > 0 && lift < 2.5, "+" + lift.toFixed(2) + " dB");
  for (const v of [2, 3, 4]) { const o = (await Fx.P.chorus.process([voice], sr, Object.assign({}, d, { voices: v }))).channels; check(v + " copies work and stay in the same loudness range", o[0].every(Number.isFinite) && Math.abs(db(rms(o[0])) - db(rms(voice)) - lift) < 1.2, "+" + (db(rms(o[0])) - db(rms(voice))).toFixed(2) + " dB"); }
  const still = (await Fx.P.chorus.process([voice], sr, Object.assign({}, d, { depth: 0.5 }))).channels, deep = (await Fx.P.chorus.process([voice], sr, Object.assign({}, d, { depth: 6 }))).channels;
  check("the drift depth changes the sound (the delay really moves)", maxDiff(still[0], deep[0]) > 0.02);
  const hi = new Float32Array(n); for (let i = 0; i < n; i++) hi[i] = 0.3 * Math.sin(2 * Math.PI * 9000 * i / sr);
  const bright = (await Fx.P.chorus.process([hi], sr, Object.assign({}, d, { mix: 100 }))).channels, dark = (await Fx.P.chorus.process([hi], sr, Object.assign({}, d, { mix: 100, tone: 3000 }))).channels;
  check("the tone control cuts the highs of the copies", db(rms(dark[0])) < db(rms(bright[0])) - 1.5, db(rms(bright[0])).toFixed(1) + " → " + db(rms(dark[0])).toFixed(1) + " dB");
  const st = (await Fx.P.chorus.process([voice, Float32Array.from(voice).map((x) => x * 0.5)], sr, d)).channels;
  check("a stereo clip keeps its own two sides under the copies", st.length === 2 && st[0].every(Number.isFinite));

  // ---- the adlib "Wide chorus" look is this chorus: same sound with and without the rack around the backing module
  const own = BKplain.chorus([voice], sr);
  check("the backing module's own copy and the rack's chorus make the same sound (within 1e-5)", maxDiff(own[0], out[0]) < 1e-5 && maxDiff(own[1], out[1]) < 1e-5, "max diff " + Math.max(maxDiff(own[0], out[0]), maxDiff(own[1], out[1])).toExponential(1));
  let called = 0; const stub = { util: { chorus: (c, r, o) => { called++; return [c[0], c[0]]; } } };
  g.VLFx = stub; const viaRack = BKplain.chorus([voice], sr); g.VLFx = Fx;
  check("with the rack loaded the adlib look calls the rack's chorus", called === 1 && viaRack[0] === voice);
  g.VLFx = stub; BKplain.chorus([voice], sr, { mix: 0.3 }); g.VLFx = Fx;
  check("a call with its own settings keeps using its own copy", called === 1);

  console.log(bad ? "\n" + bad + " FAILED" : "\nall passed"); process.exit(bad ? 1 : 0);
})();
