// v2.40.0: Studio lanes through the Pipeline as separate vocals (lead + backing stems), on the real page.
// SYNTHETIC audio: this checks the wiring and the numbers on a made-up song, not how any singer sounds.
//   node split.js   (app served on :8080)
//  - "Send to Pipeline" hands over the LEAD alone (the harmony is not blended into it) and the backing lanes as stems
//  - Autopilot tunes the lead on its own and every backing lane is tuned on its own (here the clean-up and timing steps rightly do nothing)
//  - the tuned harmony sits on its note (no blend error) and stays a third above the tuned lead
//  - the mix puts them back together, says so in its report, and has no NaN / silence
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs'), { execSync } = require('child_process');
const dir = '/tmp/e2e_split'; execSync(`node ${__dirname}/make-harmony-assets.js ${dir}`, { stdio: 'ignore' });
const S = require('../synth-voice'), eng = S.loadTuneEngine(), truth = JSON.parse(fs.readFileSync(dir + '/truth.json'));
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
function readWav(buf) { const nc = buf.readUInt16LE(22), sr = buf.readUInt32LE(24); let o = 12; while (o < buf.length - 8) { const id = buf.toString('ascii', o, o + 4), n = buf.readUInt32LE(o + 4); if (id === 'data') { const frames = n / (2 * nc), x = new Float32Array(frames); for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < nc; c++) s += buf.readInt16LE(o + 8 + (i * nc + c) * 2) / 32768; x[i] = s / nc; } return { x, sr, nc }; } o += 8 + n + (n & 1); } throw new Error('no data'); }
const median = (a) => { a = a.filter((v) => !isNaN(v)).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };
function perNote(x, sr, notes) { const tr = eng.trackClean(x, sr), fps = sr / tr.hop; return notes.map((n) => median(Array.from(tr.midi.subarray(Math.floor((n.t0 + 0.2) * fps), Math.floor((n.t0 + n.dur - 0.08) * fps))))); }
const cents = (a, b) => (a - b) * 100;

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const errs = [];
  const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 240)); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1200);
  await p.click('.mode-btn[data-mode="studio"]'); await p.waitForTimeout(500);
  await p.setInputFiles('#studio-beat-input', dir + '/beat.wav'); await p.waitForTimeout(2500);
  for (const [type, file] of [['main', 'lead.wav'], ['harmony', 'harm.wav'], ['adlib', 'adlib.wav']]) {
    await p.evaluate((t) => VLDAW.addLane(t), type); await p.waitForTimeout(200);
    await p.setInputFiles('#studio-import-input', dir + '/' + file);
    for (let i = 0; i < 25; i++) { if (await p.evaluate((t) => VLDAW.lanes.some((l) => l.type === t && l.clips.some((c) => c.buffer)), type)) break; await p.waitForTimeout(300); }
  }
  await p.evaluate(() => { VLStudioAutopilot.set(false); VLDAW.backing.set(true); });

  // ---- hand-over
  await p.evaluate(() => { window.__sent = false; window.addEventListener('vl-sent-from-studio', () => { window.__sent = true; }); VLDAW.sendToPipeline(); });
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => window.__sent)) break; await p.waitForTimeout(500); }
  const sent = await p.evaluate(async () => {
    const f = document.getElementById('vocal-input').files[0]; const u = new Uint8Array(await f.arrayBuffer()); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    const st = VLState.studioStack;
    return { b64: btoa(s), name: f.name, split: !!(st && st.split), stems: st && st.split ? st.split.stems.map((x) => ({ id: x.id, role: x.role, kind: x.kind, degrees: x.degrees, len: x.channels ? x.channels[0].length : 0 })) : [], leadSec: st && st.split ? st.split.leadSec : 0, extras: st ? st.extras : 0 };
  });
  const sw = readWav(Buffer.from(sent.b64, 'base64')), lw = readWav(fs.readFileSync(dir + '/lead.wav')), hw = readWav(fs.readFileSync(dir + '/harm.wav'));
  check('the hand-over is a split (lead file + stems), named as the lead', sent.split && /lead/.test(sent.name), sent.name + ' ' + JSON.stringify(sent.stems.map((s) => s.role + ':' + s.kind)));
  check('the backing lanes (harmony, adlib) travel as stems the length of the lead', sent.stems.length === 2 && sent.stems.every((s) => !s.len || Math.abs(s.len / sw.sr - sent.leadSec) < 0.01), sent.stems.map((s) => s.len).join(','));
  // the file is the lead, not the blend: after fitting a gain, what is left over is far below the lead (a blend would leave the harmony, about -9 dB)
  { const n = Math.min(sw.x.length, Math.round(lw.x.length * sw.sr / lw.sr)); const lx = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i * lw.sr / sw.sr, k = Math.floor(t), f = t - k; lx[i] = (lw.x[k] || 0) * (1 - f) + (lw.x[k + 1] || 0) * f; }
    let sxy = 0, syy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += sw.x[i] * lx[i]; syy += lx[i] * lx[i]; sxx += sw.x[i] * sw.x[i]; }
    const g = sxy / syy; let res = 0; for (let i = 0; i < n; i++) { const e = sw.x[i] - g * lx[i]; res += e * e; }
    const relDb = 10 * Math.log10(res / (g * g * syy) + 1e-12);
    check('the file handed over is the lead alone (what is left after matching the lead is >= 18 dB down)', relDb < -18, 'residual ' + relDb.toFixed(1) + ' dB, gain ' + g.toFixed(2)); }

  // ---- Autopilot through the Pipeline
  let answered = false, t0 = Date.now(), st, started = false;
  for (let i = 0; i < 2400; i++) {
    st = await p.evaluate(() => ({ s: VLAutopilot.state.state, key: !!document.querySelector('#ap-deck .apd-card:not(.is-out) .apd-keypick'), ask: !!document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="auto"]') }));
    if (st.ask && !started) { await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="auto"]').click()); started = true; }
    if (st.key && !answered) { await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="guess"]').click()); answered = true; }
    await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const x = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="start"]'); if (x) x.click(); });
    if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break;
    if (Date.now() - t0 > 9 * 60 * 1000) break;
    await p.waitForTimeout(500);
  }
  const summary = await p.evaluate(() => VLAutopilot.state.summary.map(s => s.text));
  check('Autopilot finished', st.s === 'done', st.s + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s');
  console.log('  summary: ' + summary.map((t) => t.slice(0, 90)).join('\n           '));

  const info = await p.evaluate(() => {
    const S = VLState, act = VLStack.activeFor(S), tuned = S.tunedVocal, prep = S.preparedVocal;
    const stems = tuned ? VLStack.stemsFor(S, tuned) : null, pk = VLStack.pick(S);
    return {
      active: !!act, tunedLen: tuned && tuned.length, prepLen: prep && prep.length, vocLen: S.vocalBuffer.length, sr: S.vocalBuffer.sampleRate,
      stems: stems ? stems.map((x) => ({ id: x.id, role: x.role, kind: x.kind, len: x.channels ? x.channels[0].length : 0 })) : null,
      stage: pk && pk.stage, mixLen: S.mixBuffer && S.mixBuffer.length, mixLines: (S.mixReport && S.mixReport.lines) || [], tuneNote: S.tuneStemsNote || null
    };
  });
  console.log('  info: ' + JSON.stringify({ active: info.active, tunedLen: info.tunedLen, prepLen: info.prepLen, vocLen: info.vocLen, sr: info.sr, stems: info.stems, stage: info.stage, mixLen: info.mixLen, tuneNote: info.tuneNote }));
  check('the stack is still active for the Pipeline vocal', info.active);
  check('the tuned lead has stems that match it (same length), the newest version of the lead', !!info.stems && info.stage === 'current' && info.stems.every((s) => !s.len || s.len === info.tunedLen), JSON.stringify(info.stems) + ' stage ' + info.stage);
  // (on this take the clean-up and timing steps rightly did nothing, so they must NOT claim to have moved the backing lanes; the moving is checked in split-steps.js)
  check('the clean-up did nothing here, so it makes no claim about the backing lanes\' timing', !summary.some((t) => /backing lane.*same clean-up/i.test(t)) && info.prepLen === null);
  check('the mix report says what happened to the lead and to the backing, and only that (this take was tuned, not timed)', info.mixLines.some((t) => /Your lead was tuned on its own; your backing lanes were tuned one by one \(they were not tuned as one blended vocal\)/.test(t)) && !info.mixLines.some((t) => /cleaned up and timed/.test(t)), info.mixLines.filter((t) => /lead|backing|harmon/i.test(t)).map((t) => t.slice(0, 90)).join(' | '));
  check('a finished mix with sound in it', info.mixLen > 44100 * 5, 'mix ' + info.mixLen);

  // ---- the tuned lead and the tuned harmony, note by note
  const grab = async (expr) => { const parts = []; const n = await p.evaluate((e) => { window.__arr = eval(e); return window.__arr.length; }, expr);
    for (let o = 0; o < n; o += 400000) parts.push(await p.evaluate(([o, c]) => { const a = window.__arr.subarray(o, o + c), u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }, [o, 400000]));
    const buf = Buffer.concat(parts.map((x) => Buffer.from(x, 'base64'))); return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4).slice(); };
  if (info.stems && info.tunedLen) {
    const sr = info.sr;
    const leadT = await grab('VLState.tunedVocal.getChannelData(0)');
    const harmStem = info.stems.find((s) => s.role === 'harmony' || /harm/i.test(s.id));
    const hid = harmStem && harmStem.id;
    const harmT = hid ? await grab(`VLStack.stemsFor(VLState, VLState.tunedVocal).find(s => s.id === ${JSON.stringify(hid)}).channels[0]`) : null;
    const lm = perNote(leadT, sr, truth.lead), tl = truth.lead.map((n, i) => Math.abs(cents(lm[i], n.midi))).filter((v) => !isNaN(v));
    check('the tuned lead sits on its notes (median < 12 cents, worst < 40)', tl.length >= 20 && median(tl) < 12 && Math.max.apply(null, tl) < 40, tl.length + ' notes, median ' + median(tl).toFixed(1) + ', worst ' + Math.max.apply(null, tl).toFixed(1));
    if (harmT) {
      const hm = perNote(harmT, sr, truth.harm), th = truth.harm.map((n, i) => Math.abs(cents(hm[i], n.midi))).filter((v) => !isNaN(v));
      check('the tuned harmony sits on ITS notes (median < 12 cents, worst < 40) - not pulled by the lead', th.length >= 20 && median(th) < 12 && Math.max.apply(null, th) < 40, th.length + ' notes, median ' + median(th).toFixed(1) + ', worst ' + Math.max.apply(null, th).toFixed(1));
      const iv = hm.map((m, i) => m - lm[i]).filter((v) => !isNaN(v));
      check('and it is still a third above the lead (3 or 4 semitones) on nearly every note', iv.length >= 20 && iv.filter((v) => v > 2.6 && v < 4.4).length / iv.length >= 0.9, iv.length + ' notes: ' + iv.slice(0, 10).map((v) => v.toFixed(1)).join(' '));
    } else check('a harmony stem was found among the tuned stems', false, JSON.stringify(info.stems));
  }

  // ---- the Finish page: change the tuning and the backing lanes are put back with the lead again
  const finWait = async () => { for (let i = 0; i < 480; i++) { const q = await p.evaluate(() => ({ busy: VLFinish.state().busy, changed: VLState.mixBuffer !== window.__mixBefore })); if (q.changed && !q.busy) return true; await p.waitForTimeout(500); } return false; };
  const finInfo = () => p.evaluate(() => { const S = VLState, t = S.tunedVocal, st = t ? VLStack.stemsFor(S, t) : VLStack.stemsFor(S, S.preparedVocal || S.vocalBuffer); return { active: !!VLStack.activeFor(S), tuned: !!t, stems: st && st.map((x) => (x.channels ? x.channels[0].length : 0)), len: (t || S.preparedVocal || S.vocalBuffer).length, mixLen: S.mixBuffer && S.mixBuffer.length, lines: (S.mixReport && S.mixReport.lines) || [] }; });
  check('Autopilot ends on the Finish page', await p.evaluate(() => VLFinish.isOpen));
  await p.evaluate(() => { window.__mixBefore = VLState.mixBuffer; });
  await p.click('#finish-page .fin-opt[data-ctl="tune"][data-stop="light"]'); await p.waitForTimeout(300); await p.click('#fin-apply');
  const okLight = await finWait(), fl = await finInfo();
  check('Finish: tuning set to Light re-tunes the lead, tunes each backing lane again, and remixes', okLight && fl.active && fl.tuned && fl.stems && fl.stems.length === 2 && fl.stems.every((n) => !n || n === fl.len), JSON.stringify({ ok: okLight, tuned: fl.tuned, stems: fl.stems, len: fl.len }));
  check('...and the new mix has the backing lanes in it (harmony bus line, adlib line)', fl.lines.some((t) => /Harmonies share one room/.test(t)) && fl.lines.some((t) => /Adlib/.test(t)), fl.lines.filter((t) => /Harmon|Adlib/.test(t)).length + ' lines');
  await p.evaluate(() => { window.__mixBefore = VLState.mixBuffer; });
  await p.click('#finish-page .fin-opt[data-ctl="tune"][data-stop="off"]'); await p.waitForTimeout(300); await p.click('#fin-apply');
  const okOff = await finWait(), fo = await finInfo();
  check('Finish: tuning Off leaves the lead as recorded and the backing lanes as recorded, still in the mix', okOff && fo.active && !fo.tuned && fo.lines.some((t) => /left as recorded/.test(t)) && fo.lines.some((t) => /Harmonies share one room/.test(t)), JSON.stringify({ ok: okOff, tuned: fo.tuned, active: fo.active }) + ' ' + fo.lines.filter((t) => /Your lead/.test(t)).join(' | ').slice(0, 140));

  // ---- the page is intact
  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? '\n' + bad + ' FAILED' : '\nall passed'); process.exit(bad ? 1 : 0);
})();
