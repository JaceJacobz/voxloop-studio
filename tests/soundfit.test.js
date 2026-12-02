"use strict";
// The sound-fit table (v2.28.0): the rules for which sounds a genre may use. Pure data checks, no browser:
//   every instrument named is a real recording folder, no list repeats an id, every genre and style has what it needs,
//   a style's add / drop work, a genre the table does not know allows everything, and the transition-sound flags read as intended.
// (tests/e2e/entrances.js checks that the generator really obeys the table, over thousands of beats.)
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js/soundfit.js"), "utf8") + "\nglobalThis.__fit = { SOUND_FIT, SOUND_FIT_STYLE, FX_FIT, FX_FIT_STYLE, SOUND_FIT_ROLES, soundFitList, soundFits, fxFits, soundMisfits };", { filename: "soundfit.js" });
const F = g.__fit;
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const folders = new Set(fs.readdirSync(path.join(__dirname, "../samples/instruments")));
const GENRES = ["afrobeats", "rnb", "amapiano", "afrohouse", "trap", "afrolust"];

check("every genre has a list for all six parts", GENRES.every(gn => F.SOUND_FIT_ROLES.every(r => Array.isArray(F.SOUND_FIT[gn] && F.SOUND_FIT[gn][r]) && F.SOUND_FIT[gn][r].length > 0)));
const named = []; GENRES.forEach(gn => F.SOUND_FIT_ROLES.forEach(r => F.SOUND_FIT[gn][r].forEach(id => named.push(id))));
Object.values(F.SOUND_FIT_STYLE).forEach(st => ["add", "drop"].forEach(k => Object.values(st[k] || {}).forEach(l => l.forEach(id => named.push(id)))));
check("every instrument named is a real recording folder", named.every(id => folders.has(id)), named.filter(id => !folders.has(id)).join(","));
check("no list names an instrument twice", GENRES.every(gn => F.SOUND_FIT_ROLES.every(r => new Set(F.SOUND_FIT[gn][r]).size === F.SOUND_FIT[gn][r].length)));
check("styles only name parts that exist", Object.values(F.SOUND_FIT_STYLE).every(st => ["add", "drop"].every(k => Object.keys(st[k] || {}).every(r => F.SOUND_FIT_ROLES.includes(r)))));

// the rules a producer would insist on
const only = (gn, st, r, ids) => F.soundFitList(gn, st, r).every(id => ids.includes(id));
check("R&B never plays a thumb piano, a wooden mallet or a bright bell as its pluck", only("rnb", "slowjam", "pluck", ["guitar-electric", "guitar-nylon", "vibraphone", "piano", "epiano", "harp"]));
check("amapiano and afro house sit on a sub, not a played bass (classic, sgija, deep house)", ["classic", "sgija"].every(s => only("amapiano", s, "bass", ["808-deep", "808-boom", "808-punch"])) && only("afrohouse", "deephouse", "bass", ["808-deep", "808-boom", "808-punch", "bass-electric"]));
check("private-school amapiano may have a played bass and strings, the others not", F.soundFits("amapiano", "privateschool", "bass", "upright-bass") && F.soundFits("amapiano", "privateschool", "pad", "violin") && !F.soundFits("amapiano", "classic", "pad", "violin") && !F.soundFits("amapiano", "sgija", "bass", "upright-bass"));
check("gqom: no flute, sax, strings or nylon guitar; a heavy 808", !["flute", "saxophone", "guitar-nylon", "kalimba"].some(id => F.soundFits("afrohouse", "gqom", "lead", id)) && !["cello", "violin"].some(id => F.soundFits("afrohouse", "gqom", "pad", id)) && only("afrohouse", "gqom", "bass", ["808-boom", "808-punch"]));
check("trumpet and trombone belong to highlife and afro-rave", F.soundFits("afrobeats", "highlife", "lead", "trumpet") && F.soundFits("afrobeats", "afrorave", "lead", "trombone") && !F.soundFits("afrobeats", "afropop", "lead", "trumpet") && !F.soundFits("trap", "hardtrap", "lead", "trumpet"));
check("trap has no sax, trumpet or flute pluck, and no warm Rhodes", !["saxophone", "trumpet"].some(id => F.soundFits("trap", "hardtrap", "lead", id)) && !F.soundFits("trap", "hardtrap", "pluck", "flute") && !F.soundFits("trap", "hardtrap", "chords", "epiano"));
check("Afro-Lust's pluck is the muted nylon-guitar lick and nothing else", only("afrolust", "velvet", "pluck", ["guitar-nylon"]));
check("the log drum is a wooden mallet instrument everywhere", GENRES.every(gn => only(gn, null, "log", ["marimba", "balafon"])));

// style add / drop
check("a style's add widens the genre's list", F.soundFitList("afrobeats", "highlife", "lead").includes("trumpet") && !F.soundFitList("afrobeats", null, "lead").includes("trumpet"));
check("a style's drop narrows it", !F.soundFitList("afrobeats", "afrorave", "pad").includes("cello") && F.soundFitList("afrobeats", "afropop", "pad").includes("cello"));
check("an id is not listed twice after add", new Set(F.soundFitList("afrobeats", "highlife", "lead")).size === F.soundFitList("afrobeats", "highlife", "lead").length);
check("a recorded-instrument id with the s- prefix is read like a bare id", F.soundFits("trap", "hardtrap", "bass", "s-808-boom") && !F.soundFits("trap", "hardtrap", "bass", "s-bass-electric"));
check("a genre the table does not know allows everything, an unknown style uses its genre", F.soundFits("polka", "x", "bass", "tuba") === true && F.soundFits("rnb", "no-such-style", "bass", "bass-electric"));

// transition sounds
check("Afrobeats, R&B and Afro-Lust use no crash, no boom, no reversed cymbal", ["afrobeats", "rnb", "afrolust"].every(gn => ["crash", "impact", "reverse"].every(k => F.fxFits(gn, "none", k) === false)));
check("the club styles that do use them say so (afro-rave, trap-soul, deep house, gqom, drill)", F.fxFits("afrobeats", "afrorave", "crash") && F.fxFits("rnb", "trapsoul", "impact") && F.fxFits("afrohouse", "deephouse", "crash") && !F.fxFits("afrohouse", "deephouse", "impact") && F.fxFits("afrohouse", "gqom", "impact") && !F.fxFits("afrohouse", "gqom", "reverse") && F.fxFits("trap", "drill", "impact") && !F.fxFits("trap", "drill", "reverse"));
check("trap uses boom and reverse but no crash cymbal; amapiano boom and reverse; afro house all three", !F.fxFits("trap", "hardtrap", "crash") && F.fxFits("trap", "hardtrap", "impact") && F.fxFits("trap", "hardtrap", "reverse") && F.fxFits("amapiano", "classic", "impact") && !F.fxFits("amapiano", "classic", "crash") && ["crash", "impact", "reverse"].every(k => F.fxFits("afrohouse", "none", k)));

// misfits
check("soundMisfits names the parts that do not belong", JSON.stringify(F.soundMisfits("rnb", "slowjam", { bass: "s-tuba", chords: "s-epiano", lead: "s-kalimba", pluck: "s-vibraphone" })) === JSON.stringify(["bass", "lead"]));
check("a part with no sound is not a misfit", F.soundMisfits("trap", "hardtrap", { bass: "s-808-boom", lead: "" }).length === 0);

console.log(bad ? bad + " FAILED" : "all as expected");
process.exit(bad ? 1 : 0);
