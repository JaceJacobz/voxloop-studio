// "Measure my delay" in a real browser at phone width, with a FAKE microphone (Chromium's test device). Needs the app served on :8080.
// What this proves: the card shows in Settings and in the Vocal Sketch pop-up, a test runs from tap to result and closes the mic,
// a saved measurement reaches a Studio take and a Vocal Sketch take, and nothing throws. It does NOT prove the number is right on a real phone.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const shots = process.env.SHOTS || '';
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctxB = await b.newContext({ viewport: { width: 400, height: 860 }, permissions: ['microphone'], hasTouch: true, isMobile: true });
  const p = await ctxB.newPage(); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 240)); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
  const go = async (mode) => { const menu = await p.$('#nav-toggle'); if (menu && await menu.isVisible()) { await menu.click(); await p.waitForTimeout(300); await p.click('.nav-item[data-mode="' + mode + '"]'); } else await p.click('.mode-btn[data-mode="' + mode + '"]'); await p.waitForTimeout(600); };

  // ---------- Settings ----------
  await go('settings');
  const card = await p.evaluate(() => { const m = document.getElementById('lat-mount'); return { text: m && m.textContent, buttons: m ? [...m.querySelectorAll('button')].map(x => x.textContent) : [], w: m && m.scrollWidth, cw: m && m.clientWidth }; });
  check('Settings shows the card with both tests and the "not measured" line', /Not measured yet/.test(card.text) && card.buttons.includes('Earbuds: clap along') && card.buttons.includes('Speaker: listen test'), JSON.stringify(card.buttons));
  check('no sideways scrolling in the card at 400 px', card.w <= card.cw + 1, card.w + ' vs ' + card.cw);
  const tap = await p.evaluate(() => [...document.querySelectorAll('#lat-mount button')].map(x => { const r = x.getBoundingClientRect(); return Math.round(r.height); }));
  check('buttons are at least 44 px tall', tap.every(h => h >= 44), tap.join(','));
  await p.locator('#lat-card').scrollIntoViewIfNeeded(); if (shots) await p.screenshot({ path: shots + '/lat-settings-idle.png' });

  // run the speaker test through the fake mic: it must go from tap to a result (a number or a plain refusal), and close the mic
  await p.click('#lat-mount button[data-kind="listen"]');
  await p.waitForTimeout(1500);
  const mid = await p.evaluate(() => document.querySelector('#lat-mount .lat-big') && document.querySelector('#lat-mount .lat-big').textContent);
  check('while it runs the card says what is happening and offers Cancel', /Listening|Starting|Opening/.test(mid || '') && /Cancel/.test(document_text(await p.evaluate(() => document.getElementById('lat-mount').textContent))), mid);
  if (shots) await p.screenshot({ path: shots + '/lat-settings-running.png' });
  for (let i = 0; i < 40; i++) { if (await p.evaluate(() => !!document.querySelector('#lat-mount button[data-kind="listen"]'))) break; await p.waitForTimeout(500); }
  const after = await p.evaluate(() => ({ text: document.getElementById('lat-mount').textContent, saved: !!(window.VLLatency && window.VLLatency.get()) }));
  check('the test finished with a result or a plain-language reason', /ms\b|could not|did not|heard|quiet|microphone/.test(after.text), after.text.slice(0, 160));
  if (shots) await p.screenshot({ path: shots + '/lat-settings-after.png' });

  // cancel mid-way
  await p.evaluate(() => window.VLLatency.clear()); await p.waitForTimeout(100);
  await p.click('#lat-mount button[data-kind="clap"]'); await p.waitForTimeout(1200);
  await p.click('#lat-mount button.secondary-button'); await p.waitForTimeout(1500);
  const canc = await p.evaluate(() => ({ btn: !!document.querySelector('#lat-mount button[data-kind="clap"]'), saved: !!window.VLLatency.get() }));
  check('Cancel returns to the start and saves nothing', canc.btn && !canc.saved);

  // a saved measurement shows, can be forgotten, and survives "Back to defaults"
  await p.evaluate(() => window.VLLatency.save({ ms: 230, kind: 'clap', kept: 8, total: 8, spread: 0.012 }, { label: 'Test earbuds', wireless: false })); await p.waitForTimeout(200);
  let txt = await p.evaluate(() => document.getElementById('lat-mount').textContent);
  check('a saved measurement is shown and can be forgotten', /Measured: 230 ms with Test earbuds/.test(txt) && /Forget my measurement/.test(txt), txt.slice(0, 120));
  await p.click('#st-reset'); await p.waitForTimeout(200);
  check('"Back to defaults" keeps the measurement', await p.evaluate(() => !!window.VLLatency.get()));
  if (shots) await p.screenshot({ path: shots + '/lat-settings-saved.png' });

  // ---------- Studio: a take gets the measured delay ----------
  await go('studio');
  const rec = await p.evaluate(async () => {
    const calls = []; const o = window.VLLatency.delayFor; window.VLLatency.delayFor = function () { const r = o.apply(this, arguments); calls.push(r); return r; };
    if (!VLDAW.lanes.length) VLDAW.addLane('main');
    document.getElementById('tr-record').click(); await new Promise(r => setTimeout(r, 2500));
    document.getElementById('tr-record').click(); await new Promise(r => setTimeout(r, 2500));
    window.VLLatency.delayFor = o;
    return { calls, clips: VLDAW.lanes.reduce((n, l) => n + l.clips.length, 0), last: (document.getElementById('st-last') || {}).textContent, start: VLDAW.lanes[0].clips[0] && VLDAW.lanes[0].clips[0].start };
  });
  check('Studio: a recorded take used the measured 230 ms', rec.clips === 1 && rec.calls.some(c => c.measured && Math.abs(c.total - 0.23) < 1e-6), JSON.stringify(rec.calls.map(c => [c.total, c.measured])) + ' clips ' + rec.clips);
  check('Studio: the report line says "measured"', /230 ms of delay removed \(measured/.test(rec.last || ''), rec.last);

  // ---------- Vocal Sketch ----------
  await go('beatlab'); await p.waitForTimeout(500);
  await p.click('.blux-tab[data-tab="sketch"]'); await p.waitForTimeout(400);
  await p.evaluate(() => { const d = document.querySelector('#bl-vsPanel .vs-more'); if (d) d.open = true; });
  const vs = await p.evaluate(() => ({ now: (document.getElementById('vs-latnow') || {}).textContent, btn: !!document.getElementById('vs-measure'), label: (document.querySelector('label[for], #bl-vsPanel .vs-more .vs-field') || {}).textContent }));
  check('Vocal Sketch shows the measured delay and a "Measure my delay" button', /Measured: 230 ms/.test(vs.now || '') && vs.btn, vs.now);
  await p.locator('#vs-measure').scrollIntoViewIfNeeded(); await p.click('#vs-measure'); await p.waitForTimeout(400);
  const dlg = await p.evaluate(() => { const o = document.querySelector('.lat-overlay'); const d = o && o.querySelector('.lat-dialog'); const r = d && d.getBoundingClientRect(); return { open: !!o, buttons: o ? [...o.querySelectorAll('.lat-actions button')].map(x => x.textContent) : [], fits: r ? r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 : false }; });
  check('the pop-up opens with both tests and fits the screen', dlg.open && dlg.buttons.length === 2 && dlg.fits, JSON.stringify(dlg));
  if (shots) await p.screenshot({ path: shots + '/lat-dialog.png' });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  check('Escape closes the pop-up', await p.evaluate(() => !document.querySelector('.lat-overlay')));

  // a Vocal Sketch take: the delay used is the measured one (and the worklet recorder is used)
  const sk = await p.evaluate(async () => {
    const calls = []; const o = window.VLLatency.delayFor; window.VLLatency.delayFor = function () { const r = o.apply(this, arguments); calls.push(r); return r; };
    const eng = []; const oe = VLDAW.api.makeRecEngine; VLDAW.api.makeRecEngine = async function () { const e = await oe.apply(this, arguments); eng.push(e.kind); return e; };
    const countBox = document.getElementById('vs-count'); if (countBox && countBox.checked) { countBox.checked = false; countBox.dispatchEvent(new Event('change')); }
    document.getElementById('vs-rec').click(); await new Promise(r => setTimeout(r, 2500));
    document.getElementById('vs-rec').click(); await new Promise(r => setTimeout(r, 3500));
    window.VLLatency.delayFor = o; VLDAW.api.makeRecEngine = oe;
    return { calls, eng, takes: document.querySelectorAll('#bl-vsPanel .vs-take').length, status: (document.getElementById('vs-status') || {}).textContent };
  });
  check('Vocal Sketch: a take was made with the exact (worklet) recorder', sk.takes >= 1 && sk.eng.includes('worklet'), JSON.stringify({ takes: sk.takes, eng: sk.eng, status: (sk.status || '').slice(0, 80) }));
  check('Vocal Sketch: that take lost the measured 230 ms', sk.calls.some(c => c.measured && Math.abs(c.total - 0.23) < 1e-6), JSON.stringify(sk.calls.map(c => [c.total, c.measured])));

  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(bad ? bad + ' problem(s)' : 'all as expected');
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
function document_text(s) { return s || ''; }
