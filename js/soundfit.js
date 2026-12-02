// =====================================================================
// Sound fit (v2.28.0): which sounds each genre is ALLOWED to use. A hard rule, not a preference.
//
// Before, the producer scored every recorded instrument for every part and drew from the best three. A genre's taste (producer.js,
// GENRE_PREFS / STYLE_PREFS) only made a wrong sound unlikely: a kalimba could still end up as an R&B pluck, a violin as a gqom lead,
// a crash cymbal and a boom on every Afrobeats chorus. Now each genre (and each style, where it differs) has a list, per part, of the
// instruments a producer in that genre would actually reach for. The producer chooses only from that list, a beat that keeps sounds
// from an older beat has anything that does not belong swapped for one that does, and the transition effects (crash, boom, reversed
// cymbal) are switched on or off per genre the same way.
//
// This file is the one place to read or change the rules. Everything is plain data:
//   SOUND_FIT        genre  -> part -> [instrument ids]            (the ids are the folder names in samples/instruments)
//   SOUND_FIT_STYLE  style  -> { add: {part: [ids]}, drop: {part: [ids]} }   (a style widens or narrows its genre's list)
//   FX_FIT           genre  -> { crash, impact, reverse }          (true = this genre uses that transition sound)
//   FX_FIT_STYLE     "genre/style" -> the same, for the styles that differ from their genre
// A part the person picks by hand in the Sound panel is never touched: it is their choice, and the rule is for what Voxloop chooses.
// The drum recordings are not in this table: each genre has its own folder (samples/<genre>/) and a beat only ever plays its own genre's.
// =====================================================================
"use strict";

const SOUND_FIT = {
  // Afrobeats: guitar and keys carry the chords, a wood or thumb-piano pluck, a sax / flute / guitar line, a played bass or a sub
  afrobeats: {
    bass:   ["bass-electric", "808-deep", "808-boom", "808-punch"],
    chords: ["guitar-nylon", "guitar-electric", "guitar-acoustic", "epiano", "piano"],
    pad:    ["organ", "harmonium", "cello", "violin"],
    pluck:  ["kalimba", "marimba", "balafon", "mbira", "guitar-nylon", "guitar-electric", "guitar-acoustic"],
    lead:   ["saxophone", "flute", "guitar-electric", "guitar-nylon", "kalimba", "mbira", "marimba", "balafon"],
    log:    ["marimba", "balafon"]
  },
  // R&B: Rhodes and piano, a played bass or a soft 808, strings and horn pads, guitar / vibes / sax lines
  rnb: {
    bass:   ["bass-electric", "upright-bass", "808-deep", "808-boom"],
    chords: ["epiano", "piano", "organ", "guitar-electric", "guitar-nylon"],
    pad:    ["cello", "violin", "french-horn", "organ", "harmonium", "harp"],
    pluck:  ["guitar-electric", "guitar-nylon", "vibraphone", "piano", "epiano", "harp"],
    lead:   ["saxophone", "vibraphone", "flute", "guitar-electric", "guitar-nylon", "trumpet", "epiano", "piano", "violin", "cello"],
    log:    ["marimba", "balafon"]
  },
  // Amapiano: piano chords over a deep sub (the log drum on top), an airy organ or harmonium bed, a sax or flute line
  amapiano: {
    bass:   ["808-deep", "808-boom", "808-punch"],
    chords: ["piano", "epiano"],
    pad:    ["organ", "harmonium"],
    pluck:  ["marimba", "vibraphone", "mbira", "kalimba", "balafon", "piano"],
    lead:   ["saxophone", "flute", "piano", "epiano", "vibraphone", "marimba", "kalimba", "mbira"],
    log:    ["balafon", "marimba"]
  },
  // Afro house: organ and piano, a warm bed, a rolling sub, a kalimba / mbira pluck, a horn or flute line
  afrohouse: {
    bass:   ["808-deep", "808-boom", "808-punch"],
    chords: ["piano", "organ", "epiano"],
    pad:    ["harmonium", "organ", "cello", "violin"],
    pluck:  ["kalimba", "mbira", "marimba", "balafon", "glockenspiel"],
    lead:   ["saxophone", "flute", "trumpet", "french-horn", "kalimba", "mbira", "marimba", "glockenspiel", "guitar-nylon"],
    log:    ["marimba", "balafon"]
  },
  // Trap: 808s, cold and spare (harp, dark piano, a guitar loop, bells, dark strings, a flute)
  trap: {
    bass:   ["808-boom", "808-deep", "808-punch"],
    chords: ["harp", "guitar-electric", "piano"],
    pad:    ["french-horn", "cello", "violin"],
    pluck:  ["glockenspiel", "harp", "guitar-electric", "kalimba", "piano"],
    lead:   ["guitar-electric", "flute", "french-horn", "glockenspiel", "cello", "violin", "piano"],
    log:    ["marimba", "balafon"]
  },
  // Afro-Lust: between R&B and Afrobeats; the muted nylon-guitar lick is the tag
  afrolust: {
    bass:   ["808-deep", "bass-electric", "808-boom", "upright-bass"],
    chords: ["epiano", "piano", "vibraphone"],
    pad:    ["cello", "violin", "french-horn", "harmonium", "harp"],
    pluck:  ["guitar-nylon"],
    lead:   ["saxophone", "flute", "vibraphone", "kalimba", "mbira", "cello", "violin", "french-horn"],
    log:    ["marimba", "balafon"]
  }
};

// What a style changes about its genre's list. A style that is not here uses its genre's list as it is.
const SOUND_FIT_STYLE = {
  // Afrobeats
  highlife:  { add: { lead: ["trumpet", "trombone"] } },                                           // the horn section is highlife
  afrorave:  { add: { lead: ["trumpet", "trombone"] }, drop: { pad: ["cello", "violin"] } },       // a brass chant over a hard bass
  afrorb:    { add: { pluck: ["piano", "vibraphone"], lead: ["epiano", "vibraphone"] } },
  smooth:    { add: { pluck: ["vibraphone"] } },
  afroswing: { drop: { pad: ["cello", "violin"] } },
  streetpop: { drop: { pad: ["cello", "violin"] } },
  // R&B
  trapsoul:  { add: { bass: ["808-punch"], lead: ["glockenspiel"] }, drop: { bass: ["upright-bass"], lead: ["trumpet", "piano"] } },
  altrnb:    { add: { chords: ["vibraphone"], pluck: ["glockenspiel"], lead: ["glockenspiel"] } },
  neosoul:   { add: { chords: ["vibraphone"] } },
  newjack:   { drop: { lead: ["violin", "cello"], bass: ["upright-bass"] } },
  // Amapiano: classic and sgija sit on a sub; private school has a played bass and strings
  privateschool: { add: { bass: ["upright-bass", "bass-electric"], pad: ["violin", "cello", "harp"], lead: ["trumpet"] } },
  // Afro house: deep house adds a played bass; gqom is raw (a heavy 808, a short brass or bell stab, no flute, sax or strings)
  deephouse: { add: { bass: ["bass-electric"] } },
  gqom:      { drop: { bass: ["808-deep"], pad: ["cello", "violin"], lead: ["saxophone", "flute", "guitar-nylon", "kalimba"], chords: ["epiano"] } },
  // Trap
  melodictrap: { add: { chords: ["guitar-nylon"], pluck: ["guitar-nylon"], lead: ["guitar-nylon"] } },
  drill:       { drop: { lead: ["flute"], pluck: ["kalimba"] } }
};

// Transition effects: the recorded crash cymbal, the recorded 808 boom (impact), and the crash played backwards (reverse).
// A true here means a producer in this genre would use that sound; a false means it is never played. The filter sweep is not a sound
// (it only closes and opens the keys and pads), so it is always allowed.
const FX_FIT = {
  afrobeats: { crash: false, impact: false, reverse: false },   // the live-band and club-pop feel: the drums and percussion do the work
  rnb:       { crash: false, impact: false, reverse: false },
  amapiano:  { crash: false, impact: true,  reverse: true },    // a sub drop on the log-drum entry, and a reversed swell into it
  afrohouse: { crash: true,  impact: true,  reverse: true },    // house builds: crash, boom, reversed cymbal
  trap:      { crash: false, impact: true,  reverse: true },    // 808 drops and reversed swells; no crash cymbal
  afrolust:  { crash: false, impact: false, reverse: false }
};
const FX_FIT_STYLE = {
  "afrobeats/afrorave":   { crash: true,  impact: true,  reverse: true },
  "afrobeats/streetpop":  { crash: false, impact: true,  reverse: true },
  "afrobeats/afroswing":  { crash: false, impact: true,  reverse: true },
  "rnb/trapsoul":         { crash: false, impact: true,  reverse: true },
  "rnb/poprnb":           { crash: false, impact: false, reverse: true },
  "rnb/altrnb":           { crash: false, impact: false, reverse: true },
  "afrohouse/deephouse":  { crash: true,  impact: false, reverse: true },
  "afrohouse/gqom":       { crash: false, impact: true,  reverse: false },
  "trap/drill":           { crash: false, impact: true,  reverse: false }
};

const SOUND_FIT_ROLES = ["bass", "chords", "pad", "pluck", "lead", "log"];

// The instruments a genre (and style) may use for one part, in the order of the table. [] if the genre is unknown.
function soundFitList(genre, style, role) {
  const base = SOUND_FIT[genre] && SOUND_FIT[genre][role];
  if (!base) return [];
  const st = SOUND_FIT_STYLE[style];
  if (!st) return base.slice();
  const drop = (st.drop && st.drop[role]) || [], add = (st.add && st.add[role]) || [];
  const out = base.filter(id => !drop.includes(id));
  add.forEach(id => { if (!out.includes(id)) out.push(id); });
  return out;
}

// May this genre/style use this instrument for this part? A genre the table does not know about allows everything.
function soundFits(genre, style, role, id) {
  if (!SOUND_FIT[genre]) return true;
  const inst = typeof id === "string" && id.startsWith("s-") ? id.slice(2) : id;
  return soundFitList(genre, style, role).includes(inst);
}

// May this genre/style play this transition sound? (kind: "crash", "impact" or "reverse")
function fxFits(genre, style, kind) {
  const g = FX_FIT_STYLE[genre + "/" + style] || FX_FIT[genre];
  return g ? Boolean(g[kind]) : true;
}

// Which of a beat's tonal parts are not allowed in this genre and style (a part with no sound is not a problem)
function soundMisfits(genre, style, sound) {
  const bad = [];
  SOUND_FIT_ROLES.forEach(role => {
    const raw = sound && sound[role];
    if (typeof raw !== "string" || !raw) return;
    const id = typeof resolveInstrument === "function" ? resolveInstrument(role, raw) : raw;      // an old beat's synth name means the recording that replaced it
    if (!soundFits(genre, style, role, id)) bad.push(role);
  });
  return bad;
}
