"use strict";
// Afrobeats sound rules (v2.30.0), measured against four real Afrobeats tracks (see README v2.30.0):
//   - hats and shaker are a SPARSE layer on the 3-3-2 steps (0, 3, 6 | 8, 11, 14): 4-7 loud hits a bar, not a steady stream;
//   - the timing is straight (swing stays small, and a spice cannot push it far);
//   - the bass is a sub (808) and the keys, pad, plucks, lead and high percussion sit well under the bass;
//   - (v2.31.0) the percussion layer (rim, congas, bells) is kept by the layer cap, the bass has gaps, the three default styles have their
//     own drum-sample and instrument tastes, Afroswing is no longer a steady stream of hats, the music bed is warm and dark;
//   - the other genres were not changed.
// Node only, no browser: the template files are plain data.
const fs = require("fs"), path = require("path"), vm = require("vm");
const g = globalThis; g.window = g; g.self = g;
g.document = { getElementById: () => null, createElement: () => ({}), addEventListener() {} };
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
["templates.js", "templates-afro.js", "genrefeel.js", "samplebank.js", "beatgen.js"].forEach((f) => { try { load(f); } catch (e) { /* later files may need the browser */ } });

let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const T = vm.runInThisContext("TEMPLATES");
const RT = vm.runInThisContext("typeof resolveTemplate === 'function' ? resolveTemplate : null");
const A = T.afrobeats;

// 1. hats and shaker: loud steps (chance 1) only on the 3-3-2 count; quiet ghosts (chance <= 0.3) allowed between
const COUNT = [0, 3, 6, 8, 11, 14];
for (const id of ["smooth", "afropop", "afroswing"]) {
  const t = RT ? RT("afrobeats", id) : null;
  if (!t) { check("resolveTemplate is available", false); continue; }
  for (const lane of ["hatSparse", "hatFull", "shaker"]) {
    const pats = t.groove[lane];
    let loudOff = 0, loudMax = 0, loudMin = 99, ghostHigh = 0;
    pats.forEach((p) => {
      const loud = p.map((v, i) => (v >= 0.6 ? i : -1)).filter((i) => i >= 0);
      loudOff += loud.filter((i) => COUNT.indexOf(i) < 0).length;
      loudMax = Math.max(loudMax, loud.length); loudMin = Math.min(loudMin, loud.length);
      ghostHigh += p.filter((v, i) => COUNT.indexOf(i) < 0 && v > 0.3).length;
    });
    check(id + " " + lane + ": loud hits only on the 3-3-2 steps", loudOff === 0, loudOff + " off-count loud hits");
    check(id + " " + lane + ": 4-7 loud hits a bar", loudMin >= 4 && loudMax <= 7, "between " + loudMin + " and " + loudMax);
    check(id + " " + lane + ": whatever sits between is only a quiet ghost", ghostHigh === 0, ghostHigh + " louder fillers");
  }
}

// 2. straight timing: small swing, and a cap that the spice respects
for (const id of ["smooth", "afropop", "afrofusion", "afrorb", "afroswing", "streetpop"]) {
  const s = A.styles[id];
  check(id + ": swing is small (<= 0.07) with a cap (<= 0.10)", s && s.swing <= 0.07 && typeof s.swingCap === "number" && s.swingCap <= 0.10 && s.swing <= s.swingCap, s ? "swing " + s.swing + ", cap " + s.swingCap : "missing");
}
{
  const src = fs.readFileSync(path.join(__dirname, "../js/spice.js"), "utf8");
  check("spice.js clamps the swing to the style's swingCap", /swingCap/.test(src) && /swingMax/.test(src));
}

// 3. sub bass in the producer's choice for Afrobeats, a played bass kept for Highlife
{
  const src = fs.readFileSync(path.join(__dirname, "../js/producer.js"), "utf8");
  const m = /afrobeats:\s*\{\s*"bass:bass-electric":\s*([\d.]+),\s*"bass:808-deep":\s*([\d.]+),\s*"bass:808-boom":\s*([\d.]+),\s*"bass:808-punch":\s*([\d.]+)/.exec(src);
  check("producer: Afrobeats prefers the 808 basses to the electric bass", !!m && Number(m[2]) > 1 && Number(m[3]) > 1 && Number(m[1]) < 0.6, m ? "electric " + m[1] + ", deep " + m[2] + ", boom " + m[3] : "not found");
  const h = /highlife:\s*\{[^}]*"bass:bass-electric":\s*([\d.]+)/.exec(src);
  check("producer: Highlife still plays a bass guitar", !!h && Number(h[1]) >= 3, h ? "x" + h[1] : "not found");
}

// 4. the balance: bass above the kick, the harmony and the high percussion well below it
{
  const b = A.balance;
  check("balance: the bass sits at or above the kick", b.bass >= 0, "bass " + b.bass);
  check("balance: keys, pad, pluck and lead are 10 dB or more under the kick", b.chords <= -10 && b.pad <= -10 && b.pluck <= -10 && b.lead <= -10);
  check("balance: hat, open hat, shaker and bell are 20 dB or more under the kick", b.hat <= -20 && b.openhat <= -20 && b.shaker <= -20 && b.bell <= -20);
  // v2.36.0: the melodic parts sit well under the drums in the mids (each one measured alone against four real tracks), the log drum lowest of them
  check("balance (v2.36.0): the lead and the keys are 15 dB or more under the kick, the pad and the pluck 16 or more, the log drum 9 or more", b.lead <= -15 && b.chords <= -15 && b.pad <= -16 && b.pluck <= -16 && b.logdrum <= -9, "lead " + b.lead + ", keys " + b.chords + ", pad " + b.pad + ", pluck " + b.pluck + ", log " + b.logdrum);
  check("balance (v2.36.0): the congas and the rim are within 15 dB of the kick (the real tracks are built on them)", b.perc >= -15 && b.rim >= -15, "perc " + b.perc + ", rim " + b.rim);
  check("the starting faders (mix) moved with the balance: log drum 12 dB or more under the kick, lead 20 or more, the congas and rim within 18 and 16", A.mix.logdrum <= -12 && A.mix.lead <= -20 && A.mix.perc >= -18 && A.mix.rim >= -16, "mix log " + A.mix.logdrum + ", lead " + A.mix.lead + ", perc " + A.mix.perc + ", rim " + A.mix.rim);
}

// 5. width and density are set for Afrobeats only
{
  const fx = RT ? RT("afrobeats", "smooth").fx : {};
  check("Afrobeats: width on the harmony bus and the percussion", fx.width > 1 && fx.percWidth > 1, "width " + fx.width + ", percWidth " + fx.percWidth);
  check("Afrobeats: the music bed is warmer and darker (low shelf up, high shelf down)", fx.bedLow > 0 && fx.bedHigh < 0, "bedLow " + fx.bedLow + ", bedHigh " + fx.bedHigh);
  check("Afrobeats: a denser master (soft clipper ceiling set)", fx.glue && fx.glue.clip > 0.3 && fx.glue.clip < 1, JSON.stringify(fx.glue));
  // v2.35.0: the 808 sits where real Afrobeats 808s sit (C1-B1, 33-62 Hz), carries more of its harmonics, and the drums are a little less bright
  check("Afrobeats: the 808 folds down at B1 (MIDI 35), so every root sits at 33-62 Hz", fx.bassTop === 35, "bassTop " + fx.bassTop);
  check("Afrobeats: the 808 has extra harmonic drive (more than 0, a quarter or less)", fx.bassDrive > 0 && fx.bassDrive <= 0.3, "bassDrive " + fx.bassDrive);
  check("Afrobeats: a presence shelf takes 1.5-3 dB off 1.8 kHz and up", fx.presence <= -1.5 && fx.presence >= -3, "presence " + fx.presence);
  check("Afrobeats: a second 808 an octave up at half level or less, and a dip of 3-6 dB in the music bed around 900 Hz", fx.bassUp > 0 && fx.bassUp <= 0.6 && fx.bedMid <= -3 && fx.bedMid >= -6, "bassUp " + fx.bassUp + ", bedMid " + fx.bedMid);
  // v2.36.0: the music bed is darker from 1-1.5 kHz (the keys, pad, lead and bell make far less tonal energy at 1-3 kHz than before), and the log drum has a low-pass
  check("Afrobeats (v2.36.0): the music bed's high shelf starts at 1-1.6 kHz and takes 5-8 dB off", fx.bedHighHz >= 1000 && fx.bedHighHz <= 1600 && fx.bedHigh <= -5 && fx.bedHigh >= -8, "bedHighHz " + fx.bedHighHz + ", bedHigh " + fx.bedHigh);
  check("Afrobeats (v2.36.0): the log drum has a low-pass between 600 Hz and 1.5 kHz", fx.logLP >= 600 && fx.logLP <= 1500, "logLP " + fx.logLP);
  const everyStyle = Object.keys(T.afrobeats.styles).filter((id) => { const f = RT("afrobeats", id).fx || {}; return f.bassTop !== 35 || !(f.bassDrive > 0) || !(f.presence < 0) || !(f.bassUp > 0) || !(f.bedMid < 0) || !(f.bedHighHz > 0) || !(f.logLP > 0); });
  check("all the Afrobeats styles share the same bass register, drive and presence", everyStyle.length === 0, everyStyle.join(", "));
  const others = ["amapiano", "afrohouse", "rnb", "trap", "afrolust"].filter((gn) => T[gn] && Object.keys(T[gn].styles).some((id) => { const f = RT(gn, id).fx || {}; return f.width || f.percWidth || f.glue || f.snareVerb || f.bedLow || f.bedHigh || f.bassTop || f.bassDrive || f.presence || f.bassUp || f.bedMid || f.bedHighHz || f.logLP; }));
  check("the other genres have no width or density settings", others.length === 0, others.join(", "));
}

// 6. (v2.31.0) the percussion layer survives the layer cap
{
  const t = RT("afrobeats", "smooth");
  const order = t.layerPriority || [];
  check("the layer order puts the percussion (perc, rim) before the hats and the clap", order.indexOf("perc") >= 0 && order.indexOf("perc") < order.indexOf("hat") && order.indexOf("rim") < order.indexOf("hat") && order.indexOf("rim") < order.indexOf("clap"), order.join(" "));
  check("the layer cap lets 10 tracks play (12 in a chorus)", t.maxLayers.default >= 10 && t.maxLayers.chorus >= 12, JSON.stringify(t.maxLayers));
  const roll = vm.runInThisContext("typeof rollPresence === 'function' ? rollPresence : null");
  if (!roll) check("rollPresence is available", false);
  else {
    const kinds = ["intro", "verse", "pre", "chorus", "verse", "chorus", "bridge", "chorus", "outro"].map((k, i, a) => ({ kind: k, final: i === 7 }));
    for (const id of ["smooth", "afropop", "afroswing"]) {
      const ti = RT("afrobeats", id), seen = {}, n = 300; let secs = 0;
      for (let r = 0; r < n; r++) roll(ti, kinds).forEach((p, i) => { if (kinds[i].kind === "verse" || kinds[i].kind === "chorus") { secs++; Object.keys(p).forEach((k) => { seen[k] = (seen[k] || 0) + (p[k] ? 1 : 0); }); } });
      const share = (k) => (seen[k] || 0) / secs;
      check(id + ": the rim plays in at least 60% of the verses and choruses (was 2-4%)", share("rim") >= 0.6, Math.round(100 * share("rim")) + "%");
      check(id + ": the congas play in at least 75% of the verses and choruses (was 33-44%)", share("perc") >= 0.75, Math.round(100 * share("perc")) + "%");
      check(id + ": the kick, snare and bass are never cut", share("kick") > 0.97 && share("snare") > 0.97 && share("bass") > 0.97, "kick " + Math.round(100 * share("kick")) + "%, snare " + Math.round(100 * share("snare")) + "%, bass " + Math.round(100 * share("bass")) + "%");
    }
    // the layer ORDER is Afrobeats-only. Amapiano and Afro house already had a cap of their own, and it is unchanged (they use the shared order)
    const withOrder = Object.keys(T).filter((gn) => Object.keys(T[gn].styles).some((id) => RT(gn, id).layerPriority));
    check("only Afrobeats has a layer order of its own; the other genres' caps are untouched", withOrder.join() === "afrobeats" && RT("amapiano", Object.keys(T.amapiano.styles)[0]).maxLayers.default === 8, withOrder.join(", "));
  }
}

// 7. (v2.31.0) the bass has gaps: it rings up to 3 steps
for (const id of ["smooth", "afropop", "afroswing"]) {
  const t = RT("afrobeats", id);
  check(id + ": the bass rings up to 3 steps (the 808 was never silent)", t.gate && t.gate.bass && t.gate.bass.max <= 3, JSON.stringify(t.gate && t.gate.bass));
}

// 8. (v2.31.0) each default style has its own drum-sample taste, and the weighted pick keeps the old rules
{
  const pick = vm.runInThisContext("typeof pickDrumSamples === 'function' ? pickDrumSamples : null");
  const types = ["kick", "snare", "clap", "rim", "hat", "openhat", "shaker", "perc", "bell"];
  const prefs = {};
  for (const id of ["smooth", "afropop", "afroswing"]) {
    const p = RT("afrobeats", id).kitPrefs || {};
    prefs[id] = p;
    check(id + ": a taste for every drum type, five weights each", types.every((ty) => Array.isArray(p[ty]) && p[ty].length === 5 && p[ty].every((w) => w >= 0 && w <= 5) && p[ty].some((w) => w > 0)));
  }
  const same = (a, b) => types.every((ty) => prefs[a][ty].join() === prefs[b][ty].join());
  check("Smooth, Afropop and Afroswing do not share one taste", !same("smooth", "afropop") && !same("smooth", "afroswing") && !same("afropop", "afroswing"));
  const differ = (a, b) => types.filter((ty) => prefs[a][ty].join() !== prefs[b][ty].join()).length;
  check("Afropop and Afroswing differ in at least 7 of the 9 drum types", differ("afropop", "afroswing") >= 7, differ("afropop", "afroswing") + " of 9");
  if (!pick) check("pickDrumSamples is available", false);
  else {
    const hits = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; let none = 0;
    for (let i = 0; i < 4000; i++) { const d = pick("afrobeats", null, null, { kick: [0, 0, 1, 3, 0], snare: [1, 1, 1, 1, 1] }); hits[d.kick]++; if (d.kick < 1 || d.kick > 5 || d.snare < 1 || d.snare > 5) none++; }
    check("a weight of 0 is never picked, and a weight of 3 comes up about three times as often as 1", hits[1] + hits[2] + hits[5] === 0 && hits[4] > 2.4 * hits[3] && hits[4] < 3.6 * hits[3] && none === 0, JSON.stringify(hits));
    let repeat = 0; for (let i = 0; i < 1000; i++) { const d = pick("afrobeats", { genre: "afrobeats", kick: 4, snare: 2 }, null, { kick: [0, 0, 1, 3, 0] }); if (d.kick === 4 || d.snare === 2) repeat++; }
    check("the pick still never repeats the last beat's recording", repeat === 0, repeat + " repeats");
    const plain = {}; for (let i = 0; i < 3000; i++) { const d = pick("afrobeats", { genre: "afrobeats", kick: 2 }, null); plain[d.kick] = (plain[d.kick] || 0) + 1; }
    check("with no taste every other recording is still reachable and equally likely", !plain[2] && [1, 3, 4, 5].every((n) => plain[n] > 600 && plain[n] < 900), JSON.stringify(plain));
    const forced = pick("afrobeats", null, { kick: 2 }, { kick: [0, 0, 1, 3, 0] });
    check("a recording fixed in the Sound panel wins over the taste", forced.kick === 2);
  }
}

// 9. (v2.31.0) the instrument tastes of the three styles differ
{
  const src = fs.readFileSync(path.join(__dirname, "../js/producer.js"), "utf8");
  const has = (id) => new RegExp("\\n  " + id + ":\\s*\\{").test(src);
  check("producer: Smooth, Afropop and Afroswing each have a taste of their own", has("smooth") && has("afropop") && has("afroswing"));
  const line = (id) => (new RegExp("\\n  " + id + ":\\s*\\{([^}]*)\\}").exec(src) || [0, ""])[1];
  check("producer: Afroswing leans on the boomy and punchy 808s more than Afropop", /"bass:808-boom":\s*3/.test(line("afroswing")) && !/"bass:808-boom":\s*3/.test(line("afropop")));
  check("producer: Afropop leans on kalimba / marimba plucks and a flute, Afroswing on a sax and an mbira", /"pluck:kalimba":\s*1\.8/.test(line("afropop")) && /"lead:flute":\s*1\.6/.test(line("afropop")) && /"lead:saxophone":\s*1\.7/.test(line("afroswing")) && /"pluck:mbira":\s*1\.8/.test(line("afroswing")));
}

// 10. (v2.31.0) the kit: the kick rings shorter and has drive, the bass has more drive
{
  const src = fs.readFileSync(path.join(__dirname, "../js/kitdesign.js"), "utf8");
  const m = /afrobeats:\s*\{\s*kick:\s*\{\s*p:\s*\[([\d.]+),\s*([\d.]+)\],\s*dk:\s*\[[\d.]+,\s*([\d.]+)\],\s*(?:lo:\s*\[[\d.]+,\s*[\d.]+\],\s*)?dr:\s*\[([\d.]+),\s*([\d.]+)\]\s*\}/.exec(src);
  check("kitdesign: the Afrobeats kick is pitched lower (below the shared 0.92-1.12), rings shorter (shared 0.5-1.0) and has drive", !!m && Number(m[2]) < 1 && Number(m[3]) <= 0.9 && Number(m[4]) >= 0.15, m ? "p " + m[1] + "-" + m[2] + ", dk up to " + m[3] + ", dr " + m[4] + "-" + m[5] : "not found");
  check("kitdesign: the Afrobeats bass drive is a lean of its own", /bass:\s*\{\s*d:\s*\[0\.08,\s*0\.18\]\s*\}/.test(src));
}

console.log(bad ? "\n" + bad + " FAILED" : "\nall passed");
process.exit(bad ? 1 : 0);
