"use strict";
// v2.32.1: a beat that OPENS on the relative minor's chord but rests on the relative major's chord is named after the major, not after its first bars.
// (A real beat, "Greatness": BandLab and Tunebat read A-flat major; Voxloop said F minor because the first chord carried the heaviest single weight.)
// The seven notes are identical for the two names, so this is about the label only. The loops here are synthetic: they reproduce the situation, they
// do not prove how often a real beat falls into it.
const B = require("./synth-beat"), MT = require("../js/musictheory.js");
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
// chord offsets from the minor tonic: i = [0,1], III = [3,0], VI = [8,0], VII = [10,0]; one chord per bar, 8 bars
Object.assign(B.PROGS, {
  twoBarsMinor: [[0, 1], [0, 1], [3, 0], [8, 0], [3, 0], [10, 0], [3, 0], [3, 0]],      // opens on the minor chord for 2 bars, then lives on the major chord and ends on it
  threeBarsMinor: [[0, 1], [0, 1], [0, 1], [3, 0], [8, 0], [3, 0], [10, 0], [3, 0]],     // opens on the minor chord for 3 bars: the start really is the home
  restsOnMinor: [[3, 0], [0, 1], [8, 0], [0, 1], [10, 0], [0, 1], [8, 0], [0, 1]]       // opens on the major chord but rests on the minor one
});
let pass = 0, fail = 0; const ok = (c, name, extra) => { if (c) pass++; else fail++; console.log((c ? "PASS " : "FAIL ") + name + (extra ? "   " + extra : "")); };
const mono = (b) => { const m = new Float32Array(b.channels[0].length); for (let i = 0; i < m.length; i++) m[i] = (b.channels[0][i] + b.channels[1][i]) / 2; return m; };
const run = (prog, pattern, tp, opts) => { const b = B.render({ bpm: 96, pattern, prog, tonic: 48 + tp, bars: 8, seed: tp + 3 }); return MT.analyzeKey(mono(b), b.sr, opts || {}); };
const pcOf = (n) => NAMES.indexOf(n);
const label = (k) => k.key + " " + String(k.scale).toLowerCase();

for (const pattern of ["rnb", "afroOffbeat"]) for (const tp of [5, 0, 2]) {
  const minor = NAMES[tp] + " minor", major = NAMES[(tp + 3) % 12] + " major";
  const old = run("twoBarsMinor", pattern, tp, { relativeSwitch: false }), now = run("twoBarsMinor", pattern, tp);
  ok(label(old).toLowerCase() === minor.toLowerCase(), `${pattern} ${minor}: without the switch it is named after the first chord (documents the old behaviour)`, "got " + label(old));
  ok(label(now).toLowerCase() === major.toLowerCase(), `${pattern} opens on ${minor}, lives on and ends on ${major}: named ${major}`, "got " + label(now));
  ok(now.switched === true && now.relativeTie === true, `${pattern} ${major}: marked as switched and as a relative tie`);
  ok((now.alsoFits || []).some((f) => f.relative && f.key === NAMES[tp] && String(f.scale).toLowerCase() === "minor"), `${pattern} ${major}: ${minor} is kept as "also fits"`);
  ok(now.tonicConfidence <= 0.6, `${pattern} ${major}: the home note is only "fairly sure" (the start disagrees)`, "tonicConfidence " + now.tonicConfidence.toFixed(2));
  ok(now.setRoot === old.setRoot && JSON.stringify(now.mask) === JSON.stringify(old.mask) && now.tuningCents === old.tuningCents, `${pattern} ${major}: the seven notes (and the tuning) are the same either way`, "set " + old.setRoot + " / " + now.setRoot);
}

// a loop that really starts on the minor chord for longer is left alone: the start is the home there
for (const tp of [5, 0, 2]) {
  const now = run("threeBarsMinor", "rnb", tp);
  ok(label(now).toLowerCase() === (NAMES[tp] + " minor").toLowerCase() && !now.switched, `opens on ${NAMES[tp]} minor for 3 of 8 bars: stays ${NAMES[tp]} minor`, "got " + label(now));
}
// a loop that opens on the major chord and rests on the minor one is left alone too
for (const tp of [5, 0]) {
  const now = run("restsOnMinor", "rnb", tp);
  ok(label(now).toLowerCase() === (NAMES[tp] + " minor").toLowerCase() && !now.switched, `rests on ${NAMES[tp]} minor: stays ${NAMES[tp]} minor`, "got " + label(now));
}
// ordinary four-chord loops are never switched (the start and the middle agree, or the end does not back the relative key)
let moved = 0, total = 0;
for (const prog of ["minor2", "major2", "minor4", "major4", "minor4b"]) for (const tp of [0, 2, 4, 7, 9, 10]) {
  const a = run(prog, "rnb", tp, { relativeSwitch: false }), b = run(prog, "rnb", tp); total++; if (label(a) !== label(b)) moved++;
}
ok(moved === 0, "the five ordinary loops x 6 keys keep their names", moved + " of " + total + " changed");
// the switch can be turned off and tuned
ok(run("twoBarsMinor", "rnb", 5, { relativeSwitch: false }).switched === false, "relativeSwitch:false turns it off");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
