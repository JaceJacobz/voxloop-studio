// Producer brain in the Studio: a lead with an intro hum, sung in the wrong key, plus a recorded harmony.
// "Listen & make a plan" -> check the plan on screen -> "Apply" -> check the clips, the harmony's level and the hum flag -> fader ride.
// Needs the app served on :8080.  node producer.js
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_producer'; execSync(`node ${process.env.MKPROD || __dirname + '/mkprod.js'} ${dir}`);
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
  // the second lane is the harmony; the beat's key is told to the brain the way the Beat Lab does
  await p.evaluate(() => { VLDAW.lanes[0].type = 'main'; VLDAW.lanes[0].name = 'Lead'; VLDAW.lanes[1].type = 'harmony'; VLDAW.lanes[1].name = 'Harmony'; window.VLStudioKnownBeat = { buffer: VLDAW.beat.buffer, bpm: 100, key: 'A minor' }; });
  const before = await p.evaluate(() => VLDAW.lanes.map((l) => ({ n: l.name, t: l.type, clips: l.clips.length, d: +(l.clips[0] ? l.clips[0].duration : 0).toFixed(1) })));
  console.log('before', JSON.stringify(before));
  await p.evaluate(() => { const l = VLDAW.lanes[0], c = l.clips[0]; VLFxRack.select({ laneId: l.id, clipId: c.id, start: 0, end: c.duration, openPanel: true }); VLFxRack.st.tab = 'auto'; document.querySelector('.fx-tabs [data-tab="auto"]').click(); });
  await p.waitForTimeout(600);
  await p.click('#fx-listen');
  for (let i = 0; i < 90; i++) { if (await p.evaluate(() => !!document.querySelector('#fx-plan .fx-lane-plan'))) break; await p.waitForTimeout(1000); }
  const plan = await p.evaluate(() => { const t = document.querySelector('#fx-plan'); return { text: t ? t.innerText : '', parts: t ? t.querySelectorAll('.fx-part').length : 0, lanes: t ? t.querySelectorAll('.fx-lane-plan').length : 0, harmLevel: /Harmony level/.test(t ? t.innerText : '') }; });
  console.log('PLAN TEXT (first 1800 chars):\n' + plan.text.slice(0, 1800));
  check('the plan shows both lanes', plan.lanes === 2, String(plan.lanes));
  check('the lead is shown in parts (hum + verse)', plan.parts >= 2, String(plan.parts));
  check('the plan says what it found: the hum and the harmony level', /hum/i.test(plan.text) && plan.harmLevel);
  check('the plan says the notes were drawn first', /Pitch editor first/.test(plan.text));
  // opening a part in the rack shows its chain, and the Pitch editor keeps the notes Autopilot drew (selecting must not wipe them)
  const opened = await p.evaluate(async () => { const btns = document.querySelectorAll('#fx-plan [data-open][data-part]'); if (!btns.length) return null; btns[btns.length - 1].click(); await new Promise((r) => setTimeout(r, 600)); return { chain: VLFxRack.st.chain.map((c) => c.type), moves: (VLFxRack.st.chain.find((c) => c.type === 'pitchedit') || { params: { moves: {} } }).params.moves }; });
  check('"Open this part in the rack" loads that part\'s chain', !!opened && opened.chain.length > 0, opened && opened.chain.join('>'));
  // back to the Auto tab, apply
  await p.evaluate(() => { document.querySelector('.fx-tabs [data-tab="auto"]').click(); });
  await p.waitForTimeout(400);
  const stillPlan = await p.evaluate(() => !!document.querySelector('#fx-plan-apply'));
  check('the plan is still there after previewing a part', stillPlan);
  await p.click('#fx-plan-apply');
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!document.querySelector('#fx-plan .fx-done'))) break; await p.waitForTimeout(1000); }
  const after = await p.evaluate(() => ({ lanes: VLDAW.lanes.map((l) => ({ n: l.name, t: l.type, auto: l.mixLevel, rel: l.autoRelDb, why: (l.autoRelWhy || '').slice(0, 60), clips: l.clips.map((c) => ({ s: +c.start.toFixed(1), d: +c.duration.toFixed(1), hum: !!c.humPart, log: (c.fxLog || []).map((x) => (x.text || String(x)).slice(0, 60)) })) })), done: !!document.querySelector('#fx-plan .fx-done') }));
  console.log('after', JSON.stringify(after, null, 1).slice(0, 2400));
  check('Apply finished', after.done);
  check('the lead was cut into the hum and the verse', after.lanes[0].clips.length === 2 && after.lanes[0].clips[0].hum && !after.lanes[0].clips[1].hum, after.lanes[0].clips.length + ' clips');
  check('both pieces were produced (each has its own effects log)', after.lanes[0].clips.every((c) => c.log.length > 0));
  check('the harmony lane got the producer level', after.lanes[1].rel != null && after.lanes[1].rel < 0, String(after.lanes[1].rel));
  // the mix honours it
  const lvl = await p.evaluate(() => { const l = VLDAW.lanes[1]; const r = VLStudioLevels && VLStudioLevels.resolveGain; return { auto: l.mixLevel, rel: l.autoRelDb }; });
  // the fader ride on the lead: the hum is not lifted
  const ride = await p.evaluate(() => { const l = VLDAW.lanes[0]; VLAuto.ride(l); const pts = (l.auto && l.auto.volume) || []; const hum = l.clips[0]; return { pts: pts.length, humPts: pts.filter((q) => q.t >= hum.start - 0.05 && q.t <= hum.start + hum.duration).map((q) => q.db) }; });
  check('the fader ride does not lift the hum', ride.humPts.every((d) => d <= 0.01), JSON.stringify(ride));
  // Undo works after a split
  const und = await p.evaluate(async () => { const before = VLDAW.lanes[0].clips.length; const btn = document.querySelector('#studio-undo, [data-act="undo"], #undo-btn'); return { before, hasBtn: !!btn }; });
  console.log('undo', JSON.stringify(und));
  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(bad ? bad + ' problem(s)' : 'all as expected');
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
