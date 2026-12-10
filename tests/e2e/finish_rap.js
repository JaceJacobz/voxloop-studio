// v2.38.0: the Finish page on a take Autopilot reads as RAPPED (it leaves the pitch alone and snaps the timing). This is his take 1: sung, but read as rapped.
// The Finish page must let him do the opposite of Autopilot on both: tune it, and turn the timing off. SYNTHETIC audio: wiring, not taste.
//   node finish_rap.js   (server on :8080; SHOTS=/dir saves screenshots at 400 px)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process'); const fs = require('fs');
const dir = '/tmp/e2e_finish_rap'; execSync(`node ${__dirname}/make-assets.js rap_inSync ${dir}`);
const SHOTS = process.env.SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 400, height: 860 } }); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 200)); });
  const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
  await p.setInputFiles('#vocal-input', dir + '/vocal.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
  let answered = false, t0 = Date.now(), st;
  for (let i = 0; i < 2400; i++) {
    st = await p.evaluate(() => ({ s: VLAutopilot.state.state, key: !!document.querySelector('#ap-deck .apd-card:not(.is-out) .apd-keypick') }));
    if (st.key && !answered) { await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="guess"]').click()); answered = true; }
    await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const x = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="start"]'); if (x) x.click(); });
    if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break;
    if (Date.now() - t0 > 8 * 60 * 1000) break;
    await p.waitForTimeout(500);
  }
  await p.waitForTimeout(800);
  const fin = () => p.evaluate(() => { const S = VLState, F = VLFinish._F; const c = {}; document.querySelectorAll('#finish-page .fin-card').forEach(x => { c[x.dataset.ctl] = { on: x.querySelector('.fin-opt.is-on').dataset.stop, auto: x.querySelector('.fin-opt.is-auto').dataset.stop, note: x.querySelector('[data-note]').textContent, cost: x.querySelector('[data-cost]').textContent }; });
    return { open: VLFinish.isOpen, c, isBaseMix: S.mixBuffer === F.base.mix, isBasePrep: S.preparedVocal === F.base.prepared, isBaseTuned: S.tunedVocal === F.base.tuned, hasTuned: !!S.tunedVocal, hasPrep: !!S.preparedVocal, busy: F.busy, file: document.getElementById('fin-dl-file').textContent,
      tuneLines: (S.mixReport && S.mixReport.lines || []).filter(l => /tun/i.test(l)).join(' | ').slice(0, 200), sub: document.getElementById('fin-sub').textContent, delivery: VLAutopilot.state.base.delivery }; });
  const apply = async () => { await p.click('#fin-apply'); await p.waitForTimeout(500); await p.waitForFunction(() => !VLFinish._F.busy, null, { timeout: 9 * 60 * 1000 }); await p.waitForTimeout(300); };
  const pick = (ctl, stop) => p.click(`#finish-page .fin-opt[data-ctl="${ctl}"][data-stop="${stop}"]`);
  let f = await fin();
  console.log('  delivery read as: ' + f.delivery + '; Autopilot chose: ' + JSON.stringify(Object.fromEntries(Object.entries(f.c).map(([k, v]) => [k, v.on]))));
  check('Autopilot finished and the Finish page is up, no errors', st.s === 'done' && f.open && errs.length === 0, st.s + ' ' + errs.join(' | '));
  check('a rapped read: Autopilot left the pitch alone (Tuning Off is its choice) and snapped the timing (On)', f.c.tune.on === 'off' && f.c.tune.auto === 'off' && f.c.timing.on === 'on' && f.c.timing.auto === 'on', JSON.stringify({ t: f.c.tune, ti: f.c.timing.on }));
  check('the tuning note says why Autopilot left it', /Autopilot left your pitch alone/.test(f.c.tune.note), f.c.tune.note.slice(0, 160));
  check('the timing note says Autopilot turned it on', /Autopilot turned this on/.test(f.c.timing.note), f.c.timing.note.slice(0, 160));
  await shot('rap-01-ready');

  // turn the timing off, and tune it (Medium): the opposite of Autopilot on both
  await pick('timing', 'off'); await pick('tune', 'medium'); f = await fin();
  check('both show as changes from Autopilot\'s', f.c.timing.on === 'off' && f.c.tune.on === 'medium');
  await apply(); f = await fin();
  check('timing off: the clean-up ran again without the timing step (a different cleaned-up take or none)', !f.isBasePrep || !f.hasPrep, 'prep same=' + f.isBasePrep + ' has=' + f.hasPrep);
  check('tuning Medium: a tuned take exists now and is used in the mix (it was not before)', f.hasTuned && !f.isBaseTuned && !f.isBaseMix, f.tuneLines);
  check('the file says what changed', /timing-off-tune-medium/.test(f.file), f.file);
  await shot('rap-02-changed');
  // Return to default: untuned again, timing on again, exactly Autopilot's
  await p.click('#fin-undo'); await p.waitForTimeout(400); f = await fin();
  check('Return to default: untuned again and exactly Autopilot\'s', f.isBaseMix && f.isBasePrep && f.isBaseTuned && !f.hasTuned && f.c.tune.on === 'off' && f.c.timing.on === 'on');
  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('E2E CRASH', e); process.exit(2); });
