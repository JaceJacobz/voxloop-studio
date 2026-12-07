"use strict";
// Listen-check after mastering (js/listencheck.js): a bounded listen -> correct -> listen-again loop.
// The songs go through the REAL master (studio.js) first; faults are then put in on purpose (or the master's own result is used as it is),
// and the loop must find each one, fix it, measure again, say so, stop within three rounds, and leave a good song alone.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g; g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("studio.js"); load("levelmatch.js");
const E = g.VLStudio.engine, M = g.VLLevels.engine;
const MR = require("../js/mixreview.js"), LC = require("../js/listencheck.js");
const sr = 44100, n = sr * 20;
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };

// a deterministic "song": shaped noise with a bass-heavy tilt, a little pumping, slightly different left and right (as in mixreview.test.js)
function song() {
  let s = 12345; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  const ch = [new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 2; c++) {
    const x = ch[c]; for (let i = 0; i < n; i++) x[i] = rnd() * 0.12;
    MR.run(x, MR.coef("lowshelf", 150, 9, 0.707, sr)); MR.run(x, MR.coef("lowshelf", 1200, 7, 0.707, sr)); MR.run(x, MR.coef("lowshelf", 3500, 14, 0.707, sr)); MR.run(x, MR.coef("peaking", 800, 3, 0.8, sr));
    for (let i = 0; i < n; i++) x[i] *= 0.8 + 0.2 * Math.sin(2 * Math.PI * 2 * i / sr);
  }
  return ch;
}
const clone = (ch) => ch.map((x) => Float32Array.from(x));
const gainDb = (ch, db) => { const k = Math.pow(10, db / 20); ch.forEach((x) => { for (let i = 0; i < x.length; i++) x[i] *= k; }); return ch; };
const lufs = (ch) => M.integrated(M.momentary(M.hopPowers(ch, sr)));
const tp = (ch) => E.truePeakDb(ch);
const beat = song();
function voiceTrack() {
  let s = 777; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  const ch = [new Float32Array(n), new Float32Array(n)];
  for (let i = Math.round(8 * sr); i < Math.round(14 * sr); i++) { const v = rnd() * 0.10 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * i / sr)); ch[0][i] = v; ch[1][i] = v; }
  ch.forEach((x) => { MR.run(x, MR.coef("highpass", 180, 0, 0.707, sr)); MR.run(x, MR.coef("peaking", 350, 6, 0.7, sr)); });
  return ch;
}
const voice = voiceTrack(), activity = MR.activityMap(voice, sr, 0, n / sr);
const withVoice = () => beat.map((x, c) => { const y = Float32Array.from(x); for (let i = 0; i < n; i++) y[i] += voice[c][i]; return y; });
const TARGET = -12.5;
// bring the beat to a level where (beat + voice) reaches the master at about -13.5 LUFS, like a real mix
{ const probe = beat.map((x, c) => { const y = Float32Array.from(x); for (let i = 0; i < n; i++) y[i] += voice[c][i]; return y; });
  const k = -13.5 - lufs(probe); gainDb(beat, k); gainDb(voice, k); }

const master = (ch, target) => E.master(ch, sr, { targetLufs: target == null ? TARGET : target, ceilingDb: -1, maxLimiterDb: 4.5, meter: M }).channels;
function peaky(level) {
  const L = new Float32Array(n), R = new Float32Array(n); let s = 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  for (let i = 0; i < n; i++) {
    const t = i / sr, b = t % 0.5, kick = Math.exp(-b * 18) * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-b * 30)) * b) * 1.4;
    const bass = 0.25 * Math.sin(2 * Math.PI * 55 * t), pad = 0.12 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t)), hat = (t % 0.25 < 0.02) ? 0.12 * rnd() : 0;
    L[i] = (kick + bass + pad + hat) * level; R[i] = (kick + bass + pad * 0.9 + hat) * level;
  }
  return [L, R];
}
const reference = { beat, sr, activity, limits: null };
const listen = (m, o) => LC.run(m, sr, Object.assign({ MR, reference, studio: E, meter: M, targetLufs: TARGET }, o || {}));
const excess = (h) => h ? { low: h.after.lowDb - h.beat.lowDb, mud: h.after.mudDb - h.beat.mudDb } : null;

// 1. a good song, mastered, is left alone: one round, nothing changed, and it says what it heard
{
  const m = master(withVoice()), before = clone(m), r = listen(m);
  check("clean song: nothing to fix, one round", r.fixes === 0 && r.passes.length === 1 && r.settled, "fixes " + r.fixes + ", rounds " + r.passes.length + ", " + r.final.lufs.toFixed(1) + " LUFS, " + r.final.tpDb.toFixed(2) + " dBTP");
  let same = true; for (let c = 0; c < 2; c++) for (let i = 0; i < n; i += 211) if (r.channels[c][i] !== before[c][i]) { same = false; break; }
  check("clean song: the audio is untouched", same);
  check("clean song: the report says what was heard", /Listen pass:.*LUFS/.test(r.lines.join(" ")) && /All inside the limits/.test(r.lines.join(" ")), r.lines.join(" | ").slice(0, 160));
  check("the input arrays are never changed", m.every((x, c) => x.every((v, i) => i % 997 || v === before[c][i])));
}

// 2. each fault, found AFTER the real master, fixed, and measured again below its limit
for (const [name, id, fault, afterMaster] of [
  ["boomy bass", "low", (ch) => ch.forEach((x) => MR.run(x, MR.coef("lowshelf", 120, 7, 0.707, sr)))],
  ["muddy low-mids", "mud", (ch) => ch.forEach((x) => MR.run(x, MR.coef("peaking", 320, 8, 0.8, sr)))],
  ["sub rumble", "rumble", (ch) => ch.forEach((x) => { for (let i = 0; i < n; i++) x[i] += 0.05 * Math.sin(2 * Math.PI * 14 * i / sr); }), true],
  ["one side louder", "balance", (ch) => { const x = ch[1]; for (let i = 0; i < n; i++) x[i] *= 0.55; }]
]) {
  const raw = withVoice(); if (!afterMaster) fault(raw);
  const m = master(raw); if (afterMaster) { fault(m); gainDb(m, -1.0); }       // (after the master: the master's own low-end tidy would have removed sub-bass that was already in the mix)
  const r = listen(m);
  const ex = excess(r.heard), lim = r.heard && r.heard.limits;
  const fixed = r.passes[0].did.includes(id);
  const tonalOk = id === "low" ? ex.low <= lim.low + 0.3 : id === "mud" ? ex.mud <= lim.mud + 0.3 : true;
  check(name + ": found and fixed after the master", fixed && r.settled, "did " + r.passes.map((p) => p.did.join("+") || "-").join(" / ") + (ex ? ` | bass ${ex.low.toFixed(1)} (limit ${lim.low}), low-mids ${ex.mud.toFixed(1)} (limit ${lim.mud})` : ""));
  check(name + ": measured again and inside the limit", tonalOk && r.passes.length >= 2, "rounds " + r.passes.length);
  check(name + ": true peak at or under the ceiling afterwards", r.final.tpDb <= -0.95, r.final.tpDb.toFixed(2) + " dBTP");
  check(name + ": the report names it", new RegExp({ low: "more bass", mud: "low-mids", rumble: "rumble", balance: "side was" }[id]).test(r.lines.join(" ")) && /Listened again after fixing/.test(r.lines.join(" ")));
}

// 3. a song over the true-peak ceiling (the kind of overs a gain-back after a fix can cause) is turned down
{
  const m = gainDb(master(withVoice()), 1.8), before = tp(m), r = listen(m);
  check("true peak over the ceiling: turned down", before > -0.5 && r.passes[0].did.includes("peak") && r.final.tpDb <= -0.95 && r.final.tpDb >= -1.4, before.toFixed(2) + " -> " + r.final.tpDb.toFixed(2) + " dBTP");
  check("true peak: the report says so", /true peak was/.test(r.lines.join(" ")));
}

// 4. quieter than the target with true-peak headroom to spare: raised, never by more than the cap IN TOTAL and never over the ceiling
{
  const base = master(withVoice()), m = gainDb(clone(base), -1.4), l0 = lufs(m), t0 = tp(m), r = listen(m);
  const up = r.final.lufs - l0;
  check("quiet with headroom: raised toward the target", r.passes[0].did.includes("quiet") && up > 0.6 && up <= 1.55, l0.toFixed(1) + " -> " + r.final.lufs.toFixed(1) + " LUFS (+" + up.toFixed(2) + " dB, headroom was " + (-1 - t0).toFixed(1) + ", target " + TARGET + ")");
  check("raising keeps the true peak under the ceiling", r.final.tpDb <= -0.95, r.final.tpDb.toFixed(2) + " dBTP");
  check("quiet: listened again and settled", r.settled && r.passes.length === 2, "rounds " + r.passes.length);
}
{
  const m = gainDb(master(withVoice()), -7), l0 = lufs(m), r = listen(m), up = r.final.lufs - l0;
  check("far too quiet: the raise stops at the cap over ALL rounds", up > 1.2 && up <= 1.55, "raised " + up.toFixed(2) + " dB in " + r.passes.length + " round(s)");
  check("far too quiet: says what is still missing", !!r.shortOfTarget && r.shortOfTarget.capped && /only gives back up to/.test(r.lines.join(" ")), r.shortOfTarget ? "still " + r.shortOfTarget.short.toFixed(1) + " LU under" : "-");
}

// 5. the master really could not reach the target (peaky drums) and there is no headroom: left as it is, and the report says why (instead of "clean")
{
  const m = master(peaky(0.7), -8), l0 = lufs(m), t0 = tp(m), r = LC.run(m, sr, { MR, studio: E, meter: M, targetLufs: -8 });
  check("master fell short: loudness not touched", Math.abs(r.final.lufs - l0) < 0.05 && !r.passes[0].did.includes("quiet"), l0.toFixed(1) + " LUFS, true peak " + t0.toFixed(2));
  check("master fell short: says so instead of 'clean'", !!r.shortOfTarget && /under the/.test(r.lines.join(" ")) && !/Peaks, loudness and top end are clean/.test(r.lines.join(" ")), r.shortOfTarget ? r.shortOfTarget.short.toFixed(1) + " LU under, headroom " + r.shortOfTarget.head.toFixed(2) + " dB" : "the master reached it");
}

// 6. a hard case: more bass than the cap can take out. Bounded: three rounds at most, the shared cut cap holds
{
  const raw = withVoice(); raw.forEach((x) => MR.run(x, MR.coef("lowshelf", 120, 16, 0.707, sr)));
  const m = master(raw), r = listen(m), cut = r.passes.length;
  check("a fault bigger than the cap: at most three rounds", cut <= 3, "rounds " + cut);
  // measure the real change in the bass-to-body ratio between the master's output and the final song, in the voice-free parts
  const keep = (() => { const f = (s0) => { const a = Math.floor(s0 / sr / activity.cell), b = Math.floor((s0 + 8192) / sr / activity.cell); for (let k = Math.max(0, a); k <= b && k < activity.act.length; k++) if (activity.act[k]) return false; return true; }; return f; })();
  const b0 = MR.measure(m, sr, keep), b1 = MR.measure(r.channels, sr, keep);
  const dropped = b0.lowDb - b1.lowDb;
  check("the total bass cut stays within the 4.5 dB cap", dropped <= 4.5 + 0.8, "bass-to-body dropped " + dropped.toFixed(2) + " dB over " + cut + " round(s)");
  check("it says what is left when it could not finish", r.settled || /limit of 3 rounds|more bass/.test(r.lines.join(" ")));
}

// 7. several faults at once, all found in the first round and all gone after
{
  const raw = withVoice(); MR.run(raw[0], MR.coef("lowshelf", 120, 7, 0.707, sr)); raw.forEach((x) => { MR.run(x, MR.coef("peaking", 320, 7, 0.8, sr)); });
  for (let i = 0; i < n; i++) raw[1][i] *= 0.6;
  const m = master(raw), r = listen(m), found = r.passes[0].did;
  check("several faults: found together", ["mud", "balance"].every((id) => found.includes(id)), "round 1 did " + found.join("+"));
  check("several faults: settled within three rounds", r.settled && r.passes.length <= 3, "rounds " + r.passes.length);
  const ex = excess(r.heard), lim = r.heard.limits;
  check("several faults: inside the limits afterwards", ex.low <= lim.low + 0.3 && ex.mud <= lim.mud + 0.3, `bass ${ex.low.toFixed(1)}/${lim.low}, low-mids ${ex.mud.toFixed(1)}/${lim.mud}`);
}

// 8. without a beat to compare with, and without the master's target: the true peak and rumble are still looked after, nothing crashes
{
  const m = gainDb(master(withVoice()), 1.8);
  const r = LC.run(m, sr, { MR, studio: E, meter: M, targetLufs: null });
  check("no beat, no target: still turns an over-ceiling song down", r.passes[0].did.includes("peak") && r.final.tpDb <= -0.95);
  const r2 = LC.run(withVoice(), sr, {});
  check("no tools at all: nothing happens and nothing throws", r2.fixes === 0 && r2.channels[0].length === n);
}

// 9. output is finite and the same length after a multi-round fix
{
  const raw = withVoice(); raw.forEach((x) => MR.run(x, MR.coef("lowshelf", 120, 8, 0.707, sr)));
  const r = listen(master(raw)); let ok = true;
  for (const x of r.channels) { if (x.length !== n) ok = false; for (let i = 0; i < x.length; i += 89) if (!Number.isFinite(x[i])) { ok = false; break; } }
  check("output is finite and the same length", ok);
}

process.exit(bad ? 1 : 0);
