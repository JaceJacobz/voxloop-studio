"use strict";
// Phrase guard (v2.43.2): phrases the tuner glitched or stair-stepped go back as sung; a normal correction is left alone.
const SD = require("../js/songdoctor.js");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const hop = 0.01, N = 1000, sung = (i) => 57 + 0.3 * Math.sin(i / 7) + 0.15 * Math.sin(i / 3);                // a note with vibrato, 10 s of it
const orig = Array.from({ length: N }, (_, i) => sung(i));
const secs = (g) => g.revert.reduce((a, r) => a + r.to - r.from, 0);
const run = (fn, o) => SD.phraseGuard(orig, Array.from({ length: N }, (_, i) => fn(i, orig[i])), hop, o);

const same = run((i, v) => v);
check("untouched audio: nothing goes back", same.revert.length === 0 && same.judged === 10, "judged " + same.judged);
const snap = run((i, v) => v + (i % 200 < 60 ? 1.6 : 0));                                                         // notes pulled a semitone and a half onto the key: normal tuning
check("an ordinary key correction (up to 160 cents) is not mistaken for a glitch", snap.revert.length === 0 || !snap.revert.some((r) => /glitch/.test(r.why)), JSON.stringify(snap.revert).slice(0, 120));
const gentle = run((i, v) => v + 0.12 * Math.sin(i / 20));                                                        // a 12-cent correction
check("a normal small correction is left alone", gentle.revert.length === 0);
const glitch = run((i, v) => (i >= 350 && i < 370 ? v + 19 : v));                                                // 0.2 s at +19 semitones (the real glitch)
check("a glitch is found and only its second goes back", glitch.revert.length === 1 && glitch.revert[0].from >= 3.0 && glitch.revert[0].to <= 4.01 && /glitch/.test(glitch.revert[0].why), JSON.stringify(glitch.revert));
const steps = run((i, v) => 57 + Math.round((v - 57) * 3) / 3 + (Math.floor(i / 9) % 2 ? 0.45 : 0));           // stair-stepped, jumping about 11 times a second
check("stair-stepping that was not in the singing is found", secs(steps) >= 8 && steps.revert.some((r) => /steps/.test(r.why)), secs(steps) + " s of 10 go back");
// (windows where the singer happened to sit near the flat note barely moved, so they are rightly not flagged)
const flat = run((i, v) => 57 + Math.round((v - 57) * 100 / 100) + 0.3);                                         // everything pulled flat and 30 cents over
check("heavy correction that flattens the take is found", secs(flat) >= 5 && flat.revert.some((r) => /flatter|steps/.test(r.why)), secs(flat) + " s of 10 go back");
const adj = run((i, v) => (i >= 120 && i < 140 ? v + 19 : i >= 160 && i < 180 ? v + 19 : v));
check("neighbouring bad stretches become one range", adj.revert.length === 1 && adj.revert[0].from === 1 && adj.revert[0].to === 2, JSON.stringify(adj.revert));
const quiet = SD.phraseGuard(orig.map((v, i) => (i % 3 ? NaN : v)), orig.map((v, i) => (i % 3 ? NaN : v + 19)), hop, {});
check("a phrase that is mostly unvoiced is not judged", quiet.judged === 0 && quiet.revert.length === 0);
check("different lengths of track do not break it", SD.phraseGuard(orig, orig.slice(0, 600), hop, {}).judged === 6);
console.log(bad ? "\n" + bad + " FAILED" : "\nall passed"); process.exit(bad ? 1 : 0);
