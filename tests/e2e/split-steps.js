// v2.40.0: the Pipeline's own steps, one by one, with Studio backing lanes along (Manual finish): the Timing step, then the Pitch step.
// SYNTHETIC audio (tests/synth-song.js: a lead a little off the grid and off the notes, a harmony a third above, a late and a bit off).
//   node split-steps.js   (app served on :8080)
//  - the Timing step moves the lead toward the beat's grid and the harmony stem along with it (it keeps its own lag behind the lead)
//  - the Pitch step tunes the lead and then each stem on its own; the tuned harmony ends on its note
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs');
const SS = require('../synth-song'), S = require('../synth-voice'), eng = S.loadTuneEngine();
const dir = '/tmp/e2e_split2'; fs.mkdirSync(dir, { recursive: true });
const song = SS.make({ seed: 5, bars: 12 });
SS.writeWav(dir + '/beat.wav', song.beat, song.sr); SS.writeWav(dir + '/lead.wav', song.lead, song.sr); SS.writeWav(dir + '/harm.wav', song.harm, song.sr); SS.writeWav(dir + '/adlib.wav', song.adlib, song.sr);
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const median = (a) => { a = a.filter((v) => !isNaN(v)).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };
const step = 60 / song.bpm / 4;
function onsets(x, sr, notes) { return notes.map((n) => { const a = Math.max(0, Math.round((n.t0 - 0.1) * sr)), b = Math.round((n.t0 + 0.3) * sr); let pk = 0; for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(x[i])); for (let i = a; i < b; i++) if (Math.abs(x[i]) > 0.1 * pk) return i / sr; return NaN; }); }
function perNote(x, sr, notes) { const tr = eng.trackClean(x, sr), fps = sr / tr.hop; return notes.map((n) => median(Array.from(tr.midi.subarray(Math.floor((n.t0 + 0.2) * fps), Math.floor((n.t1 - 0.08) * fps))))); }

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
  await p.evaluate(() => { VLStudioAutopilot.set(false); VLDAW.backing.set(true); window.__sent = false; window.addEventListener('vl-sent-from-studio', () => { window.__sent = true; }); VLDAW.sendToPipeline(); });
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => window.__sent)) break; await p.waitForTimeout(500); }
  for (let i = 0; i < 60; i++) { if (await p.evaluate(() => !!document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="manual"]'))) break; await p.waitForTimeout(250); }
  await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="manual"]').click());
  // manual finish: load the audio, go through the analysis the way the person would (tap Continue), then the clean-up step
  await p.evaluate(() => document.getElementById('start-alignment-button').click());
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!(VLState.vocalBuffer && VLState.beatBuffer))) break; await p.waitForTimeout(500); }
  await p.waitForTimeout(800);
  await p.evaluate(() => document.getElementById('continue-analysis-button').click());
  for (let i = 0; i < 180; i++) { if (await p.evaluate(() => { const b = document.getElementById('beat-bpm'); return !!(b && !/^[…\s]*$/.test(b.textContent) && b.textContent.trim() !== '—' && VLState.vocalPitch); })) break; await p.waitForTimeout(500); }
  await p.evaluate(() => document.getElementById('continue-prep-button').click()); await p.waitForTimeout(800);
  const pre = await p.evaluate(() => ({ voc: !!VLState.vocalBuffer, beat: !!VLState.beatBuffer, active: !!VLStack.activeFor(VLState), bpm: VLState.beatBpm || null, sr: VLState.vocalBuffer.sampleRate, len: VLState.vocalBuffer.length }));
  console.log('  before: ' + JSON.stringify(pre));
  check('the Pipeline has the lead, the beat and the backing stems', pre.voc && pre.beat && pre.active);

  const grab = async (expr) => { const parts = []; const n = await p.evaluate((e) => { window.__arr = eval(e); return window.__arr.length; }, expr);
    for (let o = 0; o < n; o += 400000) parts.push(await p.evaluate(([o, c]) => { const a = window.__arr.subarray(o, o + c), u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }, [o, 400000]));
    const buf = Buffer.concat(parts.map((x) => Buffer.from(x, 'base64'))); return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4).slice(); };

  // ---- the Timing step
  await p.evaluate(() => { document.getElementById('prep-denoise').checked = false; document.getElementById('prep-tempo').checked = false; document.getElementById('prep-timing').checked = true; document.getElementById('prep-run-button').click(); });
  for (let i = 0; i < 240; i++) { const s = await p.evaluate(() => (document.getElementById('prep-status') || {}).textContent || ''); if (/^Done|Nothing needed|failed/.test(s)) break; await p.waitForTimeout(500); }
  const prepStatus = await p.evaluate(() => document.getElementById('prep-status').textContent);
  const prepReport = await p.evaluate(() => [...document.querySelectorAll('#prep-report li')].map((l) => l.textContent));
  console.log('  prep: ' + prepStatus + ' | ' + prepReport.map((t) => t.slice(0, 100)).join(' | '));
  const pi = await p.evaluate(() => { const S = VLState, pv = S.preparedVocal, st = pv ? VLStack.stemsFor(S, pv) : null; return { has: !!pv, len: pv && pv.length, stems: st && st.map((x) => ({ id: x.id, role: x.role, kind: x.kind, len: x.channels ? x.channels[0].length : 0 })) }; });
  check('the Timing step changed the lead', pi.has, prepStatus);
  if (pi.has) {
    check('and the backing stems came along: same length as the new lead', !!pi.stems && pi.stems.length === 2 && pi.stems.every((s) => !s.len || s.len === pi.len), JSON.stringify(pi.stems));
    check('the report says the backing lanes got the same clean-up and timing', prepReport.some((t) => /backing lane.*same clean-up/i.test(t)));
    const sr = pre.sr, hid = (pi.stems.find((s) => s.role === 'harmony') || {}).id;
    const before = Float32Array.from(song.lead), after = await grab('VLState.preparedVocal.getChannelData(0)'), harmAfter = await grab(`VLStack.stemsFor(VLState, VLState.preparedVocal).find(s => s.id === ${JSON.stringify(hid)}).channels[0]`);
    // resample the original lead (44100) to the page's rate if they differ: only needed for the comparison
    const rs = (x, a, c) => { if (a === c) return x; const n = Math.floor(x.length * c / a), o = new Float32Array(n); for (let i = 0; i < n; i++) { const t = i * a / c, k = Math.floor(t), f = t - k; o[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f; } return o; };
    const lead0 = rs(before, song.sr, sr), harm0 = rs(Float32Array.from(song.harm), song.sr, sr);
    const o0 = onsets(lead0, sr, song.truth.lead), o1 = onsets(after, sr, song.truth.lead), h0 = onsets(harm0, sr, song.truth.harm), h1 = onsets(harmAfter, sr, song.truth.harm);
    const bias = median(o0.map((t, i) => t - song.truth.lead[i].t0));
    const slip = (o) => o.map((t) => { const u = t - bias; return Math.abs(u - Math.round(u / step) * step) * 1000; }).filter((v) => !isNaN(v));
    const s0 = slip(o0), s1 = slip(o1);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    check('the lead sits closer to the grid after the Timing step', mean(s1) < mean(s0) - 2, 'mean slip ' + mean(s0).toFixed(1) + ' → ' + mean(s1).toFixed(1) + ' ms over ' + s0.length + ' notes');
    const lag0 = o0.map((t, i) => (h0[i] - t) * 1000).filter((v) => !isNaN(v)), lag1 = o1.map((t, i) => (h1[i] - t) * 1000).filter((v) => !isNaN(v));
    check('the harmony kept its own small lag behind the lead (moved with it, not snapped onto it)', Math.abs(median(lag1) - median(lag0)) < 12 && median(lag1) > 10, 'median lag ' + median(lag0).toFixed(0) + ' → ' + median(lag1).toFixed(0) + ' ms');
  }

  // ---- the Pitch step
  await p.evaluate(() => { document.getElementById('continue-tune-button').click(); }); await p.waitForTimeout(1200);
  await p.evaluate(() => { document.getElementById('tune-run-button').click(); });
  for (let i = 0; i < 480; i++) { if (await p.evaluate(() => !!VLState.tunedVocal)) break; await p.waitForTimeout(500); }
  for (let i = 0; i < 240; i++) { const r = await p.evaluate(() => VLStack.ready().then(() => 1)); if (r) break; }
  const ti = await p.evaluate(() => { const S = VLState, t = S.tunedVocal, st = t ? VLStack.stemsFor(S, t) : null, pk = VLStack.pick(S); return { has: !!t, len: t && t.length, sr: t && t.sampleRate, stage: pk && pk.stage, note: S.tuneStemsNote || null, stems: st && st.map((x) => ({ id: x.id, role: x.role, len: x.channels ? x.channels[0].length : 0 })) }; });
  console.log('  tune: ' + JSON.stringify(ti));
  check('the Pitch step made a tuned lead with stems that match it', ti.has && ti.stage === 'current' && !!ti.stems && ti.stems.length === 2 && ti.stems.every((s) => !s.len || s.len === ti.len), JSON.stringify(ti.stems));
  if (ti.has && ti.stems) {
    const hid = (ti.stems.find((s) => s.role === 'harmony') || {}).id, sr = ti.sr;
    const leadT = await grab('VLState.tunedVocal.getChannelData(0)'), harmT = await grab(`VLStack.stemsFor(VLState, VLState.tunedVocal).find(s => s.id === ${JSON.stringify(hid)}).channels[0]`);
    // after Timing the notes moved a little, so measure each note's pitch in the middle of the (moved) note
    const prepLead = await grab('(VLState.preparedVocal || VLState.vocalBuffer).getChannelData(0)');
    const o = onsets(prepLead, sr, song.truth.lead), sh = o.map((t, i) => t - song.truth.lead[i].t0 - 0.01);
    const shifted = (notes) => notes.map((n, i) => ({ t0: n.t0 + (isNaN(sh[i]) ? 0 : sh[i]), t1: n.t1 + (isNaN(sh[i]) ? 0 : sh[i]), midi: n.midi }));
    const lm = perNote(leadT, sr, shifted(song.truth.lead)), hm = perNote(harmT, sr, shifted(song.truth.harm));
    const el = song.truth.lead.map((n, i) => Math.abs(lm[i] - n.midi) * 100).filter((v) => !isNaN(v)), eh = song.truth.harm.map((n, i) => Math.abs(hm[i] - n.midi) * 100).filter((v) => !isNaN(v));
    check('the tuned lead is on its notes (median < 12 cents)', el.length >= 20 && median(el) < 12, el.length + ' notes, median ' + median(el).toFixed(1) + ', worst ' + Math.max.apply(null, el).toFixed(1));
    check('the tuned harmony is on ITS notes (median < 12 cents, worst < 40)', eh.length >= 20 && median(eh) < 12 && Math.max.apply(null, eh) < 40, eh.length + ' notes, median ' + median(eh).toFixed(1) + ', worst ' + Math.max.apply(null, eh).toFixed(1));
  }
  // ---- the mix: the lead and the backing lanes are put back together, and the report says what really happened to each
  await p.evaluate(() => { document.getElementById('continue-mix-button').click(); }); await p.waitForTimeout(1200);
  await p.evaluate(() => { document.getElementById('automix-status').textContent = ''; document.getElementById('automix-button').click(); });
  for (let i = 0; i < 480; i++) { const q = await p.evaluate(() => ({ t: document.getElementById('automix-status').textContent, dis: document.getElementById('automix-button').disabled })); if (/complete|failed|error/i.test(q.t) && !q.dis) break; await p.waitForTimeout(1000); }
  const mx = await p.evaluate(() => ({ status: document.getElementById('automix-status').textContent, len: VLState.mixBuffer && VLState.mixBuffer.length, lines: (VLState.mixReport && VLState.mixReport.lines) || [] }));
  check('the mix finished', /complete/i.test(mx.status) && mx.len > 44100 * 5, mx.status.slice(0, 80) + ' len ' + mx.len);
  check('its report says the lead was cleaned up and timed, then tuned, on its own, and the backing lanes followed the timing and were tuned one by one', mx.lines.some((t) => /Your lead was cleaned up and timed, then tuned, on its own; your backing lanes followed the lead's timing and were tuned one by one/.test(t)), mx.lines.filter((t) => /Your lead|backing/.test(t)).map((t) => t.slice(0, 130)).join(' | '));
  check('...and the harmony and adlib treatment is in the report (the lanes were really put back)', mx.lines.some((t) => /Harmonies share one room/.test(t)) && mx.lines.some((t) => /Adlib/.test(t)));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? '\n' + bad + ' FAILED' : '\nall passed'); process.exit(bad ? 1 : 0);
})();
