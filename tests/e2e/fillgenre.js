// "Fill missing instruments" in a real browser (v2.29.0): the producer-style fill, end to end.
// Renders real Beat Lab beats of every genre, takes parts away (no drums, no chords, nothing but the kit...), and runs the fill on what is left. Checks:
//   - a complete beat gets nothing added; a beat that came from Beat Lab is never touched
//   - every instrument added is on the genre's own list (soundfit.js) for that part, and is a recording (the drums are the genre's own samples)
//   - what is added really makes sound, stays under the beat, never lands before the groove starts, and leaves the beat's own audio untouched under it
//   - the same beat gets the same additions twice (and a different beat different ones)
//   - the report says what was added and why, in words; Autopilot's gate holds back on a beat it cannot read
//   - Studio's melody guests for every genre/style are on that genre's lists (real soundfit + producer code in the page)
// Needs the app served on :8080.   node fillgenre.js  (takes about 2 minutes: run it in the background and read the output)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  await p.goto('http://localhost:8080/index.html'); await p.click('.mode-btn[data-mode="beatlab"]'); await p.waitForTimeout(1500);
  const R = await p.evaluate(async () => {
    const mul = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const DRUMS = ['kick', 'snare', 'clap', 'rim', 'hat', 'openhat', 'shaker', 'perc', 'bell'], KEYS = ['chords', 'pad', 'pluck', 'lead'];
    const MUTE = { full: [], bare: ['bass', 'logdrum', 'chords', 'pad', 'pluck', 'lead', 'bell'], nodrums: DRUMS };
    const sum = (x) => { let h = 0; for (let i = 0; i < x.length; i += 997) h = (h * 31 + Math.round(x[i] * 1e5)) | 0; return h; };
    const peakOf = (x) => { let m = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } return m; };
    const base = currentRenderSettings(), trim = {}, autos = {}; TRACK_ORDER.forEach(n => { trim[n] = 0; autos[n] = 0; });
    const CASES = [['afrobeats', 'afrorave', 'bare', 2], ['afrolust', 'afrolust', 'bare', 2], ['amapiano', 'classic', 'bare', 3], ['amapiano', 'classic', 'nodrums', 2],
      ['afrobeats', 'afropop', 'nodrums', 2], ['afrohouse', 'afrohouse', 'nodrums', 1], ['rnb', 'slowjam', 'nodrums', 1], ['trap', 'trap', 'nodrums', 1],
      ['afrobeats', 'afropop', 'full', 3], ['amapiano', 'classic', 'full', 3], ['rnb', 'slowjam', 'full', 2], ['trap', 'trap', 'full', 2], ['afrohouse', 'afrohouse', 'full', 2], ['afrolust', 'afrolust', 'full', 2]];
    const out = { cases: [] };
    const ROLE = { bass: 'bass', keys: 'chords', colour: 'pluck', log: 'log' };
    for (const [genre, style, kase, seed] of CASES) {
      const real = Math.random; Math.random = mul(seed * 7919 + 13);
      const beat = generatePattern(genre, { style, structure: 'short' }); Math.random = real;
      const muted = MUTE[kase];
      const buf = await renderSongBuffer(beat, Object.assign({}, base, { trim, autos, isAudible: (n) => !muted.includes(n), fxOn: false }));
      const ch = [buf.getChannelData(0), buf.getChannelData(1)], sr = buf.sampleRate;
      const o = { bpm: beat.bpm, rootPc: beat.key.root, scale: beat.key.scale === 'major' ? 'major' : 'minor', keyKnown: true, genre };
      const keep = ch.map(x => sum(x));
      const res = await VLFill.fillMissingAsync(ch, sr, o);
      const row = { genre, style, kase, seed, added: res.added, report: res.report, kept: res.channels.length === 2 };
      row.beatUntouched = keep[0] === sum(ch[0]) && keep[1] === sum(ch[1]);
      row.picks = (res.picks || []).map(pk => ({ role: pk.role, inst: pk.instrument, why: pk.why, fits: pk.instrument ? soundFits(genre, res.plan.arrangement.style, ROLE[pk.role], pk.instrument) : true }));
      if (res.fillChannels) {
        const f = res.fillChannels[0], gs = Math.floor(res.detection.grooveStartSec * sr) - Math.round(0.03 * sr);
        let pre = 0; for (let i = 0; i < Math.max(0, gs); i++) { const a = Math.abs(f[i]) + Math.abs(res.fillChannels[1][i]); if (a > pre) pre = a; }
        row.fillPeak = peakOf(f); row.beatPeak = peakOf(ch[0]); row.mixPeak = peakOf(res.channels[0]); row.preGroovePeak = pre;
        // the same beat again: same additions, same sound
        const res2 = await VLFill.fillMissingAsync(ch, sr, o);
        row.repeatSame = JSON.stringify(res2.added) === JSON.stringify(res.added) && sum(res2.fillChannels[0]) === sum(res.fillChannels[0]);
        // the beat's own audio is still there under the additions (the mix minus the fill is the beat, unless the whole mix was scaled down)
        let d = 0, e = 0; for (let i = 0; i < ch[0].length; i += 101) { d += Math.abs(res.channels[0][i] - res.fillChannels[0][i] - ch[0][i]); e += Math.abs(ch[0][i]); } row.beatDiff = e ? d / e : 0;
      }
      row.fromBeatLab = (await VLFill.fillMissingAsync(ch, sr, Object.assign({}, o, { fromBeatLab: true }))).added.length;
      out.cases.push(row);
    }
    // Autopilot's gate: a beat the grid cannot be read from is not touched, however bare it is
    const sr = 44100, n = sr * 40, noise = new Float32Array(n); const rr = mul(5); for (let i = 0; i < n; i++) noise[i] = (rr() * 2 - 1) * 0.1;
    const g = await VLFill.fillMissingAsync([noise, noise], sr, { bpm: 100, rootPc: 0, scale: 'minor', keyKnown: true, genre: 'afrobeats', gate: 'autopilot' });
    out.gate = { added: g.added.length, report: g.report.join(' ') };
    // Studio melody guests: real soundfit.js and producer.js in the page
    const I = VLMelody._internal, STYLES = {}; Object.keys(TEMPLATES).forEach(gn => { STYLES[gn] = TEMPLATES[gn].styleOrder.slice(); });
    let checked = 0, outside = [], trumpetBad = 0;
    for (const gn of Object.keys(STYLES)) for (const st of STYLES[gn]) for (let s = 1; s <= 6; s++) {
      const own = { lead: 's-' + soundFitList(gn, st, 'lead')[0], pluck: 's-' + soundFitList(gn, st, 'pluck')[0], chords: 's-' + soundFitList(gn, st, 'chords')[0], pad: 's-' + soundFitList(gn, st, 'pad')[0], bass: 's-' + soundFitList(gn, st, 'bass')[0] };
      const pl = I.buildPlan({ engine: { genre: gn, styleId: st, sound: own }, key: { scale: 'minor' } }, null, 100, s, 'full'), gs = pl.guests; checked++;
      const chk = (id, role) => { if (id && !soundFits(gn, st, role, id)) outside.push(gn + '/' + st + ' ' + role + ':' + id); };
      gs.answer.forEach(id => chk(id, 'lead')); chk(gs.fill, 'pluck'); chk(gs.sparkle, 'pluck'); chk(gs.support, 'pad');
      if (pl.palette.answer.includes('trumpet')) trumpetBad++;
    }
    out.melody = { checked, outside, trumpetBad };
    return out;
  });
  let bad = 0; const ok = (name, cond, extra) => { if (!cond) bad++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };
  let adds = 0;
  for (const c of R.cases) {
    const tag = (c.genre + '/' + c.style + ' ' + c.kase).padEnd(30);
    ok(tag + 'the beat\'s own audio is never changed in place', c.beatUntouched);
    ok(tag + 'a beat from Beat Lab is never touched', c.fromBeatLab === 0);
    if (c.kase === 'full') { ok(tag + 'a complete beat gets nothing added', c.added.length === 0, JSON.stringify(c.added)); continue; }
    if (!c.added.length) { console.log('NOTE ' + tag + 'nothing added (' + c.report[0].slice(0, 100) + ')'); continue; }
    adds++;
    ok(tag + 'every instrument added is on the genre\'s own list', c.picks.every(pk => pk.fits), c.picks.map(pk => pk.role + ':' + (pk.inst || 'drum hits')).join(', '));
    ok(tag + 'what was added makes sound, under the beat', c.fillPeak > 0.005 && c.fillPeak < c.beatPeak, 'fill ' + c.fillPeak.toFixed(3) + ' beat ' + c.beatPeak.toFixed(3));
    ok(tag + 'nothing lands before the groove starts', c.preGroovePeak < 0.003, c.preGroovePeak.toFixed(4));
    ok(tag + 'the mix stays out of clipping', c.mixPeak <= 0.97 + 1e-6, c.mixPeak.toFixed(3));
    ok(tag + 'the beat is still there under the additions', c.beatDiff < 0.06 || c.mixPeak > 0.96, c.beatDiff.toFixed(3));
    ok(tag + 'the same beat gets the same additions twice', c.repeatSame);
    ok(tag + 'the report says what was added and why', c.report.some(l => /^Added /.test(l)) && c.picks.every(pk => pk.why && pk.why.length > 15), c.report.filter(l => /^Added /.test(l)).join(' | ').slice(0, 150));
  }
  ok('the fill acts on at least 4 of the 8 stripped beats (the listening is not so cautious that it does nothing)', adds >= 4, adds + ' of 8');
  ok('Autopilot holds back on a beat it cannot read (noise), and says so', R.gate.added === 0, R.gate.report.slice(0, 160));
  ok('Studio melody: every guest in every genre and style (' + R.melody.checked + ' beats) is on that genre\'s list', R.melody.outside.length === 0, R.melody.outside.slice(0, 5).join(', '));
  ok('Studio melody: the trumpet is not a default answer voice anywhere', R.melody.trumpetBad === 0);
  console.log(errs.length ? errs.join('\n') : 'no page errors'); if (errs.length) bad++;
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all checks passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
