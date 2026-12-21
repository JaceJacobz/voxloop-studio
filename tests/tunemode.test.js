"use strict";
// Per-lane tuning choice (v2.44.4): Off / Light / Natural / Full beat what Autopilot decided; Auto leaves Autopilot in charge.
const fs = require("fs"), path = require("path"), vm = require("vm"), S = require("./synth-voice");
const g = globalThis; g.window = g; g.self = g;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
load("fxrack-dsp.js"); load("voiceid.js"); load("fxbrain.js");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
(async () => {
  const { x, sr } = S.render(S.sung(230, 7, 12), { seed: 3, tract: 1.16, sibHz: 7000 });     // a sung lead, a little off the beat's key
  const beat = { bpm: 100, key: { rootPc: 9, scale: "minor", label: "A minor", refCents: 0 }, genreId: "afrobeats", busy: 0.5, bright: 0.5, space: 0.5 };
  const run = async (mode, type) => { const r = await VLBrain.analyzeClip([x], sr, { type: type || "main", tuneMode: mode, style: "polished", beat }); return { tune: r.chain.find((c) => c.type === "tune"), pe: r.chain.find((c) => c.type === "pitchedit"), n: r.chain.length, f: r }; };
  const auto = await run(undefined), off = await run("off"), light = await run("light"), nat = await run("natural"), full = await run("full"), adAuto = await run(undefined, "adlib");
  check("auto: a clearly sung lead keeps Autopilot's own choice (exact landing, full strength)", auto.tune && auto.tune.params.landing === "exact" && auto.tune.params.amount === 100 && !auto.tune.userMode, auto.tune && JSON.stringify(auto.tune.params).slice(0, 90));
  check("off: no tuning and no pitch editor, the rest of the chain stays", !off.tune && !off.pe && off.n >= 1 && off.n < auto.n, "chain " + off.n + " vs " + auto.n);
  check("light: 40% natural, no pitch editor, marked as the person's choice", light.tune && light.tune.params.amount === 40 && light.tune.params.landing === "natural" && !light.pe && light.tune.userMode === true && light.tune.params.speed >= 120);
  check("natural: 60% natural, no pitch editor", nat.tune && nat.tune.params.amount === 60 && nat.tune.params.landing === "natural" && !nat.pe && nat.tune.userMode === true);
  check("full: exact landing at 100% whatever the take is", full.tune && full.tune.params.landing === "exact" && full.tune.params.amount === 100 && full.tune.userMode === true);
  check("an adlib lane on auto is never snapped exactly", adAuto.tune && adAuto.tune.params.landing === "natural" && adAuto.tune.params.lines === "off", adAuto.tune && adAuto.tune.params.landing);
  const adFull = await run("full", "adlib");
  check("but the person can still choose Full for an adlib lane", adFull.tune && adFull.tune.params.landing === "exact");
  check("an unknown value means Auto", (await run("banana")).tune.params.landing === auto.tune.params.landing);
  console.log(bad ? "\n" + bad + " FAILED" : "\nall passed"); process.exit(bad ? 1 : 0);
})();
