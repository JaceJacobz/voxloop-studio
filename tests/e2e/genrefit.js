// Do the instruments fit the genre? (v2.27.1) Needs the app served on :8080 (PORT=... to change).
// It makes many beats per style with the real generator and counts which recorded instrument plays each part, then checks the rules a producer
// would insist on: amapiano and afro house sit on a sub, not a played bass; the log drum is never a thumb piano; an Afro pad is a soft bed, not a
// solo violin or horn; a trumpet belongs to highlife and afro-rave; gqom has no flute, sax or strings; trap-soul is not a sax beat. It also checks
// that the styles that were already right (R&B strings, trap, the live-band Afrobeats bass) did not move. It does NOT judge how anything sounds.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const PORT = process.env.PORT || 8080, N = +(process.env.N || 60);

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await (await b.newContext({ viewport: { width: 420, height: 900 } })).newPage();
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto('http://localhost:' + PORT + '/index.html'); await p.waitForTimeout(1500);
  const T = await p.evaluate((N) => {
    const out = {}, missing = [];
    for (const g of Object.keys(TEMPLATES)) {
      const styles = TEMPLATES[g].styleOrder || Object.keys(TEMPLATES[g].styles || {});
      for (const st of styles) {
        const key = g + '/' + st, tally = {};
        for (let i = 0; i < N; i++) {
          const beat = generatePattern(g, { style: st, structure: 'loop' });
          for (const role of ['bass', 'chords', 'pad', 'pluck', 'lead', 'log']) {
            const id = beat.sound[role];
            if (typeof id !== 'string' || !isSampledId(id)) { if (['bass', 'chords', 'pad', 'log'].includes(role)) missing.push(key + ':' + role); continue; }
            const inst = id.replace(/^s-/, ''); if (!instrumentInfo(inst)) missing.push(key + ':' + role + ':' + inst);
            (tally[role] = tally[role] || {})[inst] = (tally[role][inst] || 0) + 1;
          }
        }
        out[key] = tally;
      }
    }
    return { out, missing };
  }, N);
  const share = (key, role, ids) => { const t = (T.out[key] || {})[role] || {}; let tot = 0, hit = 0; for (const k in t) { tot += t[k]; if (ids.includes(k)) hit += t[k]; } return tot ? hit / tot : 0; };
  const pc = (x) => Math.round(x * 100) + '%';
  const SUB = ['808-deep', '808-boom', '808-punch'], PLAYED = ['bass-electric', 'upright-bass'], ORCH = ['violin', 'cello', 'french-horn'];
  const allKeys = Object.keys(T.out), afro = allKeys.filter((k) => /^(afrobeats|amapiano|afrohouse)\//.test(k));

  check('every beat gets a bass, keys, pad and log drum, and every pick is a real recording', T.missing.length === 0, T.missing.slice(0, 4).join(', '));

  // amapiano and afro house sit on a sub
  for (const k of ['amapiano/classic', 'amapiano/sgija', 'afrohouse/deephouse']) { const s = share(k, 'bass', SUB); check(k + ': the bass is a deep sub (808) most of the time', s >= 0.6, pc(s) + ' sub'); }
  { const s = share('afrohouse/gqom', 'bass', SUB); check('gqom: the bass is a heavy 808, always', s >= 0.95, pc(s)); }
  { const s = share('afrohouse/gqom', 'bass', ['808-boom', '808-punch']); check('gqom: a punchy or booming 808 rather than the soft deep one', s >= 0.6, pc(s)); }
  { const s = share('amapiano/privateschool', 'bass', PLAYED); check('amapiano private-school keeps a played (jazzy) bass', s >= 0.6, pc(s)); }
  for (const k of ['afrobeats/afroswing', 'afrobeats/streetpop', 'afrobeats/afrorave']) { const s = share(k, 'bass', SUB); check(k + ': street and club Afrobeats sit on an 808 sub', s >= 0.5, pc(s)); }
  // v2.31.0 (round 2): the real Afrobeats tracks sit on an 808 sub even in the smooth styles, so Smooth, Afropop and Afro R&B lean to the soft 808s
  for (const k of ['afrobeats/smooth', 'afrobeats/afropop', 'afrobeats/afrorb']) { const s = share(k, 'bass', SUB); check(k + ': the smooth styles sit on a soft 808 sub like the real tracks', s >= 0.6, pc(s) + ' sub'); }
  for (const k of ['afrobeats/highlife']) { const s = share(k, 'bass', PLAYED); check(k + ': the live-band style keeps the played bass', s >= 0.6, pc(s)); }

  // the log drum is a low wooden voice
  { let worst = 0, wk = ''; for (const k of allKeys) { const s = share(k, 'log', ['mbira']); if (s > worst) { worst = s; wk = k; } } check('the log drum is never (mostly) a thumb piano: mbira at most 20% in any style', worst <= 0.2, pc(worst) + ' in ' + wk); }
  { let tot = 0, hit = 0; for (const k of allKeys) { tot += N; hit += share(k, 'log', ['marimba', 'balafon']) * N; } check('the log drum is a marimba or balafon in 8 of 10 beats overall', hit / tot >= 0.8, pc(hit / tot)); }

  // the pad is a soft bed in the Afro genres
  for (const k of afro.filter((k) => k !== 'amapiano/privateschool')) { const s = share(k, 'pad', ORCH); check(k + ': the pad is not mostly a solo violin, cello or horn', s <= 0.4, pc(s) + ' orchestral'); }
  { const s = share('amapiano/privateschool', 'pad', ['violin', 'cello']); check('amapiano private-school keeps its strings', s >= 0.4, pc(s)); }
  for (const k of ['amapiano/classic', 'afrohouse/deephouse', 'afrobeats/smooth']) { const s = share(k, 'pad', ['harmonium', 'organ']); check(k + ': the pad is mostly a harmonium or organ bed', s >= 0.6, pc(s)); }

  // leads
  { const s = share('rnb/trapsoul', 'lead', ['saxophone']); check('trap-soul is not a sax beat (at most a quarter)', s <= 0.25, pc(s)); }
  { const s = share('rnb/slowjam', 'lead', ['saxophone']); check('R&B slow jam still gets its sax most of the time', s >= 0.55, pc(s)); }
  for (const k of ['afrobeats/smooth', 'afrobeats/afropop', 'afrobeats/afrofusion', 'afrobeats/afroswing', 'afrobeats/streetpop', 'amapiano/classic', 'amapiano/privateschool']) { const s = share(k, 'lead', ['trumpet']); check(k + ': a trumpet is rare', s <= 0.12, pc(s)); }
  { const s = share('afrobeats/highlife', 'lead', ['trumpet', 'trombone']); check('highlife: a horn leads a good part of the time', s >= 0.25, pc(s)); }
  { const s = share('afrobeats/afrorave', 'lead', ['trumpet', 'trombone', 'saxophone']); check('afro-rave: still a brass or sax chant line', s >= 0.8, pc(s)); }
  { const s = share('afrohouse/gqom', 'lead', ['flute', 'saxophone', 'violin', 'cello', 'clarinet']); check('gqom: no flute, sax, clarinet or strings on the lead', s <= 0.15, pc(s)); }
  { const s = share('afrohouse/gqom', 'lead', ['guitar-electric', 'guitar-nylon', 'guitar-acoustic']); check('gqom: no guitar riff on the lead', s <= 0.1, pc(s)); }
  { const s = share('afrohouse/gqom', 'pad', ORCH); check('gqom: no solo violin, cello or horn pad', s <= 0.15, pc(s)); }

  // what was already right did not move
  for (const k of allKeys.filter((k) => /^rnb\//.test(k))) { const s = share(k, 'pad', ['violin', 'cello', 'french-horn']); check(k + ': R&B pad stays strings (the genre is not in the soft-bed list)', s >= 0.75, pc(s)); }
  for (const k of allKeys.filter((k) => /^trap\//.test(k))) { const s = share(k, 'bass', SUB), q = share(k, 'pad', ['cello', 'french-horn', 'violin']); check(k + ': trap keeps its 808 and its dark pad', s >= 0.99 && q >= 0.9, pc(s) + ' 808, ' + pc(q) + ' dark pad'); }
  for (const k of allKeys.filter((k) => /^afrolust\//.test(k))) { const s = share(k, 'pluck', ['guitar-nylon']); check(k + ': Afro-Lust keeps its nylon-guitar lick', s >= 0.99, pc(s)); }
  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(bad ? bad + ' problem(s)' : 'all as expected'); process.exit(bad ? 1 : 0);
})();
