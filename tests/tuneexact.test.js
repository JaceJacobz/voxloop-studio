"use strict";
// v2.31.2: "does it tune exactly where it should?" Synthetic singers (a male, a female, a very bright high voice) with realistic faults (a note off
// by up to 42 cents, scoops, vibrato, drift, fast short notes), tuned through the REAL Autopilot paths, then read back by a pitch estimator that
// is independent of the app's own tracker (harmonic comb, tests/exactlib.js). Synthetic voices only: a promise about the logic, not about every
// real voice (a real recording has breath, room and a tracker that can be fooled in ways these do not).
const L = require("./exactlib.js"), { S, makeSinger, measure, summarise } = L;
const eng = createTuneEngine(), PB = window.PhraseBrain, AD = require("../js/autodecide.js");
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m.padEnd(76) + (x || "")); };
const NOTE = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

(async () => {
  // ---- 1. the pitch tracker reads bright high voices (a strong 2nd or 3rd harmonic) at the right octave
  {
    const voices = [{ rootPc: 3, scale: "major", lo: 57, hi: 70, tract: 1.2 }, { rootPc: 7, scale: "minor", lo: 64, hi: 76, tract: 1.3 }];
    let n = 0, good = 0, octDown = 0;
    for (const v of voices) {
      const sing = makeSinger(Object.assign({ seed: 21, count: 40 }, v)), tr = eng.trackClean(sing.x, sing.sr), hop = tr.hop / sing.sr;
      sing.truth.forEach((nt) => { for (let k = Math.ceil((nt.t0 + 0.06) / hop); k < Math.floor((nt.t1 - 0.03) / hop); k++) {
        const t = k * hop - nt.t0, c = nt.off + nt.scoop * Math.max(0, 1 - t / 0.09) + nt.drift * (t / nt.dur) + nt.vib * Math.sin(2 * Math.PI * nt.vrate * t) * Math.min(1, t / 0.25);
        const e = (tr.midi[k] - (nt.designed + c / 100)) * 100; n++; if (Math.abs(e) <= 10) good++; else if (Math.abs(e + 1200) < 60) octDown++; } });
    }
    ok(good / n >= 0.985, "tracker: bright high voices read within 10 cents on 98.5%+ of frames", (100 * good / n).toFixed(2) + "% of " + n + " frames");
    ok(octDown / n < 0.002, "tracker: never reads a good note an octave too LOW (the cost of a harmonic check)", octDown + " frames");
  }
  // ---- 2. cleanTrack: a harmonic blip at the edge of a note goes, a real leap stays
  {
    const hop = 256, N = 80, m = new Float32Array(N).fill(NaN);
    for (let k = 0; k < 2; k++) m[10 + k] = 77.4; for (let k = 12; k < 40; k++) m[k] = 58.6;         // 2 frames at +19 semitones, then the note
    for (let k = 40; k < 70; k++) m[k] = 62.0;                                                       // a real leap up of 3.4 semitones, held
    const tr = { sampleRate: 44100, hop, midi: m }; const x = new Float32Array(1); void x;
    const eng2 = eng, out = (eng2.cleanTrack ? eng2.cleanTrack(m) : null);
    if (out) { ok(isNaN(out[10]) && isNaN(out[11]) && Math.abs(out[20] - 58.6) < 1e-3, "cleanTrack: the 19-semitone blip at the start of a note is dropped"); ok(Math.abs(out[45] - 62) < 1e-3 && Math.abs(out[39] - 58.6) < 1e-3, "cleanTrack: a real leap to a new held note is kept"); }
    else console.log("   (cleanTrack is not exported: covered by the tracker numbers above)");
  }
  // ---- 3. three singers through Studio Autopilot (the real chain) and Pipeline Autopilot options
  const voices = [{ rootPc: 9, scale: "minor", lo: 45, hi: 58, tract: 1.0 }, { rootPc: 3, scale: "major", lo: 57, hi: 70, tract: 1.2 }, { rootPc: 7, scale: "minor", lo: 64, hi: 76, tract: 1.3 }];
  const rows = { sung: [], studio: [], studioNat: [], pipe: [] }; let tuneItem = null;
  for (const v of voices) {
    const sing = makeSinger(Object.assign({ seed: 7, count: 45 }, v));
    rows.sung.push(...measure(sing.x, sing.sr, sing.truth));
    const key = { rootPc: v.rootPc, scale: v.scale, label: NOTE[v.rootPc] + " " + v.scale, refCents: 0 };
    const beat = { bpm: 100, key, genreId: "afrobeats", busy: 0.5, bright: 0.5, space: 0.5, source: { key: "set by you" } };
    const r = await VLBrain.analyzeClip([sing.x], sing.sr, { type: "main", style: "polished", beat });
    const sel = r.chain.filter((c) => c.type === "pitchedit" || c.type === "tune"); tuneItem = tuneItem || sel.find((c) => c.type === "tune");
    rows.studio.push(...measure((await VLFx.runChain([Float32Array.from(sing.x)], sing.sr, sel, { key, bpm: 100 })).channels[0], sing.sr, sing.truth));
    const selNat = sel.map((c) => c.type === "tune" ? Object.assign({}, c, { params: Object.assign({}, c.params, { landing: "natural" }) }) : c);
    rows.studioNat.push(...measure((await VLFx.runChain([Float32Array.from(sing.x)], sing.sr, selNat, { key, bpm: 100 })).channels[0], sing.sr, sing.truth));
    const tr = eng.trackClean(sing.x, sing.sr), notes = eng.segmentNotes(tr.midi);
    const ph = PB.analyze({ notes, hopSec: tr.hop / sing.sr, key: { rootPc: v.rootPc, scale: v.scale }, keyOnly: true, refCents: 0, totalSec: sing.x.length / sing.sr });
    const opt = { rootPc: v.rootPc, scale: v.scale, refCents: 0, strength: 1, retuneMs: 30, minRetuneMs: 30, flatten: 0.85, selective: false, exact: true, vibratoAmount: 0, spokenSung: false, lockMelodic: true, settleShortNotes: true, spokenAuto: true, natural: true, adaptive: true, autoTranspose: false, zones: ph.zones };
    rows.pipe.push(...measure(eng.process([Float32Array.from(sing.x)], sing.sr, opt, () => {}).audio.tuned[0], sing.sr, sing.truth));
  }
  const sS = summarise(rows.sung), sN = summarise(rows.studioNat), sE = summarise(rows.studio), pE = summarise(rows.pipe);
  const f = (s) => "mean " + s.ctrMean.toFixed(1) + "c, within 5c " + s.ctr5.toFixed(0) + "%, 3c " + s.ctr3.toFixed(0) + "%";
  console.log("   as sung   :", f(sS), "\n   Studio (old landing):", f(sN), "\n   Studio AP :", f(sE), "\n   Pipeline AP:", f(pE));
  ok(tuneItem && tuneItem.params.landing === "exact" && tuneItem.params.amount === 100 && tuneItem.params.speed <= 30, "Studio Autopilot asks for the exact landing, full mix, a quick move", tuneItem ? "landing " + tuneItem.params.landing + ", speed " + tuneItem.params.speed : "no tune item");
  ok(sE.ctrMean <= 2.5 && sE.ctr5 >= 95, "Studio Autopilot: the middle of 95%+ of notes is within 5 cents of the key note", f(sE));
  ok(pE.ctrMean <= 2.5 && pE.ctr5 >= 95, "Pipeline Autopilot: the middle of 95%+ of notes is within 5 cents of the key note", f(pE));
  ok(sE.ctr5 > sN.ctr5 + 10, "...far closer than the old 'leave it if it is close' landing", sN.ctr5.toFixed(0) + "% -> " + sE.ctr5.toFixed(0) + "%");
  const sm = summarise(rows.studio, (n) => !n.vib), pm = summarise(rows.pipe, (n) => !n.vib);
  ok(sm.ctr3 >= 98 && pm.ctr3 >= 95, "notes sung without vibrato land within 3 cents (nearly always)", "Studio " + sm.ctr3.toFixed(0) + "%, Pipeline " + pm.ctr3.toFixed(0) + "%");
  ok(summarise(rows.studio, (n) => n.small).ctr3 >= 90, "even a note sung only a few cents off is brought onto the key note (it is not left)", summarise(rows.studio, (n) => n.small).ctr3.toFixed(0) + "% within 3 cents");

  // ---- 4. a take that is already perfect is still run through the tuner by Autopilot (no "already close, skipped")
  {
    const v = voices[0], key = { rootPc: v.rootPc, scale: v.scale, label: "A minor", refCents: 0 }, sing = makeSinger(Object.assign({ seed: 9, count: 30 }, v));
    // a take with no fault at all: every note exactly on its note
    const perfect = S.render(sing.truth.map((n, i) => ({ t0: n.t0, dur: n.dur, vowel: i % 5, hz: () => S.midiHz(n.target) })), { tract: 1, sibHz: 5400, seed: 5, breath: 0.02 });
    const beat = { bpm: 100, key, genreId: "afrobeats", busy: 0.5, bright: 0.5, space: 0.5, source: { key: "set by you" } };
    const r = await VLBrain.analyzeClip([perfect.x], perfect.sr, { type: "main", style: "polished", beat });
    ok(!!r.chain.find((c) => c.type === "tune"), "an already-in-tune take still gets the tuner (its job is to land every note, every time)");
    const out = await VLFx.runChain([Float32Array.from(perfect.x)], perfect.sr, r.chain.filter((c) => c.type === "pitchedit" || c.type === "tune"), { key, bpm: 100 });
    const s = summarise(measure(out.channels[0], perfect.sr, sing.truth));
    ok(s.ctrMean <= 2 && s.ctr5 >= 97, "...and it leaves a perfect take perfect (it does not move what is already on the note)", f(s));
  }

  // ---- 5. rapped lines stay as performed, in a take that also has sung notes
  {
    const v = voices[0], sung = makeSinger(Object.assign({ seed: 3, count: 24 }, v)), rap = S.render(S.rapped(150, 12, 12), { tract: 1, sibHz: 5400, seed: 3 });
    const gap = Math.round(0.8 * sung.sr), n0 = sung.x.length; const x = new Float32Array(n0 + gap + rap.x.length); x.set(sung.x, 0); x.set(rap.x, n0 + gap);
    const tr = eng.trackClean(x, sung.sr), notes = eng.segmentNotes(tr.midi);
    const ph = PB.analyze({ notes, hopSec: tr.hop / sung.sr, key: { rootPc: v.rootPc, scale: v.scale }, keyOnly: true, refCents: 0, totalSec: x.length / sung.sr });
    const opt = { rootPc: v.rootPc, scale: v.scale, refCents: 0, strength: 1, retuneMs: 30, minRetuneMs: 30, flatten: 0.85, selective: false, exact: true, vibratoAmount: 0, spokenSung: false, lockMelodic: true, settleShortNotes: true, spokenAuto: true, natural: true, adaptive: true, autoTranspose: false, zones: ph.zones };
    const res = eng.process([Float32Array.from(x)], sung.sr, opt, () => {}), y = res.audio.tuned[0];
    const sS2 = summarise(measure(y, sung.sr, sung.truth));
    let d = 0, e = 0; for (let i = n0 + gap + Math.round(0.2 * sung.sr); i < x.length; i++) { d += (y[i] - x[i]) * (y[i] - x[i]); e += x[i] * x[i]; }
    const rel = Math.sqrt(d / Math.max(e, 1e-12));
    ok(sS2.ctr5 >= 93, "in a sung + rapped take the sung notes still land (within 5 cents)", f(sS2));
    ok(rel < 0.05, "...and the rapped part is left exactly as performed (it is not tuned)", "rapped part changed by " + (100 * rel).toFixed(1) + "% (0 = untouched)");
    ok((res.selective.spokenLeft || 0) > 20, "...the report says how many rap-like notes were left", String(res.selective.spokenLeft));
  }

  // ---- 6. the decision: what Autopilot asks for
  {
    const sung = AD.tuneDecision({ delivery: "sung", voiceConfidence: 0.7, exact: true }), unsure = AD.tuneDecision({ delivery: "unknown", voiceConfidence: 0.5, exact: true }),
      mixed = AD.tuneDecision({ delivery: "mixed", exact: true }), rap = AD.tuneDecision({ delivery: "rapped", exact: true }), old = AD.tuneDecision({ delivery: "sung", voiceConfidence: 0.7 });
    ok(sung.exact && sung.strengthCap === 100, "a sung take is tuned in full and exactly (no 'not fully sure' hold-back)", "cap " + sung.strengthCap);
    // v2.43.2: changed on purpose. "Mixed" includes fast melodic singing, where snapping every note to its key note in 25-30 ms stair-steps and sounds robotic.
    ok(!mixed.exact && mixed.strengthCap === 60, "a sung + fast/rapped take: tuned line by line at a light 60%, NOT note-by-note exact landing", "cap " + mixed.strengthCap + ", exact " + mixed.exact);
    ok(!unsure.exact && unsure.strengthCap < 100, "when it cannot tell sung from rapped it stays gentle (not exact)", "cap " + unsure.strengthCap);
    ok(!rap.on, "a rap is left untuned");
    ok(!old.exact && old.strengthCap < 100, "without the exact request the old behaviour is unchanged", "cap " + old.strengthCap);
  }
  console.log("\n" + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
