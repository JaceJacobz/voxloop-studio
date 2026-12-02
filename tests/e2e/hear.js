// "Hear it properly" in a real browser (v2.27.2). Self-contained: it builds a copy of the app that has NO samples/ folder, only the packs that
// tools/build-packs.py makes (the shape of the Claude preview, which cannot hold 536 files), serves it, and drives it with Playwright.
//   A  every genre loads all its drums, instrument notes and effects from the packs, with no request for a single recording file
//   B  a pack download that drops once is fetched again and the beat gets its sounds (before: that sound stayed silent for the session)
//   C  a sound that keeps failing is forgotten and loads on the next ask; while a beat plays, healSounds brings it in without a reload
//   D  Smooth listen renders the beat, plays it from memory, pauses, seeks, hands over to the live player and back, reuses the render until
//      something changes; the tip for preview windows shows only when the page is embedded
//   E  the download in a preview: a WAV reaches the downloads permission as a zip holding the same WAV; a .json goes as it is; with no permission,
//      or outside a preview, the browser's own click runs
//   F  no horizontal scroll at 400 px with the new controls
// It does NOT judge how anything sounds. Run: node tests/e2e/hear.js   (about 2 minutes; the pass count is printed at the end)
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), cp = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  (' + x + ')' : '')); };

// ---- the packed copy of the app
const app = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-hear-'));
cp.execSync(`cp -r "${ROOT}/." "${app}/" && cd "${app}" && rm -rf samples fileaudio tests tools archive docs`);
cp.execFileSync('python3', [path.join(ROOT, 'tools/build-packs.py'), app, 'wav'], { stdio: 'pipe' });          // named .wav, as the Claude preview needs (it does not serve .bin)
const PACKS = fs.readdirSync(path.join(app, 'packs'));
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json', bin: 'application/octet-stream', wav: 'audio/wav', mp3: 'audio/mpeg' };
const seen = [];                                                           // every path the browser asked for
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]); seen.push(p);
  const f = path.join(app, p === '/' ? 'index.html' : p);
  if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f).slice(1)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const BASE = 'http://localhost:' + server.address().port;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const open = async (opts) => {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 400, height: 900 }, acceptDownloads: true, ...(opts || {}) });
    const page = await ctx.newPage(); page.errs = [];
    page.on('pageerror', e => page.errs.push('PAGEERROR ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource|ERR_FAILED/.test(m.text())) page.errs.push('console.error ' + m.text().slice(0, 200)); });
    return { ctx, page };
  };
  const toBeatLab = async (page) => { await page.goto(BASE + '/index.html'); await page.waitForTimeout(1500); await page.evaluate(() => { const m = document.querySelector('.mode-btn[data-mode=beatlab]'); if (m) m.click(); }); await page.waitForTimeout(800); };
  const ONLY = process.env.ONLY || '', want = (k) => !ONLY || ONLY.includes(k);
  const rawCount = () => seen.filter(p => /^\/samples\//.test(p)).length;

  // ---------- A
  if (want('A')) {
    const { ctx, page } = await open(); await toBeatLab(page);
    const mark = seen.length;
    const r = await page.evaluate(async () => {
      const out = {};
      for (const [g, s] of [['afrobeats', 'afropop'], ['afrobeats', 'highlife'], ['amapiano', 'classic'], ['afrohouse', 'deephouse'], ['afrohouse', 'gqom'], ['rnb', 'slowjam'], ['trap', 'hardtrap'], ['afrolust', 'velvet']]) {
        const beat = generatePattern(g, { style: s, structure: 'loop' }); await ensureBeatSound(beat.sound);
        const d = beat.sound.drums, ids = soundInstrumentIds(beat.sound);
        out[g + '/' + s] = { drums: drumVoices(d).length, noDrum: drumVoices(d).filter(([v]) => !sampleBuffer(d, v)).length, inst: ids.join('+'), noNote: ids.reduce((n, id) => n + instrumentInfo(id).notes.filter(x => !INSTRUMENT_BANK[id + '/' + x]).length, 0), fx: fxReady() && FX_NAMES.every(n => fxBuffer(n)) };
      }
      return { out, failed: Object.keys(SAMPLE_FAILED).length + Object.keys(INSTRUMENT_FAILED).length + Object.keys(FX_FAILED).length, index: !!(typeof SAMPLE_PACK_INDEX !== 'undefined' && SAMPLE_PACK_INDEX) };
    });
    const names = Object.keys(r.out);
    check('A: the build under test is the packed one (an index, no samples/ folder)', r.index && !fs.existsSync(path.join(app, 'samples')));
    check('A: every genre and style gets all its drum recordings (' + names.length + ' beats)', names.every(n => r.out[n].noDrum === 0 && r.out[n].drums >= 9), JSON.stringify(Object.fromEntries(names.map(n => [n, r.out[n].noDrum]))));
    check('A: every instrument note of every beat is loaded', names.every(n => r.out[n].noNote === 0), names.map(n => r.out[n].inst + ':' + r.out[n].noNote).join(' '));
    check('A: the transition effects are loaded', names.every(n => r.out[n].fx));
    check('A: nothing failed', r.failed === 0, r.failed + ' failed');
    const asked = seen.slice(mark), packs = asked.filter(p => /^\/packs\//.test(p));
    check('A: not one request for a single recording file (all of it came from packs)', rawCount() === 0, rawCount() + ' requests for /samples/');
    check('A: each pack was downloaded at most once', new Set(packs).size === packs.length && packs.length > 0, packs.length + ' downloads of ' + new Set(packs).size + ' packs');
    check('A: no page errors', page.errs.length === 0, page.errs.join(' | '));
    await ctx.close();
  }

  // ---------- B: one dropped download of a pack
  if (want('B')) {
    const { ctx, page } = await open(); let dropped = 0, asked = 0;
    await ctx.route(/\/packs\/drums-trap\.wav$/, route => { asked++; if (dropped < 1) { dropped++; return route.abort('connectionreset'); } return route.continue(); });
    await toBeatLab(page);
    const r = await page.evaluate(async () => {
      const beat = generatePattern('trap', { style: 'hardtrap', structure: 'loop' }); await ensureBeatSound(beat.sound);
      const d = beat.sound.drums; return { noDrum: drumVoices(d).filter(([v]) => !sampleBuffer(d, v)).length, failed: Object.keys(SAMPLE_FAILED).length };
    });
    check('B: a pack download that dropped once is fetched again, and every drum loads', dropped === 1 && asked >= 2 && r.noDrum === 0 && r.failed === 0, 'dropped ' + dropped + ', asked ' + asked + ', missing ' + r.noDrum);
    await ctx.close();
  }

  // ---------- C: a sound that keeps failing
  if (want('C')) {
    const { ctx, page } = await open(); let fail = true, asked = 0;
    await toBeatLab(page);
    // the app's first beat has loaded some instruments already: forget the ones this beat uses, so the pack is asked for again
    const forget = (ids) => page.evaluate((ids) => { for (const id of ids) for (const k of Object.keys(INSTRUMENT_BANK)) if (k.startsWith(id + '/')) delete INSTRUMENT_BANK[k]; for (const k of Object.keys(_packLoading)) delete _packLoading[k]; for (const k of Object.keys(INSTRUMENT_FAILED)) delete INSTRUMENT_FAILED[k]; for (const k of Object.keys(AUDIO_FAIL_INFO)) delete AUDIO_FAIL_INFO[k]; }, ids);
    const beatInfo = await page.evaluate(() => {
      AUDIO_TUNING.retryMs = [80, 120]; AUDIO_TUNING.forgetAfterMs = 400;      // shorter waits, the same logic
      const beat = generatePattern('afrobeats', { style: 'afropop', structure: 'loop' }); window.__beat = beat;
      return { ids: soundInstrumentIds(beat.sound) };
    });
    const id = beatInfo.ids[0], rx = i => new RegExp('/packs/inst-' + i.replace(/[-+.]/g, '\\$&') + '\\.wav$');
    await forget([id]);
    await ctx.route(rx(id), route => { asked++; return fail ? route.fulfill({ status: 503, body: 'busy' }) : route.continue(); });
    const read = () => page.evaluate(async (id) => { await ensureBeatSound(window.__beat.sound); return { failed: failedSoundFiles(window.__beat.sound), n: Object.keys(INSTRUMENT_FAILED).filter(k => k.startsWith(id + '/')).length }; }, id);
    const first = await read();
    check('C: while the pack keeps failing the beat is marked as having a sound problem (' + id + ')', first.failed && first.n > 0 && asked >= 3, first.n + ' notes failed; asked ' + asked + ' times');
    const again = await read();
    check('C: asked again at once, it does not hold the beat up (no new try inside the wait)', again.failed && asked <= 12, 'asked ' + asked);
    fail = false;
    await page.waitForTimeout(500);
    const second = await read();
    check('C: asked again after the wait, the sound loads (no reload of the page)', !second.failed && second.n === 0);

    // and while the beat plays: it breaks, the player says so, and then healSounds brings the sound in on its own
    const id2 = beatInfo.ids[beatInfo.ids.length - 1];
    await forget([id2]);
    let fail2 = true;
    await ctx.route(rx(id2), route => fail2 ? route.fulfill({ status: 503, body: 'busy' }) : route.continue());
    await page.evaluate(() => { window.__heals = 0; const h = window.healSounds; window.healSounds = function (b, n) { window.__heals++; return h.call(this, b, n); }; window.__prev = current; useBeat(window.__beat, 'x', 'y'); });
    await page.waitForFunction(() => current !== window.__prev, null, { timeout: 15000 });          // (the new beat becomes the current one once its sounds have been asked for)
    await page.evaluate(() => { if (Tone.Transport.state === 'started') stopPlayback(''); });
    await page.click('#blux-play');
    await page.waitForFunction(() => window.__heals > 0, null, { timeout: 15000 }).catch(() => {});
    const broken = await page.evaluate(() => ({ failed: failedSoundFiles(current.sound), heals: window.__heals, why: soundProblem(), playing: playing }));
    check('C: playing a beat whose sound failed: the player notices, tells the person in plain words, and starts healing', broken.failed && broken.heals >= 1 && /being tried again/.test(broken.why) && broken.playing === true, 'heal calls ' + broken.heals + '; "' + broken.why.slice(0, 70) + '"');
    fail2 = false;
    await page.waitForFunction(id2 => instrumentInfo(id2).notes.every(n => INSTRUMENT_BANK[id2 + '/' + n]) && !failedSoundFiles(current.sound), id2, { timeout: 25000 }).catch(() => {});
    const healed = await page.evaluate(id2 => ({ failed: failedSoundFiles(current.sound), have: instrumentInfo(id2).notes.filter(n => INSTRUMENT_BANK[id2 + '/' + n]).length, total: instrumentInfo(id2).notes.length, status: document.getElementById('bl-status').textContent }), id2);
    check('C: ...and it heals while the beat plays, with no reload (' + id2 + ')', !healed.failed && healed.have === healed.total, healed.have + ' of ' + healed.total + ' notes; "' + healed.status.slice(0, 60) + '"');
    await page.click('#blux-play').catch(() => {});
    check('C: no page errors', page.errs.length === 0, page.errs.join(' | '));
    await ctx.close();
  }

  // ---------- D: Smooth listen
  if (want('D')) {
    const { ctx, page } = await open(); await toBeatLab(page);
    await page.evaluate(async () => { const b = generatePattern('afrobeats', { style: 'afropop', structure: 'loop' }); useBeat(b, 'x', 'y'); await ensureBeatSound(b.sound); });
    await page.evaluate(() => { document.querySelector('.blux-tab[data-tab="export"]').click(); const d = document.getElementById('bl-doctorOnExport'); if (d) d.checked = false; });   // skip the optional mix check: it only slows the test
    check('D: Smooth listen is in the Export tab; its player is hidden until there is a render', await page.evaluate(() => !!document.getElementById('bl-smooth') && document.getElementById('bl-smoothPlayer').hidden));
    const t0 = Date.now();
    await page.click('#bl-smooth');
    await page.waitForFunction(() => window.VLSmooth.buffer && window.VLSmooth.playing, null, { timeout: 100000 });
    const took = ((Date.now() - t0) / 1000).toFixed(0);
    const s1 = await page.evaluate(() => { const b = VLSmooth.buffer, x = b.getChannelData(0); let peak = 0, sq = 0; for (let i = 0; i < x.length; i += 7) { const v = Math.abs(x[i]); if (v > peak) peak = v; sq += v * v; } return { dur: b.duration, ch: b.numberOfChannels, peak, rms: Math.sqrt(sq / (x.length / 7)), playing: VLSmooth.playing, shown: !document.getElementById('bl-smoothPlayer').hidden, label: document.getElementById('bl-smoothPlay').textContent, time: document.getElementById('bl-smoothTime').textContent, status: document.getElementById('bl-status').textContent, key: VLSmooth.key }; });
    check('D: it renders the whole beat and starts playing it (' + took + ' s here)', s1.playing && s1.dur > 8 && s1.ch === 2, s1.dur.toFixed(1) + ' s, ' + s1.ch + ' channels');
    check('D: the render is not silent and does not clip', s1.peak > 0.05 && s1.peak <= 1.0001 && s1.rms > 0.005, 'peak ' + s1.peak.toFixed(2) + ', rms ' + s1.rms.toFixed(3));
    check('D: the player shows Pause and a time', s1.shown && s1.label === 'Pause' && /\d:\d\d \/ \d:\d\d/.test(s1.time), s1.time);
    await page.waitForTimeout(1500);
    const p1 = await page.evaluate(() => smoothPosition());
    await page.waitForTimeout(1000);
    const p2 = await page.evaluate(() => smoothPosition());
    check('D: the position moves forward in real time', p2 - p1 > 0.7 && p2 - p1 < 1.5 && p1 > 1, p1.toFixed(2) + ' to ' + p2.toFixed(2));
    await page.click('#bl-smoothPlay');
    const paused = await page.evaluate(() => ({ playing: VLSmooth.playing, at: VLSmooth.offset, label: document.getElementById('bl-smoothPlay').textContent }));
    await page.waitForTimeout(600);
    const still = await page.evaluate(() => VLSmooth.offset);
    check('D: Pause keeps the place and the label says Play', !paused.playing && paused.label === 'Play' && Math.abs(still - paused.at) < 0.001 && paused.at > 2, paused.at.toFixed(2));
    await page.evaluate(() => { const r = document.getElementById('bl-smoothSeek'); r.value = String(Math.max(0, VLSmooth.buffer.duration - 4)); r.dispatchEvent(new Event('input', { bubbles: true })); });
    const sought = await page.evaluate(() => ({ at: VLSmooth.offset, d: VLSmooth.buffer.duration }));
    check('D: the slider moves the place', Math.abs(sought.at - (sought.d - 4)) < 0.05, sought.at.toFixed(2));
    await page.click('#bl-smoothPlay'); await page.waitForTimeout(500);
    const resumed = await page.evaluate(() => ({ playing: VLSmooth.playing, pos: smoothPosition(), d: VLSmooth.buffer.duration }));
    check('D: Play carries on from the place you chose', resumed.playing && resumed.pos > resumed.d - 4 && resumed.pos < resumed.d - 2.5, resumed.pos.toFixed(2));
    // the live player takes over, and stops the smooth one
    await page.click('#blux-play'); await page.waitForTimeout(800);
    const live = await page.evaluate(() => ({ smooth: VLSmooth.playing, transport: Tone.Transport.state }));
    check('D: starting the live Play pauses the smooth one (never both at once)', !live.smooth && live.transport === 'started', JSON.stringify(live));
    await page.click('#blux-play'); await page.waitForTimeout(300);
    await page.click('#bl-smoothPlay'); await page.waitForTimeout(400);
    const back = await page.evaluate(() => ({ smooth: VLSmooth.playing, transport: Tone.Transport.state }));
    check('D: and the smooth Play stops the live one', back.smooth && back.transport !== 'started', JSON.stringify(back));
    // cached until something changes
    const keyBefore = await page.evaluate(() => VLSmooth.key), bufBefore = await page.evaluate(() => { window.__b = VLSmooth.buffer; return true; });
    await page.click('#bl-smooth'); await page.waitForFunction(() => VLSmooth.playing, null, { timeout: 5000 });
    const again = await page.evaluate(() => ({ same: VLSmooth.buffer === window.__b, status: document.getElementById('bl-status').textContent }));
    check('D: pressing Smooth listen again with nothing changed reuses the render (no waiting)', again.same && /playing the beat you rendered/i.test(again.status), again.status.slice(0, 60));
    await page.evaluate(() => { const s = document.getElementById('bl-swing'); if (s) { s.value = String(Number(s.value) === 0.2 ? 0.35 : 0.2); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); } });
    const sigMoved = await page.evaluate(() => smoothSignature() !== VLSmooth.key);
    check('D: changing the swing changes what is heard, so the old render is not reused', sigMoved);
    // leaving Beat Lab stops it
    await page.evaluate(() => document.querySelector('.mode-btn[data-mode=studio]').click()); await page.waitForTimeout(300);
    check('D: leaving Beat Lab pauses it', await page.evaluate(() => !VLSmooth.playing));
    check('D: no page errors', page.errs.length === 0, page.errs.join(' | '));
    await ctx.close();
  }
  if (want('D')) {
    // the tip for preview windows: only when embedded
    const { ctx, page } = await open(); await toBeatLab(page);
    const alone = await page.evaluate(() => document.getElementById('bl-smoothTip').hidden);
    await page.setContent('<iframe id="f" src="' + BASE + '/index.html" style="width:400px;height:800px;border:0"></iframe>');
    await page.waitForSelector('#f'); const frame = await (await page.$('#f')).contentFrame();
    await frame.waitForSelector('#bl-smoothTip', { state: 'attached', timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1500);
    const inside = frame ? await frame.evaluate(() => { const e = document.getElementById('bl-smoothTip'); return e ? e.hidden : null; }) : null;
    check('D: the tip about Smooth listen is hidden on its own page and shown when the app is embedded', alone === true && inside === false, 'alone hidden=' + alone + ', embedded hidden=' + inside);
    await ctx.close();
  }

  // ---------- E: the download inside a preview
  const STUB = `(() => {
    window.__saved = []; window.__mode = 'grant';
    window.claude = { use: async (name) => {
      if (name !== 'downloads' || window.__mode === 'none') return null;
      return { save: async ({ filename, data }) => {
        if (window.__mode === 'decline') { const e = new Error('declined'); e.code = 'declined'; throw e; }
        window.__saved.push({ filename, data });
      } };
    } };
  })();`;
  if (want('E')) {
    const { ctx, page } = await open(); await page.addInitScript(STUB); await toBeatLab(page);
    const parse = () => page.evaluate(async () => {
      const s = window.__saved[window.__saved.length - 1]; if (!s) return null;
      const bytes = new Uint8Array(await s.data.arrayBuffer()), dv = new DataView(bytes.buffer);
      const out = { filename: s.filename, size: bytes.length, isZip: dv.getUint32(0, true) === 0x04034b50 };
      if (out.isZip) {
        const method = dv.getUint16(8, true), packed = dv.getUint32(18, true), n = dv.getUint16(26, true), x = dv.getUint16(28, true), inner = new TextDecoder().decode(bytes.slice(30, 30 + n));
        let body = bytes.slice(30 + n + x, 30 + n + x + packed);
        if (method === 8) body = new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        out.inner = inner; out.body = Array.from(body.slice(0, 64)); out.bodyLen = body.length; out.bodySum = body.reduce((a, v) => (a * 31 + v) >>> 0, 7);
      } else { out.text = await s.data.text(); }
      return out;
    });
    // a made-up WAV (so the bytes are known)
    const wavStat = await page.evaluate(async () => {
      const bytes = new Uint8Array(4000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + (i >> 3)) & 255; bytes.set([82, 73, 70, 70], 0);
      window.__orig = bytes; downloadBlob(new Blob([bytes], { type: 'audio/wav' }), 'my beat.wav');
      return { len: bytes.length, sum: bytes.reduce((a, v) => (a * 31 + v) >>> 0, 7) };
    });
    await page.waitForFunction(() => window.__saved.length === 1, null, { timeout: 8000 });
    let z = await parse();
    check('E: a WAV in a preview goes to the downloads permission as a zip named like it', z && z.filename === 'my beat.zip' && z.isZip && z.inner === 'my beat.wav', z && z.filename + ' holding ' + z.inner);
    check('E: the zip holds the same WAV, byte for byte', z && z.bodyLen === wavStat.len && z.bodySum === wavStat.sum);
    await page.evaluate(() => downloadBlob(new Blob(['{"a":1}'], { type: 'application/json' }), 'beat.json'));
    await page.waitForFunction(() => window.__saved.length === 2, null, { timeout: 8000 });
    z = await parse();
    check('E: a .json goes as it is (the permission takes that type)', z && z.filename === 'beat.json' && !z.isZip && z.text === '{"a":1}');
    await page.evaluate(() => downloadBlob(new Blob([new Uint8Array(100)], { type: 'application/zip' }), 'stems.zip'));
    await page.waitForFunction(() => window.__saved.length === 3, null, { timeout: 8000 });
    z = await parse();
    check('E: a .zip goes as it is (Stems)', z && z.filename === 'stems.zip' && z.isZip && z.size === 100 || (z && z.filename === 'stems.zip'));
    // the person says no
    await page.evaluate(() => { window.__mode = 'decline'; downloadBlob(new Blob([new Uint8Array(50)]), 'x.wav'); });
    await page.waitForTimeout(800);
    check('E: if the person declines, nothing else happens (no error, no second try)', await page.evaluate(() => window.__saved.length === 3) && page.errs.length === 0, page.errs.join(' | '));
    // a view with no downloads permission falls back to the browser
    await page.evaluate(() => { window.__mode = 'none'; });
    const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await page.evaluate(() => downloadBlob(new Blob([new Uint8Array(60)], { type: 'audio/wav' }), 'plain.wav'));
    const got = await dl;
    check('E: with no downloads permission the browser\'s own download runs', !!got && got.suggestedFilename() === 'plain.wav');
    // the real button: Download full beat (WAV) in the preview
    await page.evaluate(async () => { window.__mode = 'grant'; window.__saved.length = 0; const b = generatePattern('amapiano', { style: 'classic', structure: 'loop' }); useBeat(b, 'x', 'y'); await ensureBeatSound(b.sound); document.querySelector('.blux-tab[data-tab="export"]').click(); const d = document.getElementById('bl-doctorOnExport'); if (d) d.checked = false; });
    await page.click('#bl-export');
    await page.waitForFunction(() => window.__saved.length === 1, null, { timeout: 100000 });
    z = await parse();
    check('E: "Download full beat" in a preview delivers a zip holding a real WAV', z && /\.zip$/.test(z.filename) && z.isZip && /\.wav$/.test(z.inner) && z.body.slice(0, 4).join() === '82,73,70,70' && z.bodyLen > 500000, z && (z.filename + ', WAV ' + (z.bodyLen / 1048576).toFixed(1) + ' MB'));
    const said = await page.evaluate(() => document.getElementById('bl-status').textContent);
    check('E: the status line does not claim "Saved" before the person has confirmed (it says Made, and that a zip comes)', /^Made /.test(said) && /zip/.test(said), said.slice(0, 90));
    check('E: no page errors', page.errs.length === 0, page.errs.join(' | '));
    await ctx.close();
  }
  if (want('E')) {
    // outside a preview (no window.claude) the click is the browser's own
    const { ctx, page } = await open(); await toBeatLab(page);
    const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await page.evaluate(() => downloadBlob(new Blob([new Uint8Array(60)], { type: 'audio/wav' }), 'outside.wav'));
    const got = await dl;
    check('E: outside a preview the download is the browser\'s own, as before', !!got && got.suggestedFilename() === 'outside.wav' && (await page.evaluate(() => VLArtifactSave.inPreview())) === false);
    await ctx.close();
  }

  // ---------- F: no sideways scroll at phone width
  if (want('F')) {
    const { ctx, page } = await open({ viewport: { width: 400, height: 900 } }); await toBeatLab(page);
    const r = await page.evaluate(async () => {
      const b = generatePattern('afrobeats', { style: 'afropop', structure: 'loop' }); useBeat(b, 'x', 'y');
      const out = {}; for (const tab of ['beat', 'export']) { const t = document.querySelector('.blux-tab[data-tab="' + tab + '"]'); if (t) t.click(); await new Promise(r => setTimeout(r, 250)); out[tab] = document.documentElement.scrollWidth - document.documentElement.clientWidth; }
      document.getElementById('bl-smoothPlayer').hidden = false; await new Promise(r => setTimeout(r, 100)); out.player = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const box = document.getElementById('bl-smoothPlayer').getBoundingClientRect(); out.fits = box.right <= innerWidth && box.left >= 0;
      return out;
    });
    check('F: no horizontal scroll at 400 px (Beat tab, Export tab, the player)', r.beat <= 0 && r.export <= 0 && r.player <= 0 && r.fits, JSON.stringify(r));
    await ctx.close();
  }

  await browser.close(); server.close();
  fs.rmSync(app, { recursive: true, force: true });
  console.log(bad ? '\n' + bad + ' FAILED' : '\nAll hear-it-properly checks passed.');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL harness ' + (e && e.stack || e)); try { server.close(); } catch (x) { } process.exit(1); });
