"use strict";
// Finish page rules (v2.38.0): what each choice means, which stages a change forces, what can be reused, how long it takes, what is kept.
const C = require("../js/finishcore.js");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x ? "  " + x : "")); };
const S = (o) => C.normalize(Object.assign({ timing: false, tune: "full", depth: "off", loud: "0" }, o || {}));

// 1. the stop Autopilot's own tuning maps to
check("tuning off when Autopilot left the take alone", C.tuneStopOf(false, 0) === "off");
check("tuning full at cap 100", C.tuneStopOf(true, 100) === "full" && C.tuneStopOf(true, 95) === "full");
check("tuning medium at cap 65 (mixed take) and 55+", C.tuneStopOf(true, 65) === "medium" && C.tuneStopOf(true, 55) === "medium");
check("tuning light below 55", C.tuneStopOf(true, 40) === "light" && C.tuneStopOf(true, 30) === "light");
check("the stop Autopilot chose keeps Autopilot's own cap", C.tuneCapFor("medium", { tuneOn: true, tune: "medium", tuneCap: 65 }) === 65);
check("other stops use their own caps", C.tuneCapFor("light", { tuneOn: true, tune: "medium", tuneCap: 65 }) === 40 && C.tuneCapFor("full", { tuneOn: true, tune: "medium", tuneCap: 65 }) === 100);
check("a take Autopilot did not tune is tuned at the stop's own cap", C.tuneCapFor("medium", { tuneOn: false, tune: "off", tuneCap: 0 }) === 70);

// 2. settings are always complete and keyed by their choices
check("normalize fills in what is missing", JSON.stringify(C.normalize({})) === JSON.stringify({ timing: false, tune: "full", depth: "off", loud: "0" }));
check("an unknown choice falls back to a safe one", C.normalize({ tune: "x", depth: "y", loud: "z" }).tune === "full" && C.normalize({ depth: "y" }).depth === "off" && C.normalize({ loud: "z" }).loud === "0");
check("two sets with the same choices share a key; a different one does not", C.keyOf(S()) === C.keyOf(S({})) && C.keyOf(S()) !== C.keyOf(S({ loud: "p3" })));
check("loudness and depth read back as numbers the mixer uses", C.trimDbOf(S({ loud: "p15" })) === 1.5 && C.trimDbOf(S({ loud: "m3" })) === -3 && C.trimDbOf(S()) === 0 && C.depthOf(S({ depth: "little" })) === "little");

// 3. which stages a change forces
const st = (a, b) => C.stagesFor(a, b);
check("timing change redoes clean-up, tuning and mix", (r => r.prep && r.tune && r.mix)(st(S(), S({ timing: true }))));
check("tuning change redoes tuning and mix, not clean-up", (r => !r.prep && r.tune && r.mix)(st(S(), S({ tune: "light" }))));
check("depth change is a remix only", (r => !r.prep && !r.tune && r.mix)(st(S(), S({ depth: "much" }))));
check("loudness change is a remix only", (r => !r.prep && !r.tune && r.mix)(st(S(), S({ loud: "p15" }))));
check("no change forces nothing", !st(S(), S()).any);
check("nothing known forces everything", (r => r.prep && r.tune && r.mix)(st(null, S())));

// 4. reuse
const V = (id, settings, made) => ({ id, settings: S(settings), prepared: "P" + id, tuned: "T" + id, mix: "M" + id, made });
const base = V(1, {}, 100), deeper = V(2, { depth: "much" }, 200), tm = V(3, { timing: true }, 300);
let d = C.chooseDonors([base, deeper, tm], S({ depth: "much" }));
check("the same choices are found and nothing is rendered", d.mix && d.mix.id === 2 && C.planRender([base, deeper, tm], S({ depth: "much" })).instant);
d = C.chooseDonors([base, deeper], S({ depth: "little" }));
check("a new depth reuses the tuned take: only the mix runs", !d.mix && d.tune && d.prep && C.planRender([base, deeper], S({ depth: "little" })).stages.join() === "mix");
d = C.chooseDonors([base], S({ tune: "light" }));
check("a new tuning reuses the cleaned-up take: tuning and mix run", C.planRender([base], S({ tune: "light" })).stages.join() === "tune,mix" && d.prep && !d.tune);
check("a new timing runs everything", C.planRender([base], S({ timing: true })).stages.join() === "prep,tune,mix");
check("timing already made with other tuning still saves the clean-up", C.planRender([base, tm], S({ timing: true, tune: "light" })).stages.join() === "tune,mix");
check("tuning off needs no tuning run", C.planRender([base], S({ tune: "off" })).stages.join() === "mix");
check("timing + tuning off runs clean-up and mix only", C.planRender([base], S({ timing: true, tune: "off" })).stages.join() === "prep,mix");
check("the newest fitting version is chosen", C.chooseDonors([V(5, { depth: "touch" }, 500), V(6, { depth: "little" }, 600)], S({ depth: "much" })).tune.id === 6);
check("a version without settings (a mix made by hand) is never reused", C.chooseDonors([{ id: 9, settings: null, mix: "X", made: 900 }, base], S()).mix.id === 1);

// 5. time, said honestly
const sec = { prep: 12, tune: 30, mix: 40 };
check("time adds up the stages that run", C.planRender([base], S({ timing: true }), sec).seconds === 82 + C.OVERHEAD_SEC && C.planRender([base], S({ depth: "much" }), sec).seconds === 40 + C.OVERHEAD_SEC && C.planRender([base], S({ tune: "light" }), sec).seconds === 70 + C.OVERHEAD_SEC);
check("time is said in plain words", C.sayDuration(0) === "right away" && C.sayDuration(8) === "a few seconds" && C.sayDuration(40) === "about 40 seconds" && C.sayDuration(70) === "about a minute" && C.sayDuration(150) === "about 3 minutes");

// 6. what changed, said plainly (the bar, and the file name)
const ch = C.changes(S({ timing: true, tune: "off", depth: "little", loud: "p15" }), S());
check("changes name each difference from Autopilot's", ch.length === 4 && ch[0].text === "Timing on" && ch[1].text === "Tuning off" && ch[2].text === "Voice depth: deeper" && ch[3].text === "Vocal louder");
check("nothing changed, nothing listed and no file tag", C.changes(S(), S()).length === 0 && C.fileTag(S(), S()) === "");
check("the file name tag says what is different", C.fileTag(S({ depth: "much", loud: "m15" }), S()) === "much-deeper-vocal-softer");
check("changes are measured against Autopilot's choices, whatever they were", C.changes(S({ timing: true }), S({ timing: true })).length === 0 && C.changes(S({ timing: false }), S({ timing: true })).length === 1);

// 7. memory
const many = [V(1, {}, 100), V(2, { depth: "touch" }, 200), V(3, { depth: "little" }, 300), V(4, { depth: "much" }, 400), V(5, { loud: "p3" }, 500)];
check("Autopilot's version and the one on screen are always kept", (drop => drop.indexOf(1) < 0 && drop.indexOf(5) < 0)(C.evict(many, [1, 5], 3)));
check("the newest others are kept up to the limit, older ones dropped", C.evict(many, [1, 5], 2).join() === "2");
check("a phone short of memory keeps one extra", C.cacheLimit(4) === 1 && C.cacheLimit(2) === 1 && C.cacheLimit(8) === 3 && C.cacheLimit(undefined) === 3);

console.log(bad ? "\n" + bad + " check(s) FAILED" : "\nAll checks passed");
process.exit(bad ? 1 : 0);
