// Same material as producer.js, but through "Send mix to Pipeline": VLStudioAutopilot.runNow() listens to the whole song,
// cuts the lead into the hum and the verse, produces every piece, and gives the harmony lane its level. Needs the app served on :8080.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_producer'; execSync(`node ${__dirname}/mkprod.js ${dir}`);
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 240)); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1200);
  const menu = await p.$('#nav-toggle');
  if (menu && await menu.isVisible()) { await menu.click(); await p.waitForTimeout(300); await p.click('.nav-item[data-mode="studio"]'); } else await p.click('.mode-btn[data-mode="studio"]');
  await p.waitForTimeout(500);
  await p.setInputFiles('#studio-beat-input', dir + '/beat.wav'); await p.waitForTimeout(2500);
  await p.setInputFiles('#studio-import-input', [dir + '/vocal.wav', dir + '/harm.wav']);
  for (let i = 0; i < 30; i++) { if (await p.evaluate(() => VLDAW.lanes.filter((l) => l.clips.some((c) => c.buffer)).length >= 2)) break; await p.waitForTimeout(500); }
  await p.evaluate(() => { VLDAW.lanes[0].type = 'main'; VLDAW.lanes[1].type = 'harmony'; window.VLStudioKnownBeat = { buffer: VLDAW.beat.buffer, bpm: 100, key: 'A minor' }; });
  const t0 = Date.now();
  const ran = await p.evaluate(async () => { try { return await VLStudioAutopilot.runNow(); } catch (e) { return 'ERR ' + e.message; } });
  console.log('runNow ->', ran, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  const st = await p.evaluate(() => VLDAW.lanes.map((l) => ({ t: l.type, rel: l.autoRelDb, clips: l.clips.map((c) => ({ s: +c.start.toFixed(1), hum: !!c.humPart, log: (c.fxLog || []).map((x) => (x.text || String(x)).slice(0, 50)) })) })));
  console.log(JSON.stringify(st));
  check('Autopilot ran', ran === true);
  check('the lead is a hum clip and a verse clip', st[0].clips.length === 2 && st[0].clips[0].hum && !st[0].clips[1].hum);
  check('every piece was produced', st[0].clips.every((c) => c.log.length) && st[1].clips.every((c) => c.log.length));
  check('the harmony lane has the brain\'s level', st[1].rel != null && st[1].rel < 0);
  // a second "Send to Pipeline" must not produce anything again
  const again = await p.evaluate(async () => { const n = VLDAW.lanes.flatMap((l) => l.clips.map((c) => (c.fxLog || []).length)); const r = await VLStudioAutopilot.runNow(); return { r, n, n2: VLDAW.lanes.flatMap((l) => l.clips.map((c) => (c.fxLog || []).length)), clips: VLDAW.lanes[0].clips.length }; });
  check('a second pass leaves produced clips alone', again.r === false && JSON.stringify(again.n) === JSON.stringify(again.n2) && again.clips === 2, JSON.stringify(again));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(bad ? bad + ' problem(s)' : 'all as expected');
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
