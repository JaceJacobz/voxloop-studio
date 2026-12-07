"use strict";
// v2.34.0: WHEN does Voxloop ask "is this the beat's key?" (AutoDecide.keyAsk). The singer never decides the key (v2.31.1 rule, restored in v2.34.0).
// Crafted readings: this checks the rules and the words. The 30% line comes from 84 generated beats (every reading at 30% or more had the right seven notes).
const fs = require("fs"), AD = require("../js/autodecide.js");
let pass = 0, fail = 0; const ok = (c, name, extra) => { if (c) pass++; else fail++; console.log((c ? "PASS " : "FAIL ") + name + (extra ? "   " + extra : "")); };
const beat = (o) => Object.assign({ rootPc: 2, scale: "major", confidence: 0.8, source: "listened", alsoFits: [] }, o || {});

{
  const a = AD.keyAsk({ beat: beat() });
  ok(a.ask === false && a.why.length === 0, "a beat that is 80% sure is not asked about");
  ok(AD.keyAsk({ beat: beat({ confidence: 0.3 }) }).ask === false, "exactly 30% sure is sure enough");
  const u = AD.keyAsk({ beat: beat({ confidence: 0.29 }) });
  ok(u.ask === true && u.reason === "unsure" && u.guess.key === "D" && u.guess.scale === "Major" && u.guess.pct === 29, "29% sure: asks, and has a best guess to show", JSON.stringify(u.guess));
  ok(u.why[0] === "My best guess for the beat's key is D major, but I am only 29% sure.", "the words: what it thinks and how sure", u.why[0]);
  const z = AD.keyAsk({ beat: beat({ confidence: 0 }) });
  ok(z.ask === true && /only 0% sure/.test(z.why[0]), "0% sure asks too");
}
{
  // a major key and its relative minor are the same seven notes: tuning is the same, so it is not a question
  const rel = AD.keyAsk({ beat: beat({ confidence: 0.9, alsoFits: [{ key: "B", scale: "Minor", rootPc: 11, relative: true }] }) });
  ok(rel.ask === false, "major or its relative minor (same notes) is not asked about when the reading is sure");
  const near = AD.keyAsk({ beat: beat({ confidence: 0.9, alsoFits: [{ key: "G", scale: "Major", rootPc: 7, nearSet: true, differsBy: ["C", "C#"] }] }) });
  ok(near.ask === true && near.reason === "different-notes" && /plays both C and C#, which belong to different keys/.test(near.why[0]), "the beat plays notes of two different keys: asks, and says which notes", near.why[0]);
  const nearNoNotes = AD.keyAsk({ beat: beat({ confidence: 0.9, alsoFits: [{ key: "G", scale: "Major", rootPc: 7, nearSet: true }] }) });
  ok(nearNoNotes.ask === false, "a near-set entry with no notes named is not enough to ask");
}
{
  ["Beat Lab", "set by you"].forEach((src) => {
    const a = AD.keyAsk({ beat: beat({ source: src, confidence: 0 }) });
    ok(a.ask === false && a.why.length === 0, `a key from "${src}" is never asked about`);
  });
  const none = AD.keyAsk({ beat: null });
  ok(none.ask === true && none.reason === "none" && none.guess === null && /could not find the key/.test(none.why[0]), "no key found: asks", none.why[0]);
  const none2 = AD.keyAsk({});
  ok(none2.ask === true && none2.reason === "none", "no reading at all: asks");
  ok(AD.keyAsk({ beat: beat({ confidence: undefined }) }).ask === false, "a reading with no confidence number is not asked about (it cannot be called unsure)");
}
{
  const a = AD.keyAsk({ beat: beat({ rootPc: 5, scale: "minor", confidence: 0.1, alsoFits: [
    { key: "F", scale: "Minor", rootPc: 5 },                                      // the guess itself: dropped
    { key: "G#", scale: "Major", rootPc: 8, relative: true },
    { key: "C", scale: "Minor", rootPc: 0 }, { key: "D#", scale: "Major", rootPc: 3 }, { key: "A#", scale: "Minor", rootPc: 10 }] }) });
  ok(a.guess.key === "F" && a.guess.scale === "Minor" && /F minor/.test(a.why[0]), "a minor guess is named as minor", a.why[0]);
  ok(a.options.length === 3 && !a.options.some((o) => o.key === "F" && o.scale === "Minor"), "at most 3 other options, never the guess itself", a.options.map((o) => o.key + " " + o.scale).join(", "));
  ok(a.options[0].key === "G#" && a.options[0].relative === true && a.options[0].scale === "Major", "the relative key is flagged so the card can say 'the same notes'");
}
{
  // the singer never matters: whatever is passed about the singing changes nothing
  const x = AD.keyAsk({ beat: beat({ confidence: 0.1 }), singer: { rootPc: 9, scale: "minor", confidence: 1, setRoot: 0, setShare: 1, noteCount: 99 } });
  const y = AD.keyAsk({ beat: beat({ confidence: 0.1 }) });
  ok(JSON.stringify(x) === JSON.stringify(y), "what the singer sang changes nothing in the decision");
  const lim = AD.keyAsk({ beat: beat({ confidence: 0.5 }), limits: { unsureBelow: 0.6 } });
  ok(lim.ask === true, "the limit can be overridden by the caller (tests only)");
  ok(AD.KEYASK && AD.KEYASK.unsureBelow === 0.3 && AD.KEYASK.maxOptions === 3, "the limits are the measured ones");
}
{
  // regression guards on the source: the key step must not use the singing at all, and the removed v2.33.1 rule must stay removed
  const ap = fs.readFileSync(__dirname + "/../js/autopilot.js", "utf8"), ad = fs.readFileSync(__dirname + "/../js/autodecide.js", "utf8");
  ok(!/keyFromMelody/.test(ap), "autopilot.js never reads the key from the singing");
  ok(!/AutoDecide\.keyDecision|keySetDecision|refineKey/.test(ap), "autopilot.js does not use the singer's vote (keyDecision / keySetDecision / refineKey)");
  ok(!/keySetDecision/.test(ad), "the v2.33.1 'singer decides' rule is gone from autodecide.js");
  const T = fs.readFileSync(__dirname + "/../js/tune.js", "utf8");
  ok(/askedYou/.test(T), "the Tune step says the key was set when Autopilot asked");
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
