// =====================================================================
// Entrances (v2.28.0): how a song walks into its choruses, one boundary at a time.
//
// Before, every chorus was announced the same way: a snare roll in the last bar (100% of the time), a reversed cymbal (76%), a filter
// sweep (47%), and a crash plus a boom on the first bar of the chorus (100%). Each beat repeated its own combination at every
// chorus, and the verse -> pre-chorus -> chorus ladder only ever went up. After two songs you could hear it coming.
//
// Now each boundary into a chorus gets its own plan, drawn from the genre's own menu (the weights below), with these rules:
//   - the menu holds things that GO UP (snare roll, percussion roll, kick pick-up, reversed swell, filter sweep) and things that do NOT:
//     stopping for a beat or two, letting the drums drop out for a bar, hushing the hats and percussion, a snare drag, the style's own
//     fill, or simply landing on the chorus with nothing before it. A genre leans on what its producers lean on (trap on rolls and
//     808 stops, Afrobeats on percussion and landings, R&B on space);
//   - no two choruses of a beat are announced the same way in a row, and never the same way at all of them;
//   - the beat's own habit (spice.lift) is its favourite, so it comes up more than the others, but not every time;
//   - the first bar of the chorus has its own roll of the dice too: a crash, a boom, both, an open-hat splash, or nothing, and only
//     the transition sounds the genre uses (soundfit.js, FX_FIT) are ever on the menu;
//   - the pre-chorus has a shape: it can rise (the old ladder), hold the verse's level, or dip below it, so the chorus is the release.
// Everything is seeded from the beat's seed, so playback, loop and download always agree. A beat saved by an older version plays the
// same notes with the new entrances (they were never stored; the old ones were a rule, not a roll).
// beatgen.js (songBarView) asks entranceAt() / entranceBar() / entranceLanding() / entranceShape(); spice.js leaves chorus entries to this.
// =====================================================================
"use strict";

// Devices that build energy. The rest keep the energy where it is or take it away.
const ENTRANCE_RISES = ["roll", "perc", "kickpick", "rev", "sweep", "revsweep"];
const ENTRANCE_NAMES = {
  roll: "a snare roll", perc: "a percussion roll", drag: "a snare drag", stop: "a one-beat stop", halfstop: "a two-beat stop", hush: "the hats and percussion laying out",
  drop: "the drums dropping out", kickpick: "a kick pick-up", fill: "a drum fill", land: "no build-up at all", rev: "a reversed cymbal swell",
  sweep: "a filter sweep", revsweep: "a reversed swell and a filter sweep"
};
const ENTRANCE_LAND_NAMES = { none: "", openhat: "an open-hat splash", crash: "a crash", impact: "a low boom", both: "a crash and a boom" };

// The menu per genre (and per style where it differs). Weights, not chances: the devices a genre cannot use are removed first.
const ENTRANCE_LEAD = {
  "afrobeats":           "land:2.2,perc:2,fill:1.4,drag:1.3,stop:1.2,halfstop:.4,hush:1.2,drop:.8,sweep:.9,roll:.6,kickpick:.5,rev:.5,revsweep:.3",
  "afrobeats/afrorave":  "roll:1.2,rev:.9,revsweep:.5,kickpick:.9,drop:1.2,stop:1.5,halfstop:.5,land:1.6,sweep:.8,perc:1,hush:.7,drag:.6,fill:.7",
  "afrobeats/afroswing": "roll:1.2,stop:1.5,halfstop:.5,drop:1.2,land:1.2,perc:1.2,rev:.8,revsweep:.4,hush:.8,drag:1,fill:1,sweep:.6,kickpick:.6",
  "afrobeats/streetpop": "roll:1.2,stop:1.5,halfstop:.5,drop:1.2,land:1.2,perc:1.2,rev:.8,revsweep:.4,hush:.8,drag:1,fill:1,sweep:.6,kickpick:.6",
  "afrobeats/highlife":  "land:2.4,perc:2,fill:1.6,drag:1.4,stop:1,halfstop:.3,hush:1,sweep:.4,roll:.8,drop:.4",
  "rnb":                 "land:2.6,drag:1.6,hush:1.6,stop:1.2,halfstop:.3,fill:1.4,sweep:1.2,drop:1,perc:.6,roll:.4,rev:.4",
  "rnb/trapsoul":        "land:1.8,stop:1.8,halfstop:.5,drop:1.4,roll:1,rev:.8,revsweep:.3,hush:1.2,drag:1,sweep:.8,fill:.8,perc:.4",
  "amapiano":            "perc:2,drop:2,stop:1.4,halfstop:.4,hush:1.2,sweep:1.1,rev:.7,revsweep:.3,land:2,roll:.5,fill:1,drag:.6,kickpick:.4",
  "afrohouse":           "roll:1.2,rev:1,revsweep:.5,sweep:1.2,kickpick:1,drop:2.2,stop:1.4,halfstop:.4,land:1.4,perc:.8,hush:.8,drag:.4",
  "afrohouse/deephouse": "sweep:1.3,rev:.8,revsweep:.4,roll:.6,drop:2,stop:1.3,halfstop:.4,land:1.8,kickpick:.7,perc:.8,hush:1,drag:.4",
  "afrohouse/gqom":      "kickpick:2,roll:1,drop:2.2,stop:1.8,halfstop:.4,land:1.4,hush:.6,perc:1,sweep:.4",
  "trap":                "roll:1.4,stop:1.9,halfstop:.5,drop:1.6,rev:1,revsweep:.3,land:1.6,hush:.9,sweep:.5,kickpick:.5,drag:.8,perc:.2",
  "trap/drill":          "stop:2.2,halfstop:.5,drop:1.6,roll:1.2,land:1.6,kickpick:.8,hush:.6,drag:.6",
  "afrolust":            "land:2.8,hush:2,stop:1.4,halfstop:.3,drag:1.4,sweep:1.4,perc:1.2,drop:1,fill:1,roll:.2"
};
// The first bar of the chorus. crash / impact / both are only ever drawn where soundfit.js lets the genre use them.
const ENTRANCE_LAND = {
  "afrobeats":           "none:3,openhat:2,crash:1,impact:.8,both:.6",
  "afrobeats/afrorave":  "none:1.4,openhat:.8,crash:1.6,impact:1.2,both:1.2",
  "rnb":                 "none:3,openhat:1.5,crash:.6,impact:.6,both:.3",
  "amapiano":            "none:3,openhat:1.5,impact:1.6,crash:.5,both:.3",
  "afrohouse":           "none:1,openhat:1,crash:2,impact:1.5,both:1.5",
  "afrohouse/deephouse": "none:2.2,openhat:1,crash:1.8,impact:.6,both:.6",
  "afrohouse/gqom":      "none:2.4,openhat:1,impact:1.8,crash:.4,both:.4",
  "trap":                "none:2.4,openhat:.8,impact:1.8,crash:.4,both:.4",
  "afrolust":            "none:3,openhat:1.5,crash:.3,impact:.3,both:.2"
};
// The pre-chorus: rise (the old ladder), hold (the verse's level), dip (under the verse, so the chorus is a release)
const ENTRANCE_SHAPE = {
  "afrobeats": "rise:.4,hold:.4,dip:.2", "rnb": "rise:.3,hold:.45,dip:.25", "amapiano": "rise:.4,hold:.4,dip:.2", "afrohouse": "rise:.55,hold:.3,dip:.15",
  "trap": "rise:.45,hold:.3,dip:.25", "afrolust": "rise:.25,hold:.5,dip:.25"
};
// What a beat's own habit (spice.lift.id, spice.js) means here
const ENTRANCE_HABIT = { reverse: "rev", sweep: "sweep", both: "revsweep", stop: "stop", halfstop: "halfstop", hush: "hush" };

function entranceWeights(table, genre, style, fallback) {
  const s = table[genre + "/" + style] || table[genre] || fallback || "land:1";
  return spiceParseWeights(s);
}

// Can this device be heard in this beat at this boundary? It needs the parts it plays on, and the sounds it uses must be the genre's.
function entranceFeasible(dev, genre, style, t, pres) {
  const has = names => !pres || names.some(n => pres[n]);
  switch (dev) {
    case "rev": case "revsweep": return fxFits(genre, style, "reverse");
    case "perc": return has(["perc", "shaker", "rim", "bell"]);
    case "drag": return has(["snare", "clap"]);
    case "drop": return has(["kick", "snare", "clap"]);
    case "kickpick": return has(["kick"]);
    case "fill": return Boolean(t && t.arrangement && t.arrangement.fills && t.arrangement.fills.length);
    default: return true;
  }
}

const _entrancePlans = new WeakMap();
function entranceSignature(beat) {
  return [beat.genre, beat.style, beat.seed, (beat.sections || []).map(s => s.kind + s.bars + (s.final ? "f" : "")).join("."), beat.spice && beat.spice.lift ? beat.spice.lift.id : ""].join("|");
}

// The plan for every chorus of a beat: { [section index]: { lead, land, shape, v, rev (true when the boundary has the swell) } }
function entrancePlan(beat) {
  const sig = entranceSignature(beat), hit = _entrancePlans.get(beat);
  if (hit && hit.sig === sig) return hit.plan;
  const plan = {}, sections = beat.sections || [];
  const t = resolveTemplate(beat.genre, beat.style);
  const rng = seededRandom((((beat.seed || 1) ^ 0xE17A5EED) >>> 0) || 1);
  const habit = beat.spice && beat.spice.lift ? ENTRANCE_HABIT[beat.spice.lift.id] : null;
  const wLead = entranceWeights(ENTRANCE_LEAD, beat.genre, beat.style), wLand = entranceWeights(ENTRANCE_LAND, beat.genre, beat.style, "none:1");
  const wShape = entranceWeights(ENTRANCE_SHAPE, beat.genre, beat.style, "rise:.4,hold:.4,dip:.2");
  const pick = (items, weightOf) => {
    const w = items.map(weightOf), total = w.reduce((a, b) => a + b, 0);
    if (!(total > 0)) return items[0];
    let r = rng() * total;
    for (let i = 0; i < items.length; i++) { r -= w[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  };
  const chorusIdx = sections.map((s, i) => (s.kind === "chorus" ? i : -1)).filter(i => i >= 0);
  const prevLeads = [], prevLands = [];
  chorusIdx.forEach((idx, n) => {
    const pres = idx > 0 && beat.presence ? beat.presence[idx - 1] : null;
    let lead = null;
    if (idx > 0) {
      const devs = Object.keys(wLead).filter(d => wLead[d] > 0 && entranceFeasible(d, beat.genre, beat.style, t, pres));
      const last = prevLeads[prevLeads.length - 1];
      lead = pick(devs.length ? devs : ["land"], d => wLead[d] * (d === habit ? 2.6 : 1) * (d === last ? 0.0001 : 1) * (prevLeads.includes(d) ? 0.55 : 1));
      // never the same way at every chorus
      if (chorusIdx.length > 2 && n === chorusIdx.length - 1 && prevLeads.length && prevLeads.every(d => d === lead)) lead = pick(devs.filter(d => d !== lead), d => wLead[d] || 0.1) || "land";
    }
    const lands = Object.keys(wLand).filter(d => wLand[d] > 0 && (d === "none" || d === "openhat"
      || (d === "crash" && fxFits(beat.genre, beat.style, "crash")) || (d === "impact" && fxFits(beat.genre, beat.style, "impact"))
      || (d === "both" && fxFits(beat.genre, beat.style, "crash") && fxFits(beat.genre, beat.style, "impact"))));
    const lastLand = prevLands[prevLands.length - 1], final = Boolean(sections[idx].final);
    const land = pick(lands.length ? lands : ["none"], d => wLand[d] * (d === lastLand ? 0.4 : 1) * (final && d !== "none" && d !== "openhat" ? 1.5 : 1));
    // the swell can ride along with a boundary that does not build by itself (a stop, a drop, a hush), when the genre uses it
    let rev = lead === "rev" || lead === "revsweep";
    if (!rev && idx > 0 && ["stop", "halfstop", "hush", "drop"].includes(lead) && fxFits(beat.genre, beat.style, "reverse") && (wLead.rev || 0) > 0) rev = rng() < Math.min(0.5, (wLead.rev || 0) * 0.45);
    else rng();
    const shape = pick(["rise", "hold", "dip"], d => wShape[d] || 0.1);
    plan[idx] = { lead, land, shape, rev, sweep: lead === "sweep" || lead === "revsweep", v: Math.floor(rng() * 1000) };
    if (idx > 0) prevLeads.push(lead);
    prevLands.push(land);
  });
  _entrancePlans.set(beat, { sig, plan });
  return plan;
}

// The plan for the boundary INTO section `index`, or null when that section is not a chorus
function entranceAt(beat, index) {
  const s = beat.sections && beat.sections[index];
  if (!s || s.kind !== "chorus") return null;
  return entrancePlan(beat)[index] || null;
}

// The last bar before a chorus. c = { tracks, probs, present, names }. Returns { build, isFill, template } (template: the style's own fill should be played).
function entranceBar(beat, t, entry, c) {
  const { tracks, probs, present } = c, out = { build: false, isFill: false, template: false };
  const zero = () => Array(16).fill(0);
  const cutAll = (names, a, b) => names.forEach(n => { if (tracks[n]) for (let s = a; s < b; s++) tracks[n][s] = 0; });
  const add = (n, steps, p) => { if (!present[n] || !tracks[n]) return; const pr = (probs[n] || zero()).slice(); steps.forEach(s => { tracks[n][s] = 1; pr[s] = p == null ? 0.9 : p; }); probs[n] = pr; };
  const core = ["kick", "snare", "clap", "bass", "chords", "pluck", "lead", "hat", "openhat", "rim", "bell", "perc", "shaker", "logdrum", "pad"];
  const drums = ["kick", "snare", "clap", "hat", "openhat", "rim", "bell", "perc", "shaker"];
  const v = entry.v;
  switch (entry.lead) {
    case "roll": {
      // a snare roll: the whole bar, the second half, or eighths that tighten into sixteenths
      const kind = v % 4;
      const roll16 = kind === 3 ? [0,0,0,0, 0,0,0,0, 1,0,1,0, 1,0,1,1] : kind === 2 ? [0,0,0,0, 0,0,0,0, 0,0,0,0, 1,1,1,1] : [0,0,0,0, 0,0,0,0, 1,0,1,0, 1,1,1,1];
      const from = kind === 2 ? 12 : 8;
      tracks.snare = roll16.slice(); probs.snare = roll16.slice(); present.snare = true;
      tracks.clap = zero();
      cutAll(["kick", "bass", "chords", "hat", "openhat", "perc", "bell", "pluck", "shaker", "rim"], from, 16);
      out.build = true; out.isFill = true;
      break;
    }
    case "perc": {
      // the percussion runs up into the chorus while the groove carries on underneath: the kick and snare do not move
      const lane = ["perc", "bell", "rim"].filter(n => present[n]);
      const steps = v % 2 ? [10, 11, 12, 13, 14, 15] : [9, 11, 12, 13, 14, 15];
      if (lane.length) add(lane[v % lane.length], steps, 0.95); if (lane.length > 1 && v % 3 === 0) add(lane[(v + 1) % lane.length], [13, 15], 0.85);
      if (present.shaker) add("shaker", [8, 9, 10, 11, 12, 13, 14, 15], 0.8);
      out.isFill = true;
      break;
    }
    case "drag": {
      // a quick double hit of the snare (or clap) just before the chorus; nothing else changes
      const n = present.snare ? "snare" : "clap";
      add(n, v % 2 ? [14, 15] : [13, 15], 0.9);
      out.isFill = true;
      break;
    }
    // (a special bar: the variation code that re-adds off-beat hits is skipped, so the gap stays a gap)
    case "stop": cutAll(core, 12, 16); out.isFill = true; break;
    case "halfstop": cutAll(core, 8, 16); if (present.shaker) add("shaker", [8, 10, 12, 14], 0.3); out.isFill = true; break;
    case "hush": cutAll(["hat", "openhat", "shaker", "perc", "rim", "bell"], 0, 16); out.isFill = true; break;
    case "drop": {
      // the drums leave for the whole bar; the bass and the chords carry on; one hit marks the way back in
      cutAll(drums, 0, 16);
      const mark = present.kick ? "kick" : present.snare ? "snare" : "clap";
      add(mark, v % 2 ? [15] : [14], 0.9);
      out.isFill = true;
      break;
    }
    case "kickpick": {
      const steps = v % 2 ? [13, 15] : [12, 14, 15];
      cutAll(["hat", "openhat"], 12, 16);
      add("kick", steps, 0.95);
      if (present.bass) add("bass", [15], 0.9);
      out.isFill = true;
      break;
    }
    case "fill": out.template = true; break;
    default: break;                                    // land, rev, sweep, revsweep: the bar plays as it is (the swell and the sweep are effects)
  }
  return out;
}

// The first bar of a chorus: the sound on the downbeat (only the genre's own transition sounds), and an open-hat splash
function entranceLanding(beat, index, c) {
  const entry = entranceAt(beat, index); if (!entry) return;
  const { fx, tracks, present, probs } = c;
  if (entry.land === "crash" || entry.land === "both") fx.crash = true;
  if (entry.land === "impact" || entry.land === "both") fx.impact = true;
  if (entry.land === "openhat" && present.openhat) {
    const pr = (probs.openhat || Array(16).fill(0)).slice(); tracks.openhat[0] = 1; pr[0] = 0.9; probs.openhat = pr;
  }
}

// How the pre-chorus is played this time: null (rise: the section's own levels), or { sec, dyn } copied from the section before it
function entranceShape(beat, t, index) {
  const sections = beat.sections || [], s = sections[index];
  if (!s || s.kind !== "pre" || index < 1 || index + 1 >= sections.length) return null;
  const entry = entranceAt(beat, index + 1); if (!entry || entry.shape === "rise") return null;
  const before = t.rules[sections[index - 1].kind]; if (!before || !before.sec) return null;
  if (entry.shape === "hold") return { sec: Object.assign({}, before.sec), dyn: before.dyn };
  const sec = Object.assign({}, before.sec);
  if (typeof sec.harm === "number") sec.harm -= 1;
  if (typeof sec.drums === "number") sec.drums -= 1.5;
  if (typeof sec.cut === "number") sec.cut = Math.max(0.3, sec.cut * 0.85);
  return { sec, dyn: (before.dyn || 1) * 0.96 };
}

// One sentence for the person: how this beat walks into its choruses
function entranceLine(beat) {
  if (!beat || !beat.sections) return "";
  let plan; try { plan = entrancePlan(beat); } catch (e) { return ""; }
  const parts = [];
  Object.keys(plan).map(Number).sort((a, b) => a - b).forEach((idx, n) => {
    const e = plan[idx], bits = [];
    if (idx > 0) bits.push(ENTRANCE_NAMES[e.lead] + (e.rev && e.lead !== "rev" && e.lead !== "revsweep" ? " under a reversed swell" : ""));
    const land = ENTRANCE_LAND_NAMES[e.land]; if (land) bits.push(land);
    const label = ["First", "Second", "Third", "Fourth", "Fifth"][n] || ("Chorus " + (n + 1));
    parts.push(label + " chorus: " + (bits.join(", then ") || "straight in"));
  });
  return parts.length ? "Into the choruses — " + parts.join("; ") + "." : "";
}
