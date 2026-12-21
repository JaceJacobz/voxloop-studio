"use strict";
// Backing vocals (v2.39.0): harmony bus (duck, carve, glue, humanize) and adlib looks (echo throw, radio, chorus, Auto).
const B = require("../js/backing.js"), S = require("./synth-voice"), AD = require("../js/autodecide.js");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
(async () => {
  const sr = 44100, N = (sec) => Math.round(sec * sr);
  const rmsDb = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return 10 * Math.log10(s / Math.max(1, b - a) + 1e-14); };
  const tone = (n, hz, amp, a0, a1) => { const y = new Float32Array(n); for (let i = Math.max(0, a0 || 0); i < Math.min(n, a1 == null ? n : a1); i++) y[i] = amp * Math.sin(2 * Math.PI * hz * i / sr); return y; };

  // 1. where the lead sings: 1 inside bursts, 0 in the gaps
  const lead = new Float32Array(N(6)); for (const [a, b] of [[0.5, 1.8], [2.6, 3.9], [4.6, 5.6]]) lead.set(tone(N(6), 300, 0.3, N(a), N(b)).subarray(N(a), N(b)), N(a));
  const act = B.leadActivity(lead, sr);
  check("activity is high while the lead sings", act[N(1.2)] > 0.9 && act[N(3.2)] > 0.9, act[N(1.2)].toFixed(2));
  check("activity is low in the gaps (after the release)", act[N(2.4)] < 0.1 && act[N(4.4)] < 0.1 && act[N(0.2)] < 0.05, act[N(2.4)].toFixed(2));
  check("a silent lead means no ducking at all", B.leadActivity(new Float32Array(N(2)), sr).every((v) => v === 0));

  // 2. duck and carve: 3 dB swing; the dip is in the presence area, not the low voice
  const low = tone(N(6), 440, 0.2), pres = tone(N(6), 3000, 0.2);
  const dl = B.duckAndCarve([low], sr, act, { swingDb: 3, carveDb: 3.5 })[0], dp = B.duckAndCarve([pres], sr, act, { swingDb: 3, carveDb: 3.5 })[0];
  const swing = rmsDb(dl, N(2.2), N(2.5)) - rmsDb(dl, N(1.0), N(1.6));          // quiet gap level minus singing level
  check("harmony is about 3 dB lower while the lead sings than in the gaps", swing > 2.4 && swing < 3.6, swing.toFixed(2) + " dB");
  check("while the lead sings a 440 Hz part is " + "1.5 dB under where it was", Math.abs(rmsDb(dl, N(1.0), N(1.6)) - rmsDb(low, N(1.0), N(1.6)) + 1.5) < 0.5);
  const carved = rmsDb(dp, N(1.0), N(1.6)) - rmsDb(pres, N(1.0), N(1.6));
  check("the dip around 3 kHz goes deeper than the plain duck while the lead sings", carved < -4.2, carved.toFixed(2) + " dB");
  check("in the gaps nothing is carved (only the 1.5 dB lift)", Math.abs(rmsDb(dp, N(2.9 - 0.7), N(2.9 - 0.5)) - rmsDb(pres, N(2.9 - 0.7), N(2.9 - 0.5)) - 1.5) < 0.5);

  // 3. glue: level neutral, quiet and loud words come closer together
  const dyn = new Float32Array(N(6)); for (let k = 0; k < 6; k++) { const a = tone(N(6), 330 + 40 * k, k % 2 ? 0.05 : 0.4, N(k + 0.05), N(k + 0.9)); for (let i = 0; i < dyn.length; i++) dyn[i] += a[i]; }
  const gl = B.glue([dyn], sr).channels[0];
  const spread = (x) => rmsDb(x, N(0.2), N(0.8)) - rmsDb(x, N(1.2), N(1.8));
  check("glue brings loud and quiet words closer together", Math.abs(spread(gl)) < Math.abs(spread(dyn)) - 3, spread(dyn).toFixed(1) + " -> " + spread(gl).toFixed(1) + " dB");
  check("glue keeps the overall level (within 1 dB)", Math.abs(B.activeRmsDb(gl, sr) - B.activeRmsDb(dyn, sr)) < 1, (B.activeRmsDb(gl, sr) - B.activeRmsDb(dyn, sr)).toFixed(2));
  check("glue leaves silence silent", B.glue([new Float32Array(N(1))], sr).channels[0].every((v) => v === 0));

  // 4. humanize: later, differently each phrase, same pitch, same loudness
  const notes = [[0.3, 0.9, 52], [1.3, 1.8, 55], [2.3, 2.9, 53], [3.4, 4.0, 57], [4.4, 5.0, 55]];
  const plan = notes.map(([t0, t1, m], i) => ({ t0, dur: t1 - t0, vowel: i % 5, hz: (t) => S.midiHz(m + 0.3 * Math.sin(2 * Math.PI * 5.3 * t)) }));
  const v = S.render(plan, { tract: 1, seed: 4, noise: 0.0001 }), src = new Float32Array(N(5.6)); src.set(v.x.subarray(0, src.length));
  const hum = B.humanize([src], sr, { layer: 0, seed: 3 })[0];
  const onset = (x, a0) => { let thr = 0.1 * Math.max.apply(null, Array.from(x.subarray(N(a0), N(a0 + 0.6)))); for (let i = N(a0); i < N(a0 + 0.6); i++) if (Math.abs(x[i]) > thr) return i / sr; return NaN; };
  const lag = notes.map(([t0]) => (onset(hum, t0 - 0.15) - onset(src, t0 - 0.15)) * 1000);
  check("every phrase starts later than the source, within 5 to 48 ms", lag.every((d) => d > 4 && d < 49), lag.map((d) => d.toFixed(0)).join(", ") + " ms");
  check("each phrase is late by a different amount", new Set(lag.map((d) => Math.round(d / 2))).size >= 3);
  check("same length", hum.length === src.length);
  check("same loudness (within 1 dB)", Math.abs(B.activeRmsDb(hum, sr) - B.activeRmsDb(src, sr)) < 1, (B.activeRmsDb(hum, sr) - B.activeRmsDb(src, sr)).toFixed(2));
  const eng = S.loadTuneEngine(), med = (a) => { a = a.filter((q) => !isNaN(q)).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };
  const trS = eng.trackClean(src, sr), trH = eng.trackClean(hum, sr), fps = sr / trS.hop; let worst = 0;
  notes.forEach(([t0, t1, m]) => { const a = Math.floor((t0 + 0.25) * fps), b = Math.floor((t1 - 0.1) * fps); const x = med(Array.from(trS.midi.subarray(a, b))), y = med(Array.from(trH.midi.subarray(a, b))); worst = Math.max(worst, Math.abs(x - y) * 100); });
  check("every note keeps its pitch (the median moves under 12 cents)", worst < 12, worst.toFixed(1) + " cents at worst");
  const lay2 = B.humanize([src], sr, { layer: 1, seed: 3 })[0], lag2 = notes.map(([t0]) => (onset(lay2, t0 - 0.15) - onset(src, t0 - 0.15)) * 1000);
  check("a second layer is later still, on average", lag2.reduce((s, d) => s + d, 0) / 5 > lag.reduce((s, d) => s + d, 0) / 5 - 1, lag2.map((d) => d.toFixed(0)).join(", "));

  // 5. echo throw
  const word = tone(N(1.2), 330, 0.3, 0, N(1.0)), echo = B.echoThrow([word], sr, { bpm: 96, sync: "1/8 dotted", enter: 0.55 })[0];
  check("the echo rings after the clip ends (longer, with energy in the tail)", echo.length > word.length + N(0.5) && rmsDb(echo, word.length, word.length + N(0.4)) > -45, echo.length / sr + " s");
  let early = 0; for (let i = 0; i < N(0.5); i++) early = Math.max(early, Math.abs(echo[i] - word[i]));
  check("nothing is added before the throw (the first half is untouched)", early < 1e-4, early.toExponential(1));
  check("the first repeat arrives one dotted eighth after the throw begins (silent just before, loud just after)", rmsDb(echo, N(1.01), N(1.1)) < -60 && rmsDb(echo, N(1.2), N(1.4)) > -45, rmsDb(echo, N(1.01), N(1.1)).toFixed(0) + " then " + rmsDb(echo, N(1.2), N(1.4)).toFixed(0) + " dB");
  check("a stereo clip stays stereo", B.echoThrow([word, word], sr, {}).length === 2);

  // 6. radio
  const wide = new Float32Array(N(1)); for (const hz of [120, 250, 800, 1600, 3000, 7000]) { const t = tone(N(1), hz, 0.1); for (let i = 0; i < wide.length; i++) wide[i] += t[i]; }
  const rad = B.radio([wide], sr)[0], band = (x, hz) => { const c = (function () { let s = 0, q = 0; for (let i = 0; i < x.length; i++) { s += x[i] * Math.sin(2 * Math.PI * hz * i / sr); q += x[i] * Math.cos(2 * Math.PI * hz * i / sr); } return Math.hypot(s, q) / x.length * 2; })(); return 20 * Math.log10(c + 1e-9); };
  check("radio takes out the lows and the top", band(rad, 120) < band(wide, 120) - 18 && band(rad, 7000) < band(wide, 7000) - 14, band(rad, 120).toFixed(1) + " / " + band(rad, 7000).toFixed(1));
  check("radio keeps the middle", band(rad, 1600) > band(wide, 1600) - 3);
  check("radio keeps the level (within 1.5 dB)", Math.abs(B.activeRmsDb(rad, sr) - B.activeRmsDb(wide, sr)) < 1.5);

  // 7. chorus
  const ch = B.chorus([tone(N(1), 400, 0.2)], sr);
  check("chorus makes a left and a right that differ", ch.length === 2 && rmsDb(ch[0].map((x, i) => x - ch[1][i]), 0, N(1)) > -40);
  check("chorus does not jump in level (under 4 dB louder)", B.activeRmsDb(ch[0], sr) - B.activeRmsDb(tone(N(1), 400, 0.2), sr) < 4);

  // 8. Auto and the look names
  check("Auto: a short spoken adlib gets the radio filter", B.autoStyle({ durSec: 0.6, sung: 0.1 }).id === "radio");
  check("Auto: a sung adlib gets the chorus", B.autoStyle({ durSec: 1.6, sung: 0.8 }).id === "wide");
  check("Auto: a long spoken adlib gets the echo only", B.autoStyle({ durSec: 2.5, sung: 0.2 }).id === "echo");
  check("there is a Clean look that does nothing", (await B.treatAdlib([word], sr, "clean", {})).channels[0] === word);
  const sungHeld = S.render(S.sung(160, 7, 3), { tract: 1, seed: 3 }), spoken = S.render(S.rapped(160, 5, 3, 6), { tract: 1, seed: 3 });
  const a = B.sungShare([sungHeld.x], sr, eng), b2 = B.sungShare([spoken.x], sr, eng);
  check("a sung phrase reads as sung and a rapped one does not", a > 0.6 && b2 < 0.5, a.toFixed(2) + " vs " + b2.toFixed(2));
  const tr1 = await B.treatAdlib([word], sr, "echo", { bpm: 96 });
  check("Echo throws makes the clip longer and says what it did", tr1.channels[0].length > word.length && /echo throw/.test(tr1.notes.join(" ")));
  const tr2 = await B.treatAdlib([word], sr, "radio", { bpm: 96 });
  check("Radio also adds a light throw", /radio filter/.test(tr2.notes.join(" ")) && /echo throw/.test(tr2.notes.join(" ")));
  const tr3 = await B.treatAdlib([word], sr, "octave", { bpm: 96, deps: { runTask: async (n, o) => ({ channels: o.channels.map((c) => c.map((x) => x * 0.5)) }) } });
  check("Octave layer adds the shifted copy under the voice", /octave layer/.test(tr3.notes.join(" ")) && B.activeRmsDb(tr3.channels[0].subarray(0, word.length), sr) > B.activeRmsDb(word, sr) - 0.1);

  // 9. the bus
  const busIn = [tone(N(6), 440, 0.15)], res = await B.treatHarmonyBus(busIn, sr, lead, { room: false });
  check("the bus says what it did (duck, carve and glue)", res.notes.length === 2 && /under the lead/.test(res.notes[0]) && /compressor/.test(res.notes[1]), res.notes.length + " notes");
  check("the bus keeps its length", res.channels[0].length === busIn[0].length);
  const noLead = await B.treatHarmonyBus(busIn, sr, null, { room: false });
  check("with no lead there is no ducking, only the glue", noLead.notes.length === 1 && /compressor/.test(noLead.notes[0]));
  const room = await B.treatHarmonyBus(busIn, sr, lead, { room: true }, { deps: null });
  check("without a reverb engine the room is quietly skipped", room.notes.length === 2);

  // 10. Autopilot does not stack its own harmony on a Studio mix that already has the singer's lanes
  const base = { genreId: "afrobeats", delivery: "sung", keyKnown: true, vocalQuality: 0.9 };
  check("Autopilot adds its harmony to a single sung vocal in a known key", AD.mixDecision(base).harmony === 2);
  const hb = AD.mixDecision(Object.assign({ hasBacking: true }, base));
  check("...but not on top of the singer's own harmonies and adlibs", hb.harmony === 0 && hb.why.some((w) => /recorded your own harmonies/.test(w)));

  // 11. an adlib TAKE is often one long recording over the whole song: each phrase in it gets its own look and its own throw
  const longTake = new Float32Array(N(12)); for (const [a, b2] of [[1.0, 1.5], [6.0, 6.5]]) longTake.set(tone(N(12), 330, 0.3, N(a), N(b2)).subarray(N(a), N(b2)), N(a));
  const sp = B.phrases([longTake], sr);
  check("two adlibs in one long take are found as two phrases", sp.length === 2 && Math.abs(sp[0].a / sr - 0.97) < 0.05 && Math.abs(sp[1].b / sr - 6.53) < 0.05, sp.map((q) => (q.a / sr).toFixed(2) + "-" + (q.b / sr).toFixed(2)).join(", "));
  const lt = await B.treatAdlib([longTake], sr, "echo", { bpm: 96 }), lo = lt.channels[0];
  check("each phrase rings on after its own end", rmsDb(lo, N(1.75), N(2.1)) > -48 && rmsDb(lo, N(6.75), N(7.1)) > -48, rmsDb(lo, N(1.75), N(2.1)).toFixed(0) + " / " + rmsDb(lo, N(6.75), N(7.1)).toFixed(0) + " dB");
  check("once the echoes have died away the quiet between them stays quiet", rmsDb(lo, N(4.6), N(5.5)) < -80 && lt.phrases === 2, rmsDb(lo, N(4.6), N(5.5)).toFixed(0) + " dB");
  let same = true; for (let i = 0; i < N(0.9); i++) if (Math.abs(lo[i] - longTake[i]) > 1e-9) same = false;
  check("nothing changes before the first phrase", same);
  check("the note counts the phrases", /2 × echo throw/.test(lt.notes.join(" ")), lt.notes.join(" "));
  check("a take with no sound in it is left alone", (await B.treatAdlib([new Float32Array(N(2))], sr, "auto", {})).channels[0].length === N(2));
  // 4. sit back (v2.43.2): a layer that sings OVER the lead goes further back and ducks; a real adlib in the gaps is left alone
  const gapAd = tone(N(6), 500, 0.2, N(2.0), N(2.4));                 // sounds only while the lead is quiet
  const gr = B.sitBack([gapAd], sr, act, 0, {});
  check("an adlib in the lead's gaps is not touched", gr.extraDb === 0 && gr.notes.length === 0 && gr.share < 0.25, "share " + gr.share.toFixed(2));
  const overAd = tone(N(6), 500, 0.2, N(0.6), N(1.7));                // sounds while the lead sings
  const orr = B.sitBack([overAd], sr, act, 0, {});
  check("a layer that sings with the lead sits further back", orr.share > 0.8 && orr.extraDb >= 3 && orr.extraDb <= 4 && /further back/.test(orr.notes[0]), "share " + orr.share.toFixed(2) + ", " + orr.extraDb + " dB");
  check("and it is quieter than where it was while the lead sings", rmsDb(orr.channels[0], N(1.0), N(1.5)) < rmsDb(overAd, N(1.0), N(1.5)) - 1, (rmsDb(orr.channels[0], N(1.0), N(1.5)) - rmsDb(overAd, N(1.0), N(1.5))).toFixed(1) + " dB");
  const lg = B.sitBack([overAd], sr, act, 0, { leadSec: 3, soundingSecLane: 2 });
  check("one that runs for much of the song (a double, not an adlib) goes a little further back", lg.long === true && lg.extraDb > orr.extraDb, orr.extraDb + " -> " + lg.extraDb);
  const quietLead = new Float32Array(N(6)); quietLead.set(lead.subarray(0, N(2.4)).map((v) => v), 0); for (let i = N(2.6); i < N(3.9); i++) quietLead[i] = lead[i] * 0.1;    // a quiet phrase 20 dB down
  const qAct = B.leadActivity(quietLead, sr), qShare = B.leadActivity(quietLead, sr, { belowActiveDb: 30 });
  const qAd = tone(N(6), 500, 0.2, N(2.8), N(3.7));
  check("a layer under a quiet phrase of the lead counts as overlapping when the generous measure is used", B.sitBack([qAd], sr, qAct, 0, {}).share < 0.25 && B.sitBack([qAd], sr, qAct, 0, { shareAct: qShare }).share > 0.8);
  check("with no lead there is nothing to sit behind", B.sitBack([overAd], sr, null, 0, {}).extraDb === 0 && B.sitBack([overAd], sr, new Float32Array(N(6)), 0, {}).extraDb === 0);
  const sh = B.sitBack([tone(N(2), 500, 0.2, N(0.6), N(1.2))], sr, act, N(0), {}), moved = B.sitBack([tone(N(2), 500, 0.2, N(0.6), N(1.2))], sr, act, N(1.4), {});
  check("the clip's start on the timeline decides what it is compared with", sh.share > 0.8 && moved.share < 0.25, sh.share.toFixed(2) + " vs " + moved.share.toFixed(2));

  // 5. backing budget (v2.43.2): stacked layers together stay behind the lead
  const bl = tone(N(6), 300, 0.3, N(0.5), N(5.5)), mk = (amp, g) => ({ ch: tone(N(6), 500, amp, N(0.5), N(5.5)), start: 0, gLin: g });
  const quiet = B.backingBudget(bl, [mk(0.3, 0.2)], sr, {});                              // one layer 13.5 dB down
  check("one layer well under the lead is within budget", quiet.cutDb === 0 && quiet.medianDb < -12, quiet.medianDb.toFixed(1) + " dB");
  const stack = B.backingBudget(bl, [mk(0.3, 0.35), mk(0.3, 0.35), mk(0.3, 0.35)], sr, {});   // three at -9 dB = about -4.2 dB together
  check("several layers that add up to too much get a shared cut", stack.cutDb > 0 && stack.cutDb <= 4 && stack.medianDb > -6, stack.medianDb.toFixed(1) + " dB -> cut " + stack.cutDb);
  const loud = B.backingBudget(bl, [mk(0.3, 1), mk(0.3, 1), mk(0.3, 1)], sr, {});
  check("the cut never goes past the limit", loud.cutDb === 4, loud.cutDb + " dB");
  check("no lead singing, nothing to compare", B.backingBudget(new Float32Array(N(6)), [mk(0.3, 1)], sr, {}).medianDb === null);
  check("a layer at zero gain adds nothing", B.backingBudget(bl, [mk(0.3, 0)], sr, {}).medianDb === null);

  console.log(bad ? "\n" + bad + " FAILED" : "\nall passed"); process.exit(bad ? 1 : 0);
})();
