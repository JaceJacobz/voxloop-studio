"use strict";
// Song Doctor v2.42.0: absolute targets per style, the fault catalog, planning the takes together, and loudness-over-the-beat balance.
// Synthetic audio and synthetic spectra: these check the wiring and the arithmetic, not how a given singer sounds.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
const S = require("./synth-voice");
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine; load("studio.js");
const SD = require("../js/songdoctor.js"), E = g.VLStudio.engine, C = E.BAND_CENTRES, T = E.TARGET_DB;
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const dev = (fn) => C.map((f) => fn(f));                       // a deviation curve (dB over the target) built from a function of frequency
const between = (f, lo, hi) => f >= lo && f <= hi;
const ids = (faults) => faults.map((x) => x.id).sort().join(",");

// ---- 1. targets
const targets = Object.keys(SD.STYLES).map((k) => SD.targetFor(k, T, C));
check("every style gives a 23-band tone target, a loudness window, a dynamics window and a noise limit", targets.every((t) => t.toneDb.length === C.length && t.voiceOverBeatDb[0] < t.voiceOverBeatDb[1] && t.crestDb[0] < t.crestDb[1] && t.snrMinDb > 0));
check("universal is the app's own curve, unchanged", JSON.stringify(SD.targetFor("universal", T, C).toneDb) === JSON.stringify(T));
check("an unknown style falls back to universal", SD.targetFor("nonsense", T, C).id === "universal");
check("styles differ where they should: rap is leaner in the low-mids and brighter in presence than universal", (() => { const r = SD.targetFor("rap", T, C).toneDb; return r[C.indexOf(317)] < T[C.indexOf(317)] && r[C.indexOf(3175)] > T[C.indexOf(3175)]; })());
check("the loudness window can be moved to the terms of a take measured before the mix", (() => { const a = SD.targetFor("rap", T, C, 0).voiceOverBeatDb, b = SD.targetFor("rap", T, C, 3).voiceOverBeatDb; return Math.abs(b[0] - a[0] - 3) < 1e-9 && Math.abs(b[1] - a[1] - 3) < 1e-9; })());
check("the source says these numbers are estimates", /estimate/.test(targets[0].source));
const flat = (db) => C.map(() => db);
check("deviation: a take exactly on the target (at any overall level) deviates by 0", SD.deviation(T.map((v) => v + 17), T, C).every((v) => Math.abs(v) < 1e-9));
check("deviation shows a 6 dB bump where it is, whatever the overall level", (() => { const m = T.map((v, i) => v + 5 + (between(C[i], 320, 650) ? 6 : 0)), d = SD.deviation(m, T, C); return d[C.indexOf(504)] > 3.5 && Math.abs(d[C.indexOf(1000)]) < 2.5; })());

// ---- 2. take statistics on synthetic recordings
const sr = 44100, voice = S.render(S.sung(220, 1, 12), { seed: 5, sr }).x;
const scaled = (x, k) => { const y = new Float32Array(x.length); for (let i = 0; i < x.length; i++) y[i] = x[i] * k; return y; };
const withNoise = (x, amp, seed) => { const y = Float32Array.from(x); let r = seed || 1; for (let i = 0; i < y.length; i++) { r = (r * 1664525 + 1013904223) >>> 0; y[i] += ((r / 4294967296) * 2 - 1) * amp; } return y; };
const withTone = (x, hz, amp) => { const y = Float32Array.from(x); for (let i = 0; i < y.length; i++) y[i] += amp * Math.sin(2 * Math.PI * hz * i / sr); return y; };
const quietVoice = scaled(voice, 0.3);
const clean = SD.takeStats(withNoise(quietVoice, 0.0004, 2), sr), hum = SD.takeStats(withTone(withNoise(quietVoice, 0.0004, 2), 60, 0.01), sr), hum2 = SD.takeStats(withTone(withTone(withTone(withNoise(quietVoice, 0.0004, 2), 50, 0.008), 100, 0.006), 150, 0.005), sr);
check("a clean recording shows no hum, no clipping, no offset", clean && clean.humDb < 9 && clean.clipShare === 0 && Math.abs(clean.dc) < 0.004, clean ? "hum " + clean.humDb.toFixed(1) + " dB, snr " + clean.snrDb.toFixed(0) : "null");
check("mains hum at 60 Hz is found, with its frequency", hum && hum.humDb >= 9 && hum.humHz === 60, hum ? hum.humDb.toFixed(1) + " dB at " + hum.humHz : "null");
check("mains hum at 50 Hz is found, with its frequency", hum2 && hum2.humDb >= 9 && hum2.humHz === 50, hum2 ? hum2.humDb.toFixed(1) + " dB at " + hum2.humHz : "null");
const clipped = SD.takeStats(scaled(voice, 6).map((v) => Math.max(-1, Math.min(1, v))), sr), dcv = SD.takeStats(quietVoice.map((v) => v + 0.02), sr);
check("clipping is found", clipped && clipped.clipShare > 0.001, clipped ? (clipped.clipShare * 100).toFixed(2) + "%" : "null");
check("a constant offset is found", dcv && Math.abs(dcv.dc - 0.02) < 0.002);
const noisy = SD.takeStats(withNoise(quietVoice, 0.02, 3), sr);
check("a noisy room gives a low signal-to-noise figure", noisy && clean && noisy.snrDb < clean.snrDb - 10 && noisy.snrDb < 18, noisy ? "snr " + noisy.snrDb.toFixed(0) + " vs clean " + clean.snrDb.toFixed(0) : "null");
check("too little audio gives null, not a guess", SD.takeStats(new Float32Array(1000), sr) === null && SD.takeStats(new Float32Array(sr * 3), sr) === null);

// ---- 3. fault catalog
const T0 = SD.targetFor("universal", T, C), D = (fn) => SD.diagnose(null, dev(fn), C, T0);
check("an on-target take has no tone faults", D(() => 0).length === 0);
check("boxy: excess at 320-650 Hz", ids(D((f) => (between(f, 320, 650) ? 7 : 0))) === "boxy");
check("muddy: excess at 160-320 Hz", D((f) => (between(f, 150, 320) ? 7 : 0)).some((x) => x.id === "muddy"));
check("nasal: excess at 0.8-1.6 kHz", ids(D((f) => (between(f, 800, 1600) ? 7 : 0))) === "nasal");
check("harsh: excess at 2.5-5 kHz", D((f) => (between(f, 2500, 5100) ? 7 : 0)).some((x) => x.id === "harsh"));
check("thin: too little at 200-500 Hz", D((f) => (between(f, 200, 520) ? -7 : 0)).some((x) => x.id === "thin"));
check("dull: too little at 1.5-5 kHz", D((f) => (between(f, 1500, 5100) ? -6 : 0)).some((x) => x.id === "dull"));
check("airless: too little above 8 kHz", D((f) => (between(f, 8000, 13000) ? -9 : 0)).some((x) => x.id === "airless"));
check("hissy: excess above 6 kHz", D((f) => (between(f, 6000, 13000) ? 7 : 0)).some((x) => x.id === "hissy"));
check("sibilant: the S band stands out from the band below it (reported, not EQ'd)", (() => { const r = D((f) => (between(f, 5000, 9000) ? 9 : 0)).find((x) => x.id === "sibilant"); return r && r.fix === null && /De-Esser/.test(r.note); })());
check("a small deviation is not a fault (a bit of colour is a voice)", D((f) => (between(f, 320, 650) ? 2.5 : 0)).length === 0);
check("faults come worst first and every one carries how bad it is", (() => { const r = D((f) => (between(f, 320, 650) ? 12 : between(f, 6000, 13000) ? 4.5 : 0)); return r.length >= 2 && r[0].severity >= r[1].severity && r.every((x) => x.severity > 0 && x.severity <= 1 && x.label.length > 8); })());
const stats = (o) => Object.assign({ activeDb: -20, floorDb: -60, snrDb: 40, dynDb: 10, crestDb: 12, clipShare: 0, dc: 0, peakDb: -3, humDb: 0, humHz: 0, rumbleDb: -30 }, o);
const S0 = (o) => SD.diagnose(stats(o), null, C, T0);
check("a clean recording has no recording faults", S0({}).length === 0);
check("hum gets a notch fix at the right frequency", (() => { const f = S0({ humDb: 15, humHz: 60 }).find((x) => x.id === "hum"); return f && f.fix.kind === "hum" && f.fix.hz === 60; })());
check("rumble and DC get a high-pass fix", (() => { const r = S0({ rumbleDb: -2, dc: 0.02 }); return r.find((x) => x.id === "rumble").fix.kind === "hp" && r.find((x) => x.id === "dc").fix.hz === 20; })());
check("noise, clipping, squashing, unevenness and a very quiet take are REPORTED honestly, never claimed as fixed", (() => { const r = S0({ snrDb: 8, clipShare: 0.01, crestDb: 4, dynDb: 22, activeDb: -45 }); return ["noisy", "clipped", "squashed", "uneven", "quiet"].every((k) => { const f = r.find((x) => x.id === k); return f && f.fix === null && f.note.length > 10; }); })());
check("the noise limit follows the style (R&B asks for a cleaner take than rap)", S0({ snrDb: 19 }).length === 0 && SD.diagnose(stats({ snrDb: 19 }), null, C, SD.targetFor("rnb", T, C)).some((x) => x.id === "noisy"));

// ---- 4. planning the takes together
const P = (takes, o) => SD.planTakes(takes, Object.assign({ centres: C }, o || {}));
const boxy = dev((f) => (between(f, 320, 650) ? 8 : 0)), mild = dev((f) => (between(f, 320, 650) ? 6 : 0)), good = dev(() => 0), dull = dev((f) => (between(f, 1500, 5100) ? -6 : 0));
const one = P([{ id: "a", devDb: boxy, secs: 40 }])[0];
check("a single take is judged against the target alone: the boxy range comes down, nothing else moves", one.alpha === 1 && one.gains.g500 < 0 && one.gains.g320 < 0 && one.gains.g2000 === 0 && one.gains.g5000 === 0 && one.gains.g8000 === 0 && one.needed, JSON.stringify(one.gains));
const two = P([{ id: "a", devDb: boxy, secs: 40 }, { id: "b", devDb: boxy, secs: 40 }]);
check("two takes that AGREE with each other but are both boxy are both pulled to the target, not left agreeing", two.every((p) => p.gains.g500 < 0) && two[0].alpha >= 0.5, "alpha " + two[0].alpha.toFixed(2));
const mix = P([{ id: "good", devDb: good, secs: 60 }, { id: "bad", devDb: boxy, secs: 40 }]);
check("a take on the target is left alone and the boxy one comes down toward it", !mix[0].needed && mix[1].needed && mix[1].gains.g500 < 0, JSON.stringify(mix.map((p) => p.gains.g500)));
// the case that matters: the take that would be the reference is itself only half there
const half = P([{ id: "ref", devDb: mild, secs: 70 }, { id: "bad", devDb: dev((f) => (between(f, 320, 650) ? 9 : between(f, 1500, 5100) ? -6 : 0)), secs: 40 }]);
check("a reference that is itself off the target is not copied: it moves toward the target too", half[0].gains.g500 < 0 && half[0].needed, "reference g500 " + half[0].gains.g500);
check("the worse take is corrected MORE than the half-good reference and is not pulled all the way to it", half[1].gains.g500 < half[0].gains.g500 && half[1].gains.g2000 > 0, "bad g500 " + half[1].gains.g500 + ", g2000 " + half[1].gains.g2000);
check("takes far from the target trust the target more than takes that are close to it", P([{ id: "a", devDb: boxy, secs: 40 }, { id: "b", devDb: dull, secs: 40 }])[0].alpha > P([{ id: "a", devDb: dev((f) => (between(f, 320, 650) ? 4 : 0)), secs: 40 }, { id: "b", devDb: dev((f) => (between(f, 320, 650) ? 3 : 0)), secs: 40 }])[0].alpha);
check("every gain stays inside the caps (down 8 dB, up 3 dB); the 160 Hz band only ever cuts; nothing else below 320 Hz is touched", P([{ id: "a", devDb: dev((f) => (f >= 250 ? 20 : -30)), secs: 30 }, { id: "b", devDb: dev((f) => (f >= 250 ? -20 : 30)), secs: 30 }]).every((p) => Object.keys(p.gains).every((k) => p.gains[k] >= -8 - 1e-9 && p.gains[k] <= 3 + 1e-9) && (p.gains.g160 || 0) <= 0 && !("g200" in p.gains) && !("g100" in p.gains)));
check("a noisy take is never boosted at the top (it would lift the hiss)", (() => { const p = P([{ id: "n", devDb: dev((f) => (f >= 5000 ? -9 : 0)), secs: 30, stats: { snrDb: 8 } }])[0]; return p.gains.g5000 === 0 && p.gains.g8000 === 0 && p.gains.air <= 0; })());
check("deviations inside the dead band change nothing", (() => { const p = P([{ id: "q", devDb: dev((f) => (between(f, 320, 650) ? 1.2 : 0)), secs: 30 }])[0]; return !p.needed && Object.values(p.gains).every((v) => v === 0); })());
check("a plan reports how far the worst stretch of the take is from the target, and the quality it was given", one.worstDb >= 6 && one.quality > 0 && one.quality < 1);

// ---- 5. balance
const win = [7, 10.5], near = (a, b) => Math.abs(a - b) < 1e-9;
const maj = SD.planBalance([{ id: "r1", vobDb: 13, secs: 40 }, { id: "r2", vobDb: 13, secs: 50 }, { id: "j", vobDb: 9, secs: 40 }], win);
check("when the MAJORITY is the hot one, the style window (not the median) decides who is off: the hot lanes come down and the quiet one goes up less", near(maj.refDb, 10.5) && maj.trims.r1 < 0 && maj.trims.r2 < 0 && maj.trims.j > 0 && maj.trims.j < Math.abs(maj.trims.r1) + 1, JSON.stringify(maj.trims));
const nowin = SD.planBalance([{ id: "r1", vobDb: 13, secs: 40 }, { id: "r2", vobDb: 13, secs: 50 }, { id: "j", vobDb: 9, secs: 40 }], null);
check("without a window the median wins, and the quiet lane is the one that moves (the old behaviour)", near(nowin.refDb, 13) && nowin.trims.r1 === 0 && nowin.trims.j > 0);
check("lanes already within 1 dB of each other are left alone", SD.planBalance([{ id: "a", vobDb: 9, secs: 30 }, { id: "b", vobDb: 9.6, secs: 30 }], win).moved.length === 0);
check("a trim never exceeds 6 dB either way", Object.values(SD.planBalance([{ id: "a", vobDb: 30, secs: 30 }, { id: "b", vobDb: -10, secs: 30 }, { id: "c", vobDb: 9, secs: 30 }], null).trims).every((t) => Math.abs(t) <= 6));
check("one lane alone is never trimmed", Object.keys(SD.planBalance([{ id: "a", vobDb: 15, secs: 30 }], win).trims).length === 0);
{
    const sr2 = 22050, N2 = sr2 * 24, beat = new Float32Array(N2), mk = (amp) => { const v = new Float32Array(N2); for (let i = 0; i < N2; i++) { const t = i / sr2; v[i] = amp * (Math.sin(2 * Math.PI * 523 * t) + 0.7 * Math.sin(2 * Math.PI * 1047 * t) + 0.5 * Math.sin(2 * Math.PI * 1570 * t)); } return v; };
    for (let i = 0; i < N2; i++) { const t = i / sr2; beat[i] = 0.08 * Math.sin(2 * Math.PI * 60 * t) + 0.05 * Math.sin(2 * Math.PI * 440 * t) + 0.05 * Math.sin(2 * Math.PI * 880 * t); }
    const a = SD.voiceOverBeatDb(mk(0.1), beat, sr2), b = SD.voiceOverBeatDb(mk(0.2), beat, sr2);
    check("voice-over-beat: doubling the voice raises it by about 6 dB", a && b && Math.abs((b.vobDb - a.vobDb) - 6.0) < 1.2, a && b ? a.vobDb.toFixed(1) + " -> " + b.vobDb.toFixed(1) : "null");
    check("voice-over-beat: no singing gives no verdict", SD.voiceOverBeatDb(new Float32Array(N2), beat, sr2) === null);
}
const sbWin = (() => { const sr2 = 22050, N2 = sr2 * 90, beat = new Float32Array(N2); for (let i = 0; i < N2; i++) { const t = i / sr2; beat[i] = 0.05 * Math.sin(2 * Math.PI * 440 * t) + 0.05 * Math.sin(2 * Math.PI * 880 * t) + 0.04 * Math.sin(2 * Math.PI * 1320 * t); } const m = new Float32Array(N2); for (let i = 0; i < N2; i++) { const t = i / sr2, a = t < 60 ? 0.22 : 0.1; m[i] = beat[i] + a * (Math.sin(2 * Math.PI * 523 * t) + 0.7 * Math.sin(2 * Math.PI * 1047 * t) + 0.5 * Math.sin(2 * Math.PI * 1570 * t)); } return { sr2, beat, m }; })();
const sbMed = SD.sectionBalance([sbWin.m], [sbWin.beat], sbWin.sr2), sbRange = SD.sectionBalance([sbWin.m], [sbWin.beat], sbWin.sr2, { vobRangeDb: [2, 5] });
check("section balance with a loudness window names the HOT majority, not the quieter minority", sbMed && sbRange && sbMed.sections.some((x) => x.devDb < 0) && sbRange.sections.some((x) => x.devDb > 0 && x.from < 30), sbRange ? JSON.stringify(sbRange.sections.map((x) => [x.from, x.to, +x.devDb.toFixed(1)])) : "null");
// ---- v2.44.7: boomy (too much 100-200 Hz) is a fault now, fixed by a cut at 160 Hz; a thin take is never boosted there
const boomyDev = dev((f) => (between(f, 100, 200) ? 9 : 0)), thinDev = dev((f) => (between(f, 100, 200) ? -20 : 0));
const boomTake = SD.diagnose(null, boomyDev, C, SD.targetFor("universal", T, C, 0)), boomPlan = P([{ id: "a", devDb: boomyDev, secs: 30 }])[0], thinPlan = P([{ id: "a", devDb: thinDev, secs: 30 }])[0];
check("a take with too much 100-200 Hz is called boomy", boomTake.some((f) => f.id === "boomy"), boomTake.map((f) => f.id).join(","));
check("and gets a cut at 160 Hz (not a boost anywhere below 250 Hz)", boomPlan.gains.g160 < 0 && boomPlan.gains.g160 >= -8, "g160 " + boomPlan.gains.g160);
check("a take that is thin down there is not boosted (that would make it boomy)", (thinPlan.gains.g160 || 0) <= 0, "g160 " + thinPlan.gains.g160);
console.log(bad ? "\n" + bad + " FAILED" : "\nall targets / faults / planning / balance checks passed"); process.exit(bad ? 1 : 0);
