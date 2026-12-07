"use strict";
// v2.33.0: the key check after the master (js/keylisten.js + keyListen in js/pitchcorrect.js).
// The voices are SYNTHETIC (tests/synth-voice.js): a regression check that the numbers and the words are right, not a promise about real singers.
const V = require("./synth-voice.js"), KL = require("../js/keylisten.js");
let pass = 0, fail = 0; const ok = (c, name, extra) => { if (c) pass++; else fail++; console.log((c ? "PASS " : "FAIL ") + name + (extra ? "   " + extra : "")); };
const eng = V.loadTuneEngine();

// ---------- 1. the words, from crafted numbers (no audio) ----------
const base = { voicedSec: 40, notes: 60, notesInKey: 58, inKeyPct: 97, within25Pct: 90, medianCents: 6, noteMedianCents: 6, outOfKey: [] };
const keyAb = { rootPc: 8, scale: "major" };
{
  const j = KL.judge({ key: keyAb, finished: base, tuned: true });
  ok(j.status === "in-key" && /sits in the beat's key/.test(j.lines[0]) && /G# major/.test(j.lines[0]) && /F minor/.test(j.lines[0]), "in key: says so, names the key and its relative", j.lines[0]);
  ok(j.numbers.inKeyPct === 97 && j.numbers.key === "G# major", "in key: carries the numbers");
}
{
  const j = KL.judge({ key: { rootPc: 5, scale: "minor" }, finished: base, tuned: true });
  ok(/F minor/.test(j.lines[0]) && /G# major/.test(j.lines[0]), "a minor key names its relative major");
}
{
  const j = KL.judge({ key: keyAb, finished: Object.assign({}, base, { inKeyPct: 74, outOfKey: [{ pc: 9, share: 0.14 }, { pc: 6, share: 0.08 }, { pc: 4, share: 0.01 }] }), tuned: true });
  ok(j.status === "off-key" && /only 74%/.test(j.lines[0]) && /A 14%/.test(j.lines[0]) && /F# 8%/.test(j.lines[0]) && !/E 1%/.test(j.lines[0]), "off key: names the notes that are out (above 3%), not the tiny ones", j.lines[0]);
  ok(/tuner left these alone/.test(j.lines[0]), "off key after tuning: says the tuner left them");
  const u = KL.judge({ key: keyAb, finished: Object.assign({}, base, { inKeyPct: 74 }), tuned: false });
  ok(/not tuned/.test(u.lines[0]), "off key, not tuned: says the voice was not tuned");
}
{
  const finished = Object.assign({}, base, { inKeyPct: 99 });
  const fit = { selectedPct: 0.46, bestPct: 0.93, best: [{ root: 5, scale: "minor", pct: 0.93 }, { root: 8, scale: "major", pct: 0.93 }] };
  const j = KL.judge({ key: { rootPc: 2, scale: "major" }, finished, tuned: true, raw: { fit, inKeyPct: 46 } });
  ok(j.status === "doubt" && /^Key check, doubt/.test(j.lines[0]) && /93% of your notes fit F minor \/ G# major but only 46% fit D major/.test(j.lines[0]), "doubt: the voice fits another key clearly better, said first", j.lines[0]);
  ok(/may have been bent/.test(j.lines[0]), "doubt after tuning: says notes may have been bent");
  const t = KL.judge({ key: { rootPc: 2, scale: "major" }, finished, tuned: true, raw: { fit, inKeyPct: 46 }, transposed: true });
  ok(t.status === "in-key" && !t.lines.some((l) => /doubt/.test(l)), "no doubt when the tuner moved the whole voice into the key on purpose");
  const weak = KL.judge({ key: { rootPc: 2, scale: "major" }, finished, tuned: true, raw: { fit: { selectedPct: 0.5, bestPct: 0.68, best: [{ root: 0, scale: "major", pct: 0.68 }] }, inKeyPct: 50 } });
  ok(weak.status === "in-key", "no doubt when the voice is in no key clearly (best fit only 68%)");
  const close = KL.judge({ key: keyAb, finished, tuned: true, raw: { fit: { selectedPct: 0.9, bestPct: 0.95, best: [{ root: 3, scale: "major", pct: 0.95 }] }, inKeyPct: 90 } });
  ok(close.status === "in-key" && !close.lines.some((l) => /doubt/.test(l)), "no doubt when the beat's key is only a few points behind the best");
  const good = KL.judge({ key: keyAb, finished, tuned: true, raw: { fit: { selectedPct: 0.91, bestPct: 0.92, best: [{ root: 8, scale: "major", pct: 0.92 }] }, inKeyPct: 91 } });
  ok(/no other key fits it better/.test(good.lines[1] || ""), "the voice as recorded agrees with the key: says so", good.lines[1]);
  const poor = KL.judge({ key: keyAb, finished, tuned: true, raw: { fit: { selectedPct: 0.46, bestPct: 0.5, best: [{ root: 3, scale: "major", pct: 0.5 }] }, inKeyPct: 46 } });
  ok(!/good reading/.test(poor.lines.join(" ")), "never calls the key a good reading for a voice that mostly did not fit it");
}
{
  ok(KL.judge({ key: keyAb, finished: Object.assign({}, base, { voicedSec: 2 }), tuned: true }).status === "skipped", "under 4 s of voice: not judged");
  ok(KL.judge({ key: keyAb, finished: Object.assign({}, base, { notes: 5 }), tuned: true }).status === "skipped", "under 8 held notes: not judged");
  ok(KL.judge({ key: keyAb, finished: Object.assign({}, base, { notes: 12, voicedSec: 60 }), tuned: true }).status === "skipped", "speech-like (0.2 held notes a second): not judged");
  ok(KL.judge({ key: keyAb, finished: null }).status === "skipped", "no voice: not judged, no crash");
  ok(KL.judge({ key: null, finished: base }).status === "no-key", "no key known: says so");
  ok(KL.judge({}).status === "no-key" && KL.judge().status === "no-key", "empty input: no crash");
}

// ---------- 2. real tracking on synthetic voices ----------
const hz = 174.61 * 2;                                                              // F, so the song is in F minor / G# major (Ab major): the Greatness case
const sung = V.render(V.sung(hz, 3, 20), { seed: 1 }), rapped = V.render(V.rapped(hz, 5, 20), { seed: 2 });
const listen = (v, key, tune, o) => {
  let ch = [v.x], ex = null;
  if (tune) { ex = eng.process([v.x], v.sr, Object.assign({ rootPc: key.rootPc, scale: key.scale, refCents: 0, exact: true, selective: false, vibratoAmount: 0, strength: 1, flatten: 0.85 }, o || {})); ch = ex.audio.tuned; }
  const finished = eng.keyListen(ch, v.sr, { rootPc: key.rootPc, scale: key.scale, refCents: 0 });
  return { finished, j: KL.judge({ key, finished, tuned: !!tune, raw: ex ? { fit: ex.keyFit, inKeyPct: ex.stats.original.inKeyPct } : null, transposed: !!(ex && (ex.transposeAuto || ex.transposeManual)) }), ex };
};
{
  const r = listen(sung, keyAb, true);
  ok(r.finished.inKeyPct >= 97 && r.finished.noteMedianCents <= 5, "tuned to G# major: the finished voice reads in key and on the note", `inKey ${r.finished.inKeyPct.toFixed(0)}%, ${r.finished.noteMedianCents.toFixed(1)} cents`);
  ok(r.j.status === "in-key", "tuned to the right key: in key", r.j.lines.join(" | "));
  const rel = listen(sung, { rootPc: 5, scale: "minor" }, true);
  ok(Math.abs(rel.finished.inKeyPct - r.finished.inKeyPct) < 0.5, "F minor and G# major give the same reading (the same seven notes)", `${rel.finished.inKeyPct.toFixed(1)} vs ${r.finished.inKeyPct.toFixed(1)}`);
}
{
  const r = listen(sung, keyAb, false);
  ok(r.finished.inKeyPct < 92 && r.finished.inKeyPct > 60, "an untuned voice that wanders off the notes reads below the in-key line", r.finished.inKeyPct.toFixed(0) + "%");
  ok(r.j.status === "off-key" && /not tuned/.test(r.j.lines[0]), "untuned, off the notes: off key, says it was not tuned");
}
{
  const r = listen(sung, { rootPc: 2, scale: "major" }, false);
  ok(r.j.status === "off-key" && r.j.lines.some((l) => /^Key check, doubt/.test(l) && /fit F minor \/ G# major/.test(l)), "the right voice against the WRONG key (D major): doubt names the keys that fit it", r.j.lines.join(" | "));
  const t = listen(sung, { rootPc: 2, scale: "major" }, true, { autoTranspose: false });
  ok(t.finished.inKeyPct >= 97, "tuned to the wrong key it reads in key: a good tuning number alone does not prove the key", t.finished.inKeyPct.toFixed(0) + "%");
  ok(t.j.status === "doubt" && /^Key check, doubt/.test(t.j.lines[0]), "...but the voice as recorded raises the doubt, said first", t.j.lines[0].slice(0, 90));
}
{
  const r = listen(rapped, keyAb, false);
  ok(r.j.status === "skipped" && r.finished.notes < 8, "a rapped voice is not judged against a key", `${r.finished.notes} held notes in ${r.finished.voicedSec.toFixed(0)} s`);
}
{
  const ch = [new Float32Array(44100 * 6)];
  const e = eng.keyListen(ch, 44100, { rootPc: 8, scale: "major" });
  ok(e.voicedFrames === 0 && KL.judge({ key: keyAb, finished: e }).status === "skipped", "silence: nothing to judge, no crash");
}
// ---------- 3. the hook (listen) and the worker path ----------
(async () => {
  let called = null;
  const tune = { keyListen: async (ch, sr, opt) => { called = opt; return eng.keyListen(ch, sr, opt); } };
  const r = await KL.listen([sung.x], sung.sr, { tune, key: { rootPc: 8, scale: "Major", refCents: 12, alsoAllow: [11] }, tuned: false });
  ok(called && called.rootPc === 8 && called.scale === "major" && called.refCents === 12 && called.alsoAllow[0] === 11, "listen passes the key, the tuning offset and the allowed notes to the tuner");
  ok(r && r.status && r.finished, "listen returns the verdict and the numbers");
  ok((await KL.listen([sung.x], sung.sr, { tune, key: null })).status === "no-key", "listen with no key: says so");
  ok((await KL.listen([sung.x], sung.sr, { tune: {}, key: keyAb })) === null, "listen without the tuner: null, no crash");
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
