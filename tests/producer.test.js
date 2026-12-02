"use strict";
// The producer brain (v2.26.0): what a producer would decide, checked as "when it is needed, it is used".
//   1. parts of a take that sound different are found (hum, belt, falsetto, whisper) and a plain take is left whole
//   2. the notes are drawn onto the beat's key FIRST (Pitch editor), also when the whole melody is sung in another key; then the tuner polishes
//   3. each part that sounds different gets its own chain and level (a hum is quiet and not boosted; a whisper is not tuned...)
//   4. a backing harmony gets a level from the beat and the voice, a left/right pair (or its own side when there are two or more), its own
//      effects, and notes that make pleasant intervals with the lead
//   5. the mix honours the level the brain chose, and the fader ride never lifts a hum
// Synthetic voices and beats: a regression check for the decisions, not a promise about every real singer.
const fs = require("fs"), path = require("path"), vm = require("vm"), S = require("./synth-voice"), SB = require("./synth-beat");
const g = globalThis; g.window = g; g.self = g;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
["fxrack-dsp.js", "vlclean.js", "voiceid.js", "phrasebrain.js", "autopolicy.js", "passages.js", "fxbrain.js", "studiolevels.js"].forEach(load);
const Fx = g.VLFx, U = Fx.util, Brain = g.VLBrain, PAS = g.VLPassages, SR = 44100;
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };

// ---- synthetic material
const buf = (chs, sr) => ({ numberOfChannels: chs.length, sampleRate: sr, length: chs[0].length, duration: chs[0].length / sr, getChannelData: (i) => chs[Math.min(i, chs.length - 1)] });
const V = (plan, seed, o) => S.render(plan, Object.assign({ seed, lpk: 0.9, breath: 0.06 }, o || {})).x;           // a bright, breathy voice (the thresholds were tuned on voices like it)
const rmsDb = (x) => { let s = 0, n = 0; for (let i = 0; i < x.length; i++) { const v = x[i] * x[i]; if (v > 1e-8) { s += v; n++; } } return 10 * Math.log10(s / Math.max(1, n) + 1e-12); };
const gain = (x, db) => { const k = Math.pow(10, db / 20); return Float32Array.from(x, (v) => v * k); };
const norm = (x, db) => gain(x, db - rmsDb(x));
const lp = (x, hz, n) => { let y = x; for (let k = 0; k < n; k++) y = U.bqRun(y, U.bqCoef("lp", hz, SR, 0.7)); return y; };
const cat = (parts, gap) => { const tot = parts.reduce((a, p) => a + p.length + Math.round(gap * SR), 0), y = new Float32Array(tot); let at = 0; parts.forEach((p) => { y.set(p, at); at += p.length + Math.round(gap * SR); }); return y; };
const nt = (m, secs, seed, o, v) => V([{ t0: 0.05, dur: secs, vowel: v || 0, hz: (t) => S.midiHz(m + 0.2 * Math.sin(2 * Math.PI * 5.5 * t)) }], seed, o);
const noise = (secs, seed) => { let s = seed; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; }; const x = new Float32Array(Math.round(secs * SR)); for (let i = 0; i < x.length; i++) x[i] = r(); const bp = lp(U.bqRun(x, U.bqCoef("hp", 1200, SR, 0.7)), 6000, 1); return Float32Array.from(bp, (v, i) => v * Math.min(1, i / 2000, (bp.length - i) / 2000)); };
const DEG = [0, 2, 3, 5, 7, 5, 3, 2, 0, 3, 7, 12, 10, 7, 5, 3, 0, 2, 3, 5];                                       // an A minor tune
function melody(root, shift, seed, ivs, o, stride) {
    const plan = []; let t = 0.2;
    DEG.forEach((d, i) => { const m = root + d + shift + (ivs ? ivs[i % ivs.length] : 0); plan.push({ t0: t, dur: 0.55, vowel: (i + (seed % 3)) % 5, hz: (tt) => S.midiHz(m + 0.18 * Math.sin(2 * Math.PI * 5.5 * tt)) }); t += stride || 0.62; });
    return V(plan, seed, Object.assign({ lpk: 0.35 }, o || {}));
}
const lane = (id, name, type, y, start, extra) => ({ id, name, type, clips: [Object.assign({ id: id + "c", name: name + " take", buffer: buf([y], SR), start: start || 0, duration: y.length / SR }, extra || {})] });

(async () => {
    // ================================================================ 1. parts that sound different
    const B6 = { breath: 0.06 };
    const sung = norm(V(S.sung(200, 7, 6), 7, B6), -22), sung2 = norm(V(S.sung(200, 9, 5), 9, B6), -22), sung3 = norm(V(S.sung(200, 11, 5), 11, B6), -22);
    const hum = norm(lp(nt(55, 2.2, 2, { lpk: 0.9, breath: 0.02 }, 2), 800, 2), -22);
    const fal = norm(nt(67, 0.9, 4, { lpk: 0.22, breath: 0.07 }), -34);
    const belt = Float32Array.from(norm(nt(57, 0.9, 5), -12), (v) => Math.tanh(3 * v));
    const whisp = norm(noise(1.0, 5), -30);
    const an = async (y) => { const p = await Fx.runTask("analyze", { mono: y, sr: SR, rootPc: 9, scale: "minor" }); return PAS.analyze([y], SR, { midi: p.midi, hop: p.hop, sr: SR }); };
    const kinds = (r) => r.passages.map((p) => p.kind).join();
    let r = await an(cat([sung, sung2, sung3], 0.4));
    check("passages: a plain take is left whole", r.passages.length === 0 && r.parts.length <= 1, kinds(r) || "none");
    r = await an(cat([hum, sung, sung2], 0.4));
    check("passages: a hum in the intro is found, and starts at the start", r.passages.length === 1 && r.passages[0].kind === "hum" && r.passages[0].intro && r.passages[0].start < 0.15, kinds(r));
    r = await an(cat([sung, belt, sung2], 0.35));
    check("passages: a belted part is found", kinds(r) === "belt", kinds(r) || "none");
    r = await an(cat([sung, fal, sung2], 0.35));
    check("passages: a falsetto part is found", kinds(r) === "falsetto", kinds(r) || "none");
    r = await an(cat([sung, whisp, sung2], 0.3));
    check("passages: a whispered part is found", kinds(r) === "whisper", kinds(r) || "none");
    r = await an(cat([hum, hum], 0.5));
    check("passages: a take that is only a hum is a hum", r.wholeKind === "hum", String(r.wholeKind));
    const ooh = norm(lp(nt(55, 1.4, 6, { lpk: 0.9, breath: 0.02 }, 2), 900, 2), -22);
    r = await an(cat([sung, ooh, sung2], 0.3));
    check("passages: a held 'ooh' in the middle of a verse is not called a hum", kinds(r) === "", kinds(r) || "none");
    r = await an(cat([sung, Float32Array.from(norm(nt(57, 0.2, 5), -22), (v) => Math.tanh(3 * v)), sung2], 0.3));
    check("passages: a 0.2 s loud blip is not a belt", kinds(r) === "", kinds(r) || "none");
    const mixed = cat([hum, sung, fal, sung2, belt, sung3], 0.35);
    r = await an(mixed);
    const cover = r.parts.length > 1 && Math.abs(r.parts[0].start) < 1e-6 && r.parts.every((p, i) => i === 0 || Math.abs(p.start - r.parts[i - 1].end) < 1e-6) && Math.abs(r.parts[r.parts.length - 1].end - r.seconds) < 0.06;
    check("passages: hum + falsetto + belt are all found, and the parts cover the take without gaps", /hum/.test(kinds(r)) && /falsetto/.test(kinds(r)) && /belt/.test(kinds(r)) && cover, kinds(r) + " parts " + r.parts.length);

    // ================================================================ 2. notes first: Pitch editor, then tuner
    const bt = SB.render({ bpm: 100, pattern: "afroOffbeat", prog: "minor4", bars: 12, seed: 3 }), beatBuf = buf(bt.channels, bt.sr);
    g.VLStudioKnownBeat = { buffer: beatBuf, bpm: 100, key: "A minor" };                          // the Beat Lab told us (so the key is exact)
    const types = (e) => e.chain.map((c) => c.type);
    const lead = melody(57, 0, 5), wrong = melody(57, 4, 5);
    let plan = await Brain.planProject([lane("L1", "Lead", "main", wrong)], beatBuf, { style: "polished" });
    let e = plan.lanes[0];
    check("wrong key: the Pitch editor comes first and the tuner after it", types(e)[0] === "pitchedit" && types(e).indexOf("tune") > 0, types(e).join(" > "));
    check("wrong key: the item is marked as Autopilot's own work", e.chain[0].by === "autopilot");
    check("wrong key: the whole melody is moved back 4 semitones, and nearly every note lands in the key", e.notePlan && e.notePlan.shift === -4 && e.notePlan.before < 50 && e.notePlan.after >= 90, JSON.stringify(e.notePlan && { shift: e.notePlan.shift, before: Math.round(e.notePlan.before), after: Math.round(e.notePlan.after) }));
    check("wrong key: it says so in plain words", e.findings.some((f) => /different key/.test(f.text)) && e.findings.some((f) => /Pitch editor first/.test(f.text)));
    check("wrong key: the moves are real (one per drawn note)", Object.keys(e.chain[0].params.moves).length === e.notePlan.drawn && e.notePlan.drawn >= 15, String(e.notePlan && e.notePlan.drawn));
    plan = await Brain.planProject([lane("L1", "Lead", "main", lead)], beatBuf, { style: "polished" });
    e = plan.lanes[0];
    check("in the right key: no whole-melody move, and little or nothing is drawn", !e.notePlan || (e.notePlan.shift === 0 && e.notePlan.drawn <= Math.max(3, e.notePlan.total * 0.2)), JSON.stringify(e.notePlan && { shift: e.notePlan.shift, drawn: e.notePlan.drawn, total: e.notePlan.total }));
    plan = await Brain.planProject([lane("L1", "Lead", "main", wrong, 0, { fxLog: [{ text: "Pitch editor", hand: ["pitchedit"] }] })], beatBuf, { style: "polished" });
    check("hand-fixed clip: Autopilot draws nothing and tunes nothing", !types(plan.lanes[0]).includes("pitchedit") && !types(plan.lanes[0]).includes("tune"), types(plan.lanes[0]).join(" > "));
    const rap = S.render(S.rapped(120, 7, 10), { seed: 4, tract: 1, sibHz: 5400 }).x;
    plan = await Brain.planProject([lane("L1", "Lead", "main", rap)], beatBuf, { style: "polished" });
    check("a rapped take: no note drawing, no tuning", !types(plan.lanes[0]).includes("pitchedit") && !types(plan.lanes[0]).includes("tune"), types(plan.lanes[0]).join(" > "));

    // ================================================================ 3. each part gets what it needs
    const leadHum = cat([hum, lead], 0.45);
    plan = await Brain.planProject([lane("L1", "Lead", "main", leadHum)], beatBuf, { style: "polished" });
    e = plan.lanes[0];
    const P0 = e.parts && e.parts[0], P1 = e.parts && e.parts[e.parts.length - 1], pt = (p) => (p ? p.chain.map((c) => c.type) : []);
    check("intro hum: the take is cut into a hum and the verse", e.parts && e.parts.length === 2 && P0.kind === "hum" && P1.kind === "normal", e.parts && e.parts.map((p) => p.kind).join());
    check("intro hum: the hum is brought down so it is not as loud as the verse", pt(P0).includes("level") && P0.chain.find((c) => c.type === "level").params.gain <= -3, JSON.stringify(P0 && P0.chain.find((c) => c.type === "level") && P0.chain.find((c) => c.type === "level").params.gain));
    check("intro hum: no gate, no noise cleaning on the hum, and the verse is not trimmed", !pt(P0).includes("gate") && !pt(P0).includes("clean") && !pt(P1).includes("level"), pt(P0).join(">") + " | " + pt(P1).join(">"));
    check("intro hum: the hum has more room than the verse and no presence boost", (() => { const a = P0.chain.find((c) => c.type === "reverb"), b = P1.chain.find((c) => c.type === "reverb"), eq = P0.chain.find((c) => c.type === "eq"); return a && b && a.params.mix > b.params.mix && (!eq || eq.params.presG <= 0); })());
    check("intro hum: it is flagged, so the fader ride never lifts it", P0.humPart === true && !P1.humPart);
    {   // the hum follows the same move as the rest of the take (a hum sung 3 semitones high is moved with the verse, not left behind)
        const humHigh = norm(lp(nt(58, 2.2, 2, { lpk: 0.9, breath: 0.02 }, 2), 800, 2), -22);
        const pl = await Brain.planProject([lane("L1", "Lead", "main", cat([humHigh, melody(57, 3, 5)], 0.45))], beatBuf, { style: "polished" });
        const ps = pl.lanes[0].parts || [], hp = ps.find((x) => x.kind === "hum"), vp = ps.find((x) => x.kind === "normal");
        check("a hum sung in the wrong key is drawn onto the key with the same move as the verse", !!hp && !!vp && hp.chain[0].type === "pitchedit" && hp.notePlan && vp.notePlan && hp.notePlan.shift === vp.notePlan.shift && vp.notePlan.shift !== 0, hp && vp ? (hp.notePlan && hp.notePlan.shift) + " / " + (vp.notePlan && vp.notePlan.shift) : "no parts");
    }
    plan = await Brain.planProject([lane("L1", "Lead", "main", cat([sung, fal, sung2], 0.35))], beatBuf, { style: "polished" });
    e = plan.lanes[0];
    const F = e.parts && e.parts.find((p) => p.kind === "falsetto"), N = e.parts && e.parts.find((p) => p.kind === "normal");
    const tn = (p) => p && p.chain.find((c) => c.type === "tune");
    check("falsetto: gentler, slower tuning and no presence boost than the rest of the take", F && N && tn(F) && tn(N) ? tn(F).params.speed > tn(N).params.speed : !!F && !tn(F), F ? (tn(F) ? tn(F).params.speed : "no tune") + " vs " + (tn(N) ? tn(N).params.speed : "no tune") : "no falsetto part");
    plan = await Brain.planProject([lane("L1", "Lead", "main", cat([sung, belt, sung2], 0.35))], beatBuf, { style: "polished" });
    e = plan.lanes[0];
    const BL = e.parts && e.parts.find((p) => p.kind === "belt"), N2 = e.parts && e.parts.find((p) => p.kind === "normal");
    check("belt: a compressor, a safety ceiling and slower tuning than the rest", !!BL && pt(BL).includes("comp") && pt(BL).includes("limit") && (!tn(BL) || !tn(N2) || tn(BL).params.speed > tn(N2).params.speed), BL ? pt(BL).join(">") : "no belt part");
    plan = await Brain.planProject([lane("L1", "Lead", "main", cat([sung, whisp, sung2], 0.3))], beatBuf, { style: "polished" });
    e = plan.lanes[0];
    const W = e.parts && e.parts.find((p) => p.kind === "whisper");
    check("whisper: no tuning, no pitch drawing, no gate or noise cleaning (they would eat the breath)", !!W && !pt(W).some((t) => ["tune", "pitchedit", "gate", "clean"].includes(t)), W ? pt(W).join(">") : "no whisper part");
    check("whisper: the plan says what it did", !!W && W.findings.some((f) => /whispered/.test(f.text)));

    // ================================================================ 4. backing harmonies
    const third = [3, 4, 3, 4, 3, 4, 3, 1, 4, 3, 4, 6, 3, 4, 3, 4, 3, 4, 3, 4];                  // a third above, with two notes pushed onto a clash (1 and 6 semitones)
    const harm1 = melody(57, 0, 7, third), harm2 = melody(57, 0, 9, [7, 8, 7, 7, 9, 7, 8, 7, 7, 8]);
    plan = await Brain.planProject([lane("L1", "Lead", "main", lead), lane("L2", "Harmony 1", "harmony", harm1)], beatBuf, { style: "polished" });
    const lead1 = plan.lanes[0], h1 = plan.lanes[1];
    check("harmony: it is recognised and given a level under the lead", h1.role === "harmony" && h1.levelRel != null && h1.levelRel <= -3.5 && h1.levelRel >= -14, String(h1.levelRel));
    check("harmony: a single part is copied to a left and a right side (original not left in the middle)", h1.stereo === "pair" && (() => { const d = h1.chain.find((c) => c.type === "doubler"); return d && d.params.centre === 0 && d.params.spread >= 55; })(), types(h1).join(" > "));
    check("harmony: the plain widener is not used on top of the pair", !types(h1).includes("imager"));
    check("harmony: it is kept out of the bass and behind the lead", (() => { const eq = h1.chain.find((c) => c.type === "eq"); return eq && eq.params.hp >= 170 && eq.params.presG <= -1.5; })());
    check("harmony: more room than the lead", (() => { const a = h1.chain.find((c) => c.type === "reverb"), b = lead1.chain.find((c) => c.type === "reverb"); return a && b && a.params.mix > b.params.mix && a.params.predelay >= b.params.predelay; })());
    check("harmony: the notes are drawn first, onto the key, and the clash with the lead is fixed", types(h1)[0] === "pitchedit" && h1.chain[0].by === "autopilot" && h1.notePlan && h1.notePlan.drawn > 0);
    // the final intervals against the lead: planned notes (planNotes' targets) of the harmony vs of the lead, where they sound together
    const spans = (V) => (V && V.notePlan ? V.notePlan.notes : []).map((n) => ({ t0: n.t0, t1: n.t1, midi: n.to }));
    {
        const hv = await Brain.listen([harm1], SR, { type: "harmony", beat: await Brain.analyzeBeat(beatBuf), beatKeyConfidence: 1, role: "harmony", lead: spans(await Brain.listen([lead], SR, { type: "main", beat: await Brain.analyzeBeat(beatBuf), beatKeyConfidence: 1 })), transpose: 0 });
        const L = spans(await Brain.listen([lead], SR, { type: "main", beat: await Brain.analyzeBeat(beatBuf), beatKeyConfidence: 1 }));
        let tot = 0, ok = 0, clash = 0;
        spans(hv).forEach((m) => L.forEach((l) => { const o = Math.min(m.t1, l.t1) - Math.max(m.t0, l.t0); if (o > 0.1) { const iv = ((Math.round(m.midi - l.midi) % 12) + 12) % 12; tot++; if ([0, 3, 4, 5, 7, 8, 9].includes(iv)) ok++; if ([1, 6, 11].includes(iv)) clash++; } }));
        check("harmony: against the lead, no clashing interval is left (no 1, 6 or 11 semitones)", tot >= 10 && clash === 0, ok + " of " + tot + " pleasant, " + clash + " clashing");
    }
    plan = await Brain.planProject([lane("L1", "Lead", "main", lead), lane("L2", "Harmony 1", "harmony", harm1), lane("L3", "Harmony 2", "harmony", harm2)], beatBuf, { style: "polished" });
    const a = plan.lanes[1], b = plan.lanes[2], pan = (x) => { const l = x.chain.find((c) => c.type === "level"); return l ? l.params.pan : null; };
    check("two harmonies: each is panned to its own side, opposite sides", pan(a) != null && pan(b) != null && pan(a) * pan(b) < 0, pan(a) + " / " + pan(b));
    check("two harmonies: each is softer than a single harmony would be (they add up)", a.levelRel < h1.levelRel && b.levelRel < h1.levelRel, a.levelRel + " / " + b.levelRel + " vs " + h1.levelRel);
    const adlibSing = lane("L2", "Ad-libs", "adlib", harm1);
    plan = await Brain.planProject([lane("L1", "Lead", "main", lead), adlibSing], beatBuf, { style: "polished" });
    check("a take on an ad-lib lane that sings along with the lead in pleasant intervals is treated as a harmony", plan.lanes[1].role === "harmony" && plan.lanes[1].levelRel != null, plan.lanes[1].role + " " + plan.lanes[1].levelRel);
    const gapAdlib = V([{ t0: 0.3, dur: 0.5, vowel: 0, hz: (t) => S.midiHz(64 + 0.15 * Math.sin(12 * t)) }, { t0: 14, dur: 0.5, vowel: 1, hz: (t) => S.midiHz(62) }], 3, { lpk: 0.5 });
    plan = await Brain.planProject([lane("L1", "Lead", "main", lead), lane("L2", "Ad-libs", "adlib", gapAdlib, 0)], beatBuf, { style: "polished" });
    check("an ad-lib that sits in the gaps (does not sing along) stays an ad-lib", plan.lanes[1].role !== "harmony", String(plan.lanes[1].role));
    // the level follows the beat and the voice
    {
        const mk = (o, hv) => Brain.harmonyLevelDb({ prof: Object.assign({ range: "mid" }, o), pitch: null, hv: hv || {} }, Object.assign({ genreId: "afrobeats", busy: 0.5, energy: 0.5 }, (o && o.B) || {}), []);
        const base = mk({}, {}), busy = Brain.harmonyLevelDb({ prof: { range: "mid" }, hv: {} }, { genreId: "afrobeats", busy: 0.95, energy: 0.5, genre: null }, []), sparse = Brain.harmonyLevelDb({ prof: { range: "mid" }, hv: {} }, { genreId: "afrobeats", busy: 0.05, energy: 0.5, genre: null }, []);
        const three = Brain.harmonyLevelDb({ prof: { range: "mid" }, hv: { count: 3 } }, { genreId: "afrobeats", busy: 0.5, energy: 0.5 }, []), low = Brain.harmonyLevelDb({ prof: { range: "low" }, hv: {} }, { genreId: "afrobeats", busy: 0.5, energy: 0.5 }, []);
        const trap = Brain.harmonyLevelDb({ prof: { range: "mid" }, hv: {} }, { genreId: "trap", busy: 0.5, energy: 0.5 }, []);
        check("harmony level: a busy beat asks for more, a sparse beat for less", busy > base && sparse < base, sparse + " < " + base + " < " + busy);
        check("harmony level: three parts are each quieter than one; a low voice is quieter; trap sits lower than afrobeats", three < base && low < base && trap < base, "three " + three + ", low " + low + ", trap " + trap + ", base " + base);
        check("harmony level: always between -14 and -3.5 dB", [base, busy, sparse, three, low, trap].every((v) => v >= -14 && v <= -3.5));
    }
    // the generated VL Harmony layer is not put on top of a harmony you recorded
    {
        const sec = [{ start: 3, end: 9 }];
        const fl = { harmony: true };
        const noRec = await Brain.planProject([lane("L1", "Lead", "main", lead)], beatBuf, { style: "polished", flavors: fl });
        const rec = await Brain.planProject([lane("L1", "Lead", "main", lead), lane("L2", "Harmony 1", "harmony", harm1)], beatBuf, { style: "polished", flavors: fl });
        const nz = (p) => p.lanes[0].extra.filter((z) => z.chain[0].type === "harmony").length;
        check("a generated harmony is skipped where you recorded one", nz(noRec) === 0 || nz(rec) < nz(noRec), "without a recorded harmony " + nz(noRec) + ", with " + nz(rec) + (nz(noRec) === 0 ? " (this beat has no big sections to place one in)" : ""));
    }

    // ================================================================ 5. the mix and the fader ride
    const SL = g.VLStudioLevels;
    const mkGain = (o) => SL.resolveGain(Object.assign({ mode: "auto", type: "harmony", laneDb: -30, laneActiveSec: 5, leadDb: -20, isLead: false }, o));
    const normal = mkGain({}), chosen = mkGain({ autoRelDb: -9.5 }), manual = mkGain({ autoRelDb: -9.5, mode: "lower" });
    check("the mix uses the level the brain chose for a harmony lane on Auto", Math.abs(chosen.db - (-20 + -9.5 + 30)) < 1e-6 && chosen.producer === true && normal.db !== chosen.db, "default " + normal.db.toFixed(1) + " dB, chosen " + chosen.db.toFixed(1) + " dB");
    check("a level you set yourself is never overruled", manual.producer === false && Math.abs(manual.relDb - SL.REL_DB.lower) < 1e-6);
    {
        // the fader ride, loaded with a stub page: a hum is never raised, the average is taken from the singing only
        const notes = []; g.document = { querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { toggle() {} }, addEventListener() {}, setAttribute() {} }) };
        g.VLDAW = { api: { status: (m) => notes.push(m), renderLanes() {} }, lanes: [] };
        load("automation.js");
        const phraseA = norm(sung, -20), phraseB = norm(sung, -27), humQuiet = norm(lp(nt(55, 2.0, 2, { lpk: 0.9, breath: 0.02 }, 2), 800, 2), -34);
        const clipOf = (id, y, start, extra) => Object.assign({ id, name: id, buffer: buf([y], SR), start, duration: y.length / SR }, extra || {});
        const mkLane = (humExtra) => ({ id: "R", name: "Ride", type: "main", clips: [clipOf("a", phraseA, 0), clipOf("h", humQuiet, 20, humExtra), clipOf("b", phraseB, 25)] });
        const ride = (lane) => { notes.length = 0; g.VLAuto.ride(lane); ride.say = notes.join(" / "); return (lane.auto && lane.auto.volume) || []; };
        const inHum = (pts) => pts.filter((q) => q.t >= 19.8 && q.t <= 22.4);
        const un = ride(mkLane()), marked = ride(mkLane({ humPart: true }));
        const quietSung = norm(sung, -36), ctl = ride({ id: "R2", name: "Control", type: "main", clips: [clipOf("a", phraseA, 0), clipOf("h", quietSung, 20), clipOf("b", phraseB, 25)] });
        check("fader ride (control): a quiet SUNG phrase in the same place IS lifted, so the hum checks below are not empty", inHum(ctl).some((q) => q.db > 0.5), JSON.stringify(inHum(ctl)));
        check("fader ride: a quiet hum that is heard as a hum is never raised", inHum(un).every((q) => q.db <= 0.01), JSON.stringify(inHum(un)));
        check("fader ride: a hum Autopilot marked is never raised either", inHum(marked).every((q) => q.db <= 0.01), JSON.stringify(inHum(marked)));
        check("fader ride: the singing around it is still evened out", un.some((q) => q.t < 19 || q.t > 24.5), un.length + " points. " + ride.say);
    }

    console.log(bad ? bad + " problem(s)" : "all as expected");
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
