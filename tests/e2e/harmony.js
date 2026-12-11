// Studio harmonies and adlibs (v2.39.0), on the real page: a lead, a harmony sung a diatonic third above it, and an adlib, sent to the Pipeline.
//  - a RECORDED harmony reaches the Pipeline as sung (a third above the lead, not shifted again: that put it a fifth or more above and clashed)
//  - Backing polish: the harmonies are glued under the lead, share a room; adlibs get an echo throw that rings after the phrase
//  - a harmony BUILT from the lead (empty Harmony lane) comes in a little late and keeps its pitch
//  - the Autopilot decision adds no generated harmony on top of the singer's own lanes
// Needs the app served on :8080.   node harmony.js
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs'), { execSync } = require('child_process');
const dir = '/tmp/e2e_harm'; execSync(`node ${__dirname}/make-harmony-assets.js ${dir}`, { stdio: 'ignore' });
const S = require('../synth-voice'), eng = S.loadTuneEngine(), truth = JSON.parse(fs.readFileSync(dir + '/truth.json'));
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
function readWav(buf) { const nc = buf.readUInt16LE(22), sr = buf.readUInt32LE(24); let o = 12; while (o < buf.length - 8) { const id = buf.toString('ascii', o, o + 4), n = buf.readUInt32LE(o + 4); if (id === 'data') { const frames = n / (2 * nc), x = new Float32Array(frames); for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < nc; c++) s += buf.readInt16LE(o + 8 + (i * nc + c) * 2) / 32768; x[i] = s / nc; } return { x, sr, nc }; } o += 8 + n; } }
const median = (a) => { a = a.filter((v) => !isNaN(v)).sort((p, q) => p - q); return a.length ? a[a.length >> 1] : NaN; };
function perNote(w, notes) { const tr = eng.trackClean(w.x, w.sr), fps = w.sr / tr.hop; return notes.map((n) => median(Array.from(tr.midi.subarray(Math.floor((n.t0 + 0.2) * fps), Math.floor((n.t0 + n.dur - 0.08) * fps))))); }
const rmsDb = (x, sr, a, b) => { let s = 0; const i0 = Math.max(0, Math.round(a * sr)), i1 = Math.min(x.length, Math.round(b * sr)); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return 10 * Math.log10(s / Math.max(1, i1 - i0) + 1e-14); };
function onset(w, t0) { const a = Math.round((t0 - 0.12) * w.sr), b = Math.round((t0 + 0.5) * w.sr); let pk = 0; for (let i = a; i < b; i++) pk = Math.max(pk, Math.abs(w.x[i])); for (let i = a; i < b; i++) if (Math.abs(w.x[i]) > 0.1 * pk) return i / w.sr; return NaN; }

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const errs = [];
  async function session(setup) {                // a fresh page with the beat and the lanes `setup` asks for
    const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
    p.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 200)); });
    await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1200);
    await p.click('.mode-btn[data-mode="studio"]'); await p.waitForTimeout(500);
    await p.setInputFiles('#studio-beat-input', dir + '/beat.wav'); await p.waitForTimeout(2500);
    for (const [type, file] of setup) {
      await p.evaluate((t) => VLDAW.addLane(t), type); await p.waitForTimeout(200);
      if (file) {
        await p.setInputFiles('#studio-import-input', dir + '/' + file);
        for (let i = 0; i < 25; i++) { if (await p.evaluate((t) => VLDAW.lanes.some((l) => l.type === t && l.clips.some((c) => c.buffer)), type)) break; await p.waitForTimeout(300); }
      }
    }
    await p.evaluate(() => { VLStudioAutopilot.set(false); });          // these tests are about the hand-over, not the per-clip Autopilot
    return p;
  }
  async function send(p, o) {                      // o: { backing: bool, mute: [lane types], adlibStyle }
    o = o || {};
    await p.evaluate((o) => {
      VLDAW.backing.set(o.backing !== false);
      VLDAW.lanes.forEach((l) => { if ((o.mute || []).includes(l.type)) l.mixLevel = 'mute'; if (o.adlibStyle && (l.type === 'adlib')) l.adlibStyle = o.adlibStyle; });
      window.__done = false; VLDAW.sendToPipeline().then(() => { window.__done = true; });
    }, o);
    for (let i = 0; i < 150; i++) { if (await p.evaluate(() => window.__done)) break; await p.waitForTimeout(1000); }
    const r = await p.evaluate(async () => {
      const f = document.getElementById('vocal-input').files[0]; const u = new Uint8Array(await f.arrayBuffer()); let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      return { b64: btoa(s), status: (document.getElementById('tr-status') || {}).textContent || '', stack: VLState.studioStack ? VLState.studioStack.extras : 0 };
    });
    await p.evaluate(() => { VLDAW.setMode ? VLDAW.setMode('studio') : document.querySelector('.mode-btn[data-mode="studio"]').click(); }); await p.waitForTimeout(300);
    await p.evaluate(() => { VLDAW.lanes.forEach((l) => { if (l.mixLevel === 'mute') delete l.mixLevel; }); });
    return { w: readWav(Buffer.from(r.b64, 'base64')), status: r.status, stack: r.stack };
  }

  // ---- 1. a recorded harmony is used as sung
  let p = await session([['main', 'lead.wav'], ['harmony', 'harm.wav'], ['adlib', 'adlib.wav']]);
  const lanes = await p.evaluate(() => VLDAW.lanes.map((l) => ({ type: l.type, deg: VLDAW.harmonyDegreesFor(l), chosen: l.harmonyChosen, style: l.adlibStyle })));
  check('a harmony lane with your own take is on Auto and applies no interval', lanes.find((l) => l.type === 'harmony').deg === 0 && lanes.find((l) => l.type === 'harmony').chosen === false, JSON.stringify(lanes.find((l) => l.type === 'harmony')));
  check('an adlib lane starts on the Auto look', lanes.find((l) => l.type === 'adlib').style === 'auto');
  const leadW = readWav(fs.readFileSync(dir + '/lead.wav')), leadMid = perNote(leadW, truth.lead);
  const harmOn = await send(p, { mute: ['main', 'adlib'] });
  const hm = perNote(harmOn.w, truth.harm), iv = hm.map((m, i) => m - leadMid[i]).filter((v) => !isNaN(v));
  check('the harmony arrives a third above the lead (3 or 4 semitones) on nearly every note', iv.length >= 20 && iv.filter((v) => v > 2.5 && v < 4.5).length / iv.length >= 0.9, iv.length + ' notes, intervals ' + iv.slice(0, 12).map((v) => v.toFixed(1)).join(' '));
  check('and never a fifth or more above (the old clash)', iv.every((v) => v < 5), 'max ' + Math.max.apply(null, iv).toFixed(1));
  check('the harmony bus says what it did', /under the lead|compressor/.test(harmOn.status) === true || /compressor/.test(harmOn.status), harmOn.status.slice(0, 140));

  // ---- 2. the whole song, polish on and off. (v2.40.0: Studio hands the Pipeline the LEAD alone and the harmony as a stem; the stems are put back
  //         with the lead at the mix, so the polish is measured on what that step puts together)
  const sentSong = await send(p, { backing: true, mute: ['adlib'] });
  const asm = async (polish) => {
    const r = await p.evaluate(async (polish) => {
      const f = document.getElementById('vocal-input').files[0], ctx = new AudioContext(), lead = await ctx.decodeAudioData(await f.arrayBuffer());
      const sp = VLState.studioStack.split, out = await sp.assemble({ lead, stems: sp.stems, polish });
      const b64 = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
      return { sr: lead.sampleRate, lead: b64(lead.getChannelData(0)), mix: b64(out.buffer.getChannelData(0)), report: out.report || [], stems: sp.stems.length };
    }, polish);
    const f32 = (x) => { const bf = Buffer.from(x, 'base64'); return new Float32Array(bf.buffer, bf.byteOffset, bf.byteLength / 4).slice(); };
    return { sr: r.sr, lead: f32(r.lead), x: f32(r.mix), report: r.report, stems: r.stems };
  };
  const on = await asm(true), off = await asm(false);
  check('Studio hands over the lead alone and the harmony as one stem', on.stems === 1, 'stems ' + on.stems);
  const n = Math.min(on.x.length, off.x.length, on.lead.length);
  const Hon = new Float32Array(n), Hoff = new Float32Array(n); for (let i = 0; i < n; i++) { Hon[i] = on.x[i] - on.lead[i]; Hoff[i] = off.x[i] - off.lead[i]; }
  const sing = truth.lead.filter((x) => x.dur > 0.8).slice(0, 8); let dsum = 0; sing.forEach((x) => { dsum += rmsDb(Hon, on.sr, x.t0 + 0.3, x.t0 + x.dur - 0.2) - rmsDb(Hoff, on.sr, x.t0 + 0.3, x.t0 + x.dur - 0.2); });
  const dAvg = dsum / sing.length;
  check('while the lead sings the harmony bus sits lower than without polish', dAvg < -0.4 && dAvg > -6, dAvg.toFixed(2) + ' dB on average');
  check('the polished song is not hotter than the plain one by more than 2 dB', rmsDb(on.x, on.sr, 8, 30) - rmsDb(off.x, off.sr, 8, 30) < 2);
  const rep = on.report.join(' | '), repOff = off.report.join(' | ');
  check('the report lists the harmony treatment', /under the lead/.test(rep) && /compressor/.test(rep) && /room/.test(rep), on.report.length + ' lines');
  check('with polish off the report mentions none of it', !/compressor|room/.test(repOff));
  const gaps = []; for (let i = 0; i + 1 < truth.harm.length; i++) { const e = truth.harm[i].t0 + truth.harm[i].dur, g = truth.harm[i + 1].t0 - e; if (g > 0.5) gaps.push(e); }
  if (gaps.length) { const tail = gaps.map((e) => rmsDb(Hon, on.sr, e + 0.1, e + 0.35) - rmsDb(Hoff, on.sr, e + 0.1, e + 0.35)); check('the harmonies share a room: their tail rings after a phrase', median(tail) > 12, 'median +' + median(tail).toFixed(0) + ' dB in ' + gaps.length + ' gaps'); }
  check('the lead reference travels with the hand-over', sentSong.stack === 1, 'extras ' + sentSong.stack);
  await p.close();

  // ---- 3. adlibs
  p = await session([['main', 'lead.wav'], ['adlib', 'adlib.wav']]);
  const adOn = await send(p, { backing: true, mute: ['main'] }), adOff = await send(p, { backing: false, mute: ['main'] });
  const tailsOn = [], tailsOff = []; truth.adl.forEach((a) => { const e = a.t0 + a.dur; tailsOn.push(rmsDb(adOn.w.x, adOn.w.sr, e + 0.15, e + 0.7)); tailsOff.push(rmsDb(adOff.w.x, adOff.w.sr, e + 0.15, e + 0.7)); });
  check('an adlib throws an echo that rings after the phrase (≥ 25 dB over the dry version)', median(tailsOn) - median(tailsOff) > 25, 'on ' + median(tailsOn).toFixed(0) + ' dB, off ' + median(tailsOff).toFixed(0) + ' dB');
  check('the status names what the adlib got', /echo throw/.test(adOn.status), adOn.status.slice(-150));
  check('a sung adlib on Auto gets the chorus (stereo)', adOn.w.nc === 2 || /chorus/.test(adOn.status), 'channels ' + adOn.w.nc);
  const adClean = await send(p, { backing: true, mute: ['main'], adlibStyle: 'clean' });
  const tailsClean = truth.adl.map((a) => rmsDb(adClean.w.x, adClean.w.sr, a.t0 + a.dur + 0.15, a.t0 + a.dur + 0.7));
  check('the Clean look adds nothing', median(tailsClean) - median(tailsOff) < 3, 'clean ' + median(tailsClean).toFixed(0) + ' vs off ' + median(tailsOff).toFixed(0));
  const adRadio = await send(p, { backing: true, mute: ['main'], adlibStyle: 'radio' });
  const lowOn = rmsDb(adRadio.w.x, adRadio.w.sr, truth.adl[0].t0 + 0.05, truth.adl[0].t0 + 0.3);
  check('the Radio look keeps the adlib at about the same loudness (within 5 dB)', Math.abs(lowOn - rmsDb(adOff.w.x, adOff.w.sr, truth.adl[0].t0 + 0.05, truth.adl[0].t0 + 0.3)) < 5, lowOn.toFixed(1) + ' dB');
  check('the Radio look says so', /radio filter/.test(adRadio.status));
  await p.close();

  // ---- 4. a harmony built from the lead (empty Harmony lane)
  p = await session([['main', 'lead.wav'], ['harmony', null]]);
  const genOn = await send(p, { backing: true, mute: ['main'] }), genOff = await send(p, { backing: false, mute: ['main'] });
  // a phrase starts after at least 0.4 s of quiet (inside a phrase the earlier note is still sounding, so there is no onset to measure)
  const starts = truth.lead.filter((x, i) => i > 0 && x.t0 - (truth.lead[i - 1].t0 + truth.lead[i - 1].dur) > 0.4);
  const lag = starts.map((x) => (onset(genOn.w, x.t0) - onset(genOff.w, x.t0)) * 1000).filter((v) => !isNaN(v));
  check('a harmony built from the lead comes in a little late, each phrase by a different amount', lag.length >= 3 && lag.every((v) => v > 4 && v < 50) && new Set(lag.map((v) => Math.round(v / 3))).size >= 3, lag.map((v) => v.toFixed(0)).join(', ') + ' ms');
  const gi = perNote(genOn.w, truth.lead).map((m, i) => m - leadMid[i]).filter((v) => !isNaN(v)), gi0 = perNote(genOff.w, truth.lead).map((m, i) => m - leadMid[i]).filter((v) => !isNaN(v));
  check('and still a third above the lead (median within 0.35 semitone of the plain build)', Math.abs(median(gi) - median(gi0)) < 0.35 && median(gi) > 2.5 && median(gi) < 4.5, 'median ' + median(gi).toFixed(2) + ' vs ' + median(gi0).toFixed(2));
  await p.close();


  // ---- 5. the Pipeline's own generated harmony (a single sung vocal): later, with its own room. (the decision is forced: the test beat reads as rap)
  p = await b.newPage({ viewport: { width: 400, height: 900 } });
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text()); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
  await p.evaluate(() => { const o = AutoDecide.mixDecision; AutoDecide.mixDecision = (c) => { const r = o(c); r.harmony = 2; return r; }; });
  await p.setInputFiles('#vocal-input', dir + '/lead.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
  let answered = false, t0 = Date.now(), st;
  for (let i = 0; i < 2400; i++) {
    st = await p.evaluate(() => ({ s: VLAutopilot.state.state, key: !!document.querySelector('#ap-deck .apd-card:not(.is-out) .apd-keypick') }));
    if (st.key && !answered) { await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="guess"]').click()); answered = true; }
    await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const x = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="start"]'); if (x) x.click(); });
    if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break;
    if (Date.now() - t0 > 8 * 60 * 1000) break;
    await p.waitForTimeout(500);
  }
  const summary = await p.evaluate(() => VLAutopilot.state.summary.map(s => s.text)), has = (re) => summary.some(t => re.test(t));
  check('Autopilot finished', st.s === 'done', st.s);
  check('the added harmony says it is a third above the lead', has(/Added a harmony a third above the lead/), (summary.find(t => /Added a harmony/.test(t)) || 'no harmony line').slice(0, 120));
  check('it comes in later, like a second singer', has(/sounds like a second singer and not a copy/));
  check('it has a room of its own and ducks under the lead', has(/Harmonies share one room/) && has(/under the lead while it sings/));
  await p.close();

  console.log(errs.length ? errs.join('\n') : 'no page errors'); if (errs.length) bad++;
  await b.close(); console.log(bad ? '\n' + bad + ' FAILED' : '\nall passed'); process.exit(bad ? 1 : 0);
})();
