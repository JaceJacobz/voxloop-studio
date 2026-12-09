// A quiet phone take with hiss, through the real Autopilot (v2.29.1).  A real BandLab/phone recording came out of Voxloop worse than it went in:
// the cleaner called its hiss "already clean" (the floor was low in absolute terms) and the compressors then lifted the hiss between lines by
// ~29 dB while the singing rose ~17 dB. Checks, on a synthetic take like that (singing ~-32 dBFS, hiss -50 dBFS) and on a really clean one (-88 dBFS):
//   - the noisy take is cleaned, and after the compressors the singing still sits at least 18 dB over the hiss (it was ~13 before the fix)
//   - the clean take is left alone: no noise guard line, the gap it had is kept
//   - no page errors; the guard says what it did, in words
// Needs the app served on :8080.   node noisypipe.js   (about 2 minutes: run it in the background)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs'), path = require('path'), S = require(path.join(__dirname, '../synth-voice'));
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
function wav(x, sr) { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2); return b; }
function take(hissDb) {
  const sr = 44100, v = S.render(S.sung(130, 7, 12), { tract: 1, seed: 3, noise: 0 }).x, seg = Math.round(3 * sr), gap = Math.round(0.8 * sr), phrases = 8, out = new Float32Array(seg * phrases + gap * (phrases + 1));
  for (let k = 0; k < phrases; k++) out.set(v.subarray(Math.round(1 * sr), Math.round(1 * sr) + seg), gap + k * (seg + gap));
  let e = 0, n = 0; for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > 1e-4) { e += out[i] * out[i]; n++; }
  const k = Math.pow(10, -32 / 20) / Math.sqrt(e / n), nz = Math.pow(10, hissDb / 20) * Math.sqrt(3); let s = 11;
  for (let i = 0; i < out.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; out[i] = out[i] * k + (s / 4294967296 * 2 - 1) * nz; }
  return wav(out, sr);
}
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  for (const [tag, hiss] of [['noisy', -50], ['clean', -88]]) {
    const dir = '/tmp/e2e_noisypipe_' + tag; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/vocal.wav', take(hiss));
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
    // what the compressors leave: the gap under the singing right after them, and right before them
    await p.evaluate(() => { window.__gap = {}; const takeGap = (channels) => { const n = channels[0].length, N = 2048, rms = [];   // the same reading as the mix step's (js/automix-vl.js takeGap)
        for (let s = 0; s + N <= n; s += 1024) { let e = 0; for (const x of channels) for (let i = s; i < s + N; i += 2) e += x[i] * x[i]; const r = Math.sqrt(e / (N / 2) / channels.length); if (r > 1e-6) rms.push(r); }
        if (rms.length < 30) return null; rms.sort((a, b) => a - b); const q = Math.max(5, Math.floor(rms.length * 0.1)); let nz = 0; for (let i = 0; i < q; i++) nz += rms[i]; nz /= q; return { gapDb: 20 * Math.log10(rms[Math.floor(rms.length * 0.9)] / nz) }; };
      const S = window.VLStudio, oP = S.prepareVocal.bind(S), oF = S.finishVocal.bind(S), ch = (b) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
      S.prepareVocal = function (v, o) { const r = oP(v, o); const g = takeGap(ch(r.buffer)); if (g) window.__gap.before = g.gapDb; return r; };
      S.finishVocal = function (v, o) { const r = oF(v, o); const g = takeGap(ch(r.buffer)); if (g) window.__gap.firstAfter = g.gapDb; return r; }; });
    await p.setInputFiles('#vocal-input', dir + '/vocal.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
    let st = {}, t0 = Date.now();
    for (let i = 0; i < 1500; i++) {
      st = await p.evaluate(() => ({ s: VLAutopilot.state.state, e: VLAutopilot.state.error }));
      await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const bt = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="guess"], .apd-card.is-in [data-id="auto"], .apd-card.is-in [data-id="continue"], .apd-card.is-in .apd-primary'); if (bt) bt.click(); });
      if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break; await p.waitForTimeout(400);
    }
    const R = await p.evaluate(() => ({ lines: (VLState.mixReport && VLState.mixReport.lines) || [], gap: window.__gap, mix: !!VLState.mixBuffer }));
    const guard = R.lines.filter(l => /Noise guard|Compressed less|Turned the pauses down|Turned the pauses between/.test(l));
    console.log('     ' + tag + ' (' + ((Date.now() - t0) / 1000).toFixed(0) + 's): gap before the compressors ' + (R.gap.before || 0).toFixed(1) + ' dB, after ' + (R.gap.firstAfter || 0).toFixed(1) + ' dB\n       ' + guard.map(l => l.slice(0, 200)).join('\n       '));
    ok(tag + ' Autopilot finished and made a mix', st.s === 'done' && R.mix, st.s + ' ' + (st.e || ''));
    if (tag === 'noisy') {
      // v2.29.2: this take's hiss is white, so the new top-end step (calmSizzle) already turns part of it down before the compressors; the guard
      // then has less to do. What matters is where the gap ends up: if the compressors left it short the guard must say so and act, and either way
      // the singing must end at least 18 dB over the hiss.
      const afterFirst = R.gap.firstAfter;
      if (guard.length) {
        ok(tag + ' the compressors had closed the gap, and the guard said so in the report', guard.some(l => /^Noise guard: after the compressors the background was only \d+ dB under the singing \(it was \d+ dB before\)/.test(l)), guard.length + ' lines');
        ok(tag + ' and then did something about it (compressed less and/or turned the pauses down)', guard.some(l => /^Compressed less|^Turned the pauses/.test(l)));
      } else {
        ok(tag + ' the guard stayed quiet only because the gap after the compressors was already fine (23 dB or more)', afterFirst >= 23, afterFirst.toFixed(1) + ' dB');
      }
      const said = guard.map(l => (l.match(/(\d+) dB under the singing\)?\.?$/) || [])[1]).filter(Boolean).map(Number).pop();
      const now = said != null ? said : afterFirst;
      ok(tag + ' the singing ends at least 18 dB over the hiss', now >= 18, now + ' dB');
    } else {
      ok(tag + ' a clean take is left alone: no noise guard line', guard.length === 0, guard.join(' | ').slice(0, 160));
    }
    ok(tag + ' no page errors', errs.length === 0, errs.join(' | '));
    await p.close();
  }
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all checks passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
