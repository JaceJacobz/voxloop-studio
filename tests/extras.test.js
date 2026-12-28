"use strict";
require("../js/extras.js");
const X = globalThis.VLExtras, sr = 44100; let bad = 0;
const check = (n, ok) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n); };
const sing = (amp) => Float32Array.from({ length: sr * 4 }, (_, i) => (i % (sr * 2) < sr ? amp * Math.sin(2 * Math.PI * 220 * i / sr) : 0));
check("finds each sung line", X.phrases(sing(0.3), sr).length === 2);
check("creative touches start off, matching on", !X.get().echo && !X.get().harmony && X.get().match);
check("a quiet voice is turned up, at most 6 dB", X.matchGain(sing(0.3), sing(0.05)) === 2 && Math.abs(X.matchGain(sing(0.3), sing(0.2)) - 1.5) < 0.05);
process.exit(bad ? 1 : 0);
