// The Afrobeats 808 register, bass drive and presence shelf in a real browser (v2.35.0), and the darker music bed and the log drum's low-pass (v2.36.0). Needs the app served on :8080 (PORT=... to change).
// What this proves: with the Afrobeats settings every 808 root, in all twelve keys, plays between C1 and B1 (33-62 Hz), where real Afrobeats
// 808s sit; with another genre's settings the 808 plays where it always did (up to F2); the engine takes the harmonic drive and the presence
// shelf from the genre and clears them again for another genre; the beat still renders (and a render is not silent). It does NOT judge how it
// sounds: the spectrum of rendered beats is measured against four real tracks in ref/ (README v2.35.0).
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const PORT = process.env.PORT || 8080;

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 420, height: 900 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto('http://localhost:' + PORT + '/index.html'); await p.waitForTimeout(1500);
  await p.evaluate(() => { const m = document.querySelector('.mode-btn[data-mode=beatlab]'); if (m) m.click(); }); await p.waitForTimeout(800);

  // Where the 808 plays: the pitch of the first buffer source a bass note creates (the recording's root is the first note of the instrument, MIDI 31.23)
  const R = await p.evaluate(async () => {
    ensureEngine();
    const beat = generatePattern('afrobeats', { style: 'smooth', structure: 'loop' });
    beat.sound = Object.assign({}, beat.sound);
    await ensureBeatSound(beat.sound);
    engine.applySound(beat.sound);
    const id = engine.instrumentOf.bass, info = instrumentInfo(id), root = info.notes[0];
    const raw = Tone.getContext().rawContext, orig = raw.createBufferSource.bind(raw), made = [];
    raw.createBufferSource = () => { const s = orig(); made.push(s); return s; };
    const pitchOf = (bassMidi) => {
      made.length = 0; engine.bass.lastEnd = 0; engine.bass.lastRate = 0;     // (no glide from the note before, or the rate is a ramp and reads 1)
      const chord = { bassMidi, intervals: [0, 3, 7] };
      engine.voices.bass(Tone.now() + 0.05, 0.8, { beat: { key: { flats: false } }, view: { bassTones: [] }, step: 0, chord, dur: 0.2, flat: true });
      return made.length ? root + 12 * Math.log2(made[0].playbackRate.value) : null;     // the first source is the note itself (the octave layer is made after it)
    };
    const roots = []; for (let pc = 0; pc < 12; pc++) { let m = 24 + pc; if (m < 31) m += 12; roots.push(m); }       // what beatgen.js writes
    const out = { id, kind: info.kind, root, n: roots.length };
    const fxA = resolveTemplate('afrobeats', 'smooth').fx, fxT = resolveTemplate('trap', 'hardtrap') ? resolveTemplate('trap', 'hardtrap').fx : null;
    const fxO = ['amapiano', 'rnb', 'trap', 'afrolust'].map((g) => resolveTemplate(g, Object.keys(TEMPLATES[g].styles)[0]).fx);
    engine.applyFx(fxA, 100);
    out.afroTop = engine.bassTop; out.afroDrive = engine.bassDriveFx; out.afroUp = engine.bassUp; 
    out.afro = roots.map(pitchOf);
    engine.applyFx(fxO[0], 100);
    out.otherTop = engine.bassTop; out.otherDrive = engine.bassDriveFx; out.otherUp = engine.bassUp;
    out.other = roots.map(pitchOf);
    out.fxO = fxO.map((f) => [f.bassTop || 0, f.bassDrive || 0, f.presence || 0, f.bassUp || 0, f.bedMid || 0]);
    raw.createBufferSource = orig;
    return out;
  });
  check('the 808 is a recorded 808 (so the fold applies)', R.kind === '808', R.id + ' / ' + R.kind);
  check('Afrobeats: the engine takes bassTop 35, a harmonic drive and the octave layer from the genre', R.afroTop === 35 && R.afroDrive > 0 && R.afroUp > 0, 'top ' + R.afroTop + ', drive ' + R.afroDrive + ', up ' + R.afroUp);
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  check('Afrobeats: all twelve roots play, between C1 and B1 (33-62 Hz)', R.afro.every((m) => m !== null && m >= 23.9 && m <= 35.1), R.afro.map((m) => m === null ? 'null' : hz(m).toFixed(0)).join(' '));
  check('Afrobeats: the twelve roots are twelve different notes (nothing collapsed)', new Set(R.afro.map((m) => Math.round(m))).size === 12);
  check('another genre: the engine goes back to the 808 range it always had', R.otherTop === 41 && R.otherDrive === 0 && R.otherUp === 0, 'top ' + R.otherTop + ', drive ' + R.otherDrive + ', up ' + R.otherUp);
  check('another genre: the 808 roots still play up to F2 (roots from C2 up are not dropped)', R.other.every((m) => m !== null && m >= 23.9 && m <= 41.1) && R.other.some((m) => m > 35.1), R.other.map((m) => m === null ? 'null' : hz(m).toFixed(0)).join(' '));
  check('no other genre sets the Afrobeats bass register, drive or presence', R.fxO.every((f) => f.every((v) => v === 0)), JSON.stringify(R.fxO));

  // The octave layer: one note makes two sources (the second an octave up) with Afrobeats, one with another genre
  const U = await p.evaluate(async () => {
    const id = engine.instrumentOf.bass, root = instrumentInfo(id).notes[0], raw = Tone.getContext().rawContext, orig = raw.createBufferSource.bind(raw), made = [];
    raw.createBufferSource = () => { const s = orig(); made.push(s); return s; };
    const play = () => { made.length = 0; engine.bass.lastEnd = 0; engine.bass.lastRate = 0; engine.voices.bass(Tone.now() + 0.05, 0.8, { beat: { key: { flats: false } }, view: { bassTones: [] }, step: 0, chord: { bassMidi: 38, intervals: [0, 3, 7] }, dur: 0.2, flat: true });
      return made.map((s) => root + 12 * Math.log2(s.playbackRate.value)); };
    engine.applyFx(resolveTemplate('afrobeats', 'smooth').fx, 100); const a = play();
    engine.applyFx(resolveTemplate('rnb', Object.keys(TEMPLATES.rnb.styles)[0]).fx, 100); const o = play();
    raw.createBufferSource = orig; return { a, o };
  });
  check('Afrobeats: a bass note plays twice, the second an octave above the first', U.a.length === 2 && Math.abs(U.a[1] - U.a[0] - 12) < 0.05, JSON.stringify(U.a));
  check('another genre: a bass note plays once', U.o.length === 1, JSON.stringify(U.o));

  // The shelf and the drive reach the audio nodes, and the other genres clear them again
  const N = await p.evaluate(() => {
    const read = () => ({ pres: engine.presenceShelf ? engine.presenceShelf.input.gain.value : null, drive: engine.bassDrive ? engine.bassDrive.wet.value : null });
    engine.applyFx(resolveTemplate('afrobeats', 'smooth').fx, 100); const a = read();
    engine.applyFx(resolveTemplate('rnb', Object.keys(TEMPLATES.rnb.styles)[0]).fx, 100); const o = read();
    return { a, o };
  });
  check('the presence shelf is set for Afrobeats and cleared for another genre', N.a.pres !== null && N.a.pres < -1.5 && N.o.pres === 0, JSON.stringify(N));
  check('the bass drive is higher for Afrobeats than for another genre (same sound)', N.a.drive !== null && N.a.drive > N.o.drive + 0.1, JSON.stringify(N));

  // v2.36.0: the music bed's high shelf moves down to 1.3 kHz and the log drum gets a low-pass, for Afrobeats only; another genre gets the old shelf (2.4 kHz) and an open log drum
  const F = await p.evaluate(() => {
    const read = () => ({ shelfHz: engine.bedHigh.input.frequency.value, shelfDb: engine.bedHigh.input.gain.value, midDb: engine.bedMid.input.gain.value, logHz: engine.logFilter ? engine.logFilter.input.frequency.value : null });
    engine.applyFx(resolveTemplate('afrobeats', 'smooth').fx, 100); const a = read();
    engine.applyFx(resolveTemplate('rnb', Object.keys(TEMPLATES.rnb.styles)[0]).fx, 100); const o = read();
    return { a, o };
  });
  check('Afrobeats: the music bed shelf starts near 1.3 kHz and takes about 6 dB off; the bed dips 4.5 dB at 900 Hz', Math.abs(F.a.shelfHz - 1300) < 5 && F.a.shelfDb < -5 && F.a.shelfDb > -7 && F.a.midDb < -4 && F.a.midDb > -5, JSON.stringify(F.a));
  check('Afrobeats: the log drum has a low-pass near 900 Hz', F.a.logHz !== null && Math.abs(F.a.logHz - 900) < 5, JSON.stringify(F.a));
  check('another genre: the shelf is back at 2.4 kHz with no cut, and the log drum is open (20 kHz)', Math.abs(F.o.shelfHz - 2400) < 5 && F.o.shelfDb === 0 && F.o.logHz >= 19000, JSON.stringify(F.o));

  // Two engines side by side (the live one and an offline render of another genre) must not share the 808 settings (a first version kept them
  // in the module, and a trap or Afro house render after an Afrobeats one came out 5-6 dB lower in the bass)
  const L = await p.evaluate(() => {
    const A = createEngine({ live: true }); A.applyFx(resolveTemplate('afrobeats', 'smooth').fx, 100);
    const B = createEngine({ live: true }); B.applyFx(resolveTemplate('trap', Object.keys(TEMPLATES.trap.styles)[0]).fx, 100);
    const r = { a: [A.bass.top808, A.bass.up808], b: [B.bass.top808, B.bass.up808] };
    A.applyFx(resolveTemplate('afrobeats', 'smooth').fx, 100); r.b2 = [B.bass.top808, B.bass.up808];
    return r;
  });
  check('an Afrobeats engine and a trap engine keep their own 808 settings (nothing leaks between engines)', L.a[0] === 35 && L.a[1] === 0.5 && L.b[0] === 41 && L.b[1] === 0 && L.b2[0] === 41 && L.b2[1] === 0, JSON.stringify(L));

  // A full render still works and is not silent
  const D = await p.evaluate(async () => {
    const g = document.getElementById('bl-genre'); g.value = 'afrobeats'; g.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 300));
    document.getElementById('bl-regen').click(); await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < 40 && (pending || !current); i++) await new Promise((r) => setTimeout(r, 250));
    const buf = await renderBeatForOutput('Rendering'), d = buf.getChannelData(0); let pk = 0, e = 0;
    for (let i = 0; i < d.length; i += 7) { const a = Math.abs(d[i]); if (a > pk) pk = a; e += a * a; }
    return { len: buf.length, pk, rms: Math.sqrt(e / (d.length / 7)) };
  });
  check('an Afrobeats beat renders with the new settings and is not silent or clipped', D.len > 44100 * 20 && D.rms > 0.02 && D.pk <= 1.0001, JSON.stringify(D));

  check('no page errors', errs.length === 0, errs.join(' | '));
  console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); await b.close(); process.exit(bad ? 1 : 0);
})();
