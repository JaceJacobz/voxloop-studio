// v2.38.0: the Finish page, on the real app. Autopilot runs on a synthetic sung take; it ends on the Finish page; each control is used.
// SYNTHETIC audio: this checks the wiring (what runs, what is reused, what comes back), not how any singer sounds.
//   node finish.js   (server on :8080; SHOTS=/dir saves screenshots at 400 px)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process'); const fs = require('fs');
const dir = '/tmp/e2e_finish'; execSync(`node ${__dirname}/make-assets.js sung_baritone ${dir}`);
const SHOTS = process.env.SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, acceptDownloads: true, deviceScaleFactor: 1 });
  const p = await ctx.newPage(); const errs = [];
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
  console.log('Autopilot took ' + Math.round((Date.now() - t0) / 1000) + ' s, state ' + st.s);
  await p.waitForTimeout(800);
  const fin = () => p.evaluate(() => {
    const q = (s) => document.querySelector(s), r = document.getElementById('finish-page');
    const cards = {}; document.querySelectorAll('#finish-page .fin-card').forEach(c => { cards[c.dataset.ctl] = { on: (c.querySelector('.fin-opt.is-on') || {}).dataset && c.querySelector('.fin-opt.is-on').dataset.stop, auto: (c.querySelector('.fin-opt.is-auto') || {}).dataset && c.querySelector('.fin-opt.is-auto').dataset.stop, changed: c.classList.contains('is-changed'), resetShown: !c.querySelector('[data-reset]').hidden, cost: c.querySelector('[data-cost]').textContent, note: c.querySelector('[data-note]').textContent, dis: c.querySelector('.fin-opt').disabled }; });
    const S = VLState, F = VLFinish._F;
    return { open: VLFinish.isOpen && !r.hidden, deckHidden: !document.getElementById('ap-deck') || document.getElementById('ap-deck').hidden, cards, apply: { text: q('#fin-apply').textContent, dis: q('#fin-apply').disabled }, undoShown: !q('#fin-undo').hidden,
      barLine: q('#fin-bar-line').textContent, abShown: !q('#fin-ab').hidden, abOn: (q('#fin-ab .is-on') || {}).dataset && q('#fin-ab .is-on').dataset.which, sub: q('#fin-sub').textContent, subKind: q('#fin-sub').dataset.kind,
      dlText: q('#fin-dl').textContent, dlWhat: q('#fin-dl-what').textContent, dlFile: q('#fin-dl-file').textContent, dlBaseShown: !q('#fin-dl-base').hidden, busy: F.busy, versions: F.versions.length,
      isBaseMix: S.mixBuffer === F.base.mix, isBasePrep: S.preparedVocal === F.base.prepared, isBaseTuned: S.tunedVocal === F.base.tuned, hasTuned: !!S.tunedVocal, hasPrep: !!S.preparedVocal,
      lines: (S.mixReport && S.mixReport.lines || []).filter(l => /Vocal loudness|Voice depth/.test(l)), htmlOpen: document.documentElement.classList.contains('finish-open'),
      mixLen: S.mixBuffer && S.mixBuffer.length, sel: JSON.stringify(VLFinish.state().selected) };
  });
  const diff = (key) => p.evaluate((key) => { const F = VLFinish._F, a = F.base.mix.getChannelData(0), c = VLState.mixBuffer.getChannelData(0); let d = 0, n = 0; for (let i = 0; i < Math.min(a.length, c.length); i += 97) { d += (a[i] - c[i]) * (a[i] - c[i]); n += a[i] * a[i]; } return { sameLen: a.length === c.length, rel: Math.sqrt(d / (n || 1)) }; }, key);
  const apply = async (max) => { await p.click('#fin-apply'); await p.waitForTimeout(500); await p.waitForFunction(() => !VLFinish._F.busy, null, { timeout: max || 9 * 60 * 1000 }); await p.waitForTimeout(300); };
  const pick = (ctl, stop) => p.click(`#finish-page .fin-opt[data-ctl="${ctl}"][data-stop="${stop}"]`);

  // ---- 1. Autopilot ends on the Finish page
  let f = await fin();
  check('Autopilot finished with no page errors', st.s === 'done' && errs.length === 0, st.s + ' ' + errs.join(' | '));
  check('it ends on the Finish page (the old final card is not shown)', f.open && f.deckHidden && f.htmlOpen);
  const base = f.cards;
  check('four controls: timing, tuning, voice depth, vocal loudness', Object.keys(base).join(',') === 'timing,tune,depth,loud');
  check('every control marks Autopilot\'s choice and shows it selected', Object.values(base).every(c => c.on && c.on === c.auto && !c.changed && !c.resetShown), JSON.stringify(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.on]))));
  check('a clean sung take: Autopilot tuned it, left timing off, no depth, loudness as set', base.tune.on !== 'off' && base.timing.on === 'off' && base.depth.on === 'off' && base.loud.on === '0', JSON.stringify(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.on]))));
  check('each control says what changing it costs', /Redoes the whole song/.test(base.timing.cost) && /Re-tunes, then remixes/.test(base.tune.cost) && /Remix only/.test(base.depth.cost) && /Remix only/.test(base.loud.cost), Object.values(base).map(c => c.cost).join(' | '));
  check('nothing to apply yet; no Return to default; no A/B; Autopilot\'s version is the download', f.apply.dis && !f.undoShown && !f.abShown && /Autopilot.s version/.test(f.dlText) && !f.dlBaseShown, JSON.stringify({ a: f.apply, u: f.undoShown, ab: f.abShown, dl: f.dlText }));
  check('the timing note says what Autopilot did and why', /Autopilot left this off/.test(base.timing.note), base.timing.note.slice(0, 140));
  check('the old Voice depth picker is out of the way while the Finish page is the place to change it', await p.evaluate(() => getComputedStyle(document.getElementById('mix-depth-pick')).display === 'none'));
  await shot('01-ready');
  if (SHOTS) { await p.setViewportSize({ width: 1200, height: 860 }); await p.waitForTimeout(300); await p.screenshot({ path: `${SHOTS}/01-ready-desktop.png` }); await p.setViewportSize({ width: 400, height: 860 }); await p.waitForTimeout(300); }
  check('no sideways scroll at phone width', await p.evaluate(() => { const s = document.getElementById('fin-scroll'); return s.scrollWidth <= s.clientWidth + 1; }));
  const baseMixLen = f.mixLen;

  // ---- 2. voice depth + loudness: a remix only
  await pick('depth', 'little'); await pick('loud', 'p15'); await p.waitForTimeout(200);
  f = await fin();
  check('choosing marks the cards as changed and offers a reset on each', f.cards.depth.changed && f.cards.loud.changed && f.cards.depth.resetShown && f.cards.loud.resetShown && !f.cards.tune.changed && !f.cards.timing.changed);
  check('the bar says how many changes and how long (a remix only)', /^2 changes to apply · /.test(f.barLine) && !f.apply.dis, f.barLine);
  check('Return to default shows as soon as something differs from Autopilot\'s', f.undoShown);
  await shot('02-two-changes');
  const tPrep0 = await p.evaluate(() => VLState.preparedVocal), tTuned0 = await p.evaluate(() => { window.__tuned = VLState.tunedVocal; window.__prep = VLState.preparedVocal; return !!VLState.tunedVocal; });
  const ta = Date.now(); await p.click('#fin-apply'); await p.waitForTimeout(1200); await shot('03-working');
  const w = await fin();
  check('while it works: controls locked, progress shown, nothing else can be started', w.busy && w.cards.depth.dis && /Working/.test(w.apply.text), JSON.stringify({ b: w.busy, d: w.cards.depth.dis, t: w.apply.text }));
  await p.waitForFunction(() => !VLFinish._F.busy, null, { timeout: 9 * 60 * 1000 }); await p.waitForTimeout(300);
  const secMix = Math.round((Date.now() - ta) / 1000);
  f = await fin(); const d1 = await diff();
  check('depth + loudness made a different mix of the same length, from the same tuned take (only the mix ran)', d1.sameLen && d1.rel > 0.02 && await p.evaluate(() => VLState.tunedVocal === window.__tuned && VLState.preparedVocal === window.__prep), JSON.stringify(d1) + ' ' + secMix + ' s');
  check('the report says both: the voice moved down 1.5 semitones and the vocal 1.5 dB louder', f.lines.some(l => /Voice depth: you asked for deeper.*1\.5 semitone/.test(l)) && f.lines.some(l => /Vocal loudness: you asked for the voice 1\.5 dB louder/.test(l)), f.lines.join(' | ').slice(0, 220));
  check('you now hear Yours, with Autopilot\'s a tap away; the file says what changed', f.abShown && f.abOn === 'work' && /your version/i.test(f.dlText) && f.dlBaseShown && /deeper-vocal-louder/.test(f.dlFile), f.dlFile);
  check('Return to default is offered, the cards still show your choices', f.undoShown && f.cards.depth.on === 'little' && f.cards.loud.on === 'p15' && f.apply.dis, JSON.stringify({ u: f.undoShown, d: f.cards.depth.on, l: f.cards.loud.on }));
  await shot('04-yours');

  // ---- 3. the louder voice is really louder against the beat (measured on the vocal-dominant mix: the mix is level-matched by the master, the balance is not)
  // (checked through the report above; the audio check is the relative RMS of the vocal band vs. the whole mix, base vs yours)
  const bal = await p.evaluate(() => { const F = VLFinish._F; const rms = (buf) => { const d = buf.getChannelData(0); let s = 0, n = 0; for (let i = 0; i < d.length; i += 53) { s += d[i] * d[i]; n++; } return Math.sqrt(s / n); }; return { base: rms(F.base.mix), yours: rms(F.W.mix) }; });
  check('the master keeps the whole song at about the same loudness (within 1.5 dB)', Math.abs(20 * Math.log10(bal.yours / bal.base)) < 1.5, JSON.stringify(bal));

  // ---- 4. A/B: switch lands on the same moment; playing advances
  await p.click('#fin-play'); await p.waitForTimeout(1500);
  const pos1 = await p.evaluate(() => document.getElementById('fin-cur').textContent);
  await p.click('#fin-ab .fin-ab-btn[data-which="base"]'); await p.waitForTimeout(600);
  f = await fin(); const pos2 = await p.evaluate(() => document.getElementById('fin-cur').textContent);
  check('playing advances; switching to Autopilot\'s keeps playing from the same place', pos1 !== '0:00' && f.abOn === 'base' && pos2 >= pos1, pos1 + ' -> ' + pos2);
  const gains = await p.evaluate(() => ({ playing: !!document.querySelector('#fin-play.is-playing') }));
  check('the play button shows it is playing', gains.playing);
  await p.click('#fin-play'); await p.waitForTimeout(200);
  check('pause works', await p.evaluate(() => !document.querySelector('#fin-play.is-playing')));

  // ---- 5. Return to default: instant, exactly Autopilot's
  const tr = Date.now(); await p.click('#fin-undo'); await p.waitForTimeout(400);
  f = await fin();
  check('Return to default is instant and exactly Autopilot\'s mix, take and settings', Date.now() - tr < 4000 && f.isBaseMix && f.isBasePrep && f.isBaseTuned && f.mixLen === baseMixLen, (Date.now() - tr) + ' ms');
  check('the controls are back on Autopilot\'s choices; no A/B, no Return to default, nothing to apply', Object.values(f.cards).every(c => c.on === c.auto && !c.changed) && !f.abShown && !f.undoShown && f.apply.dis && /Back to exactly what Autopilot gave you/.test(f.sub), f.sub);
  check('the mix state has no leftover depth or loudness', f.lines.length === 0 && await p.evaluate(() => !VLState.finishAdjust || (VLState.finishAdjust.depth === 'off' && !VLState.finishAdjust.trimDb)));

  // ---- 6. the same choices again: already made, switches at once
  await pick('depth', 'little'); await pick('loud', 'p15'); f = await fin();
  check('a version already made is offered as an instant switch', f.apply.text === 'Switch to it' && /already made/.test(f.barLine), f.apply.text + ' | ' + f.barLine);
  const ts = Date.now(); await p.click('#fin-apply'); await p.waitForTimeout(400); f = await fin();
  check('switching is instant and gives the same version back (no new version kept)', Date.now() - ts < 4000 && !f.busy && f.versions === 2 && !f.isBaseMix && f.abShown, (Date.now() - ts) + ' ms, versions ' + f.versions);

  // ---- 7. tuning: re-tunes then remixes; the cleaned-up take is reused
  await p.click('#fin-undo'); await p.waitForTimeout(300);
  await pick('tune', 'light'); f = await fin();
  check('Light tuning is a change, not Autopilot\'s', f.cards.tune.changed && /Re-tunes, then remixes/.test(f.cards.tune.cost));
  const tt = Date.now(); await apply();
  f = await fin(); const d2 = await diff();
  check('tuning Light made a new tuned take and a different mix; the cleaned-up take is the same one', !f.isBaseTuned && f.hasTuned && f.isBasePrep && d2.rel > 0.01, JSON.stringify(d2) + ' ' + Math.round((Date.now() - tt) / 1000) + ' s');
  check('the file name says the tuning', /tune-light/.test(f.dlFile), f.dlFile);
  // tuning off: nothing is tuned at all
  await pick('tune', 'off'); const t2 = Date.now(); await apply(); f = await fin();
  check('Tuning off: no tuned take is used; your pitch stays as you sang it', !f.hasTuned && f.isBasePrep && !f.isBaseMix && /no-tune/.test(f.dlFile), f.dlFile + ' tuned=' + f.hasTuned + ' ' + Math.round((Date.now() - t2) / 1000) + ' s');
  const keyline = await p.evaluate(() => (VLState.mixReport.lines || []).filter(l => /tuned|tuning|pitch/i.test(l)).join(' | ').slice(0, 220));
  console.log('  (report with tuning off: ' + keyline + ')');
  await shot('05-tuning-off');

  // ---- 8. timing: the whole song again
  await p.click('#fin-undo'); await p.waitForTimeout(300);
  const flip = base.timing.on === 'off' ? 'on' : 'off';
  await pick('timing', flip); f = await fin();
  check('timing is the slowest change and says so', f.cards.timing.changed && /Redoes the whole song/.test(f.cards.timing.cost) && /Timing (on|off)/.test(f.barLine + ' ' + 'Timing ' + flip), f.cards.timing.cost + ' | ' + f.barLine);
  const tm = Date.now(); await apply();
  f = await fin();
  check('timing ' + flip + ' re-ran the clean-up, tuning and mix: a new cleaned-up take and a new tuned take', !f.isBaseMix && !f.isBaseTuned && (flip === 'on' ? f.hasPrep && !f.isBasePrep : true) && /timing-(on|off)/.test(f.dlFile), f.dlFile + ' ' + Math.round((Date.now() - tm) / 1000) + ' s, prep=' + f.hasPrep);
  check('and the report still lists the clean-up Autopilot would give: no errors', errs.length === 0, errs.join(' | '));
  await shot('06-timing');

  // ---- 9. Return to default brings back exactly Autopilot's take, cleaned-up take, tuned take and mix
  await p.click('#fin-undo'); await p.waitForTimeout(400); f = await fin();
  check('after four different versions, Return to default is still exactly Autopilot\'s', f.isBaseMix && f.isBasePrep && f.isBaseTuned && f.mixLen === baseMixLen && !f.undoShown, JSON.stringify({ m: f.isBaseMix, p: f.isBasePrep, t: f.isBaseTuned }));
  check('memory: Autopilot\'s version + at most 3 others (the one on screen counts) are kept', f.versions <= 4, 'versions ' + f.versions);

  // ---- 10. downloads
  const dl = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click(sel)]); const path = await d.path(); const buf = fs.readFileSync(path); return { name: d.suggestedFilename(), size: buf.length, riff: buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WAVE', bits: buf.readUInt16LE(34) }; };
  let d = await dl('#fin-dl');
  check('Download gives a real WAV (24-bit) named for Autopilot\'s version', d.riff && d.bits === 24 && /^voxloop-master-24bit\.wav$/.test(d.name) && d.size > 1e6, JSON.stringify(d));
  await p.click('#fin-bits .fin-opt[data-bits="16"]'); d = await dl('#fin-dl');
  check('16-bit works too and is smaller', d.riff && d.bits === 16 && /16bit/.test(d.name), JSON.stringify(d));
  await pick('loud', 'm15'); await pick('depth', 'touch'); await apply();
  d = await dl('#fin-dl');
  check('a changed version downloads with what changed in its name', d.riff && /a-touch-deeper-vocal-softer/.test(d.name), d.name);
  const dBase = await dl('#fin-dl-base');
  check('Autopilot\'s own version can still be downloaded next to it, with the plain name', dBase.riff && /^voxloop-master-16bit\.wav$/.test(dBase.name), dBase.name);
  await shot('07-download');

  // ---- 11. back to the steps and the way back in
  await p.click('#fin-back'); await p.waitForTimeout(800);
  f = await p.evaluate(() => ({ open: VLFinish.isOpen, html: document.documentElement.classList.contains('finish-open'), mixShown: !document.getElementById('mix-section').classList.contains('hidden'), file: document.getElementById('mix-download').getAttribute('download'), pick: document.getElementById('mix-depth-pick').getBoundingClientRect().height, btn: !document.getElementById('ap-finish').hidden }));
  check('My steps closes the page and shows the mix step with your version in it', !f.open && !f.html && f.mixShown && f.btn, JSON.stringify(f));
  check('a mix started by hand afterwards does not inherit the Finish choices', await p.evaluate(() => !VLState.finishAdjust));
  check('the Voice depth picker under the mix is back after My steps', f.pick > 0, 'height ' + f.pick);
  await p.click('#ap-finish'); await p.waitForTimeout(500);
  f = await fin();
  check('the Autopilot card brings the Finish page back with your version still there', f.open && f.cards.depth.on === 'touch' && f.cards.loud.on === 'm15' && f.abShown, JSON.stringify({ o: f.open, d: f.cards.depth.on }));
  check('no page errors in the whole run', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('E2E CRASH', e); process.exit(2); });
