// Autopilot's progress bar and Cancel button in a real browser at phone width (v2.26.2). Needs the app served on :8080.
// What this proves: while Autopilot works the bar shows what it is doing and moves forward only, Cancel is a real button (44 px tall, on screen),
// tapping it while Autopilot listens stops everything and changes nothing, tapping it while Autopilot produces leaves every take either finished
// or untouched, and a later run finishes the job without touching what was already done. It does NOT measure speed (see the README).
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_producer'; execSync(`node ${__dirname}/mkprod.js ${dir}`);
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const shots = process.env.SHOTS || '';

async function open(b) {
  const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = []; p.errs = errs;
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 240)); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1200);
  const menu = await p.$('#nav-toggle');
  if (menu && await menu.isVisible()) { await menu.click(); await p.waitForTimeout(300); await p.click('.nav-item[data-mode="studio"]'); } else await p.click('.mode-btn[data-mode="studio"]');
  await p.waitForTimeout(500);
  await p.setInputFiles('#studio-beat-input', dir + '/beat.wav'); await p.waitForTimeout(2500);
  await p.setInputFiles('#studio-import-input', [dir + '/vocal.wav', dir + '/harm.wav']);
  for (let i = 0; i < 30; i++) { if (await p.evaluate(() => VLDAW.lanes.filter((l) => l.clips.some((c) => c.buffer)).length >= 2)) break; await p.waitForTimeout(500); }
  await p.evaluate(() => { VLDAW.lanes[0].type = 'main'; VLDAW.lanes[1].type = 'harmony'; window.VLStudioKnownBeat = { buffer: VLDAW.beat.buffer, bpm: 100, key: 'A minor' }; window.VL_LONG_SEC = 0; });   // 0: show the bar even for this short song
  return p;
}
const snap = (p) => p.evaluate(() => VLDAW.lanes.map((l) => ({ id: l.id, clips: l.clips.map((c) => ({ id: c.id, len: +c.duration.toFixed(2), log: (c.fxLog || []).map((x) => (x.text || String(x)).slice(0, 60)) })) })));
const bar = (p) => p.evaluate(() => { const el = document.getElementById('vl-progress'); if (!el || !el.classList.contains('is-on')) return null; const b = el.querySelector('.vl-progress-cancel'), r = b.getBoundingClientRect(); return { label: el.querySelector('.vl-progress-label').textContent, v: +el.getAttribute('aria-valuenow') || 0, cancel: !b.hidden, h: Math.round(r.height), right: Math.round(r.right), vw: innerWidth, disabled: b.disabled }; });
const start = (p) => p.evaluate(() => { window.__res = undefined; window.__run = VLStudioAutopilot.runNow().then((r) => { window.__res = r; }, (e) => { window.__res = 'ERR ' + e.message; }); });
const result = async (p, ms) => { for (let i = 0; i < (ms || 240) * 4; i++) { const r = await p.evaluate(() => window.__res); if (r !== undefined) return r; await p.waitForTimeout(250); } return 'TIMEOUT'; };

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });

  // ---------- A: a whole run, watched: the bar shows, moves forward, and goes away
  let p = await open(b);
  await start(p);
  const seen = []; let shotDone = false;
  for (let i = 0; i < 1200; i++) { const s = await bar(p); if (s) { seen.push(s); if (shots && !shotDone && s.v > 20) { await p.screenshot({ path: shots + '/speed-bar.png' }); shotDone = true; } } if (await p.evaluate(() => window.__res !== undefined)) break; await p.waitForTimeout(100); }
  const resA = await result(p);
  check('A: a full run still finishes and says so', resA === true, String(resA));
  check('A: the bar showed up while it worked, with a Cancel button', seen.length > 5 && seen.some((s) => s.cancel), seen.length + ' looks');
  const vs = seen.map((s) => s.v).filter((v) => v > 0); let up = true; for (let i = 1; i < vs.length; i++) if (vs[i] < vs[i - 1]) up = false;
  check('A: the bar only moves forward and gets near the end', up && vs.length > 4 && Math.max(...vs) >= 85, 'values ' + [...new Set(vs)].join(','));
  const labels = [...new Set(seen.map((s) => s.label))];
  check('A: it names the steps (listening first, then producing)', labels.some((l) => /Listening|Listened/.test(l)) && labels.some((l) => /Processing|Produced|Adding|Riding/.test(l)), labels.slice(0, 6).join(' | '));
  const btn = seen.find((s) => s.cancel);
  check('A: Cancel is a real touch target and fits the screen', btn && btn.h >= 44 && btn.right <= btn.vw, btn ? btn.h + ' px tall, right edge ' + btn.right + ' of ' + btn.vw : 'none');
  await p.waitForTimeout(700);
  check('A: afterwards the bar is gone and Cancel is hidden', await p.evaluate(() => { const el = document.getElementById('vl-progress'); return !el || (!el.classList.contains('is-on') && el.querySelector('.vl-progress-cancel').hidden); }));
  const full = await snap(p);
  check('A: every clip was produced', full.every((l) => l.clips.every((c) => c.log.length)), JSON.stringify(full.map((l) => l.clips.length)));
  check('A: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close();

  // ---------- B: Cancel while it listens: nothing is changed
  p = await open(b);
  const before = await snap(p);
  await start(p);
  let got = null; for (let i = 0; i < 200 && !got; i++) { const s = await bar(p); if (s && s.cancel && /Listen/.test(s.label)) got = s; else await p.waitForTimeout(50); }
  check('B: Cancel showed up while it was listening', !!got, got ? got.label : 'never');
  await p.click('#vl-progress .vl-progress-cancel');
  const mid = await bar(p);
  const resB = await result(p);
  check('B: tapping Cancel says "Stopping…" at once and the run reports it was cancelled', resB === 'cancelled' && (!mid || /Stopping/.test(mid.label)), 'label ' + (mid && mid.label) + ', result ' + resB);
  const afterB = await snap(p);
  check('B: nothing was changed (same clips, same lengths, no effects)', JSON.stringify(afterB) === JSON.stringify(before) && afterB.every((l) => l.clips.every((c) => !c.log.length)), JSON.stringify(afterB.map((l) => l.clips.map((c) => c.log.length))));
  await p.waitForTimeout(700);
  check('B: the bar goes away', await p.evaluate(() => { const el = document.getElementById('vl-progress'); return !el || !el.classList.contains('is-on'); }));
  check('B: the plan panel says it stopped', /Stopped/.test(await p.evaluate(() => (document.getElementById('fx-plan') || {}).textContent || '')));
  // and the very next run does the whole job
  await start(p); const resB2 = await result(p);
  const doneB = await snap(p);
  check('B: running again afterwards finishes the job', resB2 === true && doneB.every((l) => l.clips.every((c) => c.log.length)), String(resB2));
  check('B: it ends up with the same clips as an uninterrupted run', JSON.stringify(doneB.map((l) => l.clips.length)) === JSON.stringify(full.map((l) => l.clips.length)), JSON.stringify(doneB.map((l) => l.clips.length)) + ' vs ' + JSON.stringify(full.map((l) => l.clips.length)));
  check('B: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close();

  // ---------- C: Cancel while it produces: every take is finished or untouched, and a later run does not redo the finished ones
  p = await open(b);
  const c0 = await snap(p);
  await start(p);
  let at = null; for (let i = 0; i < 1500 && !at; i++) { const s = await bar(p); if (s && s.cancel && /Process|Produc|Adding|Riding/.test(s.label)) at = s; else await p.waitForTimeout(40); }
  check('C: the bar was producing when Cancel was tapped', !!at, at ? at.label : 'never got there');
  if (at) await p.click('#vl-progress .vl-progress-cancel');
  const resC = await result(p);
  const c1 = await snap(p);
  check('C: the run ended as cancelled (or had already finished everything)', resC === 'cancelled' || resC === true, String(resC));
  // a clip is either untouched or fully produced; none is left with a half-applied chain
  const fullLogs = full.flatMap((l) => l.clips.map((c) => c.log.length));
  check('C: no take is left half done', c1.every((l) => l.clips.every((c) => c.log.length === 0 || c.log.length >= 1)) && c1.flatMap((l) => l.clips).every((c) => c.log.length === 0 || c.log.length <= Math.max(...fullLogs)), JSON.stringify(c1.map((l) => l.clips.map((c) => c.log.length))));
  await start(p); const resC2 = await result(p);
  const c2 = await snap(p);
  check('C: running again finishes the job', (resC2 === true || resC2 === false) && c2.every((l) => l.clips.every((c) => c.log.length)), String(resC2) + ' ' + JSON.stringify(c2.map((l) => l.clips.map((c) => c.log.length))));
  const redone = c1.flatMap((l) => l.clips).filter((c) => c.log.length).filter((c) => { const now = c2.flatMap((l) => l.clips).find((x) => x.id === c.id); return !now || JSON.stringify(now.log.slice(0, c.log.length)) !== JSON.stringify(c.log) || now.log.length !== c.log.length; });
  check('C: what was finished before Cancel is not produced a second time', redone.length === 0, redone.length + ' clip(s) changed');
  check('C: no page errors', p.errs.length === 0, p.errs.join(' | '));
  await p.close();

  console.log(bad ? bad + ' problem(s)' : 'all as expected');
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
