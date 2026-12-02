/**
 * Voxloop Studio: parts of a take that sound different (v2.26.0)
 *
 * A singer rarely holds one voice for a whole take. A producer listening to a verse hears the place where the singer drops into a
 * hum, leans into a belted note, floats up into falsetto or whispers a line, and gives THAT part its own treatment: the tuning, the
 * compression, the brightness and the space that suit the rest of the verse can be wrong for it.
 *
 * analyze() listens to one take (50 ms at a time) and finds those parts. A part is only reported when it is clearly different from
 * the take's own normal sound:
 *
 *   hum       closed mouth: almost nothing above 2 kHz, steady, no consonants. Absolute test (a hum is a hum in any take).
 *   whisper   breath, not tone: little or no pitch, but louder than the room.     (compared with the take's normal)
 *   belt      louder AND brighter than the take's normal sound (a high note alone is not a belt: it is louder by nature).
 *   falsetto  well above the take's normal pitch (8 semitones or more) AND clearly softer than the take's normal level (5 dB or more) (a high note sung as loud
 *             as the rest is just a high note; singers get quieter when they float up into head voice or falsetto).
 *
 * Each needs a minimum length (a hum 0.6 s, a belted note 0.4 s, a falsetto note 0.35 s, a whisper 0.5 s) and a kind that fills most of
 * the take is the take's normal sound, not a difference. The cuts are moved to the quietest spot within 0.2 s, so a part is cut
 * between syllables, not through one.
 *
 * Pure numbers: no DOM, no audio output. Needs VLFx.util (filters). The thresholds were tuned on synthetic voices and checked for
 * sensible behaviour, not against a library of real singers, so they ask for clear evidence before acting.
 */
(function (root) {
    "use strict";

    const BLK = 0.05;                                   // seconds per measurement block
    const MIN_DUR = { hum: 0.6, whisper: 0.5, belt: 0.4, falsetto: 0.35 };
    const HUM_HF_DB = -30, HUM_REL = 3.2;               // a hum candidate: energy above 2 kHz this far under the total, and a spectral centre this many times the pitch
    const WHOLE_HF_DB = -44, WHOLE_REL = 2.4;           // a take that is ONLY hum has to be far clearer (nothing in the take to compare with: a held "ooh" or "ahh" sits around -25 to -41 dB, a closed-mouth hum much lower)
    const MAX_PARTS = 4;
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const median = (a) => { if (!a.length) return NaN; const s = Float64Array.from(a).sort(); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const U = () => (root.VLFx && root.VLFx.util) || null;

    function hpTwice(m, sr, hz) { const u = U(), c = u.bqCoef("hp", hz, sr, 0.7); return u.bqRun(u.bqRun(m, c), c); }
    const blockDb = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return 10 * Math.log10(Math.max(1e-12, s / Math.max(1, b - a))); };


    // A small radix-2 FFT: the spectral centre of one block (how bright, in Hz) decides how closed the mouth is
    function fft(re, im) {
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
        for (let len = 2; len <= n; len <<= 1) {
            const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
            for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = i + k + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
        }
    }
    const NF = 2048, HANN = (() => { const w = new Float64Array(NF); for (let i = 0; i < NF; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (NF - 1)); return w; })();
    function centroidAt(x, sr, centre) {
        const re = new Float64Array(NF), im = new Float64Array(NF), a = Math.max(0, Math.min(x.length - NF, Math.round(centre - NF / 2)));
        for (let i = 0; i < NF; i++) re[i] = (x[a + i] || 0) * HANN[i];
        fft(re, im);
        let s = 0, sw = 0; const k0 = Math.ceil(80 * NF / sr), k1 = Math.min(NF / 2, Math.floor(8000 * NF / sr));
        for (let k = k0; k < k1; k++) { const p = re[k] * re[k] + im[k] * im[k]; s += p; sw += p * k * sr / NF; }
        return s > 0 ? sw / s : 0;
    }

    // How "closed" is the sound between a and b (seconds)? Used by Auto-ride too, which has no pitch track.
    //   hf2  energy above 2 kHz relative to the whole sound, in dB (a hum: about -30 or lower)
    //   mod  how much the 20 ms loudness jumps about (consonants and plosives make it large, a hum is smooth)
    function humScore(m, sr, a, b, hp2) {
        const s0 = Math.max(0, Math.floor(a * sr)), s1 = Math.min(m.length, Math.floor(b * sr));
        if (s1 - s0 < sr * 0.2) return { hf2: 0, mod: 9, hum: false };
        const hi = hp2 || hpTwice(m, sr, 2000), w = Math.round(0.02 * sr), env = [];
        for (let i = s0; i + w <= s1; i += w) env.push(Math.sqrt(Math.pow(10, blockDb(m, i, i + w) / 10)));
        const mean = env.reduce((t, v) => t + v, 0) / Math.max(1, env.length), sd = Math.sqrt(env.reduce((t, v) => t + (v - mean) * (v - mean), 0) / Math.max(1, env.length));
        const hf2 = blockDb(hi, s0, s1) - blockDb(m, s0, s1), mod = mean > 0 ? sd / mean : 9;
        return { hf2, mod, hum: hf2 <= HUM_HF_DB && mod <= 0.55 };
    }

    // pitch: { midi: Float32Array (NaN = unvoiced), hop (samples), sr }
    function analyze(ch, sr, pitch, opts) {
        opts = opts || {};
        const out = { ok: false, seconds: 0, passages: [], parts: [], cuts: [], wholeKind: null, baseline: null };
        const u = U(); if (!u || !ch || !ch.length) return out;
        const m = u.mono(ch), blk = Math.round(BLK * sr), nb = Math.floor(m.length / blk);
        out.seconds = m.length / sr;
        if (nb < 12) return out;
        const hi = hpTwice(m, sr, 2000);
        const db = new Float32Array(nb), hf = new Float32Array(nb);
        for (let b = 0; b < nb; b++) { db[b] = blockDb(m, b * blk, (b + 1) * blk); hf[b] = blockDb(hi, b * blk, (b + 1) * blk) - db[b]; }
        const loud = Array.from(db).filter((v) => v > -70).sort((a, b) => a - b), top = loud.length ? loud[Math.floor(0.95 * (loud.length - 1))] : -90, thr = Math.max(top - 32, -66);       // (the 95th percentile, not the loudest block: one cough or one belted note must not decide what counts as singing)
        const act = Array.from(db, (v) => v >= thr);

        // pitch per block
        const mid = new Float32Array(nb).fill(NaN), vfr = new Float32Array(nb);
        if (pitch && pitch.midi && pitch.hop) {
            const per = Math.max(1, Math.round(blk / pitch.hop));
            for (let b = 0; b < nb; b++) {
                const f0 = Math.floor(b * blk / pitch.hop), vals = []; let n = 0;
                for (let k = f0; k < f0 + per && k < pitch.midi.length; k++) { n++; if (!isNaN(pitch.midi[k])) vals.push(pitch.midi[k]); }
                vfr[b] = n ? vals.length / n : 0; if (vals.length) mid[b] = median(vals);
            }
        } else return out;

        // smooth the spectral measure over 3 blocks (a single plosive must not decide anything)
        const hfS = new Float32Array(nb);
        for (let b = 0; b < nb; b++) { let s = 0, c = 0; for (let j = -1; j <= 1; j++) { const i = b + j; if (i >= 0 && i < nb && act[i]) { s += hf[i]; c++; } } hfS[b] = c ? s / c : hf[b]; }

        // how bright the sound is for its pitch: spectral centre divided by the pitch (a hum is near 1-3, an open vowel higher)
        const rel = new Float32Array(nb).fill(NaN), cen = new Float32Array(nb).fill(NaN);
        for (let b = 0; b < nb; b++) { if (!act[b] || isNaN(mid[b])) continue; const f0 = 440 * Math.pow(2, (mid[b] - 69) / 12); cen[b] = centroidAt(m, sr, (b + 0.5) * blk); rel[b] = cen[b] / f0; }

        const activeIdx = []; for (let b = 0; b < nb; b++) if (act[b]) activeIdx.push(b);
        if (activeIdx.length < 12) return out;                                  // under 0.6 s of singing: nothing to compare
        out.ok = true;

        // Hum: a candidate block is closed (little above 2 kHz, a low spectral centre for its pitch) and clearly pitched. Only two cases count:
        // a hum that opens the take (before any ordinary singing: the intro) with clearly brighter singing after it, and a take that is
        // nothing but a hum (then the test is stricter). A held "ooh" in the middle of a verse is left as the singer's voice.
        const cand0 = (b) => act[b] && vfr[b] >= 0.8 && !isNaN(rel[b]) && rel[b] <= HUM_REL && hfS[b] <= HUM_HF_DB;
        let humOn = new Set(), runStart = -1, runLast = -1, introRun = null, normalSeen = 0;
        for (let bi = 0; bi <= nb; bi++) {
            if (runStart >= 0 && (bi === nb || bi - runLast > 6)) { if ((runLast + 1 - runStart) * BLK >= MIN_DUR.hum) introRun = { b0: runStart, b1: runLast + 1 }; break; }
            if (bi === nb || !act[bi]) continue;
            if (cand0(bi)) { if (runStart < 0) runStart = bi; runLast = bi; }
            else if (runStart < 0) { normalSeen++; if (normalSeen * BLK >= 0.3) break; }       // ordinary singing came first: no intro hum
        }
        const allHum = activeIdx.filter(cand0);
        if (allHum.length >= 8 && allHum.length / activeIdx.length >= 0.8) {
            const Ra = median(allHum.map((x) => rel[x])), Ha = median(allHum.map((x) => hfS[x]));
            if (activeIdx.length * BLK <= 20 && Ra <= WHOLE_REL && Ha <= WHOLE_HF_DB) { humOn = new Set(allHum); out.wholeKind = "hum"; }
        }
        // (a dark, soft-sung take can look hum-like block by block, so the intro test does not depend on how many blocks are candidates:
        // it compares the hum with the singing after it, and asks for a clear difference)
        if (!out.wholeKind && introRun) {
            const humB = activeIdx.filter((x) => x >= introRun.b0 && x < introRun.b1 && cand0(x));
            const restB = activeIdx.filter((x) => x >= introRun.b1), voicedRest = restB.filter((x) => !isNaN(rel[x]));
            if (voicedRest.length >= 12) {
                const Rh = median(humB.map((x) => rel[x])), Hh = median(humB.map((x) => hfS[x]));
                const Rb = median(voicedRest.map((x) => rel[x])), Hb = median(restB.map((x) => hfS[x]));
                if (Hb - Hh >= 12 || (Rb >= Rh * 1.35 && Hb - Hh >= 8)) humOn = new Set(humB);       // far closed-er than the singing after it, or somewhat closed-er and clearly lower for its pitch
            }
        }
        const isHumBlock = (b) => humOn.has(b);
        const rest = activeIdx.filter((b) => !isHumBlock(b));
        const humShare = 1 - rest.length / activeIdx.length;
        const base = rest.length >= 12 ? rest : activeIdx;
        const voicedBase = base.filter((b) => vfr[b] >= 0.5 && !isNaN(mid[b]));
        const L0 = median(base.map((b) => db[b])), H0 = median(base.map((b) => hfS[b])), M0 = voicedBase.length ? median(voicedBase.map((b) => mid[b])) : NaN;
        const C0 = median(voicedBase.filter((b) => !isNaN(cen[b])).map((b) => cen[b]));
        out.baseline = { db: L0, hf2: H0, midi: M0, centroid: C0, humShare };

        // classify each block
        const kind = new Array(nb).fill("normal");
        for (let b = 0; b < nb; b++) {
            if (!act[b]) { kind[b] = "rest"; continue; }
            if (isHumBlock(b)) { kind[b] = "hum"; continue; }
            if (vfr[b] <= 0.3 && db[b] >= L0 - 20 && hfS[b] >= H0 - 1) { kind[b] = "whisper"; continue; }
            if (vfr[b] >= 0.6 && db[b] >= L0 + 7.5 && hfS[b] >= H0 + 4.5 && (isNaN(M0) || isNaN(mid[b]) || mid[b] <= M0 + 12)) { kind[b] = "belt"; continue; }       // (more than an octave above the normal pitch is a tracking slip, not a belt)          // louder AND brighter: a high note is louder by nature, so pitch alone is no evidence
            if (vfr[b] >= 0.7 && !isNaN(M0) && mid[b] >= M0 + 8 && db[b] <= L0 - 5 && db[b] >= L0 - 13) { kind[b] = "falsetto"; continue; }
        }
        // runs of one kind (a gap of up to two blocks inside a run does not break it)
        const runs = []; let b = 0;
        while (b < nb) {
            const k = kind[b]; if (k === "normal" || k === "rest") { b++; continue; }
            let e = b + 1, last = b;
            while (e < nb && e - last <= 3) { if (kind[e] === k) last = e; e++; }
            runs.push({ kind: k, b0: b, b1: last + 1 }); b = last + 1;
        }
        let cand = runs.filter((r) => (r.b1 - r.b0) * BLK >= MIN_DUR[r.kind]);
        // a kind that fills most of the take is the take's normal sound (a whole falsetto lead, a whispered track): not a difference
        const share = {}; cand.forEach((r) => { share[r.kind] = (share[r.kind] || 0) + (r.b1 - r.b0); });
        cand = cand.filter((r) => r.kind === "hum" ? !out.wholeKind : (share[r.kind] / activeIdx.length) < 0.6);
        if (cand.length > MAX_PARTS) cand = cand.sort((x, y) => (y.b1 - y.b0) - (x.b1 - x.b0)).slice(0, MAX_PARTS).sort((x, y) => x.b0 - y.b0);

        // cut points: the quietest block within 0.2 s of the edge, so a part starts and ends between syllables
        const quiet = (blockAt) => { let best = blockAt, bv = 1e9; for (let j = blockAt - 4; j <= blockAt + 4; j++) { if (j < 1 || j >= nb - 1) continue; const v = db[j] + (act[j] ? 0 : -6); if (v < bv) { bv = v; best = j; } } return (best + 0.5) * BLK; };
        let firstNormal = Infinity;
        for (let i = 0; i < nb; i++) if (act[i] && kind[i] !== "hum") { firstNormal = i * BLK; break; }
        const passages = cand.map((r) => {
            const a = r.b0 * BLK <= 0.25 ? 0 : quiet(r.b0), z = out.seconds - r.b1 * BLK <= 0.25 ? out.seconds : quiet(r.b1);
            const bl = []; for (let i = r.b0; i < r.b1; i++) if (act[i]) bl.push(i);
            const v = bl.filter((i) => !isNaN(mid[i]));
            return { kind: r.kind, start: a, end: Math.max(a + 0.2, z), dur: z - a, db: median(bl.map((i) => db[i])), hf2: median(bl.map((i) => hfS[i])), midi: v.length ? median(v.map((i) => mid[i])) : NaN, intro: r.kind === "hum" && r.b0 * BLK < firstNormal };
        });
        // passages must not overlap; a gap under half a second between two joins them to the later one
        const clean = [];
        passages.sort((x, y) => x.start - y.start).forEach((p) => {
            const prev = clean[clean.length - 1];
            if (prev && p.start < prev.end) { p.start = prev.end; if (p.end - p.start < 0.2) return; }
            if (prev && p.start - prev.end < 0.5 && p.start - prev.end >= 0) { if (prev.kind === p.kind) { prev.end = p.end; prev.dur = prev.end - prev.start; return; } p.start = prev.end; p.dur = p.end - p.start; }
            clean.push(p);
        });
        out.passages = clean;
        // the pieces the take is cut into: normal, then a passage, then normal again
        const parts = []; let at = 0;
        clean.forEach((p) => {
            if (p.start - at > 0.05) parts.push({ start: at, end: p.start, kind: "normal" });
            parts.push({ start: p.start, end: p.end, kind: p.kind, passage: p });
            at = p.end;
        });
        if (out.seconds - at > 0.05) parts.push({ start: at, end: out.seconds, kind: "normal" });
        // a piece of "normal" under 0.3 s is too short to be a clip of its own: it joins its neighbour
        for (let i = parts.length - 1; i >= 0; i--) {
            const p = parts[i]; if (p.kind !== "normal" || p.end - p.start >= 0.3 || parts.length < 2) continue;
            const nb2 = parts[i + 1] || parts[i - 1];
            if (nb2 === parts[i + 1]) nb2.start = p.start; else nb2.end = p.end;
            if (nb2.passage) { if (nb2 === parts[i + 1]) nb2.passage.start = nb2.start; else nb2.passage.end = nb2.end; }
            parts.splice(i, 1);
        }
        if (opts.debug) out.debug = { db, hf: hfS, cen, rel, mid, kind, vfr };
        out.parts = parts;
        out.cuts = parts.slice(1).map((p) => p.start);
        return out;
    }

    root.VLPassages = { analyze, humScore, MIN_DUR, HUM_HF_DB, HUM_REL, MAX_PARTS };
    if (typeof module !== "undefined" && module.exports) module.exports = root.VLPassages;
})(typeof window !== "undefined" ? window : globalThis);
