/**
 * Voxloop Studio — optional fill for missing instruments (v3: a producer's decision, not a loop)
 *
 *  1. GRID      Finds the beat's real tempo (to 0.001%) and where beat 1 of each bar really falls,
 *               so added hits land on the beat's own grid, not on a grid that starts at 0:00.
 *  2. SECTIONS  Looks at the beat bar by bar. Nothing is added to silence, to a sparse intro before the
 *               groove starts, or to a deliberate break where the real drums drop out.
 *  3. VERDICT   fillbrain.js decides like a producer: what kind of beat this is, what that genre needs, what is really
 *               missing (a part that only comes and goes is an arrangement choice, left alone), and the least that fixes it
 *               (one keys part, at most four additions), each with its reason.
 *  4. PARTS     The notes and rhythms are Beat Lab's own arranger (bass riffs, chord comping, plucks, swing, phrase fills) in the
 *               beat's key and tempo, on the beat's own chords where they can be heard. The instruments come from the same
 *               producer brain and the same hard per-genre lists as Beat Lab (soundfit.js).
 *  5. LEVEL     Every added layer is set relative to the beat's own loudness, and rides with it.
 *
 * Only mixes under the real instrumental. Autopilot lets the verdict decide (and holds back when it is not sure).
 */
(function (root) {
    "use strict";

    const MAJOR = [0, 2, 4, 5, 7, 9, 11];
    const MINOR = [0, 2, 3, 5, 7, 8, 10];
    const PROG_MAJOR = [0, 4, 5, 3];       // I V vi IV style, as scale-degree indexes below
    const PROG_MINOR = [0, 5, 2, 6];       // i VI III VII

    const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

    const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

    function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
    function midiToHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
    function dbOf(x) { return 20 * Math.log10(Math.max(x, 1e-12)); }
    function fmtTime(sec) { const s = Math.max(0, Math.round(sec)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
    function isMinor(scale) { return String(scale || "major").toLowerCase().indexOf("min") >= 0; }

    function makeRng(seed) {
        let a = (seed || 1) >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Same energy yardsticks as before: how loud each band is against the whole beat when the part is "ok".
    const REL_THRESHOLD = { kick: -8, snare: -12, hat: -18, bass: -6, chord: -8, pad: -12, piano: -10 };

    function createFillEngine(studio) {

        const design = studio.design, runCascade = studio.runCascade, fft = studio.fft;

        // ---------------------------------------------------------
        // Small DSP helpers
        // ---------------------------------------------------------

        function monoOf(chs) {
            if (chs.length === 1) return chs[0];
            const n = chs[0].length, m = new Float32Array(n);
            for (let c = 0; c < chs.length; c++) { const x = chs[c]; for (let i = 0; i < n; i++) m[i] += x[i] / chs.length; }
            return m;
        }

        // `scratch` (optional, same length as x) is a work array the caller reuses band after band: the result is written into it
        // instead of a new song-length array each time (v2.25.5). The numbers are the same either way.
        function bandpass(x, lo, hi, sr, scratch) {
            hi = Math.min(hi, sr * 0.45);
            const f = [design.highpass(lo, sr), design.highpass(lo, sr), design.lowpass(hi, sr), design.lowpass(hi, sr)];
            if (scratch && scratch.length === x.length) { scratch.set(x); for (let i = 0; i < f.length; i++) studio.runBiquad(scratch, f[i], scratch); return scratch; }
            return runCascade(runCascade(x, f.slice(0, 2)), f.slice(2), true);
        }

        function frameRms(x, hop, frames) {
            const out = new Float32Array(frames);
            for (let f = 0; f < frames; f++) {
                let s = 0;
                const a = f * hop, b = a + hop;
                for (let i = a; i < b; i++) s += x[i] * x[i];
                out[f] = Math.sqrt(s / hop);
            }
            return out;
        }

        function flux(e) {
            const o = new Float32Array(e.length);
            for (let f = 1; f < e.length; f++) o[f] = e[f] > e[f - 1] ? e[f] - e[f - 1] : 0;
            return o;
        }

        function meanOf(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / Math.max(1, a.length); }

        function percentile(arr, p) {
            if (!arr.length) return 0;
            const s = Float64Array.from(arr).sort();
            return s[clamp(Math.floor(p * (s.length - 1)), 0, s.length - 1)];
        }

        function triSmooth(a, w) {
            const out = new Float32Array(a.length);
            for (let i = 0; i < a.length; i++) {
                let s = 0, ws = 0;
                for (let k = -w; k <= w; k++) { const j = i + k; if (j < 0 || j >= a.length) continue; const wt = w + 1 - Math.abs(k); s += a[j] * wt; ws += wt; }
                out[i] = s / ws;
            }
            return out;
        }

        function interp(a, pos) {
            const k = Math.floor(pos);
            if (k < 0 || k + 1 >= a.length) return 0;
            const f = pos - k;
            return a[k] * (1 - f) + a[k + 1] * f;
        }

        // ---------------------------------------------------------
        // 1. Beat grid: tempo + phase, searched coarse -> fine
        // ---------------------------------------------------------

        function gridScore(O, P, ph) {
            let s = 0, n = 0;
            for (let pos = ph; pos < O.length - 2; pos += P) { s += interp(O, pos); n++; }
            return n ? s / n : 0;
        }

        function bestPhase(O, P, step) {
            let best = -1, bestPh = 0;
            for (let ph = 0; ph < P; ph += step) {
                const s = gridScore(O, P, ph);
                if (s > best) { best = s; bestPh = ph; }
            }
            return { score: best, phase: bestPh };
        }

        function findGrid(Oraw, hopSec, bpm0) {

            const Oc = triSmooth(Oraw, 4), Of = triSmooth(Oraw, 1);
            const meanO = meanOf(Oraw) + 1e-12;

            // stage 1: +-3 % in 0.05 % steps on a broad onset curve
            let best = { score: -1, bpm: bpm0, phase: 0 };
            for (let d = -60; d <= 60; d++) {
                const bpm = bpm0 * (1 + d * 0.0005), P = 60 / bpm / hopSec;
                const r = bestPhase(Oc, P, 1);
                // tiny preference for the tempo that was passed in
                const sc = r.score * (1 - 0.0004 * Math.abs(d));
                if (sc > best.score) best = { score: sc, bpm: bpm, phase: r.phase };
            }
            // stage 2 and 3: narrow in on the exact tempo (long songs drift if it is off by even 0.01 %)
            const stages = [{ span: 0.0006, step: 0.00005, curve: Oc, ph: 0.5 }, { span: 0.00006, step: 0.000005, curve: Of, ph: 0.25 }];
            for (const st of stages) {
                const centre = best.bpm;
                let b2 = { score: -1, bpm: centre, phase: best.phase };
                for (let d = -st.span; d <= st.span + 1e-12; d += st.step) {
                    const bpm = centre * (1 + d), P = 60 / bpm / hopSec;
                    const r = bestPhase(st.curve, P, st.ph);
                    if (r.score > b2.score) b2 = { score: r.score, bpm: bpm, phase: r.phase };
                }
                best = b2;
            }

            const P = 60 / best.bpm / hopSec;
            const confidence = gridScore(Of, P, best.phase) / meanO;
            return { bpm: best.bpm, phaseFrames: best.phase, periodFrames: P, confidence: confidence };
        }

        // ---------------------------------------------------------
        // Chroma (pitch-class energy) per bar, key estimate, chord choice
        // ---------------------------------------------------------

        // Pitch-class energy of a stretch of audio, plus two "is there music here" measures:
        //  midTonal: how concentrated the 250-2000 Hz range is on a few notes (chords/pads/keys are; drums and noise are not)
        //  lowTonal: how concentrated 40-160 Hz is on one pitch (a bass line is; a kick's sweep is not)
        function chromaOfSegment(mono, sr, aSample, bSample, N) {
            const chroma = new Float64Array(12);
            const res = { chroma: chroma, midTonal: 0, lowTonal: 0, lowShareDb: -99, midLines: 0, ok: false };
            const len = bSample - aSample;
            if (len < N / 2) return res;
            const windows = clamp(Math.floor(len / (N / 2)), 1, 8);
            const re = new Float64Array(N), im = new Float64Array(N);
            const hann = new Float64Array(N);
            for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
            const binHz = sr / N;
            let used = 0, bestShare = -999;
            for (let w = 0; w < windows; w++) {
                const start = Math.round(aSample + (len - N) * (windows === 1 ? 0.5 : w / (windows - 1)));
                if (start < 0 || start + N > mono.length) continue;
                for (let i = 0; i < N; i++) { re[i] = mono[start + i] * hann[i]; im[i] = 0; }
                fft(re, im);
                const tmp = new Float64Array(12), mid = new Float64Array(12);
                let tot = 0, midTot = 0;
                for (let k = Math.ceil(55 / binHz); k < Math.floor(1500 / binHz); k++) {
                    const mag = Math.pow(Math.sqrt(re[k] * re[k] + im[k] * im[k]), 0.7);
                    const pc = ((Math.round(69 + 12 * Math.log2(k * binHz / 440)) % 12) + 12) % 12;
                    tmp[pc] += mag; tot += mag;
                    if (k * binHz >= 250 && k * binHz <= 2000) { mid[pc] += mag; midTot += mag; }
                }
                if (tot > 0) for (let p = 0; p < 12; p++) chroma[p] += tmp[p] / tot;
                if (midTot > 0) { const m = Array.from(mid).sort((a, b) => b - a); res.midTonal += (m[0] + m[1] + m[2]) / midTot; }
                // how many sharp spectral lines stand 12 dB above their surroundings between 300 Hz and 3 kHz? Notes played together
                // (chords, a pad, keys) make a forest of them; drums are broadband and one bass line only makes a few.
                {
                    const kA = Math.ceil(300 / binHz), kB = Math.floor(3000 / binHz), W = 40, mag2 = new Float64Array(kB - kA + 2 * W + 1);
                    for (let k = kA - W; k <= kB + W; k++) mag2[k - (kA - W)] = k >= 0 && k < N / 2 ? re[k] * re[k] + im[k] * im[k] : 0;
                    let lines = 0, lastK = -99;
                    for (let k = kA; k <= kB; k += 1) {
                        const i = k - (kA - W), v = mag2[i];
                        if (v <= mag2[i - 1] || v < mag2[i + 1] || k - lastK < 6) continue;
                        const around = []; for (let d = -W; d <= W; d += 4) around.push(mag2[i + d]);
                        around.sort((x, y) => x - y);
                        if (v > 16 * Math.max(around[Math.floor(around.length / 2)], 1e-30)) { lines++; lastK = k; }
                    }
                    res.midLines = (res.midLines || 0) + lines;
                }
                // low band: how much of the 40-140 Hz power sits at one pitch, and what share of the low-mid (40-800 Hz) power it is
                let pw = 0, maxP = 0, maxK = 0, totPw = 0;
                const kLo = Math.ceil(40 / binHz), kHi = Math.floor(140 / binHz), P = [];
                for (let k = kLo; k <= kHi; k++) { const q = re[k] * re[k] + im[k] * im[k]; P.push(q); pw += q; if (q > maxP) { maxP = q; maxK = k - kLo; } }
                for (let k = kLo; k < Math.floor(800 / binHz); k++) totPw += re[k] * re[k] + im[k] * im[k];
                // judged on the window where the low end is strongest (a staccato bass is silent between its notes)
                const share = 10 * Math.log10(Math.max(pw, 1e-30) / Math.max(totPw, 1e-30));
                if (share > bestShare) { bestShare = share; res.lowTonal = pw > 0 ? ((P[maxK - 1] || 0) + P[maxK] + (P[maxK + 1] || 0)) / pw : 0; }
                used++;
            }
            if (!used) return res;
            let sum = 0; for (let p = 0; p < 12; p++) sum += chroma[p];
            if (sum > 0) for (let p = 0; p < 12; p++) chroma[p] /= sum;
            res.midTonal /= used; res.midLines /= used; res.lowShareDb = bestShare; res.ok = true;
            return res;
        }

        function estimateKey(chroma) {
            const corr = (a, b) => {
                const ma = meanOf(a), mb = meanOf(b); let n = 0, da = 0, db2 = 0;
                for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db2 += (b[i] - mb) ** 2; }
                return n / Math.sqrt(Math.max(1e-12, da * db2));
            };
            let best = { r: -2, rootPc: 0, scale: "major" };
            for (let root = 0; root < 12; root++) {
                const rot = new Float64Array(12);
                for (let i = 0; i < 12; i++) rot[i] = chroma[(i + root) % 12];
                const rM = corr(rot, KS_MAJOR), rm = corr(rot, KS_MINOR);
                if (rM > best.r) best = { r: rM, rootPc: root, scale: "major" };
                if (rm > best.r) best = { r: rm, rootPc: root, scale: "minor" };
            }
            return best;
        }

        // Best diatonic triad for one bar's chroma. margin = how clearly it beat the runner-up.
        function chooseChord(chroma, rootPc, scale) {
            const degs = isMinor(scale) ? MINOR : MAJOR;
            let best = null, second = -1e9;
            for (let d = 0; d < 7; d++) {
                const pcs = [0, 2, 4].map(o => (rootPc + degs[(d + o) % 7]) % 12);
                let inside = 0;
                for (const p of pcs) inside += chroma[p];
                const score = chroma[pcs[0]] * 1.0 + chroma[pcs[1]] * 0.8 + chroma[pcs[2]] * 0.7 - 0.25 * (1 - inside);
                if (!best || score > best.score) { if (best) second = best.score; best = { degree: d, pcs: pcs, score: score }; }
                else if (score > second) second = score;
            }
            best.margin = best.score - second;
            return best;
        }

        // ---------------------------------------------------------
        // 2. Analysis: grid, bars, per-bar presence of each instrument

        // ---------------------------------------------------------
        // The pocket: where the beat's hits REALLY land against the grid (v2.29.0)
        // ---------------------------------------------------------
        // The grid is found from band energies, which lag the hit itself (filter delay and 5 ms frames), so the measured grid lines sit
        // ABOUT 22 ms AFTER the real attacks. Measured on Beat Lab renders whose true bar line is known: 15-23 ms late with a full kit and
        // 25-28 ms late on a drumless beat (grid from bass and keys). A part laid straight on that grid would drag behind the beat, so every
        // added hit is moved earlier by this lag, which leaves it within about 10 ms of the real attack in every case tested. (Measuring the
        // lag from the beat's own hats and shakers was tried and rejected: their samples swell slowly, so it measured the sample, not the hit.)
        // The off-16th swing is the genre's own (Beat Lab's template for the style), because it cannot be read reliably from the audio.
        const POCKET_SHIFT_SEC = -0.022;
        function measurePocket() { return { shiftSec: POCKET_SHIFT_SEC, swing: null, source: "typical" }; }

        // ---------------------------------------------------------

        function analyze(beatChannels, sr, options) {

            const o = options || {};
            const mono = monoOf(beatChannels), n = mono.length;
            const hop = Math.max(1, Math.round(0.005 * sr)), frames = Math.floor(n / hop), hopSec = hop / sr;
            if (frames < 400) return null;

            const BANDS = {
                kick: [40, 110], snare: [180, 400], crack: [2000, 5000], hat: [6000, 12000],
                bass: [50, 250], low: [40, 160], chord: [300, 900], pad: [600, 2000], piano: [400, 2500], perc: [250, 1000]
            };
            const E = {};
            const scratch = new Float32Array(n);                          // one work array for all the bands
            for (const k in BANDS) E[k] = frameRms(bandpass(mono, BANDS[k][0], BANDS[k][1], sr, scratch), hop, frames);
            E.full = frameRms(mono, hop, frames);
            E.snareCombo = new Float32Array(frames);
            for (let f = 0; f < frames; f++) E.snareCombo[f] = Math.sqrt(E.crack[f] ** 2 + (0.35 * E.snare[f]) ** 2);

            const F = { kick: flux(E.kick), snare: flux(E.snareCombo), hat: flux(E.hat), bass: flux(E.bass), perc: flux(E.perc), chord: flux(E.chord) };

            // --- grid ---
            const mk = meanOf(F.kick) + 1e-12, ms = meanOf(F.snare) + 1e-12, mh = meanOf(F.hat) + 1e-12, mb = meanOf(F.bass) + 1e-12;
            const mc = meanOf(F.chord) + 1e-12;
            const O = new Float32Array(frames);
            // chord changes are strong cues for where the bars start (they usually change on beat 1)
            for (let f = 0; f < frames; f++) O[f] = F.kick[f] / mk + F.snare[f] / ms + 0.6 * F.hat[f] / mh + 0.5 * F.bass[f] / mb + 0.5 * F.chord[f] / mc;
            const bpmIn = clamp(o.bpm || 90, 60, 180);
            const grid = findGrid(O, hopSec, bpmIn);
            const P = grid.periodFrames;

            // Off-beat check. Hi-hats and shakers play on the "and" of every beat, so a grid built from all onsets can lock half a
            // beat late. Drums cannot settle it (an Afro kick often sits off the beat on purpose), but chords can: a chord change is
            // SHARP when the grid is on the beat and smeared when the grid is half a beat off. So the grid is moved half a beat only
            // if the chord changes are clearly sharper there.
            {
                const win0 = Math.round(2 * P * hop), N0 = 8192, trim0 = Math.round(0.08 * P * hop);
                const sharp = (ph) => {
                    let used = 0; const per = [0, 0, 0, 0], cnt = [0, 0, 0, 0];
                    for (let pos = ph + 2 * P, kk = 0; pos < frames - 2 * P - 2 && used < 48; pos += P, kk++) {
                        const c = Math.round(pos * hop);
                        const A0 = chromaOfSegment(mono, sr, c - win0 + trim0, c - trim0, N0), B0 = chromaOfSegment(mono, sr, c + trim0, c + win0 - trim0, N0);
                        if (!A0.ok || !B0.ok) continue;
                        let dot = 0, na = 0, nb = 0;
                        for (let q = 0; q < 12; q++) { dot += A0.chroma[q] * B0.chroma[q]; na += A0.chroma[q] ** 2; nb += B0.chroma[q] ** 2; }
                        per[kk % 4] += 1 - dot / Math.sqrt(Math.max(1e-12, na * nb)); cnt[kk % 4]++; used++;
                    }
                    if (used < 12) return null;
                    let mx = 0, tot = 0; for (let i = 0; i < 4; i++) { const v = per[i] / Math.max(1, cnt[i]); mx = Math.max(mx, v); tot += v; }
                    // peaky = how much the change is concentrated on ONE beat of the bar (real chords); about 1 means no chord pattern at all
                    return { mx, peaky: tot > 0 ? mx / (tot / 4) : 1 };
                };
                const alt = grid.phaseFrames + P / 2 >= P ? grid.phaseFrames - P / 2 : grid.phaseFrames + P / 2;
                const sHere = sharp(grid.phaseFrames), sAlt = sharp(alt);
                if (sHere && sAlt && sAlt.peaky >= 2.0 && sAlt.mx > sHere.mx * 1.5 && sAlt.peaky > sHere.peaky) { grid.phaseFrames = alt; grid.shiftedHalfBeat = true; }
            }

            // --- which of the four beats is beat 1 ---
            const lowO = triSmooth(F.kick, 1), bassO = triSmooth(F.bass, 1);
            const downScore = [0, 0, 0, 0], clapScore = [0, 0, 0, 0], snareO = triSmooth(F.snare, 1), chordO = triSmooth(F.chord, 2);
            let k = 0;
            for (let pos = grid.phaseFrames; pos < frames - 2; pos += P, k++) {
                downScore[k % 4] += interp(lowO, pos) / mk + 0.5 * interp(bassO, pos) / mb + 0.8 * interp(chordO, pos) / mc;
                clapScore[k % 4] += interp(snareO, pos) / ms;
            }
            // a clap or snare on beats 2 and 4 puts beat 1 one beat before each of them (weighted lightly: half-time styles differ)
            for (let i = 0; i < 4; i++) downScore[i] += 0.35 * (clapScore[(i + 1) % 4] + clapScore[(i + 3) % 4]) / 2;

            // Harmonic cue: the chords change on beat 1 of a bar. Compare the pitch content of the two beats before each beat
            // with the two beats after it; the beat position (1 of 4) where that difference is largest is the bar line.
            // Energy peaks (above) cannot tell a chord change from a stab on the off-beat; the notes themselves can.
            {
                const chromaNov = [0, 0, 0, 0];
                const win = Math.round(2 * P * hop), N = 8192;
                const trim = Math.round(0.08 * P * hop);
                let k2 = 0, used = 0;
                for (let pos = grid.phaseFrames + 2 * P; pos < frames - 2 * P - 2 && used < 64; pos += P, k2++) {
                    const c = Math.round(pos * hop);
                    const A = chromaOfSegment(mono, sr, c - win + trim, c - trim, N);
                    const B = chromaOfSegment(mono, sr, c + trim, c + win - trim, N);
                    if (!A.ok || !B.ok) continue;
                    let dot = 0, na = 0, nb = 0;
                    for (let q = 0; q < 12; q++) { dot += A.chroma[q] * B.chroma[q]; na += A.chroma[q] ** 2; nb += B.chroma[q] ** 2; }
                    chromaNov[(k2 + 2) % 4] += 1 - dot / Math.sqrt(Math.max(1e-12, na * nb));
                    used++;
                }
                // k2 started two beats in, so index (k2 + 2) % 4 is the beat index counted from grid.phaseFrames (same as k above)
                const sNov = chromaNov[0] + chromaNov[1] + chromaNov[2] + chromaNov[3];
                const sDown = downScore[0] + downScore[1] + downScore[2] + downScore[3];
                if (used >= 8 && sNov > 0 && sDown > 0) {
                    const CN = (typeof o.chromaDownWeight === "number") ? o.chromaDownWeight : 2.0;
                    for (let i = 0; i < 4; i++) downScore[i] = downScore[i] / sDown + CN * chromaNov[i] / sNov;
                }
            }
            let b0 = 0;
            for (let i = 1; i < 4; i++) if (downScore[i] > downScore[b0]) b0 = i;
            const sorted = downScore.slice().sort((a, b) => b - a);
            const downConfident = sorted[0] > sorted[1] * 1.08;

            const barFrames = 4 * P;
            let s0 = grid.phaseFrames + b0 * P;                 // first beat 1 at or after frame 0 (within one bar)
            while (s0 >= barFrames) s0 -= barFrames;
            const barStartFrame = (j) => s0 + (j - 1) * barFrames;   // bar 0 is the partial bar before the first beat 1
            const nBars = Math.ceil((frames - s0) / barFrames) + 1;

            // --- bar by bar ---
            const bars = [];
            for (let j = 0; j < nBars; j++) {
                const fa = barStartFrame(j), fb = fa + barFrames;
                const a = Math.max(0, Math.round(fa)), b = Math.min(frames, Math.round(fb));
                if (b - a < barFrames * 0.35) { bars.push({ j: j, empty: true, fullDb: -120 }); continue; }
                const bar = { j: j, a: a, b: b, startFrame: fa };
                let sf = 0; for (let f = a; f < b; f++) sf += E.full[f] ** 2;
                bar.fullDb = dbOf(Math.sqrt(sf / (b - a)));
                bar.fullLin = Math.sqrt(sf / (b - a));
                bar.rel = {}; bar.peaks = {};
                // measured on the inside of the bar, so the neighbouring bars' note starts do not leak into this bar's levels
                const trimF = Math.round(0.05 * (b - a)), ra = a + trimF, rb = b - trimF;
                const names = { kick: E.kick, snare: E.snareCombo, hat: E.hat, bass: E.bass, low: E.low, chord: E.chord, pad: E.pad, piano: E.piano };
                for (const nm in names) {
                    let s = 0; for (let f = ra; f < rb; f++) s += names[nm][f] ** 2;
                    let sFull = 0; for (let f = ra; f < rb; f++) sFull += E.full[f] ** 2;
                    bar.rel[nm] = dbOf(Math.sqrt(s / (rb - ra))) - dbOf(Math.sqrt(sFull / (rb - ra)));
                }
                // how many separate hits does a percussive band make in this bar? A hit must jump well above the band's
                // own average level; the ripple of a sustained pad or bass note never does.
                const bandOf = { kick: E.kick, snare: E.snareCombo, hat: E.hat, perc: E.perc };
                const decayFrames = { kick: Math.round(0.12 / hopSec), snare: Math.round(0.08 / hopSec), hat: Math.round(0.04 / hopSec), perc: Math.round(0.06 / hopSec) };
                for (const nm of ["kick", "snare", "hat", "perc"]) {
                    const fl = F[nm], be = bandOf[nm];
                    let mx = 0, mean = 0; for (let f = a; f < b; f++) { if (fl[f] > mx) mx = fl[f]; mean += be[f]; }
                    mean /= (b - a);
                    const thr = Math.max(0.35 * mx, 0.6 * mean);
                    let count = 0, last = -99, clickSum = 0, tailSum = 0;
                    const crackMed = nm === "kick" ? (() => { const v = []; for (let f = a; f < b; f++) v.push(E.crack[f]); v.sort((x, y) => x - y); return v[Math.floor(v.length / 2)] || 1e-12; })() : 1;
                    for (let f = a + 1; f < b - 1; f++) {
                        if (fl[f] > thr && fl[f] >= fl[f - 1] && fl[f] >= fl[f + 1] && f - last >= 4) {
                            // a drum hit multiplies the band's energy within a few frames; the ripple of a held note does not
                            let pre = 0, pc = 0; for (let k = f - 4; k < f; k++) if (k >= 0) { pre += be[k]; pc++; }
                            let post = 0; for (let k = f; k < Math.min(frames, f + 4); k++) if (be[k] > post) post = be[k];
                            // ...and dies away quickly. A bass note onset jumps too, but it rings on; a drum does not.
                            const dEnd = f + decayFrames[nm];
                            const decays = dEnd >= frames || be[dEnd] < 0.55 * post;
                            if (pc && post > 2.4 * (pre / pc) && decays) {
                                count++; last = f;
                                if (nm === "kick") {
                                    let ck = 0; for (let k = f - 1; k <= f + 2; k++) if (k >= 0 && k < frames && E.crack[k] > ck) ck = E.crack[k];
                                    clickSum += ck / crackMed;
                                    const tF = Math.min(frames - 1, f + Math.round(0.25 / hopSec));
                                    tailSum += E.kick[tF] / Math.max(1e-12, post);
                                }
                            }
                        }
                    }
                    bar.peaks[nm] = count;
                    if (nm === "kick") { bar.kickClick = count ? clickSum / count : 0; bar.kickTail = count ? tailSum / count : 1; }
                    // Does one step of the bar stand out from the rest? A snare or clap is a hit that is clearly bigger than the
                    // others; a shaker or hat pattern is a row of equal hits, and a bass or kick only leaks a little into this band.
                    if (nm === "snare") {
                        const stepF = grid.periodFrames / 4, vals = [], kvals = [];
                        for (let st = 0; st < 16; st++) {
                            const c = Math.round(bar.startFrame + st * stepF);
                            let m = 0, km = 0;
                            for (let f2 = c - 2; f2 <= c + 2; f2++) if (f2 >= 0 && f2 < frames) { if (fl[f2] > m) m = fl[f2]; if (F.kick[f2] > km) km = F.kick[f2]; }
                            vals.push(m); kvals.push(km);
                        }
                        const sortedV = vals.slice().sort((x, y) => x - y), medV = sortedV[8], maxV = sortedV[15];
                        bar.snareContrast = maxV / Math.max(medV, 1e-12);
                        // an accented shaker has FOUR equally strong pushed hits; a snare or clap has one to three
                        bar.snareStandouts = vals.filter(v => v > 0.6 * maxV).length;
                        bar.snareHitFloor = maxV > 0.01 * bar.fullLin;       // a real hit is not tiny next to the beat itself
                    }
                }
                bars.push(bar);
            }

            const valid = bars.filter(b => !b.empty && b.fullDb > -60);
            const refDb = percentile(valid.map(b => b.fullDb), 0.8);
            for (const b of bars) b.on = !b.empty && b.fullDb > Math.max(-60, refDb - 16);

            // chroma + tonal measures first (needed for the harmony and bass checks)
            const N = 16384;
            const globalChroma = new Float64Array(12);
            for (const b of bars) {
                if (!b.on) continue;
                if (o.skipHarmony) { b.chroma = new Float64Array(12); b.midTonal = 0; b.midLines = 0; b.lowTonal = 0; b.lowShareDb = -99; b.tonalOk = false; continue; }
                // analyse the inside of the bar, so the neighbouring bars' note starts and chord changes do not leak in
                const trim = Math.round(0.06 * (b.b - b.a) * hop);
                const seg = chromaOfSegment(mono, sr, Math.round(b.a * hop) + trim, Math.round(b.b * hop) - trim, N);
                b.chroma = seg.chroma; b.midTonal = seg.midTonal; b.midLines = seg.midLines; b.lowTonal = seg.lowTonal; b.lowShareDb = seg.lowShareDb; b.tonalOk = seg.ok;
                for (let p = 0; p < 12; p++) globalChroma[p] += b.chroma[p];
            }

            // per-bar presence for every instrument: "ok" | "thin" | "missing"
            const PERC = { kick: 1, snare: 1, hat: 1 };
            for (const b of bars) {
                if (!b.on) continue;
                b.status = {};
                for (const nm of ["kick", "snare", "hat"]) {
                    // Judged mainly by the hits themselves (a real pattern with a drum-like decay). Level only breaks ties:
                    // a hit pattern that is very quiet against the whole beat still counts as thin.
                    const rel = b.rel[nm], thr = REL_THRESHOLD[nm];
                    const minHits = nm === "hat" ? 4 : (nm === "snare" ? 1 : 2);      // half-time snares hit once a bar
                    let st;
                    if (b.peaks[nm] >= minHits) st = rel >= thr - 14 ? 0 : 1;
                    else if (b.peaks[nm] >= 1 && rel >= thr - 8) st = 1;
                    else st = 2;
                    // a row of equal hits (shaker, hats) leaking into the snare band is not a snare or clap
                    if (nm === "snare" && st < 2 && (b.snareContrast < 2.2 || !b.snareHitFloor)) st = 2;
                    b.status[nm] = ["ok", "thin", "missing"][st];
                }
                // Bass. A kick alone cannot be told apart reliably from a kick plus a bass line, and adding a synth bass over a real
                // one is worse than missing one, so bass only counts as missing when the beat has almost no low end at all.
                b.status.bass = b.rel.low < -15 ? "missing" : (b.rel.low < -10 ? "thin" : "ok");
                // harmony (chords, pads, keys): notes concentrated on a few pitch classes in the mid range
                // Counted by sharp spectral lines between 300 Hz and 3 kHz (see chromaOfSegment). Measured on 72 labelled test beats this tells a bar with
                // chords, a pad or keys from a bar without them far better than the share of the three strongest pitches (AUC 0.95 against 0.88), and a
                // bar called "missing" was almost never wrong (26 of 1450 bars that did have harmony).
                const hs = !b.tonalOk ? "missing" : (b.midLines >= 6 ? "ok" : (b.midLines >= 3 ? "thin" : "missing"));
                b.status.chord = b.status.pad = b.status.piano = hs;
                // hand percussion (congas, bongos, tumbao patterns): many short pitched hits in the mid range
                b.status.perc = b.peaks.perc >= 5 ? "ok" : (b.peaks.perc >= 3 ? "thin" : "missing");
                // drums that really play in this bar (a hit pattern, not leakage)
                b.percPresent = ["kick", "snare", "hat"].filter(nm => b.peaks[nm] >= (nm === "hat" ? 4 : 2) && b.status[nm] !== "missing").length;
            }

            // --- where does the groove really start? ---
            const onBars = bars.filter(b => b.on);
            const firstOn = onBars.length ? onBars[0].j : 0;
            let grooveStart = firstOn;
            const withDrums = onBars.filter(b => b.percPresent >= 1);
            if (withDrums.length >= Math.max(2, onBars.length * 0.25)) {
                // the beat has real percussion: the groove begins where it first holds for two bars in a row
                grooveStart = null;
                for (let i = 0; i < bars.length - 1; i++) {
                    if (bars[i].on && bars[i + 1].on && bars[i].percPresent >= 1 && bars[i + 1].percPresent >= 1) { grooveStart = bars[i].j; break; }
                }
                if (grooveStart === null) grooveStart = firstOn;
            } else {
                // No real percussion at all, so there is no rhythm cue. The groove begins where the bass line comes in (two bars
                // in a row); a beat with no bass either begins once the music is at full level.
                const bassOn = onBars.filter(b => b.status.bass === "ok");
                grooveStart = null;
                if (bassOn.length >= Math.max(2, onBars.length * 0.25)) {
                    for (let i = 0; i < bars.length - 1; i++) {
                        if (bars[i].on && bars[i + 1].on && bars[i].status.bass === "ok" && bars[i + 1].status.bass === "ok") { grooveStart = bars[i].j; break; }
                    }
                } else {
                    for (let i = 0; i < bars.length - 1; i++) {
                        if (bars[i].on && bars[i + 1].on && bars[i].fullDb > refDb - 5 && bars[i + 1].fullDb > refDb - 5) { grooveStart = bars[i].j; break; }
                    }
                }
                if (grooveStart === null) grooveStart = firstOn;
            }
            // start the groove on a bar line that is on, never in the partial bar before the first beat 1
            grooveStart = Math.max(grooveStart, 1);

            // a bar belongs to the groove if it is after the start AND (when the beat has real drums) the drums are playing in it.
            // Deliberate breaks, where the real drums drop out, are therefore left alone.
            const beatHasPerc = withDrums.length >= Math.max(2, onBars.length * 0.25);
            for (const b of bars) b.groove = !!b.on && b.j >= grooveStart && (!beatHasPerc || b.percPresent >= 1);

            // --- key ---
            let key = { rootPc: o.rootPc || 0, scale: o.scale || "major", source: "given" };
            if (o.keyKnown === false && !o.skipHarmony) {
                const est = estimateKey(globalChroma);
                key = { rootPc: est.rootPc, scale: est.scale, source: "estimated", r: est.r };
            }

            const pocket = measurePocket();

            return {
                sr: sr, n: n, hop: hop, hopSec: hopSec, frames: frames, pocket: pocket, E: E, F: F, O: O,
                grid: grid, b0: b0, downConfident: downConfident, s0: s0, barFrames: barFrames, barStartFrame: barStartFrame,
                bars: bars, refDb: refDb, firstOn: firstOn, grooveStart: grooveStart, key: key, mono: mono
            };
        }

        // ---------------------------------------------------------
        // 3. Planning: what to add, in which bars
        // ---------------------------------------------------------

        function classify(A, inst, eligible) {
            const els = A.bars.filter(eligible);
            if (!els.length) return { cls: "ok", bars: [], fracPresent: 1, eligible: 0 };
            const gone = els.filter(b => b.status[inst] === "missing").length / els.length;
            // "missing" only when the part is gone from nearly every bar of the groove; "partial" when it comes and goes (an arrangement choice).
            // A "thin" bar still has the part, just quietly. Measured on 72 labelled test beats: a beat-wide "missing" was never wrong for snare, hats,
            // chords or bass (0 false alarms in 60 beats that had them), while a bar-by-bar status alone was wrong 1 time in 6 for the kick.
            const cls = gone >= 0.9 ? "missing" : (gone >= 0.5 ? "partial" : "ok");
            return { cls: cls, fracPresent: 1 - gone, eligible: els.length, bars: els };
        }

        // The 16-step rhythm the real part plays, from the bars where it is present. null if none can be learned.
        function learnPattern(A, inst, presentBars) {
            if (presentBars.length < 3) return null;
            const fl = A.F[inst === "snare" ? "snare" : inst], P = A.grid.periodFrames, stepF = P / 4;
            const freq = new Float64Array(16);
            for (const b of presentBars) {
                let mx = 0; for (let f = b.a; f < b.b; f++) if (fl[f] > mx) mx = fl[f];
                if (mx <= 0) continue;
                for (let s = 0; s < 16; s++) {
                    const c = b.startFrame + s * stepF;
                    let m = 0;
                    for (let f = Math.round(c) - 2; f <= Math.round(c) + 2; f++) if (f >= 0 && f < fl.length && fl[f] > m) m = fl[f];
                    if (m > 0.35 * mx) freq[s]++;
                }
            }
            const steps = [];
            for (let s = 0; s < 16; s++) if (freq[s] / presentBars.length >= 0.5) steps.push(s);
            return steps.length >= 1 && steps.length <= 12 ? steps : null;
        }

        function plan(A, options) {

            const info = fillGenreOf({ genre: options.genre, style: options.style, subgenre: options.subgenre, bpm: A.grid.bpm });
            const grooveBar = (b) => b.groove;
            const anyBar = (b) => b.on;

            const classes = {
                kick: classify(A, "kick", grooveBar), snare: classify(A, "snare", grooveBar), hat: classify(A, "hat", grooveBar),
                bass: classify(A, "bass", grooveBar), chord: classify(A, "chord", anyBar), pad: classify(A, "pad", anyBar), piano: classify(A, "piano", anyBar),
                perc: classify(A, "perc", grooveBar)
            };
            const detection = { presence: {} };
            for (const nm in classes) {
                classes[nm].inst = nm;
                detection.presence[nm] = classes[nm].cls === "ok" ? "ok" : (classes[nm].cls === "partial" ? "thin" : "missing");
            }

            // The chords the beat really plays, bar by bar, where they can be heard. A beat with no harmony at all has nothing to read
            // (the "chroma" of drums alone is noise), so there Beat Lab's own progression is used instead.
            const harmonyHeard = classes.chord.cls !== "missing" || classes.bass.cls !== "missing" || classes.pad.cls === "ok" || classes.piano.cls === "ok";
            const chords = {};
            let followed = 0, fallback = 0;
            if (harmonyHeard) {
                for (const b of A.bars) {
                    if (!b.on) continue;
                    const pick = chooseChord(b.chroma, A.key.rootPc, A.key.scale);
                    if (pick.margin >= 0.06) { chords[b.j] = pick; followed++; } else fallback++;
                }
            }

            // The producer's verdict: what this genre needs, what is really missing, the least that fixes it (fillbrain.js)
            const verdict = fillVerdict(classes, {
                genre: info.genre, genreSure: info.sure, gridConfidence: A.grid.confidence, downConfident: A.downConfident,
                groovebars: A.bars.filter(grooveBar).length, hasMelody: !!options.hasMelody, fromBeatLab: !!options.fromBeatLab, readableHarmony: followed > 0
            });
            const P = { items: {}, classes: classes, chords: chords, followed: followed, fallback: fallback, detection: detection, genre: info.genre, genreInfo: info,
                verdict: verdict, leave: verdict.leave.slice(), arrangement: null, seed: 0, style: options.style };
            if (options.detectOnly || !verdict.add.length) return P;
            if (typeof generatePattern !== "function" || typeof barView !== "function") {
                P.leave.push({ role: "all", why: "Beat Lab's arranger is not loaded, so there are no genre parts to borrow" });
                return P;
            }

            // The parts are written by Beat Lab's arranger: the same bass riffs, chord comping, plucks and phrase fills it gives a beat of
            // this genre, in this beat's key and at its tempo.
            P.seed = fillSeedOf([Math.round(A.grid.bpm * 10), A.key.rootPc, A.key.scale, A.n, A.grooveStart, info.genre]);
            const arr = fillArrangement({ genre: info.genre, style: options.beatLabStyle, bpm: A.grid.bpm, rootPc: A.key.rootPc, scale: A.key.scale, seed: P.seed });
            P.arrangement = arr;
            const classOf = { kick: "kick", backbeat: "snare", top: "hat", bass: "bass", log: "bass", keys: "chord", colour: "chord" };
            for (const a of verdict.add) {
                const tracks = fillTracksFor(a.role, arr, info.genre);
                if (!tracks.length) { P.leave.push({ role: a.role, why: "this style of " + info.genre + " has no " + FILL_PART_NAME[a.role] + " pattern to borrow" }); continue; }
                // only where the groove is: a bar before the groove starts (an intro, a pickup) is an arrangement choice, never filled
                const bars = a.role === "colour" ? A.bars.filter(grooveBar) : classes[classOf[a.role]].bars.filter(grooveBar);
                if (!bars.length) continue;
                P.items[a.role] = { inst: a.role, role: a.role, tracks: tracks, bars: bars, why: a.why };
            }
            // Safety net: whatever the arranger picked must be on the genre's own list (it is by construction; this proves it every run)
            const tonalPart = { bass: ["bass", arr.sound.bass], log: ["logdrum", arr.sound.log], keys: ["keys", arr.sound.chords], colour: ["colour", arr.sound.pluck] };
            for (const role of Object.keys(P.items)) {
                if (!tonalPart[role]) continue;
                const bad = fillSoundMisfits(arr, [tonalPart[role]]);
                if (bad.length) { delete P.items[role]; P.leave.push({ role: role, why: "the sound chosen (" + bad.join(", ") + ") is not one this genre uses" }); }
            }
            return P;
        }

        // ---------------------------------------------------------
        // 4. Playing the recordings
        // ---------------------------------------------------------

        // Everything added here is a RECORDING: drum hits are the genre's own drum-machine and hand-percussion samples
        // (samples/<genre>/...), and the instruments are the recorded bass, keys, marimba... (samples/instruments). Nothing is synthesized.
        // If a recording could not be loaded, that layer is simply left out.
        const FILL_TYPES = ["kick", "snare", "clap", "hat", "openhat", "shaker", "perc"];
        const WOBBLE = { snare: 0.002, clap: 0.003, hat: 0.005, shaker: 0.006, perc: 0.004 };      // the Beat Lab engine's own nudge, so no hit is a machine-gun copy
        // How far under the beat's own level each added part sits (dB). Parts that arrive late in a mix sit low: the voice is coming.
        const FILL_LEVEL_DB = { kick: 10, backbeat: 13, top: 20, perc: 21, bass: 12, log: 12, keys: 18, colour: 21 };
        const TONAL_ROLE = { bass: "bass", log: "log", keys: "chords", colour: "pluck" };

        // Load only what the plan will play: the drum variants the arranger picked, and the notes of the instruments it picked
        function loadNeeded(P) {
            const work = [];
            if (!P.arrangement) return Promise.resolve();
            const arr = P.arrangement, drums = (arr.beat.sound && arr.beat.sound.drums) || {};
            Object.keys(P.items).forEach(role => {
                P.items[role].tracks.forEach(tr => { if (FILL_TYPES.includes(tr)) work.push(loadSample(P.genre, tr, drums[tr] || 1)); });
                const id = TONAL_ROLE[role] && arr.sound[TONAL_ROLE[role]], info = id ? instrumentInfo(id) : null;
                if (info) info.notes.forEach(m => work.push(loadInstrumentNote(id, m)));
            });
            return Promise.all(work).then(() => undefined);
        }

        // An AudioBuffer as a mono Float32Array at the beat's sample rate, played `rate` times faster (linear interpolation)
        function resampled(buffer, sr, rate, maxSec) {
            const src = buffer.getChannelData(0), step = rate * buffer.sampleRate / sr;
            const n = Math.min(Math.floor((src.length - 1) / step), Math.round((maxSec || 99) * sr)), out = new Float32Array(Math.max(1, n));
            for (let i = 0; i < out.length; i++) { const p = i * step, k = Math.floor(p), f = p - k; out[i] = src[k] + (src[k + 1] - src[k]) * f; }
            return out;
        }
        // One note of a recorded instrument, held for durSec, at a frequency (Hz)
        function instNote(id, sr, hz, durSec, attack, release) {
            const set = instrumentSet(id);
            if (!set) return new Float32Array(1);
            let midi = 69 + 12 * Math.log2(hz / 440);
            const lo = set.notes[0], hi = set.notes[set.notes.length - 1];
            while (midi < lo - 4) midi += 12;
            while (midi > hi + 5) midi -= 12;
            let root = set.notes[0];
            set.notes.forEach(m => { if (Math.abs(m - midi) < Math.abs(root - midi)) root = m; });
            const buffer = set.buffers[root], data = buffer.getChannelData(0), step = Math.pow(2, (midi - root) / 12) * buffer.sampleRate / sr;
            const att = attack || 0.005, rel = release || 0.15, total = Math.max(1, Math.round((durSec + rel) * sr)), out = new Float32Array(total);
            const sustain = set.info.kind === "sustain", loopA = data.length * 0.4, loopB = data.length * 0.92;
            let pos = 0;
            for (let i = 0; i < total; i++) {
                const t = i / sr;
                let a = Math.min(1, t / att);
                if (t > durSec) { a *= Math.max(0, 1 - (t - durSec) / rel); if (a <= 0) break; }   // (the attack starts at 0, so only stop once the release has ended)
                if (sustain && pos >= loopB) pos = loopA + (pos - loopB);
                const k = Math.floor(pos);
                if (k + 1 >= data.length) break;
                out[i] = (data[k] + (data[k + 1] - data[k]) * (pos - k)) * a;
                pos += step;
            }
            return out;
        }

        function addHit(L, R, hit, at, gL, gR) {
            for (let i = 0; i < hit.length; i++) {
                const k = at + i;
                if (k < 0 || k >= L.length) continue;
                L[k] += hit[i] * gL; R[k] += hit[i] * gR;
            }
        }

        // The bass locks to the kick the way a bassist does: a bass hit one step away from a real kick hit moves onto it
        // (the bass and kick land together), the rest keeps the arranger's syncopation.
        function lockToKick(events, kickSteps) {
            const taken = new Set(events.map(e => e.step)), kicks = new Set(kickSteps);
            return events.map(e => {
                if (kicks.has(e.step)) return e;
                const near = [e.step - 1, e.step + 1].find(s => kicks.has(s) && !taken.has(s));
                if (near === undefined) return e;
                taken.delete(e.step); taken.add(near);
                return Object.assign({}, e, { step: near });
            });
        }

        function render(A, P, options) {

            const sr = A.sr, n = A.n, arr = P.arrangement, beat = arr.beat, genre = P.genre;
            const tune = Math.pow(2, (options.tuningCents || 0) / 1200);
            const barSec = A.barFrames * A.hopSec, stepFrames = A.grid.periodFrames / 4, stepSec = stepFrames * A.hopSec;
            // where the beat's hits really fall: the measured shift against the grid, and the beat's own swing on the off-16ths
            const t = resolveTemplate(beat.genre, beat.style), pocket = A.pocket || { shiftSec: 0, swing: null };
            const swingFrac = pocket.swing != null ? pocket.swing : clamp(t.swing || 0, 0, 0.5);
            const stepSample = (b, s) => Math.round((b.startFrame + s * stepFrames) * A.hop + (pocket.shiftSec + (s % 2 === 1 ? swingFrac * stepSec : 0)) * sr);

            // follow the beat's own dynamics: louder bars get a little more, quieter a little less
            const follow = (b) => clamp(Math.pow(10, (b.fullDb - A.refDb) * 0.7 / 20), 0.5, 1.4);

            const layers = {};
            const make = (name) => (layers[name] = { L: new Float32Array(n), R: new Float32Array(n), used: [] });

            const drums = (beat.sound && beat.sound.drums) || {};
            const inst = { bass: arr.sound.bass, logdrum: arr.sound.log, chords: arr.sound.chords, pluck: arr.sound.pluck };
            const hitCache = {}, noteCache = {};
            const hitFor = (type, rate) => {
                const key = type + "|" + rate.toFixed(4);
                if (!hitCache[key]) { const buffer = SAMPLE_BANK[sampleKey(genre, type, drums[type] || 1)]; hitCache[key] = buffer ? resampled(buffer, sr, rate) : new Float32Array(1); }
                return hitCache[key];
            };
            const noteFor = (id, hz, durSec, att, rel) => {
                const key = id + "|" + Math.round(hz * 50) + "|" + Math.round(durSec * 400) + "|" + att + "|" + rel;
                if (!noteCache[key]) noteCache[key] = instNote(id, sr, hz, durSec, att, rel);
                return noteCache[key];
            };
            // where each part sits in the stereo picture: the template's own pan for that part
            const panOf = (track) => { const p = t.pan && typeof t.pan[track] === "number" ? clamp(t.pan[track], -1, 1) : 0, a = (p + 1) * Math.PI / 4; return [Math.cos(a), Math.sin(a)]; };

            const place = (lay, b, e, f) => {
                const tr = e.track, at = stepSample(b, e.step) + Math.round(e.off * sr), pn = panOf(tr), vel = clamp(e.vel, 0, 1.2) * f;
                if (FILL_TYPES.includes(tr)) {
                    const rate = tr === "perc" && e.step % 2 === 1 ? 1.09 : 1 + (((e.step * 7 + Math.round(e.vel * 100)) % 5) - 2) * (WOBBLE[tr] || 0);
                    addHit(lay.L, lay.R, hitFor(tr, rate), at, vel * pn[0], vel * pn[1]);
                    if (e.roll) (e.roll === "triplet" ? [1 / 3, 2 / 3] : [0.5]).forEach((p, i) =>
                        addHit(lay.L, lay.R, hitFor(tr, rate), at + Math.round(p * stepSec * sr), vel * (0.7 + 0.1 * i) * pn[0], vel * (0.7 + 0.1 * i) * pn[1]));
                } else if (tr === "bass") {
                    const dur = clamp(e.dur * stepSec * 0.95, 0.06, barSec);
                    addHit(lay.L, lay.R, noteFor(inst.bass, midiToHz(e.midi) * tune, dur, 0.005, Math.min(0.12, dur * 0.4)), at, vel * pn[0], vel * pn[1]);
                } else if (tr === "logdrum") {
                    addHit(lay.L, lay.R, noteFor(inst.logdrum, midiToHz(e.midi) * tune, stepSec * 2, 0.002, 0.1), at, vel * pn[0], vel * pn[1]);
                } else if (tr === "chords") {
                    const dur = clamp(e.dur * stepSec * 0.95, 0.1, barSec);
                    e.midi.forEach((m, i) => addHit(lay.L, lay.R, noteFor(inst.chords, midiToHz(m) * tune, dur, 0.01, 0.3), at + Math.round(i * e.strum * sr),
                        vel * (1 - 0.05 * i) * pn[0], vel * (1 - 0.05 * i) * pn[1]));
                } else if (tr === "pluck") {
                    const dur = clamp(e.dur * stepSec * 0.95, 0.05, barSec);
                    addHit(lay.L, lay.R, noteFor(inst.pluck, midiToHz(e.midi) * tune, dur, 0.003, 0.2), at, vel * pn[0], vel * pn[1]);
                }
            };

            // the real kick steps (when the kick is present in the beat) so the bass can lock to them
            const realKick = P.classes.kick.cls === "ok" ? learnPattern(A, "kick", P.classes.kick.bars.filter(b => b.status.kick === "ok")) : null;
            const keyRoot = A.key.rootPc, keyScale = A.key.scale;
            const mod = (x, m) => ((x % m) + m) % m;

            for (const role of Object.keys(P.items)) {
                const it = P.items[role], lay = make(role);
                for (const b of it.bars) {
                    lay.used.push(b);
                    const f = follow(b), k = mod(b.j - A.grooveStart, 32);
                    // where the beat's own chords can be heard, the parts follow them; elsewhere they play Beat Lab's progression
                    const real = P.chords && P.chords[b.j];
                    const over = real && (role === "bass" || role === "log" || role === "keys")
                        ? (view) => { const c = fillRealChord(keyRoot, keyScale, real.degree, view.chord, false); return { first: c, second: c }; } : null;
                    let ev = fillBarEvents(arr, k, it.tracks, P.seed, over);
                    if (role === "bass" && realKick && realKick.length) ev = lockToKick(ev, realKick);
                    for (const e of ev) place(lay, b, e, f);
                }
            }

            // set every layer relative to the beat's own loudness
            let onE = 0, onN = 0;
            for (const b of A.bars) if (b.on) for (let f = b.a; f < b.b; f++) { onE += A.E.full[f] ** 2; onN++; }
            const beatRms = Math.sqrt(onE / Math.max(1, onN));
            const mul = clamp((options.strength != null ? options.strength : 0.75) / 0.75, 0.33, 1.6);

            const outL = new Float32Array(n), outR = new Float32Array(n);
            const balance = {};
            for (const name of Object.keys(layers)) {
                const lay = layers[name];
                let e = 0, cnt = 0;
                for (const b of lay.used) {
                    const a = Math.round(b.a * A.hop), z = Math.min(n, Math.round(b.b * A.hop));
                    for (let i = a; i < z; i++) { e += lay.L[i] ** 2 + lay.R[i] ** 2; cnt += 2; }
                }
                const rms = Math.sqrt(e / Math.max(1, cnt));
                if (rms <= 0) continue;
                const g = (beatRms * Math.pow(10, -FILL_LEVEL_DB[name] / 20) * mul) / rms;
                balance[name] = dbOf(g);
                for (let i = 0; i < n; i++) { outL[i] += lay.L[i] * g; outR[i] += lay.R[i] * g; }
            }
            return { channels: [outL, outR], beatRms: beatRms, balance: balance };
        }

        // ---------------------------------------------------------
        // Public API
        // ---------------------------------------------------------

        function describeBars(bars) {
            if (!bars.length) return "";
            const sorted = bars.map(b => b.j).sort((a, b) => a - b);
            return sorted[0] + "-" + sorted[sorted.length - 1];
        }

        // Listen and decide (no sound is made yet)
        function diagnose(beatChannels, sr, options) {
            const o = Object.assign({ bpm: 90, rootPc: 0, scale: "major", strength: 0.75, style: "universal", keyKnown: true, tuningCents: 0 }, options || {});
            let A;
            try { A = analyze(beatChannels, sr, o); } catch (e) { A = null; }
            if (!A) return { o: o, A: null, P: null };
            return { o: o, A: A, P: plan(A, o) };
        }

        // Play the parts the verdict asked for under the beat, and write the report
        function finish(beatChannels, sr, d) {
            const o = d.o, A = d.A, P = d.P, report = [];
            if (!A) {
                report.push("Checked for missing instruments, but the beat was too short to analyze, so nothing was added.");
                return { channels: beatChannels, report: report, detection: null, added: [], picks: [] };
            }
            const detection = {
                presence: P.detection.presence,
                grid: { bpm: A.grid.bpm, bpmGiven: o.bpm, confidence: A.grid.confidence, firstDownbeatSec: A.barStartFrame(1) * A.hopSec, downbeatConfident: A.downConfident },
                grooveStartSec: A.barStartFrame(A.grooveStart) * A.hopSec,
                grooveStartBar: A.grooveStart,
                key: A.key,
                bars: A.bars.length,
                genre: P.genre, genreSure: P.genreInfo.sure, verdict: { add: P.verdict.add.map(a => a.role), leave: P.leave.map(l => l.role), autopilot: P.verdict.autopilot, sure: P.verdict.sure }
            };

            const roles = Object.keys(P.items);
            const holdBack = o.gate === "autopilot" && roles.length && !P.verdict.autopilot;
            if (!roles.length || holdBack) {
                P.verdict.lines.forEach(l => report.push(l));
                if (!P.verdict.lines.length && P.verdict.leave && P.verdict.leave.length && !holdBack) P.verdict.leave.forEach(l => report.push("Left alone: " + l.why + "."));
                if (roles.length && !P.verdict.lines.length) report.push("Checked for missing instruments.");
                if (holdBack) report.push("Found " + roles.map(r => FILL_PART_NAME[r]).join(" and ") + " missing, but I am not sure enough of " + (P.verdict.doubt || "the beat") +
                    " to add parts safely, so I left the beat as it is. (You can still tick \"Fill missing instruments\" yourself to add them.)");
                if (!report.length) report.push("Checked for missing instruments — beat already feels full enough, nothing added.");
                return { channels: beatChannels, report: report, detection: detection, added: [], picks: [], fillChannels: null, plan: P, analysis: A, heldBack: !!holdBack };
            }

            const R = render(A, P, o);
            const n = A.n;
            // Only claim what was really played: a part whose recordings could not be loaded makes no sound, so it is dropped here (and said so)
            const silent = roles.filter(r => !(r in R.balance));
            silent.forEach(r => { delete P.items[r]; });
            const played = roles.filter(r => !silent.includes(r));
            if (!played.length) {
                report.push("Wanted to add " + silent.map(r => FILL_PART_NAME[r]).join(" and ") + ", but the recordings could not be loaded, so the beat was left as it is.");
                return { channels: beatChannels, report: report, detection: detection, added: [], picks: [], fillChannels: null, plan: P, analysis: A, heldBack: false, silent: silent };
            }
            const mixed = beatChannels.map((ch, c) => {
                const src = R.channels[c === 0 ? 0 : 1], y = new Float32Array(n);
                for (let i = 0; i < n; i++) y[i] = ch[i] + src[i];
                return y;
            });
            let peak = 0;
            for (const ch of mixed) for (let i = 0; i < n; i++) { const a = Math.abs(ch[i]); if (a > peak) peak = a; }
            if (peak > 0.97) { const sc = 0.97 / peak; for (const ch of mixed) for (let i = 0; i < n; i++) ch[i] *= sc; }

            const arr = P.arrangement, g = detection.grid;
            const gname = { afrobeats: "Afrobeats", rnb: "R&B", amapiano: "Amapiano", afrohouse: "Afro house", trap: "Trap", afrolust: "Afro-Lust" }[P.genre] || P.genre;
            const keyName = NOTE_NAMES[A.key.rootPc] + " " + A.key.scale;
            report.push(`Listened to the beat as ${gname}${P.genreInfo.sure ? "" : " (the style was not clear, so I went by the tempo)"}: ${g.bpm.toFixed(1)} BPM, ${keyName}${A.key.source === "estimated" ? " (estimated from the audio)" : ""}, ` +
                `first bar line at ${fmtTime(g.firstDownbeatSec)}.` + (g.confidence < 1.6 ? " The beat's rhythm is not very clear, so timing may be less exact." : ""));
            report.push(`The groove starts at ${fmtTime(detection.grooveStartSec)} — nothing was added to the intro before it, to silence, or to breaks. ` + (P.verdict.present.length ? `What it already has: ${P.verdict.present.join(", ")}.` : ""));
            const picks = played.map(role => {
                const id = TONAL_ROLE[role] ? arr.sound[TONAL_ROLE[role]] : null;
                return { role: role, part: FILL_PART_NAME[role], instrument: id, name: id ? instrumentName(id) : null, tracks: P.items[role].tracks.slice(), bars: describeBars(P.items[role].bars), why: P.items[role].why };
            });
            picks.forEach(p => report.push(`Added ${p.part}${p.name ? " (" + p.name + ")" : ""}: ${p.why}.`));
            const leaveLines = P.leave.filter(l => l.role !== "all").slice(0, 3);
            leaveLines.forEach(l => report.push("Left alone: " + l.why + "."));
            if (silent.length) report.push("Could not load the recordings for " + silent.map(r => FILL_PART_NAME[r]).join(" and ") + ", so that part was left out.");
            if (played.some(r => r === "bass" || r === "keys" || r === "log")) report.push(P.followed
                ? `The ${["bass", "keys", "log"].filter(r => played.includes(r)).map(r => FILL_PART_NAME[r]).join(" and ")} follow the beat's own chords in ${P.followed} bar${P.followed === 1 ? "" : "s"}` + (P.fallback ? `; in the other ${P.fallback} they play the ${arr.style} progression from Beat Lab` : "") + "."
                : "No chords could be heard in the beat, so the parts play a typical " + arr.style + " progression in the beat's key.");
            report.push("Every sound added is a recording from this genre's own list, played in the patterns Beat Lab uses for " + arr.style + ", and mixed under the real beat from its own loudness (support, not a rebuild).");

            const added = picks.map(p => p.part + (p.name ? " (" + p.name + ")" : ""));
            return { channels: mixed, report: report, detection: detection, added: added, picks: picks, fillChannels: R.channels, plan: P, analysis: A };
        }

        // Synchronous: plays whatever recordings are already loaded (a missing recording leaves its part out)
        function fillMissing(beatChannels, sr, options) { return finish(beatChannels, sr, diagnose(beatChannels, sr, options)); }
        // The one the apps call: listens, decides, loads exactly the recordings the verdict needs, then plays them
        async function fillMissingAsync(beatChannels, sr, options) {
            const d = diagnose(beatChannels, sr, options);
            if (d.P && Object.keys(d.P.items).length && !(d.o.gate === "autopilot" && !d.P.verdict.autopilot)) {
                try { await loadNeeded(d.P); } catch (err) { console.warn("Fill recordings:", err); }
            }
            return finish(beatChannels, sr, d);
        }

        function detectInstruments(beatChannels, sr, options) {
            const A = analyze(beatChannels, sr, Object.assign({ bpm: 90 }, options || {}));
            if (!A) return null;
            return plan(A, Object.assign({ style: "universal", detectOnly: true }, options || {})).detection;
        }

        return { fillMissing, fillMissingAsync, diagnose, detectInstruments, analyze, plan, prepare: () => Promise.resolve() };
    }

    if (typeof window !== "undefined" && window.VLStudio && window.VLStudio.engine) {
        const eng = createFillEngine(window.VLStudio.engine);
        window.VLFill = { detectInstruments: eng.detectInstruments, fillMissing: eng.fillMissing, fillMissingAsync: eng.fillMissingAsync, diagnose: eng.diagnose, prepare: eng.prepare, engine: eng };
    }

})(typeof window !== "undefined" ? window : this);
