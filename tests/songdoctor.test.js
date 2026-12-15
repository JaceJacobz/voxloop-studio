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
console.log(bad ? "\n" + bad + " FAILED" : "\nall song doctor checks passed"); process.exit(bad ? 1 : 0);
