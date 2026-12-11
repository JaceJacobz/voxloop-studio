"use strict";
// Studio lanes through the Pipeline (v2.40.0). Before, every Studio lane was mixed into ONE vocal and the Pipeline tuned and tightened that
// blend as if one person had sung it. Now the lead goes through alone and the backing lanes follow as stems.
// SYNTHETIC audio (tests/synth-song.js: an A-minor beat, a baritone lead a little off the notes and the grid, a harmony a third above sung "like a
// second singer", an adlib), so this checks the wiring and the arithmetic, not how any singer sounds.
//   1. the bookkeeping: which stems go with which version of the lead, the fallback, a stale stack ignored;
//   2. clean-up: the lead's time map is applied to every stem, so a harmony stays exactly where it was relative to the lead;
//   3. tuning: the stems are tuned one by one with the lead's key and settings (never its line-by-line zones) and its whole-vocal move;
//   4. the point of it all: tuning lead and harmony as one blended vocal corrects the harmony by the lead's amount (or the lead by the
//      harmony's); tuning them one by one lands each on its own note.
//   node tests/backingstack.test.js
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
load("prep.js"); g.createPrepEngine = createPrepEngine;
const Stack = require("../js/backingstack.js");
const Song = require("./synth-song");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

const song = Song.make({ seed: 5 }), sr = song.sr, eng = createTuneEngine();
const fakeBuf = (ch, rate) => ({ numberOfChannels: ch.length, length: ch[0].length, sampleRate: rate || sr, duration: ch[0].length / (rate || sr), getChannelData: (c) => ch[c] });
const sum = (a, b) => { const o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = a[i] + b[i]; return o; };

// ---- 1. the bookkeeping
{
  const lead = fakeBuf([song.lead]), stems = [{ id: "h", kind: "recorded", channels: [song.harm] }, { id: "b", kind: "built", degrees: 2, channels: null }];
  const state = { vocalBuffer: lead, studioStack: { split: { leadSec: lead.duration, stems } } };
  check("a stack whose lead is the Pipeline vocal is active", Stack.activeFor(state) === state.studioStack);
  check("a vocal loaded after Studio (another length) ignores the stack", Stack.activeFor({ vocalBuffer: fakeBuf([song.lead.subarray(0, 44100 * 3)]), studioStack: state.studioStack }) === null);
  check("no split, no stack", Stack.activeFor({ vocalBuffer: lead, studioStack: { leadReference: lead, extras: 2 } }) === null && Stack.activeFor({ vocalBuffer: lead }) === null);
  check("the raw lead has the raw stems", Stack.stemsFor(state, lead) === stems);
  const tuned = fakeBuf([song.lead]), newStems = Stack.withAudio(stems, { h: [song.harm] });
  Stack.remember(tuned, newStems);
  state.tunedVocal = tuned;
  const p = Stack.pick(state);
  check("pick: the newest lead and the stems that belong to it", p.lead === tuned && p.stems === newStems && p.stage === "current");
  check("withAudio keeps lane facts and swaps only the audio; built stems stay built", newStems[0].kind === "recorded" && newStems[1].kind === "built" && newStems[1].channels === null);
  const tuned2 = fakeBuf([song.lead]); state.tunedVocal = tuned2;                       // a tuned lead whose stem step never finished
  const p2 = Stack.pick(state);
  check("pick: a tuned lead with no stems falls back to the raw stems of the same length (they never disappear)", p2.lead === tuned2 && p2.stems === stems && p2.stage === "earlier");
  state.preparedVocal = fakeBuf([song.lead.subarray(0, song.lead.length - 5000)]); state.tunedVocal = fakeBuf([song.lead.subarray(0, song.lead.length - 5000)]);
  const p3 = Stack.pick(state);
  check("pick: stems of another length are never used (a stretched lead with no stretched stems says so instead of drifting)", p3.stems === null && p3.stage === "none");
  check("recorded(): only stems that carry audio are sent through clean-up and tuning", Stack.recorded(stems).length === 1 && Stack.recorded(stems)[0].id === "h");
}

// ---- 2. clean-up: every stem gets the lead's time map
{
  const prep = createPrepEngine(eng);
  const job = { channels: [Float32Array.from(song.lead)], stems: [{ id: "h", channels: [Float32Array.from(song.harm)] }], sr, beatMono: Float32Array.from(song.beat), bpm: song.bpm, offsetSec: 0, options: { denoise: false, tempo: false, timing: true } };
  const r = prep.process(job);
  const onsets = (x) => prep.findOnsets(eng.mixDown([x]), sr);
  const before = prep.findOnsets(song.lead, sr), after = prep.findOnsets(r.channels[0], sr);
  const grid = r.stats.timing && r.stats.timing.grid;
  const step = 60 / song.bpm / 4;
  const slip = (list) => median(list.map((t) => { const d = ((t - (grid ? grid.phaseSec : 0)) % step + step) % step; return Math.min(d, step - d) * 1000; }));
  check("timing ran on the lead and moved syllables toward the grid", r.stats.timing && r.stats.timing.applied && slip(after) < slip(before), "typical slip " + slip(before).toFixed(1) + " -> " + slip(after).toFixed(1) + " ms");
  check("the stem comes back, the same length as the lead", r.stems && r.stems.length === 1 && r.stems[0].channels[0].length === r.channels[0].length, r.stems ? r.stems[0].channels[0].length + " vs " + r.channels[0].length : "no stems");
  // where each harmony note starts relative to the lead note it sits under: before vs after
  const lag = (leadX, harmX) => {
    const a = prep.findOnsets(leadX, sr), b = prep.findOnsets(harmX, sr), out = [];
    for (const t of a) { let best = null; for (const u of b) if (u >= t - 0.01 && u - t < 0.08 && (best === null || u < best)) best = u; if (best !== null) out.push((best - t) * 1000); }
    return out;
  };
  const lag0 = lag(song.lead, song.harm), lag1 = lag(r.channels[0], r.stems[0].channels[0]);
  check("the harmony stays where it was against the lead (about 25-40 ms behind it), because it was moved by the same map",
    lag0.length >= 15 && lag1.length >= 15 && Math.abs(median(lag1) - median(lag0)) < 8, "lag " + median(lag0).toFixed(1) + " -> " + median(lag1).toFixed(1) + " ms over " + lag1.length + " notes");
  // and the OLD way (the blended vocal timed as one) for comparison: it snaps the harmony's own onsets to the grid as well, so the two voices lose their offset
  const blend = prep.process({ channels: [sum(song.lead, song.harm)], sr, beatMono: Float32Array.from(song.beat), bpm: song.bpm, offsetSec: 0, options: { denoise: false, tempo: false, timing: true } });
  check("the timing plan comes from the lead alone (the blend gives a different one)", r.stats.timing.snapped !== blend.stats.timing.snapped || r.stats.timing.medianMoveMs !== blend.stats.timing.medianMoveMs, "lead alone snaps " + r.stats.timing.snapped + ", blend " + blend.stats.timing.snapped);
  // no stems: exactly the old behaviour (nothing extra returned)
  const none = prep.process({ channels: [Float32Array.from(song.lead)], sr, beatMono: Float32Array.from(song.beat), bpm: song.bpm, offsetSec: 0, options: { denoise: false, tempo: false, timing: true } });
  check("without stems the job returns no stems and the same lead as before", none.stems === null && none.channels[0].length === r.channels[0].length);
}

// ---- 3. tuning options for a stem
{
  const leadOpts = { rootPc: 9, scale: "minor", strength: 1, retuneMs: 30, zones: [{ a: 0, b: 1 }], autoTranspose: true, manualSemitones: 0, exact: true, testDetune: true };
  const o = Stack.stemTuneOptions(leadOpts, { transposeAuto: 2, transposeManual: -1 });
  check("a stem keeps the lead's key and settings but never its line-by-line zones", o.rootPc === 9 && o.scale === "minor" && o.strength === 1 && o.exact === true && o.zones === undefined);
  check("a stem is moved by the same whole-vocal move as the lead (and never decides one of its own)", o.manualSemitones === 1 && o.autoTranspose === false && o.testDetune === false);
  check("the lead's options are not changed", leadOpts.zones && leadOpts.autoTranspose === true && leadOpts.manualSemitones === 0);
}

// ---- 4. the point of it: one by one beats blended
(async () => {
  const tuneOpts = { rootPc: 9, scale: "minor", strength: 1, retuneMs: 25, selective: false, exact: true, flatten: 0.6, vibratoAmount: 0, adaptive: false, autoTranspose: false, manualSemitones: 0 };
  const noteErr = (x, notes, rate) => {                                           // per note: how far the (tuned) voice sits from the note it was meant to sing, in cents
    const tr = eng.trackClean(x, rate), out = [];
    for (const nt of notes) {
      const a = Math.round((nt.t0 + 0.15) * rate / tr.hop), b = Math.round((nt.t1 - 0.06) * rate / tr.hop), v = [];
      for (let i = a; i < b; i++) { const m = tr.midi[i]; if (m > 0 && isFinite(m)) v.push((m - nt.midi) * 100); }
      if (v.length > 5) out.push(Math.abs(median(v)));
    }
    return out;
  };
  const stat = (e) => ({ med: median(e), worst: Math.max.apply(null, e), n: e.length });
  const f = (s) => "median " + s.med.toFixed(1) + " c, worst note " + s.worst.toFixed(1) + " c (" + s.n + " notes)";

  const leadIn = fakeBuf([song.lead]), stems = [{ id: "h", name: "Harmony", kind: "recorded", channels: [Float32Array.from(song.harm)] }];
  const state = { vocalBuffer: leadIn, studioStack: { split: { leadSec: leadIn.duration, stems } } };
  const leadRes = await window.VLTune.tuneVocal([Float32Array.from(song.lead)], sr, Object.assign({}, tuneOpts));
  const leadOut = fakeBuf(leadRes.audio.tuned); state.tunedVocal = leadOut;
  const done = await Stack.tuneStems(state, leadIn, leadOut, tuneOpts, leadRes, { tune: window.VLTune });
  const got = Stack.stemsFor(state, leadOut);
  check("the stems of the tuned lead are remembered, the same length", done && got && got[0].channels[0].length === leadOut.length);

  const before = { lead: stat(noteErr(song.lead, song.truth.lead, sr)), harm: stat(noteErr(song.harm, song.truth.harm, sr)) };
  const lead1 = stat(noteErr(leadRes.audio.tuned[0], song.truth.lead, sr)), harm1 = stat(noteErr(got[0].channels[0], song.truth.harm, sr));
  console.log("   as sung:        lead " + f(before.lead) + " | harmony " + f(before.harm));
  console.log("   one by one:     lead " + f(lead1) + " | harmony " + f(harm1));
  check("one by one: the lead lands on its notes (median under 6 cents, no note over 20)", lead1.med < 6 && lead1.worst < 20, f(lead1));
  check("one by one: the harmony lands on its own notes too (median under 6 cents, no note over 20)", harm1.med < 6 && harm1.worst < 20, f(harm1));

  // the old way: ONE blended vocal. (a) At the same level the tracker cannot follow two voices: most of the blend is not tuned at all.
  const blendEq = await window.VLTune.tuneVocal([sum(song.lead, song.harm)], sr, Object.assign({}, tuneOpts));
  const voicedOf = (r) => r.contours.original.filter((x) => x > 0).length;
  const leadOnly = await window.VLTune.tuneVocal([Float32Array.from(song.lead)], sr, Object.assign({}, tuneOpts));
  console.log("   as one blend, equal level: the tracker follows " + voicedOf(blendEq) + " of the " + voicedOf(leadOnly) + " singing frames the lead alone gives");
  check("as one blend at equal level the tracker follows well under half of the singing, so most notes are left untuned", voicedOf(blendEq) < 0.5 * voicedOf(leadOnly), voicedOf(blendEq) + " vs " + voicedOf(leadOnly));
  // (b) With the harmony under the lead (as Studio levels it) the tracker follows the lead, and the SHIFT it makes is applied to the harmony too.
  // Measure what each voice needed and what it got.
  const blend = await window.VLTune.tuneVocal([(() => { const o = new Float32Array(song.lead.length); for (let i = 0; i < o.length; i++) o[i] = song.lead[i] + 0.35 * song.harm[i]; return o; })()], sr, Object.assign({}, tuneOpts));
  const o0 = blend.contours.original, o1 = blend.contours.tuned, hop = blend.hop;
  const trL = eng.trackClean(song.lead, sr), trH = eng.trackClean(song.harm, sr);
  const endsFor = (tr, notes) => {
    const errs = [];
    for (const nt of notes) {
      const a = Math.round((nt.t0 + 0.15) * sr / hop), b = Math.round((nt.t1 - 0.06) * sr / hop), v = [];
      for (let i = a; i < b; i++) {
        const applied = (o1[i] - o0[i]) * 100, m = tr.midi[i];                     // the shift the blend got (cents); where this voice really was
        if (!(m > 0) || !isFinite(applied)) continue;
        v.push(Math.abs((m - nt.midi) * 100 + applied));                           // how far from its note it ends up
      }
      if (v.length > 5) errs.push(median(v));
    }
    return stat(errs);
  };
  const bl = endsFor(trL, song.truth.lead), bh = endsFor(trH, song.truth.harm);
  console.log("   as one blend, harmony 9 dB under: lead " + f(bl) + " | harmony " + f(bh) + "   (how far each voice ends from its note)");
  check("tuned as one blend (harmony under the lead) the harmony ends further from its note than when tuned on its own", bh.n >= 15 && harm1.worst < bh.worst && harm1.med < bh.med, "blend median " + bh.med.toFixed(1) + " c, worst " + bh.worst.toFixed(1) + " c  vs  " + harm1.med.toFixed(1) + " / " + harm1.worst.toFixed(1) + " c on its own");
  check("and the harmony's error in the blend is a real, audible one (worst note over 15 cents)", bh.worst > 15, bh.worst.toFixed(1) + " c");

  // the interval the singer sang is kept: harmony above lead stays a third (3 or 4 semitones) once both are tuned
  const trLt = eng.trackClean(leadRes.audio.tuned[0], sr), trHt = eng.trackClean(got[0].channels[0], sr), ivs = [];
  for (let k = 0; k < song.truth.lead.length; k++) {
    const nt = song.truth.lead[k], ht = song.truth.harm[k], a = Math.round((ht.t0 + 0.2) * sr / trLt.hop), b = Math.round((nt.t1 - 0.06) * sr / trLt.hop), v = [];
    for (let i = a; i < b; i++) { const l = trLt.midi[i], h = trHt.midi[i]; if (l > 0 && h > 0) v.push(h - l); }
    if (v.length > 5) ivs.push(median(v));
  }
  check("tuned, the harmony still sits a third above the lead on every note (3 or 4 semitones)", ivs.length >= 20 && ivs.every((x) => x > 2.9 && x < 4.1), ivs.length + " notes, " + Math.min.apply(null, ivs).toFixed(2) + " to " + Math.max.apply(null, ivs).toFixed(2));

  // assemble(): lead + stems go to Studio's assemble() once; a second ask reuses it, and a failed stem tune is reported, not hidden
  let calls = 0; const fakeAsm = async (a) => { calls++; return { buffer: fakeBuf([song.lead]), report: ["glued"], leadReference: a.lead }; };
  state.studioStack.split.assemble = fakeAsm;
  const a1 = await Stack.assemble(state, {}), a2 = await Stack.assemble(state, {});
  check("assemble: the lead and its matching stems are handed to Studio's assemble, once (a re-mix reuses it)", a1 && a1.stage === "current" && calls === 1 && a2 === a1 && a1.report.indexOf("glued") >= 0);
  const st2 = { vocalBuffer: leadIn, tunedVocal: fakeBuf([song.lead]), studioStack: { split: { leadSec: leadIn.duration, stems, assemble: fakeAsm } } };
  const a3 = await Stack.assemble(st2, {});
  check("assemble: a lead whose stems did not get tuned is mixed with the clean-up stems and says so", a3.stage === "earlier" && /could not be tuned/.test(a3.report[0]), a3.report[0]);
  console.log(bad ? "\n" + bad + " FAILED" : "\nall passed"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log("FAIL exception", e && e.stack || e); process.exit(1); });
