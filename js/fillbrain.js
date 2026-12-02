// =====================================================================
// Fill brain (v2.29.0): what a producer would add to a finished beat, and what they would leave alone.
//
// The old "add missing instruments" step (fill.js) was a fixed machine: one instrument per genre, one pattern, one four-chord loop,
// the same figure in every bar, all the keys layers at once, and Autopilot never switched it on. This file is the part that THINKS,
// in the order a producer does:
//
//   1. WHAT KIND OF BEAT IS THIS?   the genre (from the tempo and the style the sensor heard) and the style inside it (Classic or
//                                   Private-school amapiano, Afropop or Highlife...), chosen from the tempo
//   2. WHAT DOES THAT GENRE NEED?   FILL_NEEDS: the low end, the keys, the backbeat, the top percussion, the genre's signature lick
//   3. WHAT IS ACTUALLY MISSING?    only a part that is gone from the groove counts. A part that comes and goes is an arrangement
//                                   choice; a beat built in Beat Lab is complete by design; a beat Studio already wrote a melody for
//                                   does not get a second lick
//   4. THE LEAST THAT FIXES IT      one keys part (never piano + strings + pad + guitar together), at most four additions, each one
//                                   with its reason
//   5. THE GENRE'S OWN SOUNDS       the instruments come from the same producer brain and the same hard lists as Beat Lab
//                                   (soundfit.js), the notes and rhythms come from Beat Lab's own arranger (generatePattern /
//                                   barView): its bass riffs, chord comping, plucks, swing and phrase fills, in the beat's key and
//                                   on the beat's chords where they can be heard
//
// Plain data and functions (no browser needed except for the Beat Lab arranger at the bottom), so tests can run it.
// fill.js does the listening (grid, bars, which parts are present) and the playing; this file decides and writes the parts.
// =====================================================================
"use strict";

// ---------- A little seeded luck ----------
// The same beat gets the same additions every time (so a re-run, an undo and a download agree); a different beat gets different ones.
function fillSeedOf(parts) {
  const s = parts.join("|");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
// Run fn with Math.random replaced by a seeded generator. The Beat Lab arranger draws its choices from Math.random.
function fillSeeded(seed, fn) {
  const real = Math.random;
  let a = (seed >>> 0) || 1;
  Math.random = function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  try { return fn(); } finally { Math.random = real; }
}

// ---------- 1. What kind of beat is this? ----------
// The Pipeline's style names (what the genre sensor and the Mix-style menu use) -> the Beat Lab genre
const FILL_PIPELINE_GENRE = { afrobeats: "afrobeats", trap: "trap", rap: "trap", rnb: "rnb" };

// How far a tempo is from a style's range (0 = inside it). A half-time or double-time reading counts, a little dearer.
function fillTempoGap(bpm, range) {
  const gap = x => x < range[0] ? range[0] - x : x > range[1] ? x - range[1] : 0;
  return Math.min(gap(bpm), gap(bpm * 2) + 6, gap(bpm / 2) + 6);
}

// o: { genre (a Beat Lab genre, if you already know it), style, subgenre, bpm }
// -> { genre, sure, how }   sure = false when the genre had to be guessed from the tempo alone
function fillGenreOf(o) {
  o = o || {};
  const known = typeof TEMPLATES !== "undefined" ? TEMPLATES : {};
  if (o.genre && FILL_NEEDS[o.genre]) return { genre: o.genre, sure: true, how: "given" };
  if (o.subgenre === "amapiano") return { genre: "amapiano", sure: true, how: "heard" };
  const g = FILL_PIPELINE_GENRE[o.style];
  if (g) return { genre: g, sure: true, how: "style" };
  // A beat the sensor could not place: the tempo is all there is to go on. The nearest genre whose styles play at this speed.
  const bpm = o.bpm || 100;
  let best = null;
  Object.keys(known).forEach(gn => known[gn].styleOrder.forEach(st => {
    const gap = fillTempoGap(bpm, resolveTemplate(gn, st).bpm);
    if (!best || gap < best.gap - 1e-9) best = { genre: gn, gap };
  }));
  return { genre: best ? best.genre : "afrobeats", sure: false, how: "tempo" };
}

// The style inside the genre: a producer reads the tempo. Among the styles that play at this speed one is picked (seeded, so
// the same beat always gets the same one).
function fillStyleOf(genre, bpm, seed) {
  const g = TEMPLATES[genre];
  const scored = g.styleOrder.map(st => ({ st, gap: fillTempoGap(bpm, resolveTemplate(genre, st).bpm) }));
  const best = Math.min.apply(null, scored.map(x => x.gap));
  const close = scored.filter(x => x.gap <= best + 1.5);
  return close[(seed >>> 0) % close.length].st;
}

// ---------- 2. What does the genre need? ----------
// Each need has the sentence a producer would say about it (these are the reasons shown to the person).
//   backbeat : does the genre want a clap / snare on 2 and 4?        top : the top percussion voice (shaker or hat)
//   keysOptional : a bare beat is normal for the genre (trap: 808s and hats, the room is left for the voice)
//   colour : the genre's signature lick above the keys        log : the log drum (amapiano's hook voice)
const FILL_NEEDS = {
  afrobeats: {
    backbeat: true, top: "shaker", colour: true, log: false, keysOptional: false,
    say: {
      kick: "a kick is the heartbeat of Afrobeats",
      backbeat: "Afrobeats wants a clap or snare snapping on 2 and 4 against the kick",
      top: "a shaker keeps the running 16th-note pulse that Afrobeats rides on",
      bass: "Afrobeats needs a bass bouncing under the kick, and this beat has none",
      keys: "there are no chords or guitar to float the voice on",
      colour: "a short plucked lick for the gaps between the lines, the Afrobeats hook texture"
    }
  },
  amapiano: {
    backbeat: false, top: "shaker", colour: false, log: true, keysOptional: false,
    say: {
      kick: "amapiano is built on the kick",
      top: "a shaker keeps the amapiano swing going",
      bass: "amapiano lives on a deep sub under the log drum, and this beat has no low end",
      log: "the log drum is amapiano's hook voice: it carries the low melody over the sub",
      keys: "amapiano is carried by piano chords, and this beat has none"
    }
  },
  afrohouse: {
    backbeat: true, top: "hat", colour: false, log: false, keysOptional: false,
    say: {
      kick: "afro house stands on a four-on-the-floor kick",
      backbeat: "a clap on 2 and 4 sits on top of the four-on-the-floor kick",
      top: "an off-beat hat keeps the house pulse moving",
      bass: "afro house needs a rolling sub under the kick, and this beat has none",
      keys: "there is no organ or piano bed for the house stabs to sit on"
    }
  },
  rnb: {
    backbeat: true, top: "hat", colour: false, log: false, keysOptional: false,
    say: {
      kick: "the groove needs a kick to stand on",
      backbeat: "R&B wants the snare or clap on 2 and 4 to hold the slow groove",
      top: "soft hats keep the time under the vocal",
      bass: "R&B needs a warm bass under the chords, and this beat has none",
      keys: "R&B is built on Rhodes or piano chords, and this beat has none"
    }
  },
  trap: {
    backbeat: true, top: "hat", colour: false, log: false, keysOptional: true,
    say: {
      kick: "the groove needs a kick to stand on",
      backbeat: "trap wants the snare or clap on the 3 (half-time)",
      top: "trap hats keep the grid moving",
      bass: "trap is carried by the 808, and this beat has none",
      keysSkip: "a trap beat with just the 808 and the hats is a normal setup: the space is left for the voice"
    }
  },
  afrolust: {
    backbeat: true, top: "shaker", colour: true, log: false, keysOptional: false,
    say: {
      kick: "the groove needs a kick to stand on",
      backbeat: "a soft clap on 2 and 4 holds the late-night groove",
      top: "a light shaker keeps the slow wind",
      bass: "Afro-Lust needs a soft low end under the chords, and this beat has none",
      keys: "there are no chords for the voice to float on",
      colour: "the muted nylon-guitar lick is the Afro-Lust tag"
    }
  }
};

// What a producer fixes first. When there is more to fix than the cap allows, the rest is left.
const FILL_PRIORITY = ["kick", "bass", "keys", "backbeat", "top", "log", "colour"];
const FILL_MAX_ADDS = 4;
const FILL_TONAL = ["bass", "log", "keys", "colour"];
const FILL_PART_NAME = { kick: "kick", backbeat: "backbeat", top: "top percussion", bass: "bass", log: "log drum", keys: "keys", colour: "lick" };

// ---------- 3 and 4. What is actually missing, and the least that fixes it ----------
// cls : what fill.js heard, per part: { kick, snare, hat, bass, chord, pad, piano, perc }, each { cls: "ok" | "partial" | "missing" }
// o   : { genre, genreSure, gridConfidence, downConfident, groovebars, hasMelody, fromBeatLab, readableHarmony }
// -> { add: [{role, why, tonal}], leave: [{role, why}], present: [names], sure, autopilot, lines: [sentences] }
function fillVerdict(cls, o) {
  o = o || {};
  const need = FILL_NEEDS[o.genre] || FILL_NEEDS.afrobeats, say = need.say;
  const state = k => (cls && cls[k] ? cls[k].cls : "ok");
  const missing = k => state(k) === "missing", comes = k => state(k) === "partial", has = k => state(k) === "ok";
  const add = [], leave = [];
  const present = [];
  [["kick", "kick or low hits"], ["snare", "snare or clap"], ["hat", "hats or shaker"], ["perc", "percussion"], ["bass", "bass"], ["chord", "chords"], ["pad", "a pad"], ["piano", "piano"]]
    .forEach(([k, label]) => { if (has(k) || comes(k)) present.push(label); });

  if (o.fromBeatLab) {
    return { add: [], leave: [{ role: "all", why: "this beat was built in Beat Lab, so every part it needs is already in it" }], present, sure: true, autopilot: false,
      lines: ["Checked for missing instruments: this beat was built in Beat Lab, so it is complete by design. Nothing added."] };
  }

  const sure = (o.gridConfidence == null || o.gridConfidence >= 1.6) && o.downConfident !== false && (o.groovebars == null || o.groovebars >= 8);

  // The drum kit. From the audio a kick cannot be told from a plucked bass (measured: no usable feature), so the kick is only ever added when
  // there is no kit at all: no clap or snare AND no hats or shaker. That is a loop with no drums, and then the whole small kit is added.
  const noKit = missing("snare") && missing("hat");
  if (noKit) {
    add.push({ role: "kick", why: "no drums were heard (no clap, snare, hats or shaker): " + say.kick });
    if (need.backbeat) add.push({ role: "backbeat", why: say.backbeat });
    add.push({ role: "top", why: say.top });
  } else {
    if (need.backbeat) {
      if (missing("snare")) add.push({ role: "backbeat", why: say.backbeat });
      else if (comes("snare")) leave.push({ role: "backbeat", why: "the clap or snare comes and goes, which sounds deliberate" });
    }
    if (missing("hat")) {
      if (has("perc")) leave.push({ role: "top", why: "the percussion is already carrying the top end, so a hat on top would crowd it" });
      else add.push({ role: "top", why: say.top });
    } else if (comes("hat")) leave.push({ role: "top", why: "the hats or shaker come and go, which sounds like the arrangement" });
    if (comes("kick")) leave.push({ role: "kick", why: "the low hits drop out in some sections, which reads as an arrangement choice (a break, an intro)" });
  }

  // the low end
  if (missing("bass")) {
    add.push({ role: "bass", why: say.bass });
    if (need.log) add.push({ role: "log", why: say.log });
  } else if (comes("bass")) leave.push({ role: "bass", why: "the bass plays in some sections and rests in others, which sounds like the arrangement, so I left it" });

  // the harmony: judged together (chords, pad and piano count the same). Only a beat with none of them is bare.
  const bare = missing("chord") && !has("pad") && !has("piano") && !comes("pad") && !comes("piano");
  if (bare) {
    if (need.keysOptional) leave.push({ role: "keys", why: say.keysSkip });
    else {
      add.push({ role: "keys", why: say.keys });
      if (need.colour) {
        if (o.hasMelody) leave.push({ role: "colour", why: "Studio has already written a melody around the vocal, so a second lick would crowd it" });
        else add.push({ role: "colour", why: say.colour });
      }
    }
  } else if (comes("chord")) leave.push({ role: "keys", why: "the chords play in some sections only, which sounds like the arrangement, so I left them" });

  // the least that fixes it: the most important first, and no more than the cap
  add.sort((a, b) => FILL_PRIORITY.indexOf(a.role) - FILL_PRIORITY.indexOf(b.role));
  while (add.length > FILL_MAX_ADDS) { const drop = add.pop(); leave.push({ role: drop.role, why: "kept it to the " + FILL_MAX_ADDS + " most important parts; a producer fixes the biggest hole first" }); }
  add.forEach(a => { a.tonal = FILL_TONAL.includes(a.role); });

  // When the beat is complete there is nothing to say but that
  const lines = [];
  if (!add.length) {
    lines.push("Checked for missing instruments: " + (present.length ? "the beat already has " + present.join(", ") : "it is a complete beat") + ". Nothing added.");
    leave.forEach(l => lines.push("Left alone: " + l.why + "."));
  }
  // Autopilot only acts when it is sure of the beat's rhythm grid AND of its style (every part, drums too, is that style's own sound)
  const autopilot = add.length > 0 && sure && o.genreSure !== false;
  // what exactly it is not sure of (said in the report when Autopilot holds back)
  const doubt = [];
  if (o.gridConfidence != null && o.gridConfidence < 1.6) doubt.push("the beat's rhythm grid");
  if (o.downConfident === false) doubt.push("where its bars start");
  if (o.groovebars != null && o.groovebars < 8) doubt.push("the groove (it is under 8 bars long)");
  if (o.genreSure === false) doubt.push("the style");
  return { add, leave, present, sure, autopilot, lines, doubt: doubt.join(", ").replace(/, ([^,]*)$/, " and $1") };
}

// ---------- 5. The genre's own sounds, notes and rhythms (Beat Lab's arranger) ----------
// The beat Beat Lab would build in this genre and style, in this key and at this tempo. Its sound choices go through the same
// producer brain and the same hard lists as every Beat Lab beat (soundfit.js), so the instruments belong to the genre by construction.
// Only the parts that are needed are played; the rest of the generated beat is thrown away.
function fillArrangement(o) {
  const genre = o.genre, seed = o.seed >>> 0;
  const style = o.style || fillStyleOf(genre, o.bpm, seed);
  const scale = o.scale === "minor" ? "minor" : "major";
  // The arranger remembers what the last beats did so the next one differs (spice.js: _spiceRecent). That memory must not decide anything here:
  // the same beat has to get the same additions every time. So it is set aside while the arrangement is made, and put back exactly as it was.
  const memory = typeof _spiceRecent !== "undefined" ? _spiceRecent : null, kept = memory ? JSON.stringify(memory) : null;
  if (memory) Object.keys(memory).forEach(k => { delete memory[k]; });
  let beat;
  try {
    beat = fillSeeded(seed, () => generatePattern(genre, {
      style, structure: "loop", phraseBars: 4, bpm: Math.round(o.bpm), root: o.rootPc, scale
    }));
  } finally {
    if (memory) { Object.keys(memory).forEach(k => { delete memory[k]; }); Object.assign(memory, JSON.parse(kept)); }
  }
  const sound = {};
  ["bass", "chords", "pluck", "log"].forEach(role => { sound[role] = String(beat.sound[role] || "").replace(/^s-/, ""); });
  return { beat, genre, style, sound };
}

// How much of the phrase a Beat Lab track plays (0 to 1)
function fillPresence(beat, name) {
  const p = beat.arrangement && beat.arrangement.presence && beat.arrangement.presence[name];
  if (!p || !p.length) return beat.tracks && beat.tracks[name] && beat.tracks[name].some(Boolean) ? 1 : 0;
  return p.filter(Boolean).length / p.length;
}

// Which Beat Lab tracks play a part of the verdict
function fillTracksFor(role, arr, genre) {
  const beat = arr.beat, need = FILL_NEEDS[genre] || FILL_NEEDS.afrobeats;
  const uses = name => fillPresence(beat, name) > 0 && beat.tracks[name] && beat.tracks[name].some(Boolean);
  switch (role) {
    case "kick": return uses("kick") ? ["kick"] : [];
    case "backbeat": {
      const t = ["snare", "clap"].filter(n => fillPresence(beat, n) >= 0.5 && uses(n));
      if (t.length) return t;
      const any = ["snare", "clap"].filter(uses);
      return any.length ? any.slice(0, 1) : [];
    }
    case "top": {
      const want = need.top, other = want === "shaker" ? "hat" : "shaker";
      return uses(want) ? [want] : uses(other) ? [other] : [];
    }
    case "perc": return uses("perc") ? ["perc"] : [];
    case "bass": return uses("bass") ? ["bass"] : [];
    case "log": return uses("logdrum") ? ["logdrum"] : [];
    case "keys": return uses("chords") ? ["chords"] : [];
    case "colour": return uses("pluck") ? ["pluck"] : [];
    default: return [];
  }
}

// The chord a real bar of the beat plays, in Beat Lab's own chord shape (so the arranger's bass riffs and voicings work on it).
// `like` is the chord Beat Lab wrote for the same bar: the real chord takes on its richness (a 7th or 9th if it has one).
function fillRealChord(keyRoot, scale, degree, like, flats) {
  const iv = like && like.intervals ? like.intervals.length : 3;
  return buildChord(keyRoot, scale === "minor" ? "minor" : "major", degree, { seventh: iv >= 4, ninth: iv >= 5 }, Boolean(flats));
}

// One bar of the parts: [{ track, step, vel, off, dur, midi, strum, down, roll }]
//   k      the bar number inside the phrase (counted from where the groove starts)
//   over   { first, second } (or a function of the bar view that returns it): the real chords, in Beat Lab's shape, to play instead of
//          Beat Lab's own; null for Beat Lab's
// Times: off in seconds (the arranger's own human looseness), dur in steps (sixteenth notes), strum in seconds per chord note.
function fillBarEvents(arr, k, tracks, seed, overArg) {
  const beat = arr.beat;
  const view = fillSeeded((seed + Math.imul(k + 1, 2654435761)) >>> 0, () => barView(beat, k, true));
  const over = typeof overArg === "function" ? overArg(view) : overArg;
  const t = resolveTemplate(beat.genre, beat.style);
  const out = [];
  tracks.forEach(track => {
    if (!view.present[track]) return;
    const pat = view.tracks[track];
    for (let s = 0; s < 16; s++) {
      if (!pat[s]) continue;
      const own = s >= 8 ? view.chord2 : view.chord;
      const real = over ? (s >= 8 ? over.second : over.first) : null;
      const chord = real || own;
      const ev = { track, step: s, vel: view.velocities[track][s], off: view.offsets[track][s] || 0, dur: view.durations[track][s] || 1 };
      if (track === "bass") {
        const riff = beat.riffs && beat.riffs.bass, iv = chord.intervals, tone = (view.bassTones || beat.bassTones || [])[s];
        const offset = riff ? riffOffset(riff.tokens[s], chord)
          : tone === "fifth" ? iv[2] : tone === "third" ? iv[1] : tone === "seventh" ? (iv[3] !== undefined ? iv[3] : 10) - 12 : tone === "octave" ? 12 : 0;
        ev.midi = chord.bassMidi + offset;
      } else if (track === "logdrum") {
        const riff = beat.riffs && beat.riffs.logdrum;
        ev.midi = riff ? chord.bassMidi + 12 + riffOffset(riff.tokens[s], chord)
          : chord.midi[Math.min((beat.logTones || [])[s] || 0, chord.midi.length - 1)] - 12;
      } else if (track === "chords") {
        // voicing as the engine plays it: 0 as written, 1 first inversion, 2 open; the strum runs down or up from bar to bar
        const midi = chord.midi.slice().sort((x, y) => x - y), v = view.voicing || 0;
        if (v === 1 && midi.length >= 3) midi.push(midi.shift() + 12);
        else if (v === 2 && midi.length >= 3) midi.push(midi.splice(1, 1)[0] + 12);
        ev.midi = view.strumDown === false ? midi.slice().reverse() : midi;
        ev.strum = ((t.humanize && t.humanize.chords && t.humanize.chords.strumMs) || 0) / 1000;
      } else if (track === "pluck") {
        if (real) continue;                       // the lick is written over Beat Lab's own chords, so it is only added where those are played
        ev.midi = view.pluckNotes[s];
        if (!ev.midi) continue;
      } else {
        const roll = view.doubles && view.doubles[track] && view.doubles[track][s];
        if (roll) ev.roll = roll;
      }
      out.push(ev);
    }
  });
  return out;
}

// ---------- Which instrument is that, and is it allowed? ----------
// Every instrument the fill plays, checked against the hard lists. [] when all of them belong.
function fillSoundMisfits(arr, roles) {
  const bad = [];
  roles.forEach(([role, inst]) => {
    const part = role === "logdrum" ? "log" : role === "keys" ? "chords" : role === "colour" ? "pluck" : role;
    if (typeof soundFits === "function" && inst && !soundFits(arr.genre, arr.style, part, inst)) bad.push(part + ":" + inst);
  });
  return bad;
}
