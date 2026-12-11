// v2.40.0: a project saved before v2.39.0 with a harmony lane on "3rd above" (it has your own take).
//   node legacy-harmony.js   (app served on :8080)
//  - it opens as Auto (your take as sung) and SAYS so on the lane and in the status line
//  - one tap brings "3rd above" back; "Keep as sung" clears the note; picking anything in the menu clears it too
//  - an old setting that can only have been your choice (5th, octave, same notes) is kept as a choice
//  - an empty lane, and a project saved by v2.39.0 or later (it has harmonyChosen), show no note
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_split'; execSync(`node ${__dirname}/make-harmony-assets.js ${dir}`, { stdio: 'ignore' });
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 240)); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1200);
  await p.click('.mode-btn[data-mode="studio"]'); await p.waitForTimeout(500);
  await p.setInputFiles('#studio-beat-input', dir + '/beat.wav'); await p.waitForTimeout(2500);
  for (const [type, file] of [['main', 'lead.wav'], ['harmony', 'harm.wav']]) {
    await p.evaluate((t) => VLDAW.addLane(t), type); await p.waitForTimeout(200);
    await p.setInputFiles('#studio-import-input', dir + '/' + file);
    for (let i = 0; i < 25; i++) { if (await p.evaluate((t) => VLDAW.lanes.some((l) => l.type === t && l.clips.some((c) => c.buffer)), type)) break; await p.waitForTimeout(300); }
  }
  // a v2.38-style save: no harmonyChosen, "3rd above" (harmonyDegrees 2) on a lane that has a take
  const reopen = (mutate) => p.evaluate((src) => {
    const snap = VLDAW.api.snapshotProject();
    const fn = new Function('lane', 'snap', src); snap.lanes.forEach((l) => { if (l.type === 'harmony') fn(l, snap); });
    VLDAW.api.restoreProject(snap);
    const h = VLDAW.lanes.find((l) => l.type === 'harmony');
    return { chosen: h.harmonyChosen, deg: h.harmonyDegrees, legacy: h.legacyDegrees || null, effective: VLDAW.harmonyDegreesFor(h), note: !!document.querySelector('.lane-legacy-note'), noteText: (document.querySelector('.lane-legacy-note') || {}).textContent || '', status: (document.getElementById('tr-status') || {}).textContent || '' };
  }, mutate);

  let r = await reopen('delete lane.harmonyChosen; lane.harmonyDegrees = 2;');
  check('an old "3rd above" lane with your take opens as Auto, plays your take as sung', r.chosen === false && r.deg === null && r.effective === 0, JSON.stringify({ chosen: r.chosen, eff: r.effective }));
  check('and the lane says so, in plain words', r.note && /3rd above/.test(r.noteText) && /as you sang it/.test(r.noteText), r.noteText.slice(0, 120));
  check('and the status line says so too', /3rd above/.test(r.status) && /Draft opened/.test(r.status), r.status.slice(0, 140));
  check('the old setting is remembered on the lane for the one-tap switch back', r.legacy === 2);

  await p.click('.lane-legacy-btn[data-act="legacy-restore"]'); await p.waitForTimeout(200);
  r = await p.evaluate(() => { const h = VLDAW.lanes.find((l) => l.type === 'harmony'); return { chosen: h.harmonyChosen, deg: h.harmonyDegrees, legacy: h.legacyDegrees || null, effective: VLDAW.harmonyDegreesFor(h), note: !!document.querySelector('.lane-legacy-note'), sel: (document.querySelector('.lane-harmony-select[data-act="harmony"]') || {}).value }; });
  check('"Use 3rd above again" puts it back exactly as before (3rd above, a choice now)', r.chosen === true && r.deg === 2 && r.effective === 2 && r.sel === '2', JSON.stringify(r));
  check('and the note goes away', !r.note && r.legacy === null);

  r = await reopen('delete lane.harmonyChosen; lane.harmonyDegrees = 2;');
  await p.click('.lane-legacy-btn[data-act="legacy-keep"]'); await p.waitForTimeout(200);
  r = await p.evaluate(() => { const h = VLDAW.lanes.find((l) => l.type === 'harmony'); return { chosen: h.harmonyChosen, legacy: h.legacyDegrees || null, effective: VLDAW.harmonyDegreesFor(h), note: !!document.querySelector('.lane-legacy-note') }; });
  check('"Keep as sung" clears the note and leaves your take as you sang it', r.chosen === false && r.effective === 0 && !r.note && r.legacy === null);

  r = await reopen('delete lane.harmonyChosen; lane.harmonyDegrees = 2;');
  await p.selectOption('.lane-harmony-select[data-act="harmony"]', '4'); await p.waitForTimeout(200);
  r = await p.evaluate(() => { const h = VLDAW.lanes.find((l) => l.type === 'harmony'); return { chosen: h.harmonyChosen, deg: h.harmonyDegrees, note: !!document.querySelector('.lane-legacy-note') }; });
  check('choosing something in the menu also ends the note, and the choice is honoured', r.chosen === true && String(r.deg) === '4' && !r.note);

  for (const [label, mut, want] of [['5th above', 'delete lane.harmonyChosen; lane.harmonyDegrees = 4;', 4], ['octave above', 'delete lane.harmonyChosen; lane.harmonyDegrees = 7;', 7], ['same notes (0)', 'delete lane.harmonyChosen; lane.harmonyDegrees = 0;', 0]]) {
    r = await reopen(mut);
    check('an old "' + label + '" can only have been your choice: kept as a choice, no note', r.chosen === true && r.effective === want && !r.note, JSON.stringify({ chosen: r.chosen, eff: r.effective }));
  }
  r = await reopen('lane.harmonyChosen = false; lane.harmonyDegrees = null;');
  check('a project saved by v2.39.0 or later (Auto) shows no note', r.chosen === false && !r.note && r.legacy === null);
  r = await reopen('lane.harmonyChosen = true; lane.harmonyDegrees = 2;');
  check('a project saved by v2.39.0 or later (3rd above chosen) is untouched', r.chosen === true && r.effective === 2 && !r.note);
  // the note fits at phone width
  await p.setViewportSize({ width: 390, height: 800 });
  await reopen('delete lane.harmonyChosen; lane.harmonyDegrees = 2;'); await p.waitForTimeout(300);
  const fit = await p.evaluate(() => { const n = document.querySelector('.lane-legacy-note'); if (!n) return null; const r = n.getBoundingClientRect(), bt = [...n.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); return { w: r.width, right: r.right, vw: innerWidth, bh: Math.min.apply(null, bt.map((x) => x.height)), overflow: document.documentElement.scrollWidth > innerWidth + 1 }; });
  check('at phone width the note sits inside the screen and its buttons are easy to tap (≥ 32 px)', !!fit && fit.right <= fit.vw && fit.bh >= 32 && !fit.overflow, JSON.stringify(fit));
  r = await reopen('delete lane.harmonyChosen; lane.harmonyDegrees = 2; lane.clips = [];');
  check('an old empty "3rd above" lane is just Auto (it builds a 3rd) with no note', r.chosen === false && r.effective === 2 && !r.note);

  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? '\n' + bad + ' FAILED' : '\nall passed'); process.exit(bad ? 1 : 0);
})();
