// Vocal Sketch "Hear it with your voice" in a real browser at phone width. Needs the app served on :8080 (node vsmix.js).
// Proves: the card shows after a build; the preview plays; the voice is laid on the beat at the right place (checked against the take's own
// onset, not against the code's arithmetic alone); the nudge moves it by exactly the steps shown, in the right direction, and restarts the
// playback; both saves work (mix and beat alone) and the saved files line up (the mix IS the beat plus the voice, in the same time);
// the beat-only file is the beat; nothing throws. It does NOT prove the numbers sound right on a real phone.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const ctxB = await b.newContext({ viewport: { width: 400, height: 860 }, hasTouch: true, isMobile: true });
  const p = await ctxB.newPage(); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text().slice(0, 240)); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);
  const menu = await p.$('#nav-toggle');
  if (menu && await menu.isVisible()) { await menu.click(); await p.waitForTimeout(300); await p.click('.nav-item[data-mode="beatlab"]'); } else await p.click('.mode-btn[data-mode="beatlab"]');
  await p.waitForTimeout(600);
  await p.click('.blux-tab[data-tab="sketch"]'); await p.waitForTimeout(400);

  // a demo take (a recorded saxophone standing in for a voice), then build the beat from it
  await p.evaluate(() => { const c = document.getElementById('vs-count'); if (c && c.checked) { c.checked = false; c.dispatchEvent(new Event('change')); } });
  await p.locator('#vs-demo').scrollIntoViewIfNeeded(); await p.click('#vs-demo');
  for (let i = 0; i < 80; i++) { const st = await p.evaluate(() => { const t = VocalSketch.state.takes[0]; return t && t.state; }); if (st === 'ready') break; await p.waitForTimeout(500); }
  check('the demo take is ready', await p.evaluate(() => VocalSketch.state.takes[0] && VocalSketch.state.takes[0].state === 'ready'));
  check('the card and the bar are hidden before a build', await p.evaluate(() => document.getElementById('vs-mixcard').hidden && !!document.getElementById('vs-hearlink').closest('.vs-hearlink').hidden));
  await p.locator('#vs-build').scrollIntoViewIfNeeded(); await p.click('#vs-build');
  for (let i = 0; i < 80; i++) { if (await p.evaluate(() => !document.getElementById('vs-mixcard').hidden && !!(window.current && current.vocalSketch))) break; await p.waitForTimeout(500); }
  check('after a build the "Hear it with your voice" card shows', await p.evaluate(() => !document.getElementById('vs-mixcard').hidden));
  // a build lands on the Beat tab: the card is in the Sketch tab, so the way to it must be on the screen the person is looking at
  const land = await p.evaluate(() => { const l = document.getElementById('vs-hearlink'), bar = l && l.closest('.vs-hearlink'), r = bar && bar.getBoundingClientRect(); return { tab: window.VLBLUX && VLBLUX.tab(), linkShown: !!(bar && !bar.hidden && bar.offsetParent), btnH: l ? Math.round(l.getBoundingClientRect().height) : 0, cardShown: !!document.getElementById('vs-mixcard').offsetParent, wide: r ? r.right <= innerWidth + 1 : false }; });
  check('after a build (on the Beat tab) a "Hear it with your voice" bar leads to the preview', land.tab === 'beat' && land.linkShown && !land.cardShown && land.btnH >= 44 && land.wide, JSON.stringify(land));

  // capture what the Save buttons hand to the browser
  await p.evaluate(() => { window.__saved = []; window.downloadBlob = (blob, name) => { window.__saved.push({ blob, name }); }; });

  // play
  await p.click('#vs-hearlink');                      // the bar opens card 5 and starts the preview
  for (let i = 0; i < 120; i++) { if (await p.evaluate(() => !!VocalSketch._mix.src)) break; await p.waitForTimeout(500); }
  check('the bar took the person to the Sketch tab with the card in view', await p.evaluate(() => VLBLUX.tab() === 'sketch' && !!document.getElementById('vs-mixcard').offsetParent));
  const play = await p.evaluate(() => ({ playing: !!VocalSketch._mix.src, stopEnabled: !document.getElementById('vs-mixstop').disabled, say: document.getElementById('vs-mixstatus').textContent, nudge: VocalSketch._mix.nudge, label: document.getElementById('vs-nudgeval').value, beatLen: VocalSketch._mix.beat && VocalSketch._mix.beat.length }));
  check('Hear my voice with the beat starts playing', play.playing && play.stopEnabled && /Playing/.test(play.say), JSON.stringify({ say: play.say, nudge: play.nudge }));
  check('the nudge starts at +10 ms and the box says so', play.nudge === 10 && play.label === '+10 ms', play.label);

  // where does the voice land? onset of the placed voice against the take's own onset plus the placement
  const place = await p.evaluate(() => {
    const V = VocalSketch, M = V._mix, rate = M.beat.sampleRate, beat = M.forBeat, barSec = 60 / beat.bpm * 4;
    const entries = beat.vocalSketch.entries; let start = 0, idx = -1; for (let i = 0; i < entries.length; i++) { if (entries[i][2] === 0 && idx < 0) { idx = i; break; } start += entries[i][1]; }
    const t = V.state.takes[0], hi = t.hi || { x: t.pcm, sr: 16000 };
    const onset = (x, sr) => { let pk = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pk) pk = a; } const w = Math.max(1, Math.round(sr * 0.005)); for (let i = 0; i + w < x.length; i += w) { let e = 0; for (let j = 0; j < w; j++) e += x[i + j] * x[i + j]; if (Math.sqrt(e / w) > 0.1 * pk) return i / sr; } return null; };
    const at = n => { const old = M.nudge; M.nudge = n; const v = V._placeVoice(beat, rate, true); M.nudge = old; return onset(v, rate); };
    const raw = onset(hi.x, hi.sr);
    const expectedShift = start * barSec + 10 / 1000 - (t.offset || 0);
    return { idx, start, barSec, raw, offset: t.offset || 0, placed10: at(10), placed30: at(30), placedM10: at(-10), expectedShift, voiceFound: at(10) !== null };
  });
  check('the take sits in one part of the song', place.idx >= 0 && place.voiceFound, 'part ' + place.idx + ' starts at bar ' + place.start);
  const gotShift = place.placed10 - place.raw;
  check('the voice is laid where the part starts (+nudge, minus the take\'s bar-1 offset)', Math.abs(gotShift - place.expectedShift) < 0.02, 'got ' + gotShift.toFixed(4) + ' s, expected ' + place.expectedShift.toFixed(4) + ' s');
  check('+20 ms of nudge moves the voice by 20 ms', Math.abs((place.placed30 - place.placed10) - 0.020) < 0.002, ((place.placed30 - place.placed10) * 1000).toFixed(2) + ' ms');
  check('the left arrow (voice earlier) moves it earlier by 20 ms', Math.abs((place.placed10 - place.placedM10) - 0.020) < 0.002, ((place.placed10 - place.placedM10) * 1000).toFixed(2) + ' ms');

  // the nudge buttons: 10 ms a tap, the box follows, the playing preview restarts
  const before = await p.evaluate(() => { window.__src = VocalSketch._mix.src; return { n: VocalSketch._mix.nudge }; });
  await p.click('#vs-nudgep'); await p.waitForTimeout(200); await p.click('#vs-nudgep');
  for (let i = 0; i < 60; i++) { if (await p.evaluate(() => VocalSketch._mix.src && VocalSketch._mix.src !== window.__src)) break; await p.waitForTimeout(250); }
  const nd = await p.evaluate(() => ({ n: VocalSketch._mix.nudge, label: document.getElementById('vs-nudgeval').value, restarted: !!VocalSketch._mix.src && VocalSketch._mix.src !== window.__src }));
  check('two taps of the right arrow add 20 ms and show it', nd.n === before.n + 20 && nd.label === '+30 ms', nd.label);
  check('changing the nudge restarts the playing preview', nd.restarted);
  await p.click('#vs-nudgem'); await p.waitForTimeout(100); await p.click('#vs-nudgem');
  const nd2 = await p.evaluate(() => VocalSketch._mix.nudge); check('the left arrow takes it back', nd2 === 10, String(nd2));
  const clamp = await p.evaluate(() => { const M = VocalSketch._mix; M.nudge = 495; document.getElementById('vs-nudgep').click(); document.getElementById('vs-nudgep').click(); const hi = M.nudge; M.nudge = -495; document.getElementById('vs-nudgem').click(); document.getElementById('vs-nudgem').click(); const lo = M.nudge; M.nudge = 10; document.getElementById('vs-nudgeval').value = '+10 ms'; return { hi, lo }; });
  check('the nudge stops at +500 and -500 ms', clamp.hi === 500 && clamp.lo === -500, JSON.stringify(clamp));
  await p.click('#vs-mixstop'); await p.waitForTimeout(200);
  check('Stop stops it', await p.evaluate(() => !VocalSketch._mix.src && document.getElementById('vs-mixstop').disabled));

  // both saves
  await p.locator('#vs-mixsave').scrollIntoViewIfNeeded(); await p.click('#vs-mixsave');
  for (let i = 0; i < 60; i++) { if (await p.evaluate(() => window.__saved.length >= 1)) break; await p.waitForTimeout(250); }
  await p.click('#vs-beatsave');
  for (let i = 0; i < 60; i++) { if (await p.evaluate(() => window.__saved.length >= 2)) break; await p.waitForTimeout(250); }
  const files = await p.evaluate(async () => {
    const out = { names: window.__saved.map(s => s.name) };
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const dec = async s => { const ab = await s.blob.arrayBuffer(); const buf = await c.decodeAudioData(ab); return { buf, bytes: ab.byteLength }; };
    const mix = await dec(window.__saved[0]), only = await dec(window.__saved[1]), M = VocalSketch._mix, beat = M.beat, rate = beat.sampleRate;
    const voice = VocalSketch._placeVoice(M.forBeat, rate, true);
    const mx = mix.buf.getChannelData(0), bo = only.buf.getChannelData(0), b0 = beat.getChannelData(0);
    // the beat-only file is the beat (16-bit rounding only)
    let d = 0; for (let i = 0; i < Math.min(bo.length, b0.length); i += 7) d = Math.max(d, Math.abs(bo[i] - b0[i]));
    // where the voice is silent, the mix is the beat times one gain; fit that gain, then the rest must be the voice
    let num = 0, den = 0; const quiet = i => i >= voice.length || Math.abs(voice[i]) < 1e-5;
    // (only samples well away from the voice: 1 s margin)
    const active = new Uint8Array(Math.ceil(mx.length / 4410) + 1); for (let i = 0; i < voice.length; i++) if (Math.abs(voice[i]) >= 1e-5) active[Math.floor(i / 4410)] = 1;
    const far = i => { const k = Math.floor(i / 4410); for (let j = Math.max(0, k - 10); j <= Math.min(active.length - 1, k + 10); j++) if (active[j]) return false; return true; };
    let nfar = 0; for (let i = 0; i < Math.min(mx.length, b0.length); i += 3) if (far(i)) { num += mx[i] * b0[i]; den += b0[i] * b0[i]; nfar++; }
    const g = den > 0 ? num / den : 0;
    let res = 0, vv = 0, rv = 0, rr = 0; for (let i = 0; i < Math.min(mx.length, b0.length, voice.length); i += 3) { if (quiet(i)) continue; const r = mx[i] - g * b0[i]; res += r * voice[i]; rr += r * r; vv += voice[i] * voice[i]; }
    let err = 0, tot = 0; for (let i = 0; i < Math.min(mx.length, b0.length); i += 3) if (far(i)) { const r = mx[i] - g * b0[i]; err += r * r; tot += mx[i] * mx[i]; }
    return { names: out.names, mixLen: mx.length, onlyLen: bo.length, beatLen: b0.length, rate: mix.buf.sampleRate, beatRate: rate, beatOnlyMaxDiff: d, g, nfar, corrVoice: res / Math.sqrt(Math.max(1e-30, vv * rr)), farResidualDb: 10 * Math.log10((err + 1e-30) / (tot + 1e-30)), mixPeak: (() => { let p = 0; for (let i = 0; i < mx.length; i++) p = Math.max(p, Math.abs(mx[i])); return p; })() };
  });
  check('two files were saved, named like the normal export', files.names.length === 2 && /-with-voice\.wav$/.test(files.names[0]) && /\.wav$/.test(files.names[1]) && !/-with-voice/.test(files.names[1]), files.names.join(' | '));
  check('both files are exactly the same length (they start together and end together)', files.mixLen === files.onlyLen && files.rate === files.beatRate, files.mixLen + ' vs ' + files.onlyLen + ' frames @ ' + files.rate);
  check('that length is the sound plus a short tail, not the whole silent render', files.mixLen <= files.beatLen + 1 && files.mixLen > 0.5 * files.beatLen, files.mixLen + ' of ' + files.beatLen + ' (' + (files.mixLen / files.rate).toFixed(2) + ' s)');
  check('the beat-alone file is the beat (16-bit rounding only)', files.beatOnlyMaxDiff < 0.001, 'max difference ' + files.beatOnlyMaxDiff.toFixed(5));
  check('far from the voice the saved mix is the beat times one gain', files.nfar > 1000 && files.farResidualDb < -30, files.farResidualDb.toFixed(1) + ' dB residual over ' + files.nfar + ' samples, gain ' + files.g.toFixed(3));
  check('what is left on top of the beat is the voice, in the same time (the nudge is in the saved file)', files.corrVoice > 0.85, 'correlation ' + files.corrVoice.toFixed(3));
  check('the saved mix does not clip', files.mixPeak <= 0.95, 'peak ' + files.mixPeak.toFixed(3));

  // phone width: no sideways scrolling, tap targets
  const lay = await p.evaluate(() => { const c = document.getElementById('vs-mixcard'), r = c.getBoundingClientRect(); const btn = [...c.querySelectorAll('button')].map(x => ({ id: x.id, h: Math.round(x.getBoundingClientRect().height), w: Math.round(x.getBoundingClientRect().width) })); return { sw: c.scrollWidth, cw: c.clientWidth, right: Math.round(r.right), vw: innerWidth, btn }; });
  check('no sideways scrolling in the card at 400 px', lay.sw <= lay.cw + 1 && lay.right <= lay.vw + 1, JSON.stringify({ sw: lay.sw, cw: lay.cw, right: lay.right }));
  check('the buttons are at least 40 px tall', lay.btn.every(x => x.h >= 40), lay.btn.map(x => x.id + ':' + x.h).join(' '));

  check('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close(); process.exit(bad ? 1 : 0);
})();
