// v2.37.1: a low (baritone) voice through the real app, Autopilot start to finish, then the Voice depth picker under the finished mix.
// SYNTHETIC audio: this checks the wiring, not how any singer sounds.
//   node lowvoice.js   (server on :8080)
// First mix: heard as a baritone; low cut under the lowest note; the "low voice" line; NO voice-depth change by itself; the old pre-mix select is gone;
//   the picker is there with its four choices and "As mixed" is the one in use.
// Picker: "Deeper" mixes it again (resonances down 1.5 semitones, different audio, file name says "deeper"); "As mixed" switches straight back to the
//   very same first mix (no new render, plain file name); the picker keeps working after a second choice ("Much deeper"), and a new full mix starts over.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_lowvoice'; execSync(`node ${__dirname}/make-assets.js sung_baritone ${dir}`);
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text()); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
  const oldSelect = await p.evaluate(() => !!document.getElementById('mix-depth'));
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
  const summary = await p.evaluate(() => VLAutopilot.state.summary.map(s => s.text));
  // (the old final card is gone: Autopilot ends on the Finish page)
  for (let i = 0; i < 40; i++) { const gone = await p.evaluate(() => { const d = document.getElementById('ap-deck'); const x = d && !d.hidden && d.querySelector('.apd-card.is-in [data-id="mix"]'); if (x) { x.click(); return false; } return !d || d.hidden; }); if (gone) break; await p.waitForTimeout(250); }
  // v2.38.0: Autopilot now ends on the Finish page; the picker under the mix is reached through "My steps"
  await p.evaluate(() => { if (window.VLFinish && VLFinish.isOpen) VLFinish.close(true); }); await p.waitForTimeout(600);
  const has = (re) => summary.some(t => re.test(t));
  check('first mix finished with no page errors', st.s === 'done' && errs.length === 0, st.s + ' ' + errs.join(' | '));
  check('the old pre-mix Voice depth select is gone', !oldSelect);
  check('heard as a baritone', has(/Heard: .*baritone/), (summary.find(t => /^Heard:/.test(t)) || '').slice(0, 90));
  check('the low cut sits under the lowest note (below 90 Hz for a 125 Hz voice)', summary.some(t => { const m = t.match(/Cleaned rumble below (\d+) Hz/); return m && +m[1] < 90; }), (summary.find(t => /Cleaned rumble/.test(t)) || 'no rumble line'));
  check('the "low voice kept its body" line is there', has(/Low voice: kept its body/));
  check('the first mix does not change the voice depth by itself', !has(/Voice depth: you asked/) && !has(/resonances were moved down/));
  check('a low voice is told where the Voice depth choice is', has(/Your voice is low\. If it sounds light or thin to you, try Voice depth under your mix/));
  check('no octave-up ghost layer on the low voice (or Resonance left off)', !has(/a ghost harmony an octave up/), (summary.find(t => /Resonance/.test(t)) || '').slice(0, 140));

  const ui = () => p.evaluate(() => {
    const pick = document.getElementById('mix-depth-pick'), dl = document.getElementById('mix-download');
    return { shown: pick && !pick.classList.contains('hidden'), btns: pick ? [...pick.querySelectorAll('button[data-depth]')].map(x => x.dataset.depth + (x.classList.contains('is-active') ? '*' : '') + (x.disabled ? '!' : '')) : null,
      file: dl && dl.getAttribute('download'), dlText: dl && dl.textContent.trim(), status: (document.getElementById('mix-depth-status') || {}).textContent, state: VLMixDepth.state(),
      buf: window.__ref === undefined ? null : (VLState.mixBuffer === window.__ref), len: VLState.mixBuffer && VLState.mixBuffer.length };
  });
  await p.evaluate(() => { window.__ref = VLState.mixBuffer; window.__refSum = (() => { const d = VLState.mixBuffer.getChannelData(0); let s = 0; for (let i = 0; i < d.length; i += 97) s += d[i] * d[i]; return s; })(); });
  let u = await ui();
  check('the picker shows under the finished mix with its four choices, "As mixed" in use', u.shown && u.btns.join(',') === 'off*,touch,little,much', JSON.stringify(u.btns));
  check('the download is the plain name for the first mix', /voxloop-master-\d+bit\.wav$/.test(u.file) && !/deeper/.test(u.file), u.file);

  // Deeper: mixed again
  const t1 = Date.now();
  await p.click('#mix-depth-pick button[data-depth="little"]');
  await p.waitForTimeout(400);
  const busy = await ui();
  check('while it mixes, the choices are locked and it says what is happening', busy.btns.every(x => x.endsWith('!') || x.includes('!')) && /Mixing the .Deeper. version/.test(busy.status || ''), JSON.stringify(busy.btns) + ' ' + busy.status);
  await p.waitForFunction(() => !VLMixDepth.state().busy && VLMixDepth.state().current === 'little', null, { timeout: 8 * 60 * 1000 });
  u = await ui();
  const lines = await p.evaluate(() => (VLState.mixReport && VLState.mixReport.lines || []).filter(l => /Voice depth/.test(l)));
  const diff = await p.evaluate(() => { const a = window.__ref.getChannelData(0), c = VLState.mixBuffer.getChannelData(0); let d = 0, n = 0; for (let i = 0; i < Math.min(a.length, c.length); i += 97) { d += (a[i] - c[i]) ** 2; n++; } return { sameLen: window.__ref.length === VLState.mixBuffer.length, rel: Math.sqrt(d / n) / Math.sqrt(window.__refSum / n) }; });
  check('Deeper: the picker marks it, the file name says deeper, the old mix is kept', u.btns.join(',') === 'off,touch,little*,much' && /deeper/.test(u.file) && u.state.made.join(',') === 'off,little', u.btns.join(',') + ' ' + u.file);
  check('Deeper: the mix is a different sound of the same length', diff.sameLen && diff.rel > 0.02, JSON.stringify(diff));
  check('Deeper: the report says the resonances moved down 1.5 semitones, pitch unchanged', lines.some(l => /you asked for deeper, so the resonances were moved down 1\.5 semitones, with the pitch unchanged/.test(l)), JSON.stringify(lines));
  check('Deeper: the player plays it', await p.evaluate(() => /^blob:/.test(document.getElementById('mix-audio-player').src)));

  // back to As mixed: instant, the very same first mix
  const t2 = Date.now();
  await p.click('#mix-depth-pick button[data-depth="off"]');
  await p.waitForFunction(() => VLMixDepth.state().current === 'off', null, { timeout: 20000 });
  await p.waitForTimeout(300);
  u = await ui();
  check('As mixed: switches straight back (no new render) to the very same first mix', u.buf === true && Date.now() - t2 < 15000, 'same=' + u.buf + ' ' + (Date.now() - t2) + ' ms');
  check('As mixed: plain file name again', !/deeper/.test(u.file) && u.btns.join(',') === 'off*,touch,little,much', u.file + ' ' + u.btns.join(','));

  // a second choice keeps working
  await p.click('#mix-depth-pick button[data-depth="much"]');
  await p.waitForFunction(() => !VLMixDepth.state().busy && VLMixDepth.state().current === 'much', null, { timeout: 8 * 60 * 1000 });
  u = await ui();
  const l2 = await p.evaluate(() => (VLState.mixReport.lines || []).filter(l => /Voice depth/.test(l)));
  check('Much deeper: made (2.5 semitones) and named', /much-deeper/.test(u.file) && l2.some(l => /much deeper, so the resonances were moved down 2\.5 semitones/.test(l)), u.file + ' ' + JSON.stringify(l2));
  check('at most the first mix and two others are kept', u.state.made.length <= 3 && u.state.made.includes('off'), u.state.made.join(','));

  // a new full mix starts over
  await p.evaluate(() => document.getElementById('automix-button').click());
  await p.waitForFunction(() => /complete|failed|error/i.test(document.getElementById('automix-status').textContent) && !document.getElementById('automix-button').disabled && VLMixDepth.state().current === 'off' && VLMixDepth.state().made.length === 1, null, { timeout: 8 * 60 * 1000 });
  u = await ui();
  check('mixing again starts over: only "As mixed", plain file name', u.state.made.join(',') === 'off' && !/deeper/.test(u.file) && u.btns[0] === 'off*', JSON.stringify(u.state) + ' ' + u.file);
  check('no page errors from the picker', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})();
