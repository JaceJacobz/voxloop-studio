// Genre feel (v2.10.0): what each genre does over the length of a song, and how its harmony parts are filtered.
// TEMPLATES[g].rules is the genre's own layer of section rules. resolveTemplate (beatgen.js) merges three layers:
// the shared SECTION_RULES (templates.js), then this, then the style's own `rules`. So a style can still override.
// `sec.cut` is the open fraction of the low-pass on chords, pad, pluck and lead (engine.js, E.setCut):
// 1 = fully open, 0.5 = half the cutoff. Sources: the producer guides for each genre (see the README, v2.10.0).
(() => {
  const set = (genre, rules) => { if (typeof TEMPLATES !== "undefined" && TEMPLATES[genre]) TEMPLATES[genre].rules = rules; };
  const cut = c => ({ cut: c });

  // Afrobeats: round and dark on top. (v2.30.0: it used to be "bright and open all through". Four real Afrobeats tracks have
  // 25-30 dB between the bass and the top end; ours had 10-16, so the keys, pad, plucks and lead now sit under a lower
  // low-pass in every section, the chorus included.)
  // v2.31.0: and the percussion layer is asked for in every section (the congas, rim and bells on the 3-3-2 count are what a real
  // track is built on; the shared rules had the rim at 0.3-0.6 and the congas at 0-0.6, and the layer cap then removed most of them).
  set("afrobeats", {
    intro:  { presence: { perc: 0.55, rim: 0.55, hat: 0.5 }, sec: cut(0.55) },
    verse:  { presence: { perc: 0.9, rim: 0.8, bell: 0.35, logdrum: 0.35 }, sec: cut(0.65) },
    pre:    { presence: { perc: 1, rim: 0.8, openhat: 0.4, bell: 0.5 }, sec: cut(0.75) },
    chorus: { presence: { perc: 1, rim: 0.85, bell: 0.6, openhat: 0.6, logdrum: 0.55 }, sec: cut(0.8) },
    bridge: { presence: { perc: 0.75, rim: 0.6 }, sec: cut(0.65) },
    outro:  { presence: { perc: 0.6, rim: 0.55 }, sec: cut(0.55) }
  });

  // Amapiano: filtered keys and shakers first, the log drum is the star of the main section, then the keys step back
  set("amapiano", {
    intro:  { presence: { snare: 0, clap: 0, hat: 0.4, logdrum: 0, bass: 0, pluck: 0.3 }, sec: cut(0.45) },
    verse:  { presence: { logdrum: 0.5, pluck: 0.5 }, sec: cut(0.7) },
    pre:    { sec: cut(0.85) },
    chorus: { presence: { chords: 0.65, pad: 0.5, pluck: 0.35 }, sec: cut(1) },
    bridge: { presence: { kick: 0.2, snare: 0, clap: 0, logdrum: 0, chords: 1, pad: 1 }, sec: cut(0.5) },
    outro:  { sec: cut(0.5) }
  });

  // Afro house: a long, patient build: closed and dark, opening towards the drop, shut again for the breakdown
  set("afrohouse", {
    intro:  { sec: cut(0.4) }, verse: { sec: cut(0.65) }, pre: { sec: cut(0.8) },
    bridge: { presence: { kick: 0.2, snare: 0, clap: 0, openhat: 0, bass: 0.6 }, sec: cut(0.4) }, outro: { sec: cut(0.5) }
  });

  // R&B: the intro is only the chords (and a pad); pads sit under a low-pass (about 6 kHz) in the verse; the bridge is stripped
  set("rnb", {
    intro:  { presence: { kick: 0, snare: 0, clap: 0, rim: 0, hat: 0, openhat: 0, shaker: 0, perc: 0, bass: 0, logdrum: 0, pad: 1, pluck: 0.5 }, sec: cut(0.6) },
    verse:  { sec: cut(0.75) },
    pre:    { sec: cut(0.88) },
    bridge: { presence: { kick: 0.3, snare: 0, clap: 0, hat: 0.3, openhat: 0, shaker: 0.3, perc: 0.3, bass: 0.6, logdrum: 0 }, sec: cut(0.6) },
    outro:  { sec: cut(0.6) }
  });

  // Trap: spare and dark; the verse is darker still, the hook opens up
  set("trap", {
    intro: { sec: cut(0.5) }, verse: { sec: cut(0.7) }, pre: { sec: cut(0.85) },
    bridge: { sec: cut(0.6) }, outro: { sec: cut(0.55) }
  });

  // Air: a gentle high shelf on the master (dB at 9 kHz, engine.js). R&B and Afro-Lust measure very dark (under 1% of the
  // energy above 6 kHz, the others 2-4%), and the R&B guides ask for air around 10 kHz.
  const AIR = { afrobeats: 0, rnb: 3, trap: 1, afrolust: 3.5 };      // afrobeats was +1 (v2.30.0: 0; v2.35.0: 1.5; v2.36.0: 0 again, the congas and rim come up and bring their own top end; the dark top comes from the balance below, which the live mix and the Mix Doctor agree on)
  Object.keys(AIR).forEach(g => {
    if (typeof TEMPLATES === "undefined" || !TEMPLATES[g]) return;
    Object.keys(TEMPLATES[g].styles).forEach(id => {
      const st = TEMPLATES[g].styles[id];
      st.fx = Object.assign({}, st.fx, { air: AIR[g] });
    });
  });
  // Width (v2.30.0): extra "side" on the harmony bus (fx.width) and on hats / shaker / congas (fx.percWidth), 1 = unchanged,
  // 2 = twice the side signal above 220 Hz / 500 Hz. The kick, snare, clap and bass stay in the middle. Real Afrobeats
  // measures a side-to-middle ratio of -5 to -12 dB; ours was -19 to -24.
  // glue: a denser drum bus and master compressor (real Afrobeats: crest factor 11-14 dB; ours was 17-21)
  // v2.35.0 (round 3, measured on the same six beats before and after against the four real tracks): bassTop 35 = the 808 sits at C1-B1 (33-62 Hz;
  // it sat at 49-87 Hz), bassDrive = more 3rd harmonic of the 808 (100-185 Hz), bassUp = a second 808 an octave up at half level (70-110 Hz),
  // bedMid = the keys and guitars dip 3 dB around 900 Hz, presence = the whole mix takes 2.2 dB off 1.8 kHz and up, and air +1.5 (AIR, above).
  // v2.36.0 (round 4, each instrument played alone and measured against the four real tracks): the music bed is darker from 1.3 kHz up (bedHigh -6 dB
  // from bedHighHz, was -3.5 from 2.4 kHz) with a deeper dip at 900 Hz (bedMid -4.5), the log drum has a low-pass of its own (logLP 900 Hz; it was the
  // one melodic part with no filter at all), presence -3 (was -2.2) and air back to 0 (above). The levels of the keys, pad, pluck, lead, log drum, congas and rim
  // are in the balance table in templates.js.
  const WIDTH = { afrobeats: { bassTop: 35, bassDrive: 0.25, bassUp: 0.5, bedMid: -4.5, presence: -3, bedHighHz: 1300, logLP: 900, width: 3.5, percWidth: 3.5, snareVerb: 0.6, rimVerb: 0.5, bedLow: 4, bedHigh: -6, glue: { drumDrive: 0.25, drumThr: -24, drumRatio: 4, masterThr: -26, masterRatio: 3, clip: 0.55 } } };
  Object.keys(WIDTH).forEach(g => {
    if (typeof TEMPLATES === "undefined" || !TEMPLATES[g]) return;
    Object.keys(TEMPLATES[g].styles).forEach(id => {
      const st = TEMPLATES[g].styles[id];
      st.fx = Object.assign({}, st.fx, WIDTH[g]);
    });
  });
})();
