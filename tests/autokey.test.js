"use strict";
// Autopilot tunes to the key of the BEAT, every time (v2.31.1). What the singer sang never decides where the notes go.
//   A. PhraseBrain "keyOnly": rapped lines are still found, but no sung line keeps a note outside the beat's key.
//   B. The real tune engine with those zones: sung notes outside the key (blue note, a lift to the 4th, a major colour) land ON the beat's key.
//   C. Studio Autopilot (fxbrain): a beat key that was only listened, or is unsure, is NOT replaced by the key of the singing; every note it
//      plans lands on a note of the beat's key; with no beat key at all it still works out one from the singing (and says so).
//   D. The Pipeline's own key decision only ever relabels a major key and its relative minor (the same seven notes), never another key.
const fs = require("fs"), path = require("path"), vm = require("vm"), S = require("./synth-voice");
const PB = require("../js/phrasebrain.js"), AD = require("../js/autodecide.js");
let bad = 0; const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x ? "   " + x : "")); if (!c) bad++; };

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const maskOf = (root, set) => { const m = new Array(12).fill(false); set.forEach((d) => { m[(root + d) % 12] = true; }); return m; };
const MINOR = [0, 2, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
const distToMask = (midi, mask) => { let best = 6; const pc = ((midi % 12) + 12) % 12; for (let k = 0; k < 12; k++) if (mask[k]) { const d = Math.abs(pc - k), dd = Math.min(d, 12 - d); if (dd < best) best = dd; } return best * 100; };

// ---------------------------------------------------------------- the singer: a song in A minor whose lines wander out of the key on purpose
const eng = S.loadTuneEngine(), A = 45;
const LINES = [
  { name: "in key", deg: [0, 3, 7, 5, 3, 0], dur: 0.5 },
  { name: "blue note", deg: [0, 3, 5, 6, 6, 7, 5, 3, 0], dur: 0.45 },
  { name: "lift to the 4th", deg: [5, 8, 12, 13, 13, 10, 8, 5], dur: 0.5 },
  { name: "rapped", rap: true },
  { name: "major colour", deg: [0, 4, 7, 9, 9, 7, 4, 0], dur: 0.5 }
];
function sing(rootMidi, lines, seed) {
  const r = rng(seed), plan = [], truth = []; let t = 0.3;
  lines.forEach((L) => {
    if (L.rap) { for (let k = 0; k < 14; k++) { const m0 = rootMidi + 3 + (r() * 2 - 1) * 2, sl = (r() * 2 - 1) * 4, d = 0.13; plan.push({ t0: t, dur: d, vowel: k % 5, hz: (tt) => S.midiHz(m0 + sl * (tt / d - 0.5)) }); t += 0.16; } }
    else L.deg.forEach((d, k) => { const m = rootMidi + d + (r() * 2 - 1) * 0.22, dur = L.dur; plan.push({ t0: t, dur, vowel: k % 5, hz: () => S.midiHz(m) }); truth.push({ t0: t, t1: t + dur, midi: rootMidi + d, line: L.name }); t += dur + 0.02; });
    t += 0.8;
  });
  const o = S.render(plan, { tract: 1, sibHz: 5400, seed: 3, breath: 0.02 });
  return { x: o.x, sr: o.sr, truth };
}
const voc = sing(A, LINES, 4);
const trk = eng.trackClean(voc.x, voc.sr), notes = eng.segmentNotes(trk.midi), hopSec = trk.hop / voc.sr;
const key = { rootPc: 9, scale: "minor" }, KEYMASK = maskOf(9, MINOR);

// ---------------------------------------------------------------- A. PhraseBrain keyOnly
const free = PB.analyze({ notes, hopSec, key, refCents: 0, totalSec: voc.x.length / voc.sr });
const only = PB.analyze({ notes, hopSec, key, keyOnly: true, refCents: 0, totalSec: voc.x.length / voc.sr });
ok(free.summary.changedKey >= 3, "(control) without keyOnly the brain lets lines keep their own notes", free.summary.changedKey + " lines");
ok(only.summary.changedKey === 0 && only.phrases.every((p) => p.setId === "key"), "keyOnly: no line keeps a note outside the beat's key", only.summary.changedKey + " lines");
const sameMask = (z) => z.scale === PB.maskString(KEYMASK);
ok(only.zones.every(sameMask), "keyOnly: every zone holds exactly the seven notes of the beat's key");
ok(only.phrases.some((p) => p.delivery === "rapped") && only.zones.filter((z) => z.strength === 0).length === free.zones.filter((z) => z.strength === 0).length, "keyOnly: the rapped line is still found and left as performed");
ok(only.keyCoverage === free.keyCoverage && only.globalMismatch === false, "keyOnly: the same coverage reading is kept for the rest of the pipeline", "coverage " + only.keyCoverage.toFixed(2));

// ---------------------------------------------------------------- B. the real engine: do the notes land ON the key?
const base = { rootPc: 9, scale: "minor", refCents: 0, strength: 1, retuneMs: 20, minRetuneMs: 20, flatten: 0.4, natural: true, adaptive: true, selective: true, selectiveCents: 6, selectiveSoftCents: 14, spokenSung: false };
function landing(audio, lines) {                                  // for every designed note of the given lines: how far the tuned note sits from the nearest note of the beat's key
  const tr2 = eng.trackClean(audio, voc.sr), out = [];
  voc.truth.filter((n) => lines.indexOf(n.line) >= 0).forEach((n) => {
    const v = []; for (let k = 0; k < tr2.midi.length; k++) { const ts = k * hopSec; if (ts > n.t0 + 0.12 && ts < n.t1 - 0.05 && !isNaN(tr2.midi[k])) v.push(tr2.midi[k]); }
    v.sort((a, b) => a - b); if (v.length) out.push({ line: n.line, off: distToMask(v[v.length >> 1], KEYMASK), designed: distToMask(n.midi, KEYMASK) });
  });
  return out;
}
const SUNG = ["in key", "blue note", "lift to the 4th", "major colour"];
const before = landing(voc.x, SUNG);
const tuned = eng.process([Float32Array.from(voc.x)], voc.sr, Object.assign({}, base, { zones: only.zones }), () => {});
const after = landing(tuned.audio.tuned[0], SUNG);
const within = (a, c) => a.length ? 100 * a.filter((q) => q.off <= c).length / a.length : 0;
const outside = before.filter((q) => q.designed >= 99);          // the notes the singer put OUTSIDE the key on purpose (the blue note, the lifted 4th's B-flat, the major third...)
const outAfter = after.filter((q) => q.designed >= 99);
ok(outside.length >= 6, "(control) the singer really sang notes outside the beat's key", outside.length + " notes");
ok(within(outAfter, 25) >= 85, "those off-key notes were pulled onto the beat's key (within a quarter-tone of a key note)", within(outAfter, 25).toFixed(0) + "% (as sung " + within(outside, 25).toFixed(0) + "%)");
ok(within(after, 25) >= 90, "all sung notes: " + within(after, 25).toFixed(0) + "% within 25 cents of a note of the beat's key (as sung " + within(before, 25).toFixed(0) + "%)");
ok(within(after, 10) >= 75, "all sung notes: " + within(after, 10).toFixed(0) + "% within 10 cents of a note of the beat's key (as sung " + within(before, 10).toFixed(0) + "%)");
console.log("   mean distance from the key after tuning: " + (after.reduce((s, q) => s + q.off, 0) / after.length).toFixed(1) + " cents (as sung " + (before.reduce((s, q) => s + q.off, 0) / before.length).toFixed(1) + ")");

// ---------------------------------------------------------------- C. Studio Autopilot in Node
const g = globalThis; g.window = g; g.self = g;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
load("fxrack-dsp.js"); load("voiceid.js"); load("phrasebrain.js"); load("fxbrain.js");
const mk = (rootPc, scale, extra) => ({ bpm: 100, key: { rootPc, scale, label: "k", refCents: 0 }, genreId: "afrobeats", busy: 0.5, bright: 0.5, space: 0.5, ...(extra || {}) });
const planInKey = (r, rootPc, scale) => { const mask = maskOf(rootPc, scale === "minor" ? MINOR : MAJOR); return r.notePlan && r.notePlan.notes && r.notePlan.notes.length > 0 && r.notePlan.notes.every((n) => mask[((Math.round(n.to) % 12) + 12) % 12]); };

(async () => {
  // C1. a beat key that was only listened (F# minor), a vocal that is clearly in A minor: the target stays F# minor
  const am = (() => { const PH = [[0, 2, 3, 2, 0], [7, 8, 7, 5, 3], [3, 5, 7, 5, 3, 2, 0], [0, 3, 7, 3, 0], [0, 2, 3, 5, 7], [7, 5, 3, 2, 0]], plan = []; let t = 0.4, k = 0; PH.forEach((ph) => { ph.forEach((d) => { const m = 57 + 12 + d; plan.push({ t0: t, dur: 0.5, vowel: k++ % 5, hz: (tt) => S.midiHz(m + 0.15 * Math.sin(2 * Math.PI * 5.5 * tt) * Math.min(1, tt / 0.2)) }); t += 0.53; }); t += 0.5; }); return S.render(plan, { tract: 1.1, sibHz: 6500, seed: 3, noise: 0.0005 }); })();
  for (const [name, beat] of [
    ["a listened F# minor", mk(6, "minor", { source: { key: "listened" } })],
    ["an unsure F# minor (confidence 20%)", mk(6, "minor", { source: { key: "listened" }, keyConfidence: 0.2 })],
    ["an ambiguous F# minor", mk(6, "minor", { source: { key: "listened" }, keyConfidence: 0.4, keyAmbiguous: true })]
  ]) {
    const r = await VLBrain.analyzeClip([am.x], am.sr, { type: "main", style: "polished", beat });
    ok(r.key.rootPc === 6 && r.key.scale === "minor", "Studio Autopilot keeps the beat's key on " + name + " even though the singing is in A minor", "-> " + r.key.rootPc + " " + r.key.scale);
    ok(planInKey(r, 6, "minor"), "   and every note it plans lands on a note of F# minor", r.notePlan ? r.notePlan.notes.length + " notes, move " + (r.notePlan.shift || 0) : "no plan");
  }
  // C2. notes sung outside the beat's key (blue note, lift to the 4th, major colour) are planned INTO the key, not kept
  {
    const beat = mk(9, "minor", { source: { key: "listened" }, keyConfidence: 0.3 });
    const r = await VLBrain.analyzeClip([voc.x], voc.sr, { type: "main", style: "polished", beat });
    ok(r.key.rootPc === 9 && r.key.scale === "minor", "Studio Autopilot on the wandering vocal keeps A minor");
    ok(planInKey(r, 9, "minor"), "   and plans every note onto a note of A minor (no line keeps its own colour notes)", r.notePlan ? r.notePlan.notes.length + " notes" : "no plan");
    ok(r.lineInfo && r.lineInfo.summary.changedKey === 0, "   the line-by-line listening lets no line change key", r.lineInfo ? String(r.lineInfo.summary.changedKey) : "none");
    const t = r.chain.find((c) => c.id === "tune" || (c.plugin || c.type) === "tune");
    ok(!t || (t.params || t.p || {}).lines === "key only" || JSON.stringify(t).indexOf("key only") >= 0, "   and the tuner step that follows is set to \"key only\"");
  }
  // C3. no beat key at all: the singing is the only thing to go on, and the report says so
  {
    const r = await VLBrain.analyzeClip([am.x], am.sr, { type: "main", style: "polished", beat: Object.assign(mk(0, "major"), { key: null }) });
    ok(r.key && r.key.rootPc === 9 && r.key.scale === "minor", "with no key in the beat it works one out from the singing (A minor here)", r.key ? r.key.label : "none");
    ok(/no readable key/.test(JSON.stringify(r.findings)), "   and says it did");
  }
  // C4. a key you set stays exact (the old guarantee)
  {
    const r = await VLBrain.analyzeClip([am.x], am.sr, { type: "main", style: "polished", beat: mk(1, "minor", { source: { key: "set by you" } }) });
    ok(r.key.rootPc === 1 && r.key.scale === "minor", "a key you set is still used exactly");
  }

  // ---------------------------------------------------------------- D. the Pipeline's key decision never switches to another key
  const fsm = { rootPc: 6, scale: "Minor", tonicConfidence: 0.2 }, aMin = { rootPc: 9, scale: "Minor", tonicConfidence: 0.95 }, aMaj = { rootPc: 9, scale: "Major", tonicConfidence: 0.95 };
  ok(AD.keyDecision({ beat: fsm, singer: aMin, notes: 80 }).change === false, "Pipeline: F# minor vs a singer in A minor (different notes): the beat's key stays");
  ok(AD.keyDecision({ beat: fsm, singer: { rootPc: 0, scale: "Major", tonicConfidence: 0.95 }, notes: 80 }).change === false, "Pipeline: F# minor vs a singer in C major (different notes): the beat's key stays");
  ok(AD.keyDecision({ beat: fsm, singer: aMaj, notes: 80 }).change === true, "Pipeline: F# minor vs A major is the same seven notes (relative keys): only the name may change");
  ok(AD.keyDecision({ beat: { rootPc: 0, scale: "Major", tonicConfidence: 0.3 }, singer: aMin, notes: 80 }).change === true, "Pipeline: C major vs A minor is the same seven notes, so only the NAME may change (the tuning notes are identical)");
  ok(JSON.stringify(maskOf(0, MAJOR)) === JSON.stringify(maskOf(9, MINOR)), "   (C major and A minor are the same pitch classes, so the tuner is given the same notes either way)");

  console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
