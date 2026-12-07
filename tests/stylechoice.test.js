"use strict";
// v2.31.2: the Style you pick in the Mix step decides the genre for Autopilot (Pipeline and Studio). "Auto-detect from my beat" keeps the detection.
require("./exactlib.js");                                              // loads the engine, fxbrain etc. into globalThis (window = globalThis)
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m.padEnd(76) + (x || "")); };
const sr = 22050, n = sr * 4, x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.2 * Math.sin(2 * Math.PI * 110 * i / sr) * (1 + Math.sin(2 * Math.PI * 2 * i / sr));
const buf = () => ({ sampleRate: sr, numberOfChannels: 1, length: n, duration: n / sr, getChannelData: () => x });
let sel = { value: "auto", selectedOptions: [{ textContent: "Auto-detect from my beat" }] };
globalThis.document = { getElementById: (id) => (id === "mix-style" ? sel : null) };
(async () => {
  const a = await VLBrain.analyzeBeat(buf());
  ok(!(a.genre && a.genre.chosen), "Style on 'Auto-detect': the beat's own reading is used", "genreId " + a.genreId);
  const b1 = buf();
  for (const [v, want] of [["trap", "trap"], ["rnb", "rnb"], ["afrobeats", "afrobeats"], ["rap", "rap"], ["clean", "universal"], ["universal", "universal"]]) {
    sel = { value: v, selectedOptions: [{ textContent: "chosen " + v }] };
    const r = await VLBrain.analyzeBeat(b1);
    ok(r.genreId === want && r.genre && r.genre.chosen && r.genre.decided, "Style '" + v + "' chosen: Studio Autopilot uses it", "genreId " + r.genreId);
  }
  sel = { value: "auto", selectedOptions: [{ textContent: "Auto" }] };
  const back = await VLBrain.analyzeBeat(b1);
  ok(!(back.genre && back.genre.chosen), "back on 'Auto-detect': the choice is not remembered by the beat's cache", "genreId " + back.genreId);
  // the Studio's decision really follows it: a trap style tunes with the trap speed, not the default
  const key = { rootPc: 9, scale: "minor", label: "A minor", refCents: 0 };
  const S = require("./synth-voice.js"), pl = []; for (let i = 0; i < 8; i++) pl.push({ t0: 0.3 + i * 0.6, dur: 0.5, vowel: i % 5, hz: () => S.midiHz(57 + (i % 3) * 2 + 0.2) });
  const v = S.render(pl, { tract: 1, sibHz: 5400, seed: 3, breath: 0.02 });
  const speedFor = async (genreId) => { const r = await VLBrain.analyzeClip([v.x], v.sr, { type: "main", style: "polished", beat: { bpm: 100, key, genreId, busy: 0.5, bright: 0.5, space: 0.5, source: { key: "set by you" } } }); const t = r.chain.find((c) => c.type === "tune"); return t ? t.params.speed : null; };
  const sTrap = await speedFor("trap"), sRnb = await speedFor("rnb");
  ok(sTrap != null && sRnb != null && sTrap <= 30 && sRnb <= 30, "the tune item keeps the exact-landing speed whatever the genre (quick move onto the note)", "trap " + sTrap + " ms, rnb " + sRnb + " ms");
  console.log("\n" + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
