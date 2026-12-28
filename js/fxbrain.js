/**
 * Voxloop Studio — Brain (auto-produce)
 *
 * Listens to a vocal clip and the beat, then decides which plugins are NEEDED and how strong they should be.
 * Rule: if the vocal does not have a problem, that tool is skipped and the report says so.
 * Creative flavours (doubles, crowd, echo throws, voice change) are only added when the person ticks them.
 *
 * Needs: fxrack-dsp.js (VLFx). Re-uses the Pipeline's own spectrum target (VLStudio.engine.planEq).
 */
(function (root) {
    "use strict";
    const Fx = root.VLFx;
    if (!Fx) return;
    const U = Fx.util, clamp = U.clamp, dbOf = U.linDb;
    const NOTE = Fx.NOTE_NAMES;

    const median = (a) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const pct = (a, q) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))]; };
    const mkItem = (type, over, reason) => ({ type, params: Object.assign(Fx.withPreset(type, "Default"), over || {}), reason: reason || "", bypass: false });
    const engine = () => root.VLStudio && root.VLStudio.engine;

    // ---------------------------------------------------------------- key helpers
    function parseKey(label) {
        if (!label) return null;
        const m = String(label).match(/([A-G])\s*([#b♯♭]?)\s*(major|minor|dorian|mixolydian|lydian|phrygian|maj|min)?/i);
        if (!m) return null;
        let name = m[1].toUpperCase() + (m[2] === "♯" ? "#" : m[2] === "♭" ? "b" : m[2] || "");
        const flats = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", Cb: "B", Fb: "E" };
        if (flats[name]) name = flats[name];
        const rootPc = NOTE.indexOf(name);
        if (rootPc < 0) return null;
        let sc = (m[3] || "major").toLowerCase();
        if (sc === "maj") sc = "major"; if (sc === "min") sc = "minor";
        return { rootPc, scale: sc, label: name + " " + sc };
    }

    // Guess the key from the notes someone actually sang (used only when the beat's key is unknown)
    function keyFromNotes(notes, hopSec) {
        const MT = root.MusicTheory;
        if (MT && MT.keyFromMelody) {
            const k = MT.keyFromMelody(notes, hopSec);
            if (k) return { rootPc: k.rootPc, scale: k.scale, score: k.score, label: NOTE[k.rootPc] + " " + k.scale, confidence: k.confidence, tuningCents: k.tuningCents };
        }
        const hist = new Float64Array(12);
        for (const n of notes) hist[((Math.round(n.center) % 12) + 12) % 12] += Math.max(1, (n.end - n.start));
        const major = [0, 2, 4, 5, 7, 9, 11], minor = [0, 2, 3, 5, 7, 8, 10];
        let best = null;
        for (let r = 0; r < 12; r++) {
            for (const [name, set] of [["major", major], ["minor", minor]]) {
                let inside = 0; for (const d of set) inside += hist[(r + d) % 12];
                const tonic = hist[r] * 0.3 + hist[(r + (name === "major" ? 7 : 7)) % 12] * 0.1;
                const score = inside + tonic;
                if (!best || score > best.score) best = { rootPc: r, scale: name, score, label: NOTE[r] + " " + name };
            }
        }
        return best;
    }

    // ---------------------------------------------------------------- shared measuring helpers
    const lerp = (a, b, u) => a + (b - a) * u;
    const mapc = (x, a, b, c, d) => lerp(c, d, clamp((x - a) / (b - a || 1), 0, 1));        // map x from [a,b] to [c,d], clamped
    const BANDS = [["Sub", 30, 60], ["Bass", 60, 150], ["Low-mid", 150, 400], ["Mid", 400, 1000], ["Upper-mid", 1000, 2500], ["Presence", 2500, 5000], ["Brilliance", 5000, 10000], ["Air", 10000, 16000]];

    // Long-term tone in 8 bands, each as dB relative to the whole (so loudness does not matter)
    function bandProfile(ch, sr, maxSec) {
        const eng = engine(); if (!eng || !eng.fft) return null;
        const N = 4096, hop = 8192, maxN = Math.min(ch[0].length, Math.floor(sr * (maxSec || 90)));
        const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
        const bins = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N);
        const en = []; for (let a = 0; a + N <= maxN; a += hop) { let e = 0; for (let i = 0; i < N; i += 8) { const v = ch[0][a + i]; e += v * v; } en.push(e); }
        if (!en.length) return null;
        const floor = Float64Array.from(en).sort()[Math.floor(en.length * 0.3)];
        let fi = 0, used = 0;
        for (let a = 0; a + N <= maxN; a += hop, fi++) {
            if (en[fi] < floor) continue;
            for (let i = 0; i < N; i++) { let v = ch[0][a + i]; if (ch.length > 1) v = 0.5 * (v + ch[1][a + i]); re[i] = v * win[i]; im[i] = 0; }
            eng.fft(re, im);
            for (let k = 1; k < N / 2; k++) bins[k] += re[k] * re[k] + im[k] * im[k];
            used++;
        }
        if (!used) return null;
        const hz = sr / N, p = BANDS.map(([n, lo, hi]) => { let s = 0; for (let k = Math.ceil(lo / hz); k <= Math.min(N / 2 - 1, Math.floor(hi / hz)); k++) s += bins[k]; return s; });
        const tot = p.reduce((x, y) => x + y, 0) || 1;
        return p.map((v) => 10 * Math.log10(Math.max(v / tot, 1e-12)));
    }

    // The beat's vibe from its audio alone (no tempo/key detection): big sections, how full, how bright, how heavy, how much room.
    // Shared by Studio Auto and the Pipeline so both hear the beat the same way.
    function vibeOf(chans, sr, bpm) {
        const info = { sections: [], busy: 0.5, loudDb: -20, bands: null };
        const x = chans[0];

        // bar-by-bar energy → which parts of the song are the big ones
        const barSec = bpm ? (4 * 60) / bpm : 2;
        const bar = Math.max(1, Math.round(barSec * sr)), bars = Math.floor(x.length / bar), lv = [];
        for (let b = 0; b < bars; b++) { let s = 0; const a = b * bar; for (let i = a; i < a + bar; i += 4) s += x[i] * x[i]; lv.push(10 * Math.log10(Math.max(1e-12, s / (bar / 4)))); }
        if (lv.length >= 4) {
            const thr = (median(lv) + pct(lv, 0.9)) / 2;
            let cur = null;
            lv.forEach((v, b) => {
                if (v >= thr && v > median(lv) + 1) { if (!cur) cur = { start: b * barSec, end: (b + 1) * barSec }; else cur.end = (b + 1) * barSec; }
                else if (cur) { if (cur.end - cur.start >= barSec * 2) info.sections.push(cur); cur = null; }
            });
            if (cur && cur.end - cur.start >= barSec * 2) info.sections.push(cur);
            info.loudDb = median(lv);
            info.dynamicsDb = pct(lv, 0.9) - pct(lv, 0.1);          // how much the song rises and falls
        }
        // how crowded the middle of the beat is (where the voice lives)
        try {
            const m = x.subarray(0, Math.min(x.length, sr * 30));
            const midBand = U.bqRun(U.bqRun(m, U.bqCoef("hp", 300, sr, 0.7)), U.bqCoef("lp", 3500, sr, 0.7));
            info.busy = clamp((dbOf(U.rms(midBand)) - dbOf(U.rms(m)) + 8) / 8, 0, 1);
        } catch (e) { /* keep default */ }
        // tone of the beat → brightness and low-end weight (these steer EQ, reverb colour and how much "air" to add)
        try { info.bands = bandProfile(chans, sr, 90); } catch (e) { info.bands = null; }
        if (info.bands) {
            info.bright = mapc((info.bands[6] + info.bands[7]) / 2, -17, -9, 0, 1);
            info.lowWeight = mapc((info.bands[0] + info.bands[1]) / 2, -12, -4, 0, 1);
        } else { info.bright = 0.5; info.lowWeight = 0.5; }
        info.energy = mapc(info.loudDb, -32, -14, 0, 1) * 0.65 + mapc(info.dynamicsDb || 0, 3, 14, 0, 1) * 0.15 + info.busy * 0.2;
        info.space = clamp(1 - 0.55 * info.busy - 0.35 * info.energy - 0.1 * info.lowWeight, 0.08, 1);     // how much room there is for wet effects

        // a few words a person would use for the beat
        const w = [];
        w.push(info.energy > 0.66 ? "hard-hitting" : info.energy < 0.36 ? "laid-back" : "mid-energy");
        w.push(info.bright > 0.62 ? "bright" : info.bright < 0.36 ? "warm and dark" : "balanced tone");
        w.push(info.busy > 0.66 ? "busy" : info.busy < 0.4 ? "spacious" : "moderately full");
        info.mood = w.join(", ");
        return info;
    }

    // The Pipeline's own genre sensor (so Studio and Pipeline agree on what the beat is). Returns null if unsure.
    function genreOf(chans, sr, bpm) {
        const G = root.VLGenre;
        if (!(G && G.detect)) return null;
        try {
            const g = G.detect(chans.map((c) => c.subarray(0, Math.min(c.length, sr * 75))), sr, { bpm: bpm || 100 });
            if (!g) return null;
            return { id: g.styleId, label: g.label, confidence: g.confidence, decided: g.decided, sub: g.sub, reasons: g.reasons || [], genreId: g.decided ? (g.sub === "amapiano" ? "amapiano" : g.styleId) : "universal" };
        } catch (e) { return null; }
    }

    // ---------------------------------------------------------------- the beat: tempo, key, sections AND vibe
    const beatCache = new WeakMap();
    // v2.31.2: the Style picked in the Mix step ("Auto-detect from my beat" is the default) decides the genre for the Studio's Autopilot too.
    const CHOICE_GENRE = { afrobeats: "afrobeats", amapiano: "amapiano", trap: "trap", rap: "rap", rnb: "rnb", universal: "universal", clean: "universal" };
    function userStyle() {
        try { const e = root.document && root.document.getElementById("mix-style"); const v = e && e.value; return v && v !== "auto" && CHOICE_GENRE[v] ? { id: v, label: e.selectedOptions && e.selectedOptions[0] ? e.selectedOptions[0].textContent : v } : null; } catch (err) { return null; }
    }
    function withChoice(info) {
        const u = userStyle(); if (!u || !info) return info;
        return Object.assign({}, info, { genreId: CHOICE_GENRE[u.id], genre: { id: u.id, label: u.label, confidence: 1, decided: true, sub: null, reasons: ["you chose this Style"], genreId: CHOICE_GENRE[u.id], chosen: true }, detectedGenre: info.genre || null });
    }
    async function analyzeBeat(buf) { const info = await analyzeBeatRaw(buf); return withChoice(info); }
    async function analyzeBeatRaw(buf) {
        if (!buf) return null;
        if (beatCache.has(buf)) return beatCache.get(buf);
        const info = { bpm: null, key: null, sections: [], busy: 0.5, loudDb: -20, source: {}, genreId: "universal", genre: null, bands: null };
        const known = [root.VLStudioKnownBeat, root.VLKnownBeat].find((k) => k && k.buffer === buf);
        if (known) {
            if (known.bpm > 30) { info.bpm = known.bpm; info.source.bpm = "Beat Lab"; }
            const k = parseKey(known.key); if (k) { info.key = k; info.source.key = "Beat Lab"; }
        }
        const A = root.VLAnalysis;
        if (A && !info.bpm) { try { const r = await A.analyzeBpm(buf); if (r && r.bpm) { info.bpm = r.bpm; info.source.bpm = "listened"; } } catch (e) { /* ignore */ } }
        if (A && !info.key) { try { const r = A.detectKey(buf); const k = r && r.key ? parseKey(r.key + " " + r.scale) : null; if (k) {
            info.key = k; info.source.key = "listened"; info.keyConfidence = r.confidence;
            if (r.alsoAllow && r.alsoAllow.length) { k.alsoAllow = r.alsoAllow.slice(); k.tieNotes = (r.tieNotes || []).slice(); k.nearNotes = (r.nearNotes || []).slice(); }                // keys that differ only by a note the beat never plays
            if (r.alsoFits && r.alsoFits.length) { k.alsoFits = r.alsoFits.map((f) => ({ key: f.key, scale: f.scale, rootPc: f.rootPc, relative: !!f.relative, nearSet: !!f.nearSet, differsBy: f.differsBy })); if (r.ambiguous || r.nearSet) info.keyAmbiguous = true; }
            // how far the beat sits from standard pitch (A = 440). Vocals are tuned to the beat, not to the grid, so they sit in tune WITH it.
            k.refCents = (r.tuningStrength >= 0.35 && Math.abs(r.tuningRaw) >= 8) ? r.tuningRaw : 0;
        } } catch (e) { /* ignore */ } }

        const sr = buf.sampleRate;
        const chans = []; for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c));
        Object.assign(info, vibeOf(chans, sr, info.bpm));
        const gen = genreOf(chans, sr, info.bpm);
        if (gen) { info.genre = gen; info.genreId = gen.genreId; }
        // Music knowledge: settle half / double-time with the style's normal count (68 vs 136 is the same pulse).
        const MT = root.MusicTheory;
        if (MT && gen && gen.decided && gen.confidence >= 0.5 && info.source.bpm === "listened" && info.bpm) {
            const rt = MT.reconcileTempo(info.bpm, gen.genreId, { label: gen.label });
            if (rt.changed) { info.bpmDetected = info.bpm; info.bpm = rt.bpm; info.tempoNote = rt.reason; }
        }
        beatCache.set(buf, info);
        return info;
    }

    // Mains hum (50 or 60 Hz and its harmonics) is heard in the QUIETEST parts of a take. Each quiet 0.25 s window is checked at
    // 50 / 60 Hz and its first harmonics against the energy just beside them; a clear, steady peak is hum.
    // (v2.26.2: the Hann window is worked out once instead of once per sample per frequency, which gives the same numbers in a fraction
    // of the time; and it hands control back between frequencies so a long take does not freeze the screen. detectHum() drains it at once.)
    function* humSteps(m, sr) {
        const W = Math.round(0.25 * sr), nW = Math.floor(m.length / W); if (nW < 6) return null;
        const wins = []; for (let w = 0; w < nW; w++) { let s2 = 0; for (let i = w * W; i < (w + 1) * W; i += 4) s2 += m[i] * m[i]; wins.push([s2, w]); }
        wins.sort((a, b) => a[0] - b[0]);
        const use = wins.slice(0, Math.max(4, Math.floor(nW * 0.25))).map((x) => x[1]);
        const han = new Float64Array(W); for (let i = 0; i < W; i++) han[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (W - 1));
        const goert = (w, f) => { const k = 2 * Math.cos(2 * Math.PI * f / sr), o = w * W; let s1 = 0, s2 = 0; for (let i = 0; i < W; i++) { const x = m[o + i] * han[i] + k * s1 - s2; s2 = s1; s1 = x; } return s1 * s1 + s2 * s2 - k * s1 * s2; };
        const score = function* (f0) {
            let best = -99, harm = 0, lvl = -120;
            for (let h = 1; h <= 3; h++) {
                const f = f0 * h; let pk = 0, nb = 0;
                for (let u = 0; u < use.length; u++) {
                    const w = use[u];
                    pk += goert(w, f); nb += (goert(w, f - 14 * h) + goert(w, f + 14 * h) + goert(w, f - 22 * h) + goert(w, f + 22 * h)) / 4;
                    if ((u & 31) === 31) yield;
                }
                const db = 10 * Math.log10((pk + 1e-18) / (nb + 1e-18)); if (h === 1) { best = db; lvl = 20 * Math.log10(Math.max(1e-9, 4 * Math.sqrt(pk / use.length) / W / Math.SQRT2)); } else if (db > 8) harm++;
                yield;
            }
            return { db: best, harm, lvl };
        };
        const a = yield* score(50), b = yield* score(60), pick = a.db >= b.db ? { hz: 50, s: a } : { hz: 60, s: b };
        // both a clear peak AND loud enough to hear: hum that sits below about -68 dBFS is inaudible under a beat
        const ok = pick.s.db >= 12 && (pick.s.harm >= 1 || pick.s.db >= 20) && pick.s.lvl >= -68;
        return ok ? { hz: pick.hz, strengthDb: pick.s.db, harmonics: pick.s.harm, levelDb: pick.s.lvl } : null;
    }
    const drain = (g) => { let r; while (!(r = g.next()).done); return r.value; };
    function detectHum(m, sr) { return drain(humSteps(m, sr)); }

    // ---------------------------------------------------------------- the vocal: levels, tone, pitch, delivery, quality
    // A generator (v2.26.2): it hands control back between its steps (and inside the slow ones) so that, on a long take, a caller on the
    // page can let the screen breathe. measureVocal() drains it in one go, exactly as before; measureVocalAsync() yields to the screen.
    function* measureSteps(ch, sr) {
        const m = U.mono(ch), blk = Math.round(0.05 * sr), nb = Math.floor(m.length / blk), db = [];
        for (let b = 0; b < nb; b++) { let s = 0; const a = b * blk; for (let i = a; i < a + blk; i++) s += m[i] * m[i]; db.push(10 * Math.log10(Math.max(1e-12, s / blk))); }
        const top = Math.max.apply(null, db.concat([-90]));
        const thr = Math.max(top - 32, -66);
        const act = db.map((v) => v >= thr);
        const lvls = db.filter((v, i) => act[i]);
        const out = { seconds: m.length / sr, activeSec: lvls.length * 0.05, peakDb: dbOf(U.peak(ch)), levelDb: median(lvls), p10: pct(lvls, 0.1), p90: pct(lvls, 0.9), levels: lvls };
        out.rangeDb = out.p90 - out.p10;
        out.crestDb = out.peakDb - out.levelDb;
        out.noiseDb = db.length > 12 ? pct(db, 0.08) : null;                    // the quietest blocks = background noise
        out.snrDb = out.noiseDb != null ? out.levelDb - out.noiseDb : null;
        let clip = 0, tot = 0; for (const c of ch) { for (let i = 0; i < c.length; i += 2) { if (Math.abs(c[i]) >= 0.985) clip++; tot++; } }
        out.clipPct = tot ? clip / tot * 100 : 0;

        yield;
        out.hum = yield* humSteps(m, sr);
        const lowR = U.bqRun(U.bqRun(m, U.bqCoef("lp", 80, sr, 0.7)), U.bqCoef("lp", 80, sr, 0.7));
        out.rumbleDb = dbOf(U.rms(lowR)) - dbOf(U.rms(m));

        yield;
        const hf = U.bqRun(U.bqRun(m, U.bqCoef("hp", 5000, sr, 0.7)), U.bqCoef("hp", 5000, sr, 0.7));
        const b20 = Math.round(0.02 * sr), hfDb = [];
        for (let a = 0; a + b20 <= m.length; a += b20) {
            const bi = Math.min(nb - 1, Math.floor(a / blk));
            if (!act[bi]) continue;
            let s = 0; for (let i = a; i < a + b20; i++) s += hf[i] * hf[i];
            hfDb.push(10 * Math.log10(Math.max(1e-12, s / b20)));
        }
        out.sibIdx = hfDb.length > 20 ? pct(hfDb, 0.96) - median(hfDb) : 0;

        const drops = [];
        for (let b = 2; b < nb - 7; b++) {
            if (act[b - 1] && act[b - 2] && !act[b] && !act[b + 1] && !act[b + 2]) {
                drops.push(Math.max(db[b + 4], db[b + 5]) - Math.max(db[b - 1], db[b - 2]));
                b += 8;
            }
        }
        out.tailDb = drops.length >= 2 ? median(drops) : null;

        const phr = []; let cur = null, gap = 0;
        for (let b = 0; b < nb; b++) {
            if (act[b]) { if (!cur) cur = { start: b * 0.05, end: (b + 1) * 0.05 }; else cur.end = (b + 1) * 0.05; gap = 0; }
            else if (cur) { gap++; if (gap >= 9) { phr.push(cur); cur = null; gap = 0; } }
        }
        if (cur) phr.push(cur);
        out.phrases = phr.map((p, i) => Object.assign(p, { gapAfter: i < phr.length - 1 ? phr[i + 1].start - p.end : 99 }));

        out.eq = null;
        const eng = engine();
        yield;
        if (eng) { try { const meas = eng.bandSpectrumSteps ? yield* eng.bandSpectrumSteps(ch, sr) : eng.bandSpectrum(ch, sr); if (meas) out.eq = eng.planEq(meas, { quietTake: out.levelDb < -30, toneDoctor: true }, sr); } catch (e) { out.eq = null; } }
        yield;
        try { out.bands = bandProfile(ch, sr, 120); } catch (e) { out.bands = null; }
        return out;
    }
    function measureVocal(ch, sr) { return drain(measureSteps(ch, sr)); }
    async function measureVocalAsync(ch, sr) {
        const g = measureSteps(ch, sr); let r;
        while (!(r = g.next()).done) { if (root.VLYield) await root.VLYield(); }
        return r.value;
    }

    // Who is singing and how clean is the take: this decides how gentle or bold the processing should be
    function profileVocal(meas, pitch, audio) {
        const p = { f0: null, range: "unknown", lowMale: false, delivery: "unknown", sustained: null, quality: 1, qualityNotes: [], label: "", voice: null, deliveryFrom: "held notes" };
        if (pitch && pitch.midi) {
            const v = []; for (let i = 0; i < pitch.midi.length; i++) { const m = pitch.midi[i]; if (!isNaN(m)) v.push(m); }
            if (v.length > 30) { const med = median(v); p.f0 = 440 * Math.pow(2, (med - 69) / 12); p.range = p.f0 < 170 ? "low" : p.f0 < 235 ? "mid" : "high"; p.lowMale = p.f0 < 170; }
            const hopSec = pitch.hop / pitch.sr;
            if (pitch.notes && pitch.notes.length) {
                let voiced = 0, sus = 0;
                pitch.notes.forEach((n) => { const d = (n.end - n.start) * hopSec; voiced += d; if (d >= 0.22) sus += d; });
                p.sustained = voiced > 0 ? sus / voiced : 0;
                p.delivery = p.sustained >= 0.55 ? "sung" : p.sustained >= 0.3 ? "mixed" : "rapped";
            }
            // Voice ID (voiceid.js): pitch range, the voice's own sibilant frequency, harmonic cleanliness and sung / mixed / rapped
            // from held notes + pitch plateaus + syllable rate. It replaces the single "median pitch + held notes" guess above,
            // and says how sure it is. When it is not sure, the brain stays neutral instead of acting on a wrong label.
            const VID = root.VoiceID;
            if (VID && audio && audio.ch && audio.ch.length) {
                try {
                    let vid = VID.describe({ mono: U.mono(audio.ch), sr: audio.sr, midi: pitch.midi, hop: pitch.hop, notes: pitch.notes });
                    if (vid.ok) {
                        vid = VID.applyOverride(vid, audio.override);
                        p.voice = vid; p.f0 = vid.f0.median; p.range = vid.range; p.lowMale = !!vid.lowMale;
                        let del = vid.delivery.label;
                        // an unsure "rapped" must not switch tuning off, and an unsure "sung" must not force full-strength tuning
                        if (!vid.overridden && vid.confidence < 0.5 && del !== "mixed") del = "mixed";
                        // v2.44.3: an adlib, harmony or tag is made of short syllables BY NATURE, so "few held notes" says nothing about whether it is
                        // rapped. It was being read as rapped, so these lanes were never tuned (on the real song the adlibs at the start of Ravage's
                        // part stayed about 25% off the key). A backing lane is read as "mixed" at the very least: tuned line by line, gently, with
                        // rap-like lines left as performed.
                        if (!vid.overridden && del === "rapped" && /^(adlib|harmony|tag)$/.test(audio.role || "")) { del = "mixed"; p.backingNotRapped = true; }
                        p.delivery = del; p.deliveryFrom = "held notes, pitch plateaus and syllable rate";
                    }
                } catch (e) { p.voice = null; }
            }
        }
        // take quality: noise, clipping, room
        if (meas.snrDb != null) { if (meas.snrDb < 22) { p.quality -= 0.3; p.qualityNotes.push("noisy (only " + meas.snrDb.toFixed(0) + " dB above the background)"); } else if (meas.snrDb < 32) { p.quality -= 0.12; p.qualityNotes.push("a little background noise"); } }
        if (meas.clipPct > 0.05) { p.quality -= 0.25; p.qualityNotes.push("clipping in places (" + meas.clipPct.toFixed(2) + "% of samples)"); }
        if (meas.tailDb != null && meas.tailDb > -18) { p.quality -= 0.1; p.qualityNotes.push("recorded in a live room"); }
        if (meas.levelDb < -42) { p.quality -= 0.1; p.qualityNotes.push("recorded very quietly"); }
        p.quality = clamp(p.quality, 0.2, 1);
        const who = p.voice ? p.voice.register : p.range === "low" ? "low voice" : p.range === "high" ? "high voice" : p.range === "mid" ? "mid-range voice" : "voice";
        p.label = (p.delivery === "unknown" ? "" : p.delivery + " ") + who + (p.f0 ? " (~" + Math.round(p.f0) + " Hz" + (p.voice ? ", " + Math.round(p.voice.confidence * 100) + "% sure" : "") + ")" : "") + ", " + (p.quality > 0.85 ? "clean take" : p.quality > 0.6 ? "decent take" : "rough take");
        return p;
    }

    // ---------------------------------------------------------------- house sound per style: the STARTING point; the measurements then move every number
    const GENRE = {
        // tune = retune speed in ms. Under ~30 ms the correction is audible as "tuned" on every held note (the Voloco sound),
        // so the house sound sits at 45-75 ms; only trap goes faster, and the "big" style speeds everything up on purpose.
        afrobeats: { tune: 55, decay: 1.7, wet: 1.0, comp: 1.0, crowd: 1.0, dbl: 1.0 },
        amapiano:  { tune: 55, decay: 2.0, wet: 1.1, comp: 0.9, crowd: 1.0, dbl: 1.0 },
        trap:      { tune: 18, decay: 1.1, wet: 0.8, comp: 1.25, crowd: 0.8, dbl: 1.1 },
        rap:       { tune: 50, decay: 0.9, wet: 0.6, comp: 1.3, crowd: 0.9, dbl: 1.1 },
        rnb:       { tune: 75, decay: 2.4, wet: 1.2, comp: 0.85, crowd: 0.35, dbl: 0.9 },
        universal: { tune: 55, decay: 1.6, wet: 1.0, comp: 1.0, crowd: 0.7, dbl: 1.0 }
    };
    // flex = Flex-Tune (notes already close to a scale note are left as sung); humanize = how much of the singer's own
    // in-note movement survives. Flex 0 would snap every note onto the grid, which is what sounds like Voloco.
    const STYLE_MUL = { natural: { tune: 1.6, wet: 0.85, comp: 0.8, humanize: 65, flex: 8 }, polished: { tune: 1, wet: 1, comp: 1, humanize: 45, flex: 6 }, big: { tune: 0.6, wet: 1.3, comp: 1.2, humanize: 25, flex: 4 } };
    const LABEL = { main: "Main vocal", adlib: "Adlib", tag: "Tag", harmony: "Harmony", other: "Vocal" };
    const r1 = (v) => Math.round(v * 10) / 10, r05 = (v) => Math.round(v * 2) / 2;

    // ---------------------------------------------------------------- BACKING HARMONIES (v2.26.0)
    // What a producer decides about a harmony part, from the beat and from the voice:
    //   how loud   (dB under the lead: set on the lane, so the mix and the Pipeline both use it)
    //   where      (a part sung once is copied left and right; two or more parts are panned apart)
    //   what for   (out of the bass, behind the lead, S sounds tamed because they stack, evened out, wetter than the lead)
    // V.hv = { leadMedian, coverage, count, index } is filled in by planProject once it knows the lead and the other harmonies.
    function harmonyLevelDb(V, B, why) {
        const g = B.genreId || "universal", hv = V.hv || {}, prof = V.prof;
        let db = { rnb: -6.5, afrobeats: -7.5, amapiano: -7.5, trap: -9, rap: -9.5 }[g]; if (db == null) db = -8;
        why.push("starts at " + db + " dB for " + (B.genre && B.genre.label ? B.genre.label : "this style"));
        const busy = (B.busy - 0.5) * 3, energy = ((B.energy == null ? 0.5 : B.energy) - 0.5) * 2;
        if (Math.abs(busy) >= 0.4) { db += busy; why.push(busy > 0 ? "a little louder because the beat is busy and would bury it" : "a little softer because the beat is sparse and would show it"); }
        if (Math.abs(energy) >= 0.4) { db += energy; why.push(energy > 0 ? "a touch fuller because the beat is energetic" : "a touch lighter because the beat is gentle"); }
        if (hv.leadMedian != null && V.pitch && V.pitch.midi) {
            const v = []; for (let i = 0; i < V.pitch.midi.length; i++) if (!isNaN(V.pitch.midi[i])) v.push(V.pitch.midi[i]);
            const mine = v.length ? median(v) : NaN;
            if (!isNaN(mine)) { const d = Math.abs(mine - hv.leadMedian); if (d < 3) { db -= 1.5; why.push("lower because it sits in the lead's own range and would mask it"); } else if (d > 9) { db += 0.5; why.push("a bit louder because it sits well away from the lead's range"); } }
        }
        if (hv.coverage != null) { if (hv.coverage > 0.7) { db -= 1; why.push("lower because it runs under most of the lead (a bed, not a feature)"); } else if (hv.coverage < 0.3) { db += 0.5; why.push("a bit louder because it only appears on a few lines"); } }
        if (hv.count > 1) { const a = -1.5 * Math.log2(hv.count); db += a; why.push(Math.abs(a).toFixed(1).replace(/\.0$/, "") + " dB lower each because " + hv.count + " harmony parts add up"); }
        if (prof.range === "low") { db -= 1; why.push("lower because a low voice is heavy as a backing part"); } else if (prof.range === "high") { db += 0.5; why.push("a bit louder because a high thin voice sits easily behind the lead"); }
        return Math.round(clamp(db, -14, -3.5) * 2) / 2;
    }

    // Reshape the chain decide() built for a normal part into the chain a harmony part needs. Changes the chain and the findings in place.
    function harmonyProduce(chain, say, V, B, style) {
        const meas = V.meas, hv = V.hv || {}, byType = (t) => chain.find((c) => c.type === t), idx = (t) => chain.findIndex((c) => c.type === t);
        const g = GENRE[B.genreId] || GENRE.universal, sm = STYLE_MUL[style] || STYLE_MUL.polished, beatMs = B.bpm ? 60000 / B.bpm : 600;
        const note = (it, text) => { it.reason = (it.reason ? it.reason + " " : "") + text; };
        // 1. out of the bass, and a step behind the lead
        const eq = byType("eq");
        if (eq) {
            eq.params.hp = Math.max(eq.params.hp || 0, 170);
            eq.params.presG = Math.min(eq.params.presG || 0, -1.5);
            if (B.bright > 0.55) eq.params.air = Math.min(eq.params.air || 0, -1);
            note(eq, "As a harmony it goes behind the lead: low cut raised to " + eq.params.hp + " Hz so it stays out of the bass, a little less presence (" + eq.params.presG + " dB) so the lead's words stay in front" + (B.bright > 0.55 ? ", and a softer top because the beat is bright" : "") + ".");
        }
        // 2. S sounds from two or three voices add up
        const de = byType("deess");
        if (de) { de.params.amount = Math.min(12, (de.params.amount || 4) + 2); note(de, "Two voices singing the same S sounds add up, so this is 2 dB stronger than for a lead."); }
        else if (meas.sibIdx > 7) { chain.splice(Math.max(0, idx("eq")), 0, mkItem("deess", { amount: 4, freq: V.prof.range === "high" ? 6800 : V.prof.range === "low" ? 5200 : 6000 }, "S sounds from a harmony stack on the lead's own S sounds, so they are softened here even though a lead would not need it.")); }
        // 3. steady level: a harmony that jumps in volume is heard as a mistake
        if (!byType("comp") && meas.rangeDb > 5) {
            const ratio = r1(clamp(2.4 * g.comp * sm.comp, 2, 4)), thr = Math.round(clamp(pct(meas.levels, 0.55) - 1, -45, -10)), rel = Math.round(clamp(beatMs / 2, 70, 260));
            let gr = 0; meas.levels.forEach((l) => { gr += Math.max(0, l - thr) * (1 - 1 / ratio); }); gr /= Math.max(1, meas.levels.length);
            const at = idx("reverb"); chain.splice(at < 0 ? chain.length : at, 0, mkItem("comp", { thr, ratio, atk: 7, rel, makeup: Math.round(clamp(gr * 0.75 + 0.5, 1, 6)) }, "Harmonies need an even level: loud and quiet words are " + meas.rangeDb.toFixed(0) + " dB apart here."));
        }
        // 4. wetter and darker than the lead, so it sits behind it
        const rv = byType("reverb");
        if (rv) {
            rv.params.mix = Math.round(clamp(rv.params.mix * 1.25, 4, 45)); rv.params.predelay = Math.min(60, rv.params.predelay + 10);
            rv.params.decay = Math.round(rv.params.decay * 1.1 * 100) / 100; rv.params.lp = Math.max(4500, rv.params.lp - 800);
            note(rv, "As a harmony it gets about a quarter more room, a longer predelay and a darker top than a lead, which pushes it behind the lead.");
        }
        // 5. width is made by a left/right pair or by panning (below), not by the widener
        const ix = idx("imager"); if (ix >= 0) chain.splice(ix, 1);
        let stereo = "keep";
        const at = () => { const i = idx("reverb"); return i < 0 ? chain.length : i; };
        if (V.stereo > 0.25) { say(true, "This harmony was recorded wide already, so I kept its stereo image."); }
        else if ((hv.count || 1) > 1) {
            const order = [-45, 45, -25, 25, -60, 60], pan = order[(hv.index || 0) % order.length];
            chain.splice(at(), 0, mkItem("level", { gain: 0, pan }, "There are " + hv.count + " harmony parts, so this one is placed " + Math.abs(pan) + "% " + (pan < 0 ? "left" : "right") + " and the next goes the other way, instead of all of them piling up in the middle."));
            stereo = pan;
        } else {
            const spread = Math.round(clamp(88 * (1 - 0.3 * B.busy), 55, 90)), delay = Math.round(clamp(18 - 4 * B.busy, 12, 20));
            chain.splice(at(), 0, mkItem("doubler", { centre: 0, level: -3, delay, detune: 6, spread }, "A single harmony is copied twice: one copy panned left, one right, a few milliseconds apart and a few cents apart, so it is wide and does not lean to one side" + (B.busy > 0.65 ? " (a little narrower because the beat is busy)" : "") + "."));
            stereo = "pair";
        }
        return { stereo };
    }

    // ---------------------------------------------------------------- DECISIONS for one clip (pure: same vocal + same beat = same answer)
    function decide(type, V, B, style, key) {
        const find = [], chain = [], say = (ok, text) => find.push({ ok, text });
        const meas = V.meas, prof = V.prof, pitch = V.pitch, st = pitch && pitch.stats;
        const g = GENRE[B.genreId] || GENRE.universal, sm = STYLE_MUL[style] || STYLE_MUL.polished;
        const beatMs = B.bpm ? 60000 / B.bpm : 600;
        const gentle = prof.quality < 0.7;                                   // a rough take gets gentler boosts (boosting lifts the noise too)
        // v2.45.3: a vocal that is already produced (the person says so, or it shows: wide in stereo, already tuned) is not tuned, doubled, widened,
        // re-roomed or re-toned a second time: that put new doubles on top of the record's own. Only its place in the mix (its level) is set.
        if (V.sourceMode === "produced" || (V.sourceMode !== "raw" && V.produced && V.produced.is && type !== "harmony")) {
            const why = V.sourceMode === "produced" ? "you marked it as already produced" : V.produced.why.join(" and ");
            say(true, "This take is already produced (" + why + "), so Autopilot leaves it as it is: no tuning, doubles, widening, room or tone change. Only its level in the mix is set. (Lane menu 'Source' changes this.)");
            return { findings: find, chain, levelRel: null, levelWhy: "", stereo: null, partLevel: null, produced: true };
        }

        // ---- pitch (v2.26.0): FIRST the notes are drawn where they belong, the way a producer does it in a Melodyne-style graph (the Pitch editor);
        // THEN the tuner polishes what is left. A vocal sung in another key is moved into the beat's key as a whole before any note is touched.
        const np = V.notePlan, keyName = key ? key.label : "the key", tm = V.tuneMode || "auto", backingLane0 = /^(adlib|tag)$/.test(V.type || "");
        let stT = st;
        // v2.44.4: the person's own per-lane choice (lane menu "Tuning": Off / Light / Natural / Full) beats Autopilot's judgement
        if (tm === "off") {
            say(true, "Tuning is off for this lane (your choice), so the singing stays exactly as sung.");
        } else if (prof.delivery === "rapped" && !V.forceTune && tm === "auto") {
            say(true, "This sounds rapped or spoken (few held notes), so I left tuning off. Tuning would make it sound odd.");
        } else {
            // v2.44.8: the Pitch Editor places notes on the key at full strength, the hardest step of all; a lane read as "mixed" or a backing part skips it (the tuner alone, at 60%)
            if (np && (np.total >= 2 || V.partKind) && (np.drawn > 0) && (tm === "full" || (tm === "auto" && !backingLane0 && (prof.delivery === "sung" || V.partKind || V.type === "harmony")))) {
                const sh = np.shift || 0, bef = np.before.within25Pct;
                if (sh) say(false, "This vocal is sung in a different key from the beat (" + keyName + "): its notes fit the key about " + Math.round(bef) + "% of the time as sung.");
                else say(false, "About " + Math.round(100 - bef) + "% of the notes sit more than a quarter-tone away from " + keyName + (V.keyNote || "") + ".");
                const it = mkItem("pitchedit", { variation: 100, moves: np.moves }, "Drew " + np.drawn + " of " + np.total + " notes onto " + keyName + (np.fixedIntervals ? " (" + np.fixedIntervals + " moved so the harmony makes a pleasant interval with the lead)" : "") + ", note by note in the Pitch editor" + (sh ? ", after moving the whole melody " + Math.abs(sh) + " semitone" + (Math.abs(sh) === 1 ? "" : "s") + (sh > 0 ? " up" : " down") + " into the beat's key so its shape stays the same" : "") + ". The tuner then only has the little leftovers to fix.");
                it.by = "autopilot";
                chain.push(it);
                say(true, "Pitch editor first: " + np.drawn + " note" + (np.drawn === 1 ? "" : "s") + " placed" + (sh ? " (the whole melody moved " + Math.abs(sh) + " semitone" + (Math.abs(sh) === 1 ? "" : "s") + (sh > 0 ? " up" : " down") + ")" : "") + "; " + Math.round(np.after.within25Pct) + "% of the singing is now within a quarter-tone of the key" + (st ? " (was " + Math.round(np.before.within25Pct) + "%)" : "") + ".");
                stT = Object.assign({}, st || {}, { voicedFrames: np.after.voicedFrames, within25Pct: np.after.within25Pct, within10Pct: np.after.within10Pct });
            }
            if (stT && stT.voicedFrames > 60) {
                const w25 = stT.within25Pct;
                // v2.31.2: the tuner's job is to put every sung note ON the beat's key note, every time. It no longer skips a take because it is
                // "already close": a note 8 cents off is still 8 cents off, and a note already on it is simply left where it is.
                const w10 = stT.within10Pct != null ? stT.within10Pct : 0;
                {
                    const raw = clamp((92 - w25) / 50, 0, 1);
                    let speed = g.tune * sm.tune * (prof.delivery === "mixed" ? 1.35 : 1) * (1 - 0.35 * raw);
                    if (prof.sustained != null && prof.sustained > 0.8) speed *= 1.1;
                    speed = Math.round(clamp(speed, 3, 120));
                    const slowGenre = speed;
                    speed = Math.min(speed, 30);                         // landing exactly needs the move onto the note to be quick (measured: 25-30 ms lands 98% within 5 cents, 55 ms only 94%)
                    if (!(np && np.drawn)) say(false, w10 >= 99 ? "The notes are already very close to " + keyName + (V.keyNote || "") + ". " : Math.round(100 - w25) >= 1 ? "About " + Math.round(100 - w25) + "% of the singing drifts more than a quarter-tone from " + keyName + (V.keyNote || "") + ", and only " + Math.round(w10) + "% is within 10 cents." : "The notes are close to " + keyName + (V.keyNote || "") + ", but only " + Math.round(w10) + "% are within 10 cents, so they are not yet exact.");
                    else say(false, "After the notes were placed, " + Math.round(w10) + "% of the singing is within 10 cents of the key; the rest drifts inside the notes: that is the tuner's job.");
                    // v2.44.3: "exact landing" (snap every note to the middle of its key note in 25-30 ms) is for a lead that is clearly SUNG with held
                    // notes. On fast melodic singing, on a mixed take, or on an adlib / harmony / tag it stair-steps: the Tune Guard measured 15-29% of the
                    // audio "perfectly flat" on most of the real song's lanes and took their tuning off altogether, which left them untuned. Those get a
                    // natural tune instead (75%, the style's own speed, wobble kept), which the guard can keep.
                    const backingLane = /^(adlib|harmony|tag)$/.test(V.type || "");
                    const exactOk = tm === "full" || (tm === "auto" && prof.delivery === "sung" && !backingLane && (prof.sustained == null || prof.sustained >= 0.5));
                    if (!exactOk) speed = Math.max(speed, Math.min(slowGenre, 120), 60);
                    if (tm === "light") speed = Math.max(speed, 120);
                    const tuneIt = mkItem("tune", {
                        key: key ? NOTE[key.rootPc] : "auto", scale: key ? key.scale : "major", speed, landing: exactOk ? "exact" : "natural",
                        humanize: sm.humanize, flex: sm.flex, vibrato: 0, amount: tm === "light" ? 40 : exactOk ? 100 : 60, lines: backingLane ? "off" : "key only"   // v2.44.3: adlibs / harmonies / tags are short by nature, so the line-by-line listener took them for rapped lines and left them as sung; they are tuned throughout (the Tune Guard still checks them)
                    }, (np && np.drawn ? "Polishes what is left after the notes were drawn: " : "") + "Lands every sung note exactly on its note in " + keyName + " (the middle of the note, not just near it; the wobble inside a held note is calmed, not removed). Move onto the note: " + speed + " ms" + (slowGenre > speed ? " (this beat's style alone would use " + slowGenre + " ms, but landing exactly needs a quick move)" : "") + ". Rapped or spoken lines are left as performed.");
                    if (tm !== "auto") tuneIt.userMode = true;      // the Tune Guard does not overrule a choice the person made
                    chain.push(tuneIt);
                }
            } else say(true, "I couldn't track enough clear notes to judge the pitch, so I left tuning off.");
        }

        // ---- the room between lines: hiss, bleed and mains hum. A gate only helps when there really are gaps to quiet.
        {
            const gaps = meas.seconds - meas.activeSec > 0.8, noisy = meas.noiseDb != null && meas.noiseDb > -56;       // below about -56 dBFS the room between lines is barely audible
            const nz = V.noise;
            if (nz && nz.needed) {
                // VL Clean goes first in the chain: tuning and compression would make the noise louder
                chain.unshift(mkItem("clean", nz.params, nz.reason));
                nz.kinds.forEach((k) => say(false, k.text));
                say(true, "Background noise cleaned: " + (nz.params.steady ? "steady noise down by up to " + nz.params.steady + " dB" : "") + (nz.params.wind ? (nz.params.steady ? ", " : "") + "wind and rumble cut" : "") + (nz.params.events ? ((nz.params.steady || nz.params.wind) ? ", " : "") + "sudden noises between lines down by " + nz.params.events + " dB" : "") + ".");
            } else if (nz && nz.reason) say(true, nz.reason);
            const cleaned = !!(nz && nz.needed);
            if ((noisy && gaps && !cleaned) || meas.hum) {
                const thrG = clamp(Math.round(((meas.noiseDb != null ? meas.noiseDb : -60) + 9) * 2) / 2, -66, -34);
                const shallow = B.busy != null && B.busy < 0.35;                      // a sparse beat would show a deep gate
                const rangeG = noisy && gaps ? (shallow ? 9 : clamp(Math.round(meas.noiseDb + 62), 10, 18)) : 0;
                const hum = meas.hum ? meas.hum.hz + " Hz" : "off";
                chain.push(mkItem("gate", { thr: thrG, range: rangeG, hum, humDepth: 24, atk: 3, hold: 70, rel: 240 },
                    (rangeG ? "Quiets the room between lines by " + rangeG + " dB (background noise sits around " + meas.noiseDb.toFixed(0) + " dB)" + (shallow ? ", kept shallow because the beat is sparse" : "") : "No gating needed") + (meas.hum ? (rangeG ? "; " : ": ") + "removes " + meas.hum.hz + " Hz mains hum (" + meas.hum.strengthDb.toFixed(0) + " dB above its surroundings)." : ".")));
                say(true, "Heard " + (meas.hum ? meas.hum.hz + " Hz hum" : "background noise") + " in the quiet parts, so a gate" + (meas.hum ? " with hum removal" : "") + " was added.");
            }
        }

        // ---- who is singing (measured by voiceid.js; every number below that depends on the voice comes from this)
        const vh = prof.voice && prof.voice.hints && prof.voice.confidence >= 0.5 ? prof.voice.hints : null;
        if (prof.voice) {
            say(true, "Voice: " + prof.label + (prof.voice.overridden ? " (set by you)" : "") + ".");
            prof.voice.notes.forEach((t) => say(true, t));
        }

        // ---- sibilance (stronger when the beat is bright, because bright beats make harsh S sounds stand out more)
        if (meas.sibIdx > 10 + 1.5 * B.bright) {
            const amt = clamp(3 + (meas.sibIdx - 10) * 0.8 + 1.2 * (B.bright - 0.5), 3, 10);
            say(false, "Sharp 'S' / 'T' sounds stick out (" + meas.sibIdx.toFixed(0) + " dB above normal brightness).");
            chain.push(mkItem("deess", { amount: r05(amt), freq: vh ? vh.deessHz : prof.range === "high" ? 6800 : prof.range === "low" ? 5200 : 6000 }, "Softens the harsh S sounds by up to " + amt.toFixed(0) + " dB" + (vh && vh.deessFromAudio ? " around " + vh.deessHz + " Hz, where this voice's own S sounds are" : "") + (B.bright > 0.62 ? ", a bit more because the beat is bright" : "") + "."));
        } else say(true, "'S' sounds are under control, so no de-esser.");

        // ---- tone: the target curve, then adjusted for THIS beat (so voice and beat share the space) and THIS take
        const eqOver = {}, why = [];
        const hpBase = vh ? vh.hpHz : prof.range === "high" ? 120 : prof.range === "low" ? 70 : 90;
        if (meas.rumbleDb > -26) { eqOver.hp = Math.max(hpBase, 100); why.push("cuts low rumble"); }
        else if (type !== "main") { eqOver.hp = Math.max(hpBase, 130); why.push("keeps " + (LABEL[type] || "it").toLowerCase() + "s out of the bass"); }
        else eqOver.hp = hpBase;
        const plan = meas.eq;
        if (plan) {
            const by = {}; plan.bands.forEach((b) => { by[b.f] = b.gainDb; });
            // v2.37.0: a low voice's body lives at 200-800 Hz; the one tone target reads it as too much. Cuts there are limited to 1.5 dB,
            // and a busy beat around 300 Hz does not carve more out of it (a cover has the original singer in the beat).
            const lowVoice = !!prof.lowMale;
            const tone = plan.tone || null, fBoxy = tone ? tone.faultBoxy : 0, fHiss = tone ? tone.faultHiss : 0;
            const lowFloor = -(1.5 + 2.0 * fBoxy);                  // a boxy + dull + hissy take is a recording fault, not a baritone's body
            if (lowVoice) [200, 320, 500, 800].forEach((f) => { if (by[f] < lowFloor) by[f] = lowFloor; });
            const mud = [200, 320, 500].reduce((a, f) => (by[f] < a.g ? { f, g: by[f] } : a), { f: 320, g: 0 });
            let mudG = mud.g, mudF = mud.f;
            // the beat is crowded in the low-mids: carve a little more out of the vocal
            const mudMask = B.bands ? mapc(B.bands[2], -9, -5, 0, 1) : 0;
            let masked = false;
            if (!lowVoice && ((mudMask > 0.3 && type !== "main") || mudMask > 0.5)) { mudG -= 1.5 * mudMask; masked = true; if (mud.g > -1) mudF = 300; }
            if (mudG <= -1) {
                eqOver.mudG = r05(mudG); eqOver.mudF = mudF;
                if (mud.g <= -1) { why.push("trims boxiness near " + mud.f + " Hz"); say(false, "A bit boxy around " + mud.f + " Hz."); }
                if (masked) why.push("leaves room around 300 Hz where the beat is dense");
            }
            let pres = by[3200] || 0;
            const presMask = B.bands ? mapc(B.bands[5], -13, -9, 0, 1) : 0;           // beat strong where the words live
            if (presMask > 0.25) { pres += 1.2 * presMask; why.push("adds clarity because the beat is strong in the 2.5–5 kHz range"); }
            pres = Math.min(pres, 2.2);
            if (gentle && pres > 1) pres = 1;
            if (Math.abs(pres) >= 0.8) { eqOver.presG = r05(pres); if (vh) eqOver.presF = vh.presHz; if (pres > 0 && !presMask) why.push("adds clarity"); if (pres < 0) why.push("takes the edge off harshness"); say(false, pres > 0 ? "A little dull in the presence area, so the words may get lost." : "Slightly harsh around 3 kHz."); }
            // hiss: a bell at 5.5 kHz (the EQ bell reaches 5 kHz at most) plus the air shelf, only when the take was diagnosed as a recording fault
            const hissCut = fHiss > 0 ? Math.min(by[5000] || 0, by[8000] || 0) : 0;
            if (hissCut <= -1.5) { eqOver.midF = 5500; eqOver.midG = r05(hissCut * 0.8); why.push("turns down the hiss above 5 kHz"); say(false, "Hissy on top (about " + tone.hissDb.toFixed(0) + " dB more than a clean take)."); }
            const oth = (hissCut <= -1.5 ? [] : [800, 1300, 2000, 5000, 8000]).reduce((a, f) => (Math.abs(by[f]) > Math.abs(a.g) ? { f, g: by[f] } : a), { f: 1300, g: 0 });
            if (Math.abs(oth.g) >= 1.2) { eqOver.midF = oth.f; eqOver.midG = r05(oth.g); eqOver.midQ = 1; why.push((oth.g < 0 ? "dips " : "lifts ") + oth.f + " Hz"); }
            let air = plan.shelf.gainDb;
            // dark beat = voice can sparkle more; bright beat or a noisy take = keep the top gentle
            air += mapc(B.bright, 0.3, 0.0, 0, 0.8) - mapc(B.bright, 0.6, 1, 0, 1.2);
            if (gentle) air = Math.min(air, 0.5);
            if (vh && !vh.airSafe) air = Math.min(air, 0);                       // a breathy voice already has plenty of top end
            air = clamp(air, -2 - 1.5 * fHiss, 2);
            if (Math.abs(air) >= 0.8) { eqOver.air = r05(air); why.push(air > 0 ? "adds air" + (B.bright < 0.4 ? " (the beat is dark, so there's room on top)" : "") : "softens the top because the beat is already bright"); say(false, air > 0 ? "The top end is a bit closed in." : "The beat is bright, so the voice's top end needs to sit back."); }
            if (!why.length || (why.length === 1 && eqOver.hp)) say(true, "Tone is balanced for this beat.");
        }
        chain.push(mkItem("eq", eqOver, why.length ? "Clean-up: " + why.join(", ") + "." : "Gentle clean-up."));

        // ---- dynamics (speed follows the tempo and the way it is delivered)
        const wide = meas.rangeDb > 9 || (type !== "main" && meas.rangeDb > 7);
        if (wide) {
            const ratio = r1(clamp((2 + (meas.rangeDb - 8) * 0.35) * g.comp * sm.comp, 1.8, 6));
            const thr = Math.round(clamp(pct(meas.levels, 0.55) - 1, -45, -10));       // just under the typical loudness
            const rel = Math.round(clamp(beatMs / 2, 70, 260));                          // let go in time with the music (an eighth note)
            const atk = prof.delivery === "rapped" ? 5 : type === "main" ? 14 : 7;
            // estimate average gain reduction so the makeup gain keeps the level the same
            let gr = 0; meas.levels.forEach((l) => { gr += Math.max(0, l - thr) * (1 - 1 / ratio); }); gr /= Math.max(1, meas.levels.length);
            const makeup = Math.round(clamp(gr * 0.75 + 0.5, 1, 8));
            say(false, "Loud and quiet words are " + meas.rangeDb.toFixed(0) + " dB apart, which will jump in and out of the mix.");
            chain.push(mkItem("comp", { thr, ratio, atk, rel, makeup }, "Evens out the volume (" + ratio + ":1), releasing in time with the beat (" + rel + " ms)."));
        } else say(true, "Volume is already steady (" + meas.rangeDb.toFixed(0) + " dB between loud and quiet), so no compressor.");
        if (style === "big" && prof.quality > 0.6) chain.push(mkItem("sat", { drive: 1.5, mix: 10 }, "Adds thickness for a bigger sound."));
        else if (style === "big") say(true, "Skipped added warmth because the take is rough and it would bring up the noise.");

        // ---- backing parts: width depends on how crowded the beat is
        if ((type === "adlib" || type === "harmony" || type === "tag") && V.role !== "harmony") {
            const width = Math.round((type === "harmony" ? 150 : 140) * (1 - 0.2 * B.busy) + (B.space > 0.6 ? 10 : 0));
            chain.push(mkItem("imager", { width }, "Spreads this part wide (" + width + "%) so the lead stays in the middle" + (B.busy > 0.65 ? ", a little less because the beat is already full" : "") + "."));
            say(true, (LABEL[type] ? LABEL[type].replace(/y$/, "ie") + "s" : "This part") + " sit better wide, so I'm widening " + (LABEL[type] ? "them" : "it") + " and leaving the lead centred.");
        }

        // ---- space: size, brightness and amount follow tempo, genre, how full the beat is, and how wet the take already is
        const wet = meas.tailDb != null && meas.tailDb > -24;
        say(wet ? true : false, wet ? "This take already has room sound in it, so I'm adding only a touch of reverb." : "The take is dry, so it sounds close and flat next to a produced beat.");
        const tempoScale = clamp(Math.sqrt(100 / (B.bpm || 100)), 0.75, 1.25);              // slower songs can ring longer
        const decay = clamp(g.decay * tempoScale * (0.7 + 0.5 * B.space), 0.6, 3.2);
        const roleMix = { main: 16, adlib: 28, tag: 26, harmony: 24, other: 20 }[type] || 20;
        const mix = Math.round(clamp(roleMix * g.wet * sm.wet * (0.6 + 0.8 * B.space) * (wet ? 0.4 : 1) * (prof.delivery === "rapped" ? 0.8 : 1), 4, 45));
        const pre = Math.round(clamp(beatMs / 16, 16, 38));        // a 1/64-1/32 note: past ~40 ms the reverb is heard as a separate repeat
        const lp = Math.round(6200 + (1 - B.bright) * 3300), lowMul = r1(0.7 + 0.25 * B.space);
        chain.push(mkItem("reverb", { decay: Math.round(decay * 100) / 100, predelay: pre, mix, lp, lowMul }, "Hall reverb: " + decay.toFixed(1) + " s because it's " + (B.genre ? B.genre.label + " at " : "") + (B.bpm ? Math.round(B.bpm) + " BPM" : "a typical tempo") + (B.space < 0.4 ? " and the beat is full (kept tight)" : B.space > 0.7 ? " and the beat has lots of room (let it bloom)" : "") + "; " + pre + " ms predelay keeps the words clear; its top is rolled off at " + lp + " Hz to suit a " + (B.bright > 0.6 ? "bright" : B.bright < 0.4 ? "dark" : "balanced") + " beat."));

        if (meas.peakDb > -1.5) chain.push(mkItem("limit", { gain: 0, ceiling: -1 }, "Safety ceiling: the take peaks at " + meas.peakDb.toFixed(1) + " dB."));
        if (prof.quality < 0.7 && prof.qualityNotes.length) say(false, "This take is " + prof.qualityNotes.join(" and ") + ", so I kept the boosts gentle. A cleaner re-record would help more than any plugin.");
        let levelRel = null, stereo = null, levelWhy = "";
        if (V.role === "harmony") {
            const why = []; levelRel = harmonyLevelDb(V, B, why); levelWhy = why.join("; ");
            const h = harmonyProduce(chain, say, V, B, style); stereo = h.stereo;
            say(true, "Harmony: " + Math.abs(levelRel) + " dB under the lead (" + levelWhy + ").");
        }
        let partLevel = null;
        if (V.partKind && V.partKind !== "normal") partLevel = partProduce(chain, say, V, B, style, find).level;
        return { findings: find, chain, levelRel, levelWhy, stereo, partLevel };
    }

    // ---------------------------------------------------------------- PARTS THAT SOUND DIFFERENT (v2.26.0)
    // A verse is often sung one way with one bit sung another way (a hum in the intro, a belted note, a floated falsetto, a whisper).
    // The tuning, the effects and the level that suit the rest can sound wrong on that bit, so passages.js cuts it out and each piece is
    // listened to on its own; this reshapes the chain decide() made for the piece, for what the piece IS.
    // V.partInfo = { kind, db (this part's level), baselineDb (the take's normal singing level) } from passages.js.
    function partProduce(chain, say, V, B, style, find) {
        const kind = V.partKind, info = V.partInfo || {}, meas = V.meas;
        const byType = (t) => chain.find((c) => c.type === t), drop = (t) => { const i = chain.findIndex((c) => c.type === t); if (i >= 0) chain.splice(i, 1); return i >= 0; };
        const note = (it, text) => { if (it) it.reason = (it.reason ? it.reason + " " : "") + text; };
        const gap = info.baselineDb != null && info.db != null ? info.baselineDb - info.db : null;       // positive: softer than the take's normal singing
        const beatMs = B.bpm ? 60000 / B.bpm : 600;
        const putLevel = (gain, why) => {
            gain = Math.round(clamp(gain, -12, 6) * 2) / 2; if (Math.abs(gain) < 0.5) return 0;
            const at = chain.findIndex((c) => c.type === "limit"); chain.splice(at < 0 ? chain.length : at, 0, mkItem("level", { gain, pan: 0 }, why)); return gain;
        };
        // what noise cleaning said about a part that IS the steady or breathy sound: it must not be told to the person as a problem, nor cleaned away
        const forget = (re) => { for (let i = find.length - 1; i >= 0; i--) if (re.test(find[i].text || "")) find.splice(i, 1); };
        let level = 0;
        const eq = byType("eq"), rv = byType("reverb"), tn = byType("tune"), pe = byType("pitchedit"), cm = byType("comp"), de = byType("deess");
        if (kind === "hum") {
            drop("gate"); drop("sat"); drop("imager"); drop("clean"); forget(/steady hum or whine|Background noise cleaned|sudden noise|Heard .*hum in the quiet/);       // a hum is soft: a gate would chop it, noise cleaning would take its steady tone for a fan, and it has no S sounds to soften
            if (de) { drop("deess"); }
            if (eq) { eq.params.hp = Math.max(eq.params.hp || 0, 110); eq.params.presG = Math.min(eq.params.presG || 0, 0); eq.params.air = Math.min(eq.params.air || 0, 0); note(eq, "A hum has no words to push forward, so there is no presence or air boost on it."); }
            if (tn) { tn.params.speed = Math.max(tn.params.speed, 40); tn.params.amount = Math.min(tn.params.amount, 85); note(tn, "Slower and a little lighter than the verse, because a hum has no hard attack and over-tuning shows."); }
            if (!cm && meas.rangeDb > 4) chain.splice(Math.max(0, chain.findIndex((c) => c.type === "reverb")), 0, mkItem("comp", { thr: Math.round(clamp(pct(meas.levels, 0.5), -45, -15)), ratio: 2, atk: 20, rel: Math.round(clamp(beatMs / 2, 120, 320)), makeup: 1 }, "A hum that swells and fades is evened out so the quiet start is not lost under the beat."));
            if (rv) { rv.params.mix = Math.round(clamp(rv.params.mix * 1.3, 8, 45)); rv.params.predelay = Math.min(60, rv.params.predelay + 8); rv.params.lp = Math.min(rv.params.lp, 5600); note(rv, "A hum in an intro sits in a room: about a third more reverb with a darker top than the verse."); }
            const target = B.busy < 0.35 ? 7 : 6;                         // a hum is a texture under the lead's level, not a part that competes with it
            if (gap == null) level = putLevel(-5, "The hum is trimmed 5 dB so it stays a soft texture and not a lead.");
            else if (gap < target) level = putLevel(-(target - gap), "The hum is brought down " + (target - gap).toFixed(1).replace(/\.0$/, "") + " dB so it sits " + target + " dB under the normal singing, not as loud as the verse (it was only " + Math.max(0, gap).toFixed(1).replace(/\.0$/, "") + " dB under).");
            say(true, "This part is a hum, so it is treated as a hum: no gate, no presence boost, " + (level ? "trimmed " + Math.abs(level) + " dB, " : "left at its soft level, ") + "more room, and the fader ride is told never to lift it.");
        } else if (kind === "whisper") {
            drop("tune"); drop("pitchedit"); drop("gate"); drop("clean"); drop("sat"); forget(/Background noise cleaned|steady hum or whine|sudden noise|drifts more than a quarter-tone|sit more than a quarter-tone|Heard .*hum in the quiet|noise in the quiet|After the notes were placed|Pitch editor first/);   // a whisper has no pitch to tune, and noise cleaning or a gate would eat it
            if (eq) { eq.params.hp = Math.max(eq.params.hp || 0, 150); eq.params.presG = Math.min(eq.params.presG || 0, 0.5); note(eq, "A whisper is all breath: low cut only, no extra presence."); }
            if (de) { de.params.amount = Math.max(2, (de.params.amount || 4) - 2); note(de, "Gentler than the verse: the breath in a whisper IS the sound."); }
            if (rv) { rv.params.mix = Math.round(clamp(rv.params.mix * 0.65, 4, 30)); rv.params.decay = Math.round(rv.params.decay * 0.85 * 100) / 100; note(rv, "A whisper washes out quickly in reverb, so there is about a third less than on the verse."); }
            if (gap != null && gap > 8) level = putLevel(Math.min(4, (gap - 8) * 0.5 + 1), "A whisper is much quieter than the singing around it, so it is lifted a little (it would disappear under the beat).");
            say(true, "This part is whispered, so no tuning (there is no pitch to tune), no noise cleaning or gate (they would eat the breath), less reverb" + (level ? ", and a small lift of " + level + " dB" : "") + ".");
        } else if (kind === "belt") {
            if (tn) { tn.params.speed = Math.round(clamp(tn.params.speed * 1.6, 20, 140)); tn.params.humanize = Math.max(tn.params.humanize || 0, 55); tn.params.flex = Math.max(tn.params.flex || 0, 8); note(tn, "Slower and looser than on the verse: a pushed or belted note scoops and bends on purpose, and fast tuning makes that sound robotic."); }
            if (de) { de.params.amount = Math.min(12, (de.params.amount || 4) + 1.5); note(de, "More than the verse: louder singing makes S and T sounds sharper."); }
            else if (meas.sibIdx > 6) chain.splice(Math.max(0, chain.findIndex((c) => c.type === "eq")), 0, mkItem("deess", { amount: 4, freq: V.prof.range === "high" ? 6800 : V.prof.range === "low" ? 5200 : 6000 }, "Loud singing sharpens S sounds, so they are softened on this part."));
            if (eq) { eq.params.presG = Math.min(eq.params.presG || 0, -1); note(eq, "A belted note is already full of presence, so it is taken back 1 dB to avoid a harsh edge."); }
            if (cm) { cm.params.thr = Math.max(-45, cm.params.thr - 3); cm.params.ratio = r1(Math.min(6, cm.params.ratio + 0.6)); note(cm, "Catches the loud notes sooner."); }
            else chain.splice(Math.max(0, chain.findIndex((c) => c.type === "reverb")), 0, mkItem("comp", { thr: Math.round(clamp(pct(meas.levels, 0.6) - 2, -40, -8)), ratio: 3, atk: 8, rel: Math.round(clamp(beatMs / 2, 80, 240)), makeup: 1 }, "Loud notes are caught so they do not jump out of the mix."));
            if (rv) { rv.params.mix = Math.round(clamp(rv.params.mix * 0.75, 4, 40)); rv.params.decay = Math.round(rv.params.decay * 0.85 * 100) / 100; note(rv, "Loud, held notes would wash in a long reverb, so it is shorter and 25% less here."); }
            if (!byType("limit")) chain.push(mkItem("limit", { gain: 0, ceiling: -1.5 }, "Belted notes peak first, so a safety ceiling is kept on this part."));
            if (gap != null && gap < -7) level = putLevel(-(Math.min(4, -gap - 6)), "The belted part is " + Math.abs(gap).toFixed(0) + " dB above the normal singing, so it is eased down a little; it still stays the loudest part.");
            say(true, "This part is belted (louder and brighter), so tuning is slower and looser, S sounds and presence are watched, and the compressor catches it sooner" + (level ? "; eased down " + Math.abs(level) + " dB" : "") + ".");
        } else if (kind === "falsetto") {
            if (tn) { tn.params.speed = Math.round(clamp(tn.params.speed * 1.8, 25, 160)); tn.params.amount = Math.min(tn.params.amount, 85); note(tn, "Gentle and slow: a floated falsetto note wavers a little by nature, and hard tuning on a thin voice sounds artificial."); }
            if (eq) { eq.params.presG = Math.min(eq.params.presG || 0, -0.5); if (B.bright < 0.5) eq.params.air = Math.max(eq.params.air || 0, 0.5); note(eq, "A thin falsetto gets edgy quickly, so no presence boost" + (B.bright < 0.5 ? ", with a touch of air because the beat is dark" : "") + "."); }
            if (cm) { cm.params.ratio = r1(Math.max(1.6, cm.params.ratio - 0.5)); note(cm, "Lighter than the verse: a soft high note should stay delicate."); }
            if (rv) { rv.params.mix = Math.round(clamp(rv.params.mix * 1.25, 6, 45)); rv.params.predelay = Math.min(60, rv.params.predelay + 8); note(rv, "A floated high note sits in more air: about a quarter more reverb with a longer predelay."); }
            if (gap != null && gap > 6) level = putLevel(Math.min(3.5, (gap - 6) * 0.6 + 1), "The falsetto is " + gap.toFixed(0) + " dB softer than the normal singing, so it is lifted a little so it is not lost.");
            say(true, "This part is falsetto, so it gets gentler and slower tuning, no presence boost, more air and reverb" + (level ? ", and a lift of " + level + " dB" : "") + ".");
        }
        return { level };
    }

    // Is this take ALREADY a finished, produced vocal (a stem taken from a released record, a vocal that went through a studio)? Two signs that a raw
    // recording does not show, measured on the real files: it is genuinely WIDE (side/mid >= 0.15; a phone or mic recording is two copies of one
    // channel, ratio under 0.04; the produced stem was 0.48) and/or its notes sit on the semitone grid (72% within 12 cents of it; raw takes 25-35%,
    // chance 24%), which means the pitch was already corrected. Either one is enough to leave the take alone (v2.45.3).
    function producedSigns(widthRatio, pitch) {
        const out = { wide: widthRatio >= 0.15, tuned: false, widthRatio: +widthRatio.toFixed(3), grid: null, is: false, why: [] };
        try {
            const m = pitch && pitch.midi ? Array.from(pitch.midi).filter((x) => Number.isFinite(x)) : [];
            if (m.length >= 150) {
                const dev = m.map((x) => (x - Math.round(x)) * 100), srt = dev.slice().sort((a, b) => a - b), off = srt[srt.length >> 1];
                out.grid = +(dev.filter((d) => Math.abs(d - off) < 12).length / dev.length).toFixed(2);
                out.tuned = out.grid >= 0.55;
            }
        } catch (e) { /* optional */ }
        if (out.wide) out.why.push("it is already wide in stereo (a recording is not)");
        if (out.tuned) out.why.push(Math.round(out.grid * 100) + "% of its notes already sit on the note grid (it was pitch-corrected)");
        out.is = out.wide || out.tuned;
        return out;
    }

    // How wide is this recording already? (a backing part that was recorded in stereo does not need a stereo pair made from it)
    function stereoWidth(ch) {
        if (!ch || ch.length < 2) return 0;
        let m = 0, d = 0; const n = Math.min(ch[0].length, ch[1].length), step = Math.max(1, Math.floor(n / 200000));
        for (let i = 0; i < n; i += step) { const a = ch[0][i], b = ch[1][i]; m += (a + b) * (a + b) / 4; d += (a - b) * (a - b) / 4; }
        return m > 0 ? Math.sqrt(d / m) : 0;
    }

    // ---------------------------------------------------------------- doing several things at once, and stopping (v2.26.2)
    const stoppedError = () => { const e = new Error("Cancelled"); e.cancelled = true; return e; };
    const stopIf = (signal) => { if (signal && signal.aborted) throw stoppedError(); };
    // Like Promise.all(list.map(fn)), but at most `limit` at a time, results in the list's order, the first failure stops the rest from starting.
    async function pmap(list, limit, fn, signal) {
        const out = new Array(list.length); let next = 0, failed = null;
        const run = async () => {
            while (!failed) {
                try { stopIf(signal); } catch (e) { failed = e; return; }
                const i = next++; if (i >= list.length) return;
                try { out[i] = await fn(list[i], i); } catch (e) { failed = failed || e; return; }
            }
        };
        await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, list.length)) }, run));
        if (failed) throw failed;
        return out;
    }
    // How many takes may be listened to at once: not more than there are engine workers (plus one, so the page's own measuring of one
    // take overlaps the engine's work on another), and not so many that their audio copies outgrow the memory allowance.
    function parallelFor(longestSec, forced) {
        if (forced > 0) return Math.floor(forced);
        const workers = Fx.workerLimit ? Fx.workerLimit() : 1, budget = Fx.byteBudget ? Fx.byteBudget() : 160 * 1048576;
        const per = Math.max(1, longestSec) * 44100 * 4 * 3;
        return Math.max(1, Math.min(workers + 1, 4, Math.floor(budget / per)));
    }

    // What a worker needs to see of a take: its pitch track when we already have it (the same audio, so the same track: nothing is lost by
    // not reading it again, and the audio itself does not have to be copied over), otherwise the audio.
    function trackArgs(ch, pitch) {
        if (pitch && pitch.midi && pitch.hop && pitch.midi.length) return { track: { midi: pitch.midi, hop: pitch.hop } };
        return { mono: U.mono(ch) };
    }

    // Listen to one take (or one part of a take). Everything that is measured about it ends up in V; produce() turns V into a plan.
    // ctx: type, style, beat, voiceOverride, forceTune, role ("harmony" = a backing harmony part), lead (the lead's final notes in this
    // clip's time, for a harmony), transpose (move the melody by this many semitones: the same move the rest of the take got),
    // noPassages (do not look for parts that sound different: this already IS one part).
    async function listen(ch, sr, ctx) {
        const type = ctx.type || "main", beat = ctx.beat || {};
        const B = Object.assign({ bpm: null, key: null, busy: 0.5, bright: 0.5, space: 0.5, energy: 0.5, lowWeight: 0.5, genreId: "universal", genre: null, bands: null, sections: [] }, beat);
        const sig = ctx.signal;                                                           // (v2.26.2) an AbortSignal: stop when the person taps Cancel
        stopIf(sig);
        const meas = await measureVocalAsync(ch, sr);
        stopIf(sig);
        if (meas.activeSec < 0.3) return { quiet: true, meas, B, type };

        let pitch = null;
        try { pitch = await Fx.runTask("analyze", { mono: U.mono(ch), sr, rootPc: B.key ? B.key.rootPc : 0, scale: B.key ? B.key.scale : "major", refCents: B.key ? (B.key.refCents || 0) : 0 }, { signal: sig }); } catch (e) { if (e && e.cancelled) throw e; pitch = null; }
        let key = B.key || null, keyNote = "";
        // THE TUNE TARGET IS THE BEAT'S KEY, EVERY TIME (v2.31.1). What the singer sang never decides which notes the voice is pulled to:
        // a vocal sung in another key is MOVED into the beat's key (the note planner below does it) or its off notes are pulled to the
        // nearest note of the beat's key. Before, a key that was only listened (not set by you, not from the Beat Lab) could be replaced
        // by the singing's own key when the voice fitted it 18 points better: that is gone. The singing is used for a key ONLY when the
        // beat has none at all (a vocal alone, a beat with no readable notes): then there is no beat key to tune to, and it says so.
        if (!key && pitch && pitch.notes && pitch.notes.length >= 3) {
            key = keyFromNotes(pitch.notes, pitch.hop && pitch.sr ? pitch.hop / pitch.sr : 0);
            keyNote = " (the beat has no readable key, so this was worked out from the singing)";
        }
        const prof = profileVocal(meas, pitch, { ch, sr, override: ctx.voiceOverride || (typeof window !== "undefined" && window.VLState && window.VLState.voiceOverride) || undefined, role: ctx.type });   // v2.44.3: the Vocals picker (Sung / Rapped) now also decides each Studio lane, not only the Pipeline
        let noise = null;
        try { noise = root.VLClean ? await root.VLClean.analyze(ch, sr) : null; } catch (e) { noise = null; }      // background: fans, wind, cars, shouting
        stopIf(sig);

        // line by line (phrasebrain.js): which lines are rapped, which are sung, which use a note outside the plain key on purpose
        let lineInfo = null;
        try { if (root.PhraseBrain && pitch && pitch.notes && key) lineInfo = root.PhraseBrain.analyze({ notes: pitch.notes, hopSec: pitch.hop / pitch.sr, key: { rootPc: key.rootPc, scale: key.scale, alsoAllow: key.alsoAllow }, keyOnly: true, refCents: key.refCents || 0, totalSec: ch[0].length / sr }); } catch (e) { lineInfo = null; }

        // parts of the take that sound different (a hum, a belted note, a falsetto, a whisper)
        let passages = null;
        if (!ctx.noPassages && root.VLPassages && pitch && pitch.midi) { try { passages = root.VLPassages.analyze(ch, sr, { midi: pitch.midi, hop: pitch.hop, sr: pitch.sr || sr }); } catch (e) { passages = null; } }

        const V = { meas, prof, pitch, keyNote, noise, forceTune: ctx.forceTune, key, B, type, role: ctx.role || null, tuneMode: /^(off|light|natural|full)$/.test(ctx.tuneMode || "") ? ctx.tuneMode : "auto", lineInfo, passages, stereo: stereoWidth(ch), produced: producedSigns(stereoWidth(ch), pitch), sourceMode: /^(raw|produced)$/.test(ctx.sourceMode || "") ? ctx.sourceMode : "auto", ch, sr, partKind: ctx.partKind || null, partInfo: ctx.partInfo || null };
        await planNotesFor(V, ctx);
        return V;
    }

    // Where should every note sit? The Pitch editor's job, planned BEFORE the tuner (v2.26.0): see planNotes in fxrack-dsp.js.
    async function planNotesFor(V, ctx) {
        V.notePlan = null;
        const { key, pitch, prof } = V;
        const rapped = prof.delivery === "rapped" && !V.forceTune;
        if (!key || !pitch || !pitch.notes || pitch.notes.length < (ctx.transpose != null ? 1 : 2) || rapped || ctx.handPitched || ctx.notes === false) return;       // (a one-note hum still follows the move the rest of the take got)
        const li = V.lineInfo, trust = li && !li.globalMismatch && li.keyCoverage >= 0.55;
        const skip = li ? li.phrases.filter((p) => p.delivery === "rapped").map((p) => ({ start: p.start, end: p.end })) : [];
        const softer = ctx.partKind === "falsetto" || ctx.partKind === "belt" || ctx.partKind === "hum";                // notes that are pushed or floated are corrected only when clearly off
        try {
            V.notePlan = await Fx.runTask("planNotes", {
                ...trackArgs(V.ch, pitch), sr: V.sr, rootPc: key.rootPc, scale: key.scale, alsoAllow: key.alsoAllow, refCents: key.refCents || 0,
                zones: trust ? li.zones : undefined, skip, lead: ctx.lead, transpose: ctx.transpose,
                leaveCents: softer ? 35 : prof.delivery === "mixed" ? 32 : 22
            }, { signal: ctx.signal });
        } catch (e) { if (e && e.cancelled) throw e; V.notePlan = null; }
    }

    function produce(V, ctx) {
        const style = ctx.style || "polished", type = V.type;
        if (V.quiet) return { findings: [{ ok: true, text: "Almost no singing here, so I left it alone." }], chain: [], meas: V.meas };
        const r = decide(type, V, V.B, style, V.key);
        return { produced: !!r.produced, findings: r.findings, chain: r.chain, meas: V.meas, key: V.key, pitch: V.pitch, prof: V.prof, lineInfo: V.lineInfo, passages: V.passages, notePlan: V.notePlan, levelRel: r.levelRel, levelWhy: r.levelWhy, stereo: r.stereo, partLevel: r.partLevel, V };
    }

    async function analyzeClip(ch, sr, ctx) {
        const V = await listen(ch, sr, ctx);
        return produce(V, ctx);
    }

    // ---------------------------------------------------------------- flavour placement (only when asked): based on the singing's gaps and the beat's big moments
    const INTENSITY = { subtle: { echo: 0.2, crowd: 1, voice: 1, orbit: 40 }, normal: { echo: 0.4, crowd: 2, voice: 1, orbit: 60 }, lots: { echo: 0.7, crowd: 4, voice: 2, orbit: 80 } };

    // ---------------------------------------------------------------- which extras belong in THIS song and on WHICH lines
    // Autopilot does not wait for someone to switch extras on. From the style, how the vocal is delivered, whether the key is known and
    // where the beat is biggest it decides which extras to use; flavourZones then places them (big sections, line endings) and skips
    // any section whose lines are mostly rapped when the extra needs a sung line (harmony).
    function autoFlavors(B, prof) {
        const g = B.genreId || "universal", rapped = prof && prof.delivery === "rapped", sung = !rapped;
        const f = { doubs: false, tails: false, crowd: false, voice: false, orbit: false, ride: true, resonance: true, harmony: false }, why = ["Fader ride on: the level follows the vocal line by line.", "Shimmer layer: only if it suits this song (it decides itself)."];
        const big = (B.sections || []).length > 0;
        if (big) { f.doubs = true; why.push("Doubles in the biggest sections of the beat" + (rapped ? " (rap ad-lib style)." : ".")); }
        f.tails = true; why.push("A short echo on the last word of lines that have room for it.");
        if (sung && B.key && (g === "rnb" || g === "afrobeats" || g === "amapiano")) { f.harmony = true; why.push("Key-locked backing harmony in the big sections, only on sung lines."); }
        return { flavors: f, why };
    }

    function flavourZones(meas, flavors, B, clipStart, clipDur, type, intensity, who) {
        const zones = [], rel = (t) => t - clipStart, inten = INTENSITY[intensity] || INTENSITY.normal;
        const phr = meas.phrases || [];
        if (type !== "main" || !phr.length) return zones;
        const beatMs = B.bpm ? 60000 / B.bpm : 600, energy = B.energy != null ? B.energy : 0.5, g = GENRE[B.genreId] || GENRE.universal;
        const hot = (t) => (B.sections || []).some((s) => t >= s.start && t <= s.end);
        const spaced = (list, minSep, cap) => { const out = []; list.forEach((p) => { if (out.length < cap && out.every((q) => Math.abs(q.i - p.i) >= minSep)) out.push(p); }); return out; };

        if (flavors.doubs) {
            (B.sections || []).forEach((s) => {
                const a = Math.max(0, rel(s.start)), b = Math.min(clipDur, rel(s.end));
                if (b - a < 1.5) return;
                // v2.45.2: a double is AMBIENCE (thickness you feel, not a second voice you hear). It was -12 to -5 dB, 18 ms, 6 cents, bright and wide, which
                // reads as a backing singer. Now -20 to -13 dB (auto), a darker copy 20-30 ms behind with little drift; the lane's "Doubles" menu can turn it
                // off, keep it subtle, or give back the old, obvious double ("full").
                const dm = who && who.doubleMode || "auto";
                if (dm === "off" || dm === "auto") return;          // v2.70.0: Auto uses the Pipeline ambience instead of a copy
                const base = dm === "full" ? Math.round(clamp(-11 + 5 * energy * g.dbl, -12, -5)) : dm === "subtle" ? Math.round(clamp(-33 + 4 * energy * g.dbl, -33, -27)) : Math.round(clamp(-33 + 4 * energy * g.dbl, -34, -27));   // measured: the two voices of the Doubler add up, so the real level sits 1-2 dB above the setting
                const level = base, delay = dm === "full" ? Math.round(clamp(14 + 8 * (1 - (B.busy || 0.5)), 12, 24)) : Math.round(clamp(9 + 6 * (1 - (B.busy || 0.5)), 9, 15));   // v2.46.1: 9-15 ms (thickness); 20-30 ms is the classic slap that is heard as a repeat
                const dprm = dm === "full" ? { level, delay, spread: 85 } : { level, delay, spread: 40, detune: 5, tone: 5500 };
                zones.push({ start: a, end: b, label: "Doubles in the big section", chain: [mkItem("doubler", dprm, "Doubles the lead only where the beat is biggest, at " + level + " dB and " + delay + " ms" + (dm === "full" ? ", tight enough to sound like one thick voice." : ", darker and low, so it thickens the voice without sounding like a second singer."))] });
            });
        }
        if (flavors.harmony) {
            // Backing harmonies in the big sections only, in the beat's key, and never on a rapped vocal or when the key is unknown
            const pr = who && who.prof;
            if (pr && pr.delivery !== "rapped" && B.key) {
                const high = pr.range === "high" || (pr.f0 && pr.f0 > 330);
                const g2 = B.genreId, v = high ? ["3rd below", "off"] : g2 === "rnb" ? ["3rd above", "5th above"] : g2 === "trap" || g2 === "rap" ? ["octave below", "off"] : ["3rd above", "off"];
                const level = Math.round(clamp(-18 + 6 * energy, -18, -12));
                (B.sections || []).forEach((s) => {
                    const a = Math.max(0, rel(s.start)), b = Math.min(clipDur, rel(s.end));
                    if (b - a < 1.5) return;
                    // lines inside this section that are rapped cannot carry a harmony: skip the section when most of its sung time is rap
                    { const L = (who && who.lines) || []; let r = 0, t = 0; L.forEach((l) => { const o = Math.min(b, l.end) - Math.max(a, l.start); if (o > 0) { t += o; if (l.delivery === "rapped") r += o; } }); if (t > 0 && r / t > 0.5) return; }
                    zones.push({ start: a, end: b, label: "Harmony in the big section", chain: [mkItem("harmony", { v1: v[0], v2: v[1], v3: "off", level, key: NOTE[B.key.rootPc], scale: B.key.scale, late: 14, spread: 70 }, "A " + v[0] + (v[1] !== "off" ? " and a " + v[1] : "") + " in " + B.key.label + " only where the beat is biggest, " + Math.abs(level) + " dB under the lead" + (high ? " (below, because this is a high voice)" : "") + ".")] });
                });
            } else zones.skippedHarmony = true;
        }
        if (flavors.tails) {
            // choose the echo time that fits inside each pause, and only use the pauses big enough to let it ring
            const cand = phr.map((p, i) => ({ i, p, gap: p.gapAfter })).filter((c) => c.gap >= 0.8).sort((a, b) => b.gap - a.gap);
            const cap = Math.max(1, Math.round(phr.length * inten.echo));
            const picks = spaced(cand, 2, cap);
            const last = cand.find((c) => c.i === phr.length - 1) || { i: phr.length - 1, p: phr[phr.length - 1], gap: 4 };
            if (!picks.some((c) => c.i === last.i)) picks.push(last);
            picks.forEach((c) => {
                const divs = [["1/4", beatMs], ["1/8 dotted", beatMs * 0.75], ["1/8", beatMs / 2], ["1/16", beatMs / 4]];
                const fit = divs.find((d) => d[1] / 1000 <= c.gap / 2.5) || divs[3];
                const repeats = Math.min(4, Math.floor(c.gap / (fit[1] / 1000))), fb = repeats >= 4 ? 45 : repeats >= 3 ? 38 : 28;
                const end = Math.min(clipDur, c.p.end + 0.05), a = Math.max(c.p.start, end - 0.55);
                const mixv = Math.round(clamp(46 - 16 * energy, 26, 46));
                if (end - a > 0.25) zones.push({ start: a, end, label: "Echo on the last word", chain: [mkItem("delay", { enter: 55, mix: mixv, sync: fit[0], fb }, "Echo (" + fit[0] + ") only on the last word, " + (c.gap > 50 ? "so the song ends with a trail." : "timed so the repeats finish inside the " + c.gap.toFixed(1) + " s pause before the next line."))] });
            });
        }
        if (flavors.crowd) {
            const ok = (g.crowd >= 0.7) || intensity === "lots";
            if (!ok) { zones.skippedCrowd = true; }
            else {
                const cand = phr.map((p, i) => ({ i, p, gap: p.gapAfter })).filter((c) => hot(clipStart + c.p.end) && c.gap >= 0.9).sort((a, b) => b.gap - a.gap);
                const picks = spaced(cand, 2, Math.max(1, Math.min(inten.crowd, Math.ceil(cand.length * 0.5))));
                picks.forEach((c) => {
                    const end = Math.min(clipDur, c.p.end + 0.05), a = Math.max(c.p.start, end - 0.8), size = Math.round(clamp(6 + 10 * energy, 6, 16));
                    if (end - a > 0.3) zones.push({ start: a, end, label: "Crowd answers", chain: [mkItem("crowd", { size, level: -9 }, "A crowd of " + size + " answering the last words, in a big section, where there's a " + c.gap.toFixed(1) + " s gap for them to sing into.")] });
                });
            }
        }
        if (flavors.voice) {
            // best spot: the phrase just before the beat lifts into a big section; otherwise the last phrase
            const starts = (B.sections || []).map((s) => s.start);
            let picks = phr.map((p, i) => ({ i, p, d: Math.min.apply(null, starts.map((s) => Math.abs(s - (clipStart + p.end))).concat([99])) })).filter((c) => c.d < 1.5).sort((a, b) => a.d - b.d).slice(0, inten.voice);
            if (!picks.length) picks = [{ i: phr.length - 1, p: phr[phr.length - 1], d: 99 }];
            const semi = energy > 0.55 ? 5 : -5;
            picks.forEach((c) => {
                const end = Math.min(clipDur, c.p.end + 0.05), a = Math.max(c.p.start, end - 0.35);
                zones.push({ start: a, end, label: "Voice-change spice", chain: [mkItem("voice", { semi, mode: "character" }, "A quick " + (semi > 0 ? "pitched-up" : "pitched-down") + " chop " + (c.d < 1.5 ? "just before the beat lifts into a big section" : "on the final sound") + ", " + (semi > 0 ? "up because the song is high-energy." : "down because the song is laid-back."))] });
            });
        }
        if (flavors.resonance && who && who.prof && root.VLResonance) {
            // the shimmer layer: every number is calculated from this beat and this vocal, and it may decide not to run
            const rp = root.VLResonance.plan({ vibe: B, prof: who.prof, genreId: B.genreId, bpm: B.bpm, beatMs, key: who.key }, intensity === "subtle" ? "subtle" : intensity === "lots" ? "bold" : "auto");
            const dmR = who.doubleMode || "auto", amb = dmR === "full" ? 0 : dmR === "subtle" ? 9 : 5;   // v2.45.2: the ghost harmony, double and echo of the shimmer layer sit deeper (5 dB; 9 subtle)
            if (rp.use && dmR !== "off" && dmR !== "auto") zones.push({ start: 0, end: clipDur, label: "Resonance (shimmer)", chain: [mkItem("resonance", { amount: 100, halo: rp.params.halo, dblDelay: rp.params.dblDelay, dblDrift: rp.params.dblDrift, dblBelow: Math.min(30, rp.params.dblBelow + amb), echoTime: rp.params.echoTime, echoBelow: Math.min(34, rp.params.echoBelow + amb), haloBelow: Math.min(34, rp.params.haloBelow + amb), tone: rp.params.dblLp }, rp.notes[0])] });
            else zones.skippedResonance = rp.notes[0];
        }
        if (flavors.orbit) {
            const rate = Math.round(clamp((B.bpm || 100) / 60 / 16, 0.05, 0.4) * 1000) / 1000;      // one slow lap every four bars
            zones.push({ start: 0, end: clipDur, label: "Slow stereo movement", chain: [mkItem("orbit", { rate, am: 25, fm: 20, rotation: 90, mix: inten.orbit }, "Moves the voice around you once every four bars (" + rate + " Hz) so the motion stays in time with the song.")] });
        }
        return zones;
    }

    // ---------------------------------------------------------------- whole project
    function describeBeat(B) { return (B.genre && B.genre.decided ? B.genre.label + " · " : "") + (B.bpm ? Math.round(B.bpm) + " BPM · " : "") + (B.key ? B.key.label + " · " : "") + B.mood; }

    // ---------------------------------------------------------------- the song as a whole (v2.26.0)
    // The final notes of a take in SONG time: where each note will sit after the Pitch editor, or as sung when nothing was drawn.
    function noteSpans(V, clipStart) {
        if (!V || V.quiet) return [];
        if (V.notePlan && V.notePlan.notes) return V.notePlan.notes.map((n) => ({ t0: clipStart + n.t0, t1: clipStart + n.t1, midi: n.to }));
        const p = V.pitch; if (!p || !p.notes || !p.hop || !p.sr) return [];
        const hs = p.hop / p.sr;
        return p.notes.map((n) => ({ t0: clipStart + n.start * hs, t1: clipStart + n.end * hs, midi: n.center }));
    }
    // The same, but as SUNG (before any note is moved): two takes sung in the same key keep their intervals when the melody is moved as a whole
    function rawSpans(V, clipStart) {
        if (!V || V.quiet) return [];
        if (V.notePlan && V.notePlan.notes) return V.notePlan.notes.map((n) => ({ t0: clipStart + n.t0, t1: clipStart + n.t1, midi: n.from }));
        return noteSpans(V, clipStart);
    }
    // How does a take sit against the lead? (consonant = unison, a third, a fourth, a fifth, a sixth or the octave)
    function againstLead(mine, lead) {
        let overlap = 0, cons = 0, mineTot = 0, leadTot = 0;
        lead.forEach((L) => { leadTot += L.t1 - L.t0; });
        mine.forEach((m) => {
            mineTot += m.t1 - m.t0;
            lead.forEach((L) => {
                const o = Math.min(m.t1, L.t1) - Math.max(m.t0, L.t0);
                if (o > 0.04) { overlap += o; const iv = ((Math.round(m.midi - L.midi) % 12) + 12) % 12; if (iv === 0 || iv === 3 || iv === 4 || iv === 5 || iv === 7 || iv === 8 || iv === 9) cons += o; }
            });
        });
        return { overlap, mineTot, leadTot, share: mineTot ? overlap / mineTot : 0, consonance: overlap ? cons / overlap : 0, coverage: leadTot ? Math.min(1, overlap / leadTot) : 0 };
    }
    const sliceCh = (chans, sr, a, b) => { const i0 = Math.max(0, Math.round(a * sr)), i1 = Math.min(chans[0].length, Math.round(b * sr)); return chans.map((c) => c.subarray(i0, i1)); };

    // opts: style, flavors, autoFlavors, intensity, voiceOverride, onProgress(laneName), and (v2.26.2)
    //   onStep({ label, frac })  the step the plan is on and how far along it is (0..1, never goes backwards)
    //   signal                   an AbortSignal: when it fires, the planning stops and rejects with an error whose .cancelled is true
    //   parallel                 listen to this many takes at once (default: what the engine workers and the memory allow)
    async function planProject(lanes, beatBuf, opts) {
        opts = opts || {};
        const sig = opts.signal;
        // progress: every piece of listening is worth its seconds of audio (a rough but steady yardstick); more work found later only slows the bar
        const prog = { total: 0, done: 0, top: 0 };
        const say = (label) => { if (!opts.onStep) return; const f = prog.total > 0 ? Math.min(0.99, prog.done / prog.total) : 0; prog.top = Math.max(prog.top, f); opts.onStep({ label, frac: prog.top }); };
        say("Listening to the beat…");
        const beat = (await analyzeBeat(beatBuf)) || { bpm: null, key: null, sections: [], busy: 0.5, mood: "" };
        stopIf(sig);
        const out = { beat, vibe: beat.mood ? describeBeat(beat) : "", lanes: [] };
        const POL = root.VLAutoPolicy, keyExact = beat.source && (beat.source.key === "Beat Lab" || beat.source.key === "set by you") ? 1 : 0;
        const tick = (n) => { if (opts.onProgress) opts.onProgress(n); };
        const W = { listen: 1, harm: 0.35, part: 0.9, decide: 0.03 };

        // ---- 1. listen to every take once, on its own (where would its notes go, what is it, which parts sound different)
        //         (the takes are independent, so several are listened to at the same time; the order of `items` stays the order of the lanes)
        const jobs = [];
        for (const lane of lanes) {
            for (const clip of lane.clips) {
                if (!clip.buffer) continue;
                if (lane.mixLevel === "mute" || lane.muted) continue;
                jobs.push({ lane, clip });
            }
        }
        const longest = jobs.reduce((m, j) => Math.max(m, j.clip.buffer.duration), 0);
        const limit = parallelFor(longest, opts.parallel);
        jobs.forEach((j) => { prog.total += j.clip.buffer.duration * (W.listen + W.decide); });
        let listened = 0;
        const items = await pmap(jobs, limit, async (j) => {
            const { lane, clip } = j;
            const chans = []; for (let c = 0; c < clip.buffer.numberOfChannels; c++) chans.push(clip.buffer.getChannelData(c));
            const sr = clip.buffer.sampleRate, hand = POL ? POL.handPitched(clip) : false;
            say("Listening to " + lane.name + (jobs.length > 1 ? " (" + (listened + 1) + " of " + jobs.length + ")" : "") + "…");
            const V = await listen(chans, sr, { type: lane.type, tuneMode: lane.tuneMode, sourceMode: lane.sourceMode, style: opts.style, beat, voiceOverride: opts.voiceOverride, beatKeyConfidence: keyExact, handPitched: hand, signal: sig });
            // v2.44.5: what each LEAD lane sounds like on its own (one singer, or one part), so the Pipeline can judge singer by singer
            try { if (lane.type === "main" && V && V.prof) { const vd = V.prof.voice && V.prof.voice.delivery, secs = clip.buffer.duration; if (!lane.voiceInfo || secs > lane.voiceInfo.secs) lane.voiceInfo = { delivery: V.prof.delivery, score: vd && vd.score != null ? vd.score : null, secs, overridden: !!(V.prof.voice && V.prof.voice.overridden), produced: V.sourceMode === "produced" || (V.sourceMode !== "raw" && !!(V.produced && V.produced.is)) }; } } catch (viErr) { /* optional */ }
            listened++; prog.done += clip.buffer.duration * W.listen;
            tick(lane.name); say("Listened to " + lane.name + " (" + listened + " of " + jobs.length + ")");
            return { lane, clip, chans, sr, V, hand };
        }, sig);

        // ---- 2. the lead: its final notes, in song time (a harmony is fitted to these)
        const leads = items.filter((it) => it.lane.type === "main" && !it.V.quiet);
        const lead = [], leadRaw = []; leads.forEach((it) => { noteSpans(it.V, it.clip.start).forEach((n) => lead.push(n)); rawSpans(it.V, it.clip.start).forEach((n) => leadRaw.push(n)); });
        const leadMid = lead.length ? median(lead.map((n) => n.midi)) : null;
        const leadPlan = leads.map((it) => it.V.notePlan).filter(Boolean);
        const leadShift = leadPlan.length ? (leadPlan.slice().sort((a, b) => Math.abs(b.shift || 0) - Math.abs(a.shift || 0))[0].shift || 0) : null;

        // ---- 3. who is a backing harmony: a Harmony lane, or a take under the lead that sings along with it in pleasant intervals
        const harmLanes = [];
        items.forEach((it) => {
            const V = it.V; if (V.quiet || it.lane.type === "main") return;
            let yes = it.lane.type === "harmony";
            if (!yes && leadRaw.length && V.prof && V.prof.delivery !== "rapped") {
                const rel = againstLead(rawSpans(V, it.clip.start), leadRaw);
                yes = rel.mineTot >= 1.5 && rel.share >= 0.5 && rel.consonance >= 0.6;
                if (yes) it.detected = "Sings along under the lead for " + Math.round(rel.share * 100) + "% of its time, and " + Math.round(rel.consonance * 100) + "% of that is in pleasant intervals with the lead, so it is treated as a backing harmony.";
            }
            if (!yes) return;
            it.role = "harmony";
            if (harmLanes.indexOf(it.lane.id) < 0) harmLanes.push(it.lane.id);
        });
        // a harmony is planned again WITH the lead: the same key move as the lead, and every note a pleasant interval from it
        const harmItems = items.filter((it) => it.role === "harmony");
        harmItems.forEach((it) => {
            const V = it.V;
            V.role = "harmony";
            V.hv = { leadMedian: leadMid, count: harmLanes.length, index: harmLanes.indexOf(it.lane.id), coverage: 0 };
            if (lead.length) { const rel = againstLead(noteSpans(V, it.clip.start), lead); V.hv.coverage = rel.coverage; }
        });
        harmItems.forEach((it) => { if (!it.hand) prog.total += it.clip.buffer.duration * W.harm; });
        let replanned = 0;
        await pmap(harmItems, limit, async (it) => {
            if (!it.hand) {
                say("Fitting " + it.lane.name + " to the lead…");
                const leadHere = lead.map((n) => ({ t0: n.t0 - it.clip.start, t1: n.t1 - it.clip.start, midi: n.midi })).filter((n) => n.t1 > 0);
                await planNotesFor(it.V, { lead: leadHere.length ? leadHere : undefined, transpose: leadShift != null ? leadShift : undefined, signal: sig });
                prog.done += it.clip.buffer.duration * W.harm;
            }
            replanned++; tick(it.lane.name); say("Fitted " + it.lane.name + " to the lead (" + replanned + " of " + harmItems.length + ")");
        }, sig);
        // where recorded harmonies sing, the generated VL Harmony layer is not added on top of them
        const harmSpans = []; items.forEach((it) => { if (it.role === "harmony" && !it.V.quiet) noteSpans(it.V, it.clip.start).forEach((n) => harmSpans.push(n)); });
        const covered = (a, b) => { let o = 0; harmSpans.forEach((h) => { o += Math.max(0, Math.min(b, h.t1) - Math.max(a, h.t0)); }); return b > a ? o / (b - a) : 0; };

        // ---- 4. decide, clip by clip (and part by part, when a take has parts that sound different)
        // A take with parts that sound different is cut at the quiet points and each piece is listened to on its own. Those pieces are
        // independent of each other and of the decisions below, so they are all listened to first, side by side.
        const partsOf = (it) => { const pas = it.V.passages; return !it.V.quiet && pas && pas.ok && !pas.wholeKind && !it.role && pas.parts && pas.parts.length > 1 ? pas.parts : null; };
        const partJobs = [];
        items.forEach((it) => { const parts = partsOf(it); if (parts) parts.forEach((part) => partJobs.push({ it, part })); });
        partJobs.forEach((j) => { prog.total += (j.part.end - j.part.start) * W.part; });
        const partV = new Map(); let partsDone = 0;
        await pmap(partJobs, limit, async (j) => {
            const { it, part } = j, { lane, chans, sr, V } = it, pas = V.passages;
            say("Listening to the parts of " + lane.name + " that sound different…");
            const pc = sliceCh(chans, sr, part.start, part.end);
            const info = { kind: part.kind, db: part.passage ? part.passage.db : pas.baseline && pas.baseline.db, baselineDb: pas.baseline ? pas.baseline.db : null };
            const shift = V.notePlan ? V.notePlan.shift || 0 : undefined;
            const Vp = await listen(pc, sr, { type: lane.type, tuneMode: lane.tuneMode, sourceMode: lane.sourceMode, style: opts.style, beat, voiceOverride: opts.voiceOverride, beatKeyConfidence: keyExact, noPassages: true, partKind: part.kind, partInfo: info, transpose: shift, handPitched: it.hand, signal: sig });
            partV.set(part, Vp); partsDone++; prog.done += (part.end - part.start) * W.part;
            say("Listened to " + partsDone + " of " + partJobs.length + " parts");
        }, sig);
        say("Deciding what each take needs…");
        for (const it of items) {
            if (root.VLYield) await root.VLYield();
            stopIf(sig);
            prog.done += it.clip.buffer.duration * W.decide;
            const { lane, clip, chans, sr, V } = it;
            const ctx = { type: lane.type, style: opts.style };
            const entry = { laneId: lane.id, clipId: clip.id, laneName: lane.name, laneType: lane.type, clipName: clip.name, role: it.role || null };
            const finish = (r, p) => {
                // line by line (phrasebrain.js): which lines are rapped, which are sung (the extras below use it)
                const li = p.V.lineInfo;
                if (li && li.summary.lines) {
                    // (a melody that was moved into the beat's key as a whole was read in the key it was SUNG in, so its "outside the key" notes say nothing)
                    const moved = p.V.notePlan && p.V.notePlan.shift;
                    if (li.summary.changedKey && !moved) { const ix = r.findings.findIndex((f) => f && /drifts more than a quarter-tone/.test(f.text || "")); if (ix >= 0) r.findings.splice(ix, 1); }
                    r.findings.push({ ok: true, text: "Listened line by line: " + li.summary.lines + " lines" + (li.summary.rapped ? ", " + li.summary.rapped + " rapped (left as performed)" : "") + (moved ? "." : ", every line tuned to the beat's key.") });
                }
                if (POL) POL.respectHandWork(r.chain, r.findings, clip);        // your own hand work stays yours; hand-fixed notes are not tuned again
                return li;
            };
            const flv = (r) => { let f = opts.flavors || {}; const af = opts.autoFlavors && lane.type === "main" && !it.role ? autoFlavors(beat, r.prof) : null; if (af) { f = af.flavors; r.findings.push({ ok: true, text: "Extras chosen by Autopilot: " + af.why.join(" ") }); } return f; };
            const zonesFor = (r, p, f, start, dur, li) => {
                if (!r.meas || it.role === "harmony" || r.produced) return [];
                const z = flavourZones(r.meas, f, beat, start, dur, lane.type, opts.intensity, { prof: r.prof, key: r.key, lines: li ? li.phrases : null, doubleMode: lane.doubleMode });
                for (let k = z.length - 1; k >= 0; k--) if (z[k].chain[0] && z[k].chain[0].type === "harmony" && covered(start + z[k].start, start + z[k].end) >= 0.5) { z.splice(k, 1); z.harmonyCovered = true; }
                return z;
            };
            const pas = V.passages;
            const wholeKind = !V.quiet && pas && pas.ok && pas.wholeKind && !it.role ? pas.wholeKind : null;
            const parts = partsOf(it);

            if (parts) {
                // one clip, several treatments: cut at the quiet points, listen to each piece on its own, treat each for what it is
                entry.parts = []; entry.findings = []; entry.chain = []; entry.extra = [];
                entry.findings.push({ ok: false, text: "Parts of this take sound different: " + parts.filter((x) => x.kind !== "normal").map((x) => x.kind + " (" + x.start.toFixed(1) + "–" + x.end.toFixed(1) + " s)").join(", ") + ". The tuning, the effects and the level that suit the rest would sound wrong on them, so each part is treated on its own." });
                for (const part of parts) {
                    const Vp = partV.get(part);
                    const rp = produce(Vp, ctx), li = finish(rp, { V: Vp });
                    const f = part.kind === "normal" || part.kind === "belt" ? flv(rp) : {};
                    const extra = zonesFor(rp, Vp, f, clip.start + part.start, part.end - part.start, li);
                    entry.parts.push({ start: part.start, end: part.end, kind: part.kind, label: part.kind === "normal" ? "Normal singing" : part.kind === "hum" ? (part.passage && part.passage.intro ? "Hum in the intro" : "Hum") : part.kind === "belt" ? "Belted part" : part.kind === "falsetto" ? "Falsetto part" : "Whispered part", findings: rp.findings, chain: rp.chain, extra, meas: rp.meas, humPart: part.kind === "hum", notePlan: Vp.notePlan ? { drawn: Vp.notePlan.drawn, total: Vp.notePlan.total, shift: Vp.notePlan.shift } : null });
                    tick(lane.name);
                }
                const first = entry.parts.find((x) => x.meas) || {};
                entry.meas = first.meas; entry.vocal = V.prof ? V.prof.label : "";
                entry.skippedCrowd = false; entry.skippedHarmony = false; entry.skippedResonance = "";
                out.lanes.push(entry); continue;
            }

            if (wholeKind) { V.partKind = wholeKind; V.partInfo = { kind: wholeKind, db: null, baselineDb: null }; entry.humPart = wholeKind === "hum"; }
            const r = produce(V, ctx);
            if (wholeKind) r.findings.unshift({ ok: false, text: "The whole take is " + (wholeKind === "hum" ? "humming" : wholeKind) + ", so it is treated as that, not as a verse." });
            const li = V.quiet ? null : finish(r, { V });
            if (it.detected) r.findings.unshift({ ok: true, text: it.detected });
            const f = flv(r);
            const extra = zonesFor(r, { V }, f, clip.start, clip.duration, li);
            if (it.role === "harmony") { entry.levelRel = r.levelRel; entry.levelWhy = r.levelWhy; entry.stereo = r.stereo; entry.hv = V.hv; }
            Object.assign(entry, { findings: r.findings, chain: r.chain, extra, meas: r.meas, vocal: r.prof ? r.prof.label : "", skippedCrowd: !!extra.skippedCrowd, skippedHarmony: !!extra.skippedHarmony, harmonyCovered: !!extra.harmonyCovered, skippedResonance: extra.skippedResonance || "", notePlan: V.notePlan ? { drawn: V.notePlan.drawn, total: V.notePlan.total, shift: V.notePlan.shift, before: V.notePlan.before.within25Pct, after: V.notePlan.after.within25Pct } : null });
            out.lanes.push(entry);
            tick(lane.name);
        }
        // one level per harmony lane (the mix sets a lane's level, not a clip's): the average of what its clips asked for
        const byLane = {};
        out.lanes.forEach((e) => { if (e.role === "harmony" && e.levelRel != null) (byLane[e.laneId] = byLane[e.laneId] || []).push(e); });
        Object.keys(byLane).forEach((id) => { const a = byLane[id], v = Math.round(a.reduce((x, e) => x + e.levelRel, 0) / a.length * 2) / 2; a.forEach((e) => { e.levelRel = v; }); });
        return out;
    }

    root.VLBrain = { vibeOf, genreOf, analyzeBeat, measureVocal, measureVocalAsync, pmap, parallelFor, analyzeClip, listen, produce, planProject, harmonyLevelDb, parseKey, keyFromNotes, profileVocal, decide, flavourZones, autoFlavors, bandProfile, GENRE, describeBeat };
})(typeof window !== "undefined" ? window : globalThis);
