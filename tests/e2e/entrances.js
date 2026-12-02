// Sound fit and chorus entrances (v2.28.0). Needs the app served on :8080 (PORT=... to change; N= beats per style, default 40).
// Part A, every sound belongs to the genre: over thousands of beats made through every route (new beat, a variation that keeps the sound
//   into another style and another genre, the producer with a part kept, a beat saved by an older version), every tonal part is on its genre's
//   list (js/soundfit.js); every drum recording is from the genre's own folder (second percussion and second bell too, and what the engine
//   loads for the beat); crash, boom and reversed cymbal only play where the genre uses them.
// Part B, the way into each chorus is not a formula: the share of entrances that build up, the share that do nothing, no one device
//   dominating, no entrance repeated at the next chorus or at all of them, the pre-chorus is not always a ladder, the same beat always makes
//   the same bars, and a beat with no spice (an older draft) still gets entrances.
// It does NOT judge how any of it sounds.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const PORT = process.env.PORT || 8080, N = +(process.env.N || 40);

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto('http://localhost:' + PORT + '/index.html'); await p.waitForTimeout(1500);

  // ---------------- A: sounds
  const A = await p.evaluate((N) => {
    const ROLES = SOUND_FIT_ROLES, bad = [], notes = { beats: 0, parts: 0, drums: 0, restyle: 0, cross: 0, kept: 0, legacy: 0 };
    const genres = Object.keys(TEMPLATES);
    const styleList = g => TEMPLATES[g].styleOrder || Object.keys(TEMPLATES[g].styles);
    const checkBeat = (tag, beat, g, st) => {
      notes.beats++;
      ROLES.forEach(r => {
        const id = beat.sound[r]; if (!id) { bad.push(tag + ' ' + g + '/' + st + ' no ' + r); return; }
        notes.parts++;
        if (!isSampledId(id)) bad.push(tag + ' ' + g + '/' + st + ' ' + r + ' is not a recording: ' + id);
        else if (!soundFits(g, st, r, id)) bad.push(tag + ' ' + g + '/' + st + ' ' + r + ' = ' + id);
      });
      const d = beat.sound.drums; notes.drums++;
      if (!d || d.genre !== g) bad.push(tag + ' drums from ' + (d && d.genre) + ' in ' + g);
      else {
        SAMPLE_TYPES.forEach(t => { if (!(d[t] >= 1 && d[t] <= 5)) bad.push(tag + ' drum ' + t + ' = ' + d[t]); });
        if (!(d.perc2 >= 1 && d.perc2 <= 5 && d.perc2 !== d.perc)) bad.push(tag + ' perc2 ' + d.perc2 + ' vs ' + d.perc);
        if (!(d.bell2 >= 1 && d.bell2 <= 5 && d.bell2 !== d.bell)) bad.push(tag + ' bell2 ' + d.bell2 + ' vs ' + d.bell);
        SAMPLE_TYPES.forEach(t => { if (!SAMPLE_LABELS[g] || !SAMPLE_LABELS[g][t] || !SAMPLE_LABELS[g][t][d[t] - 1]) bad.push(tag + ' no label for ' + g + '/' + t + '/' + d[t]); });
      }
    };
    genres.forEach(g => styleList(g).forEach(st => {
      for (let i = 0; i < N; i++) {
        const beat = generatePattern(g, { style: st, structure: i % 3 === 0 ? 'loop' : i % 3 === 1 ? 'short' : 'full' });
        checkBeat('new', beat, g, st);
        if (i % 4 === 0) {                                                                // a variation that keeps the sound, into another style of the same genre
          const other = styleList(g).filter(x => x !== st)[i % Math.max(1, styleList(g).length - 1)] || st;
          const v = generatePattern(g, { style: other, from: beat, keepSound: true, structure: 'loop' }); notes.restyle++; checkBeat('restyle', v, g, other);
        }
        if (i % 4 === 1) {                                                                // ... into another genre altogether
          const g2 = genres[(genres.indexOf(g) + 1 + (i % (genres.length - 1))) % genres.length], s2 = styleList(g2)[i % styleList(g2).length];
          const v = generatePattern(g2, { style: s2, from: beat, keepSound: true, structure: 'loop' }); notes.cross++; checkBeat('cross-genre', v, g2, s2);
        }
        if (i % 5 === 2) {                                                                // the producer with parts kept from the beat before, in the same style
          const v = generatePattern(g, { style: st, from: beat, keepRoles: ['bass', 'pad'], structure: 'loop' }); notes.kept++; checkBeat('kept', v, g, st);
        }
      }
    }));
    // a beat saved by an older version names synth sounds; they play as the recording that replaced them and are never a misfit here
    const old = generatePattern('afrobeats', { style: 'afropop', structure: 'loop' }); old.sound = Object.assign({}, old.sound, { bass: 'sub808', chords: 'rhodes', pad: 'warm', lead: 'glass', pluck: 'kalimba', log: 'classic' });
    notes.legacy = soundMisfits('afrobeats', 'afropop', old.sound);
    return { bad, notes };
  }, N);
  check('A1 every tonal part of ' + A.notes.beats + ' beats (' + A.notes.parts + ' parts) is on its genre and style list', A.bad.filter((x) => !/drum|perc2|bell2|label/.test(x)).length === 0, A.bad.filter((x) => !/drum|perc2|bell2|label/.test(x)).slice(0, 6).join(' ; '));
  check('A2 every drum recording is from the beat\'s own genre folder, and the second percussion and bell are real, different recordings (' + A.notes.drums + ' beats)', A.bad.filter((x) => /drum|perc2|bell2|label/.test(x)).length === 0, A.bad.filter((x) => /drum|perc2|bell2|label/.test(x)).slice(0, 6).join(' ; '));
  check('A3 variations that keep the sound re-pick what no longer belongs (' + A.notes.restyle + ' into another style, ' + A.notes.cross + ' into another genre, ' + A.notes.kept + ' with parts kept)', true);
  check('A4 an old beat\'s synth names read as the recordings that replaced them ("glass" is a glockenspiel, which an Afrobeats lead does not use; the rest fit)', JSON.stringify(A.notes.legacy) === '["lead"]', JSON.stringify(A.notes.legacy));

  // what the engine actually loads for a beat: the drums come from the genre's folder only
  const E = await p.evaluate(async () => {
    const out = [];
    for (const g of Object.keys(TEMPLATES)) {
      Object.keys(SAMPLE_BANK).forEach(k => delete SAMPLE_BANK[k]);
      const beat = generatePattern(g, { structure: 'loop' });
      await ensureSamples(beat.sound.drums);
      const keys = Object.keys(SAMPLE_BANK), wrong = keys.filter(k => k.split('/')[0] !== g);
      out.push({ g, n: keys.length, wrong: wrong.slice(0, 3), failed: Object.keys(SAMPLE_FAILED).filter(k => k.split('/')[0] === g).length });
    }
    return out;
  });
  check('A5 what the engine loads for a beat\'s drums is only its genre\'s folder (' + E.map((x) => x.g + ' ' + x.n).join(', ') + ')', E.every((x) => x.n >= 9 && x.wrong.length === 0 && x.failed === 0), JSON.stringify(E.filter((x) => x.wrong.length)));

  // ---------------- B: entrances
  const B = await p.evaluate((N) => {
    const out = { styles: {}, problems: [], beats: 0, det: 0, detBad: 0, legacy: null, shapeChecks: 0, shapeBad: [], lineBad: [] };
    const genres = Object.keys(TEMPLATES);
    const styleList = g => TEMPLATES[g].styleOrder || Object.keys(TEMPLATES[g].styles);
    genres.forEach(g => styleList(g).forEach(st => {
      const r = { ch: 0, entr: 0, rise: 0, calm: 0, land: 0, dev: {}, pairs: 0, repeat: 0, multi: 0, sameAll: 0, beats: 0, allFx: 0, allFxBeats: 0, preBeats: 0, preNotRise: 0 };
      for (let i = 0; i < N; i++) {
        const beat = generatePattern(g, { style: st, structure: i % 2 ? 'short' : 'full' }); out.beats++; r.beats++;
        const per = []; let start = 0, fxAll = true, any = false, prev = null;
        beat.sections.forEach((sec, idx) => {
          if (sec.kind === 'chorus') {
            const e = entranceAt(beat, idx), vc = barView(beat, start, true);
            r.ch++; any = true;
            if (!e) { out.problems.push(g + '/' + st + ' no entry at ' + idx); return; }
            const crash = Boolean(vc.fx && vc.fx.crash), impact = Boolean(vc.fx && vc.fx.impact);
            if (crash && !fxFits(g, st, 'crash')) out.problems.push(g + '/' + st + ' crash where the genre has none');
            if (impact && !fxFits(g, st, 'impact')) out.problems.push(g + '/' + st + ' boom where the genre has none');
            if (!(crash || impact)) fxAll = false;
            if (idx > 0) {
              const vl = barView(beat, start - 1, true);
              if (vl.fx && vl.fx.reverse && !fxFits(g, st, 'reverse')) out.problems.push(g + '/' + st + ' reversed cymbal where the genre has none');
              r.entr++; r.dev[e.lead] = (r.dev[e.lead] || 0) + 1;
              if (ENTRANCE_RISES.includes(e.lead)) r.rise++; else r.calm++;
              if (e.lead === 'land') r.land++;
              if (prev !== null) { r.pairs++; if (prev === e.lead) r.repeat++; }
              prev = e.lead; per.push(e.lead);
            }
          }
          start += sec.bars;
        });
        if (per.length >= 2) { r.multi++; if (per.every((k) => k === per[0])) r.sameAll++; }
        if (any) { r.allFxBeats++; if (fxAll) r.allFx++; }
        // the pre-chorus shape
        beat.sections.forEach((sec, idx) => {
          if (sec.kind !== 'pre' || idx + 1 >= beat.sections.length || beat.sections[idx + 1].kind !== 'chorus') return;
          r.preBeats++;
          const t = resolveTemplate(beat.genre, beat.style), sh = entranceShape(beat, t, idx), e = entranceAt(beat, idx + 1);
          if (sh) r.preNotRise++;
          let s0 = 0; for (let k = 0; k < idx; k++) s0 += beat.sections[k].bars;
          const v = barView(beat, s0, true); out.shapeChecks++;
          const want = sh ? sh.sec : t.rules.pre.sec;
          if (JSON.stringify(v.sec) !== JSON.stringify(want)) out.shapeBad.push(g + '/' + st + ' ' + e.shape);
          if (e.shape === 'dip' && sh && !(sh.sec.harm < (t.rules.verse.sec.harm))) out.shapeBad.push(g + '/' + st + ' dip is not below the verse');
        });
        if (i % 10 === 0) {                                                                 // the same beat always makes the same bars
          out.det++;
          const bars = [];
          for (let k = 0; k < Math.min(beat.totalBars, 40); k++) bars.push(JSON.stringify(barView(beat, k, true)));
          beat._entrancePlanCleared = true;
          const again = []; for (let k = 0; k < Math.min(beat.totalBars, 40); k++) again.push(JSON.stringify(barView(beat, k, true)));
          if (bars.join() !== again.join()) out.detBad++;
          const line = entranceLine(beat); if (!/Into the choruses/.test(line)) out.lineBad.push(g + '/' + st + ': ' + line);
        }
      }
      out.styles[g + '/' + st] = r;
    }));
    // an older draft: no spice at all
    const o = generatePattern('afrobeats', { style: 'afropop', structure: 'full' }); o.spice = null;
    const plan = entrancePlan(o); let ok = Object.keys(plan).length === 3;
    for (let k = 0; k < o.totalBars; k++) { const v = barView(o, k, true); ok = ok && Array.isArray(v.tracks.kick); }
    out.legacy = ok;
    return out;
  }, N);
  const pct = (a, n) => (n ? a / n : 0), fmt = (x) => Math.round(x * 100) + '%';
  const rows = Object.entries(B.styles), genresOf = (g) => rows.filter(([k]) => k.startsWith(g + '/')).map(([, r]) => r);
  const sum = (rs, f) => rs.reduce((a, r) => a + r[f], 0);
  check('B1 no transition sound where the genre does not use it (' + B.beats + ' beats)', B.problems.length === 0, B.problems.slice(0, 4).join(' ; '));
  const worstRise = rows.map(([k, r]) => [k, pct(r.rise, r.entr)]).sort((a, c) => c[1] - a[1])[0];
  check('B2 in no style do more than 55% of entrances build up (most: ' + worstRise[0] + ' ' + fmt(worstRise[1]) + ')', worstRise[1] <= 0.55);
  const all = rows.map(([, r]) => r);
  check('B3 overall, no more than 40% of entrances build up (now ' + fmt(pct(sum(all, 'rise'), sum(all, 'entr'))) + '; it was 100%)', pct(sum(all, 'rise'), sum(all, 'entr')) <= 0.40);
  const worstCalm = rows.map(([k, r]) => [k, pct(r.calm, r.entr)]).sort((a, c) => a[1] - c[1])[0];
  check('B4 in every style at least 45% of entrances keep the energy or take it away (least: ' + worstCalm[0] + ' ' + fmt(worstCalm[1]) + ')', worstCalm[1] >= 0.45);
  const genreList = ['afrobeats', 'rnb', 'amapiano', 'afrohouse', 'trap', 'afrolust'];
  check('B5 every genre has real "no build-up at all" entrances (' + genreList.map((g) => g + ' ' + fmt(pct(sum(genresOf(g), 'land'), sum(genresOf(g), 'entr')))).join(', ') + ')', genreList.every((g) => pct(sum(genresOf(g), 'land'), sum(genresOf(g), 'entr')) >= 0.08));
  let topDev = ['', 0]; rows.forEach(([k, r]) => Object.entries(r.dev).forEach(([d, c]) => { if (c / r.entr > topDev[1]) topDev = [k + ' ' + d, c / r.entr]; }));
  check('B6 no single device is more than 34% of a style\'s entrances (most: ' + topDev[0] + ' ' + fmt(topDev[1]) + ')', topDev[1] <= 0.34);
  check('B7 an entrance is never repeated at the next chorus (' + sum(all, 'repeat') + ' of ' + sum(all, 'pairs') + ')', sum(all, 'repeat') === 0);
  check('B8 no beat is announced the same way at all of its choruses (' + sum(all, 'sameAll') + ' of ' + sum(all, 'multi') + ')', sum(all, 'sameAll') === 0);
  check('B9 few beats have a crash or a boom on every chorus (' + sum(all, 'allFx') + ' of ' + sum(all, 'allFxBeats') + '; it was all of them)', pct(sum(all, 'allFx'), sum(all, 'allFxBeats')) <= 0.15);
  check('B10 the pre-chorus is not always a ladder: ' + fmt(pct(sum(all, 'preNotRise'), sum(all, 'preBeats'))) + ' of them hold or dip, and the bar plays the level the plan chose', pct(sum(all, 'preNotRise'), sum(all, 'preBeats')) >= 0.30 && B.shapeBad.length === 0, B.shapeBad.slice(0, 3).join(' ; '));
  check('B11 the same beat always makes the same bars (' + B.det + ' beats, whole songs)', B.detBad === 0);
  check('B12 a draft with no spice still gets entrances, and a sentence describing them', B.legacy === true && B.lineBad.length === 0, B.lineBad.slice(0, 2).join(' ; '));
  check('B13 the page raised no errors', errs.length === 0, errs.slice(0, 2).join(' | '));
  console.log(bad ? bad + ' FAILED' : 'all as expected');
  await b.close(); process.exit(bad ? 1 : 0);
})();
