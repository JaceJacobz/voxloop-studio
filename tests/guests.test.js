"use strict";
// Studio melody "Full band": guest instruments. Every guest must be a real recording from the library, have a playing range, never be an
// instrument the beat already uses, change with the seed, and play from its recording (held ones loop, struck ones ring and are damped).
// (v2.29.0) Who may be a guest is decided by the genre's own sound lists (soundfit.js): answers from its lead list, fills from its plucks, the chime
// from its bright plucks, the soft long notes from its pads; the trumpet only where the genre has one. The producer's taste ranks the allowed ones.
const fs = require("fs"), vm = require("vm"), path = require("path");
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m.padEnd(70) + (x || "")); };
const SR = 44100;
const LIB = new Function(fs.readFileSync(path.join(__dirname, "../js/instrumentmap.js"), "utf8") + ";return INSTRUMENT_LIBRARY")();

function recording(midi, decay) {                                   // test stand-in for a recording: a held tone, or one that dies away
  const n = Math.round(3.5 * SR), d = new Float32Array(n), f = 440 * Math.pow(2, (midi - 69) / 12);
  for (let i = 0; i < n; i++) { const t = i / SR; d[i] = 0.2 * Math.sin(2 * Math.PI * f * t) * (decay ? Math.exp(-t * 2.2) : 1); }
  return { sampleRate: SR, duration: 3.5, numberOfChannels: 1, getChannelData: () => d };
}
const ABOVE = { marimba: 12, vibraphone: 12, kalimba: 12, mbira: 12, balafon: 12, glockenspiel: 12 };
function load() {
  const sb = { console, Math, Float32Array, Float64Array, Uint8Array, Set, Map, WeakMap, Array, Object, Promise, setTimeout, setInterval: () => 0, clearTimeout };
  sb.document = { readyState: "loading", addEventListener() {}, querySelector: () => null, getElementById: () => null };
  sb.window = sb; sb.addEventListener = () => {};
  sb.INSTRUMENT_LIBRARY = LIB;
  sb.instrumentInfo = (id) => LIB[id] || null;
  // like the real recordings: six of them sound an octave above the note they are filed under (measured, see README v2.25.4 / v2.25.5).
  // The REAL js/instrumentbank.js is loaded, so what is tested is the code that offers the recordings (instrumentSet), not a copy of it.
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/instrumentbank.js"), "utf8"), sb);
  const bank = {}; Object.keys(LIB).forEach((id) => LIB[id].notes.forEach((n) => { bank[id + "/" + n] = recording(n + (ABOVE[id] || 0), LIB[id].kind === "decay"); }));
  vm.runInContext("(function (b) { Object.keys(b).forEach(function (k) { INSTRUMENT_BANK[k] = b[k]; }); })", sb)(bank);
  sb.soundInstrumentIds = (sound) => Object.values(sound || {}).filter((v) => typeof v === "string");
  sb.instrumentName = (id) => (LIB[id] && LIB[id].name) || id;
  sb.createEngine = () => ({}); sb.Tone = {}; sb.resolveTemplate = (g, st) => ({ styleId: st || "x", styleName: st || "x" });   // (so buildPlan takes its Beat Lab path)
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/soundfit.js"), "utf8"), sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/producer.js"), "utf8"), sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/melody.js"), "utf8"), sb);
  sb.__fit = vm.runInContext("({ SOUND_FIT, SOUND_FIT_STYLE, soundFitList, soundFits })", sb);
  const T = sb.VLMelody._internal; T.fit = sb.__fit; return T;
}
const T = load();
const rms = (x, a, b) => { a = Math.round(a); b = Math.round(b); let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };

// 1. the tables: every instrument a genre may use as a guest is a recording with a playing range
const GENRES = ["afrobeats", "rnb", "amapiano", "afrohouse", "trap", "afrolust"];
const STYLES = (g) => [null].concat(Object.keys(T.fit.SOUND_FIT_STYLE).filter((st) => T.fit.soundFitList(g, st, "lead").join() !== T.fit.soundFitList(g, null, "lead").join() || true));
let missing = [], noReg = [], notMelodic = [], empty = [];
GENRES.forEach((g) => STYLES(g).forEach((st) => { const P = T.fitPools(g, st); ["answer", "fill", "sparkle", "support"].forEach((r) => { if (!P[r].length) empty.push(g + "/" + st + ":" + r); P[r].forEach((id) => { if (!LIB[id]) missing.push(id); if (!T.REG[id]) noReg.push(id); else if (LIB[id] && LIB[id].kind === "808") notMelodic.push(id); }); }); }));
ok(missing.length === 0, "every possible guest is a recording in the instrument library", missing.join(","));
ok(noReg.length === 0, "every possible guest has a playing range", [...new Set(noReg)].join(","));
ok(notMelodic.length === 0, "no drum / 808 recordings among the guests");
ok(empty.length === 0, "every genre and style has someone for every job (answer, fill, chime, soft notes)", empty.slice(0, 4).join(" "));
const badReg = Object.entries(T.REG).filter(([, r]) => !(r.hi - r.lo >= 12)).map(([k]) => k);
ok(badReg.length === 0, "every range is at least an octave wide (so a line fits)", badReg.join(","));
const F = T.fit;
ok(GENRES.every((g) => STYLES(g).every((st) => { const P = T.fitPools(g, st); return P.answer.every((i) => F.soundFitList(g, st, "lead").includes(i)) && P.fill.every((i) => F.soundFitList(g, st, "pluck").includes(i)) && P.support.every((i) => F.soundFitList(g, st, "pad").includes(i)) && P.sparkle.every((i) => F.soundFitList(g, st, "pluck").includes(i)); })),
  "the pools are the genre's own lead / pluck / pad lists, nothing from outside them (all genres x all styles)");
ok(T.fitPools("afrobeats", "afropop").answer.indexOf("trumpet") < 0 && T.fitPools("afrobeats", "highlife").answer.includes("trumpet") && T.fitPools("rnb", null).answer.includes("trumpet") && T.fitPools("trap", "hardtrap").answer.indexOf("trumpet") < 0, "the trumpet is an answer voice only where the genre uses one (highlife, R&B), not in afropop or trap");
ok(T.fitPools("trap", "hardtrap").answer.indexOf("saxophone") < 0 && T.fitPools("amapiano", "classic").fill.indexOf("guitar-electric") < 0, "no sax in trap, no electric guitar fills in amapiano");
ok(T.fitPools("polka", null) === null, "a genre with no list has no pools (the neutral set is used)");

// 2. choosing
const ctxOf = (g, st) => ({ genre: g, style: st, scale: "minor", bpm: 100 });
const g1 = T.chooseGuests("afrobeats", { lead: "kalimba", pluck: "guitar-nylon" }, 1, ctxOf("afrobeats", "afropop"));
ok(g1.answer.length === 2 && g1.fill && g1.sparkle && g1.support, "a guest for every role is chosen", JSON.stringify(g1));
ok(!g1.all.includes("kalimba") && !g1.all.includes("guitar-nylon"), "never an instrument the beat already plays");
ok(!g1.all.includes("trumpet"), "no trumpet for an afropop beat (it is not an afropop sound)");
const again = T.chooseGuests("afrobeats", { lead: "kalimba", pluck: "guitar-nylon" }, 1, ctxOf("afrobeats", "afropop"));
ok(JSON.stringify(again) === JSON.stringify(g1), "the same seed gives the same guests");
ok(typeof g1.vibe === "string" && g1.vibe.length > 2, "the producer read a vibe for the take", g1.vibe);
const seen = new Set(); for (let s = 1; s <= 12; s++) seen.add(T.chooseGuests("amapiano", null, s, ctxOf("amapiano", "classic")).all.join("+"));
ok(seen.size >= 4, "other seeds ('Regenerate') bring other instruments", seen.size + " different line-ups in 12 seeds");
const noGuest = T.chooseGuests("nope-style", null, 3, null);
ok(noGuest.all.length > 0 && noGuest.vibe == null, "an unknown style falls back to the neutral set");
let inPool = true, trumpetAfropop = 0, trumpetHighlife = 0, taken = 0;
for (let s = 1; s <= 40; s++) GENRES.forEach((k) => ["afropop", "highlife", "afrorave", "hardtrap", "classic", null].forEach((st) => {
  const own = { lead: "flute", chords: "piano", pad: "organ", pluck: "marimba", bass: "808-deep" };
  const g = T.chooseGuests(k, own, s, ctxOf(k, st)), P = T.fitPools(k, st);
  if (!g.answer.every((i) => P.answer.includes(i)) || (g.fill && !P.fill.includes(g.fill)) || (g.sparkle && !P.sparkle.includes(g.sparkle)) || (g.support && !P.support.includes(g.support))) inPool = false;
  if (g.all.some((i) => ["flute", "piano", "organ", "marimba"].includes(i) && Object.values(own).includes(i))) taken++;
  if (k === "afrobeats" && st === "afropop" && g.all.includes("trumpet")) trumpetAfropop++;
  if (k === "afrobeats" && st === "highlife" && g.all.includes("trumpet")) trumpetHighlife++;
}));
ok(inPool, "guests only come from their genre's list for that job (40 seeds x 6 genres x 6 styles)");
ok(taken === 0, "and never an instrument the beat already plays");
ok(trumpetAfropop === 0 && trumpetHighlife > 0, "the trumpet is never a guest in afropop, and does come in highlife", "afropop " + trumpetAfropop + ", highlife " + trumpetHighlife + " of 40");

// 2b. the plan: the beat's own sounds lead, the trumpet is not a default
const beatOf = (g, st) => ({ engine: { genre: g, styleId: st, sound: { lead: "s-flute", chords: "s-piano", pad: "s-organ", pluck: "s-marimba", bass: "s-808-deep", log: "s-balafon" } }, key: { scale: "minor" } });
GENRES.forEach((g) => { const pl = T.buildPlan(beatOf(g, null), null, 100, 1, "full"); ok(pl.engine && !pl.palette.answer.includes("trumpet") && pl.palette.answer.length >= 1, "palette for " + g.padEnd(10) + " has no default trumpet: " + pl.palette.answer.join("+") + " (support " + pl.palette.support + ")"); });
const tonly = T.buildPlan(beatOf("afrobeats", null), null, 100, 1, "trumpet");
ok(tonly.palette.answer.join() === "trumpet" && !tonly.guests, "\"Trumpet only\" still means the trumpet (the person's own choice is never overridden)");
const match = T.buildPlan(beatOf("rnb", "slowjam"), null, 100, 1, "auto");
ok(match.guests === null && match.palette.answer.length >= 1, "\"Match the beat\" brings no guests");
ok(T.buildPlan(beatOf("trap", null), null, 100, 1, "full").palette.room < T.buildPlan(beatOf("afrobeats", null), null, 100, 1, "full").palette.room, "trap leaves more room around the voice than Afrobeats");
ok(T.isRecorded("saxophone") && T.isRecorded("piano") && T.isRecorded("guitar-electric") && T.isRecorded("trumpet") && !T.isRecorded("lead") && !T.isRecorded("pluck") && !T.isRecorded("keys") && !T.isRecorded("bell"), "any instrument that is not one of the beat's four engine parts plays from its own recording");

// 2c. the producer's reasoning is said in words, from what was really chosen
const pl1 = T.buildPlan(beatOf("afrobeats", "afropop"), null, 100, 1, "full");
const why1 = T.whyText(pl1, { byRole: { answer: ["lead", "saxophone"], fill: ["kalimba"], sparkle: ["vibraphone"], support: ["organ"] } });
ok(/Afrobeats/.test(why1) && /saxophone/.test(why1) && /kalimba/.test(why1) && /beat's own flute/.test(why1) && /No trumpet/.test(why1), "the reasoning names the genre, the beat's own flute and each guest, and why there is no trumpet", why1);
const why2 = T.whyText(T.buildPlan(beatOf("rnb", "slowjam"), null, 100, 1, "full"), { byRole: { answer: ["keys"], fill: [], sparkle: [], support: [] } });
ok(/R&B/.test(why2) && /extra space/.test(why2), "R&B says it keeps extra space around the voice", why2);
ok(!/No trumpet/.test(T.whyText(T.buildPlan(beatOf("afrobeats", "highlife"), null, 100, 1, "full"), { byRole: { answer: ["trumpet"] } })), "where the trumpet plays, it is not said to be left out");

// 3. playing
const held = new Float32Array(SR * 6); T.renderRecorded(held, SR, { t: 0.5, dur: 4.5, midi: 64, vel: 0.8, role: "answer" }, {}, "saxophone");
ok(rms(held, SR * 0.6, SR * 1.2) > 0.03 && rms(held, SR * 3.5, SR * 4.5) > 0.03, "a held instrument (sax) sounds, and is kept going past its recording's end", "rms " + rms(held, SR * 3.5, SR * 4.5).toFixed(3));
ok(rms(held, 0, SR * 0.49) === 0 && rms(held, Math.round(SR * 5.3), SR * 6) < 1e-4, "it is silent before the note and stops after it");
const struck = new Float32Array(SR * 6); T.renderRecorded(struck, SR, { t: 0.5, dur: 0.4, midi: 72, vel: 0.8, role: "fill" }, {}, "kalimba");
ok(rms(struck, SR * 0.5, SR * 0.7) > 0.02, "a struck instrument (kalimba) sounds on the hit", "rms " + rms(struck, SR * 0.5, SR * 0.7).toFixed(3));
ok(rms(struck, Math.round(SR * 1.3), SR * 6) < 1e-4, "and is damped soon after the note ends (does not ring on)");
ok(rms(struck, 0, SR * 0.49) === 0, "nothing before it");
const loud = new Float32Array(SR * 3), soft = new Float32Array(SR * 3);
T.renderRecorded(loud, SR, { t: 0.2, dur: 1, midi: 62, vel: 0.9, role: "answer" }, {}, "flute"); T.renderRecorded(soft, SR, { t: 0.2, dur: 1, midi: 62, vel: 0.4, role: "answer" }, {}, "flute");
ok(rms(loud, SR * 0.3, SR * 1) > rms(soft, SR * 0.3, SR * 1), "harder playing is louder");
const sp = new Float32Array(SR * 3), an = new Float32Array(SR * 3);
T.renderRecorded(sp, SR, { t: 0.2, dur: 1, midi: 76, vel: 0.8, role: "sparkle" }, {}, "vibraphone"); T.renderRecorded(an, SR, { t: 0.2, dur: 1, midi: 76, vel: 0.8, role: "answer" }, {}, "vibraphone");
ok(rms(sp, SR * 0.2, SR * 0.7) < rms(an, SR * 0.2, SR * 0.7), "a chime is placed softer than an answer");
// 3b. a written note sounds as written (the recording's own octave is accounted for)
function hzOf(x, from, n, lo, hi) {                                       // autocorrelation: the first lag that is nearly as good as the best one
  const cs = []; let best = 0;
  for (let lag = Math.floor(SR / hi); lag < Math.floor(SR / lo); lag++) { let s = 0, e1 = 0, e2 = 0; for (let i = 0; i < n; i++) { const a = x[from + i], b = x[from + i + lag]; s += a * b; e1 += a * a; e2 += b * b; } const c = s / Math.sqrt(e1 * e2 + 1e-18); cs.push([lag, c]); if (c > best) best = c; }
  const first = cs.find(([, c], i) => c >= 0.97 * best && (i === 0 || c >= cs[i - 1][1]) && (i === cs.length - 1 || c >= cs[i + 1][1]));
  return SR / (first || cs[0])[0];
}
Object.keys(ABOVE).concat(["saxophone", "cello"]).forEach((id) => {
  const midi = id === "cello" ? 52 : id === "glockenspiel" ? 84 : 72, r = T.REG[id];       // a note inside the instrument's own sounding range (outside it the player moves it by whole octaves)
  const o = new Float32Array(SR * 3); T.renderRecorded(o, SR, { t: 0.1, dur: 1.2, midi, vel: 0.8, role: "answer" }, {}, id);
  const f = hzOf(o, Math.round(SR * 0.2), 3000, 150, 1500), want = 440 * Math.pow(2, (midi - 69) / 12), cents = 1200 * Math.log2(f / want);
  ok(Math.abs(cents) < 30, "a written note sounds as written: " + id.padEnd(13), Math.round(cents) + " cents");
});
ok(Object.keys(ABOVE).every((id) => T.REG[id].lo >= 48), "the six octave-corrected instruments have sounding ranges");

// 4. nothing recorded -> nothing played, nothing made up
const sb2 = load; const none = new Float32Array(SR * 2); let threw = false;
try { const T2 = (function () { const s = { console, Math, Float32Array, Float64Array, Uint8Array, Set, Map, WeakMap, Array, Object, Promise, setTimeout, setInterval: () => 0, clearTimeout }; s.document = { readyState: "loading", addEventListener() {}, querySelector: () => null, getElementById: () => null }; s.window = s; s.addEventListener = () => {}; s.instrumentSet = () => null; vm.createContext(s); vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/melody.js"), "utf8"), s); return s.VLMelody._internal; })(); T2.renderRecorded(none, SR, { t: 0.2, dur: 1, midi: 62, vel: 0.8, role: "answer" }, {}, "cello"); } catch (e) { threw = true; }
ok(!threw && rms(none, 0, none.length) === 0, "a guest whose recordings are missing plays nothing (never a code-made sound)");
console.log(fail ? "\n" + fail + " FAILED" : "\nall passed (" + pass + ")");
process.exit(fail ? 1 : 0);
