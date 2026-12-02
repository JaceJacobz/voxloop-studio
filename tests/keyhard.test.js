"use strict";
// Key detection on songs with a KNOWN key that are hard in the ways real beats are (tests/synth-song.js):
// a recording that is a little flat or sharp, an intro on other chords, a section that lifts to another key.
// What must hold:
//   - the seven notes are right every time (that is what tuning, scale hints and melodies depend on);
//   - the home note is the truth or is NAMED as "also fits" (never silently wrong, never "sure" when it is a coin toss);
//   - a clean single-key song is never reported as split between two keys (no false alarm);
//   - a song that really plays two neighbouring keys says so, leaves both separating notes to the tuner, and is not "100% sure".
const path = require("path");
const MT = require("../js/musictheory.js"), SS = require("./synth-song.js");
const NN = MT.NOTE_NAMES;
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "ok   " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const setOf = (pc, scale) => (String(scale).toLowerCase().indexOf("min") === 0 ? (pc + 3) % 12 : pc);
const sameSeven = (k, pc, scale) => setOf(NN.indexOf(k.key), k.scale) === setOf(pc, scale);
const named = (k, pc, scale) => (NN.indexOf(k.key) === pc && String(k.scale).toLowerCase() === scale) || (k.alsoFits || []).some((a) => NN.indexOf(a.key) === pc && String(a.scale).toLowerCase() === scale);

const P = ["minor4", "major4b", "rnbMinor", "major3", "minor3", "major4"], TUNE = [-35, 0, 30];

// 1. clean single-key songs
{
  let seven = 0, home = 0, falseNear = 0, n = 0, capped = 0; const fails = [];
  for (let t = 0; t < 12; t += 1) {
    const prog = P[(t + 2) % P.length], minor = SS.PROGS[prog][0][1] === 1, tonic = 48 + t + (t > 6 ? -12 : 0), tune = TUNE[t % 3];
    const s = SS.render({ bpm: 96, seed: t * 7 + 1, tuneCents: tune, sections: [{ bars: 16, tonic, prog }] });
    const k = MT.analyzeKey(s.x, s.sr); n++;
    const sc = minor ? "minor" : "major";
    if (sameSeven(k, t, sc)) seven++; else fails.push(NN[t] + " " + sc + " " + prog + " -> " + k.key + " " + k.scale);
    if (named(k, t, sc)) home++;
    if (k.nearSet) falseNear++;
    if (k.confidence >= 0.5) capped++;
  }
  check("clean songs, 12 keys x tunings -35/0/+30c: seven notes right", seven === n, seven + "/" + n + (fails.length ? " " + fails.join("; ") : ""));
  check("clean songs: home note right or named as also-fits", home === n, home + "/" + n);
  check("clean songs: never reported as split between two neighbouring keys", falseNear === 0, falseNear + " false alarms");
  check("clean songs: confident (>= 50%) where the audio is clear", capped >= n - 1, capped + "/" + n);
}

// 2. an intro on other chords (the file does not start at home)
{
  let seven = 0, home = 0, n = 0; const fails = [];
  for (let t = 0; t < 12; t += 1) {
    const prog = P[t % P.length], minor = SS.PROGS[prog][0][1] === 1, tonic = 48 + t + (t > 6 ? -12 : 0);
    const introTonic = tonic + (t % 2 ? 5 : -2), introProg = minor ? "major3" : "minor3", sc = minor ? "minor" : "major";
    const s = SS.render({ bpm: 96, seed: 100 + t, tuneCents: (t % 3 - 1) * 25, sections: [{ bars: 4, tonic: introTonic, prog: introProg, drums: false }, { bars: 12, tonic, prog }] });
    const k = MT.analyzeKey(s.x, s.sr); n++;
    if (sameSeven(k, t, sc)) seven++; else fails.push(NN[t] + " " + sc + " -> " + k.key + " " + k.scale);
    if (named(k, t, sc)) home++; else fails.push("home not named: " + NN[t] + " " + sc + " (got " + k.key + " " + k.scale + ")");
  }
  check("4-bar intro on other chords: seven notes right", seven === n, seven + "/" + n + (fails.length ? " " + fails.join("; ") : ""));
  check("4-bar intro on other chords: home note right or named as also-fits", home === n, home + "/" + n);
}

// 3. a song that lifts to a neighbouring key (a fifth or a fourth up) really plays two keys
{
  let near = 0, allowOk = 0, capped = 0, changes = 0, n = 0; const fails = [];
  for (let t = 0; t < 12; t += 1) {
    const up = t % 2 ? 7 : 5, minor = t % 3 === 0, prog = minor ? "minor4" : "major4b", tonic = 48 + t + (t > 6 ? -12 : 0);
    const sec = []; for (let r = 0; r < 2; r++) { sec.push({ bars: 8, tonic, prog }); sec.push({ bars: 8, tonic: tonic + up, prog }); }
    const s = SS.render({ bpm: 96, seed: 300 + t, tuneCents: (t % 3 - 1) * 20, sections: sec });
    const k = MT.analyzeKey(s.x, s.sr); n++;
    if (k.nearSet) near++; else fails.push(NN[t] + " +" + up + " not flagged");
    if (k.nearSet && k.alsoAllow.length > 0 && k.nearNotes.length === 2 && (k.alsoFits || []).some((a) => a.nearSet && a.differsBy && a.differsBy.length === 2)) allowOk++;
    if (k.confidence <= 0.5 && k.tonicConfidence <= 0.6) capped++;
    if (k.keyChanges.length > 0) changes++;
  }
  check("lift to a neighbouring key: reported as split between two keys", near >= n - 1, near + "/" + n + (fails.length ? " " + fails.join("; ") : ""));
  check("lift to a neighbouring key: the separating notes are named and left to the tuner", allowOk >= near, allowOk + "/" + near);
  check("lift to a neighbouring key: confidence is held down, not 100%", capped >= near, capped + "/" + near);
  check("lift to a neighbouring key: the changes are listed with times", changes >= n - 1, changes + "/" + n);
}

// 4. section output has the shape the interface relies on
{
  const s = SS.render({ bpm: 96, seed: 5, tuneCents: 0, sections: [{ bars: 16, tonic: 50, prog: "major4b" }] });
  const k = MT.analyzeKey(s.x, s.sr);
  check("sections list: start, end, set, agreement", Array.isArray(k.sections) && k.sections.length >= 2 && k.sections.every((x) => x.end > x.start && typeof x.setRoot === "string" && typeof x.agrees === "boolean"), k.sections.length + " sections");
  check("a single-key song has all sections agreeing", k.sectionAgreement >= 0.8 && k.keyChanges.length === 0, "agreement " + k.sectionAgreement.toFixed(2));
}

// 5. silence and rubbish still give "no key", not a made-up one
{
  const k = MT.analyzeKey(new Float32Array(44100 * 5), 44100);
  check("silence gives no key", !k.key);
}

console.log(bad ? "\n" + bad + " FAILED" : "\nall passed");
process.exit(bad ? 1 : 0);
