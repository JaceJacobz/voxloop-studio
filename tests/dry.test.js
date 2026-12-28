"use strict";
require("../js/dry.js");
const fs = require("fs"), D = globalThis.VLDry; let bad = 0;
const check = (n, ok) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n); };
const take = () => ({ buffer: { id: "raw", duration: 10 }, duration: 10, fxLog: [] });
const write = (c, text, id) => { D.remember(c, text); c.buffer = { id, duration: c.buffer.duration }; c.fxLog = c.fxLog.concat([{ text }]); };
let c = take(); write(c, "Auto: EQ", "a"); write(c, "Auto: Echo", "b");
check("after Auto FX, Pipeline gets the unprocessed take", D.pick(c).id === "raw");
check("a hand effect starts from the unprocessed take", D.strip(c) && c.buffer.id === "raw" && c.fxLog.length === 0);
c = take(); write(c, "Delay @ 0:01", "hand");
check("a hand effect is sent as set", D.pick(c).id === "hand");
write(c, "Auto: EQ", "x");
check("Auto after a hand effect sends the hand version", D.pick(c).id === "hand");
// the app itself must keep using this: these fail if a later change drops it
const src = (f) => fs.readFileSync(__dirname + "/../js/" + f, "utf8");
check("sending renders from the unprocessed take", /src\.buffer = .*VLDry|VLDry\.pick\(/.test(src("daw.js")));
check("sending never runs Autopilot", !/sendToPipeline[\s\S]*ap\.runNow\(/.test(src("daw.js")) && !/ap\.runNow\(\)/.test(src("daw.js")));
check("every effect write is remembered", /VLDry\.remember\(clip, text\)/.test(src("fxrack.js")));
process.exit(bad ? 1 : 0);
