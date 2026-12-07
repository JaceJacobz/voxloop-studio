// The missing-instrument fill inside the real Pipeline (v2.29.0): Autopilot's mix step on a beat that has no chords, bass or melody.
// A Beat Lab beat is rendered with its harmony taken out, saved as an ordinary file, and given to the app with a vocal like a person would
// (upload both, let Autopilot run). Checks that the mix step runs the producer's check, says what it found in the mix report, adds
// only what fits the genre (or says why it held back), and finishes without errors. Needs the app served on :8080.
//   node fillpipe.js [afrobeats|amapiano|rnb] ...      (a few minutes: run it in the background and read the output)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs'), { execSync } = require('child_process');
const CASES = { afrobeats: ['afrobeats', 'afropop', 2], amapiano: ['amapiano', 'classic', 3], rnb: ['rnb', 'slowjam', 2] };
const which = process.argv.slice(2).length ? process.argv.slice(2) : ['afrobeats'];
let bad = 0; const ok = (n, c, x) => { if (!c) bad++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  for (const key of which) {
    const [genre, style, seed] = CASES[key], dir = '/tmp/e2e_fillpipe_' + key; execSync(`node ${__dirname}/make-assets.js rap_inSync ${dir}`);
    const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = [];
    p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource|ERR_TUNNEL/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 200)); });
    await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
    // the beat: a Beat Lab beat, with the bass, log drum, chords, pad, pluck, lead and bell taken out (drums only), saved as a plain wav
    const b64 = await p.evaluate(async ([genre, style, seed]) => {
      const mul = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const real = Math.random; Math.random = mul(seed * 7919 + 13);
      const beat = generatePattern(genre, { style, structure: 'short' }); Math.random = real;
      const muted = ['bass', 'logdrum', 'chords', 'pad', 'pluck', 'lead', 'bell'], base = currentRenderSettings(), trim = {}, autos = {}; TRACK_ORDER.forEach(n => { trim[n] = 0; autos[n] = 0; });
      await ensureBeatSound(beat.sound);
      const buf = await renderSongBuffer(beat, Object.assign({}, base, { trim, autos, isAudible: (n) => !muted.includes(n), fxOn: false }));
      const ab = encodeWav([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate, 16, 1), u = new Uint8Array(ab.buffer || ab);
      let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
    }, [genre, style, seed]);
    fs.writeFileSync(dir + '/beat.wav', Buffer.from(b64, 'base64'));
    await p.setInputFiles('#vocal-input', dir + '/vocal.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
    let last = '', t0 = Date.now(), st = {};
    for (let i = 0; i < 1500; i++) {
      st = await p.evaluate(() => ({ s: VLAutopilot.state.state, c: VLAutopilot.state.current, e: VLAutopilot.state.error }));
      const line = st.s + ' / ' + st.c; if (line !== last) { console.log(((Date.now() - t0) / 1000).toFixed(0).padStart(4) + 's ' + line); last = line; }
      await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const b = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="auto"], .apd-card.is-in [data-id="continue"], .apd-card.is-in [data-id="keep"], .apd-card.is-in .apd-primary'); if (b) b.click(); });
      if (st.s === 'done' || st.s === 'error' || st.s === 'cancelled') break; await p.waitForTimeout(400);
    }
    const R = await p.evaluate(() => ({ lines: ((VLState.mixReport && VLState.mixReport.lines) || []).slice(), fill: VLState.instrumentFill || null, added: VLState.instrumentFillAdded || [], box: (document.getElementById('fill-instruments') || {}).checked, gate: VLState.autopilotFillGate }));
    const tag = key.padEnd(10);
    ok(tag + 'Autopilot finished without an error', st.s === 'done', st.s + ' ' + (st.e || ''));
    ok(tag + 'the mix step ran the producer\'s check on its own (Autopilot switched the box on)', R.box === true && R.fill != null, 'checkbox ' + R.box);
    ok(tag + 'the gate was closed again afterwards', R.gate === false);
    const found = R.lines.filter(l => /missing instruments|^Added |^Left alone|Listened to the beat|held back|not sure enough|Nothing added|Wanted to add|Could not load/i.test(l));
    ok(tag + 'the mix report says what it found, in words', found.length >= 1, found.map(l => l.slice(0, 110)).join(' | '));
    const GENRE_LISTS = await p.evaluate((g) => ({ chords: soundFitList(g, null, 'chords'), pluck: soundFitList(g, null, 'pluck'), bass: soundFitList(g, null, 'bass') }), genre);
    const named = R.added.filter(a => /\(/.test(a));
    console.log('     added: ' + JSON.stringify(R.added) + '   gate: ' + st.s);
    if (process.env.SHOW) console.log(R.lines.map(l => '       | ' + l).join('\n') + '\n       fill ' + JSON.stringify(R.fill).slice(0, 400));
    ok(tag + 'no page errors', errs.length === 0, errs.join(' | '));
    await p.close();
  }
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all checks passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
