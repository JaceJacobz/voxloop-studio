// v2.33.0: the key check after the master, through a full Autopilot run (Pipeline): the voice that is IN the song is listened to against the beat's
// key, in the real tuner worker, and the numbers and the words land in the mix report. Needs the app served on :8080.
//   node keylisten.js            normal run (the beat's key as detected)
//   WRONG=1 node keylisten.js    the beat's key set by hand to D major while the song is in A minor (the check must name D major and still run)
// The vocal is SYNTHETIC (a loose singer): this checks the wiring, not how real singers read.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_keylisten'; execSync(`node ${__dirname}/make-assets.js sung_inSync ${dir}`);
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text()); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
  await p.setInputFiles('#vocal-input', dir + '/vocal.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
  for (let i = 0; i < 1500; i++) {
    if (process.env.WRONG) await p.evaluate(() => { if (!window.__swapped && VLState.beatKey && VLState.beatKey.key && window.VLKeyFits) { window.__swapped = true; window.VLKeyFits.swapTo({ key: 'D', scale: 'Major' }); } });
    const st = await p.evaluate(() => ({ s: VLAutopilot.state.state }));
    await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const b = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="start"]'); if (b) b.click(); });
    if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break; await p.waitForTimeout(400);
  }
  const r = await p.evaluate(() => { const m = VLState.mixReport; return m ? { lines: m.lines || [], kl: m.keyListen || null } : null; });
  check('the run produced a mix report', !!r);
  const keyLines = r ? r.lines.filter(l => /^Key check|^As recorded/.test(l)) : [];
  check('the report has a key-check line', keyLines.length >= 1, keyLines[0] ? keyLines[0].slice(0, 120) : '');
  check('the key-check line comes after the listen pass', r && r.lines.findIndex(l => /^Key check/.test(l)) > r.lines.findIndex(l => /^Listen pass|^Listened again/.test(l)));
  check('the verdict and the numbers are kept in the mix report', r && r.kl && r.kl.status && r.kl.numbers && r.kl.numbers.tuned === true, JSON.stringify(r && r.kl && r.kl.status));
  if (process.env.WRONG) check('it names the key that was set by hand (D major)', r && r.kl && r.kl.numbers && r.kl.numbers.key === 'D major', r && r.kl && r.kl.numbers && r.kl.numbers.key);
  else check('the voice reads in key (tuned) and the numbers are real', r && r.kl && r.kl.status === 'in-key' && r.kl.numbers.inKeyPct >= 95 && r.kl.numbers.notes >= 8, r && r.kl && r.kl.numbers && r.kl.numbers.inKeyPct.toFixed(1) + '%');
  check('the as-recorded fit from the Tune step reached the check', r && r.kl && r.kl.numbers && r.kl.numbers.rawSelectedPct != null && r.kl.numbers.rawBestPct != null);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})();
