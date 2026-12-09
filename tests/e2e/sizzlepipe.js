// A phone take with steady hiss on the very top while singing, through the real Autopilot (v2.29.2).  A real BandLab/phone take had a constant
// noise-like band at 8-14 kHz that was there only while the singer sang (digital silence between the phrases), so nothing in the chain could see it:
// the gap measures read the silence, the top-end measure stops at 9 kHz, the EQ added "air" on top, and the mix's 10-16 kHz was dominated by the voice.
// Checks, on a synthetic take like that (steady 8-14 kHz noise gated to the phrases, loud enough to read about -21 dB like the two real phone takes) and on a clean one:
//   - the hissy take: Autopilot finishes, the report says the top hisses and what was done, and after the vocal polish the 8-14 kHz band reads far lower
//   - the clean take: no such line, and the top is not changed by the polish
//   - no page errors
// Needs the app served on :8080.   node sizzlepipe.js   (about 2 minutes: run it in the background)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs'), path = require('path'), S = require(path.join(__dirname, '../synth-voice'));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
function wav(x, sr) { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2); return b; }
function take(hissRelDb) {
  const sr = 44100, v = S.render(S.sung(130, 7, 12), { tract: 1, seed: 3, noise: 0 }).x, seg = Math.round(3 * sr), gap = Math.round(0.8 * sr), phrases = 8, out = new Float32Array(seg * phrases + gap * (phrases + 1));
  for (let k = 0; k < phrases; k++) out.set(v.subarray(Math.round(1 * sr), Math.round(1 * sr) + seg), gap + k * (seg + gap));
  let e = 0, n = 0; for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 1e-4) { e += out[i] * out[i]; n++; }
  const k = Math.pow(10, -24 / 20) / Math.sqrt(e / n); for (let i = 0; i < out.length; i++) out[i] *= k;
  if (hissRelDb != null) {
    // steady noise in 8-14 kHz (white noise through two 2nd-order high-passes and low-passes), only inside the phrases, hissRelDb under the body of the voice
    const bq = (x, type, f) => { const w = 2 * Math.PI * f / sr, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2 / 1, a0 = 1 + al, y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      const b0 = type === 'hp' ? (1 + c) / 2 / a0 : (1 - c) / 2 / a0, b1 = type === 'hp' ? -(1 + c) / a0 : (1 - c) / a0, a1 = -2 * c / a0, a2 = (1 - al) / a0;
      for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; } return y; };
    let sd = 5; const w = new Float32Array(out.length); for (let i = 0; i < w.length; i++) { sd = (sd * 1664525 + 1013904223) >>> 0; w[i] = sd / 4294967296 * 2 - 1; }
    const hiss = bq(bq(bq(bq(w, 'hp', 8000), 'hp', 8000), 'lp', 14000), 'lp', 14000);
    let eb = 0, eh = 0, c = 0; for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 1e-4) { eb += out[i] * out[i]; eh += hiss[i] * hiss[i]; c++; }
    const kk = Math.pow(10, hissRelDb / 20) * Math.sqrt(eb / eh);
    for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 1e-4) out[i] += hiss[i] * kk;
  }
  return wav(out, sr);
}
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  for (const [tag, hiss] of [['hissy', -32], ['clean', null]]) {
    const dir = '/tmp/e2e_sizzlepipe_' + tag; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/vocal.wav', take(hiss));
    const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = [];
    p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource|ERR_TUNNEL/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 200)); });
    await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
    const b64 = await p.evaluate(async () => {
      const mul = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const real = Math.random; Math.random = mul(7); const beat = generatePattern('afrobeats', { style: 'afropop', structure: 'short' }); Math.random = real;
      const base = currentRenderSettings(), trim = {}, autos = {}; TRACK_ORDER.forEach(n => { trim[n] = 0; autos[n] = 0; }); await ensureBeatSound(beat.sound);
      const buf = await renderSongBuffer(beat, Object.assign({}, base, { trim, autos, isAudible: () => true, fxOn: false }));
      const ab = encodeWav([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate, 16, 1), u = new Uint8Array(ab.buffer || ab);
      let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
    });
    fs.writeFileSync(dir + '/beat.wav', Buffer.from(b64, 'base64'));
    // the top-end reading of the vocal going into the polish and coming out of it (8-14 kHz against 0.3-3 kHz, p25 over the singing)
    await p.evaluate(() => { window.__siz = {}; const S = window.VLStudio, oP = S.prepareVocal.bind(S), ch = (b) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
      S.prepareVocal = function (v, o) { const m0 = S.engine.sizzleReading(ch(v), v.sampleRate); const r = oP(v, o); const m1 = S.engine.sizzleReading(ch(r.buffer), r.buffer.sampleRate); window.__siz = { before: m0 && m0.p25Db, after: m1 && m1.p25Db, applied: !!(r.details && r.details.sizzle && r.details.sizzle.applied), cutDb: r.details && r.details.sizzle && r.details.sizzle.cutDb }; return r; }; });
    await p.setInputFiles('#vocal-input', dir + '/vocal.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
    let st = {}, t0 = Date.now();
    for (let i = 0; i < 1500; i++) {
      st = await p.evaluate(() => ({ s: VLAutopilot.state.state, e: VLAutopilot.state.error }));
      await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const bt = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="guess"], .apd-card.is-in [data-id="auto"], .apd-card.is-in [data-id="continue"], .apd-card.is-in .apd-primary'); if (bt) bt.click(); });
      if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break; await p.waitForTimeout(400);
    }
    const R = await p.evaluate(() => ({ lines: (VLState.mixReport && VLState.mixReport.lines) || [], siz: window.__siz, mix: !!VLState.mixBuffer }));
    const said = R.lines.filter(l => /hisses the whole time you sing/.test(l));
    console.log('     ' + tag + ' (' + ((Date.now() - t0) / 1000).toFixed(0) + 's): top-end reading into the polish ' + (R.siz.before == null ? '?' : R.siz.before.toFixed(1)) + ' dB, out of it ' + (R.siz.after == null ? '?' : R.siz.after.toFixed(1)) + ' dB, cut ' + (R.siz.cutDb || 0) + ' dB\n       ' + said.join(' | ').slice(0, 220));
    ok(tag + ' Autopilot finished and made a mix', st.s === 'done' && R.mix, st.s + ' ' + (st.e || ''));
    if (tag === 'hissy') {
      ok(tag + ' the hiss was seen, and reads like the real phone takes did (-24 to -18 dB going in)', R.siz.before > -24 && R.siz.before < -18, String(R.siz.before));
      ok(tag + ' the report says the top hisses, in words', said.length === 1 && /Turned everything above about 8 kHz down by/.test(said[0]) && /did not add "air"/.test(said[0]), said[0] || 'no line');
      ok(tag + ' and after the polish it reads at or below -27 dB (a clean voice is far lower)', R.siz.after <= -27, String(R.siz.after));
    } else {
      ok(tag + ' a clean take is left alone: no hiss line, nothing cut', said.length === 0 && !R.siz.applied, said.join(' | ').slice(0, 160));
      ok(tag + ' and it still reads far under the trigger (-27) after the polish', R.siz.after < -30, R.siz.before.toFixed(1) + ' -> ' + R.siz.after.toFixed(1));
    }
    ok(tag + ' no page errors', errs.length === 0, errs.join(' | '));
    await p.close();
  }
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all checks passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
