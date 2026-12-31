# Voxloop Studio (VL Studio)

Full browser-based music production: **generate beats → record / import vocals → analyze → clean → pitch-correct → mix → master**.

## Modes

| Mode | What it is |
|------|------------|
| **Beat Lab** | Former Beatsmith — procedural beat generation (Afrobeats, R&B, etc.), arrangement, humanize, auto-mix, WAV download |
| **Pipeline** | Former Voxloop Studio pipeline — Upload → Align → Analyze → Clean → Tune → Mix |
| **Studio** | Multi-lane DAW — record / import vocals on a beat, send composite to Pipeline |

## Handoff

1. In **Beat Lab**, generate a beat.
2. **Download full beat (WAV)** — standalone instrumental.
3. **Send to Pipeline** — renders the beat and loads it as the instrumental; upload a vocal and continue the steps.
4. **Open in Studio** — loads the beat as the session instrumental; add vocal lanes, record, then *Send mix to Pipeline*.

## Run

Serve the folder over HTTP (required for modules / AudioContext on some browsers):

```bash
cd voxloop-studio
python3 -m http.server 8080
```

Open `http://localhost:8080`.

## Host it on GitHub Pages (to test on a phone)

1. Create a new repository on github.com (public is simplest; Pages on private repos needs a paid plan).
2. Upload the *contents* of this folder (so `index.html` is at the top of the repository, not inside another folder). Easiest: on the repository page choose **Add file > Upload files** and drag everything in. Very large drops can time out, so if it does, upload in two or three batches (for example `samples/` and `fileaudio/` on their own), or use git on a computer: `git init`, `git add .`, `git commit -m "Voxloop"`, `git remote add origin <url>`, `git push -u origin main`.
3. In the repository: **Settings > Pages > Build and deployment > Source: Deploy from a branch**, Branch `main`, folder `/ (root)`, Save.
4. After a minute the app is at `https://<your-name>.github.io/<repository-name>/`. Open it on the phone. Microphone recording works there because it is https.
5. Updating: upload the changed files again (same names replace the old ones). The app keeps a copy for offline use and refreshes itself the next time it is opened with internet; if a phone still shows the old version, close the tab and open it again once.

`.nojekyll` (an empty file) is included so GitHub serves every file as it is. All paths in the app are relative, so it works under `/<repository-name>/` as well as at the top of a site. Total size is about 40 MB (the biggest single file is 350 KB), well inside GitHub's limits.

## Structure

```
index.html          Unified shell (3 modes)
css/style.css       Voxloop design system + Beat Lab
js/                 Engines (Voxloop Studio + Beatsmith + beatlab bridge)
lib/Tone.js         Beatsmith audio engine dependency
assets/logo.png
```

## Brand

- Full name: **Voxloop Studio**
- Short: **VL Studio**

## Step 6 — FX Rack + Auto-produce (Studio mode)

New files: `js/fxrack-dsp.js` (plugins), `js/fxbrain.js` (Auto), `js/fxrack.js` (panel, preview, pitch editor), `css/fxrack.css`.
Small edits: `js/daw.js` (clip ids, afterRender hook, getters + `api`, stereo-aware composite/WAV), `index.html` (css + 3 script tags).

Drag across a vocal clip to select a part (tap = whole clip) → pick a Quick start or plugins → Preview loops it over the beat
(Original / With effects) → Apply bakes it into that part only (Undo last / Back to original clip).
Plugins: VL Tune, VL Pitch Editor, VL EQ, VL Comp, VL De-Esser, VL Warmth, VL Limiter, VL Imager, VL Doubler, VL Crowd,
VL Hall, VL Echo (tail-end throw), VL Orbit, VL Voice Change. Easy / Pro switch in the panel header.

## Step 7 — UI polish
New: `js/studioui.js`, `css/ui-polish.css`. Edited: `index.html` (workspace tabs, 2 tags), `js/daw.js` (hooks).
- Workspace tabs (Beat Lab / Studio / Pipeline): icon tabs with an underline, peers rather than a step flow. Simple/Pro is smaller.
- Recording: live bar waveform in the armed lane (dB scale; teal good, amber loud, red clipping), dB readout + peak hold, timeline follows you.
- Ruler now scrolls with the lanes; playhead line runs through all lanes.
- Recorded clips use the same bar waveform.
- Fix: a take is no longer discarded when the beat ends (or a loop restarts) while recording.

## Step 8 — Volume automation + Reference & versions
New: `js/automation.js`, `js/reference.js`; styles appended to `css/ui-polish.css`.
Edited: `js/daw.js` (automation in playback / lane render / composite / lead reference, `renderMix()`, extra `api`), `js/fxrack.js` (`addPlugin`, Auto-ride option), `index.html` (2 script tags).
- ∿ button on each vocal lane opens a Volume row: tap to add points, drag, double-tap/right-click/long-press to delete, Fade in/out, ✨ Auto-ride, ↶ undo, Clear. Used live in playback, in the reference render and in "Send mix to Pipeline".
- 🎯 Reference: load a reference song, Save version (v1..v5), switch between Current mix / versions / reference at equal loudness; tone, loudness, width and punch comparison with plain-language tips and one-tap FX Rack fixes.

## Step 9 — Brain v2 (Auto decides from the vocal AND the beat)
Rewritten: `js/fxbrain.js`. Edited: `js/fxrack.js` (vibe line, "I hear" line, intensity Subtle/Normal/Lots, tap an extra to hear it), `css/ui-polish.css`.
- Beat: tempo, key, big sections, plus energy, brightness, low-end weight, how full it is, how much room it leaves (space), and the Pipeline's own genre sensor.
- Vocal: pitch range, sung / mixed / rapped, noise, clipping, room sound, and a take-quality score (rough takes get gentler boosts).
- Every setting is now computed: tune speed, de-ess strength, EQ (target curve + what the beat is crowding), compressor timing (tempo) and makeup, reverb size / amount / colour, widths.
- Extras are placed from the vocal's pauses and the beat's big moments, with echo time fitted to each pause.

## Step 12 — Phone layout, icons, and the ambience fix
New: `js/icons.js` (icon set, loaded first), `css/mobile.css` (loaded last). Edited: many small spots (emoji and symbol icons replaced with SVG icons), `index.html`, `js/studioui.js`, `js/automix-vl.js`, `js/studio.js`, `js/mixbrain.js`, `js/fxrack.js`, `js/automation.js`, `js/reference.js`.
- Phone: Studio is a slim mobile-DAW layout (icon toolbar strip, compact lanes with a "more" menu, one-row transport, FX Rack / Reference as bottom sheets). Beat Lab no longer overflows the screen. The Pipeline's bottom "Continue" bar hides while the in-page Continue button is visible, so it never shows twice.
- No emoji anywhere: every icon is inline SVG (`VLI("name")`).
- Mixing and mastering: the quiet-gap cleaner never touches a stretch where the beat is playing and lets go slowly; the phrase gate is shallower and slower (shaped by the beat); new calculated "Ambience between lines" option (default Auto) swells a soft wash after each line so the song keeps breathing when the singer stops.
- Fixed: the Auto tab's panel was painted solid violet (a class-name clash).

## Step 13 — Less "Voloco", more natural vocals
Edited: `js/fxrack-dsp.js`, `js/fxbrain.js`, `js/pitchcorrect.js`, `index.html`.
- Studio VL Tune used to snap EVERY note onto the grid by default (Flex-Tune 0, Humanize 0): on a test vocal ~80% of the singing
  ended up within 10 cents of a scale note, the same as the "Hard (T-Pain)" preset. Defaults are now retune 60 ms, Flex-Tune 40
  (notes within ~24 cents are left as sung), Humanize 40. The Hard preset is unchanged.
- The "Natural vibrato kept" knob actually ADDED a synthetic vibrato to held straight notes. It is now "Added vibrato (straight notes)",
  default 0 in the rack and in Auto; the Pipeline's "Natural" option adds about half as much as before.
- Auto (Studio): house retune speeds raised (afrobeats / amapiano / universal 55 ms, rnb 75, rap 50, trap 18), every style uses Flex-Tune,
  humanize raised. Pipeline Auto follows the same table; the Pipeline retune slider starts at 50 ms.
- Reverb predelay: Studio default 63 ms -> 30 ms; Auto 18-80 ms -> 16-38 ms (past ~40 ms the room is heard as a separate repeat).

## Step 14 — Better detection + the Music Brain

Everything that listens to a beat or a vocal was measured against 48 beats rendered by the Beat Lab (so key, tempo and style are known),
then improved. New file: `js/musictheory.js` (plain JS, also runs in Node). It is a **rule-based music-knowledge engine**, not a language
model: it knows scales and modes, chord roles, and how fast each style is played, and uses that to check what the detectors hear.

- **Beat key** (`MusicTheory.analyzeKey`, used by `detectKey`; the old detector stays as fallback):
  tuning is estimated first (so a beat that is 40 cents off pitch still reads correctly), drums are filtered out of the spectrum,
  the 7-note set is chosen, then the home note from the bass notes, chord loop, first chord and chord roles. Reports the mode
  (e.g. "D dorian feel") and the chord loop in Roman numerals (e.g. `i - VI - III - VII`). When a loop only plays two chords and several
  keys fit, common chord roles (vi-IV, not iii-I) break the tie. The key spelling always keeps the right 7 notes for pitch correction.
- **Beat tuning** (the "tuned to the beat, not A = 440" reference): measured on the pitched sound only, accurate to about 1 cent.
- **Tempo**: half/double-time is settled by the style's normal count (`MusicTheory.reconcileTempo`): slow-jam R&B is shown at 68, not 136;
  trap at 140, not 70. Only applied when the style call is confident, and never to a tempo the Beat Lab or the user set.
- **Bar start (beat 1)**: the fill engine now also looks at where the *chords change* (pitch content before vs after each beat), not
  only where drums hit. Correct bar phase went from 18 of 48 to 26 of 48 beats (off-beat anticipations in Afro grooves are still hard).
- **Genre**: fingerprints re-calibrated against what the sensor really measures; hand percussion (congas) is now used as evidence;
  the rule that kept calling Afropop "universal" was loosened. `classifyFeatures()` is a pure function so it can be tested without audio.
- **Vocal key** (when the beat's key is unknown): the singer's overall tuning offset is removed first, held notes count by duration, and
  the notes phrases come to rest on decide the home note.

How well it works is measured on synthetic Beat Lab beats only (Afrobeats and R&B). Real recordings will differ: treat the numbers as a
regression check, not a promise.

## Step 15 — Exact key landing + no "ocean" noise after tuning

**1. The tuner now lands every note exactly on the key it names.** The softer settings added in Step 13 left notes within about 24 cents of a
scale note untouched, so the median sung note ended up 14-17 cents off the key (measured). Changed:
- Flex-Tune default 40 → 6 (notes within 4 cents are left as sung; everything else is pulled onto the key). Natural preset 8, Modern pop 4.
- Auto (Studio) and the Pipeline's auto settings use the same tight 4-6 cent zone. The "adaptive" logic used to widen that zone for rough
  takes (12-34 cents), so the rougher the singing the less it was fixed; it can no longer loosen it.
- Auto no longer skips tuning because a take is "within a quarter-tone"; it skips only when nearly every note is within 10 cents.
- Studio / Auto-mix now tune to the beat's real pitch (the tuning offset measured from the beat), not only to A = 440, so a beat that sits
  20 cents sharp still gets a vocal that is in tune with it.
- Speed (retune ms) and Humanize still control how the note is *reached*, so the glide between notes stays natural; they no longer decide
  whether the note lands on the key.

**2. Noise cleanup after retuning (`cleanNoise` in `pitchcorrect.js`, "Noise cleanup" on VL Tune).** Shifting pitch re-spaces tiny grains of the
voice, which brought room noise back a few dB louder and swishy *only while the singer sings* (the gaps were untouched), so the singer seemed
to bring the noise. After tuning, the noise between the voice's harmonics is now lowered using the note's own tracked pitch (the harmonics are
left alone), plus a light broad noise cut learned from the quiet gaps (fading out above 5 kHz so S sounds and air are kept). It switches itself off
when the take has no clear gap or is already clean. Default 60% = 10 dB between harmonics, 3 dB broad.

Measured on synthetic sung vocals (not by ear): sung-note noise 4-10 dB louder than the gaps before, about level with them now; voice peaks
unchanged (0.07 dB); S sounds 1-2 dB lower; note centres median 2 cents from the key, 98-100% within 10 cents on every path.


## Step 16 — Voice type, plugin accuracy, VL Harmony, bar-start fix

Everything below was measured with the scripts in `tests/` (run with `node tests/<name>.test.js`). They use **synthetic** voices and beats
(`tests/synth-voice.js`, `tests/synth-beat.js`): treat them as regression checks, not a promise about real recordings.

**1. Voice type (`js/voiceid.js`, new).** The brain used to call a voice low / mid / high from one number (median pitch) and sung / rapped from
the share of held notes. Now it measures: pitch range (low edge, median), the voice's *own* S-sound frequency (4-10 kHz), how clean the harmonics
are (breathiness), and sung / mixed / rapped from held notes + pitch plateaus + syllables per second. Every voice-dependent setting follows a
measurement: low cut = 0.62 x the lowest note, de-esser centre = the measured S frequency, presence centre from it, air held back on breathy takes.
It reports a **confidence**; under 50% the brain uses neutral settings (and an unsure "rapped" can no longer switch tuning off). The Auto panel has a
**Voice** row (Auto / Sung / Rapped / Low / Mid / High) to correct a wrong call in one tap. Findings now say what was detected and how sure it is.
Measured on 11 synthetic voices (bass to soprano, sung and rapped): sung/rapped right on 11/11; the S frequency lands within ~200 Hz.
Known limits: pitch alone cannot separate a high male voice from a low female one, so the middle bands say "tenor / low alto" instead of guessing
(a formant-based voice-size estimate was tried and **removed**: the same synthetic vocal tract read 1.03 to 1.21 depending on the pitch sung).
Alternating sung and rapped lines read "mixed", fast short sung notes can still look sung only because they are held.

**2. Plugin accuracy.** Found by measuring each plugin, then fixed:
- **VL Comp** under-compressed (it read raw sample values, so the gain recovered between waveform peaks): at 4:1, -2 dB in gave -14.3 instead of -15.5. Now a peak-hold detector; the curve is within 0.1 dB.
- **Limiter** let the first few ms of any audio through (a loud start passed at +5.4 dB with a -1 dB ceiling). Fixed; also fixes the master.
- Checked and fine: de-esser (3/6/9 dB setting cuts the S by 2.98/5.94/8.89 dB, leaves vowels untouched), delay timing (250.0 ms at 1/8 and 120 BPM), imager, orbit, master true-peak (never above -1 dB on 4 test mixes).
- Not testable in Node (need a browser audio engine): EQ, Hall, Doubler, Crowd. Listen to those.

**3. VL Harmony (new plugin, category Pitch).** There was no plugin called "path"; this was read as "pitch" and adds the missing pitch tool: up to three backing voices, each moved by
*scale steps* (3rd, 4th, 5th, 6th, octave, above or below) in the beat's key, so a harmony cannot land on a wrong note (tested: every note in A minor, exact intervals).
Auto can place it in the big sections only (flavour "Key-locked backing harmonies"), never on a rapped vocal or an unknown key; high voices get the part below.
If the plugin meant something else (phaser, pan, pad, gate...), say which.

**4. Bar start (beat 1).** On synthetic beats the grid could lock half a beat late on off-beat Afro grooves (hats on the "and"). Now chord changes decide: the grid moves half a beat
only when the chord changes are clearly sharper there and concentrated on one beat of the bar (a drums-only beat is left alone).
Measured (24 beats each, original -> now): normal 20 -> 23, chords every 2 bars 20 -> 23, noisy 24 -> 24, drums only 14 -> 14. An attempt using kick/bass evidence was worse and was dropped.

**5. Still open (measured, not fixed).** Major two-chord loops (I-IV, e.g. C - F) are called the wrong key (F major) on all 6 test keys; a change that let the home-note evidence choose between the tied
key sets fixed none of them and broke minor two-chord loops (6/6 -> 2/6), so it was **not** shipped. Minor two-chord loops and every four-chord loop are right (`tests/key.test.js`).
The original 48-beat Beat Lab set is not in this zip, so the 26/48 figure above could not be re-measured; the numbers here are from my own synthetic beats.


## Step 17 — Autopilot: pick a vocal and a beat, Voxloop does the rest

Goal: like a self-driving car. Everything can still be seen and changed, but nobody has to. Numbers below were measured with `tests/` (Node) and
`tests/e2e/` (a real Chromium driving the real app, on synthetic vocals and beats). They are regression checks, not a promise about real recordings.

**How it works.** `js/autopilot.js` drives the SAME Pipeline steps a person would (their buttons and controls), so nothing is hidden: load, align, analyze, clean-up, tune,
mix and master. Pick a vocal and a beat and it starts by itself (a beat sent from Beat Lab also starts it). A card under the step bar shows progress; **Take over** stops it at any
step. `js/autodecide.js` (pure, tested in Node) holds the decisions; the existing brains (mix brain, genre, Voice ID) still make the mix and master choices.

**Auto at every level.**
- Pipeline: every step (Align, Analyze, Clean-up, Tune, Mix) has an **Auto** pill and a line saying what it chose. Touching any control in a step switches that step to **Manual**
  by itself (like touching the wheel); Autopilot then uses your settings for that step. The Autopilot switch (top card) turns the whole thing off. Both are remembered.
- Studio: **Autopilot** switch in the Auto tab. A take that is recorded or imported is listened to and produced by itself once a beat is loaded (baked into the clip, so it can be undone).
- Plugins: every plugin card has an **Auto** button. It listens to the selected audio and sets only that plugin; if the audio does not need it, it switches the plugin off and says why.

**New decisions (autodecide.js).**
- *Align* (the old Auto-align just lined up the first sound of each file, so a vocal that was already in sync was moved 2+ seconds): now compares the vocal's rhythm with the beat's rhythm.
  Measured on 20 cases (in sync, 90 ms late, 40 ms early, cut to the first word, cut + late; 4 beats): error 4-10 ms on all 20. A vocal with no rhythm (held notes) is left as recorded.
- *Clean-up*: noise and speed match are allowed (the engines act only when needed); timing tighten only for rap or tight styles.
- *Tune*: a rap is left untuned, a mixed sing/rap line is tuned at 65%, an unsure sung line a little lighter (`S.autopilotTuneCap`, read by tune.js).
- *Mix*: polish and voice level from the style and delivery; a quiet third-above harmony only for a sung vocal in a known key in R&B / Afrobeats / Amapiano.

**New detection and plugin.** `detectHum` (50 / 60 Hz mains hum, read in the quietest parts of a take, must be a clear peak AND audible, louder than about -68 dBFS) and **VL Gate**
(look-ahead expander so word starts are not chopped, plus a hum notch that is pre-settled so the first second of a clip does not leak). The Studio brain adds it only for audible
noise (above about -56 dBFS between lines) or hum, and keeps it shallow over a sparse beat. Tests: gap quieted by its range (-12.2 of 14 dB), voice untouched (0.00 dB), word start within 1.3 dB,
hum found at 50 and 60 Hz, not found on a clean or hissy take, removed by the notch.

**Summaries are closed dropdowns.** The edit list after mastering ("What Voxloop changed (N edits)"), the Autopilot recap ("What Voxloop did (N edits)") and Beat Lab's auto-mix table
stay closed until tapped.

**Measured in Chromium (Autopilot, all six steps, no taps):** rap in sync: aligned within 4 ms of truth, rap left untuned, timing tightened 155 of 181 syllables; rap recorded 90 ms late: moved earlier 96 ms;
noisy rap: light noise clean-up applied; sung vocal: tuned 29 notes to A minor. Each finished in about 30 s with no page errors.

**Not done / honest limits.**
- Not run on real recordings or on a phone. Real vocals have much less regular rhythm than the synthetic raps used for the alignment numbers.
- Major two-chord loops (I-IV, e.g. C then F) are still read as the wrong key (Step 16 note). Autopilot inherits this: on such a beat it can tune to the wrong scale.
- Beat Lab's beat generation has no Autopilot (it makes the beat; Autopilot starts when you send it to the Pipeline).
- Mastering stays cautious on purpose (a few dB of lift at most); it does not chase a loudness number.


## Step 18 — Line by line: the notes each line is allowed to use

A singer is not locked to the seven notes of the beat's key. Lines borrow notes: the flat 5th (blue note), a raised 6th or 7th, the major colour of a minor key, a lift to the
4th or 5th. Forcing the whole vocal onto one key bends those notes the wrong way. Voxloop now listens **line by line**.

**What it does (`js/phrasebrain.js`, pure, tested in Node).**
- Splits the vocal into lines (a breath of 0.35 s or more starts a new line) and measures each: the notes sung, whether it is sung / mixed / rapped, and where it sits in the singer's range.
- For each line it asks which allowed set explains what was sung with the least correction. The candidates: the beat's key (the default), blues, dorian / mixolydian, harmonic minor, lydian,
  the parallel major or minor, and a lift to the 4th or 5th. The key only loses when a line spends at least 0.7 s (and a tenth of the line) on notes more than 0.7 of a semitone outside the key
  that land exactly on another set. A singer who is merely flat is not "borrowing", and one stray note cannot change a line.
- Each line becomes a zone for the tune engine (`zones` in `pitchcorrect.js`: allowed notes + strength per time range; new sets: blues, major blues, harmonic minor, pentatonics, and any exact set via `"mask:101011010101"`).
  A rapped line gets strength 0 (left as performed); a mixed line 0.55.
- If most of the vocal is in a different key altogether (under 55% of notes in the beat's key), line by line steps aside and the old whole-vocal move is used.

**Where it runs.** Pipeline Tune step ("Listen line by line", on by default; a closed dropdown "How each line was handled" lists the decisions), the Autopilot recap, and the Studio's VL Tune plugin
(new "Line by line: auto / off" option). The Studio brain also uses the lines to keep harmony off rapped sections.

**Measured.** `tests/phrase.test.js` (Node, real tune engine): five lines (in key, blue note, lift to the 4th, rapped, major colour), each slightly out of tune. Every line was classified right, and
the notes ended up this far (cents) from what the singer meant: blue note line 2 (one key: 24), lift line 3 (one key: 26), major colour line 2 (one key: 44), in-key line 2 (as sung: 11).
In Chromium, through Autopilot on a beat in A minor: 5 lines found, 3 allowed other sets, 1 rapped line untouched, notes 1-3 cents from the target.

**Extras now chosen by Autopilot (not left off).** `VLBrain.autoFlavors`: fader ride, shimmer (it decides itself), doubles in the beat's biggest sections, a short echo on line endings, and a key-locked
harmony only for a sung vocal in R&B / Afrobeats / Amapiano with a known key. Harmony is skipped for sections that are mostly rapped lines.

**What I tried and removed.** Per-line EQ (each line's tone against the rest of the vocal). On test material the same voice swung by up to +-25 dB in a band between lines purely from the notes and vowels sung, so EQ driven by that
would have made the timbre uneven, the opposite of a studio result. The existing dynamic harshness control already handles real problems. Not shipped.

**Honest limits.** Chord-by-chord awareness (what the beat's chord is at that moment) is not used: sets come from the beat's key only. Tested on synthetic singing; real singers are less steady, so the 0.7 s / 0.7-semitone
evidence rules are conservative on purpose and may leave some borrowed notes pulled to the key. The octave / register of a line is reported ("a high part") but does not yet change its processing.


## Beat Lab sound library and genres (v2)

**What changed.** Beat Lab used to have five near-identical kits and two Afrobeats styles, so everything sounded alike. Now:

- **Genres:** Afrobeats (7 styles: Smooth, Afropop, Afro-fusion/Alté, Afroswing, Afro-rave, Street-pop, Afro-highlife), **Amapiano** (Classic, Private School, Sgija), **Afro House** (Deep Afro House, Gqom), and R&B (unchanged).
- **11 drum kits** that really differ (kick pitch/click/length, snare body vs rattle, clap spread, noise vs 808-metal hats): soft, punch, boom, tight, vintage, **afro, ama, dembow, highlife, house, gqom**.
- **Percussion instruments:** congas, bongos, djembe, talking drum (pitch-bending), floor tom. Each plays open / closed / slap / muted strokes depending on where in the bar it lands and how hard.
- **Bells & shakers:** agogo, cowbell, clave; shaker, shekere, caxixi, tambourine. Agogo and cowbell are fixed-pitch like the real instruments.
- **Log drum** (amapiano): classic / amapiano / wooden, with an octave layer and wooden click.
- **New keys, pads, basses, leads, plucks:** piano, clean guitar, house stab, strings, choir, plucked bass, deep sub, growl, rolling house bass, flute, horn, whistle, afro guitar, kora, marimba, nylon guitar, piano runs.
- **Sound panel** in Beat Lab (under the Genre/Style bar): change any part live, or keep "Style default". Your picks stay when you press New beat.

**Written, not rolled.** Styles can define:

- `riffs` (bass and log drum): `RIFF("x..x ..x. ..x. x.x.", "r r 5 8 5 3")` is a rhythm plus the chord note each hit plays (r root, 3, 5, 7, 8 octave, 9, 4, l low fifth, b step below). The line follows the chords.
- `kickB`, `percB`, `pluckVerseB`, ... : "B" parts that play on the answer bar of every two-bar phrase, so a groove asks and answers instead of repeating or adding random hits.
- `rules`: per-style section behaviour (e.g. amapiano intros start without the log drum and kick).

**Files.** `js/templates-afro.js` (all new genres/styles, easiest place to add more), `js/engine.js` (new kits and instruments, search "Extra sound libraries"), `js/beatgen.js` (riffs, answer bars, sound picks), `js/beatlab.js` + `index.html` (Sound panel).

Not in the new styles yet: samples. Everything is still synthesized in the browser, so no audio files were added; to add real samples later, hook them in where the kit voices are triggered in `engine.js` (`E.voices`).

---

## Mixing and the Mix Doctor (v2.1)

**Mix Doctor** (Mixer panel, "Check & fix my mix", `js/mixdoctor.js`): renders four bars of the chorus, listens to each instrument alone and to the whole mix, then checks: silent instruments, balance under the kick, low-end weight (share of energy under 150 Hz), bass/keys/pad crowding the singer's 1-4 kHz range, headroom (loudest peak aimed at -6 dBFS) and clipping, and stereo width. It fixes what it can with level trims and the master level, measures again (up to 4 passes, and the report always comes from the final measurement), and lists anything it cannot fix in plain words. Its limits (`MIXDOC` at the top of the file) come from the original Afrobeats and R&B genres.

**Loudness matching.** `LEVEL_DB` in `engine.js` holds a dB offset for each new sound so that changing a kit or instrument changes the sound, not the level. Only new sounds are listed; the originals are untouched. After changing a preset, re-measure and update the table.

**Engine fix.** A drum hit again while still ringing used to stay at full volume until the next hit when the browser lacked `cancelAndHoldAtTime` (Firefox) or handled it differently. `holdParam` now replaces the old decay with the same exponential curve, cut at the level the maths gives. This affects every drum and envelope, and should sound identical where the old way worked.

**Tuned after measuring.** Amapiano bass and log drum targets lowered (the mix was 72% under 150 Hz), and the gqom bass made darker (it was the loudest thing in 1-4 kHz).

**Known limits.** The mix is nearly mono (left/right match 94-98%, also in the original genres). Keys, plucks and leads vary by about 3 dB between measurements because of random detune, so only large level mismatches were corrected for them. Nothing here has been judged by ear.

---

## v2.2: your samples, stems, a checked download

- **Your own samples** (Beat Lab, Sound panel, "Your own samples"): load a WAV/MP3/M4A (up to 10 s) onto the kick, snare, clap, rim, hi-hat, open hat, shaker, percussion or bell. It replaces the synthesized sound, runs through the same fader, pan and effects, and is used by the Mix Doctor and every download. While a sample is loaded, the track's synth filter is opened up so the sample is not coloured by it. Samples are kept in memory only (`USER_SAMPLES` in `engine.js`), so they are gone when the page reloads. Tonal tracks (bass, keys, pad, lead, pluck, log drum) cannot take a sample, because one recording cannot follow the chords.
- **Stems** (Export panel, "Download stems (zip)"): four same-length WAV files (Drums, Percussion, Bass, Music) in one zip, at the same levels as the full mix. Each stem is rendered, encoded and released one at a time (a phone cannot hold four full songs in memory), and the zip is deflate-compressed where the browser supports it (about half the size). The impact and crash are on the drums stem only. Stems are not guaranteed to add up exactly to the full mix, because the master processing reacts to what it hears.
- **Check my mix first** (Export panel, on by default): runs the Mix Doctor before every download, stems and send to Pipeline/Studio. If the Doctor fails, the old auto-mix is used so the download still works.
- **The stop** (`stopBeforeChorus` in a style): on the last beat before a chorus the listed tracks drop out. It only applies where a chorus follows a section that has no snare-roll build, so you will notice it rarely.
- Zip writer and stem code: `export.js` (`renderStems`, `makeZip`).

Not built yet: a motif-based hook writer, a click/count-in, key-by-vocal-range, and learning from thumbs up/down.

---

## Melody toggle

Beat Lab makes a melody by default (the lead hook, the pluck, and a chime-type bell that plays chord notes). The **Melody** checkbox in the toolbar turns that off: the lead, pluck and chime bell stop, and the chords, pad, bass, log drum and all drums and percussion (agogo, cowbell, clave included) keep playing. It is a setting, not part of a beat, so it stays off when you press New beat, and it applies to playback, downloads, stems and the Mix Doctor (the Doctor only checks what will be heard). Code: `melodyOn` and `isMelodyTrack` in `beatlab.js`.


---

## Sound packs (v2.3)

`js/packs.js` holds 31 packs: Afrobeats 10, Amapiano 9, Afro House 8 and R&B 5. A pack is a matched set of drum kit, keys, pad, bass, lead, pluck, percussion, bell, shaker and log drum. A beat now picks one pack, and each style offers only the packs that suit it (every style has at least 5). The "Sound pack" picker at the top of the Sound panel chooses Auto (a different pack each beat) or one pack; a chosen pack stays when you press New beat and resets when you change genre. In Auto mode about 1 beat in 4 borrows one colour part (lead, pluck, percussion, bell or shaker) from another pack that suits the style; kit, bass, keys, pad and log drum are never borrowed. The Sound panel part pickers still let you override any single part.

Every pack was run through the Mix Doctor (peak about -6 dBFS, low end 21-59%). Two packs (Alté Dreams, Sunday Jazz) crowded the singer's range with wurlitzer keys and were switched to rhodes. Judged by measurement only, not by ear. To add a pack, add an entry to `PACKS` (ids must exist in `SOUND_MENU`) and run the Mix Doctor on it.


## Settings tab, Studio recording timing (v3)

- **New Settings tab** (4th tab, gear icon; also a gear button on the Studio transport and a link in Beat Lab's record panel). Saved on the device (`js/settings.js`).
  - **Microphone:** Earbuds mic (default) or the phone's own mic. Picked by device name; the tab shows which mic will be used, a Test mic button shows its level, and recording says if it had to fall back.
  - **Mic cleanup:** Auto (off for earbuds, on for the phone mic) / always on / always off. Replaces the old "Raw mic" toggle.
  - **Count-in:** off by default, 1 or 2 bars. Now real clicks in the beat's tempo (the old one was a silent 2-second wait). Beat Lab sends its BPM to Studio; a loaded file uses 100 BPM.
  - **Timing nudge:** -300..+300 ms on top of the automatic delay removal.
- **Latency (Studio):** takes were placed at the playhead with no correction, so they landed late. Now the mic is recorded in the audio thread (AudioWorklet) with the exact audio-clock time of its first sample, and the output + input delay is removed. Lossless instead of opus. Wireless earbuds use an estimated 200 ms when the browser reports almost none. Fallback without worklets: MediaRecorder (approximate timing).
- Tested in Chromium with a fake mic (settings, mic fallback, record, count-in, gear). Not tested on a real phone or with real earbuds.


## Timeline, quiet singers, background noise (v4)

- **Timeline like a DAW:** bar numbers and beat ticks when the tempo is known (Beat Lab beats), seconds otherwise; the grid behind the clips matches the ruler. ONE playhead over the ruler and all lanes (flag on top), placed from the scroll position so it cannot drift. Drag the ruler to scrub (snaps to the beat, edge-drag scrolls), the view follows while playing and recording. Red playhead = recording starts here / is recording.
- **Quiet singing:** the take level is now worked out from how loud the SINGING is, lifted up to +30 dB (Settings > Quiet singing: Auto / Normal / Off) or brought down when too loud; stray peaks go through a small limiter instead of holding the whole take back. (`polishTake` in daw.js.)
- **Background noise: VL Clean** (`js/vlclean.js`, new plugin, first in the chain). Autopilot listens to every take and decides: steady noise (fans, air-con, hiss, hum), wind and rumble (a low cut that only closes while the rumble is there), sudden noises between lines (kids shouting, horns, cars, dogs). It follows a changing noise over time, cuts less while you sing, and leaves a clean take alone. Not possible: removing a shout at the same moment as the singing, or a noise as loud as the singing. Tested on synthetic scenes only (fan, wind, shouting, clean), not on real recordings.


## Editing, zoom, beat read-out (v5)

- **Beat read-out:** every beat loaded in Studio is listened to (tempo, key, style, big parts) with the same analysis Autopilot decides from (`listenToBeat` in daw.js). Beat Lab beats send their exact BPM and key. The result drives the bar grid and the count-in, and shows as a chip beside the beat's name; tap it to correct tempo (with ½ / ×2) or key, and Autopilot uses the corrected values. The Auto tab says what Autopilot is working from.
- **Edit bar (`js/editing.js`):** Effects, Undo/Redo, Split at playhead, Copy, Cut, Paste, Delete, Zoom -/+/Fit. Delete removes only the selected part; Paste adds a NEW clip at the playhead on the active lane (tap a lane name or empty lane space; follows the armed lane) and never replaces: overlapping clips show in rows and both play. Pasted/split pieces of a take Autopilot already produced are not produced again. Selecting a clip no longer opens the Effects panel over the timeline: use the Effects button. Keys: Ctrl/Cmd+Z, Shift+Z, C, X, V, Delete, S.
- **Zoom:** pinch, Ctrl+wheel or buttons, around the pinch point; waveforms are drawn in 2048 px tiles so zoomed-in clips work on phones. Lane rebuilds keep the scroll position.


## Melody that fits the vocal (v6)

- **`js/melody.js`**: listens to the main vocal lanes (notes, rests, range, the key sung), reads the beat's chords per half-bar (chroma against major/minor triads, boosted for the key), writes short TRUMPET lines and mixes them. "Answer": a reply after a sung line, only in the gaps (never over singing), 2-4 short notes + a landing note on a chord tone, shape taken from the line just sung (inverted or kept), on key notes only. "Support" (optional): soft muted trumpet doubling (octave up) or harmonising (a third up) long sung notes. Amount: Subtle / Normal / Lots (default Subtle: about every second line).
- **Mix:** trumpet is a built-in synth (scoop, brass bloom, late vibrato, breath), high-passed at 170 Hz, 2.5 kHz pocket for the voice, -5 dB while the singer sings, short plate reverb, level set 8 dB under the beat and about 11-14 dB under the vocal, then checked against the vocal in 1-4 kHz and against headroom (the melody is lowered, never the beat). The report is shown in the Melody panel.
- **Where it lives:** one stereo buffer kept beside the beat (`VLDAW.api.setMelody`). Plays with the beat, is in the Studio mix render, and goes to the Pipeline merged into the instrumental. Melody row under the Beat lane (hide / remove). Regenerate = new seed. Undo.
- **Autopilot:** adds it by itself once the vocal is produced, if the beat has no melody (Beat Lab sends `noMelody` when its Melody toggle is off; a loaded beat counts as sparse when the analysis finds it not busy). Settings > Autopilot, and the checkbox in the Melody panel, switch that off. Removing the melody stops Autopilot re-adding it until a new beat is loaded.
- **Not claimed:** that it sounds good by ear (everything is judged by measurement: in key, on chord tones, off the singing, under the voice), or that the pitch tracker reads every real phone vocal correctly. Needs real takes to tune.

- **Any beat, not just Beat Lab's:** Autopilot listens to the beat for an existing lead line (pitch tracker on 350 Hz-3.5 kHz: a pitched line present 30% of the time with 2.5+ note changes a bar = a melody; chords and bass change about once a bar). No melody found = it adds one; a melody found = it leaves the beat alone (the Melody button still adds one on request). Tested with imported WAV files, with and without a lead line.


## Menu and Drafts (v7)

- **Navigation:** on phones a menu button (three lines) opens a drawer: Beat Lab, Studio, Pipeline | Drafts (with a count), Settings, and the Simple / Pro switch. The top bar shows only the menu button, the screen you are on, and Save. On laptops the top bar keeps labelled tabs in two groups (make music | your stuff) plus a "Save to drafts" button. (`js/nav.js`, `css/nav.css`)
- **Drafts** (`js/drafts.js`): "Save to drafts" in Beat Lab saves the beat as plain data (patterns, chords, sounds, seed, settings: tiny, reopens fully editable); in Studio it saves the song (beat audio, every lane and take as 16-bit audio, the melody, corrected tempo/key, playhead; takes Autopilot already produced stay marked as done). Kept in this browser's IndexedDB. The Drafts screen lists them (All / Beats / Songs) with Open, Rename, Copy, Delete; saving from a draft offers Update or Save as new; opening a song over unsaved Studio work asks first.
- **Not saved in a draft:** the FX-panel per-take undo history, and effect settings as editable chains (takes are kept as they sound, after processing).


## Rename and Pipeline tempo fix (v8)

- **Name:** the app is Voxloop Studio (short: VL Studio). Every "Vocal Vault" in the UI, file headers, download names (`voxloop-master...wav`, `VoxloopStudio_composite_...`) is updated. Code names: `VocalVaultX` globals are now `VLX` (`VLDAW`, `VLState`, `VLStudio`, ...), `vv-` events, classes and storage keys are `vl-`, `automix-vv.js` is `automix-vl.js`. Saved preferences (last screen, Simple/Pro, settings) are carried over from the old keys once, on first open.
- **Footer:** now just "Voxloop Studio".
- **Pipeline, "Vocal tempo: doesn't match the beat" on a vocal that was in time:** the check searched only +/-20% around the beat tempo and needed a clear peak there; a cover sung over a beat that still had the original vocals in it gave a flat tempogram, so it failed even though the vocal's overall tempo (94) equalled the beat's (94). Now, if the vocal's overall tempo is within 6% of the beat's it counts as a match. The message is also truthful now: it says half-time / double-time, "more than 20% away", or "close but not steady enough to be sure" as the case is.

- **Simple / Pro removed (v9):** it only hid three Pipeline controls (retune speed and friends, auto-enhance beat, higher harmony). They are now always shown; the switch, its script and its styles are gone from the header and the menu.

## Recording quality (v10)

- **Mic cleanup now defaults to Off** (and "Auto" from older versions means Off): the phone's call-style processing (noise suppression, echo cancel, auto-gain) dulls and squashes a singing voice, and on cheap phones it is a likely reason a vocal sounds thin next to a studio vocal. Turn it On only if the beat leaks into the mic.
- **Take check** (`js/takecheck.js`): after each recording the raw take is measured (level, background noise, clipping, how much top end was captured, the mic's own sample rate, the beat leaking into the mic, whether call-style processing was on). A toast offers "See tips" with plain advice; the edit bar has a Take check button for any recorded take. Thresholds were set on synthetic recordings, not real phone takes: treat them as a guide.
- **Phone speaker preview** (Phone button in the Studio transport): plays the mix through a small-speaker model (no low end, upper-mid push, mono, soft distortion) so the mix can be judged where many people will listen. Playback only, never the exported files.

## Safe work and offline (v11)

- **Responsive on slow phones:** noise cleaning, melody writing, saving a take, and drafts packing now yield to the screen every ~12 ms (`js/yield.js`) and show a progress bar with what they are doing. The work takes a little longer in total, but touches and scrolling keep working and the phone does not offer to close the page. Results are identical to before (same tests, same numbers).
- **Autosave and recovery** (`js/autosave.js`): the Studio project is saved quietly 3 s after any change, 0.6 s after a take is saved, and when the page is hidden. Each piece of audio is stored once, only when new or changed. Opening the app with an empty Studio offers "Bring your work back?". Stored on the device with Drafts, never uploaded. It also asks the browser to protect the storage from automatic clearing.
- **Offline and install** (`js/pwa.js`, `sw.js`, `manifest.webmanifest`, `icons/`): after one visit with internet the app opens and works with none. Installable (home-screen icon, opens full screen). Settings > "Install and offline" shows the status, the Install button (or the steps on iPhone), storage used, and "Protect my drafts".
- **IMPORTANT when you change any file:** run `python3 tools/build-sw.py` before publishing. It rewrites `sw.js` with a new version name, which is how phones know to fetch the update. Upload the new folders too (`icons/`, and `sw.js`, `manifest.webmanifest` next to `index.html`). The very first open must be online.
- Fonts come from Google Fonts: offline they fall back to the system fonts until they have been loaded once.

## More than a trumpet: lines that match the beat (v12)

- **Instruments:** the melody now uses the beat's own lead, pluck, chime bell and keys (the very parts Beat Lab's Melody switch removes), rendered offline through Beat Lab's engine, plus the built-in trumpet. A Beat Lab beat sends its own sound pack, so the added lines use exactly the sounds it was made with; any other beat gets the pack that suits its style (analysis genre, or from its tempo: slow = R&B, about 90-108 = Afrobeats, 108-118 = Amapiano, 118+ = Afro House), so it still matches. Settings: Melody panel > Sounds: "Match the beat" or "Trumpet only". If the engine is not available the lines fall back to a muted trumpet.
- **Jobs, each only where needed** (`write()` in `js/melody.js`): *answer* in the bigger gaps (trumpet / lead / keys by style), *fill* a 2-3 note pluck figure in a gap the answer did not take (a pickup into the next line or a small echo), *sparkle* a chime on the landing note when a verse or chorus ends, *support* (optional) a soft double or harmony of long notes in the loudest lines. A line is skipped where the beat is already busy in the mids (400 Hz-4 kHz, measured per 100 ms). A cap on notes per minute drops the least important first. Nothing plays over the singing.
- **Match:** notes are in the key and land on the chord's notes; pitch register differs per instrument and sits above the voice; a light swing from the beat's groove; fuller replies after louder sung lines; keys play a two-note chord; all lines are levelled together against the beat and the vocal and checked in the 1-4 kHz band.
- Beat Lab now sends the beat's sound, style and swing to Studio.
- Tested with a synthetic beat and vocal (in key, none over the singing, fills skipped where the beat is busy, levels about 12-13 dB under the voice). NOT heard by ear.

## Autopilot decisions (Pipeline)
- **Align** (`autodecide.js`): searches the whole song (up to ±30 s) for where the vocal's rhythm fits the beat, refines to 10 ms, and only makes a big move when the evidence is strong (or rhythm and first-sound agree). A vocal with no clear rhythm is left where it was recorded; it is never pushed seconds late on a guess.
- **Tone guard** (`studio.js restoreTop`, used in `automix-vl.js`): after clean-up, tuning and compression, the vocal's top end is compared with the untouched take; lost shine is put back (capped by take quality and beat brightness).
- **Mix polish**: clean R&B/Afrobeats takes use the lively "radio" tone; "natural" is only for rough takes.
- **Tune**: unclear sung/rapped → gentler strength cap (75%).
- Tests: `node tests/align.test.js`, `node tests/tone.test.js`.

## Octave brain (Pipeline, Tune step)
The Octave select (Auto / Raise one octave / Lower one octave / Off) is judged from THIS beat and THIS voice, not from fixed pitch numbers (`autodecide.js octaveBrain`):
- **Beat** (`pitchcorrect.js beatRegister`): the sustained bass and chord body (median spectrum over ~45 s from the middle), the beat's own gap above its bass, and where its chords sit (quartiles). Vibe (energy, space) comes from the mix brain.
- **Voice** (`octaveProfile`): the whole pitch distribution of the singing, per-line medians, and how much is steady held notes.
- For the voice where it is, one octave up and one octave down, it works out how much of the singing is ON the bass, UNDER the chords or far OVER them, and picks the placement that leaves the least. A move must fix most of the problem and beat the doubt in the measurement (short take, hard-to-read beat, lowering = rarer = more proof). A hard/busy beat asks for less proof to raise; a sparse one more. Lines the singer already sang an octave apart count as the singer's own evidence.
- Acts only on a sung vocal (unknown delivery needs more proof and some held notes); a rap is never moved; weaker evidence only suggests. Fixed numbers left: the physical limits of a lead vocal (C2..E6) and the relative weights of the three problems.
- Per line: lines already in the right register stay; moved lines keep their ups, downs and vibrato; unvoiced sounds pass through; pitch correction runs after.

## Key second opinion (Autopilot, Analyze step)
A beat can be ambiguous between a major key and its relative minor (A major / F# minor: the same seven notes). `AutoDecide.keyDecision` lets the singer's melody (where phrases land and rest) vote, weighed against the beat's own tonic confidence. Never overrides a Beat Lab key, never acts if the melody's seven notes differ. Tuning is unaffected either way (same notes).

## Other data-driven decisions
- Tuning strength cap for unclear delivery scales with how sure the voice check is.
- Tone guard brightness floor = the beat's own top-end level (not a fixed dB), boost cap scales with take quality.
- Tests: `node tests/octave.test.js` (voice, beat, key and lowering), `node tests/tone.test.js`, `node tests/align.test.js`. Synthetic audio only; tone/timbre still needs ears.

## Autopilot deck (Pipeline)
- `js/apdeck.js` + `css/apdeck.css`: one full-screen card at a time; a finished card swipes off to the left, the next slides in from the right. The page underneath never scrolls while Autopilot drives (`window.VLNoAutoScroll` makes the step-reveal `scrollIntoView` calls a no-op for the five step sections).
- After **Send mix to Pipeline** (Studio sets `window.__vlFromStudio` and fires `vl-sent-from-studio`) a card asks **Autopilot or Manual**. Manual closes the deck and starts nothing. Autopilot loads the audio, proposes an alignment, asks you to **confirm it** (nudge -100/-10/+10/+100 ms, hear it), then asks **which parts you want to do yourself** (Clean-up, Tune, Mix & master: Auto / Me).
- A part set to "Me": the deck steps aside, the page goes to that step once, a small "Continue Autopilot" bar waits. If you ran the step yourself, your result is kept, not redone.
- Direct uploads with the Autopilot switch on skip the first question (the switch is the choice) but still confirm the alignment and the parts.
- Tested in a real browser at phone size (`/tmp`-style scripts, see tests/e2e/run.js for the existing flow, which now taps through the deck).

## Corrections made in Studio carry to the Pipeline
Studio keeps a corrected key/tempo ("Not right? Correct it") in its own beat info; the Pipeline used to re-detect both from the audio file it received. Now `sendToPipeline` (daw.js) puts what is exact (set by you, or told by the Beat Lab) into `window.VLKnownBeat` with a `fileKey` (name|size of the beat file), and `script.js knownBeatFor()` recognises the beat by that file. The Pipeline then shows "Set by you in Studio • exact", the Tune step uses it, and Autopilot does not second-guess it with the melody vote. Detected (not corrected) values are not carried: the Pipeline detects as before.

## Melodic flow vs rap (Tune step)
Found on a real Afrobeats cover: 194 of 219 notes were classed "speech-like" (each short note slides) and left exactly as sung, so only 64% of the vocal ended up in the beat's key. The per-note speech test (fixed wobble thresholds) cannot tell fast melodic flow from rap.
- `pitchcorrect.js planCorrection` now judges each LINE (notes with no 0.35 s gap): how **pitched** it is (tracker certainty), how much of it is **held notes** (stays within 35 cents for 120 ms; a melody has them, a rap contour only glides: 0.48 on the real vocal, 0.42-0.75 on sung synthetics, 0.00 on three synthetic raps), and how much of it **clashes** with the key. Lift = melodic x clash; speech-like notes on a lifted line are tuned in proportion to it. Rap-like lines stay as performed.
- Tune step: new switch "Tune melodic lines that clash with the beat" (on by default; `spokenAuto`), the status line now says why notes were left alone (close to the key already / rap-like / lifted), and a one-tap "Tune the N rap-like notes too". Autopilot's summary carries the same "Why".
- Real vocal through the app: in the beat's key 59% -> 87%; melody's own key D# major -> A major (the beat's key); big pitch jumps 30 -> 25. Tests: `node tests/spoken.test.js`.

## Land every note on the key (Tune step switch, on by default)
Goal: every HELD note of a melodic line sits on a note of the key, and it still sounds sung. Measured on a real cover (126 held notes, the app's own settings: strength 85%, retune 50 ms, flatten 40%):
| | within 5 c | within 10 c | within 25 c | frames in key | big pitch jumps | vibrato kept |
|---|---|---|---|---|---|---|
| raw vocal | 6% | 13% | 29% | 59% | 30 | 100% |
| app before | 21% | 44% | 81% | 87% | 25 | 71% |
| app now | 70% | 83% | 95% | 90% | 20 | 61% |
What it does (`pitchcorrect.js planCorrection`, options `lockMelodic`, `settleShortNotes`, `glideShort`):
- **Lock**: a confidently melodic, clashing line (lift >= 0.5) is pulled the whole way onto the key, whatever the strength slider and the line's zone strength say; those still govern every other note.
- **Short notes settle**: one retune time cannot land a 90 ms note. A note's retune time is capped at 14% of its own length (floor 8 ms); long notes, scoops, slides and vibrato keep the slow glide. 14% is where accuracy stops improving and vibrato starts to be squashed (10% -> 48% vibrato kept, 4% -> 42%).
- **Fragments glide**: bits too short to settle on (under ~57 ms with the settle clock; otherwise under twice the retune time) get no target of their own; the correction glides through them between the real notes before and after.
- Every frame in key is impossible by design: the slides between notes pass through other pitches. The aim is every held note.
- Known limits: the misses left (about 17% beyond 10 cents, 5% beyond 25) are mostly 70-120 ms notes and notes that slide inside themselves. Tone/timbre after tuning needs ears. Tests: `node tests/spoken.test.js`.
- Diagnostics: the app keeps the full options of the last tune in `VLState.tuneOptionsUsed`.

## Beat Lab drums are recordings now (v2.4)

**What changed.** Beat Lab no longer synthesizes its drums. Every kick, snare, clap, rim, hi-hat, open hat, shaker, percussion and bell is a real recording (drum-machine hits and acoustic hand percussion) in `samples/<genre>/<type>/<1-5>.wav`. Each genre has **5 recordings per type**, and every new beat picks one of the five for each type at random, never the one the last beat used. The synth drum kits, the extra kit table, the percussion/bell/shaker synth kinds and the drum parts of the sound packs were removed. The Record-your-vocal panel was removed from Beat Lab (recording stays in Studio).

**Still synthesized:** keys, pad, bass, lead, pluck, log drum and the impact/crash transition effects. These follow the chords, which one recording cannot do. The sound packs (`js/packs.js`) now cover these tonal parts only.

**Files.** `js/samplebank.js` (picking, loading, caching), `js/samplemap.js` (generated: original name of each file), `samples/CREDITS.md` (sources and licences), `tools/build_samples.py` (rebuilds `samples/` from the source libraries; the curated list of 180 files is at the top). A beat stores its picks as `beat.sound.drums`, so Studio and every download play the same files. Sound panel, "Drum samples": one select per type, "Auto" (new pick every beat) or a fixed number. Locking the drums, hats or percussion group keeps their recordings. `DRUM_MAKEUP_DB` in `engine.js` sets each type's level against the mixer.

**Licence note.** Hand percussion and claps are CC0 (VCSL). The drum-machine hits come from a community collection that states no licence: see `samples/CREDITS.md` before publishing the app.

**Checked** in Chromium: all four genres load, every new beat changes every type, picks stay when fixed, playback and the offline download render play the drums (no clipping, drums and bass within a few dB). Not checked by ear.

## v2.5: real instruments, a producer brain and Trap
- Beat Lab now plays **recorded instruments** (piano, e-piano, organ, guitars, strings, trumpet, sax, flute, kalimba, marimba, 808 bass, upright/electric bass and more) next to the synths. A beat stores them as sound ids like `s-piano`.
- **js/producer.js** is the "producer": it picks the vibe (or uses the one you choose in Sound > Vibe), then scores every instrument for every part by genre, style, key (minor/major), tempo and vibe, and only uses a recording where one fits. It follows mixing rules (no two instruments of one family, no instrument twice, parts moved into the instrument's range) and writes a note saying what it chose and why. It is a rule-based system written as music knowledge, not a language model.
- New **Trap** genre (Hard Trap, Melodic Trap, Drill): half-time snare, rolling hats, a pitched/gliding 808, and its own drum kit (samples/trap).
- Recorded instruments are downloaded the first time a beat uses them (about 150-400 KB each) and cached by the service worker.

### v2.5.1: nothing is synthesized any more
- Every sound in Beat Lab is a recording: drums, percussion, all tonal parts, the log drum (recorded marimba / balafon / mbira, played short), the crash and the impact. The synth classes and presets are removed; beats saved by an older version map their synth sounds to the nearest recording.
- The instrument packs are gone: the producer (js/producer.js) chooses every part, guided by the Vibe selector. The melody tool's trumpet is the recorded trumpet, and the Studio "fill" tool adds recorded drums and instruments (kit samples for the beat's genre, recorded piano / cello / bass / marimba) instead of generated ones.
- Mixing: js/mixcal.js re-sets the starting faders for the recordings (measured against each genre's balance targets); the live auto-mix still fine-tunes during playback.

### v2.5.2: checked and fixed
- French horn: removed its two highest notes (a 14-semitone hole in the recordings); higher notes now fold down an octave.
- 808s: the raw TR-808 kick glides in pitch for 0.4 s, which made short bass notes sound up to 2.5 semitones sharp. They are now built on the steady part of the same recording and measure within a few cents of the written note from 0.1 s on.
- Violin, trumpet and sax get a gentler top end (they were harsh in the 2-6 kHz range when stacked); bass levels were re-matched.

### v2.5.3: the producer arranges, too
- After choosing instruments, the producer reviews which parts play in each section (js/producer.js, producerArrangeSong): one voice owns the melody in calm vibes, hard/dark verses stay bare with the pad arriving as a lift, calm bridges thin out, and the last chorus always brings the lead in. What it changed is listed in the beat's note.

### v2.5.4: Variation and "Make it ..." buttons (Beat Lab)
- **Variation** keeps the key, chords, drums and instruments; two of hats / percussion / bass line (random) and the arrangement are new.
- **Make it Darker / Brighter / More bounce / Calmer / More romantic / Harder / Dreamier** keeps the key, chords, drums, hats and bass line; the producer picks new instruments and a new arrangement for that mood (never repeating the last instrument for a part).

## v2.5.5
- Mix Doctor checked against the new recorded instruments: it works on all five genres. It is a mix checker, separate from the producer brain, so it was kept as is.
- Trap now has its own low-end limit (68%) because an 808 is meant to carry more weight, so Mix Doctor no longer trims the bass for that.
- Open hats get a little more level in the starting mix.

## v2.5.6
- Cleanup: removed 21 unused old synth `sound:` lists from the genre templates (nothing read them since every sound is a recording now). All genres re-tested.

## v2.5.7
- Melodies: the chorus and bridge hooks now ask and answer. Bars 1-2 end open (on the 3rd or 5th of the chord, like a question), bar 3 turns the same moves upside down, and the last note settles home. Checked on 200 generated beats across all genres.
- Faster generation: while a beat plays, Beat Lab quietly fetches the instruments the producer is most likely to pick next for that genre, one recording at a time. It is skipped on data-saver and low-memory phones.

## v2.5.9
- Song form editing is now per part, on the timeline itself. Tap a block (Intro, Verse, Chorus, ...) and use the bar under the timeline to change its type, make it shorter or longer (2 bars at a time), move it earlier or later, duplicate it, or remove it.
- A removed part goes greyed into a "Removed" corner under the timeline. Tap it to bring it back where it was, with the same tracks it had. The tray empties when a new beat is made.
- "More form tools" keeps: add a part, start with the chorus, shuffle the parts, new random form.
- Songs are different every time ("Auto (varied)" is the default Form): can open with the chorus, skip intro/pre/bridge, parts of different lengths.

## v2.5.10
- "No sound" help. Every sound is a recording now, so if the sound files cannot be loaded the beat is silent. Beat Lab now says why in the status line: page opened from a folder (file://) instead of a web address, sound files that failed to download, or the browser holding audio back.
- iPhone/iPad: Play now tells the phone it is playing media, so the ring/silent switch no longer mutes the beat.

## v2.5.11
- Works when you double-click index.html (file://). Browsers refuse to load audio files from a folder, which made Beat Lab silent. The audio now also ships as small script files in `fileaudio/` (made by `python3 tools/build_fileaudio.py`), and the app reads from those when opened from a folder. Over a web address nothing changes. Keep the `fileaudio` and `samples` folders next to index.html.
- If you add or replace a sample, run `python3 tools/build_samples.py` / `build_instruments.py` as before and then `python3 tools/build_fileaudio.py`.

## v2.6.0
- Two downloads instead of one big one, so the audio is never shipped twice (about 13-14 MB each, down from 26 MB):
  - **folder edition** (`-folder.zip`): for double-clicking index.html. Audio as `fileaudio/*.js` only.
  - **web edition** (`-web.zip`): for hosting online. Audio as `samples/` only.
  Build both with `python3 tools/package.py <version> <out_dir>`.
- Real log drum importer for amapiano: `python3 tools/add_logdrum.py <folder> "licence note"`. Drop one recording per note in a folder (name them with the note, e.g. `C2.wav`, or the MIDI number, or let it measure the pitch). It trims and levels them, registers `log-drum`, matches its starting level to the marimba, makes the producer prefer it for amapiano's log drum, and rebuilds `fileaudio/` and the service worker. Tested with synthetic tones, not real recordings.

## v2.6.1
- "Why these sounds?" under Instruments: for every instrument of the beat, what the producer saw in it, and how well it suits the genre and the mood ("a perfect fit", "a good fit", "an unusual choice", "a bold choice"), plus how the song is arranged.
- Mix-drift test: `tests/mixdrift.js` renders beats of every genre and fails if a main track moves more than 4 dB (pluck/pad 6.5 dB) from `tests/mix-baseline.json`, drifts too far from its target, or the mix loses headroom (peak above -1 dBFS). After a deliberate sound change, run it with `--update` to accept the new levels. Needs Playwright and a server (see the top of the file).
- Hi-hats of afrobeats and afrohouse start a little louder (they measured quiet).

## v2.6.2
- **Keep instrument**: a row of buttons under the Lock row, one per instrument of the beat (e.g. "Bass: 808 punch", "Lead: Trumpet"). Press one and New beat keeps that instrument while the producer builds the rest around it. Checked: the bass stayed the same over 8 new beats while the lead kept changing.
- **Back** button next to Play: steps back through the beats you had before (the last 30), including form edits. Useful when the beat you liked is gone.

## v2.6.3
- Memory guard for weak devices. Decoded instruments are large (all 29 at once is about 140 MB), so the app now keeps a memory budget for them (45 MB on a 1 GB device, 60 MB on 2 GB, 110 MB when the browser does not say, 200 MB on 8 GB or more). When it is passed, the instruments you used longest ago are freed (the current beat and the one before it are never freed, and a freed instrument just downloads again if needed). On devices reporting 2 GB or less, the big instruments load every second note (the app re-pitches the rest). Background warm-up now only runs when there is room.
- Measured with the CPU slowed 4x and 6x: no main-thread freeze over 200 ms while playing and pressing New beat; the longest pause was about 0.1 s.

## v2.7.0
- **Loading indicator**: while a beat's drums and instruments are being fetched, a pill under the buttons shows "Loading sounds 12/40" with a small progress bar, and hides when the beat is ready. The first beat's sounds start loading as soon as Beat Lab opens.
- **New look for the grid** (the rows at the bottom, one per sound): colour by family (drums, hats, percussion, low end, harmony), beat numbers (1 2 3 4) above, a small gap between beats, the playing step highlighted in every row, the instrument's name under each melodic row, hits glow and show how hard they are played.
- **Edit pattern**: press "Edit pattern" above the grid, then tap or drag the boxes of the drum and percussion rows (kick, snare, clap, rim, hat, open hat, shaker, percussion, bell) to add or remove hits. In a song, pick which part you are changing (Chorus, Verse, ...) or tap that part on the timeline; the change applies to every part of that kind. A new hit sounds when you tap it, and the beat plays it from the next bar. "Reset pattern" puts it back as it was. The rows that play notes (bass, log drum, chords, pad, pluck, lead) follow the chords and melody, so they are shown but not drawn by hand; use New beat, Variation or Keep instrument for those.

## v2.7.1
- Edit pattern now covers more rows: besides the drums and percussion you can draw hits for the **bass, log drum, chords, pad and pluck**. Only the lead stays read-only (its notes are written note by note, so a new hit would have no note). Checked by rendering each row before and after an edit: the sound changes every time.
- New **Pitch tool** (next to Hits): in edit mode, bass and log drum hits show their note (R = root, 3, 5, 7, 8 = octave); tap a hit with the Pitch tool to step it to the next note. A new bass or log drum hit starts on the root. Where a style has a written bass or log drum riff, the change edits that riff (so it applies wherever the riff plays).

## v2.7.2 (loading can no longer get stuck)
- Fixed: the "Loading sounds" bar could sit still and the page could freeze on a slow computer opened straight from the folder.
- Sound files now load a few at a time (not dozens at once), newest beat first, each with a time limit. A file that never answers counts as failed, so the bar always finishes.
- The same file is never read twice at once; the automatic "try again" for a beat's sound is capped at 3 tries with a short pause (it could loop before).
- A beat never waits more than 60 s for its sounds: it plays with whatever has loaded.

## v2.8.0 (melody editor, and a producer that learns your taste)
- **Melody editor.** A new Melody panel under the step grid is a piano roll for the lead. Pick the part (chorus, bridge or pre-chorus), tap an empty box to add a note (drag right to make it longer; "New note" sets the starting length), tap a note to remove it. You hear each note as you add it. The melody you edit is the one the song plays, so a change to the chorus applies to every chorus (and the outro). "Reset melody" brings the original back. Only available for songs (a plain loop has no lead).
- **The producer learns your taste.** Keeping an instrument counts as a vote for it. In "Why these sounds?" you can also tap "More like this" or "Less like this" for a whole beat (tap again to take it back). Next time the producer picks, instruments you liked score up to 50% higher and ones you did not up to 50% lower, so there is still variety. "Forget my taste" clears it. It is stored only in your browser (`js/taste.js`).

## v2.8.1 (melody editor upgrades)
- Drag a note up or down to change its pitch (it plays as you move); tap it without moving to remove it.
- The rows are labelled with real note names (A3, C#4...) so the octave is clear.
- A playhead follows the song through the melody while it plays, and the roll scrolls to keep the playing bar in view.
- Fixed: drawing a note in a later bar no longer snaps the roll back to the start.

## v2.25.0 (Spice: every beat gets its own signature)

Beats felt alike: the same wall of hats and shaker, the same percussion, the same lead-in to every chorus. Now every beat rolls a **spice**, in three parts, and pressing New beat in the same style gives a different one.

- **Main spice (the character), one of twelve**, chosen from a list written for each of the 28 styles: *Clave pulse* (a 3-2 / rumba / bossa clave that flips every bar), *Talking drums* (two percussion voices ask and answer), *Triplet rolls* (hat rolls with the in-between hats thinned so they pop), *Bounce kicks* (off-beat kick patterns, the bass locks to them), *Half-time chorus*, *Off-beat stabs* (short keys instead of held chords), *Stop-and-go* (a beat of near silence at phrase ends), *Lazy pocket* (snare behind the beat, extra swing, ghost notes, thinner hats), *Four-floor drive* (off-beat open hats, four-on-the-floor chorus kick, off-beat bass), *Ghost-note groove*, *Bouncing bass* (octave jumps, syncopation), *Log drum bounce* (Amapiano).
- **Lift (how it leans into a chorus):** reverse cymbal swell, filter sweep, both, a one-beat stop, a two-beat stop, or a bar where the hats and percussion hush.
- **Extra (a habit at phrase ends):** snare drags, percussion fills, bass runs, open-hat lifts, or none.
- **The beat always differs from the last ones of its style:** the choice avoids the last three used in that style and never repeats the spice of the beat it follows; each choice also rolls its own details (which clave, which kick pattern, which drum plays it), so 8 beats of one style gave 4 to 8 different main spices.
- **The spice always has its instrument:** the tracks a spice plays on are switched on in verses, pre-choruses and choruses (the layer cap then drops the least important other layer, so beats do not pile up). The tracks that carry the backbeat are never used for clave or talking drums.
- **On screen:** Beat Lab has a "Spice" line (name, lift, extra, and what they do in plain words) and a **More spice** button that keeps everything and rolls only the spice. "Make it darker / brighter ..." keep the spice; **Variation** and **New beat** roll a new one. The "Why these sounds?" panel also lists it.
- **Beats made around a voice (Vocal Sketch)** get a gentler version: no half-time chorus, 30% to 45% less strength, and nothing added in bars where the singer is busy (five or more notes); lifts and stops still apply. The timing push of Lazy pocket is not used there.
- **New files / changes:** `js/spice.js` (new: `spiceRoll`, `spiceApply`, `spiceFeel`, `spiceClaim`, `spiceRespice`, `spiceLine`, constants `SPICE_*`); `js/beatgen.js` (rolls the spice in `generatePattern`, `loopSpice`, a hook in `songBarView` and `loopBarView`, short stab lengths, lead lengths follow cut hits; `beat.spice` is plain JSON and `beat.swing` may be set by it); `js/engine.js` (`E.fx.reverse`, reversed crash cached in `E._revBuf`, filter sweep in `playBarStart`, `stopAll` also stops the swell); `js/beatlab.js` (`refreshSpiceUI`, "More spice" button, `keepSpice` for the Make-it chips); `index.html` (script tag after beatgen.js, `#bl-spice` row); `css/style.css` (`.beatlab-spice*`); `sw.js` rebuilt; `tools/spice-audit/` (not part of the app).
- **Measured (a stand-in for listening):** 28 styles x 8 beats: zero invalid bars, spice audible in at least 97% of verse and chorus bars, the same bar is identical every time it is asked for, old drafts without spice still play and can get one with More spice. Roughly a quarter of the note positions differ from the same beat without spice. In a render, the reverse swell lifts the sound above 3 kHz by about 13 dB across the last half bar before a chorus, and the filter sweep takes about 19 dB out of the keys' top end before it opens on the chorus.
- **Not checked by ear:** whether each spice sounds good in every style. The weights are my judgement of what fits where; tell me which ones you like or dislike and I will change the lists. Backbeat can disappear in about 10% of Afro house bars on purpose (stops at phrase ends).

## v2.24.0 (Beat Lab replaced inside your updated Voxloop, ready for GitHub)

Your updated Voxloop (with your own Studio and Pipeline changes) is the base. The Beat Lab from v2.4 to v2.23.0 replaces the old Beat Lab section, and nothing else of yours was touched.

- **Kept exactly as you had it:** `js/studio.js`, `js/daw.js` (merged, no conflicts), `js/autopilot.js`, `js/autodecide.js`, `js/apdeck.js`, `css/apdeck.css`, `js/fxrack.js`, `js/pitchcorrect.js`, `js/tune.js`, `js/script.js`, `js/automix-vl.js` (merged) and all your tests (`align`, `tone`, `octave`, `spoken`, `tests/e2e/`).
- **Replaced by the new Beat Lab:** `js/beatgen.js`, `js/beatlab.js`, `js/engine.js`, `js/export.js`, `js/templates*.js`, `js/blux.js`, `js/vocalsketch.js`, `js/vocaldsp.js`, `js/producer.js`, `js/taste.js`, `js/melodyroll.js`, `js/lustguide.js`, `js/genrefeel.js`, `js/mixcal.js`, the sample banks and maps, the `samples/instruments/` and `fileaudio/` folders, `css/blux.css`, `css/vocalsketch.css`.
- **Moved out of the way (not loaded any more):** the old sound-pack picker `js/packs.js` and the old "Record your vocal" panel `js/vocalrec.js` (with its `#vr-panel`). They are in `archive/old-beatlab/` in case you want anything from them. Vocal Sketch (Sketch tab in Beat Lab) now does the job of singing a part to get a beat. `beatlab.js` still calls `window.VoxloopVocal.refreshSections()` only if it exists, so nothing breaks without it. The older README sections about packs and the vocal recorder below are history.
- **`index.html`:** the CSS links are `apdeck.css`, `vocalsketch.css`, `blux.css`; the script list is the new Beat Lab scripts in their working order, then your `apdeck.js`, `autodecide.js` and `autopilot.js` at the end. **`sw.js`** was regenerated with `python3 tools/build-sw.py` (357 files cached; the big sample folders download the first time each sound is played).
- **Checked:** page loads with no errors and no missing files, also from a sub-folder address like GitHub Pages uses, and the service worker installs there; your Pipeline test (`tests/e2e/run.js rap_inSync`) ends "done" with no page errors; `align`, `tone`, `octave`, `spoken`, `brain`, `phrase`, `gate`, `voiceid`, `master`, `harmony` pass or print the same as before; Vocal Sketch builds a beat from a real voice note and plays it with the voice.
- **Not caused by the merge, but you should know:** `tests/key.test.js` prints "WRONG notes" for 6 major-key cases, and it does so on your own zip as well. `tests/e2e/studio.js` clicks a Studio button that is hidden at phone width, so it stops at the first step in your version too. `beat1.test.js` shows `afroOffbeat 7/8` or `8/8` between runs (random).
- Not checked by ear. Microphone recording on https is still untested.

## v2.23.0 (found by a beat audit: loudness, too many layers, voice buried)

A new measuring tool (kept outside the app, in `audit/`) renders real beats, then measures the audio: loudness (LUFS), balance, kick and snare punch, timing against the grid, which notes ring, how many layers play, and how loud each section is. It also draws a spectrogram. What it found, and what changed:

- **Normal Afrobeats (Smooth and Afropop), 4 beats:** 19 to 20 LUFS quiet (finished beats sit around -14 to -9), 11.5 to 12.2 layers playing at once in verses and choruses, the chorus only 1.7 to 2.2 dB louder than the verse. The notes themselves are in key: all played notes are chord tones, and the "major third over a minor chord" the audio showed was the 5th overtone of the bass recording, not a wrong note. The instrument recordings are in tune (all within 25 cents except the kalimba and mbira, which are naturally uneven).
- **`js/beatgen.js`**: `rollPresence` can now cap the number of tracks playing at once (`t.maxLayers`, per kind of section, plus one for the final chorus); the least important tracks step out first (new `LAYER_PRIORITY`: kick, snare, bass, chords, hat, shaker, clap, pluck, pad, perc, rim, log drum, lead, bell, open hat).
- **`js/templates.js`**: `maxLayers: { default: 8, chorus: 9, bridge: 6, intro: 5, outro: 5 }` on the Afrobeats template only (both styles). Measured after: 8.2 to 8.4 layers (was 11.5 to 12.2). Every other genre is unchanged.
- **`js/vocalsketch.js`** (Vocal Sketch beat for a voice): `masterBeat(buf, target, makeRoom)` brings the beat to about -15 LUFS (BS.1770 K-weighted, gated loudness measured by `lufsOf`) with a look-ahead peak limiter (`limitChannels`, ceiling -1.5 dB) and a 3.5 dB dip around 2.4 kHz (`carve`) so a voice is clear. The "Hear it with your voice" mix puts the voice about 4 LU above the beat (measured on the sung part, `MIX.vgain`; the slider moves it from there) and brings the whole mix to -15 LUFS. Saving "the beat alone" saves this finished beat.
- Measured on Tempo114 (Late Night, dark): beat -24 to -25 LUFS before, -16 now, true peak -1.2 dBTP. Voice against beat in the 1 to 4 kHz zone: the voice was 5 dB under the beat (median) with the old preview mix, now +1.6 dB over it (the worst tenth of the bars: -8.5 dB before, -0.6 dB now).
- Not changed (only measured): the chorus lift is still small (about 2 dB); the Afrobeats beats are bass-heavy (the low-mid band 150 to 400 Hz is the loudest); kick timing wobble of about 9 ms is the humanize setting working as designed.
- Not checked by ear.
- No new files in the app. New names in `vocalsketch.js` (inside the closure): `biquad`, `kWeighted`, `lufsOf`, `limitChannels`, `carve`, `masterBeat`. New globals in `beatgen.js`: `LAYER_PRIORITY`.

## v2.22.0 (Afrobeats: the pluck plays a riff, not a wandering run)

- Reported on the normal Beat Lab Afrobeats: the plucks sounded random and out of place. Cause, checked on generated beats: the pluck used `arp: "up"`, a run that climbs through the chord tones, wraps back down by up to two octaves, and starts on a different note every bar (`bar % 3`), so no figure ever came back.
- **`js/beatgen.js`**: new mode `"riff"` in `arpNotes(hits, c1, c2, mode, bar, kind, seed)` (two new trailing arguments, passed from `finishView` as `p.kind` and `beat.seed`). New `PLUCK_RIFFS` (six 8-step figures), `riffPool(chord)` (the chord's own notes within one octave from A4, plus the octave above) and `riffNotes(...)`: each step of the bar has its own place in the figure (a hit that is left out does not move the others), the figure comes back every bar and follows the chord (the second half of a two-chord bar uses the second chord), choruses use another figure than verses, the figure is picked by the beat's seed, and every fourth bar the second half lifts by one chord note as a small answer. Notes only move by a step or two of the chord.
- **`js/templates.js`**: Afrobeats styles Smooth and Afropop: `arp: "riff"` (was `"up"`). Every other genre and style keeps its arp.
- Checked on generated beats (4 keys, both styles): the same notes come back in every bar of a section, all notes are chord tones of the chord playing, all notes within A4 to about A6.
- Not checked by ear (no way for me to listen): a quick A/B render, old and new, of the same beat is in the delivery. The pluck rhythm itself (which steps play) is unchanged and still varies a little per bar, by design.
- Tests: harmony, brain, phrase, vocaldsp pass; beat1 shows afroOffbeat 7/8 as before (not related).
- No new files. New globals: `PLUCK_RIFFS`, `riffPool`, `riffNotes`.

## v2.21.1 (Vocal Sketch: the voice in "Hear it with your voice" no longer sounds like static)

- Cause: `take.pcm` is the 16 kHz copy made for the pitch analysis (`D.resample16k`, a box average: no sound above 8 kHz and aliasing noise). v2.21.0 laid that copy on the beat, so the voice sounded thin and crackly.
- **`js/vocalsketch.js`**: `addTake` now keeps `t.hi = { x, sr }`, the take as it was recorded or imported (full band, mono). `placeVoice` reads `t.hi` and resamples with a cubic interpolation (it falls back to the 16 kHz copy, also cubic, for takes restored from a draft, because drafts only store the 16 kHz copy, so a restored draft still sounds duller until the voice is imported again). The fade at both ends is now 15 ms in, 5 ms out.
- Checked on Tempo114: energy of the voice in the mix between 8 and 12 kHz went from 0.9% to 13% (the original note: 9.5% in a different 20 s window), so the top end is back.
- Not done: drafts do not store the full-quality voice (it would make a draft about 6 times larger).
- No new files, no new globals.

## v2.21.0 (Vocal Sketch: hear your voice with the beat, nudge it, save it aligned)

- **`js/vocalsketch.js`**: new card 5 "Hear it with your voice" (`vs-mixcard`, shown after a build). `ensureMixBeat()` renders the beat once with the same path as the Download button (`renderBeatForOutput`, so the same sound and mix, bar 1 at time 0 for Vocal Sketch beats) and keeps it until `current` changes. `placeVoice(beat, rate, withNudge)` lays every take on the beat's own time: the take's time 0 sits at (start of the part + nudge - the take's bar-1 offset), so a pickup sung before "1" is kept; each take is cut after its bars + 0.4 s, with a short fade at both ends. `mixBuffer()` adds the voice (x1.5 x the "Voice louder or softer" slider) to the beat (x0.8) and always scales the mix to a peak of 0.9. Buttons: Hear my voice with the beat / Stop, nudge (10 ms per tap, -500 to +500; default +10 ms because the kick samples peak a little after the grid), Save voice + beat (.wav) and Save the beat alone (.wav) (`encodeAudioBufferWav(buf, 16)` + `downloadBlob`, named like the normal export, with `-with-voice`). The preview restarts when the nudge or the level changes; `stopAll()` also stops it. State is in `MIX` (inside the Vocal Sketch closure); test hooks `VocalSketch._mix`, `_mixBuffer`, `_placeVoice`.
- **`css/vocalsketch.css`**: width for `#vs-nudgeval`.
- Uses existing globals only: `renderBeatForOutput`, `bootAudio`, `encodeAudioBufferWav`, `downloadBlob`, `exportFileName`, `current`.
- Checked on Tempo114 (headless): the first sung sound lands at 7.415 s against 7.403 s expected (bar 4 at 8.446 s minus the 1.036 s offset plus the 10 ms nudge); two nudge taps move the voice by exactly 20 ms and restart the playback; both saves work; the saved mix peaks at -0.9 dB. All earlier tests pass.
- Not checked: playback through a real phone speaker; that the saved mix sounds the same as the in-app preview was not compared sample by sample (both come from `mixBuffer`).
- No new files, no new globals.

## v2.20.2 (Vocal Sketch: a groove you can nod to)

- Reason: the Light beat of v2.20.1 was about 80% low bass (20 to 120 Hz) with almost no snap, and in some builds the snare entered only after 2 to 4 bars or was missing, and the top percussion was a sparse, random tick. Nothing to nod to.
- **`js/beatgen.js`** (only beats with `beat.voice.groove`; every other beat is unchanged): new `applyGroove(beat, bar, tracks, probs, present, skip)`, called LAST in `songBarView` (after `applyVoice` and `applyVariety`, so the thinning cannot remove it): the backbeat never drops (every snare step with probability 0.5 or more, and the clap with it), the kick always lands on one, the bass lands with it, the top percussion (hat, else shaker) plays a steady 8th-note pulse (under a very busy line, 35% of the off-beat 8ths of that bar may drop; with `groove.calm` the 16ths between are mostly removed). New `shapeGroove(beat, velocities, present)`, called in `finishView`: kick on one x1.18, snare x1.15, clap x1.1, top percussion: off-beat 8ths x1.25, beats x0.85, 16ths x0.55 (x0.85 more in a calm mood). In `songBarView` the kick, snare, clap, bass, chords, hat and shaker are present from the first bar of every sung part (no slow entrance; the intro keeps its own build-up).
- **`js/vocalsketch.js`**: `beat.voice.groove = { calm }` (calm for chill, romantic, dreamy, soulful, or dark with low energy). `trimLayers` now always switches on kick, snare, bass, chords in sung parts, and guarantees one top percussion (hat is kept for every mood in Light; the shaker only in Medium and Full).
- Checked on Tempo114 with 24 builds (Afro-Lust, R&B, Trap, 8 builds each, all different seeds): in every verse bar the snare is present, the kick is on one, and the top percussion has at least 5 hits (usually 8). Rendered Light beat: energy 20 to 120 Hz from 81% to 64%, overall level up from 0.063 to 0.094 RMS (about +3.5 dB).
- Tests: vocaldsp, brain, harmony, phrase, align, master, vstest3 and tp pass. beat1 shows afroOffbeat 7/8; it does not use Vocal Sketch, and `generatePattern` was not changed.
- No new files; two new globals in beatgen.js: `applyGroove`, `shapeGroove`.

## v2.20.1 (Vocal Sketch: a lighter beat, "How full")

- Reason: a beat built under a voice had 9 to 10 layers playing at once in the verse (kick, snare, rim, hat, shaker, perc, bass, chords, pad, plus pluck), some of them wrong for the mood.
- **`js/vocalsketch.js`**: new `trimLayers(beat, entries, vibeKey, level)`, called in `build()` after the calm-palette step and before `beat.voice` is set. New select `vs-full` ("How full": Light (default), Medium, Full). Light keeps kick, snare, bass, chords and ONE top percussion (hat for a driving mood: hard, party, uplifting with energy 0.55 or more, or dark with energy 0.6 or more; shaker otherwise); the pad only in a chorus/bridge, the intro and the outro; drops rim, perc, open hat, pluck, bell, log drum (unless the mood is driving, and then only rim/perc stay off as set by the level). Medium keeps both top percussions and one small extra in the verses. Full changes nothing.
- Checked on Tempo114 (Afro-Lust, Late Night): verse layers per bar 9 to 10 before; Light 5 to 6 (kick, snare, hi-hat/shaker, bass, chords, plus the answering lead in the pauses); Medium 8 to 9; Full 8 to 9. Each build is seeded differently, so exact counts move a little between builds.
- All earlier tests pass. No new files, no new globals (`trimLayers` stays inside the Vocal Sketch code). Beats outside Vocal Sketch are untouched.

## v2.20.0 (Vocal Sketch: tap-along, groove from the voice, calmer mood reading, answering melody)

- **`js/vocaldsp.js`** (all exported on `window.VocalDSP`): `fitTaps(times, bpm0)` gives tempo + beat line from a person's taps; `swingOf(notes, bpm)` measures how far the off-beat 8ths of a voice sit late (`{s, offset, r, on, off}`, with a confidence gate); `fitTriads`/`triadFit` (chords that follow the sung notes) and `takeFeatures`/`energyOf`/`vibeOf` (mood). `vibeOf` was rebalanced: "Soulful" no longer wins every voice (weights now expressive 0.55, sustain 0.25, wide 0.25, leaps 0.2, minus energy 0.15).
- **`js/vocalsketch.js`**: tap-along (`startTap/tapNow/finishTap`, test hooks `VocalSketch._tapNow/_finishTap`); `voiceGroove()` sets `beat.swing` only when the singing is clearly on the beat; new `answerLine(entries, beat)` makes `beat.answer = { bars: { <bar>: [{ step, len, midi }] }, level: 0.75 }`: in a pause of the singer (5 or more steps; in every second bar, or in any bar with 9 or more steps of rest; never in the last bar of a part) the lead plays 2 or 3 notes that follow the contour of the last notes sung (steps capped at 5 semitones), shifted up whole octaves to sit above the voice (92nd percentile + 2), each snapped to the chord under it. New checkbox `vs-answer` ("Answer my singing with a short melody in the pauses", on by default). The lead is switched on only in the parts that have an answer.
- **`js/beatgen.js`**: in `songBarView`, a beat with `beat.answer` no longer plays the hook melody; it plays only the answer notes (not on build or fill bars); `finishView` scales the lead velocity by `beat.answer.level`. Beats without `beat.answer` are unchanged.
- **`js/beatlab.js`**: `applyBeatSound` uses `beat.swing` when set, else the style's swing.
- **`css/vocalsketch.css`**: `.vs-hear`, `.vs-tappad`, `.vs-tapbtn`, `.vs-tapcount`.
- Checked on Tempo114: 3 answers (bars 7, 11 and, before the last-bar rule, 15), all above the sung range (sung G2 to E3, answers G3 to C4), none overlapping a sung step. All earlier tests pass.
- Honest limits: tap-along gives the tempo and beat line, the position of "1" may still need the arrow chips; swing was not applied to Tempo114 (too loose); mood, swing and answer rules are calibrated on one real voice plus synthetic voices.
- Correction: the Producer already picks instrument sounds by mood (Vocal Sketch passes `options.vibe`), so "sounds come from the style" in v2.18.0 was only partly true.
- No new files, new globals: `answerLine` stays inside the Vocal Sketch closure.

## v2.19.0 (Vocal Sketch: less repetition, no clock-like ticks)

- **`js/beatgen.js`**: new `applyVariety(beat, bar, tracks, present, skip)`, called after `applyVoice` at the end of `songBarView`; only beats with `beat.voice` (set `variety: false` to switch it off). For the small percussion (perc, rim, shaker, bell, log drum): the groove is a two-bar loop (bars 1 and 3 alike, 2 and 4 alike) in which off-beat hits drop out (28%) or slide a step later (18%); the percussion sits out the second half of every fourth bar (70%); a new hit appears now and then (never next to another). Rim, perc and bell keep at most one hit on a beat; the others come a step early, because a dry tick on every beat sounds like a metronome. Kick and snare are never touched. Seeded per bar.
- **`js/vocalsketch.js`**: `beat.voice` now carries `variety: true`.
- Checked on the Tempo114 note: bars that repeat the previous bar exactly, in the 12-bar verse, perc 2 to 0, shaker 0 to 0 (it was already varied), rim 10 to 7 on one build.
- Checked on three other (synthetic) voices, to see that nothing is tuned to one recording: bright, fast, loud, major (G) reads Soulful/Hard/Party, built a dance style, chords Em7 Em Dmaj7 D...; slow, soft, minor (A) reads Soulful/Chill/Dreamy, built Airy, chords up an octave; mid-tempo, wide, major (Eb) reads Soulful/Uplifting/Party, built Highlife. Chord fit 66 to 77%. Known limit: a relative key (A minor vs C major) or a neighbouring key (Eb vs Bb) can be read for the key; the chords still follow the notes.
- No new files, no new globals other than `applyVariety`.

## v2.18.0 (Vocal Sketch: chords clear of the voice, calm palette, change chords without rebuilding)

- **`js/vocalsketch.js`**: the chord step of `build()` is now `harmonize(beat, entries, key)`, so it can be run again on a beat already built. New `liftChords(beat, chords)`: the lowest chord note must clear the top of the sung range (92nd percentile of the sung pitches + 3 semitones); if not, every chord moves up whole octaves together (voice leading stays smooth). Before, a low voice (Tempo114 sings G2 to D#3) sat in the same notes as the keys, strings and plucks (from C3 up). The shift is in `S.lifted`.
- Changing the **Chords** select (`vs-harm`) after a build now swaps only the chords of the current beat (`harmonize` + `useBeat`): same drums and sounds, so "follow my notes" and "one key" can be compared fairly. `beat.vocalSketch.entries` now stores the form entries for that.
- **Calm palette**: with a chill, romantic, dreamy or soulful mood (or dark with low energy), `build()` turns off the log drum and the bell (the bright, percussive instruments).
- No new files, no new globals. Beats outside Vocal Sketch are untouched.
- Not done: the instrument sounds (e-piano, strings, nylon guitar, balafon...) still come from the style, not from the voice; groove/swing is not read from the voice; the bass and pluck patterns are the style's own.

## v2.17.0 (Vocal Sketch: chords that follow the notes actually sung)

The chords used to be picked among the 7 chords of one detected key. A casual singer wanders by up to a semitone, so on a real voice note (Tempo114) the key was ambiguous (C minor, G# minor and others all explained the notes about equally) and only 53% of the sung notes (by length) sat on the chord under them.

- **`js/vocaldsp.js`**: new `fitTriads(notes, bpm, offsetSec, bars, slotsPerBar, keyHint)` (any of the 24 major/minor triads per bar, scored on the real, unrounded pitches; notes a semitone off a chord tone count against it; a smooth Viterbi path with three levels of movement; the key only adds a small bonus) and `triadFit(chords, notes, ...)` (0..1: how much of the sung material sits on the chord under it). Exported in `VocalDSP`. Tests added to `tests/vocaldsp.js` (a sharp, wobbly Am-F-C-G tune comes out right).
- **`js/vocalsketch.js`**: `build()` now builds each part's chords from `fitTriads` (new `absChords()` makes chord objects like `buildChord` for any triad, with optional 7th, then `voiceLead`). New select **Chords** in the Build card (`vs-harm`): "Follow my notes (closest)" (default) or "Keep to one key (simpler)" (the old way). The status line says how well it fits: "75% of what you sang sits on the chord under it (staying in one key it would be 53%)". The key's degrees are still kept in `beat.harmony.degrees` (used for hooks); intro/outro borrow the first bars of the verse chords. If the Beat Lab key or chords are regenerated afterwards, they are rebuilt from the degrees (the note-following chords are replaced).
- No new files, no new globals. Tempo114: C minor key, chords Cm7 Cm7 Cm7 Fmaj7 Abm7 Abm7 Cm7 Cm7 Abm Abm7 Ebmaj7 Eb.

## v2.16.0 (Vocal Sketch: the beat gives room to the voice, and starts exactly on the bar)

- **Exact start (`js/export.js`, `renderSongBuffer`)**: the render keeps its 0.05 s of silence for Tone's sake, but for a beat made by Vocal Sketch (`beat.vocalSketch` is set) it is cut off again, so the first bar starts at 0:00 in the WAV (and in the stems, which use the same render). Every other beat is unchanged. Before, the file started ~70 ms before the first drum hit, which made the beat sound late when laid under a recording at the bar start.
- **Decimal tempo (`js/vocalsketch.js`, `setBpm`)**: tempo has one decimal (113.9). The tempo box has `step="0.1"`; the - and + buttons go to the next whole number from a decimal. A singer at 113.9 against a 114 beat drifted ~37 ms over 20 bars.
- **The beat listens to the singing (`js/beatgen.js`, new `applyVoice`, called at the end of `songBarView`)**: `beat.voice = { bars: { <bar>: { act: [16] } } }` (1 = a note starts on that step, 2 = still held, 0 = silent), built by `voiceBars(entries)` in `js/vocalsketch.js` from each take's notes (rap: `flow.onsetT`, new field in `VocalDSP.flow`). A producer's rules:
  - busy singing (4+ note starts in a bar): the small percussion (shaker, perc, rim, bell, pluck, log drum, open hat) loses off-beat hits, the hats lose some 16ths, and from 6+ starts the bass stops chattering (steps 0 and 8 always stay). Kick and snare are never touched.
  - a pause of a beat or more: a short answer in it (two ticks on perc/rim/shaker/hat, plus an open hat leading into the next phrase when the pause runs to the end of the bar), at most 2 per bar.
  - a whole bar of rest: hats and percussion open up.
  - fill and build-up bars are left alone. Seeded per bar, so playing, looping and downloading give the same notes.
- No new files, no new globals other than the function `applyVoice` (beatgen.js) and `voiceBars` (inside the Vocal Sketch closure). Beats without `beat.voice` behave exactly as before.

## v2.15.0 (Vocal Sketch: the beat matches the voice's mood)

Before this, the beat fitted the melody (key, tempo, form, chords) but its drums, mood and energy were chosen from the genre and a random style. Now they are read from the voice too.

- **`js/vocaldsp.js`**: new `takeFeatures(pcm, notes, bpm, rapDensity)` (notes per beat, median note length in beats, pitch range, average leap, loudness, how much the loudness moves), `energyOf(features)` (0 calm .. 1 driving, from tempo, busyness and loudness) and `vibeOf(list, scale)` (scores the eight producer moods: chill, romantic, dreamy, soulful, dark, hard, party, uplifting; returns `top`, `order`, `scores`, `energy` and plain-words `traits`). Exported in `VocalDSP`. Tests: `tests/vocaldsp.js`.
- **`js/vocalsketch.js`**: `readVibe()` (runs after the key is read; fills `S.vibe` and each take's `energy`), `bestStyle(genre, vibe)` (picks the style of the chosen genre whose `STYLE_VIBES` fit the voice; leaves the choice to the generator when nothing fits), a "What I hear" line and a "Beat mood" select (`vs-hear`, `vs-mood`) in the Build card. Style "Auto" now means best match for the voice. `build()` passes `opts.vibe` to `generatePattern`; a part sung calmer than the others (energy 0.1 below the median) loses its percussion and open hats.
- **`css/vocalsketch.css`**: `.vs-hear`.
- Needs `STYLE_VIBES` (producer.js) as a global; without it only `opts.vibe` is passed.
- No new files, no name clashes (new globals: none; new members of `VocalDSP`: `takeFeatures`, `energyOf`, `vibeOf`). Generated files: none changed.
- Calibration is by measurement on one real voice (the Tempo114 note: soft, low, minor, mid-tempo reads Dark / Romantic / Soulful) and synthetic voices; the weights are judgement and need more voices.

## v2.14.6 (Vocal Sketch: calibration from a real voice)

`js/vocalsketch.js`. Ground truth from one real voice note (a male voice, 114 BPM, sung with a pick-up before the bar): the singer found by ear that the beat grid sits at 113.9 BPM and the bar starts 1.036 s into the note. With `P_SHIFT` 0.16 the automatic beat grid matched the real one to within about 2 ms; the automatic bar-start guess did not (it picked a bar start one beat early, because this singer starts phrases before the 1). So the bar start is still a guess: the status asks the singer to confirm it by ear (higher click = the 1) and the two arrows move it a beat. `P_SHIFT` is now 0.14.

## v2.14.5 (Vocal Sketch: which beat is the 1)

`js/vocalsketch.js`, `css/vocalsketch.css`. Finding: a click can line up on every beat and still be a few beats away from the real bar start, so drums and chord changes land in the wrong places. Imported takes now (1) guess the bar start from where phrases start and long notes are held (`downbeatOf`; a guess, check by ear), (2) allow a pick-up of up to about two beats before bar 1, (3) put the beat lines 0.09 s after the detected pitch start (`P_SHIFT`; measured on one voice only), (4) replace "my first note is on beat N" with "Where does the bar start? 1 beat earlier / later" (the higher click is the 1). Play with click uses the higher click on the bar start.

## v2.14.4 (Vocal Sketch: type where the first bar starts)

`js/vocalsketch.js`. Imported takes get a "First bar starts at (seconds)" box, so a position found elsewhere (for example in the Voice Aligner page, or by ear) can be typed in. Found with a real voice note: the singer started about 1.2 s (2.3 beats) before the first beat, and the auto placement (first note = beat 1) put the voice late. Also `window.VocalSketch.setOffset(id, seconds)`.

## v2.14.3 (Vocal Sketch: timing check for imported voice notes)

`js/vocalsketch.js`, `css/vocalsketch.css`. Imported takes: the beat line is now fitted to where the singing really sits (not simply "first note = beat 1"); new "My first note is on beat 1 / 2 / 3 / 4" choice (pick-up notes); "Fit tempo to my singing" (looks +/-10% around the tempo); each take shows "timing: on the beat / a little loose / loose", and the status warns when the singing does not follow the tempo (measured with a beat-lock score). Recorded takes are unchanged (their start is known from the count-in).

## v2.14.2 (Vocal Sketch fixes from the first real voice note)

`js/vocalsketch.js` only. (1) Importing a voice note no longer overwrites the tempo you set with a guessed one (the guess was 147 for a note sung at 114); it only shows a hint. (2) An intro/outro with no take of its own now borrows only the first bars of the verse chords, cut to its length (it used to get the whole verse list). (3) The waveform in each lane is scaled to the loudness of the take so quiet voices are visible.

## v2.14.1 (producer parts hidden until asked for)

Changed only `js/blux.js` and `css/blux.css`. The pattern grid (Lock / Keep instrument / drum steps) is wrapped in a closed "Pattern editor" box, the melody piano roll in a closed "Melody editor" box, each with a one-line "for producers" hint. The Sound tab starts with a short note that everything there is optional; the mixer title reads "Mixer (volume of each sound)". The wrapping moves the existing elements, so their code and ids are unchanged. New ids: `bl-patternAdv`, `bl-melAdv`.

## v2.14.0 (easier Beat Lab + Vocal Sketch as a small timeline)

- **Beat Lab tabs:** Beat | Sound | Sketch | Export. Nothing removed, the long page is split. (`js/blux.js`, `css/blux.css`)
- **Transport bar that stays on screen:** Play / Pause (Resume continues from the same bar), Stop, Back, New beat, Variation, and the status line (it used to be at the very bottom). Space bar plays/pauses on a computer. The old hero buttons are moved into this bar (same elements, same code).
- **Vocal Sketch** is now its own tab and a small timeline: hear the click before recording (tempo +/- / type / tap, click or shaker, volume, count-in), record or import a part, each take is a lane with waveform and found notes against the beat lines. Drag a take left/right (or 10 ms buttons, or Snap to beat) to line it up, Play with the click to check. No bars anywhere: the length of each part is measured from the take. "Try a demo take" makes a melody that is 0.11 s late so it can be tested without a microphone or a file.
- New files: `js/blux.js`, `css/blux.css`. Changed: `js/vocalsketch.js`, `css/vocalsketch.css`, `js/vocaldsp.js` (gate fix), `index.html` (blux.css link, blux.js script after vocalsketch.js). Globals: `window.VLBLUX {show(tab), sync(), tab()}`, `window.VocalSketch`. blux.js moves existing elements (`#bl-back`, `#bl-regen`, `#bl-variation`) into the bar and hides `.beatlab-hero` via CSS; it reads beatlab.js globals `startPlayback`, `stopPlayback`, `bar`.

## v2.13.0 (Vocal Sketch: sing it, get the beat)

New Beat Lab panel "Vocal Sketch". Sing or rap one part at a time (intro, verse, pre-chorus, chorus, bridge, outro) to a click or soft shaker with a 4-beat count-in, or import a voice note. Beat Lab listens on the phone (nothing is uploaded), finds the notes and the key, and builds a beat only (no voice in it) in the key and BPM you sang, with the form taken from your takes in order and the chords fitted to your melody. Rap takes use flow only (syllables a bar). Takes can be repeated x1-x4, reordered, played back, deleted. The takes are saved with the draft (Drafts) and come back when you reopen it.
- Microphone recording needs https (e.g. GitHub Pages). "Import a voice note" works anywhere.
- New files: `js/vocaldsp.js`, `js/vocalsketch.js`, `css/vocalsketch.css`, `tests/vocaldsp.js`. Changed: `index.html` (1 css link, 2 script tags after lustguide.js). Pipeline and Studio untouched.
- Globals added: `window.VocalDSP`, `window.VocalSketch`. Wraps `window.VLBeatLab.snapshot/restore` to add a `vocal` field (drafts.js not edited). DOM ids use the `vs-` prefix and `bl-vsPanel`.

## v2.12.4 (Afro-rave pushed towards Ozeba and Kelebu)

`A.styles.afrorave` in `js/templates-afro.js`:
- Tempo 104-112 to **108-120 BPM** (fast).
- Hook style `chant` (a repeating crowd line, the existing street-pop cells), carried by a **brass lead** (`STYLE_PREFS.afrorave` in `js/producer.js`: trumpet, trombone, sax up; flute down), lead notes short (`gate.lead.max 2`).
- Harder bass: a busier bass riff and a second `bassExtra` variant; `808-punch` / `808-boom` up, bass guitar and upright down.
- Fast but not flat out: its own `rules`. The intro and verse pull back (no open hat, lighter hats, percussion and shaker, a closed filter in the verse); the pre-chorus builds; the chorus brings everything. Measured on 6 songs: about 25 drum hits a bar in the verse, about 43 in the chorus.
- Sources: Wikipedia pages for Ozeba and Kelebu (genre, "frenetic percussion, horns, brash bass, repeated chorus hooks"). Their BPM and keys were not found, so the tempo range is a judgement.

## v2.12.3 (New Afrobeats style: Afro R&B, the Rema "Bout U" lane)

- **New style `afrorb` = "Afro R&B (sparse, sung)"** in the Afrobeats genre (`js/templates-afro.js`, added to `A.styleOrder` after `afrofusion`). Built from the published facts about "Bout U"
  (94 BPM, D major, a sparse arrangement around an infectious guitar riff, raw close vocal): 92-97 BPM, mostly major, one chord a bar, a repeating clean-guitar riff on the pluck
  (every section, no separate lead, so the voice sings the tune), soft backbeat, light shaker, short bass, no clave or log drum. It copies `afrofusion` and overrides the groove, so the two stay separate.
- `js/producer.js`: `STYLE_VIBES.afrorb`, `STYLE_PREFS.afrorb` (electric / nylon guitar riff, Rhodes, bass guitar).
- Why the lead is off in the style's rules: the producer's calm-vibe rule (`producerArrangeSong`) mutes the pluck whenever a lead plays in a pre-chorus, chorus or bridge, which would have removed the riff.

## v2.12.2 (Trap calmer in the song, Afro-Lust renamed and a Rap style)

- **Trap, full song** (`js/templates-trap.js`): the Melodic Trap chorus pluck played rolling 8th notes (`"x.x. x.x. x.x. x.x."`) with the chords and the lead stacked on top, which sounded like piano rolls.
  Now the chorus pluck is a sparse bell phrase (`pluckChorus` for all three styles), chorus pluck presence 0.7 to 0.45 and chord presence 1 to 0.8, so the lead carries the hook.
- **Afro-Lust** (`js/templates-lust.js`): styles are named for what they are for. The ids stay the same (saved beats and merges keep working), only `name` changes:
  `velvet` = Classic (sung), `tide` = Airy (soft vocals), `moonlit` = Highlife (light), `smoke` = Late Night (dark), `slowwine` = Slow Wine (dance).
  **New style `rap` = Rap (bars)**: 90-100 BPM, swing .2, the heartbeat kick kept, a steady soft snare and clap on 2 and 4, 8th-note hats, a gliding 808 (long bass notes), chords and pad kept low in the verse so the voice has room.
- `js/producer.js`: `STYLE_VIBES.rap`, `STYLE_PREFS.rap` (808 bass up, bass guitar down, cello pad, nylon-guitar lick).

## v2.12.1 (Trap kept cold, Afrobeats timing; Boom Bap withdrawn)

v2.12.0 added a Boom Bap style inside Trap. That was a wrong reading of the request (the problem was that Trap sounded like hip hop), so it is **removed again**: no `boombap` style, no `style.kit`, no `STYLE_BORROW`. Hip hop is not a genre in Beat Lab.

- **Trap sound** (`js/producer.js`, `GENRE_PREFS.trap`): the warm, soulful picks that made Trap read as hip hop are pushed down
  (sax lead x.25, trumpet x.2, piano chords x.5, nylon-guitar chords/plucks x.4, vibes x.5, kalimba x.6, electric-guitar chords 1.5 to 1.0)
  and the cold ones pushed up (harp chords x2.5). Across 120 generated trap beats: pad is cello / French horn / violin, pluck is mostly glockenspiel, chords are electric guitar or harp, bass is always an 808.
- **Afrobeats** (`js/templates.js`, kept from 2.12.0): shaker accent on the off-beats (steps 2, 6, 10, 14); swing smooth .17 to .13, afropop .12 to .10;
  the 3-3-2 kick keeps step 3 on most variants; the keys get one more verse and chorus rhythm (long chord on 1, stab 7, short 11, hit 13).

## v2.11.0 (better hooks, a brighter R&B and Afro-Lust, a page that fits the phone)

Each part was measured before and after (generated 120 hooks per genre; rendered the same beat with and without the shelf; audited Beat Lab in a 390px phone viewport).

- **Hooks** (`js/beatgen.js`, `buildHook`; new helpers `hookStep`, `fitHookLine`): the hook is now one motif that is said (bar 1), repeated on the next chord with the same shape (bar 2), answered by a contrast that lifts (bar 3) and said once more, settling on the root or fifth (bar 4). Before, bar 2 repeated the rhythm but not the melody (the contour matched 14-19% of the time, now 55-69%), notes piled up against the top of the range (about 4 equal notes in a row, now about 2) and leaps over a fifth were common in the answer bar (now 2-13% of hooks). Existing hooks in saved drafts are untouched; the melody editor works as before.
- **Air** (`js/engine.js`): a gentle high shelf (`airShelf`, 9 kHz) ahead of the master compressor, set per genre by `fx.air` in `applyFx` (R&B +3 dB, Afro-Lust +3.5, Afrobeats and Trap +1, others 0). R&B and Afro-Lust measured very dark (under 1% of the energy above 6 kHz). On the same beat the shelf adds about 40-80% more energy above 6 kHz in those two, with loudness and peak unchanged. The amounts are set in `js/genrefeel.js` (`AIR`).
- **Phone** (`css/mobile.css`, appended): the hidden checkbox of the Melody toggle was 390px wide and made the whole Beat Lab page 417px wide on a 390px phone (the browser zoomed out or scrolled sideways); `.toggle` is now positioned and its checkbox is 1px. Tap targets under 36px (instrument chips, panel summaries, mixer buttons, the nav button) are now 36-40px; labels under 10.5px are about 11px; the song-section bar scrolls sideways with 40px-wide sections instead of squeezing ten of them into one row. The step-grid row labels stay 28px high on purpose (17 rows).
- No new files. New globals: `hookStep`, `fitHookLine` (beatgen.js). Name clash to check: `airShelf` on the engine object. Generated files: none changed.

## v2.10.0 (each genre sounds more like itself)

Researched from producer guides (Soundtrap, Beatstorapon, Audeobox, Native Instruments) and compared with what the generator produced. The drum patterns and tempos were mostly right. What was wrong: every genre reached for the same instruments (flute lead, violin pad, electric bass), the arrangements were the same shape, and nothing moved over the length of a song.

- **`js/genrefeel.js` (new)**: `TEMPLATES[g].rules`, the genre's own layer of section rules, with the filter amount per section (`sec.cut`, uses the v2.9.1 engine filter). Amapiano: filtered keys and shakers first (no snare, clap or bass in the intro), the log drum leads the main section while the keys step back, a quiet breakdown. Afro house: a long closed, dark build that opens at the drop. R&B: the intro is only chords and pad, pads sit under a low-pass, a stripped bridge. Trap: darker verse, open hook. Afrobeats: bright, barely filtered.
- **`js/beatgen.js`, `resolveTemplate`**: section rules now merge in three layers (shared, then genre, then style); `sec` merges field by field. No change for a genre that has no `rules`.
- **`js/producer.js`**: new `GENRE_PREFS` (a multiplier per "role:instrument" per genre), used in `producerScore` next to `STYLE_PREFS`. Afrobeats: guitars, keys, wood-percussion plucks, a played bass. Amapiano: piano chords, a sub under the log drum. Afro house: organ and keys, harmonium pads, a rolling sub. R&B: Rhodes and piano, a played bass instead of an 808, warm pads. Trap: bells, harp, dark strings, a guitar loop, no flute or Rhodes. `STYLE_PREFS.trapsoul` gets its 808 back.
- **Bass lines**: R&B slow jam and pop R&B walk between root, fifth and third; hard trap and melodic trap use a simple root and fifth 808 line (`bassTones` in `templates.js` and `templates-trap.js`).
- **Tempo**: Afro house deep house now starts at 118 BPM (was 120).
- No name clashes: new globals are `GENRE_PREFS` (producer.js). `genrefeel.js` has no globals. Generated files: none changed. New script tag in `index.html` after `templates-lust.js`.

## v2.9.1 (section filter for Afro-Lust)

The engine already had a low-pass filter on the chords, pad, pluck and lead, but it was set once per instrument and never moved. Now a section can close it a little and open it again:

- `js/engine.js`: `E.setCut(cut, time)` and the `E.cutBase` table (the open cutoff of the current instruments, filled in `E.applySound`). `E.setSection` calls it with `sec.cut`. A section with no `cut` means fully open, so every other genre sounds exactly as before. The filter eases to its target over about a second (`setTargetAtTime`, constant 0.25 s), with a floor of 400 Hz. The bass and the drums are not filtered.
- `js/templates-lust.js`: every section rule gets `sec: { harm, drums, cut }` (harm and drums keep the shared values). Cut: intro 0.5, verse 0.65, pre 0.8, chorus 1, breakdown 0.55, outro 0.5. The two styles that override the verse or chorus rules pass `sec` through.
- No new files, no new globals other than the two engine members above.

## v2.9.0 (Afro-Lust, a more trap-like Trap, Light mode)
- **New genre: Afro-Lust** (Beat Lab only; Studio and Pipeline are untouched). Afrobeats rebuilt for slow, close, late-night music. See `js/templates-lust.js` for the full explanation. In short: 85-100 BPM with a deep swing; sparse drums with their own soft kit (`samples/afrolust/`, built by `tools/add_kit_lust.py` from existing one-shots); congas, tumba, shaker and a log-drum touch kept low and off the beat; a long warm 808 / bass under the kick; the backbeat leans BEHIND the beat (new `lateMs` in the humanize settings); long reverb and a soft echo; a slow intro and a breakdown (bridge) of only bass and percussion; no lead melody by default (the beat is made to be sung on).
- **The signature ("tag")** in every Afro-Lust beat: a heartbeat (the kick and the bass answer each other on steps 0 and 3 of every bar, from the first bar of the intro) and one muted nylon-guitar lick (the same figure in every pack, goes away with the Melody switch).
- **Five sound packs** (styles): Velvet Sway, Slow Tide, Moonlit Highlife, Smoke Room, Slow Wine. Each has its own groove, tempo, swing and space, and the producer gives each its own taste in instruments (`STYLE_PREFS` in `js/producer.js`).
- **Singing guide**: `docs/afro-lust-singing-guide.md`, also shown in Beat Lab when the genre is Afro-Lust.
- **Trap**: hat rolls now play in verses too (they were chorus-only, which made verses sound like boom-bap); more broken kick patterns; verses stay bare and the keys come and go; the producer now prefers bells, harp, flute and dark strings over warm piano and electric piano for trap.
- **Settings > Performance and taste**: Light mode (fewer sounds loaded at once, a small memory budget, half the notes; for slow phones and PCs; applies after a reload) and a switch for the producer's learned taste, with a short list of what it has noted.

## v2.25.1 (Phone walk-through: fixes and a smoother first use)

I opened every page at phone width (400 px: Beat Lab and its four tabs, Vocal Sketch, Studio empty and with a beat, all six Pipeline steps and a full Autopilot run, Drafts, Settings, the menu), took screenshots, and ran automatic checks (sideways scrolling, tap sizes, tiny text, unnamed buttons, broken images, cut-off text, console errors). No page scrolled sideways and no image was broken. What I found and changed:

- **Beat Lab tabs slid behind the top bar** when you scrolled, so you could not switch tab without scrolling up. They now stay visible just under the top bar (`blux.js` measures the bar's height into `--vl-topbar-h`).
- **"Saved to Drafts" covered the Play buttons.** The message now sits above the bar at the bottom (Beat Lab player or Studio transport); wider on a phone too (`nav.js` `toast()`).
- **Song-part chips said "Ver…", "Cho…".** They now wrap onto a second row and show full names (Verse 1, Verse 2, Chorus 1, Bridge, Final).
- **Cut-off drop-downs.** Drum sample and instrument lists are one column on a phone so names fit; three long option labels were shortened (Settings: "Off (cleanest for singing)", "Auto (lifts a quiet take)"; Mix: "Auto (from your beat and take)"). The values did not change.
- **Collapsed sections looked different** (Sound, Melody editor, Mixer, "More form tools", "Why these sounds?", "More settings"). They now share one look with an arrow that shows they open.
- **Vocal Sketch takes:** the three drop-downs (Verse / Sing / Once) sit in one row; Play, nudge and Snap, and the Up / Down / Delete buttons, are in a tidy grid instead of a ragged wrap.
- **Export tab:** grouped as Options, Download, Keep working; the repeated "Ready. Tap Play." line is shown once.
- **Drafts** said "Press Save to drafts", but the phone button says "Save". The text now says "Save".
- **Studio start-up guide:** steps 1 to 3 are buttons (they press the real Load beat / Add lane / Import audio buttons); a one-line key names the icon-only buttons in the header (using their own icons); the playhead line no longer cuts through the text.
- **Tap sizes:** menu button 44 px, close button, Drafts filter, Studio header buttons, editing toolbar, transport buttons, Autopilot pills and the Sketch zoom buttons are at least 36 to 44 px.
- **New / changed files:** `css/ux.css` (new, loaded last: every visual change above), `js/ux.js` (new: Studio guide steps and icon key), `js/blux.js` (top-bar height, `data-blux-on` on the layout), `js/nav.js` (`toast()` lift), `js/drafts.js` (one sentence), `js/mixui.js` (one label), `index.html` (ux.css and ux.js tags, Export tab grouping, two option labels). No Studio or Pipeline behaviour changed. New names: CSS variable `--vl-topbar-h`, attribute `data-blux-on`, class names `beatlab-export-*`, `studio-empty-legend`; no new globals.
- **Checked:** all unit tests (align, tone, octave, spoken, brain, phrase, gate, master, voiceid, harmony; `key.test` still prints the same six "WRONG" lines it printed before), the Beat Lab edge cases, a full Studio run with a beat and a vocal, a full Autopilot run, and Vocal Sketch demo take to beat. Pre-existing, left alone: `tests/e2e/studio.js` clicks the hidden top-bar Studio button at phone width.
- **Not done:** the Studio editing toolbar is still icon-only (a legend explains the header icons only), and the small round "i" info buttons keep their small look (their tap area is already larger). I have not tested on a real phone or by ear.

## v2.25.2 (Studio melody: the recorded trumpet was silent, now fixed; plus the phone leftovers)

- **Studio melody: found and fixed a real bug.** Studio's "Add melody" only ever uses recordings (the recorded trumpet, and the Beat Lab sample-pack instruments the beat itself uses); nothing is made up in code. But the recorded-trumpet path produced **no sound at all**: `renderTrumpet` in `js/melody.js` stopped at the very first sample (a note's fade-in starts at zero, and the "is it over?" check read that zero as "the note has ended"), so every trumpet note was empty, while the panel still said a melody had been added. Fixed. Checked in the browser by counting what actually sounds (sound present, written notes at the written pitch: trumpet mode 12 of 12; Auto mode 12 of 13, the 13th being a bell/pluck sparkle one octave low, which is how that voice is written).
- **If the recordings cannot be loaded** (offline, blocked), Studio melody now says so ("The instrument recordings could not be loaded, so there is nothing to play yet…") instead of saying a melody was added. It never falls back to a code-made sound. The trumpet loader (`ensureTrumpet` in `melody.js`) now loads just the trumpet recording (`samples/instruments/trumpet`) and says plainly when it is missing; before, it went through the general beat-sound loader (`ensureInstruments`), which also pulls in the default instruments for the other parts and gave no clear answer when the trumpet itself was absent.
- **Wording:** "the built-in trumpet" is now "the recorded trumpet" in the panel text and comments.
- **New test:** `tests/trumpet.test.js` (7 checks: a written note sounds from a recording, nothing before it starts, fades out after it ends, plays the written pitch, a note longer than the recording is held, a short note sounds, no recordings gives silence and no invented sound). It fails on the old code and passes now.
- **Studio editing toolbar** (Effects, Take check, Undo, Redo, Split, Copy, Cut, Paste, Delete, Zoom out, Zoom in, Fit): on a phone each icon now has its name under it (it was icon-only below 720 px). The bar still scrolls sideways when it does not fit. Wider screens are unchanged (`css/ux.css` section 9).
- **The small round "i" help buttons** are bigger (30 px, icon 20 px) with a soft ring so they look like buttons; the invisible tap area around them is still larger than the ring (`css/ux.css` section 10).
- **`tests/e2e/studio.js` works at phone width.** Two reasons it failed: it clicked the top-bar Studio button, which is hidden on a phone (it now opens the menu and taps Studio, as a person would); and its story was out of date, because Studio autopilot no longer starts by itself when a take appears; it runs once from "Send mix to Pipeline". The test now starts it the way that button does, and it ends with PASS/FAIL and an exit code. No app behaviour was changed for this.
- **Not changed (still true):** the Vocal Sketch "demo take" (the example voice shown before you sing) is still code-made, and so is its metronome click and Settings' test tone. They are stand-ins, not music. Say the word if the demo voice should use a recorded instrument instead.
- **Files:** `js/melody.js` (changed), `css/ux.css` (sections 9 and 10 added), `tests/trumpet.test.js` (new), `tests/e2e/studio.js` (changed), `README.md`, `sw.js` (rebuilt). No new globals or names; nothing else touched.

## v2.25.3 (Studio melody: "Full band", more instruments than the trumpet)

- **Why:** until now Studio's melody used the trumpet plus the beat's own lead / keys / pluck / chime, and nothing else of the instrument library, so it felt like "trumpet and a bell". A new **Sounds: Full band** option (now the default; "Match the beat" and "Trumpet only" are still there) brings in **guest instruments the beat does not use**, all taken from the recorded library (`samples/instruments/*`). Nothing is synthesized.
- **Who can be a guest** (per style, see `GUESTS` in `js/melody.js`): answering lines (sax, clarinet, flute, violin, electric piano, vibraphone, marimba, kalimba, harp), small fills (kalimba, mbira, nylon guitar, balafon, marimba, harp, vibraphone, xylophone), the chime on a phrase end (glockenspiel, vibraphone, xylophone, harp) and the long soft notes under yours when "Support long notes" is on (cello, violin, organ, harmonium, French horn). Each take picks two answering voices, one fill, one chime and one support instrument from the style's list; **never an instrument the beat already plays, and never the same line-up for every seed** ("Regenerate" brings others). The answering voices take turns with the beat's own and the trumpet, and which one answers first changes with the seed (before, the trumpet always went first).
- **How they are played** (`renderRecorded` in `js/melody.js`; `renderTrumpet` is now a one-line wrapper that keeps the trumpet exactly as it was): the nearest recording re-pitched to the written note. Held instruments (sax, flute, cello, organ...) loop their steady middle on long notes; struck or plucked ones (kalimba, vibraphone, harp...) ring as recorded and are damped after the note. Every recording is levelled to the same loudness first (they were recorded at very different levels); chimes sit 7 dB under answers, fills 3 dB. The same rules as before still apply: only in gaps where the beat has room, never over your singing, a cap on notes per minute, melody kept under the voice and the beat.
- **If a guest cannot be loaded** it is left out and the melody is written with the rest; if nothing at all can be loaded, the panel says so instead of adding a silent melody.
- **Panel:** the Sounds row has three choices (Full band / Match the beat / Trumpet only); the report lists the guest instruments used ("Guest instruments the beat does not use: Clarinet, Xylophone...") and the intro text was updated.
- **New test:** `tests/guests.test.js` (19 checks: every guest is a real recording with a range, never an instrument the beat uses, the seed changes the line-up, held and struck instruments sound and stop correctly, missing recordings play nothing).
- **Checked in a browser:** every guest instrument sounds and is re-pitched (38 test notes across the instruments; held and plucked ones read within about 15 cents; the tuned-percussion ones with clashing overtones (kalimba, balafon, mbira, glockenspiel, xylophone) cannot be read reliably by an automatic pitch detector, so those four need an ear); the melody runs in Full band with no oscillators created by the melody; with the recordings blocked it refuses clearly.
- **Files:** `js/melody.js` (changed: new tables `GUESTS`, new functions `chooseGuests`, `seatGuests`, `ensureRecorded`, `renderRecorded`, `recordingGain`, `isRecorded`; `REG` has more entries; `_internal` exposes a few more), `tests/guests.test.js` (new), `README.md`, `sw.js` (rebuilt). No new globals outside `VLMelody`; nothing else touched. Studio, Pipeline and Beat Lab behaviour is unchanged except that Autopilot's automatic melody now defaults to Full band too.

## v2.25.4 (Autopilot alignment you can really judge by ear; recorded clicks and demo voice; octave fix for six guest instruments)

- **Autopilot, "Is the vocal lined up?" card: reported problem.** You could only hear about five seconds, then silence, and the button still said "Stop", so the line-up could not be judged before the mix. Cause (reproduced): the old "Hear it" played a fixed ten-second stretch once and then stopped by itself without updating the card.
- **What the card does now** (`js/alignplay.js`, new; used by `confirmAlignment()` in `js/autopilot.js`): it plays the **whole song** (beat and vocal together), starting 1.5 s before the vocal comes in. A wave strip shows the beat and the vocal with a playhead; tap it to jump anywhere. **Loop 6 s** repeats a few seconds from where you are so you can nudge in the same spot. The nudge buttons (-100 -10 -1 +1 +10 +100 ms) move **only the vocal, live**: the beat does not restart, the vocal is re-timed with a tiny crossfade so it does not click. There is Play / Pause, an Undo, and the button always matches what you hear (it goes back to "Play" when the song ends). Both tracks sit on the audio clock, so the gap between them is exact.
- **Phones:** the card was made to fit short and narrow screens (checked at 360 x 640).
- **Clicks:** the count-in and metronome clicks in Settings, the Studio count-in and Vocal Sketch now use **recordings** (`js/clicksound.js`, new, `window.VLClick`: rim shots and a shaker from the drum sample folders) instead of code-made beeps. If the recordings cannot be loaded, recording says "The count-in click recordings could not be loaded, so there is no count-in" and still records.
- **Vocal Sketch demo voice:** now a **recorded saxophone** (`demoVoice` in `js/vocalsketch.js`), no longer a code-made tone. If the saxophone recordings cannot be loaded it says so and does not play a fake voice. Settings' test tone is still a plain code-made tone (it is a speaker check, not music).
- **Studio "Full band": octave fix for six instruments** (`OCTAVE_UP` in `js/melody.js`). The labels in the instrument library are one octave below the real sounding pitch for marimba, vibraphone, kalimba, mbira, balafon and glockenspiel, so guest notes played by these came out an octave too high. The guest player now compensates (checked by spectrum: 82 of 90 test notes within 25 cents; the rest are kalimba and mbira, whose tines are tuned a little off by design, up to about 50 cents, and the glockenspiel, which is shifted by design when a note is below its range). **A person has to listen to these two** (kalimba and mbira).
- **NOT changed, on purpose, and needs your decision:** the **Beat Lab** engine plays the same six instruments from the same labels, so beats made in Beat Lab with them are probably an octave too high. Fixing it would change how existing beats and saved drafts sound, so it was left alone. See the report that came with this version.
- **Also checked, not changed (report only):** the key reading (A minor vs F major) and the tuning of high voices. Findings and proposed fixes are in the report that came with this version; **no code was changed for them**.
- **New and extended tests:** `tests/alignplay.test.js` (22 checks: plays the whole song, nudges move only the vocal, no restart, loop, seek, pause, end of song, no sound before the vocal), `tests/guests.test.js` (28 checks, now includes the octave fix), `tests/e2e/studio.js` (passes at 400 px).
- **Files:** `js/alignplay.js` (new, `window.VLAlignPlay`), `js/clicksound.js` (new, `window.VLClick`), `js/autopilot.js`, `js/settings.js`, `js/daw.js`, `js/vocalsketch.js`, `js/melody.js`, `css/ux.css` (section 11 and the short-phone rules), `index.html` (two new script tags: `alignplay.js` before `apdeck.js`, `clicksound.js` before `settings.js`), `tests/alignplay.test.js` (new), `tests/guests.test.js`, `README.md`, `sw.js` (rebuilt). New globals: `VLAlignPlay`, `VLClick`. No name clashes found.
- **Honest limits:** I cannot hear audio; everything above is checked by measurement and by tests, and the sound itself must be judged by ear. Nothing has been tested on a real phone, only in a phone-sized browser.

## v2.25.5 (the key you correct is the key Autopilot tunes to; A minor vs F major; ringing remover; high voices; Beat Lab octaves)

Everything in this version answers the report that came with v2.25.4 ("Sure fix everything") plus one new rule from you: **if you corrected the key in Studio, Autopilot must tune to that key, not to what Voxloop first detected.**

- **A key you set (or the Beat Lab gave) is now final everywhere.** Found and fixed a real hole: Studio Autopilot could still overrule a "set by you" key when the singing looked like another key (it did this whenever the sung notes fitted another key more than 18 points better). Now `analyzeClip` in `js/fxbrain.js` never replaces a key whose source is "set by you" or "Beat Lab" (`beatKeyConfidence` is passed by both callers in `js/fxrack.js` and by `planProject`). A key that was only *listened* can still be corrected by clear singing, as before. The Pipeline already protected such a key (`autodecide.keyDecision`, `autopilot.js`); that is now covered by a test too. **Checked in the real app, start to end:** beat read as A minor, you set F major in Studio, the Studio Autopilot plan tunes to F major (not A minor), "Send to Pipeline" hands over F Major "set by you", the Pipeline key card says "F Major, Set by you in Studio, exact", the tune step is set to F major and the Autopilot summary says "key F major".
- **A minor or F major: fixed the cause.** A loop like Am - F - C - Dm never plays B or B-flat, so "A minor / C major" and "F major / D minor" fit the notes equally well; the old detector picked between them on leftover noise from drums and bass (B 0.024 against B-flat 0.044). `analyzeKey` in `js/musictheory.js` now finds every key set that holds all the notes that really sound and differs only by a note that hardly ever sounds (new "presence" measure: the 90th-percentile share of a note over time; played notes are at 0.17 or more, leakage at 0.09 or less). Those are a **tie**, settled the way a musician does: the first chord that holds, the chord the loop rests on, the bass, and the chord share (`evalSet`). Results: Am F C Dm, Am Dm F C and Am F C Dm (any seed) read **A minor** (before: F major); F C Dm Am (starts on F) reads F major; C - F reads **C major** (before: F major, wrong in all six test cases). `tests/key.test.js` now reads **30 of 30** home notes (before 24 of 30). A beat that plays all seven notes is untouched (not a tie).
- **"Also fits" and one-tap switch** (new `js/keyfits.js`, `window.VLKeyFits`): when the detector had a tie, the key card says what else fits ("Also fits: F Major. The beat never plays B-flat or B, so the notes alone cannot tell them apart.") with a **Use F Major** button. Switching records the key as **"set by you", exact**, so nothing second-guesses it later; the tune step follows (key selects change, an old tuned result is cleared with "The key changed. Run pitch correction again"); a **Switch back** button undoes it. Autopilot's summary mentions it too. The result of `analyzeKey` gained `ambiguous`, `alsoFits`, `alsoAllow` (the extra notes) and `tieNotes`; modal results now say "A phrygian feel (same notes as F Major)" instead of looking like a different key.
- **Tuner leaves B and B-flat alone when the key is a toss-up** (`alsoAllow`): `scaleMask(root, scale, also)` and `o.alsoAllow` in `js/pitchcorrect.js`, PhraseBrain's key set (`js/phrasebrain.js`), `tune.js` (`alsoAllowFor()`, only while the chosen key is still the detected one) and Studio's tune stage (`js/fxrack-dsp.js`, `js/fxrack.js`, `js/fxbrain.js`). Test: a sung B is pulled away without it and kept with it, and the same for B-flat (`tests/keyfits.test.js`).
- **Ringing remover no longer dips the singer's own notes** (`deResonate` in `js/studio.js`). Cause (measured): it assumed sung partials average out over a take, but in a song built on a few notes the same partials pile up and looked like room ringing, so it dipped up to 4.7 dB on the voice. On clean synthetic takes the old version "found" 3 to 5 ringing frequencies every time; the new one finds none. It now files every frame under the note being sung and only counts a bump that is there in (nearly) every note (30th percentile across note groups), and does nothing if fewer than four different notes were sung. **Trade-off, stated plainly:** it is now cautious; my synthetic room-ring tests are found only some of the time (a 2.5 kHz ring: yes; some others: no), and broad boxiness was never its job (that is the auto-EQ). I could not test real room recordings. `tests/ringing.test.js` (6 checks).
- **High voices: the pitch tracker now follows singing up to about E6** (1.4 kHz instead of 1 kHz: above about C6 it used to report one octave too low). Tested notes C5 to E6; above that it stops tracking (safe) instead of guessing an octave. All 20 unit test files still pass with the change.
- **Beat Lab octave fix for marimba, vibraphone, kalimba, mbira, balafon and glockenspiel.** Re-measured every recording first (pitch tracker on all of them; the six are 12 semitones above their labels, controls such as xylophone and harp are exact). The correction now lives in one place, `instrumentSet()` in `js/instrumentbank.js` (`INSTRUMENT_SOUNDS_ABOVE_LABEL`), which every player uses, so the Beat Lab, fills and Studio's guest instruments all play the note that was asked for (rendered through the real Beat Lab engine: all within a semitone, spectrum peak checked for the glockenspiel). The Studio-only `OCTAVE_UP` in `js/melody.js` is removed (otherwise it would be applied twice). **Effect on what you already have:** beats and saved drafts that use these six now sound **one octave lower** than before (drafts store notes, not audio); log-drum lines on marimba or balafon move into the real log-drum register. **A person has to listen to this.**
- **Also fixed on the way:** `js/analysis.js` had `const confidence` that the loop-repeat fallback reassigns, so on some vocals the whole tempo read failed with "Assignment to constant variable" ("Vocal tempo analysis failed" in the console); it is `let` now (it also showed up in v2.25.4 on a synthetic take).
- **New tests:** `tests/keyset.test.js` (set-by-you and Beat Lab keys survive a clear opposite-key vocal; a listened key can still be corrected; the Pipeline decision), `tests/keyfits.test.js` (16: the loops above, a beat with all notes is not a tie, and the tuner keeps B / B-flat), `tests/ringing.test.js` (6). `tests/guests.test.js` now loads the real `instrumentbank.js`. All 20 unit test files pass, `tests/e2e/studio.js` passes at 400 px.
- **Files:** `js/musictheory.js`, `js/keyfits.js` (new, `window.VLKeyFits`), `js/fxbrain.js`, `js/fxrack.js`, `js/fxrack-dsp.js`, `js/daw.js` (clears the "tie" flag when you set a key), `js/script.js`, `js/autopilot.js`, `js/tune.js`, `js/pitchcorrect.js`, `js/phrasebrain.js`, `js/studio.js`, `js/analysis.js`, `js/instrumentbank.js`, `js/melody.js`, `css/ux.css` (end of file), `index.html` (one new script tag, `keyfits.js` before `autodecide.js`), tests above, `README.md`, `sw.js` (rebuilt). New globals: `VLKeyFits`, `INSTRUMENT_SOUNDS_ABOVE_LABEL`. `S.beatKey` gained optional fields `alsoFits` (now an array of `{key, scale, rootPc}`; Autopilot used to put a text there), `alsoAllow`, `tieNotes`, `swappedFrom`. No name clashes found.
- **Honest limits:** I cannot hear audio. The key results are checked on synthetic beats (every chord progression I tested), not on your real songs; the ringing remover could not be checked on real room recordings; nothing has been tested on a real phone, only in a phone-sized browser. If a real beat still reads wrong, the "Also fits" button is the one-tap answer, and your correction is then final.

## v2.25.6 (memory: why a long song could crash the page on a phone)

You reported "Aw, Snap!" on a Tecno Pop 20 (and a "Wait / Exit" page on a Samsung). Chrome shows "Aw, Snap" when the page's process is killed, almost always for lack of memory; "page unresponsive" is the same cause one step earlier (the page is too busy to answer). It is not GitHub (GitHub only serves the files). I measured the app with a **3-minute beat and a 3-minute vocal** (a real song's length) in a desktop browser, with every large array counted by where it is made. Findings, then what changed. **Nothing here changes how anything sounds**: every changed function was compared with the old one bit for bit on test audio and gives exactly the same numbers.

- **Measured before the change (3-minute song, desktop):** opening the app about 250 MB. After Studio Autopilot 2.1 GB at its peak and 1.3 GB left over afterwards; the page was frozen (no screen updates) for 18.7 s in total, 4.9 s in one go. The Pipeline's mixing step peaked at 3.0 GB with a 9.5 s freeze and 58 s of freezing in total; its filter code alone made 8.5 GB of short-lived song-length arrays (334 of them). A phone with 3 to 4 GB for everything cannot do that.
- **Measured after the change (same song):** Studio Autopilot peak 1.8 GB, 0.9 to 1.3 GB left afterwards (it depends on when Chrome clears its garbage; before: 1.3 GB), 8.5 to 9 s frozen in total. The Pipeline starts from 0.9 GB instead of 1.2 GB, peaks at 2.6 to 2.7 GB (three runs), and freezes about 50 s in total (longest 8.4 to 9 s). **That is better but not safe for a 3-minute song on a 4 GB phone.** The Pipeline's mix step really holds about 2.3 GB of live audio at its peak (checked by forcing garbage collection: it does not go away), because it keeps many full-length copies; fixing that means restructuring the mixer and is not done here.
- **Filter chains reuse one array** (`runCascade`, `runBiquad` in `js/studio.js`): a chain of filters made a new song-length array per filter; now the first filter makes the result and the rest work inside it (each sample is read before it is written, so the numbers are identical). Band-pass pairs (`runCascade(runCascade(x, A), B, true)`) reuse the temporary too: new optional third argument `inPlace`. `runBiquad(x, k, into)` gained an optional output array. Also used by `js/fill.js`: the genre/instrument analysis (run three times on the beat) filtered 10 frequency bands into 10 fresh arrays each time; it now uses one scratch array (`bandpass(x, lo, hi, sr, scratch)`).
- **Studio effect steps copy the clip once, not twice** (`bake` in `js/fxrack.js`): the new audio is written straight into the new buffer instead of first into a temporary and then copied.
- **Undo history has a memory budget** (`historyBudgetBytes`, `trimHistory` in `js/fxrack.js`): each Autopilot step kept the whole clip from before it, up to 10 of them (about 620 MB for a 3-minute stereo vocal). The budget is 150 MB when the browser reports 4 GB of memory or less, 400 MB otherwise, and at least the latest step is always kept. On a 3-minute stereo vocal that is 2 undo steps on a small phone and 6 on a computer (before: 10 on both); short clips keep all 10. **"Remove all effects" always goes back to the original.** Checked: Undo last and Remove all effects work after the change.
- **The automatic melody waits for Autopilot to finish** (`VLStudioAutopilot.busy`, new, read by `autoTick` in `js/melody.js`): it used to start while Autopilot was still working, then start again when the vocal changed length, so it was written twice per run. It also builds with three fewer song-length arrays (the left and right results are written over the instrument arrays; the loudness is measured as it goes). Output compared bit for bit, including the "keep under the voice" step.
- **Tests:** all 18 unit test files and `tests/e2e/studio.js` pass. Bit-for-bit comparisons against the v2.25.5 code (scratch scripts, not shipped): the filter, de-esser, glue, limiter, master, low-end tidy, vocal prepare/finish, calm-voice, de-strain, de-resonate and top-end functions; the fill analysis on four beat styles; the melody mixer's left and right audio and level numbers.
- **Files:** `js/studio.js`, `js/fill.js`, `js/fxrack.js`, `js/melody.js`, `README.md`, `sw.js` (rebuilt). New property `VLStudioAutopilot.busy`; no new globals or files; no name clashes.
- **What I could not do:** reproduce it on a Tecno or a Samsung (the numbers above are from a desktop browser, so the phone figures are estimates), or hear anything. I do not know at which step it crashes for you. If you tell me (opening the page, importing, Autopilot, mixing, exporting) and how long your songs are, I can aim the next change there. Practical things that help today: close other tabs and apps (you had 39 tabs open), and keep takes and beats to the part you need.

## v2.25.7 (voice type, key by file format, "No melody" check, Pipeline clean-up that really cleans, and a producer check after mastering)

Everything here answers your five points of 21 Nov.

- **Voice type (Autopilot's sung / rapped / mixed decision) is better at "rap + sung hook"** (`js/voiceid.js`). Before, the decision came from the whole clip, so a rap verse with a short sung hook averaged out to "sung". Now, when the whole clip does not say "mixed" and there are at least 8 s of voice with notes, the clip is also read in windows: a take that has clearly rapped stretches AND clearly sung stretches is called mixed (`d.windows`, `d.mixedFrom = "windows"`). Measured on 210 synthetic voices (sung slow, sung fast runs, talking, rap at 5, 6.5 and 8 syllables a second, rap + sung hook; four voice ranges; clean, room and noisy): **92 % right before, 96 % now**; the rap + sung hook cases that are called mixed went from **16 of 30 to 24 of 30**; nothing else got worse. The 2 "unknown" results (very noisy deep rap at 8/s, no usable pitch) are unchanged.
- **Same beat, different file format, different key (MP4 = F major, M4A = D minor, BandLab = A minor).** Found the cause first: it is **not the codec**. The detector weighs where the file *starts* (the first notes) and where it ends; MP4 and M4A files of the same beat usually start a few milliseconds apart (encoder padding), so the first chord is not the same slice, and for a loop such as Am - F - C - Dm that never plays B or B-flat the notes fit "A minor / C major" and "F major / D minor" equally well, so the tie was decided by the start. Nothing I could change in the weights was better than what you have (I swept the weights on synthetic loops: no setting gave more right answers), so the detector is **not made to guess harder**. What changed is what you are told: when the evidence from the rest of the song (everything but the start and the end) is a near tie between a key and its relative major or minor, the key card now lists the relative key as **"Also fits"** with its one-tap switch (`relative: true` in `alsoFits`, `js/musictheory.js`; text in `js/keyfits.js`), and `ambiguous` is true only for the genuine note-set tie (A minor / F major kind). Both files now show the same pair of keys; which one is on top can still differ between two files that start in different places. Beat Lab beats still arrive with their exact key ("set by you").
- **"No melody" box in Beat Lab: checked, it works, with one limit you should know.** I rendered every instrument alone and measured what the box does: it removes the **lead** and the **pluck** (the two melody-carrying instruments), and the Pipeline/Studio then treat the beat as having no melody (`beat.noMelody` -> `loadBeatBuffer` -> `beatHasMelody` bypass in `js/melody.js`), so the Studio melody writer writes its own line **from the notes you sang** in the beat's key and chords (the existing melody code, not changed). It does **not** remove the **chords/pads, the bass, the bell, or the log-drum riff** in amapiano: those are harmony and rhythm, not a tune you would sing over, but a log drum riff can sound like a melody. If you want, the box can also drop the riff and the bell; I did not change this without asking.
- **Pipeline Step 04: all three toggles checked in the real app.**
  - **The real reason "it always leaves the noise as it is":** ticking the boxes and pressing **Continue** (without pressing **Apply**) did nothing at all, so the vocal went on untouched. Continue now applies whatever is ticked (and was not yet applied, or was changed since, or a new vocal was loaded) first (`needsRun`, `boxKey`, `runPrep` in `js/prep.js`); a hint says so when you tick a box.
  - **Noise cleanup was too timid and is now presence-aware** (`createDenoiseEngine` in `js/prep.js`): it takes steady hiss and hum down by up to 12 dB **between the lines** and by only up to 7 dB under the voice (heavy cleaning under the voice adds a watery "static" sound), opening a few milliseconds before a syllable and closing slowly. Measured in the app on a noisy rap take (noise at about -43 dBFS): the quiet parts went from **-43.3 to -55.1 dBFS (11.9 dB quieter)** while the singing level moved **-15.92 -> -15.91 dBFS**. A noise floor below -55 dBFS, or less than 10 dB under the voice, is still skipped on purpose.
  - **Tighten timing** works: on the same take 154 of 178 syllable starts were moved onto the beat's grid and the typical slip went **from 10 ms to 2 ms**; starts more than about 45 ms from any grid line are left alone on purpose (that is groove, not a slip), and the report says how many. **Match speed** only changes the vocal when its tempo differs from the beat's (it said "already at the beat's speed" on this take, which is right). Ticking nothing leaves the vocal exactly as recorded.
- **After mastering, the mix now listens to itself like a producer and fixes what is off** (new `js/mixreview.js`, `window.VLMixReview`; limits from the producer brain: `VLMixBrain.review(ctx)`; wired into `listenAndCorrect` in `js/automix-vl.js`). The old listen pass measured only the peak and a very bright top, so it nearly always said "no extra changes". The new check compares the finished mix with **the beat the singer was given**: **bass** (40-120 Hz) against the body of the music (500 Hz-2 kHz), **low-mids** (200-500 Hz) against the body, **sub-bass rumble** under 22 Hz, and **left/right balance**.
  - **It measures where you are NOT singing** (intros, breaks, outros; the singing time comes from the finished vocal and the alignment offset, with 1.5 s of echo tail counted as singing). Reason, measured: a voice on top hides bass problems (a sung song reads 2 to 6 dB *less* bassy than its beat even when nothing is wrong), but where there is no voice the finished mix is the beat plus whatever the mixing and mastering did to it, so any difference is the chain's doing. On ten real beats the master alone moves bass by -0.2 to -0.4 dB and low-mids by 0.0 dB, so tight limits are safe there.
  - **Limits (dB over what your beat had):** bass **+2.0** (trap **+3.0**, rap and amapiano **+2.5**), low-mids **+2.0** (R&B and afrobeats **+2.5**), left/right **1 dB**, rumble **-24 dB**. If there is not at least about 1.5 s of music without the voice (a voice over the whole song), it measures the whole song instead and allows more (bass **+1 dB** more, low-mids **+2 dB** more, **+2.5** for a low voice), so in that case only bigger faults are caught.
  - **What it does:** when something is over, it is cut by just enough (worked out from one measurement, so it is cheap on a phone and makes no copies of the song): at most 4.5 dB of bass (shelf below 120 Hz) or 4.5 dB around 320 Hz, rumble with a steep filter at 22 Hz, balance by moving both sides. It measures again, takes a fix back out if it did not help, gives back up to 1 dB of the lost loudness without passing -1.2 dBFS, and writes **what it heard and what it did** in the report ("Producer check: ..."), including when everything was fine and when a cut could not go further without thinning the voice or the kick.
  - **Tested:** on real beats with faults put in on purpose (boomy bass, muddy low-mids, rumble, one side quieter, and the low-mid and bass faults together, which interact: cutting the middle also lowers the body the bass is measured against, so the two are planned together): each is found and brought inside the limit, and a normal amount of vocal body is left alone. In the real app (Autopilot runs on synthetic rap and sung songs): a normal run where the voice-free parts could be measured came out **inside the limits, nothing changed** (bass -0.7 dB, low-mids +0.4 dB against the beat); the two runs with a voice over almost the whole song were measured over the whole song and also passed untouched; and a run where the master was made boomy, muddy and lopsided on purpose was caught, fixed and explained.
- **New test:** `tests/mixreview.test.js` (22 checks). All 19 unit test files pass; the Autopilot end-to-end runs (rap, sung, noisy rap) finish without page errors.
- **Files:** `js/mixreview.js` (new, `window.VLMixReview`), `js/mixbrain.js` (new `review`), `js/automix-vl.js` (`listenAndCorrect(channels, sr, harshness, ref)`, `beatAsGiven`, `state.mixReport.producerCheck`), `js/prep.js`, `js/voiceid.js`, `js/musictheory.js`, `js/keyfits.js`, `js/fxbrain.js`, `js/autodecide.js` (one text string), `index.html` (new script tag, one sentence in the noise cleanup text), `tests/mixreview.test.js` (new), `README.md`, `sw.js` (rebuilt). New globals: `VLMixReview`, `VLMixBrain.review`. No name clashes.
- **Honest limits:** I cannot hear audio, so the **sound** of the new clean-up and of the producer check's fixes must be judged by your ear. The limits of the producer check were chosen from synthetic beats and voices and from the master's own effect on ten real beats; on a real song a "muddy" or "boomy" fix is the first thing to listen to, and a song with the voice over everything is only checked for bigger faults. The numbers are in one place: `review` in `js/mixbrain.js` and `LIMITS` in `js/mixreview.js`. The key behaviour is checked on synthetic beats, not on your real files. Nothing has been tested on a real phone, only in a phone-sized browser.

## v2.25.8 (Beat Lab "Melody" switch now removes every part that plays a tune)

You said the generated beats make it hard to sing: the beat already pushes you to sing one particular way, and the "no melody" switch was meant to take that away. In v2.25.7 the switch only silenced the **lead** and the **pluck**. I checked what else in a generated beat plays a tune, by recording every note the beat hands to its instruments in offline renders of every genre and style (28 of them): the **bass** line and the **log drum** play riffs that move over the chord (in a short loop the bass plays 4 to 11 different notes in Afrobeats, Afro house, trap, R&B and Afrolust styles), and in Amapiano the log drum riff is the most tune-like part of the whole beat. The **bell** is a drum recording with no pitch, so it stays.

- **Melody off now means:** lead and pluck silent (as before); the **bass and the log drum keep their rhythm and the chord they sit under, but play the root note only** (no riff, no step up or down); **chords, pad, drums and percussion are untouched**, so the **key and the chord changes are all still there** for your vocal and for the Studio melody writer (it still writes its own line from the notes you sang, in the beat's key and chords; that part did not change).
- **Measured:** with the switch off, the bass went from 4 to 11 different notes per loop to 2 to 4 (the 2 to 4 are the chord roots, nothing else), the Amapiano and Afrobeats log drum from 5 to 8 notes to 2 or 3, the number of bass and log drum hits did not change, and the chord notes were identical on and off. Six genres and styles are in the new test (`tests/e2e/nomelody.js`: 21 checks, all pass); the 28-style recording above covers every style.
- **It follows the switch everywhere:** live playback, the downloaded song, the stems, the Mix Doctor and "Send to Studio / Pipeline" all render with the same flag, so what you hear is what you get.
- **Files:** `js/engine.js` (bass and log-drum voices read a new `c.flat`; `playTrackStep` sets it from `ctx.flatMelody`), `js/beatlab.js` (the `Melody` switch sets `playCtx.flatMelody`; `currentRenderSettings()` carries `flatMelody`; new status text), `js/export.js` (render context takes `settings.flatMelody`), `index.html` (the switch's tooltip), `tests/e2e/nomelody.js` (new), `README.md`, `sw.js` (rebuilt). No new globals, no name clashes (`flatMelody` is a new property on the existing play context and render settings).
- **Honest limits:** I cannot hear audio, so whether a root-only bass and log drum now feel free to sing over is for your ear to judge. The **chords still play their pattern** (strums on the beat's rhythm): they carry the key, so I kept them. If the chord rhythm still pushes you, the next step would be an option to turn the chords into long held chords; say so and I will add it. Nothing was tested on a real phone, only in a browser.

## v2.25.9 (Studio: tap, hold and drag a clip; Autopilot knows every plugin)

You asked to drag a clip, select it, drop it, to tap it again for the plugin icon, and for Autopilot to know how to use every plugin (and any new one) so it never uses one wrongly.

- **A swipe over a vocal now scrolls.** It used to draw a selection, which is why the timeline fought you. A swipe picks nothing and moves nothing (20 emulated swipes in the test: 20 scrolled, 0 picks, 0 moves).
- **Tap** a clip to pick all of it. **Tap it again** and a plugin icon appears next to the finger; tap the icon to open Effects for the pick. Picking never opens the Effects panel by itself. There is no "select" switch to turn on: picking is always available.
- **Press and hold** a clip (about 0.4 s, finger still): it lifts and buzzes a little, follows your finger, and **lets go where you drop it**. A read-out above the finger says the bar and beat and how far it moved ("Bar 2 · beat 3 · +120 ms"). Moving more than 10 px before the hold completes counts as a swipe, so nothing lifts. Dragging near either screen edge scrolls the timeline. The clip stays on its lane, cannot start before 0:00, overlaps layer as before, and the beat and melody never move.
- **Snap** (edit bar, on by default) clicks the clip's start or end onto the beat, the playhead or another clip's edge when within 10 px. **Earlier / Later** nudge the picked clip by 10 ms or 100 ms (the step button switches); Shift + Left/Right does the same from a keyboard. **Undo** puts the clip back exactly (a run of nudges is one undo step).
- **Part of a clip:** the picked clip shows a **grip at each end** (44 px wide to hit); drag one to pick just a part. A mouse can still drag across a clip, and press and hold also lifts the clip with a mouse.
- **A moved clip is mixed, heard, exported and sent to the Pipeline from its new place.** Verified on the rendered mix: a +120 ms move puts the clip's first sample exactly 120 ms later. If the song is playing, the clip is heard from its new place at once; a running effect preview lines up with the beat again.
- **Autopilot policy for every plugin** (`js/autopolicy.js`, new): each of the 18 plugins has a line that says whether Autopilot decides it for a whole clip, places it only on part of a clip, or never touches it, plus when it is used and when it is left alone. The Auto tab shows the list ("What Autopilot does with each plugin").
  - The **Pitch editor is a hand tool**: Autopilot never adds it, changes your moves or switches it off. "Auto this" keeps a Pitch editor already on the chain. A clip whose notes you fixed by hand is marked, and Autopilot **does not tune it again** (the plan says so).
  - Pressing **Auto on one plugin** used to switch off anything the brain did not pick, with "this audio does not need it". For the extras (doubler, delay, harmony, crowd, voice, orbit, resonance) that was wrong, because the brain places them on parts of a song, not on the whole clip. Now it says what the plugin is for and leaves it as you set it.
  - **Adding a plugin later:** put it in `VLFx.ORDER` and add a line to `POLICY` in the same change. `tests/autopolicy.test.js` fails if a plugin has no line, if the brain puts a hand tool or an extra on a whole clip, or if what Autopilot turns on by itself disagrees with its line. A plugin with no line counts as a hand tool, so it is left alone rather than used wrongly.
- **Files:** new `js/clipgesture.js` (VLClipGesture), new `js/autopolicy.js` (VLAutoPolicy), `tests/autopolicy.test.js`, `tests/e2e/clipgesture.js`. Changed: `js/fxrack.js` (the old pointer selection removed; grips painted; `bake` takes a `meta` argument that marks hand edits; `autoThis`, `autoPlugin` and the Auto tab use the policy; `VLFxRack` gains `paint` and `realign`), `js/editing.js` (`moveClip`, `nudge`, Snap state, four edit-bar buttons, Shift+arrows; `VLEdit` gains `moveClip`, `nudge`, `snapOn`, `setSnap`), `js/daw.js` (one line: `api.reschedule`), `js/fxbrain.js` (one line in `planProject`), `css/fxrack.css`, `css/ui-polish.css`, `index.html` (two script tags), `sw.js`.
- **Tested:** unit tests (20 files) and `tests/e2e/clipgesture.js` with emulated touch through the browser's own input pipeline: swipes, tap, tap again, the icon, hold and drag, a 12 px wobble that cancels the hold, drag before 0:00, snap, the beat never lifting, the grips, nudge and undo, the +120 ms render, pinch zoom and ruler scrubbing.
- **Honest limits:** this was **not tried on a real phone**. The emulation reproduces scrolling, long press and pointer cancel but not finger size, a cheap touchscreen or a slow CPU, so the 0.4 s hold and the 10 px wobble limit may need a tweak on a Tecno Pop 20 (both are constants at the top of `js/clipgesture.js`). A clip dragged all the way past the end of the beat extends the song. **The Pipeline's own tuning step does not know about hand-fixed notes** (the Studio plan does): a note you moved off the key on purpose could be pulled back there. I did not change the Pipeline without asking.

## v2.26.0 (Autopilot works like a producer: it draws the notes first, treats each part of a take on its own, and mixes the harmonies)

You asked that Autopilot use the Pitch editor (the Melodyne-style note graph) **before** auto-tune, so a singer in a different octave or key still lands on the right notes against the beat; that a part sung differently (a hum, a belted line, a whisper) gets its own tuning and effects; and that harmonies are found, set to a sensible volume, doubled and panned, and given their own effects, without you doing any of it.

- **The notes are drawn first.** Autopilot now puts the Pitch editor on the chain **before** VL Tune. It listens to the beat's key, finds the one shift (in semitones) that puts the most of the sung melody in key, then moves each note that is still off to the nearest note that fits the beat. VL Tune then only has the small leftovers. A vocal sung in the wrong key (tested: 4 semitones out) goes from about 30% of the notes in key to about 95%. A note that sits half way between two good notes keeps its character: Autopilot leaves a bent note alone when it is already close enough.
- **Your own hand work is still protected.** Autopilot marks everything it draws (`by: "autopilot"`). A Pitch editor you set up yourself, or a clip where you moved notes by hand, is never changed. This replaces v2.25.9's "the Pitch editor is a hand tool": now it is Autopilot's own drawing, kept apart from yours.
- **Each part of a take is judged on its own** (`js/passages.js`, new). Autopilot cuts the singing at quiet points into at most 4 parts and names each one:
  - **Hum:** a closed, dark, steady sound. In an intro, or a whole take that is mostly hum.
  - **Whisper:** very soft and breathy.
  - **Belt:** louder and brighter than the rest of the take.
  - **Falsetto:** much higher than the rest, and soft.
  Each part gets its own chain and its own note plan, and the plan card says why:
  - **Hum:** no gate, no noise clean-up (it would take the steady tone for a fan), no presence or air boost, no de-esser; tuning a little slower and lighter; about a third more reverb with a darker top; trimmed so it sits 6 to 7 dB under the normal singing.
  - **Whisper:** no tuning at all (there is no pitch), no gate or noise clean-up (they would eat the breath), low cut only, a gentler de-esser, less reverb, and a small lift only if it is much quieter than the singing.
  - **Belt:** slower and looser tuning (belted notes bend on purpose), more de-essing, presence taken back 1 dB, the compressor catches it sooner, a shorter reverb, a safety limiter; eased down a little if it is far above the rest.
  - **Falsetto:** gentle, slow tuning, no presence boost, more air and reverb, a lighter compressor, and a small lift if it is much softer than the rest.
  The clip is split at each cut, so each piece is produced separately. The tail of a hum's reverb can overlap the verse clip.
- **A hum never gets loud.** Hum pieces are marked (`clip.humPart`) and the automatic fader ride never lifts them; the singing around them is still evened out.
- **Harmonies are found and mixed by the brain.** A lane counts as a harmony when most of its notes sit on good intervals above or below the lead (a 3rd, 4th, 5th, 6th, 7th; not a clash such as a 2nd or a tritone), even when it was not labelled. Autopilot then:
  - sets its **level** under the lead (`lane.autoRelDb`, between -14 and -3.5 dB) from the genre, how busy the beat is, how loud the lead is, where the harmony sits in pitch, how much of the song it covers and how many harmonies there are;
  - fits its **notes to the lead**, so a harmony follows the lead's shift and never sits on a clashing interval;
  - with **one harmony**, makes a left and right pair (a double with the centre empty); with **two or more**, pans them to opposite sides;
  - gives it **its own effects**: low cut at 170 Hz or above, a softer presence, a little more de-essing, compression, and a wetter and darker reverb than the lead, and takes the stereo widener off it.
  An explicit level you set in the mixer always wins. "Auto" is the only mode that lets the brain's level apply.
- **Calculated once, used when needed.** `planProject` listens to the whole song first (so a harmony can be fitted to the lead), then produces every clip. "Send mix to Pipeline" and Autopilot no longer produce a clip it already produced.
- **Files:** new `js/passages.js` (VLPassages), `tests/producer.test.js`, `tests/e2e/producer.js`, `tests/e2e/producer-auto.js`, `tests/e2e/mkprod.js`. Changed: `js/fxbrain.js` (`harmonyLevelDb`, `harmonyProduce`, `partProduce`, `noteSpans`, `rawSpans`, `againstLead`, `sliceCh`; `planProject` rewritten in two passes; `listen`, `produce` and `analyzeClip` exported), `js/fxrack-dsp.js` (the `planNotes` task, a `level` plugin, the doubler's `centre` and a "Left + right pair" preset), `js/fxrack.js` (`planBlockHtml`, `renderPlan`, `applyPlan` splits clips and sets `humPart` and the lane level, `apRunNow`), `js/autopolicy.js` (`isHandItem`; Pitch editor and `level` lines), `js/studiolevels.js` and `js/daw.js` (`autoRelDb` used in auto mode), `js/automation.js` (hum-aware ride), `js/editing.js` (`VLEdit.splitAt`), `js/icons.js`, `index.html` (one script tag), `tests/autopolicy.test.js`, `tests/synth-voice.js`, `sw.js`.
- **Tested:** `tests/producer.test.js` (48 checks: wrong-key vocal, hum/whisper/belt/falsetto finding, harmony roles, intervals, levels, pair and pan, ride), `tests/autopolicy.test.js`, the earlier unit tests, and two browser runs: `tests/e2e/producer.js` (the Studio plan and Apply) and `tests/e2e/producer-auto.js` (Send mix to Pipeline: the lead cut into hum and verse, both produced, the harmony lane levelled, a second pass changes nothing).
- **Honest limits:**
  - **I cannot hear anything.** Every check measures the audio with numbers. Whether it sounds good is for your ears.
  - The hum, belt, whisper and falsetto thresholds were tuned on **synthetic voices**. Real voices are brighter and messier, so a belt may be missed or a bright verse may be taken for one. Check the plan card (it names each part) before you apply it.
  - A tune with only five notes can fit more than one key shift; Autopilot takes the smaller move.
  - Not tried on a real phone.
  - **The Pipeline's own tuning step still does not know about hand-fixed notes** (the Studio plan does).
- **Ideas not built yet:** harmony timing alignment (nudging a harmony to the lead's note starts), breath-noise control, a per-lane "lock" so Autopilot skips a lane, and held chords from several harmony notes.

## v2.26.1 (Measure my delay: Studio and Vocal Sketch take off the real delay of your earbuds)

When you sing over a beat you hear the beat a moment late (speaker or Bluetooth earbuds) and the phone hears you a moment late (the mic). Voxloop removes that delay from every take so your voice lands on the beat. Until now that delay was a **guess**: what the browser reports, or 170 ms plus 30 ms when it sees wireless earbuds. Bluetooth varies from 80 ms to over 300 ms, so the guess was often wrong. Vocal Sketch was worse: it only used the output side and had its own hand-typed Delay box.

- **"Measure my delay" (new `js/latency.js`, `VLLatency`).** It sits in Settings (a new card under Timing), in Vocal Sketch ("More settings" > Measure my delay), and in a pop-up the app offers once after a take when wireless earbuds are only guessed. Two ways:
  - **Earbuds: clap along.** Put the earbuds in. 10 clicks play; clap (or say "ta") on each. The first 2 are warm-up; the other 8 are compared with the clicks. Accurate to about 15 ms (a person is not a metronome).
  - **Speaker: listen test.** Earbuds out, phone on a table, quiet room. It plays 8 short beeps and finds them again in the recording by matching the beep's shape (to about 1 ms). The beeps are unevenly spaced so a very long delay cannot pass for a short one.
  Both use the **same recorder and the same microphone as a real take**, so the number is what a take actually has. The result is saved on this device (it is **not** wiped by "Back to defaults" in Settings) and is used by Studio and Vocal Sketch. It applies to the same kind of earbuds (wireless or not); a wired mic never uses a wireless measurement.
- **It refuses what it cannot trust.** Too few beeps or claps heard, claps or beeps that land at different times, a silent microphone, or an impossible number each give a plain reason and a tip instead of a number. Cancel stops cleanly, closes the mic and saves nothing.
- **Studio:** the take's report line says "measured" when it used the number. If you only have the guess and use wireless earbuds, a toast offers "Measure" once per visit.
- **Vocal Sketch now records like Studio.** It uses the same recorder (audio worklet) that tells the exact start time of the recording, and takes off the same delay. The old script-processor capture stays as a fallback for a browser without worklets. **Because the delay is now taken off automatically, set Vocal Sketch's old Delay box (now called "Extra delay") back to 0 after measuring**; before, people used it to do this job by hand.
- **Settings wording:** the Timing note now says which way to slide (voice behind the beat: minus; ahead: plus). The old note said Bluetooth "usually needs a positive value", which was not reliable.
- **Files:** new `js/latency.js`, `tests/latency.test.js` (49 checks), `tests/e2e/latency.js` (16 checks). Changed: `js/daw.js` (`recordingDelay` asks `VLLatency.delayFor`; report line; `api.makeRecEngine`; the toast hint), `js/vocalsketch.js` (worklet capture, `delayFor`, the Measure button, "Extra delay"), `index.html` (Settings card, one script tag), `css/ux.css` (card and pop-up), `README.md`, `sw.js`.
- **Globals:** `VLLatency` (`get`, `save`, `clear`, `delayFor`, `describe`, `run`, `mount`, `openDialog`, `hint`, `onChange`). `localStorage` key `vl-latency`. No name clashes found. `VLDAW.api.makeRecEngine` is now exported (it already existed inside `daw.js`).
- **Tested:** the analysis finds known delays from 12 to 470 ms in synthetic recordings (to 1 ms for the beeps, within 15 ms for claps), also with room noise, a steady hum, echo, a missed beep, and a bump; it refuses recordings with no beeps, with tones and speech-like sound, with beeps all over the place, and claps buried in noise or too uneven. A pretend phone with a known delay is driven through the whole run (it finds 172 ms and 236 ms, closes the mic, and Cancel works). In a real browser with a fake microphone at phone width: the card, the test from tap to result, Cancel, a saved number reaching a Studio take and a Vocal Sketch take, the pop-up, and no page errors.
- **Honest limits:** 
  - **Nothing was tried on a real phone or real earbuds.** The fake microphone cannot hear the beeps, so the browser run only proves the screens and the wiring. Whether your earbuds give a steady number is for you to find out; measure twice and compare.
  - The Claude preview cannot use a microphone, so the test only works once the new version is hosted.
  - The speaker test cannot hear earbuds. With earbuds use "clap along". If the phone's speaker is very quiet or the room is loud the speaker test will say it could not hear the beeps.
  - A clap is only as steady as the clapper: a good run says "steady to about ±N ms". People tend to clap a little early, so the number can be 10 to 20 ms low. Fine-tune with the Timing slider if needed.
  - Bluetooth delay can change between sessions (different codec, a different phone). Measure again when your earbuds or phone change. A saved number is per device and browser.
- **Ideas not built:** an automatic "check this take against the beat" that suggests a nudge, remembering one number per named earbud, and a visual test where you watch a flash and tap.

## v2.26.2 (Long songs: Autopilot is much faster, the screen stays alive, and there is a real progress bar with Cancel)

A 4.5-minute song used to take about 3 minutes to produce, with the screen freezing for up to 5 seconds at a time and nothing to tell you how far along it was. The slow engine already ran in the background; the problem was how the app used it: one clip at a time, waiting for each, and reading the same pitch off the same audio two or three times. Nothing the producer decides was changed: the plan and the sound come out the same (see "How it was checked").

- **A real progress bar with step names and a Cancel button.** A bar under the top bar says what is happening ("Listening to Lead (1 of 3)…", "Fitting Harmony to the lead…", "Processing Lead (1/3)…", "Riding the fader…") and only moves forward. Autopilot's bar covers listening AND producing in one. It only appears when there is more than about 20 seconds of audio (nothing to wait for otherwise).
  - **Cancel while it listens:** nothing is changed. **Cancel while it produces:** every take is either finished or left exactly as it was (a take is never left half done, and Undo is on each clip). The take being worked on stops between plugins; a take that has parts that sound different finishes its pieces first. "Send mix to Pipeline" then says "Stopped. Nothing was sent."; tapping Send again carries on, and takes that were already finished are not produced a second time.
- **Several takes are listened to and produced at the same time** where the phone can afford it. A cap on how many engine workers run at once (cores minus one, at most 3) and a memory allowance for the audio they hold (96 MB on a 2 GB phone, 160 MB on 4 GB, 256 MB above). A take bigger than the allowance still runs, alone. So on a small phone a 4-minute song is still processed one take at a time, but it no longer waits for itself.
- **The pitch is read once per take.** The key check, the note plan and the harmony re-plan each used to read the pitch off the audio again; they now reuse the first reading (the same numbers, about half the engine time, and the audio is not copied to the engine again).
- **Fewer and shorter screen freezes.** The hum check (a 50/60 Hz test) computed a cosine for every sample; it now uses one table (about 5 times quicker, same numbers) and gives the screen a turn in between. The EQ measurement, the "double / echo / halo" layer, and putting a processed take back into the clip (which went sample by sample and froze the screen for about a second on a long song) now work in slices or in block copies, sample for sample the same result.
- **Volume riding** now runs once per lane after all of that lane's clips are done (it used to run again after every clip). For a lane with one clip, which is the usual case, the result is identical.
- **Measured** (a Chromium on a 2-core cloud machine, synthetic songs, full Autopilot run of "listen, produce, ride"; before = v2.26.1):
  - 62 s song: **41.7 s → 26.5 s** (listening 19.8 s → 8.2 s); longest freeze 1.2 s → 0.6 s.
  - 273 s (4.5 min) song: **176 s → 90 s** (listening 86 s → 25 s); longest freeze **4.9 s → 0.9 s**; freezes of a second or more: 6 → 0; time the screen was frozen in total 20.7 s → 8.8 s.
  - The same 62 s song with the processor slowed 4 times (a stand-in for a slow phone): **55 s → 37 s**, longest freeze 3.8 s → 1.0 s, freezes of a second or more 3 → 0.
- **How it was checked:** the full plan for three synthetic projects (a lead with a harmony, a take with hum and falsetto parts, a take sung in another key, a backing take with no harmony label) is **byte for byte the plan v2.26.1 makes**; the layer from "double / echo / halo" is sample for sample the same; putting a piece back is sample for sample the same across 400 random cuts; the note plan from a saved pitch track equals the one from the audio. `tests/speed.test.js` (39 checks): the worker cap, the memory allowance, cancel while waiting and while running, a slice of a buffer not copied whole, the fallback when a worker fails, side by side equals one by one, progress only moves forward, cancel while planning. `tests/e2e/speed.js` (22 checks, phone width, real clicks): the bar, the Cancel button (44 px tall), cancel while listening changes nothing, cancel while producing leaves nothing half done, a later run does not redo finished takes.
- **Files:** new `tests/speed.test.js`, `tests/e2e/speed.js`. Changed: `js/fxrack-dsp.js` (the scheduler in `runTask`; `analyze`/`planNotes` accept `track`; `runChain` stops between plugins when asked; `util.mixInto`; the resonance task awaits `buildAsync`), `js/fxbrain.js` (`planProject` side by side with `onStep`/`signal`/`parallel`; `measureVocal` is now a generator with a quick `measureVocalAsync`; `detectHum` table; `trackArgs`), `js/fxrack.js` (`newJob`, `makePlan`/`applyPlan`/`apRunNow` with one bar and Cancel; `bake` uses `mixInto`), `js/studio.js` (`bandSpectrumSteps`), `js/resonance.js` (`buildSteps`/`buildAsync`), `js/yield.js` (`VLProgress.start(text, { onCancel })`), `js/daw.js` (Send stops when Cancel is tapped), `css/nav.css` (the Cancel button), `README.md`, `sw.js`.
- **Globals:** new `VLFx.schedStats`, `schedReset`, `workerLimit`, `byteBudget`, `VLFx.util.mixInto`, `VLBrain.measureVocalAsync`, `pmap`, `parallelFor`, `VLResonance.buildAsync`, and the studio engine's `bandSpectrumSteps`. `VLProgress.start` takes an optional second argument. `planProject` and `VLStudioAutopilot.runNow` keep their old calls; `runNow` can now also return `"cancelled"` (it returned `true` or `false`). Knobs for testing, all optional: `window.VL_TASK_CONCURRENCY`, `VL_TASK_BYTES`, `VL_LONG_SEC`, `VL_APPLY_PARALLEL`. No name clashes found.
- **Honest limits:**
  - **Nothing was tried on a real phone.** The numbers above come from a 2-core cloud machine. A phone with more cores will gain more in the listening step; a phone with little memory will run one take at a time, so it gains less there (it still gains from the pitch being read once, the shorter freezes and the progress bar).
  - **Cancel is not instant while producing.** The take in progress stops at the next plugin, and one plugin on a 4-minute take can take several seconds, so "Stopping…" can show for up to about 10 seconds.
  - **Freezes of up to about a second remain** in the listening step (the check for parts that sound different, the background-noise measurement). They are shorter and rarer, not gone.
  - The beat's own analysis and loading were not changed.
  - The checks use synthetic songs and voices; nothing here proves the sound is better or worse on a real recording, only that it is the same as before.
- **Ideas not built:** run the background-noise measurement inside the engine workers too, a "Resume" that continues exactly where a cancelled run stopped, and showing an estimated time left.

## v2.27.0 (Every beat gets its own sound: a kit designer for the drums, a second percussion voice, and a reverb and tone of its own)

You said two things: every Beat Lab beat is recognisable as a Beat Lab beat, and Afrobeats does not sound like Afrobeats or the other Afro-influenced styles. I cannot hear audio, so I measured what the beats are made of before changing anything. What I found:

- **The drum kit is a retro hip-hop kit.** The Afrobeats, amapiano and Afro house kits are mostly 1980s and 90s drum machines (the Sound panel shows them: EmuSP12 Bassdrum, RolandTR707 Snare, LinnDrum Sidestick, Compurhythm78 Hat, MPC60, DR660, TR-808 and 909). Measured over all 270 drum files: the kicks have 91 to 100 percent of their energy under 150 Hz (a soft sub thud, no beater click), the snares sit around 1.3 to 1.9 kHz (boom-bap), and the percussion is the soft, dark take of a conga or bongo (centre about 130 to 430 Hz, nothing above 6 kHz). A modern Afrobeats, amapiano or Afro house record uses tuned, tight, clicky kicks, snares and claps with air, and bright percussion.
- **Only five recordings per drum, the same in every beat.** 270 files, 209 of them different, so after a few beats the ear knows the kit.
- **Every beat of a style had the same room.** The same reverb size, reverb amount, delay amount and instrument tone for each style, in every beat.
- **Spectrum:** across 77 test beats, two beats of the same style (different seeds) were as far apart in spectrum (3.1 dB) as two beats of different genres (3.3 dB). The styles were not told apart by their sound, only by their notes.
- **Not changed:** the beats sit around -20 LUFS with about 17 dB between average and peak. That is on purpose (room for the vocal mix) and is a real difference from a finished record at -9 or -10 LUFS. Mastering and loudness were left alone, because the Studio and Pipeline levels are built on them.

What changed:

- **A kit design for every beat (new `js/kitdesign.js`).** When a beat is made it gets, for each drum, its own tuning, ring-out time, brightness tilt, drive, beater click (kicks, snares, rims, percussion) and snare/clap tail, drawn from ranges that belong to the genre (modern Afrobeats at the centre; amapiano rounder; Afro house tighter and brighter; R&B softer and darker; trap harder with a longer kick). The recordings stay the starting point; each one is reshaped once, when the beat's sound is applied. The design is stored on the beat (`sound.drums.dsn`), so what you hear, the download, and a beat sent to Studio are the same sound.
- **A second percussion and bell (`perc2`, `bell2`).** A pattern now answers itself high and low like a real conga pair: hits on the beat play one recording, hits between the beats the other. Before, the same drum was nudged up in pitch.
- **A mix of its own (`sound.mix`).** Each beat gets its own reverb size and amount, delay amount, air, drum-bus drive and drum-bus glue (within about 25 percent either way).
- **A tone of its own (`sound.tone`).** The keys, pad, pluck and lead each get their own filter, chorus, attack and release, and the bass its own amount of warmth.
- **"New kit" button** in Beat Lab, Sound panel, under the drum choices: draws another kit design, mix and tone for the beat on screen and plays a kick, hat, snare, hat so you hear it. The notes, the pattern and the chosen recordings stay.
- **Nothing else moves.** The designer is made from the beat's own seed and never draws a random number, so a seed makes exactly the notes, patterns, sections, tempo and sound choices it made before (checked on 94 seeded beats, loops and songs, 11 styles, and 4 variations with locks: the same as v2.26.2 apart from the new fields). A beat saved by an older version has none of the new fields and plays exactly as before (raw recordings, the style's own reverb, the same drum nudged up on the in-between hits). Choosing another drum in the Sound panel, locking groups and "keep sound" variations keep the design they should.
- **Measured** (the Afrobeats kit; the drum recordings through the designer, 40 designs each):
  - Kick: the 2 to 6 kHz attack is 13.5 dB under the peak raw, 8.3 dB designed (about 5 dB more bite); the weight under 90 Hz is within 0.3 dB of the recording. Trap kick bite: 21 dB under, 11 dB under designed.
  - Snare: centre 1.7 kHz raw, 2.4 kHz designed. Clap: 2.2 kHz raw, 3.5 kHz designed, and it now rings on.
  - Percussion: bite 18.5 dB under raw, 12.7 dB designed.
  - Ring-out is tighter on average (open hat 0.28 s to 0.19 s, snare 0.14 s to 0.11 s) and varies from beat to beat (the kick's ring-out spread is 0.058 s).
  - A reshaped hit weighs the same as the recording (mean -0.1 to -0.8 dB over its first 150 ms, worst case 2.7 dB; one very short shaker 5 dB).
  - Whole beats, the same eight beats with and without the designer (same notes, rendered through the app's own download): loudness changes by -0.07 dB on average (range -0.7 to +0.6), the 20 to 60 Hz band by -0.3 dB, and the 4 to 16 kHz bands by +0.2 dB; the band balance moves by up to 1 to 2 dB on single beats.
  - Two beats of the same style (different seeds) are now 3.5 dB apart in spectrum against 2.9 dB before (15 test beats); different genres 3.6 dB against 3.3 dB.
- **Tests:** new `tests/kitdesign.test.js` (28 checks: same seed same design, no `Math.random`, every number inside its genre's range, reshaped hits finite and never past full scale and the recording never changed, click and tail and ring-out do what they say, a kick keeps its sub-bass, keeping a locked type, older beats untouched, damaged numbers clamped) and `tests/e2e/kit.js` (22 checks in a browser: a new beat carries everything, designs and mixes are all different, the engine plays reshaped drums and the second percussion on the in-between hits, an older beat plays as it did, the Sound panel and variations keep the design, New kit, the download renders). The earlier unit tests (24 files) and the Beat Lab and Studio checks (`nomelody`, `producer`) still pass.
- **Files:** new `js/kitdesign.js`, `tests/kitdesign.test.js`, `tests/e2e/kit.js`. Changed: `js/samplebank.js` (`drumVoices`; loading, ready check and `sampleBuffer` know perc2/bell2), `js/instrumentbank.js` (the loading progress counts them), `js/engine.js` (`applySound` reshapes the drums, sets the mix and tone; `applyFx` uses the mix; `drumHit` alt buffer; perc and bell use the second recording), `js/beatgen.js` (the seed is drawn just before the beat object, in the same place of the random stream as before; `kitApply` adds the design), `js/beatlab.js` (New kit button), `js/export.js` (the download engine starts with the beat's own reverb size), `index.html` (script tag, button and hint), `README.md`, `sw.js` (rebuilt).
- **Globals:** new `kitdesign.js` globals: `KIT_VERSION`, `KIT_BASE`, `KIT_LEAN`, `KIT_TONE_ROLES`, `KIT_CACHE`, `kitRng`, `kitRound`, `kitDb`, `kitBiquad`, `kitResample`, `kitPeak`, `kitRms`, `kitOnset`, `kitProcess`, `kitBuffer`, `kitHit`, `kitDesign`, `kitApply`, `kitClamp`, `kitMixValues`, `kitToneValues`; in `samplebank.js` `drumVoices`. `E.mix` and `E.kitSamples.perc2/bell2` on the engine. Beat fields: `sound.drums.dsn`, `sound.drums.perc2`, `sound.drums.bell2`, `sound.mix`, `sound.tone`. No name clashes found (searched for every name before adding).
- **Honest limits:**
  - **I cannot hear.** Everything above is measured, not listened to. The numbers say the drums are punchier, tuned differently from beat to beat and brighter on the attack; they cannot say whether that sounds like a real Afrobeats record. Please listen and tell me which part still gives it away.
  - **The recordings are still the vintage ones.** The designer reshapes them; it does not replace a 1980s snare with a modern one, and it cannot make a dark conga bright (the click gives it a slap, not a conga's real top end). A real fix is new recordings, which I cannot download here.
  - **The notes and patterns are unchanged on purpose.** If the groove itself is what does not sound like Afrobeats, that is the next thing to look at, with your help on what is wrong.
  - **Loudness is untouched** (about -20 LUFS, the vocal pipeline is built on it).
  - Nothing was tried on a real phone. The Sound panel was checked at 400 px width (the button is 48 px tall and fits).
  - Two downloads of the same beat are never sample for sample identical (the reverb builds its tail from fresh noise, in v2.26.2 and now); they match in length and loudness.
- **Ideas not built:** a finished-record loudness option for downloads ("Loud master", off by default), synthesized modern kick, snare and clap layers, genre-correct groove variations (more kick and snare backbones per style), a "heard something wrong" button that records what you disliked and steers the next beat, and more instrument recordings.

## v2.27.1 (Sounds that fit their genre: the producer's rules for bass, pad, log drum and lead)

You asked whether the packs and sounds fit the genre they are meant to produce. I cannot hear, so I did the honest version: I made 60 to 80 beats of each of the 28 styles with the real generator, counted which recording plays each part, and checked that against how those genres are built. What I found:

- **The drum kits fit.** Each genre has its own kit by source: TR-909 kicks, snares, claps and hats for Afro house and amapiano; TR-808 and DR-660 for trap; LinnDrum and Oberheim DMX for R&B and Afro-Lust; mixed machines for Afrobeats; real conga, bongo, shaker, cowbell, agogo and claves recordings in all of them. Nothing to change there (they are still vintage machines, as v2.27.0 said).
- **The instruments did not fit, in six places** (shares of beats, before this version):
  - **The bass.** A played bass (upright or electric) carried 78 percent of amapiano classic, 44 of sgija, 83 of deep house and 40 of gqom. Amapiano and Afro house sit on a deep sub, and gqom on a heavy 808. Street and club Afrobeats were mostly bass guitar too (afroswing 69 percent, street pop 78).
  - **The log drum.** A thumb piano (mbira) played it in 16 to 49 percent of the beats, depending on the style. It rings; a log drum is a short low wooden voice.
  - **The pad.** It was a solo violin, cello or French horn in 33 to 78 percent of the Afrobeats styles and in 97 to 100 percent of amapiano, deep house and gqom. This was a rule, not a taste: the keys (piano, Rhodes) took the "keyboard" family, and the rule "no two keyboards" kept the harmonium and the organ out of the pad, so only strings and brass were left. The harmonium-pad preferences I had written earlier could never apply.
  - **Trap-soul** had a sax lead in 86 percent of beats.
  - **Gqom** (dark, raw, drum-led) got a flute, sax, clarinet or strings lead in 90 percent of beats and a violin, cello or horn pad in all of them.
  - **A trumpet** led 8 to 16 percent of the modern Afrobeats beats (smooth, afropop, afro-fusion, afroswing, street pop). It belongs to highlife and afro-rave.

What changed (all in `js/producer.js`, the producer's rules; no recording, pattern or engine code):

- **Amapiano:** classic and sgija sit on the deep 808 sub (65 and 98 percent of beats; were 23 and 57); sgija also uses the booming 808. Private-school keeps its played bass (88 percent) and its strings (50 percent strings or horn, the rest organ or harmonium).
- **Afro house:** deep house sits on the sub (65 percent; was 17). Gqom is a punchy or booming 808 in every beat, the lead is a short dark brass stab or a bell (French horn, trumpet, glockenspiel; no flute, sax, clarinet or strings: 0 percent) and the pad is a harmonium or organ (93 percent; strings and horn 7).
- **Afrobeats:** afroswing, street pop and afro-rave sit on an 808 sub (79, 72 and 82 percent; were 25, 22 and 64), afro-fusion is mixed (34 percent sub), and the live-band styles keep the played bass (smooth, afropop, highlife and afro-R&B: 81 to 96 percent). Highlife gets horns (a trumpet leads 37 percent of its beats; was 14) and more acoustic and electric guitar chords. A trumpet in the other modern styles fell from 8 to 16 percent to 0 to 5. A clean guitar can now carry the lead (up to about 10 percent).
- **The pad in the three Afro genres** is a soft bed (a harmonium or an organ) instead of a solo string: 74 to 99 percent in the eight Afrobeats styles (was 23 to 67), 91 percent in amapiano classic (was 3), 63 in sgija (was 0), 97 in deep house (was 0). New set `PAD_BED_GENRES` (afrobeats, amapiano, afrohouse): in these genres the pad may be a keys-family instrument under a piano or Rhodes (it never repeats the chords instrument). R&B, trap and Afro-Lust are not in the set, so their string pads are as before (R&B 92 to 100 percent strings or horn, trap 100).
- **The log drum:** the mbira weight for the log role went from .6 to .12. Mbira is now at most 7 percent of the log drums in any style (was 16 to 49); the rest are marimba or balafon.
- **Trap-soul and alt-R&B:** the sax lead fell from 86 to 13 percent for trap-soul (a flute, vibraphone, bells or a clean guitar instead) and from 75 to about 40 for alt-R&B. Slow jam, neo-soul, new jack and pop R&B keep their sax (67 to 80 percent).
- **Not touched:** trap (808 bass in every beat, dark strings and horn, bells), Afro-Lust (the nylon-guitar lick in every beat, strings pad), all patterns and notes, the drum kits, loudness, the Studio and the Pipeline. An instrument you keep with the lock stays, as before.
- **Measured** with the real generator in Chromium: 60 beats per style before and after (80 before for the "before" column; the shares move a few points from run to run).
- **Tests:** new `tests/e2e/genrefit.js` (62 checks at 60 beats per style): amapiano and Afro house on a sub; gqom a heavy 808; the live-band Afrobeats keeps its bass; mbira at most 20 percent of the log drums in any style and marimba or balafon in 8 of 10 overall; the Afro pad is not mostly a solo orchestral instrument and is mostly a harmonium or organ where it should be; a trumpet is rare outside highlife and afro-rave; gqom has no flute, sax, clarinet, strings or guitar lead and no solo string pad; trap-soul is not a sax beat while slow jam still is; and what was already right did not move (R&B strings, trap, the Afro-Lust lick). Every beat of every style still gets a bass, keys, pad and log drum from a real recording. The first run failed one check (gqom lead at 18 percent against a 15 percent line), which I fixed in the rules; after that it ran 5 times, 4 clean and once with R&B new jack at 80 percent strings against an 85 percent line. That style is not touched by this change, so I loosened the line to 75. The existing unit tests and `tests/e2e/kit.js` (22 checks) were run again and pass.
- **Files:** changed `js/producer.js` (`PRODUCER_KB` mbira; `GENRE_PREFS` for afrobeats, amapiano and afrohouse; `STYLE_PREFS` for trapsoul, altrnb, afroswing, streetpop, afrofusion, highlife, classic, sgija, privateschool, deephouse and gqom, and the afrorave and sgija bass and pad numbers; the pad family rule), `README.md`, `sw.js`; new `tests/e2e/genrefit.js`.
- **Globals:** new `PAD_BED_GENRES` (a `Set`, in `js/producer.js`). Nothing renamed.
- **Honest limits:**
  - **I cannot hear.** The rules come from how these genres are built and from each instrument's name and family; the checks count what plays. They cannot say whether a harmonium pad sounds like an amapiano pad. The pad is a real instrument played through the engine's pad voice, which is not the same as a synth pad.
  - **There is still no recorded log drum, no synth pad and no choir in the instrument set.** The log drum is a marimba or balafon played low and short, the closest recording there is. A real fix is new recordings (a pitched log drum, a soft synth pad), which I cannot make or download here.
  - **Only new beats change.** A saved beat keeps the sound it was made with. Make a new beat to hear the new choices, or change a part in the Sound panel.
  - Some picks are judgement calls: a harmonium or organ pad under the piano in Afrobeats, a booming 808 in sgija, horns in the gqom lead. If one sounds wrong to you, say which genre and which part and I will change that rule.
  - Nothing was tried on a real phone.
- **Ideas not built:** a synthesized log drum with a pitch glide (the amapiano signature), a synth-pad voice built from the harmonium and organ recordings (slow attack, filter, chorus), and a "this part sounds wrong" button so I can learn which instrument you hear as out of place.

## v2.27.2 (Hear it properly: a preview that has every sound, loads that try again, Smooth listen, and a download that works inside a preview)

You said the previews cut, some sounds never play and waiting does not help, that downloading is the only way to listen properly, and that an artifact cannot download. Four separate causes, three of them found and fixed here. The fourth (why the live player cuts) I could not prove, so it is worked around rather than claimed fixed.

- **Why sounds were missing (found).** A published preview holds at most 511 files per version. The project has 536 recordings alone, so the preview was published without whole folders: the amapiano and Afro house drum kits (90 files) and the notes of the trombone, tuba and xylophone. A beat in those genres played with no drums at all. That is "some sounds don't play", and why waiting never helped: the files were not there.
- **Why a slow moment was permanent (found).** A recording that failed to load was marked failed for the whole session and never asked for again. One dropped request on a phone left that sound silent until the page was reloaded.
- **Packs (fixes the missing sounds).** `tools/build-packs.py OUT_DIR [EXT]` glues the original recordings into 36 pack files (14.1 MB, largest 1.25 MB) and writes `js/packindex.js` (`SAMPLE_PACK_INDEX`: path to `[pack, offset, length]`). The loader downloads a pack once and cuts each recording out of it, byte for byte (the tests compare every one of the 536). The project's own `js/packindex.js` says `null`, so **your GitHub Pages build is unchanged** and keeps reading one file per recording. To make a preview build: copy the project, delete `samples/` (and `fileaudio/`), run `python3 tools/build-packs.py <that folder> wav`, and publish. (The `wav` only names the packs `.wav` instead of `.bin`, because the Claude preview serves `.wav` and refuses `.bin`; a pack is just bytes, and the loader reads it with `fetch`.) That is what the preview artifact now is: about 150 files instead of over 700.
- **Loads that try again.** A load that fails for a reason that can pass (a dropped connection, a busy server, a 408, a timeout) is tried again twice, after 0.7 s and 2.5 s. A file that is not there (HTTP 400 to 404, 410) is not tried again. What still failed is forgotten 5 seconds later, the next time a beat asks for it, so it loads then. While a beat plays and a sound is missing, `healSounds` asks again up to three times and wires the sound in when it arrives, and the status line says "All the sounds have loaded." The waits are in `AUDIO_TUNING` (an object, so the tests can shorten them).
- **Smooth listen (Export tab).** The live player makes the sound while you listen, so a slow phone, a busy page or a preview window can make it cut or bring a sound late. Smooth listen renders the finished beat first, with the same render as the download (including "Check my mix first" if it is ticked), and then plays that from memory. Nothing is made while you listen, so there is nothing to cut. It has Play and Pause, a slider and the time. The render is kept until you change the beat, its sound, the faders or the switches (a short fingerprint decides), so pressing the button again does not wait. It never plays together with the live player: starting either pauses the other, and leaving Beat Lab pauses it. When the app is shown inside another page (a preview), the Beat tab carries a one-line tip with a button that goes straight to it.
- **Download inside a preview.** A page in a preview cannot start a download itself; the preview offers a `downloads` permission instead, which asks the person to confirm and accepts only some file types, and a WAV is not one of them. `js/artifactsave.js` stands in for the download click **only when `window.claude` exists and grants downloads**: a WAV is put in a zip (the zip holds the same WAV, byte for byte) and saved as `<name>.zip`; a Stems zip, a JSON or a draft go as they are; if the person declines, nothing more happens; if there is no permission, or the app is not in a preview, the browser's own download runs exactly as before. The status line says "Made" instead of "Saved" in a preview, because the person still has to confirm.
- **One more load path.** The metronome click sound fetched its file when the script ran, before the loader existed, so a packed build asked for a raw file. It now loads through the same loader once the page is ready.
- **Tests:**
  - New `tests/packs.test.js` (27 checks, Node, fake fetch and decoder): every slice equals its original file; every sound the app can ask for is in the index; one download per pack; a 404 is not retried; a 503, a 408, a dropped connection and a download that never answers are; three failures give up; a failure is forgotten after the wait but a 404 stays failed; instrument notes and effects heal the same way.
  - New `tests/e2e/hear.js` (41 checks, real Chromium). It builds a copy of the app with **no `samples/` folder, only packs**, serves it, and checks: eight beats in eight styles load every drum, note and effect with zero requests for a single recording; a pack that drops once loads on the retry; a pack that keeps failing marks the beat, does not hold the next ask up, and heals while the beat plays with no reload; Smooth listen renders a beat that is not silent and does not clip, moves forward in real time, pauses, seeks, hands over to the live player and back, reuses the render until the swing changes, and pauses when you leave Beat Lab; the tip shows only when embedded; the download shim with a stub `window.claude` (zip with the same WAV; JSON as it is; declined; no permission; a real "Download full beat" in a preview; outside a preview); no sideways scroll at 400 px. `ONLY=CD node tests/e2e/hear.js` runs just those sections.
  - Run again after the change and passing: all 25 unit test files, `tests/e2e/kit.js` (22 checks) and `tests/e2e/genrefit.js` (62 checks).
- **Files:** changed `js/samplebank.js`, `js/instrumentbank.js`, `js/clicksound.js`, `js/beatlab.js`, `index.html`, `css/ux.css`, `README.md`, `sw.js`; new `js/artifactsave.js`, `js/packindex.js`, `tools/build-packs.py`, `tests/packs.test.js`, `tests/e2e/hear.js`.
- **Globals** (no name clashes: each was searched for across `js/`):
  - `js/samplebank.js`: `packedEntry`, `fetchPacked`, `_packLoading`, `AUDIO_TUNING`, `isPermanentAudioError`, `AUDIO_FAIL_INFO`, `noteAudioFailure`, `forgetFailedAudio`; `loadAudioBuffer(url, tries)` gained its optional second argument.
  - `js/packindex.js`: `SAMPLE_PACK_INDEX`.
  - `js/beatlab.js`: `failedSoundFiles`, `healSounds`, `smooth` (also `window.VLSmooth`, for the tests), `smoothSignature`, `smoothContext`, `smoothPosition`, `smoothPaint`, `smoothHalt`, `smoothStart`, `smoothPause`, and the element handles `smoothBtn`, `smoothBox`, `smoothPlayBtn`, `smoothSeek`, `smoothTimeEl`.
  - `js/artifactsave.js`: `window.VLArtifactSave` (`inPreview`, `TAKEN`); it replaces `HTMLAnchorElement.prototype.click` with a wrapper that calls the original unless it is in a preview.
- **Generated files:** `packs/*.bin` (or `.wav`) and `js/packindex.js` from `tools/build-packs.py`, **for a preview or other limited host only**. Do not commit them to the normal repo (the committed `js/packindex.js` stays `null`).
- **Honest limits:**
  - **I cannot hear.** Everything above is counted and measured (the render is not silent and does not clip, the position moves, the bytes match). Nothing says how it sounds.
  - **The cause of the live player's cutting is not proven.** I removed the cause I could find (missing sounds, sounds that never came back) and added a way to listen that does not depend on live playback. If the live player still cuts on your phone with every sound loaded, Smooth listen is the way to listen, and I would need to know how it cuts (a click, a gap, the whole beat slowing) to chase the rest.
  - **Smooth listen is a finished render**, so it takes a few seconds (2 s here for a 13 s loop; a long song takes longer, and "Check my mix first" adds to it). Its sound is the download's sound, which is what you want to judge; the live player can differ slightly.
  - **A WAV from a preview arrives as a `.zip`** (the preview does not take .wav). Unzip it and the WAV is inside. Outside a preview, nothing changes.
  - Only the packed build and the unit tests were run here, never a real phone and never inside the real Claude app.

## v2.28.0 (Only the genre's own sounds, and a chorus that is not announced the same way every time)

You said two things: make sure every sound a beat makes is one that belongs to its genre, "down to the dot"; and you could still see the pattern, the beat rises right before the chorus every time. Both were true, and both were rules, not accidents.

- **The rise, measured before changing anything (28 styles, 840 beats, symbolic).** 100% of chorus entrances had the snare roll (steps 8 to 15 of the last bar, with a velocity swell), 100% had a crash and a boom on the first bar, 76% a reversed cymbal, 47% a filter sweep. A beat repeated its own combination at every chorus in 83 to 93% of cases. On top of that the pre-chorus always sat between the verse and the chorus in level and filter, so energy only ever went up. The stop, the two-beat stop and the hush that the spice system rolled were hidden under the roll.
- **Entrances (`js/entrances.js`, new).** Each boundary into a chorus now has its own plan, drawn once from the beat's seed (so playback, loop and download agree) and from a menu written per genre and per style:
  - Things that go up: snare roll (four shapes: the second half, eighths into sixteenths, the last beat only), percussion roll, kick pick-up, reversed swell, filter sweep, swell and sweep.
  - Things that do not: a one-beat stop, a two-beat stop, the hats and percussion laying out, the drums dropping out for a whole bar (one hit marks the way back), a snare drag, the style's own drum fill, or **no build-up at all**.
  - Rules: never the same entrance at the next chorus, never the same at all of them, the beat's own spice habit (`spice.lift`) is its favourite (2.6 times the weight) and no longer a rule, a stop or a hush may carry the reversed swell where the genre uses one.
  - The first bar of the chorus is its own roll: a crash, a boom, both, an open-hat splash or nothing. Only the transition sounds the genre uses are on the menu (see the next section).
  - The pre-chorus has a shape: rise (the old ladder), hold (the verse's level and filter) or dip (a little below the verse, so the chorus is the release). It is the verse's own section rules, copied or lowered, so nothing new is invented.
  - Genre leanings, as weights: trap leans on rolls and 808 stops, Afrobeats on percussion and landings, R&B and Afro-Lust on space, amapiano on drop-outs and percussion, afro house on drop-outs and sweeps, gqom on kick pick-ups and hard stops.
- **After (same measurement, 2,800 chorus entrances):** 32% of entrances build up (was 100%), 68% keep the energy or take it away; no style above 50% (afro-rave) and most between 18% and 45%; **0 entrances repeated at the next chorus and 0 beats announced the same way at every chorus** (was 83 to 93%); a crash or boom on every chorus in 2% of beats (25 of 1,120; was all of them); 64% of pre-choruses hold or dip. The audio render of 24 chorus entrances (6 styles, a small sample) shows the last bar is 1 dB or more louder than the bars before it in 21% of entrances (it was 42% in the same measurement before the change). Treat the audio numbers as a trend, not a proof.
- **Sound fit (`js/soundfit.js`, new): a hard list per genre.** Before, a genre's taste only made a wrong sound unlikely (a soft multiplier), so a kalimba could still be an R&B pluck and a violin a gqom lead. Now `SOUND_FIT` lists, per genre and per part (bass, keys, pad, pluck, lead, log drum), the instruments a producer in that genre would reach for. `SOUND_FIT_STYLE` widens or narrows it for a style (highlife and afro-rave add trumpet and trombone; private-school amapiano adds a played bass and strings; gqom drops flute, sax, strings and nylon guitar; trap-soul drops the upright bass; and so on). The producer chooses only from the list (`producerPick`), a variation that keeps the sound into another style or genre re-picks only the parts that no longer belong (`generatePattern`), and Beat Lab's Sound panel marks the instruments that are not usual for the genre ("(not usual here)"). Parts you pick by hand are never changed.
- **Transition sounds per genre (`FX_FIT`, `FX_FIT_STYLE`).** The crash, the boom (impact) and the reversed cymbal are switched on or off per genre and style: Afrobeats, R&B and Afro-Lust use none of the three, except the styles that are club music (afro-rave all three; street pop and afro-swing the boom and the swell; trap-soul the boom and the swell; pop and alt R&B the swell); amapiano the boom and the swell; afro house all three (deep house crash and swell, gqom the boom only); trap the boom and the swell (no crash cymbal; drill the boom only). The filter sweep is not a sound and is always allowed. The spice lift that sets a swell is gated the same way, and a beat in a genre without it can no longer roll "reverse swell" as its favourite.
- **Drums.** Every drum recording already came from the genre's own folder (`samples/<genre>/`); this is now tested: all 9 types, the second percussion and the second bell, and what the engine loads, over 1,904 beats. I did not remove any drum recording: I cannot hear them, and by name they are all machines and hand percussion that belong to their genre's folder. If you hear one that does not belong, tell me its genre, type and number and it is one line to drop.
- **Nothing is synthesised.** I checked every tonal part and effect: all are recordings; the only oscillator in the app's beat engine is the slow LFO that moves a filter.
- **Tests:**
  - New `tests/soundfit.test.js` (22 checks, Node): every instrument in the table is a real folder, no duplicates, the rules a producer would insist on (gqom has no flute, sax, strings or nylon guitar; trap has no sax, trumpet or flute pluck; trumpet and trombone only in highlife and afro-rave; the Afro-Lust pluck is only the nylon-guitar lick), style add and drop, and the transition flags.
  - New `tests/e2e/entrances.js` (18 checks, real Chromium, `N=` beats per style). Part A: 1,904 beats through every route (new beat, a variation into another style, a variation into another genre, parts kept) have every tonal part on its list, every drum from its own folder, second percussion and bell different from the first and real, and the engine loads only that folder. Part B: the entrance statistics above as limits, the pre-chorus bar plays the level the plan chose, whole songs are identical on a second read, and a draft with no spice still gets entrances.
  - Run again after the change: all 26 unit test files, `tests/e2e/genrefit.js` (62 checks) and `tests/e2e/kit.js` (see below).
  - `tests/e2e/kit.js` check E ("downloading the same beat twice gives the same length") widened from 0.05% to 0.2%: the unchanged v2.27.2 shows the same flake on a rerun (1,800 bytes of 3.38 MB is 0.053%), because where the silent tail is trimmed moves a little between renders. Nothing else in that test changed.
- **Files:** changed `js/producer.js`, `js/beatgen.js`, `js/spice.js`, `js/beatlab.js`, `index.html`, `tests/e2e/kit.js`, `README.md`, `sw.js`; new `js/soundfit.js`, `js/entrances.js`, `tests/soundfit.test.js`, `tests/e2e/entrances.js`.
- **Globals** (no name clashes: each was searched for across `js/`):
  - `js/soundfit.js`: `SOUND_FIT`, `SOUND_FIT_STYLE`, `FX_FIT`, `FX_FIT_STYLE`, `SOUND_FIT_ROLES`, `soundFitList`, `soundFits`, `fxFits`, `soundMisfits`.
  - `js/entrances.js`: `ENTRANCE_RISES`, `ENTRANCE_NAMES`, `ENTRANCE_LAND_NAMES`, `ENTRANCE_LEAD`, `ENTRANCE_LAND`, `ENTRANCE_SHAPE`, `ENTRANCE_HABIT`, `entranceWeights`, `entranceFeasible`, `_entrancePlans`, `entranceSignature`, `entrancePlan`, `entranceAt`, `entranceBar`, `entranceLanding`, `entranceShape`, `entranceLine`.
  - `js/beatgen.js`: `SOUND_ROLES_ALL`. `songBarView` now asks `entranceAt`, `entranceBar`, `entranceLanding`, `entranceShape`; `spiceApply` receives `entry` in its bar object and `spiceLiftBar` leaves chorus entries to it.
  - Script order in `index.html`: `soundfit.js` before `producer.js`; `entrances.js` after `spice.js`.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** the entrances are never stored in a beat (the old ones were a rule), so **a saved draft plays the same notes with new chorus entrances** and no crash or boom in genres that do not use them. Its instruments are not touched. A Re-spice still works; the spice's "lift" is now its favourite way in, described as such.
- **Honest limits:**
  - **I cannot hear.** The allowed-sounds table and the genre menus are my judgement from how each genre is produced, counted and enforced by tests; whether they sound right is yours to judge. The table is one file: change a name in `js/soundfit.js` and it is law. The ones I am least sure of: no crash cymbal in amapiano and trap; the boom in amapiano; deep house without a boom; violin and cello pads in Afrobeats and Afro house; trumpet as a lead only in highlife, afro-rave and private-school amapiano.
  - The audio comparison is 24 entrances in 6 styles, a small sample; the symbolic numbers (2,800 entrances) are the solid ones.
  - Fewer sounds per genre means more repeats of the allowed ones: the shortest lists are the log drum (two stand-ins, marimba and balafon, as before), gqom's bass (two 808s) and a few pad lists (two). Every other part has three or more.
  - Not tested on a real phone.


## v2.29.0 (Studio's melody and Autopilot's missing-instrument check now think like a producer, and use only the genre's own sounds)

You asked me to look at how Studio adds melodies, and at how Autopilot decides whether to add missing instruments in the last stage: make sure what gets added sounds like the genre, and is not "code-made beats", a producer's brain, not a machine doing work. I read both, measured them, and found you were right about both.

- **What I found: Studio's melody (`js/melody.js`).**
  - The instruments were hard-coded: a fixed trumpet-first palette plus a fixed list of "guests" per style. The trumpet answered you in every Afrobeats beat, although the genre lists from v2.28.0 do not allow a trumpet in afropop (only highlife and afro-rave).
  - Afro-Lust had no entry at all, so it fell back to a generic set, trumpet first.
  - The guest lists were written by hand, separately from the sound lists used everywhere else, so nothing stopped them drifting apart.
  - If the beat's own instruments could not be played, the notes were played by the trumpet whatever the genre.
- **What I found: Autopilot's missing-instrument check (`js/fill.js`).**
  - **Autopilot never added anything.** The step was switched off in Autopilot; only the checkbox in the mix stage ran it.
  - When it did run, it was a fixed machine: one instrument per genre, three genres only, one fixed pattern, the same figure in every bar, a fixed four-chord loop when it could not read the chords, and all the keys layers (piano, strings, pad, guitar) at once. It never looked at the sound lists.
- **What changed: Studio's melody.**
  - **The genre decides who may play.** Answers come from the genre's lead list, small fills from its pluck list, the chime on a landing note from the bright ones among those plucks, the long soft notes from its pad list (`fitPools`, from `js/soundfit.js`). Every guest is a sound the genre uses; nothing from outside it.
  - **Taste decides who plays.** The allowed instruments are ranked by the producer's taste (`producerScore`: the vibe, the mood of the key, the tempo, the style) with a weighted draw from the seed. The same take gives the same instruments; "Regenerate" brings others. The beat's own instruments are never doubled.
  - **The trumpet is not a default any more.** It answers only where the genre's lead list has it (highlife, afro-rave and private-school styles, and R&B and afro house in general), as one of the allowed voices. "Trumpet only" is still the trumpet, because that is your explicit choice.
  - **Afro-Lust has its own palette** (lead and keys answer, keys underneath). R&B, Afro-Lust and trap keep more room around the voice (`ROOM`: 0.8, 0.8, 0.75 of the line density), because they are vocal-forward and spare.
  - **Playing ranges** for piano, electric guitar, acoustic guitar and trombone (`REG`); any recording that is not one of the beat's four engine parts now plays from its own recording (`isRecorded`).
  - If the beat's own instruments cannot be played, a sound from the genre's lead list plays the lines softly (the trumpet only where the genre uses one), instead of the trumpet.
  - **The report says what was chosen and why, in words** (`whyText`), for example: "Afrobeats: the answers to your lines are played by the beat's own flute and saxophone, the small fills by kalimba ... The guests are all sounds Afrobeats uses for those jobs, picked for a chill feel. No trumpet: it is not an Afrobeats sound."
- **What changed: Autopilot's missing-instrument check (new `js/fillbrain.js`, `js/fill.js` rewritten around it).** It follows the order a producer thinks in:
  1. **What kind of beat is this?** The genre and style (from what the sensor heard and the tempo), not a guess.
  2. **What does that genre need?** `FILL_NEEDS`: the low end, the keys, a backbeat, the top percussion, the genre's signature lick.
  3. **What is really missing?** The check listens to the beat's own audio. A part counts as missing only if it is gone from at least 90% of the groove's bars; a part that comes and goes is an arrangement choice and is left alone; bars before the groove starts are never filled. A kick is added only when there is no kit at all (a kick cannot be told from a plucked bass in the audio, so it is never added on a guess). A beat made in Beat Lab is complete by design and is never touched.
  4. **The least that fixes it.** One keys part (never piano and strings and pad and guitar together), at most 4 additions, the biggest holes first, and each addition (and each thing left alone) has its reason.
  5. **The genre's own sounds and the genre's own notes.** Instruments come from the same producer brain and hard lists as Beat Lab (`soundfit.js`). The rhythms and notes come from Beat Lab's own arranger (bass riffs, chord comping, plucks, swing, phrase fills), in the beat's key, on the beat's real chords where they can be heard, and locked to the beat's real kick. Nothing is synthesised: instruments are recordings, drums are the genre's own samples.
  6. **Played into the beat.** Each part sits at a level set from the beat's own loudness, follows the beat's loud and quiet bars, and is placed where the beat's hits really fall (see the timing fix below).
- **Autopilot now runs it, but only when sure.** It acts only when the rhythm grid is confident (confidence 1.6 or more), the bar line is confident, there are at least 8 groove bars and the genre is clear (not guessed from the tempo). Otherwise the report says what it found and that it held back. It is off for beats from Beat Lab and in low-memory mode. A person ticking the box by hand always gets the verdict.
- **Bugs found by testing the new engine, and fixed before release:**
  - **Every tonal part it added (bass, keys, licks) was silent**, because each note's volume ramp started at zero and the player stopped at the first sample. Drum hits were fine. Now the report only claims parts that really made sound.
  - **Added hits landed about 22 ms late**: the grid is found from band energies that lag the hit itself. Measured on Beat Lab renders with a known bar line: 15 to 23 ms late with a full kit, 25 to 28 ms late on a drumless beat. Added hits are now placed 22 ms earlier, which leaves them within about 10 ms of the real attack in all seven cases measured. The genre's own swing is applied to the off-16ths. (I tried reading the lag from the beat's own hats and rejected it: their samples swell slowly, so it measured the sample, not the hit.)
  - **The same beat could get different additions twice**, because Beat Lab's "do not repeat the last beat" memory (`_spiceRecent`) leaked into the arrangement. It is set aside while the arrangement is made and put back exactly, so the same beat always gets the same additions, and Beat Lab itself is unchanged.
  - **Keys could start in an intro or pickup bar** before the groove. Now never.
- **Measured on 72 labelled Beat Lab renders** (every genre, with known parts removed): 40 additions, **0 wrong**; 12 of 12 complete beats left untouched; about 54% of the real holes found (it is cautious on purpose: a wrong addition is worse than a missed one); the grid gate holds back 11 of the 40 additions.
- **Tests:**
  - New `tests/fillbrain.test.js` (36 checks, Node): a complete beat gets nothing in every genre; Beat Lab beats are never touched; a drumless loop gets kick, backbeat and top percussion; amapiano gets no backbeat; a kick only when there is no kit; hats left alone where percussion covers the top; parts that come and go are left alone; bass; amapiano gets sub and log drum; bare harmony gets keys (and the lick); a pad or piano alone counts as harmony; trap leaves the room for the voice; the cap of 4; reasons on every addition; each Autopilot gate condition; the genre is read right; the same beat gives the same seed.
  - `tests/guests.test.js` rewritten for the new design (49 checks): all guests are recordings with a playing range; pools are exactly the genre's own lists for every genre and style; no trumpet in afropop or trap, trumpet in highlife and R&B; no sax in trap; never the beat's own instrument; the same seed gives the same guests; other seeds give other line-ups; no trumpet palette default in any genre; "Trumpet only" still the trumpet; the reasoning names the genre, the instruments and why there is no trumpet.
  - New `tests/e2e/fillgenre.js` (real Chromium, about 6 minutes, run it in the background): real Beat Lab beats of every genre with parts removed. Complete beats get nothing; every added instrument is on the genre's own list; what was added makes sound, stays under the beat, never lands before the groove, does not clip, leaves the beat as it was; the same beat gives the same additions twice, even after another beat was made in between; the report says what and why; Autopilot's gate holds back on noise; and all 168 Studio melody line-ups (every genre and style, 6 seeds each) are on the genre's lists with no default trumpet.
  - New `tests/e2e/fillpipe.js` (real Chromium, about a minute per genre): the whole Autopilot on a Beat Lab beat with its chords, bass and melody taken out and a rap vocal, like a person would upload them. The mix step runs the check on its own, the mix report says what it found (in the run I looked at, Autopilot held back and said so: the bar line was not certain on a drums-only beat), the gate closes again, no page errors.
  - Run again after the change: all 27 unit test files (all pass), and in a real browser `fillgenre.js` (87 checks), `fillpipe.js`, `genrefit.js` (62), `hear.js` (41), `producer.js` (12), `producer-auto.js` (6) and `nomelody.js` (22), all passing. I did not re-run `kit.js` or `entrances.js`: nothing in Beat Lab, the kit designer, the spice or the entrances changed in this version.
- **Files:** new `js/fillbrain.js`, `tests/fillbrain.test.js`, `tests/e2e/fillgenre.js`, `tests/e2e/fillpipe.js`; changed `js/fill.js`, `js/melody.js`, `js/automix-vl.js`, `js/autodecide.js`, `js/autopilot.js`, `index.html`, `tests/guests.test.js`, `README.md`, `sw.js`.
- **Globals** (searched across `js/`; no name clashes found):
  - `js/fillbrain.js`: `fillSeedOf`, `fillSeeded`, `FILL_PIPELINE_GENRE`, `fillTempoGap`, `fillGenreOf`, `fillStyleOf`, `FILL_NEEDS`, `FILL_PRIORITY`, `FILL_MAX_ADDS`, `FILL_TONAL`, `FILL_PART_NAME`, `fillVerdict`, `fillArrangement`, `fillPresence`, `fillTracksFor`, `fillRealChord`, `fillBarEvents`, `fillSoundMisfits`.
  - `VLFill` (in `js/fill.js`) now exports `{detectInstruments, fillMissing, fillMissingAsync, diagnose, prepare, engine}`; `fillMissingAsync` is new.
  - `VLMelody` adds `hasMelody()` (true while Studio has a melody on the project; Autopilot passes it to the fill so a second lick is not added). `VLMelody._internal` adds `fitPools`, `buildPlan`, `whyText`, `isRecorded`, `ROLES`, `ROOM`. `GUESTS` now holds only the neutral `universal` set (the genre lists replace the rest); `GUEST_IDS` is removed.
  - `window.VLState.autopilotFillGate` is new (set and cleared by `js/autopilot.js`). `autodecide` now returns `fillGate`.
  - Script order in `index.html`: `fillbrain.js` after `taste.js`.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. A new melody or a new Autopilot run uses the new rules; a melody already on a project keeps the instruments it was made with. Autopilot may now add a missing part where it used to add nothing; every addition is listed in the mix report with its reason, and the checkbox "Add missing instruments" turns it off.
- **Honest limits:**
  - **I cannot hear.** The lists, the rules and the levels are my judgement from how each genre is produced, counted and enforced by tests; whether the additions sound good is yours to judge. The rule that decides what is allowed is one file (`js/soundfit.js`); the rule that decides what is missing is `js/fillbrain.js`.
  - Nothing was tested on a real phone.
  - **It is cautious and misses things.** It finds about half of the real holes. A kick is never added from audio alone, a bass counts as missing only when there is no low end at all (a kick fills the low end), and hand percussion is never added on its own. A beat with a weak or odd rhythm is left alone, by design.
  - Results near a threshold can flip between two similar takes of the same beat (a drumless or hatless beat is the hardest case); the same file always gives the same answer.
  - The timing of added hits was measured on Beat Lab renders (within about 10 ms of the real attack); a real recording with a very loose or laid-back feel can be looser than that.
  - The analysis now runs on every Autopilot pass; on a long song it adds about 4 to 9 seconds per 90 seconds of audio.

## v2.29.1 (a quiet phone recording with hiss no longer comes out worse than it went in)

A real recording was sent in: made on a Tecno POP 20 in BandLab, imported, and the edit came out worse than the raw take (the voice sounded unsettled, hissy). I ran that exact file through the real Autopilot and measured every stage of the vocal. Two faults were real and are fixed; the rest of the leads from the other AI's analysis could not be reproduced (see below).

- **What was wrong (measured on the recording: mono, about -36 dBFS, hiss at about -64 dBFS, a low male voice around 118 Hz):**
  1. **The cleaner called the hiss "already clean" and skipped it.** `js/prep.js` skipped noise removal whenever the noise floor was below -55 dBFS. But the recording was simply quiet, so a hiss at -64 dBFS still sat only about 30 dB under the voice. Later stages lift the voice and the hiss together, so the number that matters is the gap under the singing, not the floor on its own. The take-check screen even tells the person "Autopilot's cleaner will reduce it" for exactly this case.
  2. **The compressors then lifted the hiss by about 29 dB while the singing rose about 17 dB.** The two compressors use thresholds set from a quiet take's own level and Web Audio's automatic make-up gain, so everything that is not singing comes up by the whole make-up and the loud words come down. The gap between the singing and the hiss between phrases went from about 25 dB to about 12 dB (measured as the loudest 30% of 50 ms blocks against the quietest 20%), which is what you hear as hiss breathing between lines.
- **The fix:**
  - **`js/prep.js`:** "already clean" now means quiet **and** far under the singing. The Autopilot clean step passes `cleanGapDb: 38` (a take is left alone only if its floor is under -55 dBFS **and** the singing is at least 38 dB over it). The skip reason now says how far under the singing the noise is. A caller that does not pass the new option behaves exactly as before.
  - **`js/mixbrain.js` `noiseGuard()` (pure decision, tested without a browser) and `js/automix-vl.js` step 2a:** after the compressors and the warmth step, the mix step reads the gap again (`takeGap`: the 90th percentile of the 46 ms levels against the mean of the quietest tenth, digital silence ignored). If the compressors took 3 dB or more of the gap and it is now below what the song needs (26 dB for a sparse beat, 21 dB for a full one), it (1) **compresses less**: raises both compressor thresholds (about 1 dB of threshold wins back about 0.6 dB of gap, measured; capped at 9 dB), re-renders, and keeps the new render only if it won back more than 1.5 dB; (2) for what is still short, **turns the pauses down** with the existing slow gate (`VLFx.P.gate`: opens for anything more than about 6 dB over the hiss, lets go over 300 to 700 ms in time with the beat, never more than 10 dB). A clean take triggers nothing, and the report says what it heard and what it did, in numbers.
- **Measured on the real recording after the fix:** the singing-to-hiss gap after the compressors went from about 12.6 dB to about 17.8 dB (same measure as above; the raw take was 29 dB, so the compressors still cost some, as compression always does). The singing level did not change. The clean step now acts on it (the quiet parts come down about 5 dB).
- **Leads from the other AI's analysis, checked against what Voxloop really did:**
  - **Hard or fast pitch correction causing warble / octave errors: not reproduced.** The tuned vocal was compared frame by frame with the raw one (YIN pitch tracker): median shift under half a semitone, about 3% of frames moved by more than a semitone, none by an octave.
  - **Octave-up pitch-shifted harmony ("Resonance" ghost harmony): present but small.** It sat about 21 dB under the voice and is filtered to above 500 Hz, so it adds shimmer and cannot make the vocal read as one or two octaves higher. A pitch of D4 to C#5 in the first seconds of a finished song is more likely the beat or a Studio melody than the vocal; this could not be checked without that exact song.
  - **The vocal buried at the drop (the beat gets about 15 dB louder after a quiet intro): not reproduced.** On a test beat that jumps 28 dB after its intro, the vocal rode up 8 dB (the rider is capped at ±7 dB per move) and ended up level with the beat at the drop, not under it.
  - **Mono output:** the recording itself was mono, and the finished mix is a stereo file (the beat is stereo); how wide the voice sits inside it was not checked, so this one could not be fixed or disproved without the output file.
  - **Vocal 1 to 2 semitones high against the beat's key, and nothing above 16 kHz:** the 16 kHz limit is in the BandLab/phone file itself (AAC low-pass); the key could not be checked because the beat was not available.
- **Tests:**
  - New `tests/noiseguard.test.js` (15 checks, Node): the old rule skips a -64 dBFS hiss and the new one cleans it; a take that really is clean (-88 dBFS) is still left alone and the reason names the gap; the singing keeps its level through the cleaner; the guard acts on the real case (33 dB before, 19 after), leaves a clean take, a 2 dB loss and a wide-enough gap alone, asks for less on a full beat, is capped, and does nothing without a reading.
  - New `tests/e2e/noisypipe.js` (real Chromium, about 2 minutes, run in the background): a synthetic phone-like take (singing about -32 dBFS, hiss -50 dBFS) and a really clean one (-88 dBFS) through the whole Autopilot. The noisy take gets the guard line, the compressors are eased, and the singing ends 26 dB over the hiss; the clean take gets no guard line.
  - All 28 unit test files pass. In a real browser, the Autopilot end-to-end scripts were run again (results in the release notes).
- **Files:** new `tests/noiseguard.test.js`, `tests/e2e/noisypipe.js`; changed `js/prep.js`, `js/mixbrain.js`, `js/automix-vl.js`.
- **Globals:** `VLMixBrain.noiseGuard` is new. `takeGap` and `bufferFromChannels` are new helpers inside `js/automix-vl.js` (not global). No other names added.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. A quiet or hissy take now gets its hiss cleaned and a lighter compression where the compressors would have brought the hiss up; a clean take is processed exactly as before.
- **Honest limits:**
  - **I cannot hear.** The numbers show the hiss gap closing; whether the finished song now sounds calm is yours to judge. The original song, its beat and its output file were not available, so a lead that depends on them could not be checked.
  - The gap after the compressors is still smaller than in the raw take (about 18 dB against 29 dB on the real file). Compressing a take narrows the space between the singing and everything else; the guard stops it from getting worse than the song needs, not from changing at all.
  - The gate for what is left does little on a take with only short pauses (this recording has pauses of 0.3 to 1 s); most of the gain on that take comes from compressing less.
  - Only one real phone recording was measured; the end-to-end test uses a synthetic one.
  - The new step adds one extra compressor render (about 2 to 4 seconds) only when the guard acts.

## v2.29.2 (a phone take with steady hiss on the top is now seen, turned down, and not boosted back)

The real beat (`Lavida-Loca-Beat`) and the real chorus vocal (`Chorus`, a BandLab export from a Tecno POP 20) were sent in, with the report that the edit sounded worse than the raw take and that raising the volume in BandLab made a similar, milder, version of the problem. I ran those two files through the real Autopilot in a browser and measured every stage.

- **A correction to the v2.29.1 notes:** they say the recording analysed then was "the recording from the song edit". It was not. It was an older file (`Tempo114`, from Nov 15) and the beat used with it was one of Beat Lab's own. v2.29.1 fixed a real fault on that file (hiss under quiet takes), but it did not touch what is wrong in this song.
- **What the volume test showed:** Voxloop matches levels itself, so raising the vocal's volume before importing changes nothing: the finished mix with +8 dB on the input is the same as without it (every band within 0.1 dB, measured on the previous build and on this one). In BandLab the fader does change the balance, so whatever is wrong with the take gets louder against the beat. That matches what was heard there.
- **What is wrong with the take (measured):** the vocal has a steady, noise-like band at 8 to 14 kHz (strongest near 10 kHz) that is there only while the singer sings. Between the phrases the file is digital silence, so something upstream (the phone's or the app's noise suppression) gates it. Measured as the 8-14 kHz energy against the 0.3-3 kHz body, per 50 ms frame, taking the quiet quarter of the louder frames: **-19.9 dB on this chorus, -21.6 dB on the older Nov-15 take**, against **about -37 dB for the repo's formant-model test voice and about -54 dB for the plain synthetic one**. A band that stays that loud on the quiet notes is not "s" sounds; it is on every note. The beat is very dark, so this band dominates the top of the mix (10-16 kHz in the mix was about 15 dB above what the beat has on its own there).
- **Why Voxloop did not see it, and made it worse:**
  1. **No measure could see it.** The gap-based measures (cleaner, noise guard) read the silence between the phrases; `measureTop` stops at 9 kHz and read this take as "smooth"; `planEq` averages every band from 8 kHz up together with the 16 kHz one, which dilutes it, never cuts the top shelf, and then added +0.9 dB of "air" on top.
  2. **The cleaner called the take "already clean (noise floor -240 dBFS, 211 dB under the singing)".** Exact zeros between the phrases counted as a floor of -240 dBFS. (This also made the report say something false.)
  3. **The tone guard could lift the top back** with a shelf at 5.6 kHz, which runs on through 8-14 kHz.
  4. **The compressors lift the hiss as much as the voice** (about +12 dB in the 8-14 kHz band on this take), so it ends up as loud in the mix as the voice is.
- **The fix:**
  - **`js/studio.js` `sizzleReading()` / `calmSizzle()` (new, in the vocal polish):** it measures the quiet quarter of the singing frames (8-14 kHz against 0.3-3 kHz, digital silence ignored). If it reads -27 dB or higher, it turns the top down with two high shelves at 8 kHz, aiming for -30 dB, by at most 12 dB in total (the filter lowers the reading by about 0.75 dB per dB of cut). The body of the voice is not touched (0.0 dB on the test take) and 3-5 kHz moves by about 1 dB. It runs after the auto-EQ, and when it will act the EQ's "air" boost is set to 0 so the two do not fight. Off with `sizzle: false`.
  - **The report says it in plain words:** "The very top of this take hisses the whole time you sing: ... Turned everything above about 8 kHz down by X dB, and did not add 'air' on top of it." If the take is so hissy that the cap is not enough, it adds that some hiss is left and what helps (a little further from the phone, noise suppression off). A take that does not need it gets "Checked the top end for steady hiss while singing: none."
  - **`js/prep.js`:** frames below -100 dBFS (digital silence) no longer count as noise. If a tenth or more of the file is digital silence, the cleaner now says "the pauses in this file are digital silence (it was exported from a timeline), so there is no room noise in it to measure or remove" instead of "already clean". It still does not denoise such a file, because there is no noise sample to learn from and the quietest sounding frames are soft singing.
  - **`js/automix-vl.js` + `restoreTop` (`js/studio.js`):** when the hiss was turned down, the tone guard lifts with a broad bell around 5 kHz (`bell: true`), at most 1.5 dB, so nothing is raised above about 9 kHz again.
- **Measured on the real files (before and after, same Autopilot, same settings):**
  - The vocal's reading after the vocal polish: -19.3 dB before, **-28.4 dB** after (an average voice would be far lower; this is a partial fix on purpose). It stays at -28.3 dB through the compressors and the level match.
  - The finished mix: 10-12.5 kHz **-5.3 dB**, 12.5-16 kHz **-5.6 dB**, 8-10 kHz -2.1 dB, 6-8 kHz -0.7 dB; 100 Hz - 6 kHz within +0.4 dB (nothing else moved). Mix peak 0.87, loudness unchanged to 0.1 dB.
  - With +8 dB on the input, the new build gives the same mix to within 0.1 dB in every band.
- **Tests:**
  - New `tests/sizzle.test.js` (26 checks, Node): a clean voice, a bright-source voice and a voice with "s" bursts on 12% of the frames all read far under the trigger and are left alone; a hissy take reads like the real ones and gets the cut; the body of the voice is untouched; a milder take gets a smaller cut; `analyzeOnly`; silence and a low sample rate; the report wording; no "air" added; the bell does not lift above 12.5 kHz as the shelf does; the cleaner's digital-silence message and that a short run of zeros (a fade-in) or a real noise floor is still handled as before.
  - New `tests/e2e/sizzlepipe.js` (real Chromium, about 2 minutes, run in the background): a hissy synthetic take (steady 8-14 kHz noise only inside the phrases, silence between) and a clean one through the whole Autopilot: the hissy take is seen, reported in words, and reads -28 dB after the polish; the clean one gets no line and no cut.
  - `tests/e2e/noisypipe.js` (from v2.29.1) was changed, not just rerun: its synthetic take has white hiss (-50 dBFS) in the pauses too, so the new top-end step now turns part of that hiss down before the compressors. The gap after the compressors is 24.3 dB (21 dB on the previous build), so the noise guard has nothing to do and stays quiet, where before it acted and ended at 26 dB. The test now accepts a quiet guard only if the gap after the compressors is already 23 dB or more, and still requires 18 dB at the end.
  - Previous tests: all 29 unit test files pass. The Autopilot end-to-end scripts (`run.js rap_inSync`, `producer-auto.js`, `fillpipe.js afrobeats`, `nomelody.js`, `producer.js`, `noisypipe.js`) were run again in a real browser and pass.
- **Files:** new `tests/sizzle.test.js`, `tests/e2e/sizzlepipe.js`; changed `js/studio.js`, `js/prep.js`, `js/automix-vl.js`, `tests/e2e/noisypipe.js`.
- **Globals:** `VLStudio.engine.calmSizzle` and `VLStudio.engine.sizzleReading` are new. No other names added.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. A take with steady hiss on the top now gets it turned down, and the report says so; a clean take is processed exactly as before (the reading is far under the trigger, so nothing runs).
- **Honest limits:**
  - **I cannot hear.** The sizzle is the largest measurable fault in these two files and a likely reason for the harsh, restless sound, but it is not proven to be the whole of it. The vocal file is 122 s with three phrases; only that part was measured.
  - **The trigger and the cut were tuned on two real phone takes (-19.9 and -21.6 dB) and two synthetic voices.** No real clean voice was measured, so how close real clean (or very bright) voices come to the -27 dB trigger is not checked. If a clean take ever gets this line, please send it.
  - **It is a high-shelf cut, not a hiss remover.** A voice's own air above 8 kHz goes down with the hiss; the take sounds darker on top. On the real chorus the reading ends at -28 dB, not at a clean voice's level, to avoid a dull voice.
  - **Another candidate was not changed:** the tuner moved about 30% of the frames by more than 50 cents (2% by more than 100) on this chorus. No octave errors were found, but whether the correction itself sounds stair-stepped or robotic can only be judged by listening.
  - A file with digital silence between the phrases still gets no denoising; that is what the report now says.

## v2.29.3 (key detection: honest about doubt, names the other key, and checks the beat in sections)

You asked to make sure the key detection is good. I audited it on a real beat (your `Lavida Loca` file) and on generated songs whose key is known, then changed what could be shown to be wrong.

- **What I found.**
  - **The seven notes of the key were already right every time on clean test songs** (36 of 36, in all 12 keys, recordings 35 cents flat to 30 cents sharp). The weak parts were elsewhere.
  - **Overconfidence.** On your beat the engine said B major with "tonic confidence 100%", while the notes themselves were far from clear (set confidence 41%). The "100%" came from where the file starts, and it also switched off the melody second opinion (`refineKey`), which only works when the beat's reading is unsure.
  - **Two neighbouring keys.** Your beat plays both E and F (each about 14% of the frames), which belong to B major and F# major. Read in 12-second windows, it is B for the first ~36 s, F# for ~36-72 s, then B again. A single reading cannot show that, and no note was left alone for it.
  - **Modal readings were hidden.** When the best reading was modal (mixolydian, dorian), the result was shown as the relative major, and the plain major or minor of the same notes was never named. In the generated songs with a 4-bar intro on other chords, the real home note was named in only 8 of 12.
- **What changed (`js/musictheory.js`, only additions).**
  - **Section reading.** The music is also read in windows of about 12 s (`sections`, `sectionAgreement`, `keyChanges`).
  - **Neighbour keys (`nearSet`).** When a key one note away (B vs F#, G vs D, ...) fits nearly as well AND both notes that separate them really sound (above the leakage level) or the windows split between them, it is named in `alsoFits` (`nearSet: true`, `differsBy: ["E","F"]`). The note only the neighbour has goes into `alsoAllow`, so the tuner leaves it alone, and the confidence is capped at 50%.
  - **Modal top reading.** The plain major and the relative minor of the same seven notes are now named as "also fits".
  - **Honest confidence.** `tonicConfidence` is capped at 0.5 when the keys are split, and at 0.6 when the home note could be the major or its relative minor. This also lets the melody second opinion work on such beats.
- **Where it shows.**
  - The key card says "not certain: plays both E and F" and the "Also fits" row explains the two keys.
  - The Autopilot report gets a "Key not certain" line and a "Listening in windows of about 12 s ..." line.
  - The FX Brain treats such a key as ambiguous, so a vocal that clearly fits another key better is allowed to correct it (the existing rule, now reachable).
- **Measured (generated songs with a known key, `tests/synth-song.js`):**

  | Test | Before | After |
  |---|---|---|
  | Single key, 36 songs: seven notes / exact home note | 36/36, 36/36 | 36/36, 36/36 (no false "split" alarms) |
  | 4-bar intro on other chords, 12 songs: seven notes | 12/12 | 12/12 |
  | Same 12 songs: home note named (as the key or in "also fits") | 8/12 | 12/12 |
  | Verse/chorus a fifth or fourth up, 12 songs: reported as split between two keys | 0/12 | 12/12 |
  | Your beat: tonic confidence | 100% | 50%, "also fits G# minor or F# major", E and F both left alone |

- **Tried and removed.** A "where the music first settles into the key" check and a loop-start finder changed none of the results on any test, so they are not in the build.
- **Tests:** new `tests/keyhard.test.js` (13 checks: clean songs in 12 keys with detuned recordings, an intro on other chords, a lift to a neighbouring key, the sections output, silence). All 30 unit test files pass. The Autopilot end-to-end scripts (`run.js rap_inSync`, `producer-auto.js`, `fillpipe.js afrobeats`, `nomelody.js`, `producer.js`, `noisypipe.js`, `sizzlepipe.js`) were run again in a real browser.
- **Files:** changed `js/musictheory.js`, `js/keyfits.js`, `js/fxbrain.js`, `js/autopilot.js`, `js/script.js`; new `tests/synth-song.js`, `tests/keyhard.test.js`.
- **Globals:** none added.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. A key you set yourself or got from the Beat Lab is still exact and never second-guessed. A beat whose key is clear shows what it showed before. A beat that plays two neighbouring keys now says so and shows a lower confidence.
- **Honest limits:**
  - **I cannot hear, and I do not know what key your beat is really in.** The measurements say it plays both B-major and F#-major notes; they cannot say which one you meant. Please check by ear: play the beat with a keyboard or tuner app, and in Studio use "Use <key>" under the key card when you know it. A key you set that way is used exactly.
  - **The generated songs are cleaner than real recordings.** The thresholds for "both notes really sound" were set between the clean songs (never above 7%) and your beat (14%), so they have one real example on the "split" side. If a clear beat ever gets the "not certain" line, please send it.
  - **The tuner still moves about the same number of notes on your vocal** (219 tuned and 1 left alone, against 220 before; 197 notes on lines that clashed with the key). Most of your vocal does not sit in the B or the F# notes at all (only about half of its notes fit either set, a little above what notes picked at random would give), so the key label is not the main reason for those corrections. Whether the singing is off key, or the beat's key is something else, I cannot tell without listening.
  - **Not done:** a per-section key for the tuner (using the 36-72 s F# reading for the phrases that fall there). The data is now in `sections`, but whether that sounds better needs ears.


## v2.30.0 (Afrobeats, round 1: the sound measured against four real tracks)

You said the beats sound nothing like the genres they claim to be, and the Afrobeats most of all. You sent four real Afrobeats tracks; I measured them (tempo, rhythm grid, loudness, spectrum, stereo width, the timing of the 16th notes) and measured the Voxloop beats the same way. This round changes Afrobeats only, and only the things the measurement showed. The other genres were not touched.

- **What the four real tracks have that ours did not.**
  - **A dark, heavy balance.** The bass and sub carry about 75% of the energy; the top end (10-16 kHz) is 25-30 dB under the bass. Ours had the keys, pad, plucks and lead far too loud, a centre of gravity near 700 Hz (the real tracks: about 185 Hz) and a top end only 10-16 dB under the bass.
  - **A sparse hi-hat and shaker layer.** 4-7 hits a bar, on the 3-3-2 count. Ours played a steady stream of 9-12.
  - **Straight timing.** The 16th notes sit within about 12 ms of the grid. Ours were pushed late by a swing (about 18 ms more on the off-beat 16ths).
  - **Density.** The real tracks have a crest factor (peak over average) of 11-14 dB. Ours had 17-21 dB, so they sounded thin and quiet next to them.
  - **Width.** Side-to-middle ratio of -5 to -12 dB. Ours: -19 to -24 dB.
  - **Not a gap:** tempo, the kick patterns and the loop tightness were fine, so none of those were changed.
- **What changed.**
  - **Sparse hats and shaker (`js/templates.js`, `js/templates-afro.js`).** Smooth and Afropop: closed hat, open hat and shaker play the 3-3-2 steps (0, 3, 6, 8, 11, 14), with only quiet ghosts (chance 0.2-0.3) between. Their accents follow the same count and the timing jitter is smaller.
  - **Straight timing.** Swing on Smooth and Afropop 0.13 / 0.10 to 0.03; Afrofusion and Afro R&B 0.20 / 0.18 to 0.07; Afroswing and Street Pop 0.10 to 0.05. Each style has a `swingCap` that the per-beat spice (`js/spice.js`) cannot go over, and the "lazy" spice is much rarer on Smooth.
  - **Sub bass (`js/producer.js`, `js/templates-afro.js`).** The producer preferred a played electric bass for Afrobeats; its harmonics sit at 150-1000 Hz, where the real tracks have almost nothing. Afrobeats now prefers the 808 basses (Highlife keeps its bass guitar).
  - **Balance (`js/templates.js`).** Bass +1.5 dB over the kick (was -1); keys -11 (was -6), pad -17 (-12), pluck -14 (-8), lead -12 (-7); hat -24 (-15), open hat -25 (-16), shaker -23 (-14), bell -24 (-15), congas -17 (-10), clap -12 (-9), rim -16 (-13). The numbers matter because both the live auto-mix and the Mix Doctor measure each track against the kick: a track that is high-pitched has to have a low number to be low in the mix. The starting `mix` levels were set to match, and `tests/mix-baseline.json` has the new Afrobeats levels (only that entry).
  - **Darker.** The sections of an Afrobeats song now close the keys, pad, plucks and lead with a lower low-pass in all sections, the chorus included (`js/genrefeel.js`; it was "bright and open all through"). The drum designer leans the hats, shaker and bell a little darker (`js/kitdesign.js`).
  - **Wider (`js/engine.js`).** New `SideBoost` stage on the harmony bus and on the hat, shaker and congas: it adds extra "side" above 220 Hz / 500 Hz and leaves the middle and the low end exactly where they were. The snare and the rim get a send into the shared reverb. Set by `fx.width`, `fx.percWidth`, `fx.snareVerb`, `fx.rimVerb` (Afrobeats only).
  - **Denser (`js/engine.js`).** A soft clipper behind the master compressor (`fx.glue.clip`) rounds the loudest peaks (kick and snare transients), plus a harder drum-bus compressor and drive. The Mix Doctor and the live auto-mix then bring the peak back to -6 dBFS, so the beat comes out denser and louder at the same headroom. Without a `clip` value the stage has no curve and passes the signal through, so the other genres are unchanged.
  - **Mix Doctor (`js/mixdoctor.js`).** The low-end rule that lowers the bass when more than 60% of the energy is under 150 Hz is 84% for Afrobeats (it was already 68% for Trap); otherwise it would have undone the heavier bass.
- **Measured: 12 beats from the final code (Smooth, Afropop, Afroswing, 4 each) against the 4 real tracks and 7 beats from the old build.**

  | | Old build (7) | New build (12) | Real tracks (4) |
  |---|---|---|---|
  | Loudness at the same -6 dBFS peak, LUFS | -22.9 | -18.7 | -11.8 (finished masters) |
  | Crest factor (peak over average), dB | 19.3 | 13.5 | 12.6 |
  | Centre of gravity, Hz | 686 | 285 | 184 |
  | Sub / bass share of the energy, dB under total | -6.0 / -6.2 | -4.5 / -4.6 | -4.4 / -4.1 |
  | 10-16 kHz share, dB under total | -18.8 | -28.8 | -30.4 |
  | Side to middle, dB | -20.7 | -14.5 | -8.9 (the three stereo ones) |
  | Off-beat 16th later than the beat, ms | 18.3 | 3.7 | 2.9 |
  | Hat/shaker-band hits per bar | 9.9 | 8.1 | 6.1 |

- **Tests.** New `tests/afrosound.test.js` (33 checks, Node): the loud hat and shaker steps are only on the 3-3-2 count and 4-7 a bar, nothing louder than a ghost between, swing and caps are small, the producer prefers 808 basses (Highlife keeps its bass guitar), the balance numbers, and the other genres have no width or density settings. All 31 unit test files pass. The Autopilot end-to-end scripts (`run.js rap_inSync`, `producer-auto.js`, `fillpipe.js afrobeats`, `nomelody.js`, `producer.js`, `noisypipe.js`, `sizzlepipe.js`) pass in a real browser. `tests/kitdesign.test.js` caught my first, too dark hat range (a drum 4.1 dB lighter than the recording; the limit is 4), so the range was made smaller.
- **Files:** changed `js/templates.js`, `js/templates-afro.js`, `js/genrefeel.js`, `js/engine.js`, `js/producer.js`, `js/spice.js`, `js/kitdesign.js`, `js/mixdoctor.js`, `tests/mix-baseline.json`; new `tests/afrosound.test.js`.
- **Globals:** none added (`SideBoost` is a class inside `js/engine.js`).
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. Every new Afrobeats beat, and every saved Afrobeats beat that is rendered again, gets the new sound. Other genres render as before.
- **Honest limits:**
  - **I cannot hear.** All of this is measured, not listened to. Whether the new beats sound like Afrobeats to you is the real test, and it is yours to make. Compare the before/after files by ear first.
  - **Four tracks are not the genre.** Two of them are finished songs with vocals (their mid range includes the voice) and one is a mono file, so the width figure comes from three tracks. The targets are the average of four examples, not a rule.
  - **The width target was not reached** (-14.5 dB against -8.9). The real tracks have loud, wide guitars, keys and pads; ours sit 12 dB under the drums, so widening them cannot move the whole mix much. Making them louder would bring the mid range back, which is what this round took out.
  - **Loudness.** A Beat Lab export still leaves 6 dB of headroom for singing over it (peak -6 dBFS), so the beat is about 7 dB under a finished master even now. Both this and the Studio finish are by design; the density (crest factor) is what changed.
  - **The same seed no longer gives the same beat twice** in my test renders (sounds are picked at random), so single beats vary a lot (a beat measured -14 LUFS in one render and -20 in another). The table is an average of 12.
  - **Only the three default styles were measured.** Highlife, Afrorave, Afrofusion and Afro R&B got the shared changes (balance, darker sections, width, density, the swing cap) but their own patterns were not changed and they were not measured one by one.
  - **`tests/mixdrift.js` (browser, not one of the 31 unit files) fails on other genres, and did before this round.** Its stored bass levels for Amapiano, Afro House and Trap are 4-6 dB off in every run, with the old build too (I ran it on a copy of the old code to check). I did not touch those baselines; only the Afrobeats entry was updated, and Afrobeats passes.
  - **Not done in this round:** real chord and melody voicing, vocal-style hooks, the other genres, and skipping the Upload step when the finished mix comes from Studio.

## v2.31.0 (Afrobeats, round 2: what the first round's own beats were missing)

After round 1 you said it was "not yet there", asked me to analyse the beats I had made myself, and said the Afropop and the Afroswing I sent were the same. I measured my own three beats against the four real tracks again, and also took the generator apart (which tracks play, which recordings are picked, what each style changes).

- **What was wrong with the beats I gave you.**
  - **The percussion layer was missing.** The generator keeps at most 8-9 tracks at once and drops the least important first, using one fixed order that ranks the hats, shaker, clap and pluck above the congas, rim, log drum, bell and open hat. In a measured batch the **rim played in 2-4% of the song, the open hat in 0-9%, the bell in 2-14%, the log drum in 1-4% and the lead in 0-4%**; the congas in 33-44%. The real tracks are built on that layer (the 3-3-2 count on congas, rim and bells: 5-9 hits a bar in the mid range; ours had 4.7-5.3). This was already so before round 1; round 1 did not look at it.
  - **Afropop and Afroswing were the same sound.** All Afrobeats styles drew their drum recordings at random from the same five kicks, snares, hats..., and the producer's instrument taste (808 bass, keys, pad, plucks, lead) was the genre's. Only Smooth and Afropop had no taste of their own at all. They differed in notes and tempo, not in sound. In addition **Afroswing was still the old steady stream** of hats (8ths) and a 16th shaker: round 1 had changed only Smooth and Afropop.
  - **The low end was a narrow boom.** 50-80 Hz was 3-4 dB too strong, 100-160 Hz had a 5-6 dB hole, and 31-40 Hz was 6-11 dB short. The 808 rang almost without a break (on 73-75% of the time; the real tracks 37-78%, mean 53%).
  - **A V-shaped mix.** 1.6-6 kHz was 4-6 dB hotter than the real tracks, mostly the snare and the clap (which are the loudest thing in that range), and the music bed was thin below 400 Hz and bright above.
  - **Flat.** The loudness varied about 1.1 dB from second to second; the real tracks 2.2-3.2 dB.
  - **A 2-and-4 backbeat in every bar** (snare and clap on steps 4 and 12, 97-100% of the bars). In the four real tracks step 4 has no snare/clap-band hit in three of them. Not changed (see the limits).
- **What changed (Afrobeats only; the other genres are proven unchanged, see Tests).**
  - **The percussion stays (`js/templates.js`, `js/genrefeel.js`, `js/beatgen.js`, `js/spice.js`).** Afrobeats gets its own layer order (kick, snare, bass, chords, congas, rim, shaker, hat, clap, pad, pluck, lead, log drum, bell, open hat) and a cap of 10 tracks (12 in a chorus, 6 in a bridge, 5 in an intro or outro). New `layerPriority` on a template; a genre without one uses the old shared order. The sections ask for the congas and rim more often (verse: 0.9 and 0.8; chorus 1 and 0.85). Afropop's rim and congas are real patterns now (they were chances of 0.4-0.7). Measured over 6 beats per style: rim 86-91% of the song (was 2-4%), congas 89-93% (was 33-44%), lead about 40% (was 0-4%), log drum 18-20%. **Side effects:** the plucks fell from about 60% to 19-28% of the song (they rank below the pad), and the bell (0-4%) and open hat (2-11%) are still mostly cut.
  - **A taste of their own (`js/templates-afro.js`, `js/samplebank.js`, `js/producer.js`).** Each of the three default styles leans towards some of the five recordings of each drum (`kitPrefs`, weights 0-4, chosen from what the recordings measure: for instance Afroswing the 808 kicks, 808 hats and the low drums; Afropop the short kicks, crisp snare, bongos, maracas and brighter bells; Smooth round kicks, a warm shaker and a low agogo) and towards its own instruments (`STYLE_PREFS`: Smooth clean guitar and Rhodes with a sax; Afropop nylon guitar, kalimba and marimba with a flute; Afroswing boomy and punchy 808s, dark Rhodes, an mbira and a sax). A weight of 0 is never picked and the pick still never repeats the last beat's recording. The recordings are the five 80s/90s drum machines of the Afrobeats bank in every style; no new recordings were made.
  - **Afroswing's hats and shaker** play the 3-3-2 count like the others (4-7 loud hits a bar, quiet ghosts between, its roll on steps 7 and 15 kept) and its timing is straight (the same `sparseHats` accents).
  - **The bass has gaps (`js/templates.js`, `js/templates-afro.js`).** It rings up to 3 steps (4; Afroswing 6). The kick is pitched lower (0.80-0.94 of the recording, for the sub at 31-45 Hz), rings shorter (0.40-0.85), and has more drive and body (`js/kitdesign.js`).
  - **A tone for the music bed (`js/engine.js`, `js/genrefeel.js`).** Two filters on the harmony bus (keys, guitar, pad, plucks, lead, bell): a low shelf at 200 Hz (+4 dB) and a high shelf at 2.4 kHz (-3.5 dB). They are 0 dB for every other genre.
  - **The snare, clap and rim are quieter in the highs** (the kit designer's highs range for them is 2 dB lower), the snare balance is -7 under the kick (was -4), the clap -14.5 (was -12), the keys, pad, pluck and lead 1.5 dB lower, the congas 3 dB higher. The kit `mix` levels were moved with them. The master compressor ratio is 3 (3.5) so the sections breathe a little more.
- **Measured: 6 beats from the final code (Smooth, Afropop, Afroswing, 2 each) against the 4 real tracks and the 3 beats of round 1.**

  | | Round 1 (3 beats) | Round 2 (6 beats) | Real tracks (4) |
  |---|---|---|---|
  | Average gap to the real spectrum, 1/3 octave, dB | 3.7 | 3.0 | 0 |
  | 31-40 Hz, dB against the real tracks | -8.8 | -5.7 | 0 |
  | 100-400 Hz | -3.5 | -3.9 | 0 |
  | 500 Hz-1 kHz | +2.2 | +2.6 | 0 |
  | 1.6-6.3 kHz | +4.6 | +3.0 | 0 |
  | 2-8 kHz against the low end, dB | -14.8 | -16.9 | -18.8 |
  | Bass on-time (share of the time the sub is sounding) | 0.74 | 0.60 | 0.53 |
  | Loudness movement (std of the 1-second level), dB | 1.1 | 1.8 | 2.5 |
  | Mid-range hits per bar (snare, clap, congas) | 4.7-5.3 | 5.9-8.1 | 4.7-8.9 |
  | Crest factor, dB | 13.8 | 13.7 | 12.6 |
  | Centre of gravity, Hz | 267 | 228 | 184 |
  | Loudness, LUFS (same -6 dBFS peak) | -19.1 | -19.1 | -11.8 (masters) |
  | Side to middle, dB | -13.6 | -12.9 | -8.9 |

- **Tests.** `tests/afrosound.test.js` now has 72 checks (Node): the layer order and the cap, the rim and congas play in at least 60% / 75% of the verses and choruses of each style (300 simulated rolls), kick, snare and bass are never cut, only Afrobeats has a layer order and the other genres' caps are untouched, the bass gate, the three kit tastes differ (Afropop and Afroswing in at least 7 of 9 drums), the weighted pick (0 never, 3 about three times as often as 1, never repeats, a recording fixed in the Sound panel wins, unchanged with no taste), the instrument tastes, the kit lean and the bed tone. Afroswing was added to the hat and shaker rules. All 31 unit test files pass. **Every other genre and style resolves to exactly the same template as in round 1** (I diffed all 19 resolved templates; this caught a leak: Amapiano and Afro house are copies of the Afrobeats template and had picked up the new cap, now pinned back to 8/9/6/5/5). `tests/mix-baseline.json`: only the Afrobeats entry changed.
- **Files:** changed `js/templates.js`, `js/templates-afro.js`, `js/genrefeel.js`, `js/engine.js`, `js/producer.js`, `js/beatgen.js`, `js/spice.js`, `js/samplebank.js`, `js/kitdesign.js`, `tests/afrosound.test.js`, `tests/mix-baseline.json`.
- **Globals:** none added.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. Every new Afrobeats beat gets the new sound; other genres render as before.
- **Honest limits:**
  - **I cannot hear.** Everything above is measured. The three test beats are for your ears; they decide.
  - **The styles are leaned, not separate.** All eight Afrobeats styles share one bank of five recordings per drum and one set of 808 bass recordings. In my measurement the average spectral gap between Afropop and Afroswing is 1.9 dB (round 1: 2.4), so they are still close in tone. What differs is which recordings and instruments come up more often, and the rhythm. If you want them clearly apart, tell me what each should sound like.
  - **Not reached:** the 100-400 Hz body (3.9 dB short) and the 500 Hz-1 kHz (2.6 dB hot) did not move; the loudness movement is 1.8 dB against 2.5; the width (-12.9 against -8.9) and the loudness (-19 against -12 LUFS, headroom by design) as in round 1.
  - **Not changed: the snare backbeat** (steps 4 and 12). Three of the four real tracks have a different snare/clap-band pattern, but only the kicks were approved as fine, so I left the snare where it was.
  - **Single beats vary a lot** (the same seed does not give the same beat twice), so the table is an average and one beat can differ from it. One beat of an earlier batch was a short song whose silent tail fell inside my window; the dynamics figures use a window inside each song.
  - **Only the three default styles were measured.** The other five Afrobeats styles got the shared changes (layer order, cap, tone, kit lean, bass gate) but no taste of their own.
  - **`tests/mixdrift.js` still fails on Amapiano and Afro house bass** (as before this round, with the old build too).
  - **Not done:** the other genres, the snare pattern, chord and melody voicing, skipping the Upload step when the mix comes from Studio.

## v2.31.1 (Autopilot tunes to the key of the beat, every time)

You asked three things about Autopilot: does it read the genre perfectly, does it tune exactly where it should, and does the key the singer happened to sing in stay out of it ("it should tune to the key of the beat, every time"). The third one was not true, so it is fixed. The first two are answered with measurements below.

- **Where the singer's key could still steer the tune (found in the code, now closed).**
  - **Studio Autopilot** (`listen` in `js/fxbrain.js`): when the beat's key was only *listened* (not set by you, not from the Beat Lab) and the reading was unsure (under 50% sure, or "also fits" another key), a vocal that fitted another key 18 points better **replaced the beat's key** as the tune target. That path is removed. The singing is now used for a key only when the beat has **no** readable key at all (a vocal alone, or a beat with no notes to read); the report then says "the beat has no readable key, so this was worked out from the singing".
  - **Line by line** (`js/phrasebrain.js`, both Autopilots): a line could keep notes outside the beat's key if the singer sang them (a blue note, a lift to the 4th or 5th, a major colour on a minor key). That meant what was sung decided the target for that line. New option `keyOnly`: the lines are still listened to for rapped / mixed / sung and for register (rapped lines are still left as performed), but every line gets the beat's own seven notes. Autopilot always uses it: Studio's tuner step is set to the new `lines: "key only"` choice (`js/fxrack-dsp.js`, `js/fxbrain.js`), and the Pipeline sets `S.autopilotKeyOnly` for its own tune run only (`js/autopilot.js`, `js/tune.js`), so a run you start by hand later still follows your checkboxes.
  - **Passing `alsoAllow` to the line listener** (the B / B-flat the beat never plays) fixes a small gap found on the way: the per-line zones used to replace the key's mask, so those two notes were not protected inside a zone.
  - **Not a leak (checked):** the Pipeline's melody second opinion (`refineKey`, `AutoDecide.keyDecision`) can only rename a key to its **relative** key (C major / A minor, F# minor / A major: the same seven notes), and the tuner is given the same pitch classes either way. A different key is never chosen from the singing. A key you set, or one from the Beat Lab, is never touched.
  - **What still comes from the singing, by design:** *how far* a vocal sung in another key is moved to sit in the beat's key (a whole-melody move of up to 6 semitones, chosen so the melody's home note lands on the beat's home note, only on clear evidence), and the rapped / sung reading of each line. The *target notes* are always the beat's.
- **Measured (synthetic vocal with lines that wander out of A minor on purpose, `tests/autokey.test.js`).** Through the real tune engine, 100% of the notes the singer put outside the key were pulled onto a note of the beat's key (as sung: 0%); all sung notes: 100% within 25 cents and 100% within 10 cents of a key note (as sung 74% / 32%); mean distance from the key 2.3 cents (as sung 31). Through the whole Pipeline Autopilot in a real browser (`tests/e2e/run.js sung_colour`) the colour notes were pulled in (per-line error against the designed pitch moved from about 2 to 3 cents, with each line keeping its own notes, to 22 / 24 / 41 cents, which is what you get when the few notes outside the key are pulled by a semitone and the rest stay) and the report says "every sung line tuned to the beat's key".
- **Tests.** New `tests/autokey.test.js` (27 checks: keyOnly zones; the engine landing the notes; Studio Autopilot with a listened, an unsure and an ambiguous beat key against a vocal in another key; the plan lands on the beat's key; the no-beat-key fallback; the Pipeline decision only relabels relative keys). `tests/keyset.test.js` now says the opposite of what it said before for a listened key (it is *not* corrected by the singing). All 32 unit test files pass; `tests/e2e/run.js rap_inSync`, `run.js sung_colour` and `producer-auto.js` pass in a real browser.
- **Genre: Autopilot does NOT read the genre perfectly (measured, not changed in this version).** The Pipeline's genre sensor (`js/genre.js`) is a hand-weighted fingerprint (tempo, kick, snare, hats, bass length) with six answers: Afrobeats, Amapiano, Trap / Drill, Rap / Hip-Hop, R&B / Melodic, Universal ("not sure"). I rendered 56 Beat Lab beats (every style, two seeds, no vocal, the beat's tempo and key *listened*, as for an imported beat) and ran the same reading Studio uses (`VLBrain.analyzeBeat`):

  | Beat Lab genre | named it right | confidently wrong | said "not sure" |
  |---|---|---|---|
  | Afrobeats (8 styles × 2) | 6 of 16 | 7 (6 as Rap) | 3 |
  | R&B (6 × 2) | 5 of 12 | 4 | 3 |
  | Amapiano (3 × 2) | 0 of 6 (4 read as Afrobeats) | 5 | 1 |
  | Trap / Drill (3 × 2) | 0 of 6 | 6 (4 as R&B) | 0 |
  | Afro house, Afro lust | no class in the sensor | | |

  Overall 11 of 40 for the four genres the sensor has. Your four real reference beats (the Afrobeats ones): none was read as Afrobeats (two "Universal", two "Rap / Hip-Hop"). 9 of the 56 had their tempo read as double or half time, which feeds the sensor. Raw rows: `ref/genrecheck.json`. Why it matters: the genre picks Autopilot's tune speed, loudness target, mix voicing and whether key-locked harmony is added, so a confident wrong answer changes the result. Nothing was changed here, because the fix needs a decision from you (below).
- **Files:** changed `js/phrasebrain.js`, `js/fxbrain.js`, `js/fxrack-dsp.js`, `js/tune.js`, `js/autopilot.js`, `tests/keyset.test.js`, `README.md`, `sw.js` (rebuilt); new `tests/autokey.test.js`.
- **Globals:** none added. New option `keyOnly` on `PhraseBrain.analyze`; new choice `"key only"` for the Studio tuner's "Line by line" setting; new flag `S.autopilotKeyOnly`.
- **Generated files:** none (`sw.js` is rebuilt with `python3 tools/build-sw.py`).
- **What changes for what you already have:** nothing stored changes. A Studio project that already has a Tune plugin keeps its own "Line by line" setting (auto / off); only new Autopilot runs use "key only". Autopilot results will now differ from before on vocals that used notes outside the beat's key: those notes are pulled into the key.
- **Honest limits:**
  - **I cannot hear.** The tuning accuracy is measured on a synthetic, clean voice. Real voices (breath, vibrato, slides, noise) were not measured here, and pulling a deliberately sung blue note into the key will sound different from before; whether that is what you want by ear is yours to judge.
  - **"Exactly" has limits by design.** Notes already within a few cents of a key note are left alone (Selective), rapped lines are left as performed, a take whose voice check is not sure is tuned at a reduced strength (95% in the test run), and the natural-sound options keep a little vibrato. A tuned note is therefore very close to the key note, not machine-flat.
  - **It tunes exactly to whatever key the beat is read as.** If the beat's key reading is wrong, or two keys fit equally ("Also fits"), the voice goes exactly to the wrong or the shared notes. A key you set, or one from the Beat Lab, is exact; that is still the one-tap fix.
  - **With no key in the beat at all** the singing is still the only thing to go on (the report says so).
  - **Genre:** see the table. Measured on generated beats and four real ones, not on a large set of real songs.

## v2.31.2 (Autopilot lands every sung note exactly, the pitch tracker stops misreading bright voices, and your Style choice is obeyed)

You asked three things: is key and pitch detection perfect, why does the tuning land only "very close" instead of exactly, and does Autopilot use the Style you pick. Measured answers first, then what changed.

- **Is detection perfect? No. Measured numbers (all on generated test material, no real recordings):**
  - **Pitch (the tracker that every tuning step stands on).** On 76,909 frames from 7 synthetic singers (male, female, a very bright high voice, with vibrato, scoops and noise) the old tracker read **91.5%** of frames within 10 cents of the designed pitch. The other 8.5% were harmonic misreads: a bright voice repeats every half or third of its real period, so the first dip in the pitch analysis (YIN) was a harmonic and the note was read an octave or 19 semitones too high. Now **99.80%**; the 0.20% left are 155 frames read an octave too high on the brightest high voice, and none is read too low.
  - **Key of the beat.** 84 Beat Lab beats (6 genres, 3 modes), read by the real key engine: **35 got the exact name** (41.7%); **44 got a different name for the same seven notes** (25 as the relative major or minor, 19 Dorian beats read as the major key a tone below), which changes nothing for the tuner; **5 were wrong** (6.0%: a minor read as a neighbouring major, two Dorian beats). So **79 of 84 (94.0%) gave the tuner the right notes.** All 5 wrong ones came with a confidence of 0.2 or lower (the engine itself said it was unsure). A beat made in the Beat Lab never goes through this: its key is handed over and is exact.
  - **Not measured:** real singers, real mixes, a beat in a key that changes. "Top notch" is not proven by this, and I will not call it 100%.
- **Why the tuning landed only "very close" (three reasons, all closed for Autopilot's run).**
  1. **Notes that were already near the key were left alone** (the Selective zone, 4 to 6 cents) and the rest were pulled only a part of the way (a "dead zone" plus a blend with the frame error). Now `exact: true`: no leave-alone zone, no dead zone, the whole note goes to its key note.
  2. **The note's centre was measured roughly** (the median of the middle of the note), which is 10 cents out on a note with vibrato, and a note that scooped up into place dragged its centre down. New `refineCentres` skips the scoop and the drop, keeps the frames around the level the note settles on and, when there is a vibrato, fits it (centre plus a 4.5 to 7.5 Hz wobble) and takes the true middle.
  3. **A slow retune speed** (genre and style set 40 to 70 ms) spent the first part of every note still arriving. In exact mode the move onto the note is capped at **30 ms** (measured: 25 to 30 ms lands 98% within 5 cents, 55 ms only 94%). Humanize now sets how much of the wobble inside a held note is calmed (flatten 0.89 at the polished default); the middle of the note is exact either way.
- **Measured (4 synthetic singers x 2 seeds = 480 notes, a pitch estimator that is independent of the app's tracker reads the output; `ref/exact7.js`, `tests/tuneexact.test.js`):**

  | | mean centre error | middle of the note within 5 cents | within 3 cents |
  |---|---|---|---|
  | As sung | 18.7 c | 19% | 11% |
  | Studio Autopilot, old landing | 5.1 c | 72% | 56% |
  | **Studio Autopilot, exact** | **1.6 c** | **98%** | 95% |
  | **Pipeline Autopilot, exact** | **1.5 c** | **98%** | 93% |

  Notes sung without vibrato: 100% within 3 cents in Studio, 96% in Pipeline. A perfect take stays perfect (mean 0.0 c). In a take with sung and rapped parts the sung notes land (100% within 5 cents) and the rapped part is bit-for-bit unchanged.
- **Rapped parts (your question "I think the rapped part is normal").** Checked and left as it was: a rapped line stays as performed in exact mode, in a rap-only take and in a sung + rapped one (the rapped region changed by 0.0%). A take judged **sung** is now tuned in full (the old "not fully sure it is singing, so 87%" hold-back is gone, because the line-by-line listening already leaves rapped lines alone); a take judged **sung and rapped** gets exact sung lines; a take it **cannot tell** is still held back and not exact; a **rap** is still left untuned.
- **"Already close, so skipped" is gone in Studio Autopilot.** It used to skip the tuner when 90% of the singing was within 10 cents. The tuner's job is to land every note, every time, so it now always runs; a note already on its note is left where it is.
- **Autopilot uses the Style you choose.** The Mix step's Style ("Auto-detect from my beat", Universal, Afrobeats / Amapiano, Trap / Drill, Rap / Hip-Hop, R&B / Melodic, Clean / Natural) used to be put back to "Auto-detect" by Autopilot, and both Autopilots used their own reading of the beat. Now, while the Style is anything but "Auto-detect", the Pipeline Autopilot (profile, tuning, mix and master) and the Studio's beat reading (`VLBrain.analyzeBeat`) use your choice, and the report says so. The detection itself is unchanged and still not perfect (see the genre table in v2.31.1); improving it comes after the beat work. **There is no separate genre picker on the Studio screen**: the Mix step's Style is the only place to choose.
- **Tracker details.** `trackPitch` now checks a dip that is not crisp (0.025 or more) against two or three times its lag; it switches only when that lag is at least twice as deep **and** the lag one and a half times the found one is clearly out of step (above 1.5). `cleanTrack` drops a frame at the edge of a note (or a blip inside it) that is over 4 semitones from a steady run of frames on its own side (a 3rd-harmonic read is 19 semitones up); a real leap to a new note is kept. **Processed audio is not checked** (`{ guard: false }`): a signal that was itself pitch-shifted repeats every second grain almost exactly, and the check made the second half of a 12-semitone lowering come out two octaves down, so `applyShift`'s re-track and the test detune pass opt out.
- **Tests.** New `tests/tuneexact.test.js` (20 checks: tracker on bright voices, never an octave too low, `cleanTrack`, Studio and Pipeline exact landing, a perfect take, a sung + rapped take, the decision), new `tests/stylechoice.test.js` (9 checks), helper `tests/exactlib.js` (the independent pitch estimator and the test singers). `tests/spoken.test.js`: the "within 10 cents" check now accepts a take already at 97%+ (the better tracker leaves less to gain), and the "fast-slide fragments glide" check uses genuinely short slides (it used to get its fragments from tracker misreads, which no longer happen).
- **Files:** changed `js/pitchcorrect.js`, `js/fxrack-dsp.js`, `js/fxbrain.js`, `js/autodecide.js`, `js/tune.js`, `js/autopilot.js`, `tests/spoken.test.js`, `README.md`, `sw.js` (rebuilt); new `tests/tuneexact.test.js`, `tests/stylechoice.test.js`, `tests/exactlib.js`.
- **Globals:** none added. New options on the tune engine: `exact`, `guard` (false turns the harmonic check off); new Studio Tune choice `Landing: natural | exact` (default natural: a hand-tuned take is unchanged); new flag `S.autopilotExact`; `AutoDecide.tuneDecision` takes `exact` and returns `exact`.
- **What changes for what you already have:** nothing stored changes. A Studio project keeps its Tune plugin as it is (landing natural); only new Autopilot runs use exact. A hand-started Pipeline tune follows your sliders and boxes as before. Autopilot results will differ from before: notes that used to be left a few cents off now sit on the note, and a take that used to be skipped as "already close" is tuned.
- **Honest limits:**
  - **Synthetic voices only.** Every number above is from generated singers read by a second estimator. A real voice (breath, a wide vibrato, a rough take, a noisy room) was not measured, and I cannot hear it. A tuner that puts every note exactly on its note will sound more "tuned" than before, on purpose; if it is too much on a real take, raise Humanize (it calms less of the wobble) or tune by hand with Landing: natural.
  - **One note in about 240 still lands a semitone off** in the test: a note sung almost straight into the next one a semitone away is read as one long note and goes to the nearer key note. Not fixed.
  - **A wrong key is tuned to exactly.** 5 of 84 test beats had the wrong notes (all flagged unsure); a key you set or one from the Beat Lab is exact.
  - **The tracker still reads about 0.2% of frames an octave too high on a very bright high voice.** The tuner folds octaves, so this rarely changes a note, but it is not zero.

## v2.32.0 (a listen-check after mastering that corrects and listens again; the voice + beat preview is easy to find and saves two aligned files; the mallet octave fix re-checked)

You asked for three things first. Two of them already existed and the task list had them as open; the third was real work. Status of each, plainly:

| Request | What was true | What this version does |
|---|---|---|
| **A listen-check after mastering that triggers a correction** | It existed (`listenAndCorrect`) but almost never corrected anything. | Rebuilt as a bounded **listen → correct → listen again** loop (`js/listencheck.js`). |
| **A voice-plus-beat preview with nudge** | Already built in v2.21.0 / v2.21.1 (Vocal Sketch card 5, "Hear it with your voice"). No saved test. | Tested end to end in a browser (new `tests/e2e/vsmix.js`, 26 checks). Two gaps found and fixed (below). |
| **Octave fix for marimba, vibraphone and similar** | Already done in v2.25.5 (`INSTRUMENT_SOUNDS_ABOVE_LABEL` in `js/instrumentbank.js`). | Re-measured, nothing to change. |

### 1. The listen-check after mastering (#71)

- **Why it never corrected (measured on two full Autopilot songs, then read in the code).**
  1. **Its peak test was dead code.** It fired above -0.5 dBFS *sample* peak, but the master guarantees -1.1 dBTP, so after mastering it could not fire. A fix that gave loudness back could also push the *true* peak over the ceiling, and nobody looked.
  2. **It never looked at loudness.** The two songs the master stopped 2.7 and 3.2 LU short of their target were both reported as "peaks and top end are clean too".
  3. **It listened once.** A fix that fell short of its limit (a cap, a prediction that was a little off) was reported as done and never measured against the limit again; there was no record of what it had heard.
  4. **The tonal limits are loose when a voice sings the whole song** (the voice cannot be left out of the measuring, so the allowance is +3.5 to +4.5 dB over the beat). Both test songs read inside them (bass -5.9 / -2.0 dB, low-mids -0.7 / +2.2 dB against the beat). That one is by design (v2.25.x) and is **not changed**: a normal song should not be "corrected".
- **What it does now** (`VLListenCheck.run`, called from `listenAndCorrect` in `js/automix-vl.js`). Each round it listens to the finished master (true peak, loudness against the target the producer brain chose, rumble / bass / low-mids / left-right against the beat, top end), corrects what is over its limit with the smallest fix, **listens again**, and goes round once more only if that round changed something. At most **three rounds**; a round that changes nothing ends it.
  - **True peak** over the ceiling (-1.0 dBTP, the master's own): the song is turned down by the overshoot. (Catches overs caused by a gain-back after a fix.)
  - **Loudness**: when the song is more than 0.8 LU under the target **and** there is at least 0.4 dB of true-peak headroom, it is raised into the headroom (never closer than 0.15 dB to the ceiling, never more than **1.5 dB in total over all rounds**, gain only, no extra limiting). When there is no headroom (the usual case after this master, which refuses to squash the drums) nothing is changed and the report **says so** instead of "clean".
  - **Tonal** (rumble, bass, low-mids, left/right): the existing producer check (`js/mixreview.js`), now run inside the loop. It measures again after its fix and takes back a fix that did not help; the loop then measures the result against the limit and goes round again if it is still over. The bass and low-mid cuts share **one cap of 4.5 dB each across all rounds**.
  - **Top end**: the existing gentle dip around 6 kHz, once.
  - **The report** (in the Mix summary lines) names what was heard, what was done, and "Listened again after fixing (N rounds): bass +x dB against your beat, low-mids ..., true peak ..., LUFS ...". On a clean song: "Listen pass: true peak -1.1 dBTP (ceiling -1.0), -14.2 LUFS (target ...), top end ... dB against the body." `state.mixReport.listenCheck` keeps every round (`found`, `did`, before/after readings) for tests and for you.
- **Small fix on the way:** the master's "Stopped N LU short ... would take more than 8 dB of limiting" used a fixed 8; it now prints the limiter budget actually used (about 4.5 to 4.7 dB).
- **Measured (`tests/listencheck.test.js`, 38 checks).** Songs go through the **real master** first (faults are put in before it, except sub-rumble, which the master's own low-end tidy would have removed, so that one is added after it), then the loop:
  - a good song (-12.5 LUFS, -1.20 dBTP): untouched, one round, the audio unchanged;
  - boomy bass, muddy low-mids, sub rumble, one side louder: each found in round 1, fixed, measured again inside its limit, settled in two rounds, true peak at or under the ceiling;
  - a true peak at +0.60 dBTP (a mastered song turned up 1.8 dB): turned down to -1.02 dBTP;
  - 1.4 dB quiet with 1.6 dB of headroom: raised 1.40 dB to the -12.5 LUFS target (true peak -1.20); 7 dB quiet: raised by the cap only (1.50 dB over two rounds) and the report says it is still 5.5 LU under; a master that really fell 6.3 LU short with 0.1 dB of headroom: not touched, and the report says why;
  - a +16 dB bass-shelf fault: two rounds, bass-to-body dropped 3.95 dB in total, inside the 4.5 dB cap (the case where the cap is *used up* and the loop has to stop short was not reached by this test; the cap is passed into each round and a fix with no cap left is skipped, but that path has no test of its own);
  - several faults at once (muddy low-mids, a quieter side, bass on one side): found together in round 1, settled in two rounds, bass +0.1 and low-mids +1.4 dB against limits of +2;
  - no beat to compare with / no target / no tools at all: still correct, nothing throws; output finite and the same length; the input arrays are never changed.
- **Full Autopilot in Chromium (2 songs, a sung one and a noisy rapped one):** both ran through the new loop with no page errors; both were settled in **one round** with no correction (true peak -1.1 dBTP, -14.2 and -15.2 LUFS), and both now carry the honest "ended 2.7 / 3.2 LU under the target with only 0.1 dB of true-peak headroom, so it was left as it is" line instead of "clean". **No real-song run triggered a correction**, so the correcting paths are proven on deliberately faulty test mixes only.

### 2. Voice + beat preview with nudge (#42)

Already there since v2.21.0: Vocal Sketch card 5 renders the beat once (same path as the Download button), lays every take on it at the right place, plays it, nudges the voice in 10 ms steps (-500 to +500 ms, default +10), and saves the mix and the beat alone as WAV. What was missing was proof and two details.

- **New `tests/e2e/vsmix.js` (26 checks, Chromium at 400 px, a recorded saxophone as the demo take).** The first sung sound lands at 10.2235 s against 10.2228 s expected (placement arithmetic checked against the take's own onset); +20 ms of nudge moves it 20.05 ms, the left arrow moves it earlier by 20.05 ms; two taps show +30 ms and restart the playing preview; the nudge stops at ±500; both saves work; **far from the voice the saved mix is the beat times one gain (-73 dB residual), and what is left on top of the beat correlates 0.999 with the placed voice**, so the nudge is really in the saved file; the beat-alone file equals the beat (16-bit rounding); the mix peaks at 0.84; no sideways scrolling; every button is 44 px tall.
- **Found: it was easy to miss.** "Build my beat" moves you to the Beat tab (to Play), the card lives in the Sketch tab, and leaving Sketch stops the preview. **Fixed:** a bar at the top of the Beat tab ("Hear it with your voice") appears while the beat on screen is a Vocal Sketch beat; one tap opens card 5 and starts the preview. It goes away when a different beat is on screen. (`js/vocalsketch.js`, `css/vocalsketch.css`.)
- **Found: the two saved files could have different lengths.** The WAV encoder trims the silence at the end of each file on its own, so the mix could be longer than the beat alone. **Fixed:** both files now get one length (where the later of the two sounds ends, plus a quarter second), start at the same instant (bar 1 = time 0) and end together, so they line up when dropped into an editor.

### 3. Octave fix for marimba, vibraphone, kalimba, mbira, balafon, glockenspiel (#63)

Done in v2.25.5; this version only re-checks it. Re-measured by spectrum (strongest partial, 32768-point FFT after the attack): **every readable recording of the six sits 12 semitones above its label** (marimba 9 of 10, vibraphone 5 of 7, kalimba 10 of 11, mbira 8 of 8, balafon 6 of 6, glockenspiel 3 of 3; the 4 others are overtone-dominated lowest notes or near-silent, not a different offset), while the controls read exact (xylophone 8 of 8 at +0). Then 18 notes (3 registers x 6 instruments) were played through the **real Beat Lab engine** (`SampledInstrument` in `Tone.Offline`): 16 of 18 came out within 0.55 semitones of the note asked for; one (vibraphone 56) was confirmed by a harmonic comb (56.0); **one (the kalimba's lowest note) could not be read by either method**. All users of the recordings go through `instrumentSet()` (Beat Lab engine, fills, Studio's guest instruments, Vocal Sketch's demo take), so nothing plays the unshifted recording. **Effect on drafts (unchanged since v2.25.5):** drafts store notes, not audio, so beats and drafts that use these six now sound one octave lower than before, and log-drum lines on marimba or balafon sit in the real log-drum register. **A person has to listen to this.**

### Files, tests, globals

- **New:** `js/listencheck.js` (`window.VLListenCheck`), `tests/listencheck.test.js`, `tests/e2e/vsmix.js`. **Changed:** `js/automix-vl.js` (`listenAndCorrect` now calls the loop; the master target is passed in; `state.mixReport.listenCheck`; the limiter figure in the "stopped short" line), `js/mixreview.js` (`heard.cuts`; a fix whose cap is used up is skipped), `js/vocalsketch.js`, `css/vocalsketch.css`, `index.html` (one script tag, `listencheck.js` after `mixreview.js`), `README.md`, `sw.js` (rebuilt). New global: `VLListenCheck`. No name clashes.
- **Tests:** all 35 unit test files pass (this version's `listencheck.test.js` is one of them) and `tests/e2e/vsmix.js` passes; `tests/e2e/latency.js` (which also drives Vocal Sketch) was re-run as a regression check.
- **What changes for what you already have:** nothing stored. New Autopilot / Automix runs show a different last report line, and in a song that is quieter than its target with true-peak headroom the check may raise it by up to 1.5 dB; a song over the true-peak ceiling is turned down to it. Vocal Sketch drafts are unchanged.

### Honest limits

- **I cannot hear audio.** Every number above is a measurement on synthetic songs and a synthetic demo take, not a listening test.
- **The correcting paths of the listen-check have not fired on a real song** (two full Autopilot songs, both clean in one round). They are proven on mastered test mixes with faults put in on purpose.
- **Voice against beat is still not judged after mastering.** The finished file has no separate voice to measure, so a voice that ended up too loud or too quiet is not caught here (it is set earlier, by the level step).
- **Loudness is only given back into real headroom** (cap 1.5 dB). Reaching a loud target by limiting harder is the master's decision and it declines on purpose; a quieter target is the honest answer, and the report says so.
- **The Vocal Sketch preview has not been compared by ear** with the saved file (both come from the same buffer), and not tried through a real phone speaker.

## v2.32.1 (the key name: a beat that opens on the minor chord but lives on the major chord is named after the major; both names on the Studio chip)

You sent a beat (`GREATNESS-song.mp3`) that BandLab and Tunebat both read as **A-flat major** (115 BPM), and Voxloop read as **F minor** (115 BPM). Plainly: your screenshot says F *minor*, not F major. F minor and A-flat major are **relative keys: the same seven notes**, so the tuning was never wrong, only the *name*. That name is the thing you read, so it matters, but it is a different bug from "detects the wrong notes".

- **What the engine saw (measured on your file, `ref`-side probe printing every candidate's evidence).** The notes were right (the seven notes of A-flat major). For the home note, F minor beat G# (A-flat) major 1.279 to 1.209, and it won on **one cue only: where the file starts** (0.73 for F against 0.10; the start has the heaviest weight of all, 1.2). Everything else in the file said A-flat: chord time 44% against 14%, bass 0.13 against 0.09, the fit of the whole file's profile 0.96 against 0.70, and the file's **ending** rests on A-flat (1 against 0). Without the start and end, the evidence read A-flat 0.84 against F 0.41.
- **The fix (`js/musictheory.js`, `analyzeKey`).** When the start and the end of the file disagree, the middle decides: if the relative key is ahead on the evidence that leaves out the start and the end by a clear margin (0.3) **and** the end of the file rests on it (end evidence at least 0.5 higher), the relative key is named first and the other stays in "also fits". Home-note confidence is capped at "fairly sure" (0.5 to 0.6; 0.58 on your beat). Options: `relativeSwitch` (default 0.3, `false` turns it off). The result carries `switched: true`.
- **The Studio chip (`js/editing.js`).** A *listened* key whose relative major or minor is just as possible now shows both names: **"115 BPM · G# major or F minor · Universal"** (loaded in the real Studio in Chromium: exactly that, no page errors). A key set by you or from the Beat Lab is shown as before. (The app writes sharps, so A-flat is shown as G#.)
- **Measured.**
  - Your beat: F minor (before) to **G# major** (now), tempo 115 BPM like BandLab. The same seven notes either way.
  - New `tests/keystart.test.js` (43 checks): synthetic eight-bar loops that open on the minor chord for two bars and then live on and end on the major chord went from the minor name to the major name in all 6 tests (F, C and D minor tonics, two drum patterns), with the seven notes and tuning unchanged and "also fits" kept; loops that open on the minor chord for three of eight bars, or rest on the minor chord, **stay minor**; the five ordinary loop shapes x 6 keys (30 loops) **keep every name** (0 changed). All 36 unit test files pass.
  - The 84 Beat Lab beats (`ref/keycheck.json`): the 52 where the relative key was a close call were rendered and read again: **0 labels changed**, so the counts stay exactly what they were: 35 exact name, 44 same seven notes under the relative name, 5 wrong notes. The earlier Lavida Loca file stays B major (its ending carries no evidence, so the rule does not fire).
- **What this does not fix (stated plainly).**
  - **This rule was set from one real beat plus synthetic loops.** It fixes the "opens on one chord, rests on its relative" shape. It does not make relative-key naming reliable in general: on the 84 Beat Lab beats 26 minor beats were named after their relative major and 20 dorian ones too (most of the 44 "same notes, different name"), and that pattern did not change. The Beat Lab's own label is not a ground truth either (a minor loop that spends its time on the major chord is genuinely ambiguous), and BandLab and Tunebat can also be wrong on a beat like this: what we know is that on this one beat they agree with each other and with the middle of the file.
  - Tuning, "also fits" and the key card were untouched; naming that depends on which key sounds "home" can still come out either way on a loop with no clear resting chord, which is why the chip now says both.

## v2.33.0 (a key check after the master: is the voice that is in the song in the beat's key?)

You asked two things after the key fix: whether Voxloop had been tuning every vocal to the wrong key, and whether the listen after mastering should also check that the voice is in the key of the beat. Answers first, then what was built.

**Has it been tuning vocals to the wrong key?** For the Greatness case, no. The tuner is not given a key *name*: `scaleMask(rootPc, scale, alsoAllow)` in `js/pitchcorrect.js` turns it into the **seven allowed notes**, and F minor and A-flat major (G#) give the same seven. The name only moved the label and one soft preference in the harmony's chord guess (`vocaldsp.js`, 0.2 against 0.12). Where tuning *can* go wrong is when the **notes** are wrong: on the 84 Beat Lab beats, 5 had the wrong seven notes (about 6%); a beat that plays only part of its scale can also leave one note undecided (that case already allows both notes, `alsoAllow`). On the real beats I have (Greatness, the Lavida Loca beat) the notes were right. How often it happens on random beats from the internet is not known yet: that is what your testing will show.

**What the listen-check did not do before.** It heard true peak, loudness, bass, low-mids, rumble, left/right and the top end, and nothing about the singing. The Tune step already warns when the *recorded* voice fits another key better, but only on the Tune card; nothing re-listened to the finished voice.

### What it does now (`js/keylisten.js`, `keyListen` in `js/pitchcorrect.js`, hooked into `js/automix-vl.js` after the listen-check)

It listens to the voice that is **in the song** (the tuned vocal as it went into the mix), with the tuner's own pitch tracker, in the background worker:
1. **The finished voice against the key's seven notes:** how much of the singing is on them, how far the held notes sit from the middle of a note, which notes are out of key. Reported as e.g. *"Key check: the voice in the song sits in the beat's key. 99% of the singing is on the notes of A minor, which are also the notes of C major; the held notes sit 1 cent from the middle of a note on average."*
2. **The voice as recorded against every key** (the Tune step's `keyFit`, now kept for this, or measured here if the voice was not tuned): if another key's seven notes explain the singing clearly better than the beat's key (12 points better and at least 75% of the notes), it says so first: *"Key check, doubt: as recorded, 93% of your notes fit F minor / G# major but only 46% fit D major ... either the beat's key was read wrong (set it by hand under the key card and run again), or you sang in another key than the beat."* It is not raised when the tuner moved the whole voice into the key on purpose, or when the voice fits no key clearly (any key explains about 60 to 70% of a voice that is in none).
3. **Not judged:** under 4 s of voice, under 8 held notes, or under 0.45 held notes a second (a rap or spoken part has no notes to check against a key). The line says so.

The verdict and numbers are also kept in `state.mixReport.keyListen` (`status`: in-key, off-key, doubt, skipped, no-key).

**What it does not do, plainly.**
- **It reports; it does not change the key or the voice.** The voice is already inside the master, and the key is never moved because of the notes sung (a singer who is off key is not evidence about the beat; `autodecide.js` `keyDecision` already follows that rule). So there is no "correction" in this check, unlike loudness and the low end. To act on a doubt: set the key by hand (the key card's "Use ..." buttons) and run again.
- **It cannot catch a wrong key by itself after tuning.** The tuner moves the voice onto the key it was given, so the finished voice reads about 99% "in key" even if that key is wrong (tested: tuned to D major while the voice was in F minor / G# major: 100% in key). A wrong key shows only through the second lens, the voice as sung, and only when the singer is fairly steady. A loose singer, or a voice that is in no key, gives no doubt, by design.
- Studio's own multi-lane mix, and a voice-only Pipeline run with no beat key, are not covered: it says "skipped" when no key is known.

### Measured
- `tests/keylisten.test.js` (**33 checks**): the words from crafted numbers (in key, off key, tuned or not, doubt, no doubt when the tuner moved the voice or the voice is in no key, never "a good reading" for a voice that mostly did not fit, not judged for rap, speech, silence, no key, no voice); the real tracker on synthetic voices: tuned to G# major 99% in key and 0.9 cents from the notes, the same reading for F minor and G# major (same seven notes), an untuned wandering voice 80% (below the 92% line), the right voice against a wrong key (D major) naming F minor / G# major, silence without a crash; the hook passes the key, the tuning offset and the allowed notes to the tuner.
- `tests/e2e/keylisten.js` (7 checks, run twice in Chromium on a full Autopilot song with the real worker, `WRONG=1` for a key set by hand to D major): the line lands in the mix report after the listen pass, `mixReport.keyListen` has the verdict and numbers, the Tune step's as-recorded fit reached the check, no page errors. Normal run: in key at 98.9%, 33 of 33 notes. The voices are **synthetic**, so this checks the wiring and the logic; it says nothing about how real singers read.
- Cost: the tracker takes about 0.5 s per 17 s of voice (so a 3-minute vocal is about 5 s, in the background worker).

### Not done / still open
- Thresholds (92% in key, 12 points and 75% for doubt, 0.45 notes a second) were set on synthetic voices and on reading the tuner's numbers; they have not been tuned on real singing.
- A real check on real vocals: send me a few and I will run them against their beats.

## v2.34.0 (when the beat's key is not certain, Autopilot says what it thinks and asks you; the singing never decides the key)

**Why.** A beat's key reading comes with a confidence. On 84 generated beats every reading at 30% sure or more had the right seven notes (72 of 72); of the 12 under 30%, 5 were wrong. Tuning to the wrong seven notes can bend a sung note onto a wrong one, so a guess should not be passed to the tuner as if it were a fact. (A v2.33.1 build let the singer pick between the beat's own readings. It was withdrawn the same day, before this version: the key is the beat's, and how someone sings must never decide it. It is not in this build.)

**What it does now (Autopilot, between the Analyze and Clean-up steps: `AutoDecide.keyAsk`, `confirmKey` in `js/autopilot.js`).** It asks when the seven notes are in doubt, and only then:
1. the reading is **under 30% sure**, or
2. the beat plays two notes that belong to **different keys** (an "also fits" entry the engine marks as a different set of notes), or
3. **no key was found**.
It does **not** ask when the only doubt is a major key against its relative minor (the same seven notes: tuning is the same for both); the chip still shows both names. A key from the Beat Lab, or one you set yourself, is never asked about.
The card ("Is this the beat's key?") shows what Voxloop thinks and how sure (*"My best guess for the beat's key is D major, but I am only 12% sure."*, or which two notes of different keys the beat plays), then: **Yes, it is D major**; the beat's other options (a relative key is marked "the same notes as D major"); a **key picker** (note and major/minor); and **I am not sure either, keep going** (the beat's own reading is used for tuning and the report says it was a guess). It waits for the answer. Your answer is recorded as "set by you" (exact, never second-guessed afterwards), and the Tune step says "Set by you when Autopilot asked". With no key found, the card is "What key is the beat in?" and has no guess button.
**The singer is no longer used in the key step at all.** The old Autopilot "second opinion" (the singer's melody voting between a key and its relative minor, `refineKey` / `AutoDecide.keyDecision`) is removed from Autopilot; `keyDecision` stays only as a tested function nothing in the Pipeline calls. A beat that reads as "G# major or F minor" now shows both names (v2.32.1) instead of letting the singing pick one. Not touched: Studio's own Autopilot (`fxbrain.js`) and the melody roll still read a key from the singing when the beat has none.
If the Autopilot window is not open nothing can be asked: the beat's own reading is used, the tuner stays gentle with the notes in doubt, and the report says so.

### Measured
- `tests/keyask.test.js` (**23 checks**): 29% asks and 30% does not; a relative-minor-only doubt does not ask; two keys' notes ask and name the notes; Beat Lab / "set by you" never asked; no key asks; options are capped at 3, never the guess itself, relative flagged; what the singer sang changes nothing; guards that `autopilot.js` does not call `keyFromMelody`, `keyDecision`, `keySetDecision` or `refineKey`.
- `tests/e2e/keyask.js` (**24 checks** in Chromium, real app, **synthetic** audio, the beat's reading forced to "12% sure" by a test shim): with the window closed nothing stalls; sure beats are not asked; the card text; every answer (guess, other option, relative key, the picker, keep going, two-key notes, no key at all) sets what it should and the report says what you said; a full Autopilot run **stops at the question, waits on the Analyze step, and carries on after the answer**; no page errors. `tests/e2e/keylisten.js` (a full run on a beat read confidently) still passes and is not stopped by a question.
- Whole unit suite: all 38 unit-test files pass.

### What it does not do, plainly
- **It cannot tell when a confident reading is wrong.** A beat that is 30% sure or more is not asked about. None of the 84 generated beats were confidently wrong, but those were generated, not real songs; only 2 real beats (Greatness, Lavida Loca) have been through the key engine.
- **How often it asks is not known on real music.** On the generated set about 1 beat in 7 was under 30% sure, plus the two-key beats; a real library may differ.
- The 30% line was set on generated beats, not real ones. Send beats with a known key (BandLab or Tunebat) and I will check it.
- Answering "yes" or picking a key records it as "set by you", which also means the Tune step measures the beat's tuning the way it does for a hand-set key.
- The key check after the master (v2.33.0) is unchanged: it still only reports.

## v2.35.0 (Afrobeats, round 3: the 808 sits where real 808s sit, with its harmonics; the keys and the top end come down a little)

**Why.** After round 2 the biggest known gaps to the four real tracks were in the low end and the middle: our 808 played at 49-87 Hz (the real ones sit at 33-62 Hz; three of the four real tracks have their lowest strong note under 45 Hz), 100-250 Hz was 3-5 dB short, 80 Hz and 70-110 Hz were thin once the bass moved, and 600 Hz-6 kHz was 2-4 dB hot.

**What changed (Afrobeats only: the genre's `fx` table in `js/genrefeel.js`; every other genre has none of these fields and is proven unchanged, see Tests).**
- **The 808 folds down at B1 (`bassTop: 35`, `js/engine.js`).** The 808 used to move any note above F2 down an octave, so its roots lay between G1 and F2 (49-87 Hz). With Afrobeats the limit is B1, so all twelve roots land between C1 and B1 (33-62 Hz, one note each, nothing collapses). Other genres still fold at F2.
- **More of its harmonics (`bassDrive: 0.25`).** Added to the 808 sound's own drive: the third harmonic of a 33-62 Hz note lands at 100-185 Hz, which is what carries the bass on a phone and where the real tracks keep about a fifth of their energy.
- **A quieter second 808 an octave up (`bassUp: 0.5`).** Each note plays twice, the second one an octave above at half level: the second harmonic that a note this low does not have on its own (the real tracks have 19-28% of the energy at 70-110 Hz). It is the same recording re-pitched, so it dies away twice as fast.
- **A dip in the music bed (`bedMid: -3`).** A wide filter (900 Hz, Q 0.6) on the harmony bus (keys, guitars, pad, plucks, lead, bell): the real tracks have 600 Hz-1.6 kHz 2-3 dB lower.
- **A presence shelf and a little air (`presence: -2.2`, air +1.5).** A high shelf at 1.8 kHz on the whole mix takes 2.2 dB off the snare, clap, hats and shaker; the air shelf (9 kHz) gets +1.5 so the very top is not dulled with it.
- **The kick's own low shelf is back to the plain range** (`lo: [0, 3]` was `[1.5, 4.5]`, `js/kitdesign.js`): it was there in round 2 to fill the sub that the 808 now provides.
- Tried and not kept: raising the kick pitch again (+0.12) did almost nothing at 80 Hz, so the kick pitch is as in round 2.

### Measured
Six saved beats (two each of Smooth, Afropop and Afroswing, drawn once and stored, so the old and the new sound render **exactly the same beats**), against the four real tracks, third-octave bands, dB (mean of the six minus the mean of the four):

| | v2.34.0 sound | v2.35.0 sound | Real tracks |
|---|---|---|---|
| Average gap to the real spectrum, all bands | 2.34 | **1.30** | 0 |
| 31-40 Hz | -4.1 | +1.6 | 0 |
| 50-80 Hz | +1.6 | -0.3 | 0 |
| 100-160 Hz | -2.5 | +0.7 | 0 |
| 200-400 Hz | -3.6 | -1.9 | 0 |
| 500 Hz-1 kHz | +2.0 | +1.1 | 0 |
| 1.25-2.5 kHz | +2.9 | +1.4 | 0 |
| 3.1-6.3 kHz | +1.6 | -0.3 | 0 |
| 8-16 kHz | +0.8 | -0.1 | 0 |
| Bass on-time (share of the time the sub sounds) | 0.60 | 0.53 | 0.52 |
| Crest factor (mean of the beats), dB | 14.1 | 13.5 | 12.6 |

Every one of the six beats got closer (per-beat gap 2.6-3.1 before, 1.3-2.5 after). The four real tracks differ from each other by 2.3 dB per band on average, so the remaining gap is inside their own spread.

### Tests
- `tests/afrosound.test.js` (**77 checks**, Node): the new fields are on every Afrobeats style, within sane ranges, and on **no** other genre.
- `tests/e2e/bassreg.js` (**14 checks** in Chromium, real app): with the Afrobeats settings all twelve roots play between 33 and 62 Hz and are twelve different notes; with another genre the 808 plays exactly where it did (65-87 Hz and 46-62 Hz); a note plays twice (an octave apart) with Afrobeats and once with another genre; the presence shelf and the drive reach the audio nodes and are cleared again for another genre; two engines side by side keep their own 808 settings (a first version shared them and a trap or Afro house render after an Afrobeats one came out 5-6 dB lower in the bass); a full Afrobeats render is not silent or clipped; no page errors.
- Whole unit suite: all 38 unit-test files pass.
- Other browser checks (Chromium): `kit`, `fillgenre`, `producer`, `studio`, `entrances` pass; `fillpipe` and `genrefit` needed their own fixes, both **older than this round**: `fillpipe` (the drums-only Afrobeats upload has no key) hung at the new "Is this the beat's key?" card of v2.34.0 because the test did not answer it (it now clicks "I do not know, keep going"); `genrefit` still expected Smooth, Afropop and Afro R&B to keep a played bass although round 2 (v2.31.0) moved them to the soft 808s on purpose, and failed the same way on the v2.34.0 build (2%, 0%, 23% played bass); it now checks for the soft 808 (98%, 100%, 83%) and keeps the played-bass check for Highlife.
- `tests/mixdrift.js` (levels of each track against the kick, every genre): Afrobeats bass moved -0.7 dB and -3.0 dB in two runs (the limit is 4); no other genre moved except Amapiano and Afro house bass, which fail in some runs as they did before this round (the numbers jump from run to run because the beats are random). A first version of this round kept the 808 settings in the module and made **Trap** bass 5.4 dB quieter after an Afrobeats render; this test caught it, and the settings now belong to each engine's bass instrument.

### Files
Changed `js/engine.js`, `js/genrefeel.js`, `js/kitdesign.js`, `tests/afrosound.test.js`, `README.md`, `sw.js`; new `tests/e2e/bassreg.js`. Globals: none added. Generated files: none (`sw.js` is rebuilt with `python3 tools/build-sw.py`). Nothing stored changes: every Afrobeats beat you play or download from now on gets the new sound; saved beats keep their notes and drums, they just sound with the new bass and mix.

### Honest limits
- **I cannot hear.** This is measured, not listened to. Your ears decide; the before and after of the same beats are in the delivery for that.
- **Two of the four real tracks are finished songs with a singer on them, and one is mono.** The singer's body sits at 200-400 Hz and 1-4 kHz, so the 200-400 Hz gap (-1.9 dB) is partly the singer that our beats do not have, and I did not chase it. The side-to-middle (width) figures are not reliable because of the mono file; width is not changed.
- **The beat maker does not give the same beat twice from the same seed**, so this round only compares the old and the new sound on stored beats, not on freshly generated ones. Six beats are a small sample; a single beat can differ from the table.
- **Only the three default styles were measured**; the settings are the genre's, so the other five Afrobeats styles get them too without having been measured.
- **Low notes on small speakers.** The 808 now sits at 33-62 Hz, which a phone speaker cannot play; the harmonics (the drive and the octave layer) are what it hears. If the bass sounds thin on your phone, `bassUp` and `bassDrive` are the two numbers to raise.
- **Fills** made by the Fill step play their 808 with the older, wider range (the offline fill renderer is separate); not changed.
- **Not changed this round:** the snare backbeat, loudness movement, width, plucks/bell/open-hat presence, the difference between Afropop and Afroswing (about 1.9 dB), other genres.

## v2.36.0 (Afrobeats, round 4: every instrument checked against the four real tracks; the keys, pad, lead and log drum come down and darker, the congas and rim come up)

**Why.** After round 3 you asked for the test again and said every sound the generator makes has to be one the real tracks use, "not just drums". I cannot pick instruments out of a finished mix by ear, so I did what can be measured: (1) each instrument of six saved beats was played **alone** (bass, keys, pad, pluck, lead, bell, log drum, all the drums together) and measured for how much of the mix's energy in each band it makes; (2) the four real tracks and the six beats were each split into a **tonal part** (held notes: bass, keys, guitar, pad, voice) and a **drum part** (short hits) and compared band by band. What it showed:
- In the 1-3 kHz range our **tonal** part was about 9 dB louder than in the real tracks (median over beats: -20.7 dB against the whole file, real -30.2) and our **drum** part about 3 dB quieter (-23.4 against -20.5). In 400 Hz-1 kHz the same way (tonal 5 dB too loud, drums 4 dB too quiet). 63% of our 1-3 kHz energy was tonal; in the real tracks 8%. The tonal part's share of energy above 1 kHz: ours 10%, real 1%.
- The sounds behind it, by share of the mix's energy in 1-3 kHz: the **log drum** (a marimba recording) up to 58% in the beat that had one, then the lead, the keys and the pad. The log drum was also the only melodic part with **no filter at all** (it went straight to the master), and its balance target was only 3 dB under the kick, as loud as the bass. In the Smooth beat it alone made a spike at 1.25 kHz that was still 9.5 dB above the real tracks after a first round of cuts (so more before).
- The number of new notes and hits per bar (5-7 per bar in three bands) was already in line with the real tracks, so the patterns stay as they are; it is the level and brightness of the melodic parts that were off.

**What changed (Afrobeats only; every other genre is untouched and proven so, see Tests).**
- **Balance targets and starting faders (`TEMPLATES.afrobeats.balance` and `.mix`, `js/templates.js`).** Log drum -3 to -10 dB under the kick, lead -13.5 to -19, keys -12.5 to -16, pad -18.5 to -20, pluck -15.5 to -17; congas -14 to -12, rim -15 to -13 (the real tracks' drum part is stronger in the mids and the congas and rim are what makes it); hat -24 to -25, open hat -25 to -27 (the congas and rim bring their own top end).
- **A darker music bed (`bedHigh: -6` from `bedHighHz: 1300`, `bedMid: -4.5`, `js/genrefeel.js`, `js/engine.js`).** The high shelf on the harmony bus (keys, guitar, pad, plucks, lead, bell) took 3.5 dB off from 2.4 kHz; now it takes 6 dB off from 1.3 kHz, and the dip around 900 Hz is 4.5 dB (was 3). New field `bedHighHz` (default 2400, so other genres are as they were).
- **The log drum has a low-pass of its own (`logLP: 900`, new `logFilter` in the engine).** Default 20 kHz (open), so other genres are as they were.
- **Presence -3** (was -2.2), **air back to 0** (was 1.5).
- Tried and not kept: `air 0.5` (the top end stayed 1.4 dB above the real tracks), lifting the snare and clap with the congas (the top end went 1.5 dB over).

### Measured
The same six saved beats as round 3 (two each of Smooth, Afropop and Afroswing, stored once, so the old and the new sound render exactly the same beats), against the four real tracks. Repeating a render of the same beat moves the bands by 0.3 dB or less, so differences above that are real.

| | v2.35.0 sound | v2.36.0 sound | Real tracks |
|---|---|---|---|
| Tonal part, 400 Hz-1 kHz (dB re the whole file) | -16.2 | -18.7 | -21.4 |
| Tonal part, 1-3 kHz | -20.7 | -25.2 | -30.2 |
| Tonal part, 3-6 kHz | -32.6 | -34.4 | -38.5 |
| Drum part, 400 Hz-1 kHz | -23.8 | -21.7 | -19.3 |
| Drum part, 1-3 kHz | -23.4 | -21.6 | -20.5 |
| Drum part, 3-6 kHz | -25.4 | -24.4 | -23.7 |
| Tonal share of the 1-3 kHz energy | 63% | 26% | 8% |
| Share of the tonal energy above 1 kHz | 10% | 6% | 1% |
| Average gap to the real spectrum (mean of the six beats' spectrum), all bands | 1.30 | **1.05** | 0 |
| 500 Hz-1 kHz / 1.25-2.5 kHz gap | +1.1 / +1.4 | +0.1 / +0.2 | 0 |
| 3.1-6.3 kHz / 8-16 kHz gap | -0.3 / -0.1 | +0.5 / +0.6 | 0 |
| Bass on-time | 0.53 | 0.49 | 0.52 |

Per beat (average gap to the real spectrum): Afropop 22: 2.39 to 1.66; Afropop 23: 1.81 to 1.77; Afroswing 32: 1.33 to 1.28; Afroswing 34: 1.42 to 1.57; Smooth 12: 2.52 to 1.98; Smooth 13: 1.57 to 1.69. **Four beats got closer, two (Afroswing 34 and Smooth 13) slightly further**: their keys, pad and lead were already quieter, so the cut takes them 0.7-1.7 dB below the real tracks at 500 Hz-2.5 kHz. The tonal part is still above the real tracks (3.7 dB at 1-3 kHz at the median) because I did not go all the way: the drum part in 400 Hz-1 kHz is still 2.4 dB short, and a bigger cut would leave a hole there.
The new beats are 1-2.6 LUFS **quieter** on their own (the melody is quieter); the before/after clips in the delivery are matched in loudness.

### Which instruments are in the real tracks
**Not established.** What the measurements can say: the real tracks' tonal energy lives almost entirely below 1 kHz (bass, low keys or guitar body, voice), and their drums are strong in the mids. What they cannot say is whether a log drum, a marimba, a kalimba, a harmonium or a whistle is in them. The Afrobeats styles still pick the same instruments as before (`js/templates-afro.js`: keys rhodes, guitar, dark keys, wurli, stab; pad warm, airy, strings; lead glass, vibes, kalimba, flute, whistle; pluck afro guitar, nylon, kalimba, bell pluck, kora, marimba; log drum classic). Those that are bright, metallic or that Afrobeats rarely has are the ones to remove if the real tracks do not have them; that needs your ears (see the questions in the delivery).

### Tests
- `tests/afrosound.test.js` (**82 checks**, Node): the new balance order, the shelf frequency and cut, the log-drum low-pass; on **no** other genre.
- `tests/e2e/bassreg.js` (**17 checks** in Chromium, real app): with Afrobeats the shelf sits at 1.3 kHz with -6 dB, the bed dips 4.5 dB at 900 Hz and the log drum low-pass is at 900 Hz; with another genre the shelf is back at 2.4 kHz with no cut and the log drum is open; plus the 14 checks of round 3.
- Whole unit suite: all 38 unit-test files pass. Browser checks `genrefit`, `keyask`, `fillpipe` and `bassreg` pass.
- `tests/mixdrift.js`: the Afrobeats log drum moved as intended (-11.8 and -2.3 dB in two runs; it is not one of the checked main tracks); the other main tracks of Afrobeats stay within their limits. It **still fails on Amapiano, Afro house and Trap bass**, exactly as the delivered v2.35.0 does: I ran the bass of Trap and Afro house on 8 random beats on both builds (medians: Trap -3.7 old, -3.6 new; Afro house -0.5 old, -0.7 new), so this is not from this round. The baselines are not touched.

### Files
Changed `js/engine.js`, `js/genrefeel.js`, `js/templates.js`, `tests/afrosound.test.js`, `tests/e2e/bassreg.js`, `README.md`, `sw.js`. Globals: none added.

### Honest limits
- **I cannot hear.** Measured, not listened to; the before and after of three beats are in the delivery.
- **Two of the four real tracks have a singer, one is mono.** The singer's notes count as "tonal" in the real tracks, so the real tonal levels above include voice; our beats have none. That means the real instruments are, if anything, even quieter than the numbers say, and it is part of why I stopped short of the real values.
- **The split into tonal and drum parts is an estimate** (it separates by shape in time and frequency, and a held hat or a short note can land on the wrong side).
- **The beat maker does not give the same beat twice from the same seed**, so only stored beats are compared. Six beats are a small sample.
- **Only the three default Afrobeats styles were measured;** the other five get the same settings without having been measured.
- **Not changed:** the instrument picks, the patterns, fills' 808 range, the snare backbeat, width, Afropop against Afroswing (still about 1.9 dB apart), other genres.

## v2.37.1 (Voice depth is off by default; the choice now sits under the finished mix, where each version can be heard and downloaded)

**Why.** After v2.37.0 the baritone compared the clips: the "before" (v2.36.0) sounded good, and the "after" sounded "like I was talking" instead of singing. v2.37.0 had turned Voice depth on by itself for every low male voice (the resonances moved down 1 semitone), and on his second take it had also removed the octave-up ghost layer. Both make a voice darker and plainer, which can read as speech. I had measured the result but cannot hear it, and my premise ("thin and young") was a guess from his first clips. He also said he cannot tell whether he needs the deeper sound at all, so it should be a choice made after hearing the finished mix.

**What changed.**
- **Nothing is applied by itself.** `MixBrain.depth` gives 0 semitones for no mode, "off" and the old "auto" (older saved settings). The first mix never moves the resonances.
- **The pre-mix Voice depth select is gone.** The choice is under the finished mix (`#mix-depth-pick`, shown by `js/mixui.js`): **As mixed**, **A touch deeper** (1 semitone), **Deeper** (1.5), **Much deeper** (2.5). The pitch never moves.
- **Each choice is a full, separate version.** Clicking one mixes again with the same settings (including the same fill decision) and only the depth changed (`window.VLMixDepth.choose` in `js/script.js`). Versions stay in memory: switching back to one already made is instant and gives the very same audio. "As mixed" is always kept, plus the two newest others (a phone's memory). Mixing again from the top starts a fresh set.
- **The player and the download follow the choice.** The file name says which version it is (`voxloop-master-24bit-deeper.wav`, or "My song - much deeper.wav" when you typed a name), so two downloads never overwrite each other. The buttons lock while a version is mixing, and a failed version leaves the mix above unchanged with a plain message.
- **A low voice is told where it is.** Autopilot's mix notes say: "Your voice is low. If it sounds light or thin to you, try Voice depth under your mix: it makes a deeper version you can play and download next to this one."
- **Not changed (waiting for his fresh ears):** the other v2.37.0 changes stay: heard-as-baritone register, the tone rules that keep a low voice's body, the lower low cut, and no octave-up ghost on a low voice in Auto, Subtle and Natural. If his ears say the ghost layer is part of what made the "before" sound sung, that is the next thing to put back for take 2.

**Also checked (no change needed).** He had picked C# Major (from BandLab) on his run. I re-ran both takes through the old and the new version with C# Major picked, and compared them with the F minor (Voxloop's guess) runs. Take 1 is heard as rapped, so it is never tuned in either key. Take 2 tunes the same 20 notes in the same way in both keys: the tuned voice is identical sample for sample, because F minor and C# major differ only by G against F# and he sings almost none (about 0% and 2% of his tuned notes). The final mixes differ by about -62 dB, far too quiet to hear. His singing sits about as badly in C# major as in F minor (about half his notes fall outside either).

### Tests
- `tests/lowvoice.test.js` (now 28 checks): the depth rules (nothing by itself; touch 1, deeper 1.5, much deeper 2.5; plain notes; unknown mode does nothing).
- `tests/e2e/lowvoice.js` (rewritten, 22 checks): a synthetic baritone through the real Autopilot; no depth change in the first mix; the old select is gone; the picker has its four choices; Deeper is a different sound of the same length with the right report line and file name; switching back is instant and gives the identical first mix; Much deeper works and at most the first mix plus two others are kept; mixing again starts over; no page errors.
- Unit suite: all files pass (`tests/latency.test.js` failed once under heavy load and passed three times alone; `js/latency.js` is unchanged since v2.36.0). e2e lowvoice, keyask, sizzlepipe, noisypipe, bassreg and producer-auto all pass.

### Files
`js/mixbrain.js`, `js/automix-vl.js`, `js/script.js`, `js/mixui.js`, `js/autopilot.js`, `index.html`, `css/style.css`, `tests/lowvoice.test.js`, `tests/e2e/lowvoice.js`, `sw.js`.

### Honest limits
- **I cannot hear.** The picker only gives you the choice; whether a deeper version sounds better is for your ears.
- **Each new version takes a full mix** (about as long as the first one), because the voice is mixed in with everything else. It is not a quick toggle the first time.
- **Still open:** take 1 is heard as "rapped" though it is sung, so it gets no tuning; the ghost layer for low voices is still off in Auto (see above).

## v2.37.0 (low voices: a baritone no longer comes out thin and young; a "Voice depth" control; the tone rules keep a low voice's body)

**Why.** A baritone covering a song said his voice came out "thin and young". He sent his raw takes (two phone recordings) and the cover beat (the original singer is in it). I ran the takes through the real Autopilot in a headless browser, step by step, and measured every stage. What I found:
- Voxloop called a baritone at 152 Hz **"tenor / low alto"** (the line between baritone and tenor sat at 150 Hz), so it handled a low male voice like a light one.
- The automatic EQ has **one tone target for every voice** ("leaner low-mids"), never adds body, and read this voice's strongest area (400-500 Hz) as too much: it cut 500 Hz by 3.2 dB and the multiband clean-up took up to 5.5 dB out of the low-mids. When the beat is busy around 300 Hz it cuts harder still, and a cover beat has the original singer in it.
- The **low cut sat at 98 Hz**, right under his lowest notes (about 125 Hz); a 12 dB/octave cut there takes 1.4 dB off those notes' fundamental.
- On the second take (heard as mixed singing and rapping) the **Resonance** step added an airy **octave-up ghost layer** 18.8 dB under the voice. That shimmer is the classic "young, light" sound, and it is the wrong choice for a low voice.
- His recording itself is bright: formants F3 near 2750 Hz and F4 near 3900-4080 Hz, sibilance near 8.1-8.6 kHz, 8-14 kHz only 21 dB under the body of the voice. That points to a lighter-sounding source (indicative only: see "Honest limits").
- **Not the cause:** the takes are raw (no tuning on them), and the pitch tuner and the clean step do not change the sound of the voice (the clean step only moves syllables and the level). On his takes Voxloop did not make the body much thinner (200-500 Hz about -0.8 dB against the whole voice); it simply did nothing to counter it, and it added the shimmer.

**What changed.**
- **Register and the low-male flag (`js/voiceid.js`, `js/fxbrain.js`).** Under 165 Hz is a baritone (was 150), under 105 Hz a bass; under **170 Hz the voice is a "low male voice"** (`lowMale`), and `range` is "low" there. A person's own "low voice" setting in the Voice control also sets it ("mid" / "high" clear it).
- **Tone rules for low voices (`js/studio.js` `planEq`, `multibandClean`; `js/fxbrain.js`; `js/mixbrain.js`).** Below 500 Hz a low voice loses at most 1.5 dB and may be given up to 2 dB of body (other voices: never given body, exactly as before). The multiband low-mid clean-up is limited to 2.5 dB (was 5.5) and starts later. The brain's own EQ chain limits cuts at 200-800 Hz to 1.5 dB and no longer carves more out of a low voice where the beat is dense around 300 Hz.
- **Low cut (`js/automix-vl.js`).** For a low voice the cut is 0.62 x the lowest note (98 Hz became 77 Hz on his takes), never below 60 Hz; other voices are as before.
- **No octave-up ghost on a low voice (`js/resonance.js`).** Auto, Subtle and Natural give a low voice no octave-up layer (the double and the echo stay); Bold still does what was asked.
- **Voice depth (`js/studio.js` `formantShift`, `js/mixbrain.js` `depth`, a new control in the Mix options).** Moves the voice's resonances (formants) **down without moving its pitch**: each short frame keeps its own harmonics and phases and only gets a smooth gain curve (the cepstrally smoothed spectral envelope moved down, divided by the envelope as it is). Frames that are mostly hiss are left alone, so "s" sounds stay crisp; silence stays silence; the level of the take is kept. **Auto** gives every low voice 1 semitone and everybody else nothing; **Off**; **Deeper** (1.5 st); **Much deeper** (2.5 st). It runs inside the vocal polish before the EQ looks at the voice, and the tone guard then compares against the voice as it is now, not the raw take's top end.
- The report says what happened in plain words: the voice is heard as a baritone, "Low voice: kept its body ...", and "Voice depth: this is a low voice (about 153 Hz), so its resonances were moved down 1 semitone ...".

### Measured on his takes
Long-term spectrum of the singing frames, same take, level-matched (body = 100-400 Hz, presence = 1-4 kHz; a higher number means a fuller, less thin balance):

| | Raw take | Voxloop v2.36.0 | Voxloop v2.37.0 |
|---|---|---|---|
| Body minus presence | +4.1 dB | +3.8 dB | **+5.8 dB** |
| Low cut | | 98 Hz | 77 Hz |
| EQ at 500 Hz | | -3.2 dB | -0.8 dB |
| Multiband low-mid clean-up | | up to 5.5 dB | up to 2.5 dB |
| Octave-up ghost on the second take | | yes (18.8 dB under) | none |
| Pitch | | | unchanged (+0.03 Hz on the take) |

On his take, 1 semitone of Voice depth gives about +1 dB more 125-200 Hz and about 2.5 dB less at 3-4 kHz; 1.5 semitones about +1.4 dB and -2.6 dB. No new roughness: the harmonics-to-noise reading went from 0.94 to 0.95. On a synthetic voice with a known throat change (a vocal tract 1 semitone longer) the shifted take lands at 0.95 dB RMS from the real longer-throat voice, against 2.08 dB for the unshifted take.

Before and after clips of his cover (level-matched, left channel only) are in `ab_voice/`.

### Tests
- `tests/lowvoice.test.js` (new, 27 checks): register and the low-male flag (including the person's own setting); the tone plan for low and other voices; the multiband limit; Resonance on low and other voices (Bold still octave); the formant shifter (closer to the true voice, pitch within 3 cents, level kept, a bigger setting moves further, hiss and silence untouched, mono-as-stereo, 0 semitones does nothing); one plain depth line; the depth decision (Auto / Off / Deeper / Much deeper); the brain's chain EQ over a busy beat.
- `tests/e2e/lowvoice.js` (new, 10 checks): a synthetic baritone through the real Autopilot twice (Auto, then Voice depth Off): heard as a baritone, low cut under the lowest note, the low-voice line, the depth line, no octave-up ghost, no page errors.
- `tests/e2e/make-assets.js`: a `sung_baritone` scenario.
- All 38 existing unit test files and the e2e files bassreg, keyask, sizzlepipe, noisypipe and producer-auto still pass. `tests/mixdrift.js` keeps its earlier, unrelated failures (Amapiano, Afro house, Trap bass); baselines untouched.

### Files
`js/voiceid.js`, `js/fxbrain.js`, `js/studio.js`, `js/mixbrain.js`, `js/resonance.js`, `js/automix-vl.js`, `js/script.js`, `index.html` (the Voice depth select), `tests/lowvoice.test.js`, `tests/e2e/lowvoice.js`, `tests/e2e/make-assets.js`, `sw.js`.

### Honest limits
- **I cannot hear.** Everything above is measured; whether the voice now sounds fuller is for your ears. If it is still too light, set Voice depth to Deeper or Much deeper; if it sounds too big or unnatural, set it to Off.
- **Auto does not guess the size of a voice.** A voice's size cannot be read reliably from one recording (the same throat read 1.03-1.21 depending on the pitch sung; see `js/voiceid.js`), so Auto gives every low male voice the same small amount and anything else is exactly what you pick. His recording's formants read 1-2.5 semitones high, but that is indicative, not a verdict.
- **A thin recording stays thin.** A phone mic held far away, a bright recording app or singing high in your range all make a voice light before Voxloop sees it. Closer to the mic (about a hand's width) adds body (proximity effect); that is the first thing to try.
- **Observations, not changed:** the first take is heard as "rapped" (66-76% sure) though it is sung over the cover, so no tuning or Resonance is applied to it; his notes sit about 5 semitones under the original singer (median 155 Hz against about 208 Hz) while the beat is read as F minor at only 50% sure, and only 48-63% of his notes fit F minor. Singing a fourth under the original against an unchanged beat will sound off-key whatever the EQ does. The key question card (v2.34.0) is the place for that; a "move the beat down to your range" option is not built.
- Female and high voices: untouched by every rule here.

## v2.38.0 (Autopilot now ends on a Finish page: listen, change timing, tuning, voice depth or vocal loudness, return to default, download)

**Why.** Autopilot makes the decisions, but the singer sometimes disagrees with one of them (his take 1 was read as rapped, so it was left untuned; a friend said a version "didn't flow with the beat"; a baritone wanted a deeper voice). Until now, changing any of that meant going back through the steps by hand. He asked for one page after Autopilot where he can pick what he wants, with a way back to exactly what Autopilot gave, and "good UI and UX, not random buttons".

**What it is.** When Autopilot finishes it opens the Finish page (`js/finish.js`, `js/finishcore.js`, `css/finish.css`) instead of the old "See my mix" card. The page has:
- **A player** (Web Audio, so a switch lands on the same moment). Once you have a version of your own, **Autopilot's / Yours** appears and both play at the same loudness (the same LUFS match the mix step uses), so you hear what changed and not what is louder.
- **Four controls**, each with what it does in one plain sentence, Autopilot's choice marked with a dot, what it costs in time, and a "Back to Autopilot's choice" link when you move it:
  - **Timing** (Off / On). Autopilot's own reason is shown ("a sung line breathes around the beat", or "turned this on and moved 181 of 230 syllable starts…"). It works both ways: if Autopilot turned timing on you can turn it off, and the other way round.
  - **Tuning** (Off / Light / Medium / Full = strength 0 / 40 / 70 / 100). The stop Autopilot chose keeps Autopilot's own strength exactly. A take Autopilot left untuned (read as rapped) can be tuned here, the way a sung take is (every sung note onto the key, line by line).
  - **Voice depth** (None / A touch / Deeper / Much deeper = 0 / 1 / 1.5 / 2.5 semitones, pitch unchanged), moved here from under the mix.
  - **Vocal loudness** (Much softer −3 dB / Softer −1.5 / As set / Louder +1.5 / Much louder +3). New. See below.
- **An apply bar** that says how many changes and about how long ("2 changes to apply · about 25 seconds"; "already made, switches at once"), shows which stage is running while it works, and offers **Return to default**.
- **Return to default** puts back exactly what Autopilot gave: its cleaned-up take, tuned take, mix and settings (never thrown away), instantly, with no new render.
- **A download card**: 24-bit or 16-bit WAV, named for what changed (`voxloop-master-24bit-deeper-vocal-louder.wav`), plus "Download Autopilot's version instead" whenever yours differs.
- **What Autopilot did** (the old details list), collapsed at the bottom, and **My steps** at the top left to go back to the steps. The Autopilot card has "Open the Finish page" to come back.

**Only what must run again runs** (`VLFinishCore.stagesFor / chooseDonors / planRender`). Timing redoes the clean-up, tuning and mix; tuning re-tunes and remixes (the cleaned-up take is reused); depth and loudness only remix (the tuned take is reused). A version that was already made is reused as it is. Any earlier version with the same timing supplies the cleaned-up take, any with the same timing and tuning supplies the tuned take. Time estimates come from how long Autopilot's own clean-up, tuning and mix took on this device (plus 4 s to put the result on screen).

**Memory.** Autopilot's version is always kept, plus at most 3 others (1 when `navigator.deviceMemory` ≤ 4), the one on screen counting as one of them. Versions share the buffers they have in common.

**Vocal loudness** (`opt.vocalTrimDb` in `js/automix-vl.js`, −9 to +6 dB) is applied right AFTER the level plan, on purpose. The level plan's job is to hold the voice at its target against the beat, so a trim fed through it would be undone, and a boost can be clamped by its no-clipping rule. Applied after, everything built from the voice (reverb, echo, harmony, the mid dip in the beat, instrument balance) follows the new level, and the master keeps the whole song at the same loudness (so "louder voice" means a different balance, not a louder file). The report says: "Vocal loudness: you asked for the voice 1.5 dB louder than Autopilot set it, against the beat."

**How the steps are re-run.** The page drives the same buttons Autopilot drove (`#prep-run-button`, `#tune-run-button`, `#automix-button`) with Autopilot's own clean-up options, the same fill decision and (for tuning) the same flags, so a re-render is the same code path as the first run. Autopilot records its baseline at the end of the run (`VLAutopilot.state.base`: the options used, the results, the stage times). `js/script.js` reads `VLState.finishAdjust` (depth, loudness) for the mix; it is cleared when you leave the page, so a mix you start by hand from the steps is a fresh mix. `window.VLMixShow(buffer, report, depth, quiet)` puts a made version back on screen. While the page is open the old picker under the mix is hidden (`html.finish-open`).

**If you change things in the steps by hand and come back.** The mix you made is shown as "Yours", nothing is reused from it, and Return to default still brings Autopilot's back.

**Not changed.** The octave-up ghost for low voices stays off (waiting for his fresh ears), take 1 is still read as rapped (the Finish page is the way around it: Tuning → Medium or Full), and the other open items stay open.

### Tests
- `tests/finish.test.js` (new, 35 checks): the choices and which one Autopilot's decision maps to; which stages a change forces; what is reused; the time estimates and how they are said; what changed (for the bar and the file name); how many versions are kept.
- `tests/e2e/finish.js` (new, 45 checks, real page at 400 px): Autopilot ends on the Finish page; every control marks Autopilot's choice; depth + loudness remix only (same tuned take, different mix, report lines, file name, A/B, matched loudness, playing and pausing); Return to default is instant and exactly Autopilot's; a made version switches back instantly; tuning Light and Off; timing flipped (everything re-run); after four versions Return to default is still exactly Autopilot's; cache limit; real WAV downloads (24 and 16 bit, changed and Autopilot's); My steps and the way back in; no page errors.
- `tests/e2e/finish_rap.js` (new, 10 checks): a take read as rapped: Autopilot left it untuned with timing on; the Finish page tunes it (Medium) and turns the timing off, and Return to default is untuned again and exactly Autopilot's.
- `tests/e2e/lowvoice.js` updated: it closes the Finish page ("My steps") before using the picker under the mix.
- Synthetic audio only: these check the wiring and the arithmetic, not how a voice sounds.

### Files
`js/finishcore.js` (new), `js/finish.js` (new), `css/finish.css` (new), `js/autopilot.js` (baseline, stage times, opens the page, "Open the Finish page"), `js/automix-vl.js` (`vocalTrimDb`), `js/script.js` (`finishAdjust`, `VLMixShow`), `index.html`, `sw.js`, `tests/finish.test.js`, `tests/e2e/finish.js`, `tests/e2e/finish_rap.js`, `tests/e2e/lowvoice.js`.

## v2.39.0 (backing vocals: recorded harmonies no longer clash, harmonies are glued under the lead, adlibs get echo throws and a look)

**Why.** A singer who records his own harmonies and adlibs in Studio said they clashed and made the whole song sound "very off". I rebuilt his case with a synthetic song (a lead, a harmony sung a diatonic third above it by a "second singer" a little late with its own vibrato, and a short adlib) and measured what Send to Pipeline handed over. Three real causes, in order of size:

1. **A recorded harmony was shifted up another third.** New Harmony lanes defaulted to "3rd above (in key)", and that interval was applied to the singer's own take too. A harmony sung 3–4 semitones above the lead arrived 6–7 above (a fifth or a tritone), which is exactly "off". Fixed (`harmonyDegreesFor` in `js/daw.js`): the lane menu now has **Auto** (the default). A lane with your own take uses it as you sang it; an empty lane still builds a 3rd above the lead; any interval you choose yourself is honoured. Projects saved before this keep working (a saved "3rd" with no choice flag reads as Auto).
2. **Autopilot added a harmony of your harmony.** On a sung vocal in a known key (R&B, Afrobeats, Amapiano) the Pipeline's Autopilot adds a quiet third-above harmony built from the whole vocal. With a Studio stack that "whole vocal" already holds the singer's harmonies and adlibs, so the added layer sang a third above those too. `AutoDecide.mixDecision` now takes `hasBacking` (Studio lanes beyond the lead) and adds nothing then; the Autopilot card says why.
3. **The tuner treats lead + harmony as one voice** (measured: it moves each voice 8–10 cents differently from how that voice needed to move, 27–37 at worst on the test song). That one is smaller and is not changed here (see "Not changed").

**Backing polish** (new `js/backing.js`, on by default, switch in the FX Rack → Autopilot pane next to Autopilot; applied when you Send to Pipeline, so Studio playback itself is unchanged):
- **Harmony bus.** All Harmony lanes are summed, treated once, and added back: it sits 1.5 dB under the lead while the lead sings and 1.5 dB over in the gaps (a 3 dB swing, so the average level is where the mix put it), with a 3.5 dB dip around 3 kHz only while the lead sings (so the lead's words stay in front); one gentle compressor and a touch of warmth for the whole bus (level neutral); one shared room (a reverb of its own, 13 dB under the harmonies, 20 dB when Autopilot already gave each harmony its room), dipping while the lead sings.
- **A harmony the app builds from the lead sounds like another singer** (Studio's empty Harmony lane, and the Pipeline's own added harmony). A built harmony has the lead's exact timing and vibrato. Now each phrase comes in 5–48 ms later (a different amount each phrase, changed only in the silences so nothing smears; 14 ms + 9 ms per extra layer, ±7 ms) and a drift of about 5 cents and a vibrato of about 7 cents at another rate are added. The test song's pitch moved 6 cents at most. Your own recorded harmony is never touched this way (it already is another singer).
- **Adlibs.** Each adlib lane has a **Look** menu: Auto, Clean, Echo throws, Radio / telephone, Wide chorus, Octave layer. Every look except Clean throws the end of each phrase back as an echo in time with the beat (1/8 dotted for "Echo throws", a lighter 1/8 under the others). An adlib take is usually one long recording over the whole song with silence between the adlibs, so the looks and the throw work **phrase by phrase** (`VLBacking.phrases`: sound separated by at least 0.3 s of quiet). Auto: a short spoken adlib (under 1.4 s, not held notes) gets the radio filter, a sung one gets the chorus, anything else the echo throw only. Octave layer is never picked by Auto (so the octave-up question for low voices stays on hold). If you already put your own echo or delay on a clip, Auto leaves it alone.
- **Pipeline Autopilot's own harmony** now has what it lacked: the later, drifting timing above, a room of its own, and it ducks under the lead.

**Not changed.** The Pipeline still tunes, tightens and mixes a Studio composite as one vocal (a bigger change: it needs the lead alone through the Pipeline and the backing carried as separate buses; measured above as the smaller factor). Studio playback is the raw lanes: the bus and the looks are heard once you send to the Pipeline. The rack has no chorus plugin yet (the Wide look is built in `js/backing.js`).

### Tests
- `tests/backing.test.js` (new, 45 checks): where the lead sings; the 3 dB duck swing and the presence dip; glue keeps the level and brings loud and quiet words closer; humanize (every phrase later within 5–48 ms, each by a different amount, same length and loudness, pitch within 12 cents); echo throw timing and tail; radio, chorus, Auto; adlib phrases in a long take; the bus notes; the Autopilot decision with `hasBacking`.
- `tests/e2e/harmony.js` (new, 23 checks, real page): the recorded harmony arrives a third above the lead and never a fifth; the lead reference travels; the bus sits lower under the lead (−0.9 dB average on the test song) and rings after phrases (+30 dB in the gaps); polish off says nothing about it; adlib throws ring after the phrase (−52 dB against −81 dB without) with Clean, Radio and Auto; a built harmony is 10–23 ms late, each phrase differently, still a third; and a full Pipeline Autopilot run adds its harmony later, with its own room and ducking.
- `tests/e2e/make-harmony-assets.js` (new) writes the test song. Synthetic audio only: these check the wiring and the arithmetic, not how a voice sounds.

### Files
`js/backing.js` (new), `js/daw.js` (`harmonyDegreesFor`, Auto in the Harmony menu, Look menu on adlib/tag lanes, `renderCompositeVocal` builds the bus and the looks), `js/autodecide.js` + `js/autopilot.js` (`hasBacking`), `js/automix-vl.js` (the Pipeline's harmony), `js/fxrack.js` (Backing polish switch), `index.html`, `sw.js`, `tests/backing.test.js`, `tests/e2e/harmony.js`, `tests/e2e/make-harmony-assets.js`.

## v2.40.0 (Tone Doctor: a boxy, dull, hissy take is corrected harder; Take match: it is pulled toward the clean take)

**Why.** Two singers sent their parts recorded on two different devices. One take (a phone) sat noticeably boxy, dull and hissy next to the other, and Autopilot barely changed it. Measured on the real takes, the cause was not low confidence (confidence on the problem take was 0.85 to 1.0): the EQ *asked* for 3 to 4 dB of cut in the boxy area and about 1 dB at the top, then two safety limits shrank it. A low voice (under about 170 Hz) could lose at most 1.5 dB below 500 Hz, nothing could be cut more than 1 dB above 5 kHz, and the top shelf could not come down at all. Those limits exist for good reasons (a baritone's body is not a fault; harshness is the de-esser's job), so they are not removed, they are relaxed only when the evidence says the take has a recording problem.

**What changed.**
- **Tone Doctor** (`diagnoseTone` in `studio.js`): reads the shape of how a take differs from the target curve, with no second singer needed. Boxy (excess 300-650 Hz), dull (missing 1.2-3.3 kHz) and hissy (excess 6-13 kHz) are each scored. One symptom alone is the voice and changes nothing; two or more together is a recording fault. `planEq` takes a new option, `toneDoctor`, which the brain now passes. On a diagnosed take a low voice may lose up to 3.5 dB below 500 Hz (was 1.5), the 5-8 kHz bands up to 4 dB (was 1), and the top shelf up to 3 dB (it could not come down). The total curve is still capped at 6 dB of cut. `fxbrain.js` turns a hiss finding into a bell at 5.5 kHz plus the air shelf, and says so in the plan ("Hissy on top").
- **Take match** (`planMatch` in `studio.js`, `apMatchTakes` in `fxrack.js`, new plugin **VL Match** in `fxrack-dsp.js`): after Autopilot has produced the takes, a lead (Main) take that was diagnosed with a recording fault is moved PART of the way (60%) toward the cleanest lead take (fewest faults, then the most singing). Never below 250 Hz, at most 4.5 dB down and 3 dB up, only when the two differ by 2 dB or more, and the overall level offset is removed first. Two clean takes (a verse and a chorus of one singer) are never matched. Each change keeps its undo step and is written to the clip's effects log ("Auto: VL Match (tone moved toward ...)"). `VLStudioAutopilot.lastMatch` reports what was done.
- **Level kept** (end of `apMatchTakes`): producing a take lowers its level by about the same amount on every clean take (7 to 9 dB here), but cutting energy from a boxy, hissy take lowered it about 4 dB MORE (13 dB instead of 9). Every other lane is levelled against the lead, so that moved the balance of the whole song. A corrected take is now brought back to the level change the clean takes got (never more than +6 dB), written to its effects log as "Auto: level kept".
- **Tests:** `tests/tonedoctor.test.js` (new, 19 checks). `tests/autopolicy.test.js` needed a policy line for the new plugin (`js/autopolicy.js`).

**Measured, end to end** (4 lead takes through the real Studio Autopilot; average dB gap to the other singer's tone, 200 Hz to 12.7 kHz, lower is closer): the problem take went from 5.2 and 6.5 dB to 3.9 and 4.0 dB on the original recordings. The other singer's takes did not change. Feeding it takes that had already been cleaned by hand did not make them worse. This measures tone only, not density or noise, and nobody has listened to it yet.

**Left out on purpose.** Beat bleed removal (the beat's bass leaking into a take): on the real takes it lowered the bass by only 0.4 to 1.6 dB in the singing parts, in a range the high-pass already handles, and the risk to a low voice's fundamental was larger than the gain.

### Files
`js/studio.js` (`diagnoseTone`, `planMatch`, `planEq` option `toneDoctor`), `js/fxbrain.js`, `js/fxrack.js` (`apMatchTakes`), `js/fxrack-dsp.js` (VL Match, `ORDER`), `js/autopolicy.js`, `tests/tonedoctor.test.js` (new), `README.md`.

## v2.41.0 (Song Doctor: Autopilot now checks what its own decisions did to the audio)

**Why.** Four things went wrong on one real song (two singers on two devices), and none of the existing brains could see them because each one decides and then moves on. (1) Studio's Autopilot hard-tuned a rapper's sung chorus; 25% of its voiced audio ended up perfectly flat (0.1% before), which sounds robotic, and nothing measured it. (2) The level every lead take is matched to was the FIRST lead take, so swapping in a slightly cleaned-up recording of one singer moved the other singer about 5 dB. (3) "Bring your work back" returned the raw takes, never the produced ones. (4) The producer check judged the whole mix against the beat, so one singer sitting 6 dB hotter than the other passed every limit.

**What changed.**
- **Song Doctor** (`js/songdoctor.js`, new, pure functions, no DOM). `robotScore` measures how much of a take's voiced audio is "locked" (pitch held under about 12 cents of wobble over 140 ms AND within 8 cents of a note; calibrated with the tune engine's own tracker: untouched chorus 1%, Autopilot-tuned 15%, synthetic natural voice 0.1%). `judgeTune` says keep / soften / drop in plain words. `relaxChain` backs the tuning off. `leadReference` is the median of the lead takes. `sectionBalance` finds stretches where the voice sits far from the song's typical level against the beat. `parseRanges` / `blendRanges` implement "tune only these parts".
- **Tune Guard** (`fxrack.js`, `guardedRun` inside `applyPlan`): after Autopilot tunes a take, the result is measured; a take the tuning made robotic is re-produced with the tuning eased off, then taken off if it is still robotic. The reason is written into the clip's effects log and `VLStudioAutopilot.doctor`. Two new switches in the Auto tab: **Tune in Studio** (off = Studio never tunes; the Pipeline's Tune step does it) and **Tune guard**.
- **Robust lead reference** (`daw.js`, `mainReferenceDb`, `leadTakes`): with two or more lead takes the reference is their median and no lead take is left "as recorded" on its own.
- **Autosave fix** (`daw.js` `snapshotProject`, `autosave.js`): a produced clip carries `original`, which holds an AudioBuffer for Undo; it cannot be stored, so every autosave of a produced project silently threw `DataCloneError` and the last good copy (raw takes) stayed. Fixed, plus a stuck `pending` flag could stop later saves and Autopilot now calls `VLAutosave.touch()` when it finishes. Restored takes keep their produced audio, effects log and "done" mark (Undo history is not restored).
- **Tune only these parts** (`tune.js` + a field in the Tune options): give time ranges such as `1:18-2:08`; the tuned audio is kept inside them and the vocal is left exactly as performed everywhere else, with 0.3 s fades.
- **Section balance** (`mixreview.js`): the producer check now lists stretches that sit 4 dB or more away from the song's typical level against the beat. Report only. It measures against the song's typical level, so when the louder singer is the majority it names the OTHER singer's stretches.
- **Tests:** `tests/songdoctor.test.js` (new, 35 checks), `tests/tonedoctor.test.js` (19, from v2.40.0).

**Measured, on the real song** (full Studio Autopilot with the new Jace files, the very case that used to shift the balance): every section within 0.6 dB of the version the singer preferred, same loudness (-14.4 LUFS); the chorus the old Autopilot made 17.5% robotic-flat is 0.0%. The old Autopilot with the same files measured 5 dB off.

**Not done.** The Finish page still has only timing, tuning (off / light / medium / full), voice depth and loudness: no tuning-feel sliders, no per-lane backing levels or dips, no alignment card. `tests/beat1`, `key`, `keyhard`, `keystart` and `tuneexact` take longer than 100 s and were not run to completion before or after these changes.

### Files
`js/songdoctor.js` (new), `js/fxrack.js`, `js/daw.js`, `js/autosave.js`, `js/tune.js`, `js/mixreview.js`, `js/studio.js` and `js/fxrack-dsp.js` / `js/fxbrain.js` / `js/autopolicy.js` (v2.40.0 Tone Doctor and VL Match), `index.html`, `tests/songdoctor.test.js` (new), `README.md`.

## v2.42.0 (Song Doctor: takes are judged against a target for this style of beat, a fault catalog, and loudness-over-the-beat balance)

**Why.** Voxloop's take match (v2.40.0) copied the cleanest take. That is only right when the cleanest take is itself good: on the real song the "reference" singer was FARTHER from the app's own target tone than the singer being fixed (4.3 and 6.2 dB against 3.4 and 4.8), so matching copied his flaws. The singer asked that each take be judged against what a vocal should sound like over the beat, so both singers improve and the result does not depend on who happened to be imported.

**What changed** (`js/songdoctor.js`, `js/fxrack.js`, `js/daw.js`, `js/fxrack-dsp.js`, `js/mixreview.js`, `js/listencheck.js`).
- **Targets per style** (`STYLES`, `targetFor`): a tone curve (the app's existing curve plus per-style offsets for rap, trap, R&B, Afrobeats, Amapiano, universal), a loudness-over-the-beat window, a dynamics window and a noise limit. THE NUMBERS ARE ESTIMATES: the base curve is the one Voxloop already used; the offsets and windows are starting points from how these styles are generally mixed and from one finished song the singer approved. They are plain constants, marked as such in the report, so they can be calibrated.
- **Fault catalog** (`takeStats`, `diagnose`): muddy, boxy, nasal, harsh, thin, dull, airless, hissy (tone, from the deviation from the target); sibilant, noisy, mains hum (50/60 Hz), rumble, DC offset, clipped, very quiet, very uneven, already squashed (from the recording itself). Each fault has a severity and states plainly whether Voxloop corrects it or only reports it. Corrected: tone faults, hum (notch at the fundamental and three harmonics), rumble and DC (high-pass). Reported, never claimed as fixed: noise, clipping, squashed, very uneven, very quiet; sibilance is left to the De-Esser.
- **Planning the takes together** (`planTakes`): each take is moved toward the target and toward the other takes. `alpha` (how much to trust the target) is 1 for a single take and otherwise grows with how far the takes, together, are from the target, measured on the WORST three-band stretch (a boxy or dull take has one bad region, which an average over all bands hides). A take only ever moves toward the target; the others decide how far. So a take already on target is never dragged toward a worse one, and two takes that agree with each other but are both boxy are both corrected. Gains are capped (4.5 dB down, 3 dB up), never below 320 Hz, and a noisy take is never boosted at the top.
- **Doctor pass** (`apDoctorPass` in `fxrack.js`, replacing the v2.40.0 take match): measures every lead take after production, diagnoses it, plans, applies the VL Match step, keeps the level, then balances. Everything it found and did is in `VLStudioAutopilot.report`. It works on a single lead take too (judged against the target alone).
- **VL Match** gained a high-pass and a hum notch.
- **Balance** (`voiceOverBeatDb`, `planBalance`, `daw.js` `beatTrimDb`): the loudness of each lead take OVER THE BEAT (300 Hz-4 kHz band against the same band of the beat, where the voice sings) is brought together with a lane trim (up to 6 dB, never on a lane set to Keep or Mute). Only the RELATIVE balance is meaningful at this stage: the Pipeline's mix raises the whole vocal by an amount not known yet (lane-level voice-over-beat reads about -7 dB on a song that ends at +8), so the style's loudness window is NOT applied here.
- **Section balance** (`sectionBalance`, in the producer check): given the style, the loudness window decides who is off. Without it the median did, so when the louder singer was the majority the QUIETER singer's stretches were flagged. On the real Ravage-hot render the window version flags the hot stretch. Still report-only: at that point the voice is not on its own track.
- **Tests:** `tests/songdoctor_targets.test.js` (new, 50 checks); `tests/songdoctor.test.js`, `tests/tonedoctor.test.js` updated.

**Measured on the real song** (Studio Autopilot on the singer's new Jace files and the Ravage takes). Distance to the app's generic tone target (average dB, 200 Hz-12.7 kHz): Jace 3.5 and 3.7 before the Doctor pass, 2.2 and 2.5 after; Ravage 4.3 and 6.2 before, 3.4 and 4.3 after: both singers moved toward the target. In the finished master the average tone gap between the two singers' sections went 3.45 (first version), 2.84, 1.88, now 1.68 dB (the beat alone accounts for about 2.3 dB of any such gap). The balance matches the version the singer preferred within 0.6 dB per section at -14.4 LUFS, and the robotic-flat share of the sung chorus stays 0.0%.

**Not done.** The style window is not applied to a finished mix automatically (it is only used to REPORT); there is no automatic fix for a section the producer check flags, because the Pipeline keeps one mixed vocal. Noise, clipping, squashed and very uneven takes are reported only. Adlib, tag and harmony lanes are not corrected. The Finish page is unchanged. The targets have not been calibrated against a library of finished records. Nobody has listened to these results yet.

## v2.43.0 (timing no longer skips a quarter of a verse, per-take tuning, backing-lane clean-up, a translation check, undo after a restore, a real-stems check)

**Why.** The previous version still left 180 of 689 syllables "as groove" because they sat more than 46 ms from a 16th-note line, the tuning could only be limited by time ranges, and several fixes only reached the lead takes.

**What changed.**
- **Timing** (`prep.js`, `planTiming`). Measured on the real verse, the 141 syllables the old planner skipped were not groove: their distance from the line was spread evenly from 46 to 76 ms (half a 16th is 77 ms), i.e. they were mostly 32nd-note syllables. The planner now (1) looks at the grid locally and lines a stretch up with a 32nd or triplet grid when it fits clearly (at least 85% of its neighbours within 30% of a step AND 25 points better than 16ths; random scatter fits any grid 60% of the time, so a looser bar would force loose rapping onto a grid), (2) slides a phrase that is consistently late or early onto the grid (up to 90 ms, with a ramp long enough for the 20% stretch limit), (3) moves a syllable almost exactly halfway between two 16th lines onto the 32nd line (15 ms at most), and (4) pulls any other syllable 40% of the way toward the nearest line (45 ms at most). Nothing but the very first syllable is left alone. On the real vocal: typical slip 21 ms to 5 ms, largest move 36 ms, typical move 14.5 ms; of the 141 skipped syllables 65 now sit on a 32nd line and 5 are on no grid line at all. The report says how many were handled each way. `phraseFix:false` restores the old behaviour. `tests/timing.test.js` (new, 22 checks).
- **Tune these takes** (`daw.js`, `tune.js`, `index.html`): at hand-off Studio records when each lead take is singing (`VLSongDoctor.activityRanges`); the Tune step lists the takes with tick boxes, and an unticked take keeps its pitch exactly as performed. Typed parts ("Tune only these parts") take priority. The list is rebuilt at every Send from Studio.
- **Backing lanes** (`apDoctorPass`): adlib, harmony and tag lanes get the same measuring, but only clear faults are acted on (a tone fault of at least medium severity, hum, rumble, DC), at half strength, and their level is left exactly as it was.
- **The Doctor pass is safe to run twice**: takes it already handled are marked (`doctored`) and skipped; the balance is recomputed over all lead takes.
- **Translation check** (`VLSongDoctor.translation`, producer check): mono loss, loss on a phone speaker (nothing under about 150 Hz), sub-bass share (car boom) and stereo width, measured on the finished mix. It cannot hear a phone or a car; it reports. On the real master: 0.1 dB mono loss, 2.3 dB phone loss, sub share -8.5 dB (the boom limit is -8), nothing flagged.
- **Undo after a restore** (`autosave.js`, `daw.js`): the take as recorded travels with the autosave, so "Reset to original" works after "Bring it back". Step-by-step undo history is still not restored.
- **tools/realstems-check.js** (new): runs the real app in a headless browser on a folder of real stems and asserts no lead take is left robotic, none ends up farther from the style target than it started, the lead takes sit within 3 dB of each other over the beat, and the page throws nothing. On the real song every check passes (worst tone stretch before to after: 8.4 to 3.9, 10.3 to 4.4, 12.7 to 8.4, 11.6 to 5.1, 13.1 to 7.1 dB; takes 0.4 dB apart).

**Measured on the real song** (full render): every section within 0.5 dB of the version the singer preferred at -14.4 LUFS; the sung chorus 0.0% robotic-flat; the Pipeline's timing report: 717 of 717 syllable starts handled, typical slip 22 ms to 5 ms.

**Tests.** `timing.test.js` (22), `songdoctor.test.js` (48), `songdoctor_targets.test.js` (50), `tonedoctor.test.js` (19) are new or updated. Every test except five slow ones was run to completion and passes (six took longer than 95 s when run six at a time on a one-core machine and passed when given more time). Of the slow five, `key.test.js` passes in full (164 s); `keyhard`, `keystart` and `tuneexact` showed only passes in the 275 s before they were stopped; `beat1` printed nothing in that time.

**Not done.** A flagged section is not fixed automatically (the Pipeline keeps one mixed vocal). The noise, clipping, very quiet, very uneven and already-squashed faults are reported, not repaired. Beat-bleed removal was left out: on the real takes it lowered the bass by 0.4 to 1.6 dB, in a range the high-pass already handles. The Finish page is unchanged (no tuning-feel sliders, backing-level, dip or alignment cards). Style targets are estimates, not measured from a library of records. Nobody has listened to these renders.

### Files
`js/prep.js`, `js/songdoctor.js`, `js/fxrack.js`, `js/daw.js`, `js/tune.js`, `js/autosave.js`, `js/mixreview.js`, `js/finish.js` (card text), `index.html`, `tools/realstems-check.js` (new), `tests/timing.test.js` (new), `tests/songdoctor.test.js`, `README.md`.

## v2.43.1 (smoothness report, after a listener said a mix "was not smooth, like shaking")

**What was tested** (each stage on its own, with the pitch tracker's errors excluded: readings more than 60 cents off the local trend are octave slips, and without that a harmless stage looked like it tripled the wobble). None of these added measurable shake: the timing warp (clean synthetic singer: fast pitch wobble 1.8 cents before, 2.0 with the old plan, 1.9 with the new; real Jace takes: under 1.1 cents; loudness wobble unchanged), the tuner (no added fast wobble; it reduces natural vibrato, 19 cents untuned to 17 with the last render's settings, 5 when hard, and slightly increases abrupt pitch steps, 23 to 29 a minute), the Studio effects chain on the real Jace takes (pitch flutter 8.3 to 4.6 and 6.4 to 4.9 cents, loudness wobble 0.9 to 0.9 and 0.3 to 0.3 dB), and the Pipeline's noise clean-up (fast wobble 4.4 to 5.9 cents, loudness 0.96 to 1.07 dB once tracker errors are excluded; a first measurement without that exclusion showed 4.4 to 51 cents and was a measurement artifact).
**What was found.** Raw, Jace's takes wobble about 16 cents at vibrato speed (a synthetic natural singer: 19) and 4 to 7 cents above 8 Hz; Ravage's sung chorus is roughly twice as unsteady (18 to 25 cents at vibrato speed, 12 to 18 at 8-12 Hz, 19 to 25 at 12-30 Hz, about 2 dB of loudness wobble). The Studio step's hard tuning used to steady that chorus; it was turned off because it sounded robotic, so the chorus is now left as performed. Whether that is what the listener heard is not known.

**What changed** (`js/songdoctor.js`, `js/fxrack.js`, `tools/realstems-check.js`, `tests/songdoctor.test.js`, 55 checks). `VLSongDoctor.smoothness` measures a take's pitch wobble at 4-8, 8-12 and 12-30 Hz and its loudness wobble, inside steady voiced runs of at least half a second, with a minimum of 2 s of such voice or no verdict. `compareSmoothness` names a lead take whose wobble at 8 Hz and above is at least twice the others' (and over 12 cents) or whose loudness wobble is at least twice the others' (and over 1.5 dB). The Doctor pass records both in `VLStudioAutopilot.report.smoothness` (with the take's wobble as recorded for any take it names); nothing is changed.

**Limits.** Only about 2 to 3 seconds of a fast rap take hold a steady note long enough to be measured, so on the real song only one of five lead takes produced a number: the check speaks about sung or sustained material, not rapid delivery. The thresholds were calibrated on a synthetic singer and one real song. The pitch tracker cannot read the finished masters through the beat, so a finished mix cannot be measured, only the takes before the mix. Whether a take is "shaky" or simply a voice is not something a number decides.

## v2.43.2 (Vocals: Auto / Sung / Rapped)

**Why.** On the real song nobody rapped, but Voice ID read the vocal as "rapped", so the Pipeline left the whole vocal untuned and tightened its timing to a rap grid (73% of the singing on the key).

**What changed.** A "Vocals" picker next to "Send mix to Pipeline" in Studio (`index.html`, `js/daw.js`): Auto-detect (default, unchanged), Sung or Rapped. The choice is `VLState.voiceOverride`, read by `VLMixBrain.profile` (`js/mixbrain.js`) so it beats the measurement everywhere the Pipeline decides tuning, timing and mix. With Sung, the Tune step also pulls fast "talk-sing" notes onto the key (`js/tune.js`, `spokenSung`).

**Measured on the real song:** on-key share 73% before, 83% after; timing tighten off (a sung line breathes). 21 of 42 lines are still reported as rap-like by the line-by-line listener and left as performed; not changed yet. Nobody has listened to this.

**Detection (added after the singer confirmed nobody rapped; Jace only opened with fast singing).** Voice ID called a song of fast melodic singing "rapped" (scores 0.12 to 0.33; about 5 syllables a second, few notes of 0.22 s or more). Test raps score 0.00 to 0.04, so `voiceid.js` now says "rapped" only at 0.08 or below; everything between that and 0.68 is "mixed" (tuned line by line, rap-like lines left as performed). Auto-detect on the real song: "mixed", 337 notes tuned, 85% on the key (was 73%). Voice ID tests 11/11, brain, lowvoice, spoken, tonedoctor pass. Calibrated on one real song plus synthetic voices; no real rap clip has been tried.

**Backing vocals sit back, and the lead reference sees every lead lane (v2.43.2).**
- *Found on the real song:* adlib lanes sounded almost entirely UNDER the lead (96 to 99% of their time), at only 6 dB below it, so they read as "many vocals, one a bit quieter" and two takes of the same words beat against each other. And the "lead on its own" reference (what the harmony duck and Pipeline balancing follow) held only the first "Main vocal" lane of five, so most of the lead was invisible to both.
- *`VLBacking.sitBack` (`js/backing.js`), called from the composite render (`js/daw.js`):* an adlib or tag clip that sounds while the lead sings for 25% or more of its time goes up to 4 dB further back (in proportion to the overlap), 1.5 dB more if the lane runs for over a third of the lead's time (a double rather than an adlib), and ducks under the lead like the harmony bus (4 dB swing, 3.5 dB dip at 3 kHz). Lanes whose level you set by hand keep it. Overlap is judged with a generous lead measure (quiet phrases count), the duck with the normal one. The Studio report says what it did per lane.
- *`renderLeadReference`:* every lead lane in the mix, each at its mix level and with its drawn rides (one lead lane behaves as before).
- *Real song:* all three adlib lanes treated (5.5 dB each), harmonies duck under the whole lead.
- *Tests:* `tests/backing.test.js` section 4 (gap adlib untouched, overlapping layer further back and ducked, long double further back, no lead = nothing, timeline position, quiet-phrase measure). Whole suite run in pieces: no failures; `keyhard` and `beat1` are too slow to finish here.
- *Not done:* nobody has listened to it, and the "shaky held notes" safeguard (flag stacked takes that beat) is still to build.


## v2.44.0 (backing vocals are now actually treated as backing vocals: two bugs that left them in the middle, and a mistake of mine)

**Why.** A singer said the backups, harmonies and adlibs sounded like "many vocals but slightly lower", with the effects a backing part should have missing. The app has a design for backing parts (a harmony bus that ducks and carves under the lead; adlib looks: echo throw, radio, wide chorus; a widening step in each backing chain), so this was checked on the real takes before anything was changed.

**What was found and fixed.**
1. **The Imager did nothing to a mono recording saved as a stereo file** (`fxrack-dsp.js`, VL Imager). Its mono path (a short delay spread) only ran for files with ONE channel; identical left and right channels (Voice Memos, phone recorders, most home recordings) took the stereo path, where the side signal is zero, so nothing was widened (measured on real adlibs: side energy stayed at -228 to -241 dB at 140% and at 190% width). Channels that differ by under 1% of the power are now treated as the mono source they are. Result on the real adlibs: side over mid -3.7 dB, and summed to mono the part loses 0.0 to 0.3 dB.
2. **The Hall reverb summed any stereo input to mono first** (`fxrack-dsp.js`, VL Hall). The dry signal came out identical in both channels, so the width the Imager or the Doubler had just given a backing part was removed (adlib chain: -3.9 dB side over mid before the Hall, -18.4 dB after; harmony: the Doubler's width lost the same way). The dry signal now keeps its channels and only the SEND to the reverb is the mono sum, so the reverb sounds as it did; a mono lead comes out exactly as before (-18.4 dB either way).
3. **A mistake of v2.43.0.** The backing-lane pass pulled adlib, harmony and tag lanes toward the LEAD's tone target. That is the opposite of what the app's own harmony logic does (a little less presence, a darker top, so the lead's words stay in front) and made them sound more like extra copies of the lead. The backing pass now repairs recording faults only (hum, rumble, DC offset); tone faults on backing parts are reported, not touched.

**Measured on the real song, in the real app.** After the Studio step the lead is in the middle (side over mid -35.6 dB) and the backing lanes are wide (adlibs -4.7 and -5.4 dB, tag -5.0 dB, harmony -3.1 dB); before the fixes they sat at -22 to -27 dB, practically mono. In the finished master the side energy over the middle went from -18.7 to -15.5 dB over the whole song (Ravage's verse section -20.1 to -14.9, the intro and harmony section -16.1 to -12.8), 0.12 dB lost in mono, balance within 0.8 dB of the version the singer preferred at -14.5 LUFS, 0.0% robotic-flat. `tests/backing_width.test.js` (new, 7 checks).

**Not done.** A mix of this kind still has things a producer would normally do to backing parts that the app does not: panning backing lanes left and right (lanes have no pan), ducking adlibs (only harmonies duck) under the lead, and a different EQ shape per role for adlibs. Which adlib look the Auto setting picked for each lane in the final render was not checked. The width comes from the app's existing widening values and has not been listened to: -4 to -5 dB side over mid is wide.

### Files
`js/fxrack-dsp.js` (Imager, Hall), `js/fxrack.js` (backing pass), `tests/backing_width.test.js` (new), `README.md`.

## v2.44.1 (merge: width fixes of v2.44.0 + Vocals picker, rap-detection cutoff, backing sit-back, all-lead reference, backing budget)

- v2.44.0's `fxrack.js` / `fxrack-dsp.js` (stereo-as-mono recordings widened; Hall keeps width) merged unchanged with v2.43.2's `index.html`, `daw.js`, `backing.js`, `mixbrain.js`, `tune.js`, `voiceid.js` changes. No file was changed by both.
- **Backing budget (`VLBacking.backingBudget`, called from the composite render in `daw.js`):** sit-back looks at each lane alone; the budget looks at all backing layers together. While the lead sings, if the summed power of the adlib and tag layers (at their mix gains) is typically closer than 6 dB to the lead, they all get a shared cut of up to 4 dB (lanes whose level you set by hand are left alone). So stacking more layers can never swamp the lead. The Studio report says what it measured and did. Tests: `tests/backing.test.js` section 5.
- **Real song, Auto-detect with no manual labels:** read as "mixed", 404 notes tuned, 89% on the key (73% before), -14.4 LUFS, adlibs sit 5.5 dB further back each, backing layers together -15 dB under the lead (within budget), mono sum loses 0.08 dB, side energy 3 to 4 dB under v9's. Nobody has listened to it.
- **Not done:** the quiet intro (first 9 s sit 8.4 dB under the rest; reported, not fixed); no panning of backing lanes; adlib-specific EQ shape; "keyhard" and "beat1" tests are too slow to finish in the build environment.

## v2.44.2 (robotic and glitchy tuning on a song of fast melodic singing)

- **Reported by the singers' own ears on v10:** robotic phrases in Ravage (a few stand out strongly, milder elsewhere) and Jace "went weird".
- **Measured** (the Pipeline's vocal before vs after its tune, phrase by phrase): at 73.5 s in Ravage's chorus the tuned pitch sat at about 3x the sung one for 0.2 s (a glitch); Jace's second verse (98 to 106 s) was moved 30 to 50 cents with extra pitch steps.
- **Cause found:** for a vocal read as "mixed", Autopilot asked for "exact landing" (every sung note snapped to the middle of its key note in 25-30 ms at full strength). On fast melodic singing that stair-steps. `autodecide.tuneDecision` now gives "mixed" the natural tune (line by line, 75% cap, no exact landing); clearly sung vocals are unchanged. `tests/tuneexact.test.js` section 6 changed on purpose to say so.
- **Safety net, `VLSongDoctor.phraseGuard`, called after the tuner in `js/tune.js`:** every second of the tuned vocal is compared with the sung one; a phrase goes back exactly as sung (0.06 s fades) if a run of frames moved over 150 cents (a glitch), or tuning added 2+ pitch jumps a second, or it was moved 25+ cents (median) and became flatter. The recap says which stretches went back. `tests/phraseguard.test.js`.
- **Real song after the change:** no window shifted over 300 cents (was one at 1240); Jace's second verse median shift 0 to 50 cents (was 30 to 50, p90 70 vs 90-100); 371 notes tuned, 86% on the key (v10: 404, 89%).
- **Not verified:** nobody has listened; the recap of this run did not yet print the phrase-guard line (added right after), so it is not known whether the guard reverted anything on this run. Still not done: the quiet intro (8.4 dB under the rest), backing-lane panning, adlib EQ shape.

## v2.44.3 (backing lanes and mixed takes were left untuned by Studio's own Tune Guard)

- **Found on the real song (Studio's Tune Guard log):** the Studio tuner used "exact landing" (every note snapped to the middle of its key note in 25-30 ms, full strength) on every lane. The Tune Guard then measured 15 to 29% of the voiced audio "perfectly flat" (robotic) on Adlib, Adlib 2, Adlib 3, Main vocal 2 and 3 (both Ravage leads) and took the tuning OFF altogether; "soften" kept exact landing, so it rarely passed. Result: the adlibs and Ravage's lanes arrived at the Pipeline essentially untuned. Separately, an adlib / harmony / tag is short-syllabled by nature, so Voice ID read it as rapped (tuning off) and the line-by-line listener took its lines for rapped lines (left as sung).
- **Changes:** `fxbrain.js`: exact landing only for a clearly SUNG lead with held notes (`prof.sustained >= 0.5`); everything else gets landing "natural", 75%, the style's own speed. Adlib / harmony / tag lanes are never auto-read as "rapped" (read as "mixed") and are tuned throughout (`lines: "off"`); the Vocals picker (Sung / Rapped) now also decides Studio lanes the moment it is changed, not only at send. `songdoctor.relaxChain`: an eased-off tune no longer keeps exact landing, and there is a second, "gentle" step (amount 40%, speed 120 ms+, wobble kept) tried before the tuning is dropped (`fxrack.js` `guardedRun`). Tests: `tests/songdoctor.test.js` (new section), `tests/tuneexact.test.js`, `tests/phraseguard.test.js`.
- **Measured (real song, Studio stage):** Tune Guard now keeps every lane (1 to 6% flat) instead of dropping 5 of 9; Ravage adlibs at the start of his part: on the key 74% -> 82%, pitch jumps per second 10.8 -> 5.8. The harmony lane did not improve (in key 78% -> 74%; its notes are chosen to fit the lead, not the key).
- **Pipeline recap, whole song:** 89% of the singing on the key (v11: 86%); the phrase guard sent 17 stretches back as sung (0:11, 0:19, 0:46, 1:06, 1:13, ...), which means those are untuned. Nobody has listened to it.
- **Still not built:** voice detection is one label for the whole song, not per singer (Jace's fast opening scores 0.12, next to the "rapped" line at 0.08); the quiet intro (8 dB under the rest); panning of backing lanes; an adlib-specific EQ shape.

## v2.44.4 (per-lane Tuning and Pan; the "quiet intro" is mostly the beat)

- **Lane menu "Tuning": Auto / Off (as sung) / Light (40%) / Natural (75%) / Full (snap to key).** Changing it after Autopilot redoes only that lane from the take as recorded (`VLStudioAutopilot.retuneLane`); the rest of the lane's chain (EQ, comp, widener, room) is rebuilt as before. Off = no tuning and no pitch editor; Light / Natural = no pitch editor and a natural landing; Full = exact landing at 100% whatever the take is. A lane with notes fixed by hand is never touched, and the Tune Guard does not overrule a mode the person picked (`userMode`). The lane's `tuneMode` reaches the brain through `listen(... tuneMode)` (`fxbrain.js`). Measured in the real app on an adlib lane: Auto = Pitch Editor + Tune 75% natural; Off = De-Esser, EQ, Comp, Imager, Hall, Limiter; Light = Tune 40% natural; Full = Pitch Editor + exact Tune. `tests/tunemode.test.js`.
- **Lane menu "Pan" (adlib, tag and other non-lead, non-harmony lanes):** Left 75 to Right 75, equal-power, applied in the mix sent to the Pipeline (`daw.js`, `place()`); stereo takes keep their width around it. Measured: an adlib-only composite panned Left 75 is 13.3 dB louder in the left channel than the right (centred: 0.95 dB). Harmony lanes (a shared bus) are not pannable yet.
- **The quiet intro is mostly the arrangement:** the beat alone is 6.7 dB quieter in its first 9 s than in the rest; the v12 master is 8.4 dB. Only about 1.7 dB is the vocal, so nothing was changed (raising it would fight the build-up).
- **Not done:** voice detection per singer (still one label for the song); an adlib-specific EQ shape; harmony-lane pan; panning/tuning controls in the Pipeline's Finish page (the Pipeline's own per-take tuning tick boxes still exist).

## v2.44.5 (per-singer voice verdict; a test page; what a clean end-to-end run showed)

- **Per-singer voice detection:** Studio now remembers what each LEAD lane sounds like on its own (`lane.voiceInfo`, from the lane's own listen), the Pipeline's profile combines them (`VLSongDoctor.singerVerdict`): a lane that is clearly rapped is left as performed (unticked in "Tune these takes"), the others decide the song's label (all sung = sung, anything else = mixed), all rapped = rapped; one judged lane, or a Vocals choice by the person, keeps the whole-song label. The recap says it ("Judged singer by singer (...)"). `tests/singerverdict.test.js`.
- **Clean run on the real song (Auto-detect, no manual labels):** Jace verse 1, Jace verse 2, Ravage chorus, Ravage verse and the intro all read "mixed", so the song reads "mixed", nobody is skipped, natural 75% tune line by line, 89% on the key, -14.5 LUFS, adlibs 5.5 dB further back and ducked, harmonies ducked under the whole lead, per-lane Tuning and Pan available.
- **Finding, not fixed:** the line-by-line listener (PhraseBrain) still calls about 16 of 36 lines "rapped" (including Jace's second verse, 1:45 to 2:07) and leaves them as performed, although every lane reads mixed and the singers say nobody rapped.
- **Finding, not fixed:** on this song the Pipeline's tune of the whole composite produces pitch jumps of about an octave in many stretches (the app's own tracker sees >400-cent differences in 17 stretches, 89 of 132 s; one at 73.5 s measured 3x the sung pitch). The phrase guard puts all of them back as sung, so the Pipeline stage changes little (independent check, pyin on sung vs tuned: 62% within 25 cents of a C-major note both before and after). The glitch threshold was raised from 150 to 400 cents (150 flagged ordinary key-snapping); it made no difference here, so the octave jumps are real. Likely cause: the tuner follows one pitch in a composite that also holds backing parts; Studio's per-lane tuning (one voice per lane) is the reliable one.
- **Test page:** `voxloop-studio-v2_44_5-test.html` is the whole app in one file (samples and the service worker left out), for use inside a Claude chat.

## v2.44.6 (octave blips: Auto no longer moves octaves on a vocal of several singers; the phrase guard sees octave jumps)

- **Found:** on the real song Autopilot's octave check read the whole composite ("your voice sits around B3, E2 to E4"; two singers, an octave apart by nature) and raised "22 of 22 lines" one octave. What it actually moved were short low notes, which came out as 16 octave-high blips (0.1 to 0.26 s each, 2.7 s in all, exactly +1200 cents) between 0:04 and 1:56: in Jace's opening, in Ravage's verse and chorus (1:06, 1:13), and in Jace's last lines.
- **Also found (my own bug, v2.44.2 on):** the phrase guard compared the tuned vocal with the take as recorded instead of with what the tuner was given after the octave move, and used the octave-correcting tracker, so it put back about 89 of 132 s of the song as sung and never saw the real octave errors. Both fixed: it now compares with `original || vocal` (what the tuner received) and uses the raw tracker (`trackPitch`).
- **Changes (`js/tune.js`):** Octave "Auto" does nothing when the vocal has two or more singers (`S.singerLanes`), and says so in the recap; "Raise one octave", "Lower one octave" and "Off" in the Octave menu of the Tune step still work by hand. The phrase guard fix above.
- **Measured (independent pyin check, sung vs tuned):** octave-size stretches 16 (2.7 s) -> 1 (0.1 s, a +2440 cent burst at 0:04.4 that is in every run and is not from the octave step); stretches put back by the guard 17 (89 s) -> 10 (10 s). Nobody has listened to it.
- **Where a person edits octaves after Autopilot:** the Tune step's "Octave" menu (Auto / Raise one octave / Lower one octave / Off), then run Tune again; this is for the whole vocal, not per lane.

## v2.44.7 (boom, box and harshness checked and fixed; timing on for mixed vocals)

- **Measured on the real song's five lead lanes (Voxloop's own tone target for the style, "rap", dB over the target, before -> after Autopilot):** boxiness (320-650 Hz) +7.3/+9.4/+0.8/+3.0/+3.8 -> +1.8/+2.0/+1.0/+1.7/+1.6; sibilance (5-9 kHz over 2-4 kHz) +8.7/+9.7 on the two Jace lanes -> +2.3/+3.9; hiss (6-13 kHz) up to +9.1 -> at most +3.7; harshness (2.5-5 kHz) was never over the target (-4 to -11, after -1 to -6). Nothing was boomy: the lanes are thin at 100-200 Hz (Ravage's are 23 dB under the target), so nothing is boosted there.
- **Changes:** "boomy (too much 100-200 Hz)" is now a fault the Song Doctor looks for (`songdoctor.js`; before, only 150-320 Hz "muddy" and above were checked); VL Match gets a 160 Hz band (`fxrack-dsp.js`, `g160`) that only ever CUTS (never boosts a thin take); the tone plan is a little stronger (strength 0.6 -> 0.7, deepest cut 4.5 -> 6 dB). Timing: tightening is now on for a "mixed" delivery in any style (`autodecide.js`; before, a loose-feel style turned it off); only a clearly sung vocal keeps its own timing, and the Finish page's Timing switch still overrides.
- **Clean run on the real song (Auto, no manual labels):** timing on (668 of 668 syllable starts moved toward the 16th grid, typical slip 19 -> 5 ms); every lane read "mixed"; no octave moves (5 singers); the phrase guard put back 6 stretches (7 s); 89% on the key; -14.5 LUFS. Independent check: the one remaining octave-size burst is 0.1 s at 0:04.4 (it is in every run since v2.44.2 and I have not found its cause). The finished master's band balance is within 0.4 dB of v14, so the lane-level fixes are small in the mix; nobody has listened to it.
- Tests: `tests/songdoctor_targets.test.js` (caps and boomy changes on purpose), others unchanged and passing.

## v2.44.8 (the "held back / capped at 6 dB" limits on tone fixes lifted, lighter tuning, wider timing reach)

- **Tone fixes were deliberately held back; now:** the Pipeline's tone balance no longer scales a CUT back for a voice that "looks unusual" (only boosts are scaled; `studio.js planEq`), cut strength 0.6 -> 0.75, deepest single cut 4.5 -> 7 dB, total cut 6 -> 9 dB; the Studio Tone Doctor plan strength 0.7 -> 0.8 and deepest cut 6 -> 8 dB (the plugin's own range). Measured on the five lead lanes (dB over the style target, after Autopilot): boxiness +0.5 to +1.6 (was +1.0 to +2.0 last version, +0.8 to +9.4 before Autopilot), sibilance -5.1 to +3.2, hiss -0.8 to +3.4, harshness always under the target.
- **Lighter tuning:** the natural tune is 60% (was 75%); a "mixed" lane or a backing part no longer gets the Pitch Editor (it places notes on the key at full strength); only a clearly sung lead does. Recap on the real song: Tuned 130 notes, gently fixed 180, left 245 alone (was 87 / 351 / 178); independent check: the Pipeline stage moved only 0 to 8% of voiced frames by more than 30 cents, 9 frames by more than 150.
- **Timing reach:** per-syllable limit 50 -> 70 ms and whole-phrase slide 90 -> 140 ms, so a singer who is further off is corrected further. Timing is still one pass over the whole vocal (each syllable and phrase is judged on its own); there is no per-lane timing menu yet.
- **Octaves:** the independent check finds no octave-size shift at all in this run (the 0.1 s burst at 0:04.4 that survived v2.44.2 to v2.44.7 is gone; it came with the Pitch Editor step).
- Tests changed on purpose: `songdoctor_targets` (caps), `tuneexact` and `tunemode` (60%).

## v2.44.9 (dull vocal: measured; the Pipeline's brightness boost limits raised; harmony keeps the Pitch Editor)

- **Reported:** on some speakers the voice sounds dull and "the same as the beat", not in volume.
- **Measured on the v16 master:** the voice stands above the beat in every band while it sings (+7 dB at 200-500 Hz, +9 at 500 Hz-1 kHz, +14 to +15 at 1-4 kHz, +11 at 4-10 kHz) and +9 dB on a simulated phone speaker (300 Hz-6 kHz, mono), so it is not buried. But its brightness (4-10 kHz minus 1-4 kHz) is -8.2 dB against -3.2 dB for the beat and -3.8 dB for the style's own target (rap): about 4 dB duller than the target, and darker than the beat, which is what "sounds like the beat" would be.
- **Changed (`studio.js planEq`):** the Pipeline's brightness boost was tiny by design (a 4 dB deficit became +1.4 dB): boost strength 0.35 -> 0.6, per band 2.5 -> 3.5 dB, presence 1.6 -> 2.8, high 1.8 -> 3.0, total 3.2 -> 4.8 dB.
- **Result: almost no change.** On the real song the tone balance is +1.2 dB at 800 Hz, +1.0 at 3.2 kHz, +0.9 at 5 kHz, +1.2 at 8 kHz, +2.5 of air (before: +1.2, +1.0, +1.4, +1.7, +1.5): the plan measured the voice as close to its target, so raising the limits did not move it. The gap seen in the simple brightness measure is therefore not what the planner sees; a Clarity control and a post-mastering brightness check against the target are not built yet.
- `fxbrain.js`: harmony lanes and hum / falsetto passages keep the Pitch Editor (it is what fixes their clash with the lead; the `producer` test caught that v2.44.8 had removed it); only mixed-delivery lead lanes and adlib / tag lanes skip it.

## v2.45.0 (a page the phone closes no longer loses the work; Autopilot can be resumed)

- **Reported (Claude app, phone):** the test page reloads and "everything cancels" when a file is picked in Studio and in the middle of Autopilot; and a stray "\n" at the top left (my own packaging mistake in v2.44.9: a literal backslash-n put into the page head; fixed, the page is now built with a real newline).
- **Measured on the real song (11 lanes + beat):** about 270 MB of audio at import (310 MB of JS heap), and during Autopilot 1.2 to 1.5 GB of heap (peak 1.56 GB) with 280 MB of produced audio plus 270 MB of kept originals. The existing low-memory mode (`navigator.deviceMemory` <= 4) did not lower the peak (1.38 GB vs 1.56 GB). A phone that closes the page for memory (or while the file picker is open) is the likely cause of the reloads; the page cannot prevent that, so it now survives it.
- **A session saved in the last 30 minutes is restored by itself** after a reload (no "Bring your work back?" question to miss; a toast says so and offers "Start fresh"); older drafts still ask (`autosave.js`).
- **Autopilot saves after every finished lane** (`fxrack.js`), so a closed page loses at most one lane.
- **Bug fixed: a restored session could never finish Autopilot.** Autopilot marks every lane as done when a run STARTS; the autosave saved that mark, so after a restore the unfinished lanes were treated as finished and skipped ("nothing fresh"). Only lanes that really finished (`clip.apProduced`) are now saved as produced (`daw.js`). Tested: reload after the first lane finished; the restored project kept it, and pressing Autopilot produced only the other lane (26 s) and left the finished one untouched.
- **Not fixed:** the memory itself. A very long song with many lanes can still be closed by the phone; shorter songs, fewer lanes at once, or closing other apps help. A file picked while the page is being closed is lost with the page (the browser gives it to the old page).

## v2.45.1 (restore marks for split lanes; "Test length" for phones)

- **Your song ("Heaven Baby", 2.6 min, 2 vocals + beat), run end to end in a browser on my side:** Studio Autopilot 2.5 to 3 min, Pipeline about 3.5 min, JS heap peak 1.36 GB, 106 MB of lane audio + 56 MB beat at import. It completes; on a phone the same run is far slower and about the size a phone closes, which is what "cancelling" looks like. Memory is almost the same with 2 lanes as with 11 (the 11-lane song of before peaked at 1.56 GB), so it is dominated by the full-length copies each plugin stage makes, not by the lane count.
- **Test length (`js/lite.js`):** a menu on the Pipeline upload card and in Studio ("Whole song" / "First 60 s" / "First 90 s") cuts every file loaded afterwards, so vocals and beat stay in step. Measured on the same song at 60 s: lane audio 106 -> 42 MB, Autopilot 172 -> 53 s, JS heap peak 1355 -> 415 MB. An excerpt can be analysed differently (the 60 s cut read 123 BPM / C major; the whole song 93 BPM / C minor), so use it to try the sound, not for the final.
- **Restore fix, part 2:** the 60 or so clips Autopilot splits a lane into have no `apProduced` mark of their own, so after v2.45.0's restore they were treated as unfinished and the whole Studio run was repeated (a restored 2-lane song spent 140 s redoing it). A clip now counts as produced if it carries the log of what was done (`daw.js`); Remove all effects / Remove effects clear the mark. Measured: restored session starts the Pipeline in 9 s.
- **Real-song decisions (Auto, no labels):** 93 BPM, C minor; both singers "mixed" (judged singer by singer); timing 837 of 837 syllables tightened (typical slip 24 -> 6 ms); tuned 207 notes, gently fixed 112, left 177; phrase guard put 19 stretches back; octave moves skipped (2 singers); 92% of the singing on the key; mastered to -12.1 LUFS (the beat was -8.9), limiter up to 2.6 dB; left channel evened (was 2.2 dB louder). Reported only: 24% of this beat's energy is under 60 Hz ("can boom in a car and eat headroom on a big system").
- Not built yet: the clarity work (tone guard brighter than the beat, harmonic lift at 1-4 kHz, small-speaker check, two-band beat dip); the low-end report is not acted on.

## v2.45.2 (doubles are ambience, not a second singer; per-lane "Doubles" menu)

- **Reported:** a backing voice Voxloop added was too obvious; the doubles should only be ambience.
- **What Autopilot had put on both vocals of "Heaven Baby":** "Doubles in the big section" (a copy of the lead), "Echo on the last word", and the "Resonance (shimmer)" layer (a ghost harmony an octave/third/fifth up, a second double and an echo).
- **Measured at plugin level (the Doubler on 30 s of the vocal; added copy re the lead):** it does exactly what its setting says. The old plan set the copy at -12 to -5 dB (usually -8; -5 on a busy beat), 14-24 ms behind, bright and 85% wide: loud enough to be heard as a second singer. The shimmer layer's double, echo and ghost sat at -14, -18 and -19 dB under the voice.
- **Changes (`fxbrain.js flavourZones`):** doubles are -24 to -17 dB (about -19 typical), 20-30 ms behind, 70% wide, 4 cents of drift, high cut at 6.5 kHz, i.e. thickness you feel; the shimmer's three layers sit 5 dB deeper. New lane menu "Doubles" on lead lanes: Auto (ambient) / Off / Subtle (about -25 dB, shimmer 9 dB deeper) / Full (the old, obvious doubles). Changing it re-does just that lane (`VLStudioAutopilot.retuneLane`; a clip with hand-fixed notes is left alone). Off removes the doubles and the shimmer (the echo on the last word is a separate extra and stays).
- Caution on the numbers: comparing a whole lane produced with and without doubles gave misleading values (-9 dB for every setting) because the Doubler's centre path is panned (-3 dB per channel) and the two runs are not sample-aligned; the plugin-level measurement above is the reliable one.
- Verified in the browser: Off removes "Doubles in the big section" and "Resonance (shimmer)" from the lane's log; Auto / Subtle / Full keep them at different levels. Real song re-run: Studio 103 s, Pipeline 135 s, mastered to -12.1 LUFS.

## v2.45.3 (a vocal that is already produced is left alone)

- **Reported:** "Ayra Starr's vocals were already perfect, they came from the original song; the doubles were already there, and the ones Voxloop added on top made them very obvious." Lowering the added doubles (v2.45.2) did not solve it, because the real problem was treating a finished record's vocal like a raw recording.
- **Measured on the two vocals ("Heaven Baby"), against the raw takes of the earlier song:** the Ayra Starr + ZAYN stem is wide in stereo (side/mid ratio 0.48; every raw recording was under 0.04, i.e. two copies of one channel) and its notes already sit on the semitone grid (75% within 12 cents of it; raw takes 28 to 37%, chance 24%). Jace's vocal: ratio 0.000, 36% on the grid.
- **Detection (`fxbrain.js producedSigns`):** a take is "already produced" if it is wide (side/mid >= 0.15) or already pitch-corrected (>= 55% of at least 150 voiced frames on the grid).
- **What happens to such a lane:** no tuning, no pitch editor, no doubles, harmony, echo or shimmer, no widening or room, no tone match; only its level in the mix is set (`decide()` returns an empty chain with a finding that says why; `zonesFor` adds no extras; the Tone Doctor skips it; the Pipeline unticks it in "Tune these takes", `autopilot.js`). 
- **Lane menu "Source": Auto (detect) / Raw recording / Already produced** (all lanes except a harmony lane); changing it re-does just that lane. Tested in the browser: Ayra's lane with Auto = empty chain (left as is); the same lane set to Raw = the full treatment (tune, doubles, harmony, echo, shimmer, tone match) came back.
- Real song re-run: recap says "1-Ayra-ZAYN-vocals is already produced, so left out of tuning"; Jace is processed as before; Studio 62 s, Pipeline 3 min; mastered to -12.2 LUFS.
- Limits: the Pipeline's later stages (the whole-vocal tone balance, de-ess, glue compression, mastering) still see the produced vocal as part of the mix; a produced vocal sent as a mono file that was NOT tuned would read as raw (the menu fixes that by hand).

## v2.46.0 (clarity on small speakers)

- **Tone guard (`automix-vl.js`):** the floor for the voice's top end is now the beat's own top end plus 2 dB (was equal to it), and the lift may reach -12 dB (was -13), so the voice ends up slightly brighter than the beat instead of the same colour. The recap prints the numbers.
- **Gentle harmonic lift (`fxplus.js harmonicLift`):** the voice's body (250-1100 Hz) is lightly saturated and only the new harmonics between 1.4 and 4.5 kHz are mixed back in, about 23 dB under the body, so a speaker that cannot play the low notes still hears the voice. Unit-tested: the body is unchanged (within 0.5 dB), harmonics appear where there were none, 27 dB under the body in the test, silence stays silent.
- **Beat dip in two bands (`duckBeatMid` takes `maxDb`):** up to 3.6 dB around 3 kHz and up to 2.5 dB around 320 Hz, only while the voice sings (was one band, up to 1.7 dB around 2.5 kHz, effectively 75% of that); kick and sub untouched.
- **Phone check before the final mix (`phoneView`, `clarityCheck`):** the voice and the beat are rendered separately at their mix levels, put through a phone view (mono, 300 Hz-8 kHz) and compared in 1-4 kHz while the voice sings. If the voice is under +8 dB (or +5 dB at its weakest) it gets up to +3 dB at 3 kHz and the beat up to -2.5 dB, and it is measured again; the recap says what it found. `tests/clarity.test.js`.
- **Real songs:** "Heaven Baby" (dark beat): tone guard floor -24 dB, nothing added; lift added; dip 2.3 dB at 3 kHz and 1.5 dB at 320 Hz; phone check +13.6 dB (9.7 at its weakest): clear, unchanged; -12.2 LUFS. Earlier eleven-lane song: tone guard nothing added (floor -24 dB; the voice's top end -15.4 dB against the body); lift added; dip 3.0 / 2.0 dB; phone check +9.3 dB (7.1 weakest): clear; -14.9 LUFS.
- **Honest limits:** both checks pass, so on these songs the changes that actually happened are the lift and the deeper dip. The beats are dark, so a floor tied to the beat's brightness never asks for more; a voice that is dull in absolute terms (about 4 dB under the style target on a simple 4-10 kHz vs 1-4 kHz measure) is not corrected by it. No listening has been done.
- Fixed on the way: the lift block first ran before `Fx` existed (the Pipeline stopped with "Cannot access 'Fx' before initialization"); and the first version of the filter helpers passed their arguments in the wrong order (caught by the new tests).

## v2.46.1 (doubles you cannot tell are there; a Clarity setting)

- **Reported:** the double on Jace's part is still noticeable; a listener can tell it is doubled, and that is not meant to be.
- **Cause found (besides the level):** the "big section" layers (doubles, shimmer, echo) were switched on and off with a 6 ms blend at the edges of a section (`bake()`'s click-guard crossfade), so they pop in at the chorus; and the doubles were 20-30 ms behind, the classic slap that is heard as a repeat.
- **Changes:** those layers now fade in and out over up to 0.45 s (never more than a third of the section; `fxrack.js bake` takes `meta.fadeSec`); the doubles are 9-15 ms behind, 40% wide, 5 cents of drift, high cut at 5.5 kHz, and sit at -28 to -21 dB (about -24 typical; Subtle -33 to -27 dB). Measured in the browser on Jace's lane: some added layers now ramp over 355-445 ms at the edges of a section (the 0-10 ms ramps in the same readout are phrase starts).
- **Clarity (Auto / More / Most), `lite.js`, next to Test length:** More/Most raise the tone guard's floor to the beat's top end +4/+6 dB, the harmonic lift to 20/28% mix, and add +1.5/+3 dB of presence at 3.2 kHz and +1.2/+2.4 dB of air at 9 kHz; the phone check then wants the voice 2/4 dB further over the beat. Verified: on "Heaven Baby" with More, the recap shows the presence/air lines and the phone check measures 13.9 dB (10.2 weakest) against 13.6 (9.8) on Auto.
- Not verified by ear.

## v2.47.0 (Projects home)

- Opens on a Projects screen (the former Drafts) with Start new song, Make a beat and Finish a vocal; bottom tabs; "Projects" back button in the Studio (`js/home.js`, `css/home.css`).
- The Studio song is saved as a project before you leave it, start a new one or open another (`drafts.js keep, newSong`).
- Phone Studio top row scrolls sideways instead of squeezing its menus.

## v2.48.0 (Home; Studio on a phone)

- Opens on a Home screen; playhead holds at 35% while the song scrolls; taller lanes; lane menus only on the selected lane; bigger record button.

## v2.49.0

- Lanes have Mute, Solo (listening only) and a volume slider (-18 to +9 dB, also applied to exports).
- Logo colours; unusable edit tools are hidden.

## v2.50.0

- Tapping a project opens its page (rename, open, download mix or mastered, delete).
- Auto FX panel in the Studio: on/off, chosen lanes, Full or Mix only, Master only.

## v2.51.0

- Laptop layout fixes for the Studio.
- Voice brightness target (`js/brightness.js`): More / Most lift a dull voice toward a floor (3 / 5 dB cap). Numbers not yet tuned by ear.

## v2.52.0

- Clarity Auto now lifts a clearly dull voice by itself (at most 3 dB).

## v2.53.0

- Brightness is now read from the spectrum (the old filters let mids leak into the top reading). Floors: Auto -15, More -13, Most -10 dB; not tuned by ear.

## v2.54.0

- Already-mixed vocals skip vocal processing (sent with the instrumental).
- Pipeline double is quieter, and skipped when Studio Autopilot added doubles.

## v2.55.0

- Low-mid trim (up to 3 dB at 350 Hz), from a comparison with Zayn singing the same lines.

## v2.56.0

- Pipeline double is darker (low-pass 5 kHz), after measuring Zayn’s wide layers.

## v2.57.0

- Low-mid trim goes further (up to 6 dB).

## v2.58.0

- Lead vocal sits level with the beat (from Zayn’s stem); a finished vocal beside the beat no longer pushes it up.

## v2.59.0

- Studio’s Auto double is about 6 dB quieter.

## v2.60.0

- Charcoal surfaces with teal, amber and coral beside the purple.

## v2.61.0

- Flatter styling; top navigation on laptop Home; Pipeline upload screen tidied.

## v2.62.0

- "What should Voxloop do?" on the Pipeline upload screen (Full, Mix only, Master only). The extra upload in Auto FX is gone.

## v2.63.0

- Master only sets the vocal level with the beat first (at most 9 dB change).

## v2.64.0

- Laptop screens use the full window width.

## v2.65.0

- Laptop layout: left sidebar, contained content width, two-column Home.

## v2.66.0

- Sidebar logo, styled Melody button, two-column Settings, project page alignment.

## v2.67.0

- Autopilot question screens are centred on laptop.

## v2.68.0

- Master only: "Keep my levels exactly" (no compression) and "Remove background noise".

## v2.69.0

- Master only: separate switches for Balance (off by default) and Compression and loudness (on by default).

## v2.70.0

- Auto no longer adds doubled copies (Studio or Pipeline); it adds a short dark ambience modelled on a reference vocal.

## v2.71.0

- One space only behind the voice (quieter ambience; no extra reverb, echo or room). Lead 1.5 dB lower.

## v2.72.0

- Studio Auto no longer tunes or adds reverb; Pipeline does each once.

## v2.73.0

- Autopilot no longer turns timing correction on by itself.

## v2.74.0

- Sending to Pipeline no longer processes takes in Studio first.

## v2.75.0

- Send to Pipeline uses the take from before Auto FX (`js/dry.js`, `tests/dry.test.js`); hand effects stay.

## v2.76.0

- Extras (Studio): echo on line endings and soft harmony on their own layer (off by default); level matching between voices.

## v2.77.0

- Finish page: "Hear it before Voxloop" (matched loudness) and "What sounds wrong?" buttons.

## v2.78.0

- Held notes still off after tuning are moved onto the key (`js/held.js`). Master only: move the vocal earlier or later.

## v2.79.0

- Studio lanes show only the name; double-tap for controls and audio download. Recording hides the toolbars.

## v2.80.0

- Lane settings are a pop-up with rename; Undo/Redo beside Play; "Edit in Studio" on the finish page.

## v2.81.0

- Playhead stays in the centre, lanes move; lane names collapse; bottom slider removed; timing test before the first recording.

## v2.82.0

- Studio decluttered: one action row with More; edit tools only for a picked clip.

## v2.83.0

- Icons per track type; nudge sheet stays open; "Listening" sign; wired latency test with the earpiece on the mic; stricter clap test.

## v2.84.0

- Recording over a part replaces only that part; clips have clear rounded edges and a "Redone" tag.

## v2.85.0

- Drag clip edges; choose tracks for several imported files; paste replaces instead of stacking.

## v2.86.0

- Overlapping voices are tuned one at a time before combining; Pipeline does not retune them.

## v2.87.0

- Solo silences the beat (not while recording); silent tracks are marked; ruler moves with the lanes; "Line up" for takes; Master only leaves a Save button.

## v2.88.0

- A new song is reloaded on a second run; "Back to Studio" on Autopilot screens.

## v2.89.0

- One project per song across restarts; version history; octave on the finish page; drawn icons, no emoji.

## v2.90.0

- The playhead can no longer be dragged; swiping the ruler moves the lanes.

## v2.91.0

- The finished master is kept with its project. Overlapping voices can no longer be re-tuned on the finish page.

## v2.92.0

- Phones: the side menu button is gone (bottom tabs only); Settings is a gear on Home.

## v2.93.0

- Lyrics notepad in Studio, saved per project; warning when a master has tuning off.
tt
