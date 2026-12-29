"use strict";
require("../js/pretune.js");
const P = globalThis.VLPreTune; let bad = 0, runs = 0;
const check = (n, ok) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n); };
const item = (start, type) => ({ lane: { type: type || "main" }, clip: { start }, buf: { duration: 4, sampleRate: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(400) } });
globalThis.VLFx = { runChain: async (c) => { runs++; return { channels: c }; } };
(async () => {
    const make = () => ({ tuned: true }), key = { rootPc: 0, scale: "major" };
    check("voices one after another are left to Pipeline", await P.tune([item(0), item(10)], key, 90, make) === 0 && runs === 0);
    check("overlapping voices are each tuned", await P.tune([item(0), item(1), item(2, "adlib")], key, 90, make) === 2 && runs === 2);
    check("with no key nothing is changed", await P.tune([item(0), item(1)], null, 90, make) === 0);
    check("a two-name key label is understood", P.keyFrom(null, "C minor or D# major").rootPc === 0 && P.keyFrom(null, "unknown") === null);
    process.exit(bad ? 1 : 0);
})();
