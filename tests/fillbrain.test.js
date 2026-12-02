"use strict";
// The producer brain behind "Fill missing instruments" (v2.29.0, js/fillbrain.js). No browser: pure decisions.
//   what the genre needs  ->  what is really missing (from what fill.js heard)  ->  the least that fixes it, each with its reason.
// (tests/e2e/fillgenre.js checks the sounds and the notes in a real browser: every added instrument is on the genre's list.)
const fs = require("fs"), path = require("path"), vm = require("vm");
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js/fillbrain.js"), "utf8") +
  "\nglobalThis.__fb = { fillSeedOf, fillSeeded, fillGenreOf, fillVerdict, FILL_NEEDS, FILL_PRIORITY, FILL_MAX_ADDS, FILL_PART_NAME };");
const F = globalThis.__fb;
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };

const ok = { cls: "ok" }, miss = { cls: "missing" }, some = { cls: "partial" };
const FULL = () => ({ kick: ok, snare: ok, hat: ok, bass: ok, chord: ok, pad: ok, piano: ok, perc: ok });
const heard = (over) => Object.assign(FULL(), over || {});
const SURE = { gridConfidence: 3, downConfident: true, groovebars: 24, genreSure: true };
const verdict = (genre, cls, extra) => F.fillVerdict(cls, Object.assign({ genre }, SURE, extra || {}));
const roles = (v) => v.add.map(a => a.role);
const GENRES = ["afrobeats", "rnb", "amapiano", "afrohouse", "trap", "afrolust"];

// ---- a complete beat is left alone, in every genre
check("a full beat gets nothing added, in every genre", GENRES.every(g => verdict(g, FULL()).add.length === 0));
check("a full beat is told so in a sentence", /Nothing added/.test(verdict("afrobeats", FULL()).lines[0]));
check("a beat made in Beat Lab is complete by design (nothing added, never Autopilot)", GENRES.every(g => { const v = verdict(g, heard({ bass: miss, chord: miss, pad: miss, piano: miss }), { fromBeatLab: true }); return v.add.length === 0 && v.autopilot === false; }));

// ---- the drum kit
const noDrums = heard({ kick: miss, snare: miss, hat: miss, perc: miss });
check("a loop with no drums at all gets a small kit: kick, backbeat, top percussion", roles(verdict("afrobeats", noDrums)).join() === "kick,backbeat,top");
check("amapiano does not get a backbeat (its drums are the kick and the shaker)", roles(verdict("amapiano", noDrums)).join() === "kick,top");
check("a kick is only added when there is no kit at all (a kick cannot be told from a plucked bass in the audio)", GENRES.every(g => !roles(verdict(g, heard({ kick: miss }))).includes("kick")));
check("missing hats alone add the top percussion", roles(verdict("afrohouse", heard({ hat: miss, perc: miss }))).join() === "top");
check("missing hats where the percussion already carries the top end are left alone, with the reason", (() => { const v = verdict("afrobeats", heard({ hat: miss })); return v.add.length === 0 && v.leave.some(l => l.role === "top" && /crowd/.test(l.why)); })());
check("a missing snare adds the backbeat where the genre wants one", roles(verdict("rnb", heard({ snare: miss }))).join() === "backbeat" && roles(verdict("amapiano", heard({ snare: miss }))).length === 0);
check("parts that come and go are an arrangement choice: left alone, not added", (() => { const v = verdict("afrobeats", heard({ snare: some, hat: some, kick: some, bass: some, chord: some })); return v.add.length === 0 && v.leave.length >= 4; })());

// ---- the low end
check("no bass: a bass is added", roles(verdict("rnb", heard({ bass: miss }))).join() === "bass");
check("amapiano with no low end gets the sub AND the log drum", roles(verdict("amapiano", heard({ bass: miss }))).join() === "bass,log");

// ---- the harmony: chords, pad and piano are judged together
const bare = heard({ chord: miss, pad: miss, piano: miss });
check("a beat with no chords, pad or piano gets keys (and the genre's lick where it has one)", roles(verdict("afrobeats", bare)).join() === "keys,colour" && roles(verdict("rnb", bare)).join() === "keys" && roles(verdict("amapiano", bare)).join() === "keys");
check("a pad or a piano alone means the harmony is there", GENRES.every(g => verdict(g, heard({ chord: miss, pad: miss })).add.length === 0 && verdict(g, heard({ chord: miss, piano: miss })).add.length === 0));
check("trap: bare is normal, the room is left for the voice (said so)", (() => { const v = verdict("trap", bare); return v.add.length === 0 && v.leave.some(l => l.role === "keys" && /voice/.test(l.why)); })());
check("a lick is not added when Studio has already written a melody", roles(verdict("afrobeats", bare, { hasMelody: true })).join() === "keys");

// ---- the least that fixes it
const everything = heard({ kick: miss, snare: miss, hat: miss, perc: miss, bass: miss, chord: miss, pad: miss, piano: miss });
const all = verdict("afrobeats", everything);
check("never more than the cap", all.add.length === F.FILL_MAX_ADDS, roles(all).join());
check("the biggest holes first (kick, bass, keys, backbeat)", roles(all).join() === "kick,bass,keys,backbeat");
check("what did not fit under the cap is said, not silently dropped", all.leave.some(l => /most important/.test(l.why)));
check("every addition says why, in words", GENRES.every(g => verdict(g, everything).add.every(a => typeof a.why === "string" && a.why.length > 12)));
check("the reason is about the genre (Afrobeats mentions Afrobeats, amapiano the log drum)", /Afrobeats/.test(verdict("afrobeats", heard({ bass: miss })).add[0].why) && /log drum/.test(verdict("amapiano", heard({ bass: miss })).add[1].why));
check("tonal parts are marked so the player knows to find notes", verdict("afrobeats", bare).add.every(a => a.tonal === true) && verdict("afrohouse", noDrums).add.every(a => a.tonal === false));

// ---- Autopilot acts only when it is sure
const lone = heard({ bass: miss });
check("Autopilot acts when the grid, the bar line and the style are all sure", verdict("rnb", lone).autopilot === true);
check("not when the rhythm grid is weak", verdict("rnb", lone, { gridConfidence: 1.2 }).autopilot === false);
check("not when the bar line is unsure", verdict("rnb", lone, { downConfident: false }).autopilot === false);
check("not when the groove is too short to judge (under 8 bars)", verdict("rnb", lone, { groovebars: 6 }).autopilot === false);
check("not when the style was only guessed from the tempo", verdict("rnb", lone, { genreSure: false }).autopilot === false);
check("when it holds back it says exactly what it is not sure of", /rhythm grid/.test(verdict("rnb", lone, { gridConfidence: 1.2 }).doubt) && /where its bars start/.test(verdict("rnb", lone, { downConfident: false }).doubt) && /under 8 bars/.test(verdict("rnb", lone, { groovebars: 6 }).doubt) && /the style/.test(verdict("rnb", lone, { genreSure: false }).doubt) && /rhythm grid and the style/.test(verdict("rnb", lone, { gridConfidence: 1.2, genreSure: false }).doubt) && verdict("rnb", lone).doubt === "");
check("nothing to add is never Autopilot", verdict("rnb", FULL()).autopilot === false);
check("the verdict is still made when Autopilot is not sure (so a person ticking the box gets it)", verdict("rnb", lone, { gridConfidence: 1.2 }).add.length === 1);

// ---- which genre is this
check("a genre that is given is used", F.fillGenreOf({ genre: "afrohouse" }).genre === "afrohouse" && F.fillGenreOf({ genre: "afrohouse" }).sure);
check("amapiano is read from the sensor's subgenre", F.fillGenreOf({ style: "afrobeats", subgenre: "amapiano" }).genre === "amapiano");
check("the Pipeline's styles map to the genre (afrobeats, rnb, trap, rap)", ["afrobeats", "rnb", "trap", "rap"].every(s => F.fillGenreOf({ style: s }).sure) && F.fillGenreOf({ style: "rap" }).genre === "trap");

// ---- the same beat, the same additions
check("the same beat gives the same seed, a different beat another", F.fillSeedOf(["a", 90, 3]) === F.fillSeedOf(["a", 90, 3]) && F.fillSeedOf(["a", 90, 3]) !== F.fillSeedOf(["a", 91, 3]));
check("seeded luck repeats, and gives Math.random back afterwards", (() => { const real = Math.random; const a = F.fillSeeded(7, () => [Math.random(), Math.random()]), b = F.fillSeeded(7, () => [Math.random(), Math.random()]); return a[0] === b[0] && a[1] === b[1] && a[0] !== a[1] && Math.random === real; })());
check("Math.random is given back even when the arranger throws", (() => { const real = Math.random; try { F.fillSeeded(3, () => { throw new Error("x"); }); } catch (e) { /* expected */ } return Math.random === real; })());

console.log(bad ? bad + " FAILED" : "all fillbrain checks passed"); process.exit(bad ? 1 : 0);
