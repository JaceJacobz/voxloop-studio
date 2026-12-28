"use strict";
require("../js/held.js");
const H = globalThis.VLHeld, sr = 44100; let bad = 0;
const check = (n, ok) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n); };
const tone = (hz, sec) => Float32Array.from({ length: Math.round(sr * sec) }, (_, i) => 0.3 * Math.sin(2 * Math.PI * hz * i / sr) + 0.15 * Math.sin(4 * Math.PI * hz * i / sr));
const flat = tone(440 * Math.pow(2, -0.5 / 12), 1);          // A, half a semitone flat, in C major
const r = H.fix([flat], sr, 0, "major");
check("a flat held note is moved onto the note", r.count === 1 && Math.abs(H.pitchAt(r.channels[0], sr >> 1, sr) - 69) < 0.12);
check("an in-tune note is untouched", H.fix([tone(440, 1)], sr, 0, "major").count === 0);
check("a quick note is left as sung", H.fix([tone(427, 0.15)], sr, 0, "major").count === 0);
process.exit(bad ? 1 : 0);
