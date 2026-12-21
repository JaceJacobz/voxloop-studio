"use strict";
// Song Doctor (v2.41.0): checks what Autopilot's own decisions did to the audio. Regression check on synthetic voices, not a promise
// about any singer. A natural voice is almost never "locked" (perfectly still AND on a note); hard tuning makes it so.
const S = require("./synth-voice");
const SD = require("../js/songdoctor.js");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const eng = S.loadTuneEngine(), sr = 44100;

// ---- robotScore on synthetic voices
const natural = S.render(S.sung(220, 1, 10), { seed: 1, sr }).x;
const lockedPlan = []; for (let i = 0; i < 14; i++) lockedPlan.push({ t0: 0.1 + i * 0.6, dur: 0.55, vowel: i % 5, hz: () => S.midiHz(57 + [0, 2, 3, 5, 7][i % 5]) });   // exact note centres, no vibrato
const locked = S.render(lockedPlan, { seed: 2, sr }).x;
const offPlan = []; for (let i = 0; i < 14; i++) offPlan.push({ t0: 0.1 + i * 0.6, dur: 0.55, vowel: i % 5, hz: () => S.midiHz(57 + [0, 2, 3, 5, 7][i % 5] + 0.2) });     // perfectly still but 20 cents off the note
const off = S.render(offPlan, { seed: 3, sr }).x;
const a = SD.robotScore(natural, sr, { engine: eng }), b = SD.robotScore(locked, sr, { engine: eng }), c = SD.robotScore(off, sr, { engine: eng });
check("a natural sung voice (vibrato, drift) is almost never locked", a.voicedSec > 3 && a.flatShare < 0.03, "flat " + (a.flatShare * 100).toFixed(1) + "% of " + a.voicedSec.toFixed(1) + " s");
check("a voice held perfectly still on exact notes is locked", b.voicedSec > 3 && b.flatShare > 0.5, "flat " + (b.flatShare * 100).toFixed(1) + "%");
check("perfectly still but 20 cents off a note is not 'on a note', so not locked", c.flatShare < 0.1, "flat " + (c.flatShare * 100).toFixed(1) + "%");
check("silence gives no voiced audio and no verdict", SD.robotScore(new Float32Array(sr * 2), sr, { engine: eng }).voicedSec === 0);
check("no pitch tracker = null (never a crash)", SD.robotScore(natural, sr, { engine: {} }) === null);

// ---- judgeTune
const sc = (flat, sec) => ({ voicedSec: sec == null ? 20 : sec, flatShare: flat, inKeyShare: 0.9 });
check("a take that stays natural is kept", SD.judgeTune(sc(0.001), sc(0.02)).action === "keep");
check("a take that tuning made 25% flat loses its tuning", SD.judgeTune(sc(0.001), sc(0.25)).action === "drop");
check("a take that tuning made 10% flat is eased off first", SD.judgeTune(sc(0.001), sc(0.10)).action === "soften");
check("a take that was ALREADY flat is not blamed on the tuning", SD.judgeTune(sc(0.2), sc(0.22)).action === "keep");
check("a take with too little voiced audio gets no verdict", SD.judgeTune(sc(0), sc(0.5, 0.8)).action === "keep");
check("no scores = keep, with a reason", SD.judgeTune(null, null).action === "keep" && SD.judgeTune(null, null).why.length > 5);
check("every verdict says why, in words", ["keep", "soften", "drop"].every((k, i) => SD.judgeTune(sc(0.001), sc([0.02, 0.1, 0.25][i])).why.length > 20));

// ---- relaxChain
const chain = [{ type: "pitchedit", params: {}, bypass: false }, { type: "tune", params: { amount: 100, speed: 60, flex: 6, humanize: 40 }, bypass: false, reason: "sung" }, { type: "eq", params: { hp: 80 }, bypass: false }, { type: "comp", params: {}, bypass: false }];
const before = JSON.stringify(chain);
const soft = SD.relaxChain(chain, "soften"), drop = SD.relaxChain(chain, "drop");
const tn = soft.find((x) => x.type === "tune");
check("soften halves the tuning, leaves near notes alone, slows it and keeps more of the voice", tn.params.amount === 50 && tn.params.flex >= 40 && tn.params.speed > 60 && tn.params.humanize >= 70);
check("soften also removes the automatic pitch edit", !soft.some((x) => x.type === "pitchedit"));
check("drop removes every tuning effect and keeps the rest of the chain", !drop.some((x) => x.type === "tune" || x.type === "pitchedit") && drop.length === 2 && drop.map((x) => x.type).join() === "eq,comp");
check("the original chain is never changed", JSON.stringify(chain) === before);
check("hasTune sees tuning, ignores a bypassed one", SD.hasTune(chain) && !SD.hasTune([{ type: "tune", bypass: true }]) && !SD.hasTune(drop));

// ---- leadReference
check("one lead take: its own level", SD.leadReference([{ db: -30, sec: 10 }]) === -30);
check("no usable take: null", SD.leadReference([]) === null && SD.leadReference([{ db: -120, sec: 5 }]) === null);
check("three or more: the median, so one odd take cannot move it", SD.leadReference([{ db: -24, sec: 50 }, { db: -25, sec: 40 }, { db: -41, sec: 20 }]) === -25);
check("two takes: their midpoint pulled toward the longer one", Math.abs(SD.leadReference([{ db: -20, sec: 60 }, { db: -40, sec: 20 }]) - (-25)) < 1e-9);
check("silent takes (-120 dB) are ignored", SD.leadReference([{ db: -120, sec: 70 }, { db: -26, sec: 10 }, { db: -28, sec: 10 }, { db: -30, sec: 10 }]) === -28);

// ---- tune only these parts
const pr = SD.parseRanges("1:18-2:08, 0:00-0:20");
check("ranges read as m:ss and as seconds", pr.ranges.length === 2 && pr.ranges[0].from === 78 && pr.ranges[0].to === 128 && pr.ranges[1].to === 20 && !pr.bad.length);
check("plain seconds and 'to' work too", SD.parseRanges("78-128").ranges[0].to === 128 && SD.parseRanges("1:18 to 2:08").ranges[0].from === 78);
check("empty text means the whole song (no ranges, nothing bad)", SD.parseRanges("").ranges.length === 0 && SD.parseRanges("  ").bad.length === 0);
check("bad pieces are reported and never guessed", SD.parseRanges("abc, 2:00-1:00, 5-9").bad.length === 2 && SD.parseRanges("abc, 2:00-1:00, 5-9").ranges.length === 1);
const N = sr * 10, orig = [new Float32Array(N).fill(0.2)], tun = [new Float32Array(N).fill(0.8)];
const bl = SD.blendRanges(orig, tun, [{ from: 4, to: 6 }], sr, 0.3)[0];
check("outside the ranges the vocal is exactly as performed", Math.abs(bl[Math.floor(1 * sr)] - 0.2) < 1e-6 && Math.abs(bl[Math.floor(9 * sr)] - 0.2) < 1e-6);
check("inside the ranges it is the tuned audio", Math.abs(bl[Math.floor(5 * sr)] - 0.8) < 1e-6);
check("the edges fade (no click): halfway between the two at the range edge is in between", bl[Math.floor(3.85 * sr)] > 0.2 && bl[Math.floor(3.85 * sr)] < 0.8);
check("the inputs are not changed", Math.abs(orig[0][0] - 0.2) < 1e-6 && Math.abs(tun[0][0] - 0.8) < 1e-6 && bl.length === N);

// ---- section balance (synthetic song: a steady beat; a "voice" whose level is different in different stretches)
{
    const sr2 = 22050, secs = 90, N2 = sr2 * secs, beat = new Float32Array(N2), voice = (amps) => { const v = new Float32Array(N2); for (let i = 0; i < N2; i++) { const t = i / sr2, a = amps(t); if (!a) continue; v[i] = a * (Math.sin(2 * Math.PI * 523 * t) + 0.7 * Math.sin(2 * Math.PI * 1047 * t) + 0.5 * Math.sin(2 * Math.PI * 1570 * t)); } return v; };
    for (let i = 0; i < N2; i++) { const t = i / sr2; beat[i] = 0.08 * Math.sin(2 * Math.PI * 60 * t) + 0.05 * Math.sin(2 * Math.PI * 440 * t) + 0.05 * Math.sin(2 * Math.PI * 880 * t) + 0.04 * Math.sin(2 * Math.PI * 1320 * t); }
    const mixOf = (amps) => { const v = voice(amps), m = new Float32Array(N2); for (let i = 0; i < N2; i++) m[i] = beat[i] + v[i]; return m; };
    const even = SD.sectionBalance([mixOf(() => 0.1)], [beat], sr2);
    check("an evenly balanced song has no section that stands out", even && even.sections.length === 0 && even.windows > 10, even ? "median " + even.medianDb.toFixed(1) + " dB" : "null");
    const hot = SD.sectionBalance([mixOf((t) => (t >= 30 && t < 60 ? 0.22 : 0.1))], [beat], sr2);
    check("a stretch where the voice is about 7 dB hotter against the beat is found, with its time and size", hot && hot.sections.length === 1 && hot.sections[0].from >= 27 && hot.sections[0].from <= 33 && hot.sections[0].to >= 57 && hot.sections[0].to <= 63 && hot.sections[0].devDb > 4, hot ? JSON.stringify(hot.sections.map((x) => [x.from, x.to, +x.devDb.toFixed(1)])) : "null");
    const quiet = SD.sectionBalance([mixOf((t) => (t >= 30 && t < 60 ? 0.03 : 0.1))], [beat], sr2, { activeOverBeatDb: 0 });
    check("a stretch where the voice is much quieter is found too (as quieter)", quiet && quiet.sections.length >= 1 && quiet.sections[0].devDb < -4);
    check("no singing at all gives no verdict", SD.sectionBalance([beat], [beat], sr2) === null);
    const msg = SD.describeSections(hot);
    check("the report says when, how much, and that it was left alone", msg.length === 1 && /0:30/.test(msg[0]) && /hotter/.test(msg[0]) && /Left as it is/.test(msg[0]), msg[0] ? msg[0].slice(0, 110) : "");
}

// ---- per-take tuning: when is each take singing
{
    const sr2 = 8000, N2 = sr2 * 30, x = new Float32Array(N2);
    const burst = (a, b, amp) => { for (let i = Math.floor(a * sr2); i < Math.floor(b * sr2); i++) x[i] = amp * Math.sin(2 * Math.PI * 300 * i / sr2); };
    burst(2, 6, 0.3); burst(6.4, 9, 0.3); burst(20, 24, 0.3); burst(26, 26.15, 0.3);
    const ar = SD.activityRanges(x, sr2);
    check("a take's singing is found as time ranges, with gaps under a second joined and blips dropped", ar.length === 2 && Math.abs(ar[0].from - 2) < 0.15 && Math.abs(ar[0].to - 9) < 0.15 && Math.abs(ar[1].from - 20) < 0.15 && Math.abs(ar[1].to - 24) < 0.15, JSON.stringify(ar.map((r) => [+r.from.toFixed(1), +r.to.toFixed(1)])));
    check("silence has no singing", SD.activityRanges(new Float32Array(N2), sr2).length === 0);
    const cr = SD.complementRanges([{ from: 2, to: 9 }, { from: 20, to: 24 }], 30);
    check("the complement is everything else", cr.length === 3 && cr[0].from === 0 && cr[0].to === 2 && cr[1].from === 9 && cr[1].to === 20 && cr[2].from === 24 && cr[2].to === 30);
    check("complement of nothing is the whole song, of everything is nothing", SD.complementRanges([], 30).length === 1 && SD.complementRanges([{ from: 0, to: 30 }], 30).length === 0);
    check("overlapping ranges are merged", SD.mergeRanges([{ from: 1, to: 5 }, { from: 4, to: 8 }, { from: 10, to: 12 }], 0).length === 2);
    const keep = SD.blendRanges([new Float32Array(N2).fill(0.2)], [new Float32Array(N2).fill(0.8)], SD.complementRanges([{ from: 2, to: 9 }], 30), sr2, 0.3)[0];
    check("excluding a take leaves its stretch exactly as performed and tunes the rest", Math.abs(keep[Math.floor(5 * sr2)] - 0.2) < 1e-6 && Math.abs(keep[Math.floor(15 * sr2)] - 0.8) < 1e-6);
}

// ---- translation: will it hold up on other speakers?
{
    const sr2 = 22050, N2 = sr2 * 12, tone = (hz, amp, ph) => { const a = new Float32Array(N2); for (let i = 0; i < N2; i++) a[i] = amp * Math.sin(2 * Math.PI * hz * i / sr2 + (ph || 0)); return a; };
    const add = (...xs) => { const o = new Float32Array(N2); xs.forEach((x) => { for (let i = 0; i < N2; i++) o[i] += x[i]; }); return o; };
    const voiceish = add(tone(440, 0.1), tone(880, 0.07), tone(1760, 0.05)), bass = tone(50, 0.25), bassNo = tone(50, 0.02);
    const good = SD.translation([add(voiceish, tone(70, 0.05)), add(voiceish, tone(70, 0.05))], sr2);
    check("a mono-compatible mix with the energy where a phone can play it has no translation findings", good && good.findings.length === 0, good ? JSON.stringify(good.findings.map((f) => f.id)) : "null");
    const oop = SD.translation([voiceish, voiceish.map((v) => -v)], sr2);
    check("a mix whose right channel is out of phase loses level in mono, and says so", oop && oop.findings.some((f) => f.id === "mono") && oop.monoLossDb < -10, oop ? oop.monoLossDb.toFixed(1) + " dB" : "null");
    const heavy = SD.translation([add(voiceish, bass), add(voiceish, bass)], sr2);
    check("a mix that is mostly bass loses a lot on a phone speaker and may boom", heavy && heavy.findings.some((f) => f.id === "phone") && heavy.findings.some((f) => f.id === "boom"), heavy ? heavy.phoneLossDb.toFixed(1) + " dB" : "null");
    const wide = SD.translation([add(voiceish, tone(300, 0.2, 0)), add(voiceish, tone(300, 0.2, Math.PI * 0.99))], sr2);
    check("a mix with far more energy in the sides than the middle is called very wide", wide && wide.findings.some((f) => f.id === "wide"), wide ? wide.sideOverMidDb.toFixed(1) + " dB" : "null");
    check("a mono file is never called out of phase or wide", (() => { const r = SD.translation([voiceish], sr2); return r && !r.findings.some((f) => f.id === "mono" || f.id === "wide"); })());
    check("too little audio gives no verdict", SD.translation([new Float32Array(1000)], sr2) === null);
    check("every finding reads as a sentence and says it is only reported", SD.describeTranslation(heavy).every((l) => /Producer check \(translation\)/.test(l) && /Reported only/.test(l) && l.length > 60));
}

// ---- smoothness: is a take steady?
{
    const sr2 = 44100, mk = (wobHz, wobC) => { const plan = []; for (let i = 0; i < 10; i++) { const f = S.midiHz(57 + [0, 2, 4, 5, 7][i % 5]); plan.push({ t0: 0.1 + i * 1.0, dur: 0.9, vowel: i % 5, hz: (tt) => f * Math.pow(2, ((22 * Math.sin(2 * Math.PI * 5.5 * tt)) + (wobHz ? wobC * Math.sin(2 * Math.PI * wobHz * tt) : 0)) / 1200) }); } return S.render(plan, { seed: 4, sr: sr2 }).x; };
    const nat = SD.smoothness(mk(0, 0), sr2, { engine: eng }), wob = SD.smoothness(mk(14, 28), sr2, { engine: eng });
    check("a natural voice (vibrato about 5.5 Hz) has vibrato and almost nothing above 12 Hz", nat && nat.vibCents > 8 && nat.fastCents < 4 && nat.midCents < 4, nat ? "vib " + nat.vibCents.toFixed(1) + " mid " + nat.midCents.toFixed(1) + " fast " + nat.fastCents.toFixed(1) : "null");
    check("a 14 Hz pitch wobble of 28 cents is measured as fast wobble, well above the natural voice", wob && wob.fastCents > nat.fastCents + 8, wob ? "fast " + wob.fastCents.toFixed(1) + " (natural " + nat.fastCents.toFixed(1) + ")" : "null");
    const trem = mk(0, 0).map((v, i) => v * (1 + 0.25 * Math.sin(2 * Math.PI * 6 * i / sr2))), st = SD.smoothness(trem, sr2, { engine: eng });
    check("a 6 Hz tremolo of about 2 dB shows up as loudness wobble", st && nat && st.loudDb > nat.loudDb + 0.8, st ? st.loudDb.toFixed(2) + " dB vs " + nat.loudDb.toFixed(2) : "null");
    check("too little voiced audio gives no verdict, and no tracker gives null", SD.smoothness(new Float32Array(sr2 * 3), sr2, { engine: eng }) === null && SD.smoothness(mk(0, 0), sr2, { engine: {} }) === null);
    const sm = (v, m, f, l) => ({ vibCents: v, midCents: m, fastCents: f, loudDb: l, voicedSec: 20 });
    const cmp = SD.compareSmoothness([{ id: "a", sm: sm(15, 3, 2, 0.5) }, { id: "b", sm: sm(16, 4, 3, 0.6) }, { id: "c", sm: sm(25, 14, 20, 0.7) }]);
    check("a take with at least twice the others' fast wobble (and over 12 cents) is called less steady", cmp.length === 1 && cmp[0].id === "c" && cmp[0].shaky && !cmp[0].tremolo && /less steady/.test(cmp[0].why) && /Reported only/.test(cmp[0].why), cmp[0] ? cmp[0].why.slice(0, 80) : "none");
    check("a take with a loudness wobble twice the others' and over 1.5 dB is called out for tremolo", (() => { const r = SD.compareSmoothness([{ id: "a", sm: sm(15, 3, 2, 0.5) }, { id: "b", sm: sm(15, 3, 2, 2.2) }]); return r.length === 1 && r[0].id === "b" && r[0].tremolo; })());
    check("similar takes are not flagged, a single take cannot be compared, and a voice that is wobbly everywhere is not singled out", SD.compareSmoothness([{ id: "a", sm: sm(15, 3, 2, 0.5) }, { id: "b", sm: sm(16, 4, 3, 0.6) }]).length === 0 && SD.compareSmoothness([{ id: "a", sm: sm(15, 3, 2, 0.5) }]).length === 0 && SD.compareSmoothness([{ id: "a", sm: sm(15, 14, 20, 2) }, { id: "b", sm: sm(16, 15, 21, 2.1) }]).length === 0);
}
// ---- v2.44.3: eased-off tuning no longer lands exactly; a "gentle" step exists before giving up
{
  const chain = [{ type: "tune", params: { amount: 100, speed: 30, flex: 6, humanize: 40, landing: "exact", vibrato: 0 } }];
  const soft = SD.relaxChain(chain, "soften")[0].params, gentle = SD.relaxChain(chain, "gentle")[0].params;
  check("soften stops exact landing", soft.landing === "natural" && soft.amount === 50, JSON.stringify(soft));
  check("gentle is lighter than soften and slower", gentle.landing === "natural" && gentle.amount === 40 && gentle.speed >= 120 && gentle.flex >= 60 && gentle.humanize >= 85, JSON.stringify(gentle));
  check("drop still removes the tune", SD.relaxChain(chain, "drop").length === 0);
}
console.log(bad ? "\n" + bad + " FAILED" : "\nall song doctor checks passed"); process.exit(bad ? 1 : 0);
