// ============================================================
// Music Theory engine: the "knows music" part of detection.
//
// Plain JavaScript, no dependencies, works in the page and in Node.
// It does two jobs:
//   1. analyzeKey()  - a harmonic key detector (chroma with tuning
//      correction, bass notes and chord evidence, mode-aware).
//   2. Music knowledge tables and helpers (scales, modes, relative
//      keys, diatonic chords, tempo / genre conventions) that the
//      "Music Brain" uses to check detectors against each other.
//
// It is a rule-based engine built on music theory. It is not a
// language model and it does not "listen" like a person.
// ============================================================
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.MusicTheory = factory();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

    // ---- scales and modes (semitones above the tonic) ----
    const MODES = {
        ionian:     [0, 2, 4, 5, 7, 9, 11],
        dorian:     [0, 2, 3, 5, 7, 9, 10],
        phrygian:   [0, 1, 3, 5, 7, 8, 10],
        lydian:     [0, 2, 4, 6, 7, 9, 11],
        mixolydian: [0, 2, 4, 5, 7, 9, 10],
        aeolian:    [0, 2, 3, 5, 7, 8, 10],
        locrian:    [0, 1, 3, 5, 6, 8, 10]
    };
    const MODE_ORDER = ["ionian", "dorian", "phrygian", "lydian", "mixolydian", "aeolian", "locrian"];
    // How common each mode is in popular music (prior for choosing the tonic). Ionian and aeolian dominate.
    const MODE_PRIOR = { ionian: 1.0, aeolian: 1.0, dorian: 0.55, mixolydian: 0.5, lydian: 0.15, phrygian: 0.12, locrian: 0.01 };
    // Mode -> the major scale (ionian root) that holds the same seven notes: root minus this many semitones.
    const MODE_TO_IONIAN = { ionian: 0, dorian: 2, phrygian: 4, lydian: 5, mixolydian: 7, aeolian: 9, locrian: 11 };

    const mod12 = (x) => ((x % 12) + 12) % 12;

    function scaleNotes(rootPc, mode) {
        const m = MODES[mode] || MODES.ionian;
        return m.map((s) => mod12(rootPc + s));
    }

    // The seven notes of the key that this tonic + mode share (as a 12-slot 0/1 mask).
    function maskOf(rootPc, mode) {
        const mask = new Array(12).fill(false);
        scaleNotes(rootPc, mode).forEach((n) => { mask[n] = true; });
        return mask;
    }

    // Roman-numeral diatonic triads of a mode: [{degree, rootPc, quality, numeral}]
    function diatonicChords(rootPc, mode) {
        const notes = scaleNotes(rootPc, mode);
        const out = [];
        for (let d = 0; d < 7; d++) {
            const r = notes[d], t = notes[(d + 2) % 7], f = notes[(d + 4) % 7];
            const third = mod12(t - r), fifth = mod12(f - r);
            let q = "maj";
            if (third === 3 && fifth === 7) q = "min";
            else if (third === 3 && fifth === 6) q = "dim";
            else if (third === 4 && fifth === 8) q = "aug";
            const base = ["I", "II", "III", "IV", "V", "VI", "VII"][d];
            out.push({
                degree: d, rootPc: r, quality: q,
                numeral: (q === "min" || q === "dim") ? base.toLowerCase() + (q === "dim" ? "°" : "") : base
            });
        }
        return out;
    }

    function relativeOf(rootPc, scale) {      // "major" <-> "minor"
        return scale === "major" ? { root: mod12(rootPc + 9), scale: "minor" } : { root: mod12(rootPc + 3), scale: "major" };
    }

    // =========================================================
    //                         DSP
    // =========================================================
    const _fftCache = {};
    function fftPlan(n) {
        if (_fftCache[n]) return _fftCache[n];
        const levels = Math.log2(n) | 0;
        const rev = new Uint32Array(n);
        for (let i = 0; i < n; i++) {
            let x = i, r = 0;
            for (let b = 0; b < levels; b++) { r = (r << 1) | (x & 1); x >>= 1; }
            rev[i] = r;
        }
        const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
        for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
        return (_fftCache[n] = { n, rev, cos, sin });
    }
    function fft(re, im, plan) {
        const n = plan.n, rev = plan.rev;
        for (let i = 0; i < n; i++) {
            const j = rev[i];
            if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
        }
        for (let size = 2; size <= n; size <<= 1) {
            const half = size >> 1, step = n / size;
            for (let i = 0; i < n; i += size) {
                for (let j = 0, k = 0; j < half; j++, k += step) {
                    const a = i + j, b = a + half;
                    const tr = re[b] * plan.cos[k] + im[b] * plan.sin[k];
                    const ti = -re[b] * plan.sin[k] + im[b] * plan.cos[k];
                    re[b] = re[a] - tr; im[b] = im[a] - ti;
                    re[a] += tr; im[a] += ti;
                }
            }
        }
    }

    // Low-pass and drop the sample rate to about 11 kHz (all the pitch information lives below 4 kHz).
    function decimate(x, sr) {
        const f = Math.max(1, Math.round(sr / 11025));
        if (f === 1) return { x, sr };
        // two cascaded moving averages ~ a triangular FIR low-pass at sr/(2f)
        const n = x.length;
        const a = new Float32Array(n), b = new Float32Array(n);
        const w = f;
        let acc = 0;
        for (let i = 0; i < n; i++) { acc += x[i]; if (i >= w) acc -= x[i - w]; a[i] = acc / w; }
        acc = 0;
        for (let i = 0; i < n; i++) { acc += a[i]; if (i >= w) acc -= a[i - w]; b[i] = acc / w; }
        const m = Math.floor(n / f), out = new Float32Array(m);
        for (let i = 0; i < m; i++) out[i] = b[i * f];
        return { x: out, sr: sr / f };
    }

    // =========================================================
    //                   KEY DETECTION
    // =========================================================
    // Krumhansl-Kessler profiles, used only as a weak tie-breaker for the tonic.
    const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

    function pearson(a, b) {
        let ma = 0, mb = 0;
        for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
        ma /= a.length; mb /= b.length;
        let n = 0, da = 0, db = 0;
        for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; n += x * y; da += x * x; db += y * y; }
        return n / (Math.sqrt(da * db) || 1);
    }


    // Collapse a per-frame list of chord degrees into runs, then find the shortest chord loop that explains them.
    // degrees: array of 0..6 (or null) = diatonic degree of the best 7-note set; returns {loop:[degree...], period, fit}
    function findLoop(degrees, minRun) {
        const runs = [];
        let cur = null, len = 0;
        const push = () => { if (cur != null && len >= (minRun || 3)) { if (!runs.length || runs[runs.length - 1] !== cur) runs.push(cur); } };
        for (const d of degrees) {
            if (d == null) continue;
            if (d === cur) len++; else { push(); cur = d; len = 1; }
        }
        push();
        if (runs.length < 4) return null;
        let best = null;
        for (let L = 1; L <= 6; L++) {
            if (runs.length < L * 2) break;
            for (let off = 0; off < L; off++) {
                let ok = 0, tot = 0;
                for (let i = off; i < runs.length; i++) { tot++; if (runs[i] === runs[off + ((i - off) % L)]) ok++; }
                const fit = ok / tot;
                // prefer short loops; a longer loop must clearly beat a shorter one
                const score = fit - 0.03 * L;
                if (!best || score > best.score) best = { score: score, fit: fit, period: L, loop: runs.slice(off, off + L) };
            }
        }
        return best && best.fit >= 0.8 ? best : null;
    }

    // Degree numbers of a set -> Roman numerals relative to a tonic/mode ("i", "VI", "III", "VII")
    function numeralsFor(loopDegrees, setRootPc, tonicPc, mode) {
        const setNotes = scaleNotes(setRootPc, "ionian");
        const tonicDeg = setNotes.indexOf(tonicPc);
        const dia = diatonicChords(tonicPc, mode);
        return loopDegrees.map((d) => { const rel = (d - tonicDeg + 7) % 7; return dia[rel].numeral; });
    }


    /**
     * keyFromMelody(notes, hopSec): the key of a sung line.
     *   notes: [{center (MIDI, fractional), start, end}]  (frames if hopSec is given, else seconds)
     * A singer is often a little flat or sharp all the way through, so the overall tuning offset is estimated first.
     * Then: the 7-note set that holds most of the (duration-weighted) notes, and the home note from where phrases land and rest.
     */
    function keyFromMelody(notesIn, hopSec) {
        if (!notesIn || notesIn.length < 6) return null;
        const hs = hopSec > 0 ? hopSec : 1;                       // note start/end are in frames when hopSec is given, seconds otherwise
        const notes = notesIn.map((n) => ({ center: n.center, start: n.start * hs, end: n.end * hs }));
        // overall tuning: weighted circular mean of how far each note sits from the nearest semitone
        let sx = 0, sy = 0;
        for (const n of notes) {
            const dur = Math.max(0.05, n.end - n.start), frac = n.center - Math.round(n.center), a = frac * 2 * Math.PI;
            sx += dur * Math.cos(a); sy += dur * Math.sin(a);
        }
        const offset = Math.atan2(sy, sx) / (2 * Math.PI);         // semitones, -0.5..0.5
        const tuningCents = Math.round(offset * 100);
        const hist = new Float64Array(12), fin = new Float64Array(12), first = new Float64Array(12);
        const sorted = notes.slice().sort((a, b) => a.start - b.start);
        sorted.forEach((n, i) => {
            const pc = mod12(Math.round(n.center - offset)), dur = Math.max(0.05, n.end - n.start);
            hist[pc] += Math.sqrt(dur);                                 // a long held note counts more, but not overwhelmingly
            const next = sorted[i + 1];
            if (!next || next.start - n.end > 0.35) fin[pc] += Math.min(1.5, 0.5 + dur);          // the note a phrase comes to rest on
            const prev = sorted[i - 1];
            if (!prev || n.start - prev.end > 0.6) first[pc] += 0.5;
        });
        const norm = (a) => { let t = 0; for (let i = 0; i < 12; i++) t += a[i]; return Array.from(a).map((v) => (t > 0 ? v / t : 0)); };
        const H = norm(hist), F = norm(fin), S = norm(first);
        // 7-note set
        const setScore = new Float64Array(12);
        for (let r = 0; r < 12; r++) { const m = maskOf(r, "ionian"); let sc = 0; for (let i = 0; i < 12; i++) sc += (m[i] ? 1 : -1) * H[i]; setScore[r] = sc; }
        const order = Array.from({ length: 12 }, (_, i) => i).sort((a, b) => setScore[b] - setScore[a]);
        const setRoot = order[0], margin = setScore[order[0]] - setScore[order[1]];
        // home note among the seven (ionian and aeolian preferred: they are what popular melodies mostly use)
        const setNotes = scaleNotes(setRoot, "ionian");
        let best = null, second = -1e9;
        for (let d = 0; d < 7; d++) {
            const t = setNotes[d], mode = MODE_ORDER.find((mm) => MODE_TO_IONIAN[mm] === mod12(t - setRoot));
            const third = mod12(setNotes[(d + 2) % 7] - t);
            const sc = (1.0 * F[t] + 0.7 * H[t] + 0.3 * S[t] + 0.25 * H[mod12(t + 7)] + (third === 3 || third === 4 ? 0.1 : 0)) * (0.45 + 0.55 * MODE_PRIOR[mode]);
            if (!best || sc > best.sc) { if (best) second = best.sc; best = { t: t, mode: mode, sc: sc }; } else if (sc > second) second = sc;
        }
        let rootPc = best.t, scale = best.mode === "aeolian" ? "minor" : "major";
        if (best.mode !== "aeolian" && best.mode !== "ionian") { rootPc = setRoot; scale = "major"; }      // modal: keep the same seven notes
        return {
            rootPc: rootPc, scale: scale, mode: best.mode, modeRootPc: best.t, label: NOTE_NAMES[rootPc] + " " + scale,
            score: setScore[setRoot], confidence: Math.max(0, Math.min(1, margin / 0.25)), tonicConfidence: Math.max(0, Math.min(1, (best.sc - second) / 0.12)),
            tuningCents: tuningCents, mask: maskOf(setRoot, "ionian")
        };
    }

    /**
     * analyzeKey(mono, sr, opts)
     *   mono : Float32Array (mixed to mono)
     *   returns {
     *     key, scale ("Major"|"Minor"),   // spelled so the 7 notes are right even for modes
     *     mode, modeRoot,                  // the richer name, e.g. D dorian
     *     confidence,                      // how sure we are of the 7-note set (what tuning needs)
     *     tonicConfidence,                 // how sure we are of which of the 7 is "home"
     *     mask, chroma, bassChroma, tuningCents, chords: [...], alternatives: [...]
     *   }
     */
    function analyzeKey(monoIn, srIn, opts) {
        opts = opts || {};
        if (!monoIn || monoIn.length < srIn * 3) return { key: null, scale: null, confidence: 0, reason: "Audio too short to find a key." };

        const maxSec = opts.maxSeconds || 100;
        const take = Math.min(monoIn.length, Math.floor(srIn * maxSec));
        const dec = decimate(monoIn.subarray(0, take), srIn);
        const x = dec.x, sr = dec.sr;

        const N = 8192, HOP = 2048;
        const plan = fftPlan(N);
        const win = new Float64Array(N);
        for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
        const binHz = sr / N;
        const kLo = Math.max(2, Math.floor(30 / binHz));
        const kHi = Math.min(N / 2 - 2, Math.floor(3500 / binHz));
        const nBins = kHi - kLo + 1;
        const nFrames = Math.max(0, Math.floor((x.length - N) / HOP) + 1);
        if (nFrames < 4) return { key: null, scale: null, confidence: 0, reason: "Audio too short to find a key." };

        // ---- magnitude spectrogram (bins kLo..kHi) ----
        const spec = new Float32Array(nFrames * nBins);
        const re = new Float64Array(N), im = new Float64Array(N);
        const frameRms = new Float64Array(nFrames);
        for (let f = 0; f < nFrames; f++) {
            const o = f * HOP;
            let e = 0;
            for (let i = 0; i < N; i++) { const v = x[o + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
            frameRms[f] = Math.sqrt(e / N);
            fft(re, im, plan);
            for (let k = 0; k < nBins; k++) {
                const kk = kLo + k;
                spec[f * nBins + k] = Math.sqrt(re[kk] * re[kk] + im[kk] * im[kk]);
            }
        }

        // ---- harmonic / percussive split: median across time keeps sustained notes, drops drum hits ----
        const harm = new Float32Array(nFrames * nBins);
        {
            const W = 9, h = W >> 1, tmp = new Float32Array(W);
            const percW = 25, ph = percW >> 1, ptmp = new Float32Array(percW);
            const Hm = new Float32Array(nFrames * nBins);
            for (let k = 0; k < nBins; k++) {
                for (let f = 0; f < nFrames; f++) {
                    for (let j = 0; j < W; j++) { const ff = Math.min(nFrames - 1, Math.max(0, f - h + j)); tmp[j] = spec[ff * nBins + k]; }
                    Hm[f * nBins + k] = tmp.slice().sort()[h];
                }
            }
            // percussive median across frequency (per frame)
            for (let f = 0; f < nFrames; f++) {
                const base = f * nBins;
                for (let k = 0; k < nBins; k++) {
                    for (let j = 0; j < percW; j++) { const kk = Math.min(nBins - 1, Math.max(0, k - ph + j)); ptmp[j] = spec[base + kk]; }
                    const P = ptmp.slice().sort()[ph];
                    const H = Hm[base + k];
                    // soft mask (Wiener-like, power 2)
                    harm[base + k] = spec[base + k] * (H * H) / (H * H + P * P + 1e-12);
                }
            }
        }

        // ---- peak picking with parabolic interpolation, collect for tuning estimate ----
        const peaks = [];            // per frame: arrays of [freq, weight]
        const tuneHist = new Float64Array(100);
        for (let f = 0; f < nFrames; f++) {
            const base = f * nBins;
            let mx = 0;
            for (let k = 0; k < nBins; k++) if (harm[base + k] > mx) mx = harm[base + k];
            const list = [];
            if (mx > 0 && frameRms[f] > 1e-5) {
                const thr = mx * 0.04;
                for (let k = 2; k < nBins - 2; k++) {
                    const m = harm[base + k];
                    if (m < thr || m < harm[base + k - 1] || m <= harm[base + k + 1]) continue;
                    // parabola on log magnitude
                    const a = Math.log(harm[base + k - 1] + 1e-12), b = Math.log(m + 1e-12), c = Math.log(harm[base + k + 1] + 1e-12);
                    const den = a - 2 * b + c;
                    const d = den === 0 ? 0 : 0.5 * (a - c) / den;
                    const freq = (kLo + k + d) * binHz;
                    if (freq < 40 || freq > 3200) continue;
                    const w = Math.sqrt(m / mx);
                    list.push([freq, w]);
                    if (freq > 90 && freq < 1600) {
                        const cents = 1200 * Math.log2(freq / 440);
                        const dev = ((cents % 100) + 150) % 100;          // 0..100, 50 = exactly in tune
                        tuneHist[Math.min(99, Math.floor(dev))] += w;
                    }
                }
            }
            peaks.push(list);
        }

        // ---- tuning estimate (cents the whole recording is off from A=440), circular-smoothed peak of the histogram ----
        let tuneCents = 0, tuningRaw = 0, tuningStrength = 0;
        {
            let best = -1, bi = 50;
            for (let i = 0; i < 100; i++) {
                let s = 0;
                for (let d = -4; d <= 4; d++) s += tuneHist[(i + d + 100) % 100] * (1 - Math.abs(d) / 5);
                if (s > best) { best = s; bi = i; }
            }
            tuneCents = bi - 50;            // positive = recording is sharp
            tuningRaw = tuneCents;
            // how concentrated the peaks are around that offset (random pitches would put 24% of them within +-12 cents)
            let near = 0, all = 0;
            for (let i = 0; i < 100; i++) { all += tuneHist[i]; const d = Math.min(Math.abs(i - bi), 100 - Math.abs(i - bi)); if (d <= 12) near += tuneHist[i]; }
            tuningStrength = all > 0 ? Math.max(0, Math.min(1, (near / all - 0.24) / 0.5)) : 0;
            if (Math.abs(tuneCents) < 8) tuneCents = 0;       // inside the noise: leave it alone
        }

        // ---- chroma (HPCP-like). `full` uses 100-2000 Hz, `bass` uses 35-260 Hz ----
        const harmonicsW = [1, 0.5, 0.33, 0.25];
        const chromaFrames = new Array(nFrames), bassFrames = new Array(nFrames);
        const spread = (arr, pcFloat, w) => {
            // spread weight over the two nearest pitch classes (linear), keeps semitone precision
            const lo = Math.floor(pcFloat), fr = pcFloat - lo;
            arr[mod12(lo)] += w * (1 - fr);
            arr[mod12(lo + 1)] += w * fr;
        };
        for (let f = 0; f < nFrames; f++) {
            const c = new Float64Array(12), bchr = new Float64Array(12);
            for (const [freq, w] of peaks[f]) {
                const midi = 69 + 12 * Math.log2(freq / 440) - tuneCents / 100;
                if (freq >= 100 && freq <= 2000) {
                    for (let h = 0; h < harmonicsW.length; h++) {
                        const sub = midi - 12 * Math.log2(h + 1);
                        if (sub < 33) break;                  // do not invent notes below A1
                        spread(c, sub, w * harmonicsW[h]);
                    }
                }
                if (freq >= 35 && freq <= 260) spread(bchr, midi, w);
            }
            chromaFrames[f] = c; bassFrames[f] = bchr;
        }

        // ---- smooth over time (~1 s), average into the song-level profile ----
        const nrm = (v) => { let s = 0; for (let i = 0; i < 12; i++) s += v[i]; const o = new Float64Array(12); if (s > 0) for (let i = 0; i < 12; i++) o[i] = v[i] / s; return o; };
        const chroma = new Float64Array(12), bassChroma = new Float64Array(12);
        let used = 0;
        for (let f = 0; f < nFrames; f++) {
            const c = nrm(chromaFrames[f]);
            let tot = 0; for (let i = 0; i < 12; i++) tot += chromaFrames[f][i];
            if (tot <= 0) continue;
            for (let i = 0; i < 12; i++) chroma[i] += c[i];
            const b = nrm(bassFrames[f]);
            for (let i = 0; i < 12; i++) bassChroma[i] += b[i];
            used++;
        }
        if (used < 3) return { key: null, scale: null, confidence: 0, reason: "No clear pitched notes found." };
        for (let i = 0; i < 12; i++) { chroma[i] /= used; bassChroma[i] /= used; }

        // ---- 1. which 7-note set? (12 candidates) ----
        // Score = share of tonal energy that falls inside the set. Each candidate is compared with the others, and a note that is
        // clearly absent counts for more than a note that is merely quiet.
        const setScore = new Float64Array(12);      // index = ionian root
        for (let r = 0; r < 12; r++) {
            const m = maskOf(r, "ionian");
            let inn = 0, out = 0;
            for (let i = 0; i < 12; i++) { if (m[i]) inn += chroma[i]; else out += chroma[i]; }
            setScore[r] = inn - out;
        }
        const smooth = [];
        const SM = 2;     // +/-2 frames ~ 0.4 s around each frame
        for (let f = 0; f < nFrames; f++) {
            const s = new Float64Array(12);
            for (let d = -SM; d <= SM; d++) { const ff = f + d; if (ff < 0 || ff >= nFrames) continue; const c = chromaFrames[ff]; for (let i = 0; i < 12; i++) s[i] += c[i]; }
            smooth.push(nrm(s));
        }

        // How often each note really sounds: the 90th-percentile share of a note in the (smoothed) frames. A note that is played shows up
        // in bursts, in the chords that use it; leakage from drums and bass stays a thin constant film. (Used to spot notes nobody plays.)
        const presence = new Float64Array(12);
        {
            const col = [];
            for (let f = 0; f < nFrames; f++) { let tt = 0; for (let i = 0; i < 12; i++) tt += chromaFrames[f][i]; if (tt > 0) col.push(smooth[f]); }
            for (let i = 0; i < 12; i++) { const v = col.map((c) => c[i]).sort((a, b) => a - b); presence[i] = v.length ? v[Math.min(v.length - 1, Math.floor(0.9 * v.length))] : 0; }
        }

        // ---- 1b. chord-progression plausibility (music knowledge) ----
        // When a loop only plays two or three chords, several 7-note sets fit the notes equally well (Bm-G fits G major and D major).
        // Popular music uses some chord roles far more than others (I, IV, V, vi are common; iii and vii are rare), so the set in
        // which the observed chords play the most common roles is the likelier reading.
        const DEG_W = [1.0, 0.6, 0.35, 0.9, 0.9, 0.95, 0.1];
        const triadHist = { maj: new Float64Array(12), min: new Float64Array(12) };
        for (let f = 0; f < nFrames; f++) {
            let tt = 0; for (let i = 0; i < 12; i++) tt += chromaFrames[f][i];
            if (tt <= 0) continue;
            const c = smooth[f] || nrm(chromaFrames[f]);
            let bq = "maj", br = 0, bs = -1;
            for (let r = 0; r < 12; r++) {
                const sM = c[r] + c[mod12(r + 4)] + c[mod12(r + 7)], sm = c[r] + c[mod12(r + 3)] + c[mod12(r + 7)];
                if (sM > bs) { bs = sM; bq = "maj"; br = r; }
                if (sm > bs) { bs = sm; bq = "min"; br = r; }
            }
            triadHist[bq][br] += 1;
        }
        let triadTot = 0; for (let i = 0; i < 12; i++) triadTot += triadHist.maj[i] + triadHist.min[i];
        triadTot = triadTot || 1;
        const plaus = new Float64Array(12);
        for (let r = 0; r < 12; r++) {
            const dc = diatonicChords(r, "ionian");
            let p = 0;
            for (let d = 0; d < 7; d++) {
                const q = dc[d].quality === "min" ? "min" : "maj";
                if (dc[d].quality === "dim" || dc[d].quality === "aug") continue;
                p += triadHist[q][dc[d].rootPc] * DEG_W[d];
                const oq = q === "maj" ? "min" : "maj";
                p -= 0.3 * triadHist[oq][dc[d].rootPc];          // right root, wrong quality for this key
            }
            plaus[r] = p / triadTot;
        }
        // Only sets the audio cannot tell apart (within BAND of the best) are re-ranked by plausibility; clear audio evidence always wins.
        const LAMBDA = opts.plausWeight != null ? opts.plausWeight : 0.5, BAND = opts.plausBand != null ? opts.plausBand : 0.06;
        const bestAudio = Math.max.apply(null, Array.from(setScore));
        const setFinal = new Float64Array(12);
        for (let r = 0; r < 12; r++) setFinal[r] = setScore[r] >= bestAudio - BAND ? setScore[r] + LAMBDA * plaus[r] : setScore[r] - 10;
        const order = Array.from({ length: 12 }, (_, i) => i).sort((a, b) => setFinal[b] - setFinal[a]);
        let bestSetRoot = order[0];
        const margin = setScore[bestSetRoot] - Math.max(...order.slice(1).map((r) => setScore[r]));   // audio-only margin (plausibility never inflates confidence)
        const setConfidence = Math.max(0, Math.min(1, margin / 0.12));

        // ---- 1c. the same reading, section by section (v2.29.3) ----
        // One reading for the whole file hides two things a producer hears at once: a beat whose parts do not all sit in the same seven notes
        // (an intro on other chords; a drop a fifth up), and a file whose sections lean to a neighbouring key. So the music is also read in windows,
        // and a window "agrees" with a set when that set is (nearly) the best one for it.
        const frameSec = HOP / sr, AGREE = opts.agreeBand != null ? opts.agreeBand : 0.05;
        const scoresOf = (c) => { const sc = new Float64Array(12); for (let r = 0; r < 12; r++) { const m = maskOf(r, "ionian"); let inn = 0, out = 0; for (let i = 0; i < 12; i++) { if (m[i]) inn += c[i]; else out += c[i]; } sc[r] = inn - out; } return sc; };
        const windowChroma = (a, b) => {
            const c = new Float64Array(12); let used = 0;
            for (let f = a; f < b; f++) { let tt = 0; for (let i = 0; i < 12; i++) tt += chromaFrames[f][i]; if (tt <= 0) continue; const nn = nrm(chromaFrames[f]); for (let i = 0; i < 12; i++) c[i] += nn[i]; used++; }
            if (used) for (let i = 0; i < 12; i++) c[i] /= used;
            return { c, used };
        };
        const agrees = (sc, G) => { let mx = -1e9; for (let r = 0; r < 12; r++) if (sc[r] > mx) mx = sc[r]; return sc[G] >= mx - AGREE; };
        const sectionsAll = [];
        {
            const winF = Math.max(8, Math.round((opts.sectionSec || 12) / frameSec));
            for (let a = 0; a < nFrames; a += winF) {
                const b = Math.min(nFrames, a + winF);
                if (b - a < winF * 0.5) continue;
                const w = windowChroma(a, b);
                if (w.used < (b - a) * 0.4) continue;
                const sc = scoresOf(w.c); let best = 0; for (let r = 1; r < 12; r++) if (sc[r] > sc[best]) best = r;
                let second = -1e9; for (let r = 0; r < 12; r++) if (r !== best && sc[r] > second) second = sc[r];
                sectionsAll.push({ a, b, start: a * frameSec, end: b * frameSec, used: w.used, setRoot: best, margin: sc[best] - second, scores: sc });
            }
        }
        // ---- 2 + 3. for one candidate 7-note set: the chords through time (restricted to that set), then which of its seven notes is "home" ----
        const tot = (arr) => { let sum = 0; for (let i = 0; i < arr.length; i++) sum += arr[i]; return sum || 1; };
        const W = Object.assign({ bass: 1.0, chord: 1.1, support: 0.6, start: 1.2, end: 0.25, energy: 0.6, profile: 0.1, minor: 0 }, opts.weights || {});
        const evalSet = (setRoot) => {
            const diaIonian = diatonicChords(setRoot, "ionian");
            const chordPc = new Float64Array(12);        // time spent on each root (pitch class) among diatonic chords
            const chordLog = [];
            for (let f = 0; f < nFrames; f += 1) {
                const c = smooth[f];
                let sum = 0; for (let i = 0; i < 12; i++) sum += chromaFrames[f][i];
                if (sum <= 0) { chordLog.push(null); continue; }
                let best = -1, bestS = -1e9;
                for (let d = 0; d < 7; d++) {
                    const ch = diaIonian[d];
                    const r = ch.rootPc, th = ch.quality === "min" || ch.quality === "dim" ? 3 : 4, fi = ch.quality === "dim" ? 6 : 7;
                    // triad energy, with a small bonus for the bass actually playing the root
                    const bm = bassFrames[f];
                    let bs = 0; for (let i = 0; i < 12; i++) bs += bm[i];
                    const sc = c[r] + c[mod12(r + th)] + c[mod12(r + fi)] + (bs > 0 ? 0.35 * bm[r] / bs : 0);
                    if (sc > bestS) { bestS = sc; best = d; }
                }
                chordLog.push(best);
                chordPc[diaIonian[best].rootPc] += 1;
            }
            // Chord at the start of the first stable stretch (loops usually begin on the tonic chord)
            const startChords = new Float64Array(12);
            { let cnt = 0; for (let f = 0; f < chordLog.length && cnt < 24; f++) { if (chordLog[f] == null) continue; startChords[diaIonian[chordLog[f]].rootPc] += 1; cnt++; } }
            // The very first chord that holds for a moment (3+ frames in a row): a loop begins on its home chord far more often than not.
            let firstRoot = -1;
            { let run = 0, prev = -2; for (let f = 0; f < chordLog.length; f++) { const cl = chordLog[f]; if (cl == null) continue; if (cl === prev) run++; else { prev = cl; run = 1; } if (run >= 3) { firstRoot = diaIonian[cl].rootPc; break; } } }
            // Last chords
            const endChords = new Float64Array(12);
            { let cnt = 0; for (let f = chordLog.length - 1; f >= 0 && cnt < 12; f--) { if (chordLog[f] == null) continue; endChords[diaIonian[chordLog[f]].rootPc] += 1; cnt++; } }

            // every mode of the set is a candidate home
            const chordTot = tot(chordPc), bassTot = tot(bassChroma), stTot = tot(startChords), enTot = tot(endChords);
            const cands = [];
            for (let d = 0; d < 7; d++) {
                const tonic = scaleNotes(setRoot, "ionian")[d];
                const mode = MODE_ORDER.find((mm) => MODE_TO_IONIAN[mm] === mod12(tonic - setRoot)) || "ionian";
                const dom = mod12(tonic + 7), sub = mod12(tonic + 5);
                const ev = {
                    bass: bassChroma[tonic] / bassTot,                              // tonic is the most-played bass note
                    chord: chordPc[tonic] / chordTot,                              // tonic chord is the most-played chord
                    support: (chordPc[dom] * 0.5 + chordPc[sub] * 0.3) / chordTot, // dominant and subdominant chords prop it up
                    start: 0.5 * (startChords[tonic] / stTot) + (firstRoot === tonic ? 0.5 : 0),   // where the loop starts: its first chord, and the first few seconds
                    end: endChords[tonic] / enTot,
                    energy: chroma[tonic]
                };
                // key-profile fit of the whole chroma (major profile for major-third modes, minor profile otherwise)
                const third = mod12(scaleNotes(setRoot, "ionian")[(d + 2) % 7] - tonic);
                const prof = third === 4 ? KK_MAJOR : KK_MINOR;
                const rot = []; for (let i = 0; i < 12; i++) rot.push(prof[mod12(i - tonic)]);
                ev.profile = pearson(Array.from(chroma), rot);
                const score = W.bass * ev.bass + W.chord * ev.chord + W.support * ev.support + W.start * ev.start + W.end * ev.end + W.energy * ev.energy + W.profile * ev.profile + (mode === "aeolian" ? W.minor : 0);
                cands.push({ setRoot, tonic, mode, third, score: score * (0.4 + 0.6 * MODE_PRIOR[mode]), ev });
            }
            cands.sort((a, b) => b.score - a.score);
            return { setRoot, diaIonian, chordPc, chordLog, startChords, endChords, firstRoot, chordTot, cands };
        };

        // ---- 2b. sets that differ only by a note nobody plays ----
        // A loop like Am - F - C - Dm never plays B or B-flat, so "C major / A minor" and "F major / D minor" fit the notes equally well; the
        // tiny difference between them is leakage from drums and bass, which is not music. Every set that holds all the notes really
        // played, and differs from the best one only in notes that hardly ever sound (presence below the leakage floor), is a tie. Ties are settled the way a musician would:
        // where the loop starts, which chord it rests on, and where the bass sits (the same home-note evidence used in step 3).
        const FLOOR = opts.unplayedFloor != null ? opts.unplayedFloor : 0.12, TIE = opts.tieBand != null ? opts.tieBand : 0.12;
        const tiedSets = [bestSetRoot];
        if (opts.tieBreak !== false) {
            const mb = maskOf(bestSetRoot, "ionian");
            for (let r = 0; r < 12; r++) {
                if (r === bestSetRoot || setScore[r] < bestAudio - TIE) continue;
                const mr = maskOf(r, "ionian"); let same = true;
                for (let i = 0; i < 12; i++) if (mr[i] !== mb[i] && presence[i] >= FLOOR) { same = false; break; }
                if (same) tiedSets.push(r);
            }
        }
        const evals = new Map(); tiedSets.forEach((r) => evals.set(r, evalSet(r)));
        // all candidate homes of all tied sets, best first (a single set when there is no tie: exactly the old behaviour)
        const allCands = []; tiedSets.forEach((r) => evals.get(r).cands.forEach((c) => allCands.push(c)));
        allCands.sort((a, b) => b.score - a.score);
        // The home note's evidence WITHOUT the start and the end of the file: the bass, the chords through the whole file, the chords that prop
        // them up, the energy on the note and the fit of the whole file's profile to that home. (Used here and for the relative-key naming below.)
        const homeless = (c) => (W.bass * c.ev.bass + W.chord * c.ev.chord + W.support * c.ev.support + W.energy * c.ev.energy + W.profile * c.ev.profile) * (0.4 + 0.6 * MODE_PRIOR[c.mode]);
        // v2.32.1: WHERE THE FILE STARTS MUST NOT OUTVOTE EVERYTHING ELSE. The start carries the heaviest single weight (a loop usually begins on its home
        // chord), so a beat that opens on the relative minor's chord for a bar or two (an intro, a pickup) used to be named after that chord even when the
        // bass, the chords through the whole file, the ending and the profile of the whole file all said the relative MAJOR. Measured on a real beat
        // (Greatness, FL Studio export; BandLab and Tunebat both read it as A-flat major): F minor won 1.28 to 1.21 on the start alone, while the other
        // evidence read A-flat 0.84 against F 0.41 (bass 0.13 vs 0.09, chord time 44% vs 14%, profile 0.96 vs 0.70). When the start-free evidence prefers the
        // relative key by a clear margin (relativeSwitch, 0.3) AND the end of the file agrees with it (the start says one thing, the end the other, so the
        // middle decides), the relative key is named first and the other is kept as "also fits". The seven notes
        // are the same either way, so tuning is unchanged; only the name moves.
        let switchedFrom = null;
        const SWITCH = opts.relativeSwitch === false ? Infinity : (opts.relativeSwitch != null ? opts.relativeSwitch : 0.3);
        {
            const t0 = allCands[0], relMode = t0.mode === "aeolian" ? "ionian" : t0.mode === "ionian" ? "aeolian" : null;
            if (relMode) {
                const relTonic = relMode === "ionian" ? mod12(t0.tonic + 3) : mod12(t0.tonic + 9);
                const r0 = allCands.find((c) => c.setRoot === t0.setRoot && c.tonic === relTonic && c.mode === relMode);
                if (r0 && homeless(r0) - homeless(t0) >= SWITCH && r0.ev.end - t0.ev.end >= 0.5) { allCands.splice(allCands.indexOf(r0), 1); allCands.unshift(r0); switchedFrom = t0; }
            }
        }
        const cands = allCands, top = cands[0];
        if (top.setRoot !== bestSetRoot) bestSetRoot = top.setRoot;
        const E = evals.get(bestSetRoot);
        const diaIonian = E.diaIonian, chordPc = E.chordPc, chordLog = E.chordLog, chordTot = E.chordTot;
        const tonicMargin = switchedFrom ? 0.07 : cands[0].score - cands[1].score;      // a switch is "fairly sure" at best (the start disagrees): confidence about 0.58
        const tonicConfidence = Math.max(0, Math.min(1, tonicMargin / 0.12));

        // Spelling that keeps the seven notes right for tuning: dorian etc. are written as the major (ionian) or minor (aeolian) of the same set.
        const spell = (c) => c.mode === "aeolian" ? { root: c.tonic, scale: "Minor" } : c.mode === "ionian" ? { root: c.tonic, scale: "Major" } : { root: c.setRoot, scale: "Major" };   // modal: the relative major (same notes); the modal name stays in `mode`
        const sp = spell(top), spellRoot = sp.root, spellScale = sp.scale;

        // Sets that fit the notes just as well (differ only by a note nobody plays): what else this could be called, and the extra notes a tuner
        // should leave alone (B and B-flat for Am - F - C - Dm), so a wrong guess between them never pulls a sung note.
        const alsoFits = [], alsoAllowPcs = [], tieNotePcs = [];
        if (tiedSets.length > 1) {
            const mTop = maskOf(bestSetRoot, "ionian");
            tiedSets.forEach((r) => {
                if (r === bestSetRoot) return;
                const c = evals.get(r).cands[0], m = maskOf(r, "ionian");
                for (let i = 0; i < 12; i++) if (m[i] && !mTop[i] && alsoAllowPcs.indexOf(i) < 0) alsoAllowPcs.push(i);
                for (let i = 0; i < 12; i++) if (m[i] !== mTop[i] && tieNotePcs.indexOf(i) < 0) tieNotePcs.push(i);       // a note nobody plays: do not pull singers off it either way
                if (c.score < 0.6 * top.score) return;                                  // clearly the weaker reading: not worth naming
                const q = spell(c);
                alsoFits.push({ key: NOTE_NAMES[q.root], scale: q.scale, rootPc: q.root, mode: c.mode, modeRoot: NOTE_NAMES[c.tonic], score: c.score });
            });
        }

        // ---- 2c. neighbouring sets: one note different (v2.29.3) ----
        // B major and F-sharp major share six notes; they differ in E against E-sharp (F). A beat that plays both (a lift to the fifth in the
        // chorus, a borrowed chord, a recording a little off pitch) cannot be named with certainty, and a tuner that picks one of the two pulls
        // every sung note on the other one. A neighbour set is reported when its seven notes fit the music nearly as well AND both notes that
        // separate the two sets really sound (above the leakage floor), or when the section-by-section reading splits between them.
        const NEAR = opts.nearBand != null ? opts.nearBand : 0.15, NEAR_PRES = opts.nearPresence != null ? opts.nearPresence : 0.10, NEAR_SPLIT = opts.nearSplit != null ? opts.nearSplit : 0.3;
        const nearSets = [], nearDebug = [];
        if (opts.nearSets !== false) {
            const mTop = maskOf(bestSetRoot, "ionian");
            for (const r of [mod12(bestSetRoot + 7), mod12(bestSetRoot + 5)]) {
                const m = maskOf(r, "ionian"); let a = -1, b = -1;
                for (let i = 0; i < 12; i++) { if (mTop[i] && !m[i]) a = i; if (m[i] && !mTop[i]) b = i; }
                if (a < 0 || b < 0) continue;
                const gap = setScore[bestSetRoot] - setScore[r];
                // sections (12 s windows) whose own best set is r, or is the best set for the whole file
                let nr = 0, nb = 0; sectionsAll.forEach((sc) => { if (sc.margin >= 0.03 || true) { if (sc.scores[r] > sc.scores[bestSetRoot] + 0.02) nr++; else if (sc.scores[bestSetRoot] > sc.scores[r] + 0.02) nb++; } });
                const split = sectionsAll.length ? Math.min(nr, nb) / sectionsAll.length : 0;
                const both = Math.min(presence[a], presence[b]);
                nearDebug.push({ set: NOTE_NAMES[r], a: NOTE_NAMES[a], b: NOTE_NAMES[b], gap: +gap.toFixed(3), both: +both.toFixed(3), split: +split.toFixed(2), nr, nb });
                if (tiedSets.indexOf(r) >= 0) continue;                                  // already a tie (a note nobody plays)
                if (gap > NEAR) continue;
                if (both >= NEAR_PRES || split >= NEAR_SPLIT) nearSets.push({ setRoot: r, a, b, gap, both, split });
            }
        }

        // The relative key (F major <-> D minor: the same seven notes). Which one is "home" is mostly a matter of where the file starts, so when
        // only the start of the file (and the end) separates the two readings, the other one is named too: the same beat in two files (a
        // video and an audio export, say) can start in different places and would otherwise come out as two different keys.
        // It is named unless the bass, chords and held notes (everything except the start and end of the file) back the top reading on
        // their own by a clear margin. This never changes the notes used for tuning (they are the same seven notes either way).
        const setTie = alsoFits.length > 0;      // the notes themselves cannot decide (B or B-flat never played...): that is what "ambiguous" means
        let relativeTie = false;
        {
            const relTonic = top.mode === "aeolian" ? mod12(top.tonic + 3) : top.mode === "ionian" ? mod12(top.tonic + 9) : -1;
            const rel = relTonic < 0 ? null : (evals.get(bestSetRoot).cands.find((c) => c.tonic === relTonic && c.mode === (top.mode === "aeolian" ? "ionian" : "aeolian")) || null);
            if (rel) {
                const band = opts.relativeBand != null ? opts.relativeBand : 0.15;
                if ((homeless(top) - homeless(rel) < band || switchedFrom) && !alsoFits.some((f) => f.rootPc === rel.tonic && f.scale === (rel.mode === "aeolian" ? "Minor" : "Major"))) {
                    alsoFits.unshift({ key: NOTE_NAMES[rel.tonic], scale: rel.mode === "aeolian" ? "Minor" : "Major", rootPc: rel.tonic, mode: rel.mode, modeRoot: NOTE_NAMES[rel.tonic], score: rel.score, relative: true });
                    relativeTie = true;
                }
            }
        }

        // Near sets: named as "also fits" (with the note that separates them), and the note only the neighbour has is left alone by the tuner.
        const nearNotePcs = [];
        nearSets.forEach((n) => {
            const ev2 = evalSet(n.setRoot), c = ev2.cands[0], q = spell(c);
            if (nearNotePcs.indexOf(n.a) < 0) nearNotePcs.push(n.a);
            if (nearNotePcs.indexOf(n.b) < 0) nearNotePcs.push(n.b);
            if (alsoAllowPcs.indexOf(n.b) < 0) alsoAllowPcs.push(n.b);
            alsoFits.push({ key: NOTE_NAMES[q.root], scale: q.scale, rootPc: q.root, mode: c.mode, modeRoot: NOTE_NAMES[c.tonic], score: c.score, nearSet: true, differsBy: [NOTE_NAMES[n.a], NOTE_NAMES[n.b]] });
        });

        // A modal reading (mixolydian, dorian...) is spelled as the major key of the same seven notes. The plain major and its relative minor are
        // the readings people mean far more often, so they are named too when the modal one tops the list.
        if (top.mode !== "ionian" && top.mode !== "aeolian") {
            const set7 = evals.get(bestSetRoot), pick = (mode, tonic) => set7.cands.find((c) => c.mode === mode && c.tonic === tonic);
            [pick("aeolian", mod12(bestSetRoot + 9)), pick("ionian", bestSetRoot)].forEach((c) => {
                if (!c || c.tonic === spellRoot && (c.mode === "ionian") === (spellScale === "Major")) return;
                const sc2 = c.mode === "aeolian" ? "Minor" : "Major";
                if (!alsoFits.some((f) => f.rootPc === c.tonic && f.scale === sc2)) alsoFits.unshift({ key: NOTE_NAMES[c.tonic], scale: sc2, rootPc: c.tonic, mode: c.mode, modeRoot: NOTE_NAMES[c.tonic], score: c.score, relative: true });
            });
            if (alsoFits.some((f) => f.relative)) relativeTie = true;
        }

        // How well the section-by-section reading agrees with the whole-file reading, and where it moves to another set
        const sectionsOut = sectionsAll.map((sc) => ({ start: +sc.start.toFixed(1), end: +sc.end.toFixed(1), setRoot: NOTE_NAMES[sc.setRoot], margin: +sc.margin.toFixed(3), agrees: agrees(sc.scores, bestSetRoot) }));
        const agreement = sectionsOut.length ? sectionsOut.filter((x) => x.agrees).length / sectionsOut.length : 1;
        const keyChanges = [];
        for (let i = 1; i < sectionsOut.length; i++) { const a = sectionsAll[i - 1], b = sectionsAll[i]; if (a.setRoot !== b.setRoot && a.margin >= 0.03 && b.margin >= 0.03) keyChanges.push({ at: sectionsOut[i].start, from: NOTE_NAMES[a.setRoot], to: NOTE_NAMES[b.setRoot] }); }
        // Doubt is reported, never hidden: a file whose sections or neighbouring sets disagree, or whose home rests on a coin toss, is not "100% sure"
        let confCap = 1, tonicCap = 1;
        if (nearSets.length) { confCap = Math.min(confCap, 0.5); tonicCap = Math.min(tonicCap, 0.5); }
        if (agreement < 0.6) { confCap = Math.min(confCap, 0.5); tonicCap = Math.min(tonicCap, 0.5); }
        if (relativeTie) tonicCap = Math.min(tonicCap, 0.6);

        // chord loop in Roman numerals, relative to the detected home note and mode
        let progression = null;
        {
            const lp = findLoop(chordLog, 3);
            if (lp) {
                const nums = numeralsFor(lp.loop, bestSetRoot, top.tonic, top.mode);
                // start the loop on the tonic chord when it is part of it (how people write it down)
                const ti = lp.loop.findIndex((d) => scaleNotes(bestSetRoot, "ionian")[d] === top.tonic);
                const rot = ti > 0 ? nums.slice(ti).concat(nums.slice(0, ti)) : nums;
                progression = { numerals: rot, text: rot.join(" - "), loopChords: lp.loop.length, fit: lp.fit };
            }
        }
        const alternatives = cands.slice(1, 4).map((c) => ({ tonic: NOTE_NAMES[c.tonic], mode: c.mode, score: c.score }));
        return {
            key: NOTE_NAMES[spellRoot],
            scale: spellScale,
            mode: top.mode,
            modeRoot: NOTE_NAMES[top.tonic],
            confidence: Math.min(setConfidence, confCap),
            tonicConfidence: Math.min(tonicConfidence, tonicCap),
            score: setScore[bestSetRoot],
            margin,
            mask: maskOf(bestSetRoot, "ionian"),
            setRoot: NOTE_NAMES[bestSetRoot],
            chroma: Array.from(chroma),
            presence: Array.from(presence),
            bassChroma: Array.from(bassChroma),
            tuningCents: tuneCents,
            tuningRaw: tuningRaw,
            tuningStrength: tuningStrength,
            chordTimeShare: Array.from(chordPc).map((v) => v / chordTot),
            alternatives,
            ambiguous: setTie,
            relativeTie,
            switched: !!switchedFrom,                      // v2.32.1: the start of the file said the relative key, everything else said this one
            alsoFits,
            alsoAllow: alsoAllowPcs,
            tieNotes: tieNotePcs.sort((a, b) => a - b),
            progression,
            candDebug: opts.debug ? cands.map((c) => ({ set: NOTE_NAMES[c.setRoot], t: NOTE_NAMES[c.tonic], m: c.mode, s: +c.score.toFixed(3), ev: Object.fromEntries(Object.entries(c.ev).map(([k, v]) => [k, +v.toFixed(2)])) })) : undefined,
            nearDebug: opts.debug ? nearDebug : undefined,
            nearSet: nearSets.length > 0,
            nearNotes: nearNotePcs.sort((a, b) => a - b),
            sections: sectionsOut,
            sectionAgreement: agreement,
            keyChanges,
            engine: "musictheory-v1"
        };
    }

    // =========================================================
    //          TEMPO KNOWLEDGE (how fast styles are played)
    // =========================================================
    // The tempo detector cannot always tell 68 from 136: both are the same pulse, one count apart. A musician settles it with
    // genre knowledge: slow-jam R&B is counted at 60-90, trap is counted at 130-170 even when the snare lands half-time.
    // `typical` is where the style is normally counted, `hard` the range outside which a tempo is unusual for that style.
    const GENRE_TEMPO = {
        rnb:       { typical: [58, 98],  hard: [50, 110] },
        rap:       { typical: [76, 100], hard: [68, 112] },
        afrobeats: { typical: [90, 118], hard: [80, 128] },
        amapiano:  { typical: [104, 116], hard: [100, 122] },
        trap:      { typical: [130, 172], hard: [120, 190] }
    };
    // Which count of the pulse (half / as detected / double) fits the style? Returns {bpm, factor, changed, reason}.
    function reconcileTempo(bpm, genreId, opts) {
        const info = GENRE_TEMPO[genreId];
        const same = { bpm: bpm, factor: 1, changed: false, reason: null };
        if (!info || !bpm) return same;
        const inRange = (v, r) => v >= r[0] && v <= r[1];
        const dist = (v) => v < info.typical[0] ? info.typical[0] / v : v > info.typical[1] ? v / info.typical[1] : 1;
        if (inRange(bpm, info.typical)) return same;                       // already normal for the style: never touch it
        const cands = [0.5, 2].map((k) => ({ k: k, v: bpm * k })).filter((c) => inRange(c.v, info.typical));
        if (!cands.length) return same;
        cands.sort((a, b) => dist(a.v) - dist(b.v));
        const pick = cands[0];
        return {
            bpm: pick.v, factor: pick.k, changed: true,
            reason: (pick.k === 0.5 ? "Counted at half speed: " : "Counted at double speed: ") + (opts && opts.label ? opts.label : genreId) +
                " is normally felt at " + info.typical[0] + "-" + info.typical[1] + " BPM"
        };
    }

    return {
        GENRE_TEMPO, reconcileTempo, keyFromMelody, findLoop,
        NOTE_NAMES, MODES, MODE_ORDER, MODE_TO_IONIAN, MODE_PRIOR,
        scaleNotes, maskOf, diatonicChords, relativeOf, mod12,
        analyzeKey, fft, fftPlan, decimate
    };
});
