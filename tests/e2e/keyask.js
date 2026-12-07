// v2.34.0: when the beat's key is not certain, Autopilot says what it thinks and ASKS (the singing never decides the key). In the real app.
//   node keyask.js         part 1: the question card and every answer, straight on the key step; part 2: one full Autopilot run where the beat is unsure
// The beat's reading is forced to "12% sure" with a shim, since the synthetic beat is read with confidence. SYNTHETIC audio: this checks the wiring.
let chromium; try { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); } catch (e) { ({ chromium } = require('playwright')); }
const { execSync } = require('child_process');
const dir = '/tmp/e2e_keyask'; execSync(`node ${__dirname}/make-assets.js sung_inSync ${dir}`);
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 400, height: 900 } }); const errs = [];
  p.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to load resource/.test(m.text())) errs.push('console.error ' + m.text()); });
  await p.goto('http://localhost:8080/index.html'); await p.waitForTimeout(1500);

  // ---------------- part 1: the card and every answer
  await p.evaluate(() => {
    window.__ask = async (bk, choice, picked) => {
      VLState.beatKey = bk; const kv = document.getElementById('beat-key'); if (kv) kv.textContent = bk ? bk.key + ' ' + bk.scale : '—';
      VLAutopilot.state.summary = [];
      let finished = false; const done = VLAutopilot._confirmKey().then(() => { finished = true; });
      let card = null;
      for (let i = 0; i < 40 && !card && !finished; i++) { await new Promise(r => setTimeout(r, 100)); const c = document.querySelector('#ap-deck .apd-card:not(.is-out) .apd-keypick'); card = c ? c.closest('.apd-card') : null; }      // the card just answered is still sliding out: not that one
      const info = card ? { title: card.querySelector('.apd-title').textContent, text: card.querySelector('.apd-text').textContent, hint: (card.querySelector('.apd-hint') || {}).textContent, buttons: [...card.querySelectorAll('.apd-btn')].map(x => ({ id: x.dataset.id, label: x.querySelector('span').textContent, sub: (x.querySelector('small') || {}).textContent || '' })), root: card.querySelector('#apd-key-root').value, scale: card.querySelector('#apd-key-scale').value } : null;
      if (card && picked) { card.querySelector('#apd-key-root').value = String(picked.root); card.querySelector('#apd-key-scale').value = picked.scale; }
      if (card && choice) card.querySelector('[data-id="' + choice + '"]').click();
      await Promise.race([done, new Promise(r => setTimeout(r, 8000))]);
      const k = VLState.beatKey;
      return { asked: !!card, info, key: k ? { key: k.key, scale: k.scale, source: k.source, askedYou: !!k.askedYou, switched: !!k.swappedFrom, confidence: k.confidence, alsoFits: (k.alsoFits || []).length } : null, shown: (document.getElementById('beat-key') || {}).textContent, notes: VLAutopilot.state.summary.map(x => x.text) };
    };
  });
  const D = (o) => Object.assign({ key: 'D', scale: 'Major', rootPc: 2, mode: 'ionian', modeRoot: 'D', confidence: 0.12, source: 'listened', alsoFits: [{ key: 'C', scale: 'Major', rootPc: 0 }, { key: 'B', scale: 'Minor', rootPc: 11, relative: true }], alsoAllow: [1], tieNotes: [] }, o || {});
  // no Autopilot window open: nothing can be asked, nothing stalls
  let r = await p.evaluate((bk) => window.__ask(bk), D());
  check('window not open: nothing asked, no stall, and the report says so', !r.asked && r.key.source === 'listened' && r.notes.some(t => /not open/.test(t)), JSON.stringify(r.notes));
  await p.evaluate(() => VLApDeck.open([{ key: 'analyze', label: 'Analyze' }], {}));
  // a sure beat: no question
  r = await p.evaluate((bk) => window.__ask(bk), D({ confidence: 0.9 }));
  check('a sure beat (90%) is not asked about', !r.asked && r.key.source === 'listened' && r.notes.length === 0);
  r = await p.evaluate((bk) => window.__ask(bk), D({ confidence: 0.9, alsoFits: [{ key: 'B', scale: 'Minor', rootPc: 11, relative: true }] }));
  check('a sure beat that is also its relative minor (same notes) is not asked about', !r.asked);
  r = await p.evaluate((bk) => window.__ask(bk), D({ confidence: 1, source: 'Beat Lab' }));
  check('a Beat Lab key is not asked about', !r.asked);
  // the card
  r = await p.evaluate((bk) => window.__ask(bk, 'guess'), D());
  check('unsure beat: the card names the best guess and how sure', !!r.asked && r.info.title === "Is this the beat's key?" && /best guess for the beat's key is D major, but I am only 12% sure/.test(r.info.text), r.asked && r.info.text);
  check('the card says the way you sing never changes the key', r.asked && /way you sing never changes the key/.test(r.info.hint));
  const ids = r.info.buttons.map(x => x.id).join(',');
  check('the card offers: yes it is the guess, the beat\'s other options, the picker, keep going', ids === 'guess,alt0,alt1,picked,keep', ids);
  check('the relative minor is labelled as the same notes', r.info.buttons.find(x => x.id === 'alt1').sub === 'the same notes as D major', JSON.stringify(r.info.buttons.find(x => x.id === 'alt1')));
  check('the picker starts on the best guess', r.info.root === '2' && r.info.scale === 'Major');
  check('"yes it is D major": the key is set by you and confirmed, not "switched"', r.key.key === 'D' && r.key.scale === 'Major' && r.key.source === 'set by you' && r.key.askedYou && !r.key.switched && r.key.confidence === 1 && r.key.alsoFits === 0, JSON.stringify(r.key));
  check('...the key card shows it and the report says what you said', r.shown === 'D Major' && r.notes.some(t => /You said the beat's key is D major, so tuning follows D major/.test(t)), JSON.stringify(r.notes));
  r = await p.evaluate((bk) => window.__ask(bk, 'alt0'), D());
  check('"it is C major": that key is set', r.key.key === 'C' && r.key.scale === 'Major' && r.key.source === 'set by you' && r.key.askedYou && r.shown === 'C Major' && r.notes.some(t => /my best guess was D major/.test(t)), JSON.stringify(r.key) + ' ' + JSON.stringify(r.notes));
  r = await p.evaluate((bk) => window.__ask(bk, 'alt1'), D());
  check('"it is B minor": that key is set', r.key.key === 'B' && r.key.scale === 'Minor' && r.key.source === 'set by you', JSON.stringify(r.key));
  r = await p.evaluate((bk) => window.__ask(bk, 'picked', { root: 6, scale: 'Minor' }), D());
  check('the picker: F# minor picked by hand is set', r.key.key === 'F#' && r.key.scale === 'Minor' && r.key.source === 'set by you' && r.shown === 'F# Minor', JSON.stringify(r.key));
  r = await p.evaluate((bk) => window.__ask(bk, 'keep'), D());
  check('"keep going": the beat\'s own reading stays, and the report says it was a guess', r.key.key === 'D' && r.key.source === 'listened' && r.key.confidence === 0.12 && r.notes.some(t => /You chose to keep going.*D major.*only a guess \(12% sure\)/.test(t)), JSON.stringify(r.notes));
  // notes of two different keys
  r = await p.evaluate((bk) => window.__ask(bk), D({ confidence: 0.9, alsoFits: [{ key: 'D', scale: 'Minor', rootPc: 2, nearSet: true, differsBy: ['A#', 'B'] }] }));
  check('a beat that plays notes of two keys is asked about, naming the notes', r.asked && /plays both A# and B, which belong to different keys/.test(r.info.text), r.asked && r.info.text);
  await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="keep"]').click()); await p.waitForTimeout(900);
  // no key found at all
  r = await p.evaluate(() => window.__ask(null, 'picked', { root: 9, scale: 'Minor' }));
  check('no key found: asks "What key is the beat in?" with no guess button', r.asked && r.info.title === 'What key is the beat in?' && !r.info.buttons.some(x => x.id === 'guess') && /could not find the key/.test(r.info.text), r.info && r.info.buttons.map(x => x.id).join(','));
  check('...and the key you pick becomes the beat\'s key', r.key && r.key.key === 'A' && r.key.scale === 'Minor' && r.key.source === 'set by you' && r.shown === 'A Minor', JSON.stringify(r.key));
  await p.evaluate(() => VLApDeck.close());

  // ---------------- part 2: a full Autopilot run on an unsure beat: it STOPS at the question, and goes on after the answer
  await p.reload(); await p.waitForTimeout(1500);
  await p.evaluate(() => { let bk; Object.defineProperty(VLState, 'beatKey', { configurable: true, enumerable: true, get() { return bk; }, set(v) { bk = v && v.source !== 'set by you' && v.source !== 'Beat Lab' ? Object.assign({}, v, { confidence: 0.12, alsoFits: [{ key: 'C', scale: 'Major', rootPc: 0 }, { key: 'A', scale: 'Minor', rootPc: 9, relative: true }, { key: 'D', scale: 'Major', rootPc: 2 }].filter(f => !(f.key === v.key && String(f.scale).toLowerCase() === String(v.scale).toLowerCase())) }) : v; } }); });
  await p.setInputFiles('#vocal-input', dir + '/vocal.wav'); await p.setInputFiles('#beat-input', dir + '/beat.wav');
  let seenCard = false, stalled = 0, answered = false, ranPast = false, cardText = '';
  for (let i = 0; i < 1200; i++) {
    const st = await p.evaluate(() => ({ s: VLAutopilot.state.state, cur: VLAutopilot.state.current, key: !!document.querySelector('#ap-deck .apd-card:not(.is-out) .apd-keypick') }));
    if (st.key && !answered) { seenCard = true; cardText = await p.evaluate(() => document.querySelector('#ap-deck .apd-keypick').closest('.apd-card').querySelector('.apd-text').textContent);
      await p.waitForTimeout(3000); stalled = await p.evaluate(() => VLAutopilot.state.current);                       // it must wait for you: still on the analyze step
      await p.evaluate(() => document.querySelector('#ap-deck .apd-card:not(.is-out) [data-id="guess"]').click()); answered = true; }
    await p.evaluate(() => { const d = document.getElementById('ap-deck'); if (!d || d.hidden) return; const x = d.querySelector('.apd-card.is-in [data-id="ok"], .apd-card.is-in [data-id="go"], .apd-card.is-in [data-id="start"]'); if (x) x.click(); });
    if (answered && (st.cur === 'clean' || st.cur === 'tune' || st.cur === 'mix' || st.s === 'done')) { ranPast = true; break; }
    if (st.s === 'error' || st.s === 'cancelled') break; await p.waitForTimeout(400);
  }
  check('full run: Autopilot stopped at the question on an unsure beat', seenCard, cardText.slice(0, 110));
  check('full run: it waited for the answer on the Analyze step (did not carry on by itself)', stalled === 'analyze', String(stalled));
  check('full run: after the answer it carried on to the next steps', ranPast);
  const f = await p.evaluate(() => { const k = VLState.beatKey; return { key: k.key + ' ' + k.scale, source: k.source, askedYou: !!k.askedYou, notes: VLAutopilot.state.summary.filter(x => x.step === 'analyze').map(x => x.text) }; });
  check('full run: the key you confirmed is what the later steps use', f.source === 'set by you' && f.askedYou, JSON.stringify(f));
  check('full run: the Analyze summary has the question lines and your answer, not the old "Also fits" text', f.notes.some(t => /only 12% sure/.test(t)) && f.notes.some(t => /You said the beat's key is/.test(t)) && !f.notes.some(t => /^Also fits/.test(t)), JSON.stringify(f.notes).slice(0, 300));
  await p.evaluate(() => VLAutopilot.cancel()); await p.waitForTimeout(500);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await b.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
})();
