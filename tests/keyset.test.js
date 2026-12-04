"use strict";
// A key you set yourself (Studio "set by you") or the Beat Lab told us is the truth.
// Studio Autopilot must tune to it even when the singing looks like another key.
// v2.31.1: a key that was only "listened" is NOT corrected by the singing either: the tune target is the beat's key, every time
// (the singing is used for a key only when the beat has none; see tests/autokey.test.js).
const fs = require("fs"), path = require("path"), vm = require("vm"), S = require("./synth-voice");
const g = globalThis; g.window = g; g.self = g;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
load("fxrack-dsp.js"); load("voiceid.js"); load("fxbrain.js");

(async () => {
  let bad = 0;
  const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + name + (extra ? "  " + extra : "")); };

  // A clear A-minor tune: A C D E G with plenty of repetition, so the singing itself says "A minor".
  const PH = [[0, 2, 3, 2, 0], [7, 8, 7, 5, 3], [3, 5, 7, 5, 3, 2, 0], [0, 3, 7, 3, 0], [0, 2, 3, 5, 7], [7, 5, 3, 2, 0]];
  const plan = []; let t = 0.4, k = 0;
  PH.forEach((ph) => {
    ph.forEach((d) => {
      const m = 57 + 12 + d;
      plan.push({ t0: t, dur: 0.5, vowel: k++ % 5, hz: (tt) => S.midiHz(m + 0.15 * Math.sin(2 * Math.PI * 5.5 * tt) * Math.min(1, tt / 0.2)) });
      t += 0.53;
    });
    t += 0.5;
  });
  const { x, sr } = S.render(plan, { tract: 1.1, sibHz: 6500, seed: 3, noise: 0.0005 });
  const mk = (rootPc, scale, src) => ({ bpm: 100, key: { rootPc, scale, label: "k", refCents: 0 }, genreId: "afrobeats", busy: 0.5, bright: 0.5, space: 0.5, source: { key: src } });

  for (const [rp, sc] of [[1, "minor"], [6, "major"], [5, "major"]]) {
    for (const src of ["set by you", "Beat Lab"]) {
      const r = await VLBrain.analyzeClip([x], sr, { type: "main", style: "polished", beat: mk(rp, sc, src) });
      check("kept the " + src + " key " + rp + " " + sc, r.key.rootPc === rp && r.key.scale === sc, "-> " + r.key.rootPc + " " + r.key.scale);
    }
  }
  // A key that was only listened is not overruled by the singing either (v2.31.1): the vocal is moved into the beat's key.
  {
    const r = await VLBrain.analyzeClip([x], sr, { type: "main", style: "polished", beat: mk(1, "minor", "listened") });
    check("a listened key is NOT replaced by the key of the singing", r.key.rootPc === 1 && r.key.scale === "minor", "-> " + r.key.rootPc + " " + r.key.scale);
  }

  // The Pipeline's own decision (autodecide) must also leave a key you set, or one from the Beat Lab, alone.
  {
    const AD = require("../js/autodecide.js");
    const fsm = { rootPc: 6, scale: "Minor", tonicConfidence: 0.35 }, aMaj = { rootPc: 9, scale: "Major", tonicConfidence: 0.9 };
    check("Pipeline may only RENAME a merely listened key to its relative key (same seven notes: F# minor / A major)", AD.keyDecision({ beat: fsm, singer: aMaj, notes: 40 }).change === true);
    check("Pipeline never switches a listened key to a different key", AD.keyDecision({ beat: fsm, singer: { rootPc: 0, scale: "Major", tonicConfidence: 0.9 }, notes: 40 }).change === false);
    for (const src of ["set by you", "Beat Lab"]) check("Pipeline never overrides a '" + src + "' key", AD.keyDecision({ beat: Object.assign({ source: src }, fsm), singer: aMaj, notes: 40 }).change === false);
  }

  console.log(bad ? bad + " problem(s)" : "all as expected");
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
