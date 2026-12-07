/* =========================================================
   VOXLOOP STUDIO — PITCH CORRECTION ENGINE

   Pipeline
   1. trackPitch      YIN pitch tracker (~6 ms hop), refined at the full
                      sample rate for cent-level accuracy.
   2. segmentNotes    Splits the pitch curve into notes.
   3. planCorrection  Moves each note's centre to the nearest note of the
                      beat's key (in the beat's own tuning), keeping the
                      singer's vibrato unless "flatten" is raised.
   4. applyShift      TD-PSOLA pitch shifter. Formants are preserved, so
                      the voice does not turn into a chipmunk. Unvoiced
                      sounds (breaths, "s", "t") pass through untouched.
   5. process         Runs the above, and can first deliberately detune
                      the vocal (testDetune) to prove the correction works.

   Everything lives inside createTuneEngine() so it can be stringified
   into a Web Worker, the same way analysis.js does it. No dependencies.
   ========================================================= */

function createTuneEngine() {

    const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    // Besides major and minor, the modes music (and the Beat Lab) actually uses. A dorian beat has one note that
    // natural minor does not (the 6th), and a tuner that only knew "minor" would pull a singer's 6th down to the wrong note.
    const SCALES = {
        major: [0, 2, 4, 5, 7, 9, 11],
        minor: [0, 2, 3, 5, 7, 8, 10],
        dorian: [0, 2, 3, 5, 7, 9, 10],
        mixolydian: [0, 2, 4, 5, 7, 9, 10],
        lydian: [0, 2, 4, 6, 7, 9, 11],
        phrygian: [0, 1, 3, 5, 7, 8, 10],
        // sets a singer really uses on top of a key: the blue-note scales, harmonic minor, the pentatonics
        "harmonic minor": [0, 2, 3, 5, 7, 8, 11],
        blues: [0, 3, 5, 6, 7, 10],
        "major blues": [0, 2, 3, 4, 7, 9],
        "pentatonic minor": [0, 3, 5, 7, 10],
        "pentatonic major": [0, 2, 4, 7, 9]
    };

    // ---------------------------------------------------------
    // Small helpers
    // ---------------------------------------------------------

    function nextPow2(n) { let p = 1; while (p < n) p <<= 1; return p; }

    function median(values) {
        if (!values.length) return NaN;
        const s = Float64Array.from(values).sort();
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }

    function mixDown(channels) {
        if (channels.length === 1) return channels[0];
        const n = channels[0].length;
        const out = new Float32Array(n);
        for (let c = 0; c < channels.length; c++) {
            const d = channels[c];
            for (let i = 0; i < n; i++) out[i] += d[i] / channels.length;
        }
        return out;
    }

    function mulberry32(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // `also` = extra pitch classes to allow on top of the scale: notes the beat never plays (B or B-flat for Am - F - C - Dm), so a wrong
    // guess between two keys that differ only by such a note never drags a sung note onto the wrong one.
    function scaleMask(rootPc, scaleName, also) {
        const mask = scaleMaskBase(rootPc, scaleName);
        if (Array.isArray(also)) for (const pc of also) if (pc >= 0 && pc < 12) mask[pc] = true;
        return mask;
    }
    function scaleMaskBase(rootPc, scaleName) {
        const mask = new Array(12).fill(false);
        // "mask:101011010101" = an exact set of pitch classes (C = first digit), whatever its name
        if (typeof scaleName === "string" && scaleName.indexOf("mask:") === 0 && scaleName.length === 17) { for (let i = 0; i < 12; i++) mask[i] = scaleName[5 + i] === "1"; return mask; }
        const degrees = SCALES[String(scaleName).toLowerCase()] || SCALES.major;
        for (const d of degrees) mask[(rootPc + d) % 12] = true;
        return mask;
    }

    // Nearest allowed integer note to a (fractional) midi value.
    function nearestNote(m, rootPc, mask, chromatic) {
        const base = Math.round(m);
        let best = base, bestD = Infinity;
        for (let c = base - 2; c <= base + 2; c++) {
            if (!chromatic && !mask[((c % 12) + 12) % 12]) continue;
            const d = Math.abs(c - m);
            if (d < bestD) { bestD = d; best = c; }
        }
        return best;
    }

    // ---------------------------------------------------------
    // FFT (only used for tuning estimation)
    // ---------------------------------------------------------

    const fftCache = {};

    function fftFor(N) {
        if (fftCache[N]) return fftCache[N];
        const levels = Math.round(Math.log2(N));
        const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
        for (let k = 0; k < N / 2; k++) {
            cos[k] = Math.cos((2 * Math.PI * k) / N);
            sin[k] = Math.sin((2 * Math.PI * k) / N);
        }
        const rev = new Uint32Array(N);
        for (let i = 0; i < N; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (levels - 1));
        const fft = function (re, im) {
            for (let i = 0; i < N; i++) {
                const j = rev[i];
                if (j > i) {
                    let t = re[i]; re[i] = re[j]; re[j] = t;
                    t = im[i]; im[i] = im[j]; im[j] = t;
                }
            }
            for (let size = 2; size <= N; size <<= 1) {
                const half = size >> 1, step = N / size;
                for (let i = 0; i < N; i += size) {
                    for (let j = 0, k = 0; j < half; j++, k += step) {
                        const a = i + j, b = a + half;
                        const tr = re[b] * cos[k] + im[b] * sin[k];
                        const ti = im[b] * cos[k] - re[b] * sin[k];
                        re[b] = re[a] - tr; im[b] = im[a] - ti;
                        re[a] += tr; im[a] += ti;
                    }
                }
            }
        };
        fftCache[N] = fft;
        return fft;
    }

    // ---------------------------------------------------------
    // Tuning reference of a beat: how many cents its "A" is from 440 Hz.
    // Returns { cents, strength }. strength 0..1 (low = not trustworthy).
    // ---------------------------------------------------------

    function estimateTuning(x, sr) {

        const N = 8192;
        const fft = fftFor(N);
        const total = Math.min(x.length, Math.floor(sr * 90));
        const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2);
        const hann = new Float64Array(N);
        for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));

        let sumC = 0, sumS = 0, sumW = 0;

        for (let start = 0; start + N <= total; start += N) {

            for (let i = 0; i < N; i++) { re[i] = x[start + i] * hann[i]; im[i] = 0; }
            fft(re, im);

            let frameMax = 0;
            for (let k = 1; k < N / 2; k++) {
                mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
                if (mag[k] > frameMax) frameMax = mag[k];
            }
            if (frameMax === 0) continue;

            const loK = Math.ceil(150 * N / sr), hiK = Math.floor(2000 * N / sr);

            for (let k = Math.max(2, loK); k <= hiK; k++) {
                if (mag[k] < frameMax * 0.15 || mag[k] < mag[k - 1] || mag[k] < mag[k + 1]) continue;

                const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(mag[k] + 1e-12), c = Math.log(mag[k + 1] + 1e-12);
                const denom = a - 2 * b + c;
                const shift = denom === 0 ? 0 : 0.5 * (a - c) / denom;
                const freq = ((k + shift) * sr) / N;

                const cents = 1200 * Math.log2(freq / 440);
                const dev = cents - 100 * Math.round(cents / 100);      // -50..+50
                const ang = (2 * Math.PI * dev) / 100;
                const w = mag[k] / frameMax;

                sumC += w * Math.cos(ang);
                sumS += w * Math.sin(ang);
                sumW += w;
            }
        }

        if (sumW === 0) return { cents: 0, strength: 0 };

        return {
            cents: (Math.atan2(sumS, sumC) * 100) / (2 * Math.PI),
            strength: Math.sqrt(sumC * sumC + sumS * sumS) / sumW
        };
    }

    // ---------------------------------------------------------
    // Pitch tracking (YIN)
    // ---------------------------------------------------------

    function decimate(x, D) {
        if (D === 1) return x;
        const half = 8 * D, fc = 0.45 / D;
        const taps = new Float64Array(2 * half + 1);
        let sum = 0;
        for (let i = -half; i <= half; i++) {
            const s = i === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * i) / (Math.PI * i);
            const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / (half + 1));
            taps[i + half] = s * w;
            sum += taps[i + half];
        }
        for (let i = 0; i < taps.length; i++) taps[i] /= sum;

        const n = Math.floor(x.length / D);
        const y = new Float32Array(n);
        for (let k = 0; k < n; k++) {
            const c = k * D;
            const lo = Math.max(-half, -c), hi = Math.min(half, x.length - 1 - c);
            let acc = 0;
            for (let i = lo; i <= hi; i++) acc += x[c + i] * taps[i + half];
            y[k] = acc;
        }
        return y;
    }

    // Returns { sampleRate, hop, midi, conf }. midi is NaN where unvoiced.
    // Frame k is centred on sample k * hop.
    function trackPitch(x, sr, o) {

        o = o || {};

        const fMin = o.minHz || 70;
        const fMax = o.maxHz || 1400;
        const D = Math.max(1, Math.round(sr / 11025));
        const srd = sr / D;
        const hopD = o.hopD || 64;
        const hop = hopD * D;
        const W = 384;
        const minTau = Math.max(2, Math.floor(srd / fMax));
        const maxTau = Math.ceil(srd / fMin);
        const span = W + maxTau + 2;
        const dipThreshold = 0.15;
        const voicedThreshold = o.voicedThreshold || 0.25;

        const xd = decimate(x, D);
        const frames = Math.floor(x.length / hop) + 1;
        const midi = new Float32Array(frames).fill(NaN);
        const conf = new Float32Array(frames);

        const P = new Float64Array(xd.length + 1);
        for (let i = 0; i < xd.length; i++) P[i + 1] = P[i] + xd[i] * xd[i];

        // Quiet frames are never pitched: gate at -35 dB under the loudest.
        const energy = new Float64Array(frames);
        let maxE = 0;
        for (let k = 0; k < frames; k++) {
            const s = k * hopD - (W >> 1);
            if (s < 0 || s + W > xd.length) continue;
            energy[k] = (P[s + W] - P[s]) / W;
            if (energy[k] > maxE) maxE = energy[k];
        }
        const gate = maxE * 3e-4;

        const cm = new Float64Array(maxTau + 2);

        const Wf = 1024;

        for (let k = 0; k < frames; k++) {

            if (energy[k] <= gate || energy[k] === 0) continue;

            const start = k * hopD - (span >> 1);
            if (start < 0 || start + span > xd.length) continue;

            // Difference function + cumulative mean normalisation
            let running = 0;
            cm[0] = 1;
            for (let tau = 1; tau <= maxTau; tau++) {
                let s = 0;
                for (let j = 0; j < W; j++) {
                    const d = xd[start + j] - xd[start + j + tau];
                    s += d * d;
                }
                running += s;
                cm[tau] = running > 0 ? (s * tau) / running : 1;
            }

            // First dip below threshold, followed down to its minimum
            let found = -1;
            for (let tau = minTau; tau < maxTau; tau++) {
                if (cm[tau] < dipThreshold) {
                    while (tau + 1 < maxTau && cm[tau + 1] < cm[tau]) tau++;
                    found = tau;
                    break;
                }
            }
            if (found < 0) {
                let m = minTau;
                for (let tau = minTau; tau < maxTau; tau++) if (cm[tau] < cm[m]) m = tau;
                found = m;
            }

            // v2.31.2: the FIRST dip is not always the true period. A voice with a strong 2nd or 3rd harmonic (a bright vowel, a high singer)
            // repeats every half or third of its real period, so the dip at T/2 or T/3 can be below the threshold and get picked: the tracker
            // then reads an octave or a 19-semitone harmonic too high, and everything that follows (the note, its key, its correction) is wrong.
            // So a dip that is not crisp (0.025 or more; the true period of a clean voice is well under that) is checked: if twice or three times
            // its lag repeats far better (a dip at most half as deep), that is the period. Two things must agree, so a good note is never
            // pushed an octave down: (1) the lag one and a half times the found one is clearly out of step (>1.5), which is what a wave
            // dominated by a harmonic does at three quarters of its real period, and a real period never does; (2) the multiple is the deeper dip.
            // It is for a RECORDED voice. A signal that was itself pitch-shifted repeats every second grain almost exactly, and there the
            // first dip is the right one, so callers that re-track processed audio to place pitch marks pass { guard: false }.
            if (o.guard !== false && found > 0 && cm[found] >= 0.025) {
                const c15i = Math.round(found * 1.5), c15 = c15i < maxTau ? cm[c15i] : NaN;
                for (const mult of [1.5, 2, 3]) {
                    const c0 = Math.round(found * mult); if (c0 + 2 >= maxTau) break;
                    let mi = c0 - 2; for (let q = c0 - 2; q <= c0 + 2; q++) if (cm[q] < cm[mi]) mi = q;
                    if (o.guardDiag) o.guardDiag({ k, found, mult, mi, cf: cm[found], cmu: cm[mi], c15, E: energy[k] / maxE });
                    if (!(cm[mi] < 0.5 * cm[found] && cm[mi] < 0.2)) continue;
                    if (mult === 1.5 ? cm[found] >= 0.05 : c15 > 1.5) { found = mi; break; }
                }
            }

            if (cm[found] > voicedThreshold) continue;

            let tauF = found;
            if (found > 1 && found < maxTau - 1) {
                const a = cm[found - 1], b = cm[found], c = cm[found + 1];
                const denom = a - 2 * b + c;
                if (denom > 0) tauF = found + 0.5 * (a - c) / denom;
            }

            // Refine at the full sample rate (the coarse lag is only good to
            // about a quarter of a decimated sample).
            let lag = tauF * D;
            const centre = k * hop;
            const L0 = Math.round(lag);
            const s0 = centre - (Wf >> 1);

            if (s0 >= 0 && s0 + Wf + L0 + D + 2 < x.length) {

                const lo = L0 - D, hi = L0 + D;
                const dv = new Float64Array(hi - lo + 1);
                let bi = 0;

                for (let L = lo; L <= hi; L++) {
                    let s = 0;
                    for (let j = 0; j < Wf; j++) {
                        const d = x[s0 + j] - x[s0 + j + L];
                        s += d * d;
                    }
                    dv[L - lo] = s;
                    if (s < dv[bi]) bi = L - lo;
                }

                if (bi > 0 && bi < dv.length - 1) {
                    const a = dv[bi - 1], b = dv[bi], c = dv[bi + 1];
                    const denom = a - 2 * b + c;
                    lag = lo + bi + (denom > 0 ? 0.5 * (a - c) / denom : 0);
                }
            }

            const f0 = sr / lag;
            if (f0 < fMin * 0.95 || f0 > fMax * 1.05) continue;

            midi[k] = 69 + 12 * Math.log2(f0 / 440);
            conf[k] = 1 - cm[found];
        }

        return { sampleRate: sr, hop, midi, conf };
    }

    // Fixes octave jumps, closes tiny gaps, drops specks.
    function cleanTrack(midiIn) {

        const n = midiIn.length;
        const m = Float32Array.from(midiIn);

        // 1. Octave jumps relative to the local median
        for (let k = 0; k < n; k++) {
            if (isNaN(midiIn[k])) continue;
            const near = [];
            for (let i = Math.max(0, k - 6); i <= Math.min(n - 1, k + 6); i++) {
                if (i !== k && !isNaN(midiIn[i])) near.push(midiIn[i]);
            }
            if (near.length < 5) continue;
            const d = midiIn[k] - median(near);
            if (Math.abs(Math.abs(d) - 12) < 1.5) m[k] = midiIn[k] - Math.sign(d) * 12;
        }

        // 1b. (v2.31.2) A frame that sits far from a steady run of frames on its own side (more than 4 semitones, while those frames agree
        //     within about a semitone) is a harmonic misread at the edge of a note or a blip inside it (a 3rd-harmonic read is 19 semitones up).
        //     A real leap to a new note brings several frames with it, so its neighbours do not agree and it is kept.
        {
            const drop = [];
            for (let k = 0; k < n; k++) {
                if (isNaN(m[k])) continue;
                const nb = [];
                for (let i = k - 1; i >= Math.max(0, k - 5) && !isNaN(m[i]); i--) nb.push(m[i]);
                const left = nb.length; let right = 0;
                for (let i = k + 1; i <= Math.min(n - 1, k + 5) && !isNaN(m[i]); i++) { nb.push(m[i]); right++; }
                if (nb.length < 4) continue;
                const side = (a, b) => { const v = nb.slice(a, b); return v.length >= 3 ? v : null; };
                const L = side(0, left), R = side(left, left + right);
                let ref = null;
                for (const v of [L, R]) { if (!v) continue; const lo = Math.min(...v), hi = Math.max(...v); if (hi - lo < 1.2 && Math.abs(m[k] - median(v)) > 4) { ref = v; } else if (L && R) { ref = null; break; } }
                if (ref) drop.push(k);
            }
            for (const k of drop) m[k] = NaN;
        }

        // 2. Fill gaps of up to 3 frames when both sides agree
        for (let k = 1; k < n; k++) {
            if (!isNaN(m[k]) || isNaN(m[k - 1])) continue;
            let e = k;
            while (e < n && isNaN(m[e]) && e - k <= 3) e++;
            if (e < n && !isNaN(m[e]) && e - k <= 3 && Math.abs(m[e] - m[k - 1]) < 1.5) {
                for (let i = k; i < e; i++) m[i] = m[k - 1] + ((m[e] - m[k - 1]) * (i - k + 1)) / (e - k + 1);
            }
            k = e;
        }

        // 3. Remove voiced specks shorter than 5 frames
        for (let k = 0; k < n; k++) {
            if (isNaN(m[k])) continue;
            let e = k;
            while (e < n && !isNaN(m[e])) e++;
            if (e - k < 5) for (let i = k; i < e; i++) m[i] = NaN;
            k = e;
        }

        return m;
    }

    function trackClean(x, sr, o) {
        const t = trackPitch(x, sr, o);
        t.midi = cleanTrack(t.midi);
        return t;
    }

    // ---------------------------------------------------------
    // Note segmentation
    // ---------------------------------------------------------

    function medianSmooth(m, radius) {
        const n = m.length, out = new Float32Array(n).fill(NaN);
        for (let k = 0; k < n; k++) {
            if (isNaN(m[k])) continue;
            const w = [];
            for (let i = Math.max(0, k - radius); i <= Math.min(n - 1, k + radius); i++) if (!isNaN(m[i])) w.push(m[i]);
            out[k] = median(w);
        }
        return out;
    }

    // Returns [{ start, end (exclusive), center }]
    function segmentNotes(midi) {

        const n = midi.length;
        const sm = medianSmooth(midi, 2);
        const notes = [];

        function close(a, b) {
            if (b - a < 1) return;
            let lo = a, hi = b;
            if (b - a >= 10) {                       // ignore the scoop in and the drop out
                lo = a + Math.floor((b - a) * 0.2);
                hi = b - Math.floor((b - a) * 0.2);
            }
            const vals = [];
            for (let i = lo; i < hi; i++) if (!isNaN(midi[i])) vals.push(midi[i]);
            if (vals.length) notes.push({ start: a, end: b, center: median(vals) });
        }

        let k = 0;
        while (k < n) {

            if (isNaN(sm[k])) { k++; continue; }

            let r = k;
            while (r < n && !isNaN(sm[r])) r++;

            let start = k, recent = [], pending = 0;

            for (let i = k; i < r; i++) {
                const v = sm[i];
                const cur = recent.length ? median(recent.slice(-40)) : v;

                if (recent.length >= 3 && Math.abs(v - cur) > 0.65) {
                    pending++;
                    if (pending >= 7) {
                        const split = i - pending + 1;
                        close(start, split);
                        start = split;
                        recent = [];
                        for (let j = split; j <= i; j++) recent.push(sm[j]);
                        pending = 0;
                    }
                } else {
                    pending = 0;
                    recent.push(v);
                }
            }
            close(start, r);
            k = r;
        }

        return notes;
    }

    // ---------------------------------------------------------
    // Measuring how in tune a track is (same metrics for before / after)
    // ---------------------------------------------------------

    function measure(track, o) {

        const mask = scaleMask(o.rootPc, o.scale, o.alsoAllow);
        const ref = (o.refCents || 0) / 100;
        const midi = track.midi;
        const dists = [];
        let inKey = 0;

        for (let k = 0; k < midi.length; k++) {
            if (isNaN(midi[k])) continue;
            const m = midi[k] - ref;
            if (mask[(((Math.round(m) % 12) + 12) % 12)]) inKey++;
            const t = nearestNote(m, o.rootPc, mask, false);
            dists.push(Math.abs(m - t) * 100);
        }

        const voiced = dists.length;
        const within = (c) => (voiced ? dists.filter(d => d <= c).length / voiced : 0);

        // Note level: only notes lasting 120 ms or more
        const minFrames = Math.ceil(0.12 / (track.hop / track.sampleRate));
        const notes = segmentNotes(midi).filter(n => n.end - n.start >= minFrames);
        const noteDists = [];
        let notesInKey = 0;
        for (const nt of notes) {
            const m = nt.center - ref;
            if (mask[(((Math.round(m) % 12) + 12) % 12)]) notesInKey++;
            noteDists.push(Math.abs(m - nearestNote(m, o.rootPc, mask, false)) * 100);
        }

        return {
            voicedFrames: voiced,
            inKeyPct: voiced ? (100 * inKey) / voiced : 0,
            medianCents: voiced ? median(dists) : 0,
            within10Pct: 100 * within(10),
            within25Pct: 100 * within(25),
            within50Pct: 100 * within(50),
            notes: notes.length,
            notesInKey,
            notesOutOfKey: notes.length - notesInKey,
            noteMedianCents: noteDists.length ? median(noteDists) : 0,
            noteWithin25: noteDists.filter(d => d <= 25).length,
            noteWithin10: noteDists.filter(d => d <= 10).length
        };
    }

    // Which keys does the vocal itself fit? Guards against a wrong beat key.
    function keyFit(track, o) {

        const ref = (o.refCents || 0) / 100;
        const counts = new Float64Array(12);
        let total = 0;

        for (let k = 0; k < track.midi.length; k++) {
            if (isNaN(track.midi[k])) continue;
            counts[(((Math.round(track.midi[k] - ref)) % 12) + 12) % 12]++;
            total++;
        }
        if (!total) return null;

        const coverage = (root, scale) => {
            let c = 0;
            for (const d of (SCALES[scale] || SCALES.major)) c += counts[(root + d) % 12];
            return c / total;
        };

        let bestPct = 0;
        const all = [];
        for (let root = 0; root < 12; root++) {
            for (const scale of ["major", "minor"]) {
                const pct = coverage(root, scale);
                all.push({ root, scale, pct });
                if (pct > bestPct) bestPct = pct;
            }
        }

        return {
            selectedPct: coverage(o.rootPc, String(o.scale).toLowerCase()),
            bestPct,
            // relative major/minor pairs share notes, so several keys can tie
            best: all.filter(k => k.pct >= bestPct - 0.001)
        };
    }

    // v2.33.0: LISTEN to a finished voice against a key (the key check after the master, keylisten.js). Same pitch tracker and the same notes as the
    // tuner, so what it hears is what the tuner would have seen. Returns plain numbers: how much of the singing is on the key's notes, how far the
    // held notes sit from the middle of a note, which pitch classes are out of key, and how the voice fits every key (keyFit).
    function keyListen(channels, sr, options) {
        const o = Object.assign({ rootPc: 0, scale: "major", refCents: 0 }, options || {});
        const track = trackClean(mixDown(channels), sr);
        const m = measure(track, o), fit = keyFit(track, o);
        const hopSec = track.hop / sr, ref = (o.refCents || 0) / 100, mask = scaleMask(o.rootPc, o.scale, o.alsoAllow);
        const share = new Array(12).fill(0); let voiced = 0;
        for (let k = 0; k < track.midi.length; k++) { if (isNaN(track.midi[k])) continue; share[(((Math.round(track.midi[k] - ref)) % 12) + 12) % 12]++; voiced++; }
        for (let i = 0; i < 12; i++) share[i] = voiced ? share[i] / voiced : 0;
        const out = [];
        for (let i = 0; i < 12; i++) if (!mask[i] && share[i] > 0) out.push({ pc: i, share: share[i] });
        out.sort((a, b) => b.share - a.share);
        return {
            voicedSec: voiced * hopSec, voicedFrames: voiced, notes: m.notes, notesInKey: m.notesInKey,
            inKeyPct: m.inKeyPct, within25Pct: m.within25Pct, medianCents: m.medianCents, noteMedianCents: m.noteMedianCents,
            outOfKey: out.slice(0, 4), share, fit
        };
    }

    // ---------------------------------------------------------
    // Correction plan: a pitch shift, in cents, for every frame
    // ---------------------------------------------------------

    function smoothRuns(values, midi, hopMs, retuneMs, perFrameMs) {

        if (retuneMs <= 0) return values;

        // two one-pole passes (forward + backward) = zero-phase glide
        const alpha = 1 - Math.exp(-hopMs / Math.max(1, retuneMs / 2));
        const n = values.length;
        const out = Float32Array.from(values);
        // perFrameMs (optional): a retune time for each frame, so a short note can settle in time while long notes keep the slow glide
        const al = (i) => perFrameMs ? 1 - Math.exp(-hopMs / Math.max(1, perFrameMs[i] / 2)) : alpha;

        let k = 0;
        while (k < n) {
            if (isNaN(midi[k])) { k++; continue; }
            let r = k;
            while (r < n && !isNaN(midi[r])) r++;

            let y = out[k];
            for (let i = k; i < r; i++) { y += al(i) * (out[i] - y); out[i] = y; }
            y = out[r - 1];
            for (let i = r - 1; i >= k; i--) { y += al(i) * (out[i] - y); out[i] = y; }
            k = r;
        }
        return out;
    }

    // ---------------------------------------------------------
    // Smarter note targets.
    //
    // Plain snapping looks at each note alone, so a note sitting between two
    // scale notes is a coin toss, and a singer who is flat all song gets
    // half of the notes pulled the wrong way. Two things fix most of that:
    //   1. the singer's habitual drift (e.g. 25 cents flat) is measured over
    //      the whole performance and removed before choosing targets;
    //   2. targets are chosen for the whole phrase at once (Viterbi), so the
    //      correction keeps the intervals the singer actually sang.
    // ---------------------------------------------------------

    // Which whole-vocal move (in semitones, -6..+6) puts the sung notes best inside the beat's key?
    // A vocal sung in the wrong key should be MOVED once, keeping its melody. Bending every note to
    // its nearest scale note instead drags neighbouring notes in different directions.
    function bestTransposition(notes, o) {

        const mask = scaleMask(o.rootPc, o.scale, o.alsoAllow);
        const ref = (o.refCents || 0) / 100, manual = o.manualSemitones || 0;
        const use = notes.filter(nt => nt.end - nt.start >= 6);
        if (use.length < 6) return { s: 0, before: null, after: null };

        const fit = (s) => {
            let num = 0, den = 0;
            for (const nt of use) {
                const m = nt.center - ref + manual + s;
                const d = Math.abs(m - nearestNote(m, o.rootPc, mask, false)) * 100;
                const w = nt.end - nt.start;
                num += w * Math.exp(-Math.pow(d / 40, 2)); den += w;
            }
            return num / den;
        };

        const before = fit(0);
        const fits = {};
        let bestS = 0, bestF = before;
        for (let s = -6; s <= 6; s++) {
            const f = s === 0 ? before : fit(s);
            fits[s] = f;
            // equally good moves: the smaller one wins; at a tritone (+6 / -6) go UP
            const tie = Math.abs(f - bestF) < 1e-9 && (Math.abs(s) < Math.abs(bestS) || (Math.abs(s) === Math.abs(bestS) && s > bestS));
            if (f > bestF + 1e-9 || tie) { bestF = f; bestS = s; }
        }
        let second = 0;
        // +6 and -6 are the same note an octave apart, so the mirror move is not a rival
        for (let s = -6; s <= 6; s++) if (s !== bestS && Math.abs(s - bestS) !== 12 && fits[s] > second) second = fits[s];

        // Only act on clear evidence. With 13 possible moves some move fits a key-less melody
        // by luck, so the winner must fit well on its own AND stand clear of the runner-up.
        if (bestS === 0 || bestF - before < 0.12 || bestF < 0.85 || bestF - second < 0.05) return { s: 0, before, after: before };
        return { s: bestS, before, after: bestF };
    }

    // Zones: the allowed notes (and how hard to pull) can differ line by line. o.zones = [{ start, end (seconds), rootPc, scale, strength }].
    // A note takes the zone it starts in; outside every zone the whole-take key (o.rootPc, o.scale) and strength apply.
    function makeZoneLookup(o, hopSec) {
        const Z = Array.isArray(o.zones) && o.zones.length ? o.zones.map(z => ({ s: z.start, e: z.end, rootPc: z.rootPc || 0, mask: scaleMask(z.rootPc || 0, z.scale), strength: z.strength })) : null;
        return (frame) => { if (!Z) return null; const t = frame * hopSec; for (let i = 0; i < Z.length; i++) if (t >= Z[i].s && t < Z[i].e) return Z[i]; return null; };
    }

    function smartTargets(notes, hopSec, o) {

        const mask = scaleMask(o.rootPc, o.scale, o.alsoAllow);
        const ref = (o.refCents || 0) / 100;
        const n = notes.length;
        const out = { targets: new Array(n), biasCents: 0, ambiguous: 0 };

        if (!n) return out;

        const move = o.transposeTotal || 0;
        const c = notes.map(nt => nt.center - ref + move);

        const zoneOf = makeZoneLookup(o, hopSec);
        const zn = notes.map(nt => zoneOf(nt.start));
        const maskFor = (i) => (zn[i] ? zn[i].mask : mask), rootFor = (i) => (zn[i] ? zn[i].rootPc : o.rootPc);
        const nearestDist = (m, i) => Math.abs(m - nearestNote(m, rootFor(i), maskFor(i), false)) * 100;

        // 1. habitual drift
        if (n >= 6) {
            const cost = (b) => c.reduce((s, m, i) => { const d = Math.min(60, nearestDist(m - b / 100, i)); return s + d * d; }, 0);
            const base = cost(0);
            let bestB = 0, bestC = base;
            for (let b = -40; b <= 40; b += 2) { const v = cost(b); if (v < bestC) { bestC = v; bestB = b; } }
            if (Math.abs(bestB) >= 8 && bestC < 0.85 * base) out.biasCents = bestB;
        }
        const adj = c.map(m => m - out.biasCents / 100);

        // 2. candidates and Viterbi over the phrase
        const cands = adj.map((m, ci) => {
            const list = [], mk = maskFor(ci);
            for (let t = Math.round(m) - 2; t <= Math.round(m) + 2; t++) {
                if (mk[((t % 12) + 12) % 12] && Math.abs(t - m) <= 1.6) list.push(t);
            }
            if (!list.length) list.push(nearestNote(m, rootFor(ci), mk, false));
            return list.sort((a, b) => (Math.abs(a - m) - Math.abs(b - m)) || ((b - a) * (out.biasCents > 0 ? -1 : 1))).slice(0, 3);
        });

        const MU = o.intervalWeight !== undefined ? o.intervalWeight : 0.02, W = 50;   // tiny: accuracy unchanged (tested), but exact ties now resolve consistently along a phrase
        const maxGap = Math.round(0.5 / hopSec);
        const cost = [], back = [];

        for (let i = 0; i < n; i++) {
            cost.push([]); back.push([]);
            for (const t of cands[i]) {
                const e = Math.pow(((t - adj[i]) * 100) / W, 2);
                if (i === 0) { cost[i].push(e); back[i].push(-1); continue; }
                const linked = notes[i].start - notes[i - 1].end <= maxGap;
                let best = Infinity, bj = 0;
                cands[i - 1].forEach((tp, j) => {
                    const tr = linked ? MU * Math.pow((((t - tp) - (adj[i] - adj[i - 1])) * 100) / W, 2) : 0;
                    const v = cost[i - 1][j] + tr;
                    if (v < best) { best = v; bj = j; }
                });
                cost[i].push(best + e); back[i].push(bj);
            }
        }

        let j = cost[n - 1].indexOf(Math.min(...cost[n - 1]));
        for (let i = n - 1; i >= 0; i--) { out.targets[i] = cands[i][j] + ref; j = back[i][j]; }

        // notes whose two best candidates are nearly equally far away
        for (let i = 0; i < n; i++) {
            const d = cands[i].map(t => Math.abs(t - adj[i]) * 100).sort((a, b) => a - b);
            if (d.length > 1 && d[1] - d[0] < 20) out.ambiguous++;
        }

        return out;
    }

    // ---------------------------------------------------------
    // Singing feel.
    //
    // Pulling every note to its target is only half of making a raw take sound like good singing. Trained
    // singers also (1) arrive on the note instead of scooping up from far below it, (2) hold a note to its
    // end without sagging, and (3) add a gentle vibrato to held notes. Raw takes usually do none of these,
    // and a correction that only moves note centres leaves them sounding "fixed" rather than "sung".
    // Everything here is small, shaped, and only on notes that are really being sung (not talk-sing).
    // ---------------------------------------------------------

    function sstep(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

    // Does this held note already have vibrato? Looks for a 3.5-8 Hz wobble of at least ~10 cents.
    function vibratoOf(midi, a, b, hopSec) {
        const m = [];
        for (let k = a; k < b; k++) m.push(midi[k]);
        const valid = m.filter(v => !isNaN(v)).length;
        if (valid < 0.9 * m.length || m.length < 8) return { has: false, peak: 0, stable: false };
        const W = Math.max(3, Math.round(0.25 / hopSec) | 1);
        const dev = new Float32Array(m.length);
        for (let i = 0; i < m.length; i++) {
            let s = 0, c = 0;
            for (let j = Math.max(0, i - (W >> 1)); j <= Math.min(m.length - 1, i + (W >> 1)); j++) if (!isNaN(m[j])) { s += m[j]; c++; }
            dev[i] = isNaN(m[i]) || !c ? 0 : (m[i] - s / c) * 100;
        }
        let ss = 0; for (let i = 0; i < dev.length; i++) ss += dev[i] * dev[i];
        const std = Math.sqrt(ss / dev.length), peak = std * Math.SQRT2;
        let crossings = 0, sign = 0;
        for (let i = 0; i < dev.length; i++) { const sg = dev[i] > 2.5 ? 1 : (dev[i] < -2.5 ? -1 : 0); if (sg && sg !== sign) { if (sign) crossings++; sign = sg; } }
        const rate = crossings / (2 * dev.length * hopSec);
        return { has: peak >= 10 && rate >= 3.5 && rate <= 8, peak, rate, stable: std < 25 };
    }


    // ---- Exact landing (v2.31.2): the note's real centre.
    // segmentNotes() gives each note a rough centre (the median of its middle frames). That is good to about 1 cent on a steady note but
    // can be 10 cents out on a note with vibrato (the median of part of a wobble is not its middle), and a note that scoops up into place
    // drags its centre down. The tuner moves a note by (target - centre), so any error in the centre is an error in the result.
    // This finds the centre the way a person would read it: skip the scoop in and the drop out, keep the frames around the level the
    // note settles on, and when there is a vibrato fit it (centre + a wobble at 4.5 to 7.5 Hz) and take the centre of the fit,
    // which is the true middle whatever part of the wobble the note happens to cover.
    function refineCentres(midi, notes, hopSec) {
        for (let q = 0; q < notes.length; q++) {
            const nt = notes[q], L = nt.end - nt.start;
            nt.center0 = nt.center;
            if (L < 4) continue;
            const a = nt.start + Math.min(Math.round(0.10 / hopSec), Math.floor(L * 0.3)), b = nt.end - Math.floor(L * 0.12);
            const t = [], y = [];
            for (let i = a; i < b; i++) if (!isNaN(midi[i])) { t.push(i * hopSec); y.push(midi[i] * 100); }
            if (y.length < 3) continue;
            const later = y.slice(y.length >> 1).sort((u, v) => u - v), lvl = later[later.length >> 1];    // where the note settles
            const kt = [], ky = [];
            for (let i = 0; i < y.length; i++) if (Math.abs(y[i] - lvl) <= 45) { kt.push(t[i]); ky.push(y[i]); }
            if (ky.length < 3) continue;
            let mean = 0; { const s = ky.slice().sort((u, v) => u - v), cut = Math.floor(s.length * 0.1); let c = 0; for (let i = cut; i < s.length - cut; i++) { mean += s[i]; c++; } mean = c ? mean / c : s[s.length >> 1]; }
            let centre = mean;
            if (ky.length * hopSec >= 0.28 && ky.length >= 12) {                       // a vibrato needs more than one wobble to be told from drift
                const t0 = kt[0]; let var0 = 0; for (let i = 0; i < ky.length; i++) var0 += (ky[i] - mean) * (ky[i] - mean);
                let best = null;
                for (let f = 4.5; f <= 7.5001; f += 0.25) {
                    let Sc = 0, Ss = 0, Scc = 0, Sss = 0, Scs = 0, Sy = 0, Syc = 0, Sys = 0; const n = ky.length;
                    for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * (kt[i] - t0), c = Math.cos(w), sn = Math.sin(w); Sc += c; Ss += sn; Scc += c * c; Sss += sn * sn; Scs += c * sn; Sy += ky[i]; Syc += ky[i] * c; Sys += ky[i] * sn; }
                    // solve [n Sc Ss; Sc Scc Scs; Ss Scs Sss] [c0 a b]' = [Sy Syc Sys]'
                    const A = [[n, Sc, Ss], [Sc, Scc, Scs], [Ss, Scs, Sss]], B = [Sy, Syc, Sys];
                    const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
                    const D = det(A); if (Math.abs(D) < 1e-9) continue;
                    const col = (k) => A.map((r, i) => r.map((v, j) => (j === k ? B[i] : v)));
                    const c0 = det(col(0)) / D, ca = det(col(1)) / D, cb = det(col(2)) / D;
                    let res = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * (kt[i] - t0), e = ky[i] - (c0 + ca * Math.cos(w) + cb * Math.sin(w)); res += e * e; }
                    if (!best || res < best.res) best = { res, c0, amp: Math.hypot(ca, cb) };
                }
                if (best && var0 > 1e-6 && best.amp >= 6 && best.amp <= 60 && 1 - best.res / var0 >= 0.4) centre = best.c0;
            }
            nt.center = centre / 100;
        }
    }

    function naturalize(track, notes, info, raw, o, hopSec) {

        const midi = track.midi;
        const k = Math.min(1, Math.max(0, o.strength != null ? o.strength : 1));      // the strength slider scales every one of these
        const att = (o.attackTighten != null ? o.attackTighten : 0.45) * k;
        const endHold = (o.endHold != null ? o.endHold : 0.3) * k;
        const vibAmt = o.exact ? 0 : (o.vibratoAmount != null ? o.vibratoAmount : 0.3) * k;       // ADDS vibrato to held straight notes; a fake wobble reads as "processed", so the default is small
        const out = { vibratoAdded: 0, onsetsTightened: 0, endsHeld: 0, vibratoKept: 0 };
        const linkFrames = Math.ceil(0.06 / hopSec);

        for (let i = 0; i < notes.length; i++) {

            const nt = notes[i], inf = info[i];
            if (inf.talk) continue;
            const dur = (nt.end - nt.start) * hopSec;
            const pulled = inf.pull > 0.02;

            // 1 + 2. Arrive on the note, and do not sag at its end (a note that glides straight into the next one is left alone)
            if (pulled && dur >= 0.12 && (att > 0 || endHold > 0)) {
                const linkedNext = i + 1 < notes.length && notes[i + 1].start - nt.end <= linkFrames;
                let touchedStart = false, touchedEnd = false;
                for (let k = nt.start; k < nt.end; k++) {
                    if (isNaN(midi[k])) continue;
                    const t = (k - nt.start) * hopSec, tEnd = (nt.end - 1 - k) * hopSec;
                    const wStart = att > 0 ? att * sstep((t - 0.015) / 0.03) * (1 - sstep((t - 0.10) / 0.10)) : 0;
                    const wEnd = (endHold > 0 && !linkedNext && dur >= 0.3) ? endHold * (1 - sstep((tEnd - 0.04) / 0.10)) : 0;
                    const w = Math.max(wStart, wEnd) * inf.pull;
                    if (w <= 0.001) continue;
                    const final = midi[k] + raw[k] / 100;
                    raw[k] += Math.max(-100, Math.min(100, (inf.target - final) * 100 * w));
                    if (wStart >= wEnd) touchedStart = true; else touchedEnd = true;
                }
                if (touchedStart) out.onsetsTightened++;
                if (touchedEnd) out.endsHeld++;
            }

            // 3. A gentle vibrato on held notes that have none
            if (vibAmt > 0 && dur >= 0.55 && inf.long) {
                const v = vibratoOf(midi, nt.start + Math.round(0.15 / hopSec), nt.end - Math.round(0.10 / hopSec), hopSec);
                if (v.has) { out.vibratoKept++; continue; }
                if (!v.stable) continue;
                const depth = vibAmt * 22 * Math.max(0.5, Math.min(1, (dur - 0.5) / 0.6));      // cents, peak
                const delay = 0.28 + 0.05 * Math.sin(i * 2.3);
                const rate = 5.2 + 0.5 * Math.sin(i * 1.7 + 0.5);
                for (let k = nt.start; k < nt.end; k++) {
                    if (isNaN(midi[k])) continue;
                    const t = (k - nt.start) * hopSec - delay, tEnd = (nt.end - 1 - k) * hopSec;
                    if (t <= 0) continue;
                    const env = sstep(t / 0.35) * sstep(tEnd / 0.12);
                    raw[k] += depth * env * Math.sin(2 * Math.PI * rate * t + 0.15 * Math.sin(2 * Math.PI * 0.3 * t));
                }
                out.vibratoAdded++;
            }
        }
        return out;
    }

    function planCorrection(track, notes, o) {

        const mask = scaleMask(o.rootPc, o.scale, o.alsoAllow);
        const ref = (o.refCents || 0) / 100;
        const hopMs = (1000 * track.hop) / track.sampleRate;
        const zoneOf = makeZoneLookup(o, hopMs / 1000);
        const n = track.midi.length;
        const raw = new Float32Array(n);
        const info = [];

        // Strength scales how far we pull. Selective mode (default on) only
        // spends that strength on notes that are clearly off — near-center
        // notes stay put so the result stays human even at 100% strength.
        const strength = Math.max(0, Math.min(1, o.strength === undefined ? 1 : o.strength));
        const exact = !!o.exact;                                      // v2.31.2: every note lands ON its key note (no leave-alone zone, no dead zone, the real centre)
        const selective = exact ? false : o.selective !== false;
        const selectThresh = o.selectiveCents != null ? o.selectiveCents : 22;   // leave alone if closer than this
        const selectSoft = o.selectiveSoftCents != null ? o.selectiveSoftCents : 48; // full pull above this
        // When selective is off and strength is 100%, legacy "snap everything" path.
        const full = !selective && strength >= 1;

        const hopSec = track.hop / track.sampleRate;
        if (exact) refineCentres(track.midi, notes, hopSec);
        const smart = (o.smart !== false && !o.chromatic) ? smartTargets(notes, hopSec, o) : null;

        // Held vowels ("ohhh"): treat anything ~220 ms+ as long so short
        // sustains also get the stable centre-blend (reduces warble).
        const longNoteFrames = Math.ceil(0.22 / hopSec);

        // Soft strength curve: at 100% still leave a little human slack when
        // selective is on, so the default UI setting does not sound robotic.
        const effStrength = selective
            ? (0.88 * strength + 0.12 * strength * strength)   // 100% → ~1.0 still, but mid softer
            : strength;

        let skipped = 0, partial = 0, corrected = 0, longPulled = 0, spokenLifted = 0, spokenLeft = 0, melodicLifted = 0;
        const spokenSung = o.spokenSung !== false && o.spokenSung !== 0;

        function speechiness(nt) {
            // Talk-sing: pitch wanders inside the phrase, tracker confidence is low.
            let sum = 0, sum2 = 0, n = 0, confSum = 0, confN = 0;
            for (let k = nt.start; k < nt.end; k++) {
                const m = track.midi[k];
                if (isNaN(m)) continue;
                sum += m; sum2 += m * m; n++;
                if (track.conf && !isNaN(track.conf[k])) { confSum += track.conf[k]; confN++; }
            }
            if (n < 3) return 0;
            const mean = sum / n;
            const stdCents = Math.sqrt(Math.max(0, sum2 / n - mean * mean)) * 100;
            const meanConf = confN ? confSum / confN : 0.6;
            let score = 0;
            if (stdCents > 28) score += Math.min(1, (stdCents - 28) / 40);
            if (meanConf < 0.55) score += Math.min(0.6, (0.55 - meanConf) * 1.4);
            // Short choppy syllables also read as speech
            const dur = (nt.end - nt.start) * hopSec;
            if (dur < 0.22 && stdCents > 18) score += 0.25;
            return Math.min(1, score);
        }

        // Context: rap and talk-sing are a stream of SHORT notes whose pitch glides (syllables), not notes that sit on a pitch.
        // One short piece cannot show that, a run of them does: in the surrounding 1.4 s, are the notes short, many, and unsteady?
        // (Fast sung runs are short and many too, but each note sits on a steady pitch, so they do not count.)
        const nDur = notes.map((nt) => (nt.end - nt.start) * hopSec), nMid = notes.map((nt) => 0.5 * (nt.start + nt.end) * hopSec);
        const nStd = notes.map((nt) => {
            let sm = 0, sm2 = 0, c = 0;
            for (let k = nt.start; k < nt.end; k++) { const m = track.midi[k]; if (isNaN(m)) continue; sm += m; sm2 += m * m; c++; }
            if (c < 3) return 0;
            const mu = sm / c; return Math.sqrt(Math.max(0, sm2 / c - mu * mu)) * 100;
        });
        const medianOf = (a) => { const q = a.slice().sort((x, y) => x - y); return q[q.length >> 1]; };
        function speechContext(ni) {
            const d = [], sd = [];
            for (let j = 0; j < notes.length; j++) if (Math.abs(nMid[j] - nMid[ni]) <= 0.7) { d.push(nDur[j]); sd.push(nStd[j]); }
            if (d.length < 5) return false;
            return medianOf(d) < 0.17 && d.length / 1.4 >= 4 && medianOf(sd) > 14;
        }

        // ---- Melodic flow vs real speech, judged per LINE (a run of notes with no gap of 0.35 s or more).
        // A note that slides looks like speech to the per-note test above. But a line that is clearly PITCHED (the tracker is sure
        // of it all the way through) and has HELD NOTES (a melody sits on pitches; a rap only glides) is melodic flow, the way much Afrobeats,
        // R&B and melodic rap is sung. For those lines, leaving the notes alone means leaving them wherever they fell against the
        // beat's key. So: lift = how melodic the line is x how much of it clashes with the key. True rap (a flat, narrow line) scores
        // about zero and is still left exactly as performed. Nothing here is a fixed pitch: it is measured on this line, against
        // this key. (o.spokenAuto = false turns it off.)
        const spokenAuto = !spokenSung && o.spokenAuto !== false;
        const lineOf = new Array(notes.length).fill(-1), lineInfo = [];
        if (spokenAuto && notes.length) {
            const smoothstep = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / Math.max(1e-6, b - a))); return t * t * (3 - 2 * t); };
            const gapFrames = Math.max(2, Math.round(0.35 / hopSec));
            let cur = null;
            notes.forEach((nt, ni) => {
                if (!cur || nt.start - cur.endFrame > gapFrames) { cur = { start: nt.start, endFrame: nt.end, notes: [] }; lineInfo.push(cur); }
                cur.notes.push(ni); cur.endFrame = Math.max(cur.endFrame, nt.end); lineOf[ni] = lineInfo.length - 1;
            });
            const absErrOf = (ni) => {                                           // how far this note is from the key's nearest note (cents)
                const nt = notes[ni], mv = o.transposeTotal || 0, zn = zoneOf(nt.start);
                const tg = smart ? smart.targets[ni] : nearestNote(nt.center - ref + mv, zn ? zn.rootPc : o.rootPc, zn ? zn.mask : mask, o.chromatic) + ref;
                return Math.abs((tg - (nt.center + mv)) * 100);
            };
            lineInfo.forEach((L) => {
                const vals = []; let cs = 0, cn = 0;
                for (let k = L.start; k < L.endFrame && k < track.midi.length; k++) {
                    const m = track.midi[k]; if (isNaN(m)) continue;
                    vals.push(m); if (track.conf && !isNaN(track.conf[k])) { cs += track.conf[k]; cn++; }
                }
                vals.sort((a, b) => a - b);
                const q = (f) => vals[Math.min(vals.length - 1, Math.floor(vals.length * f))];
                L.pitched = cn ? cs / cn : 0.6;
                L.range = vals.length > 8 ? q(0.9) - q(0.1) : 0;                  // semitones the line moves over (reported, not decisive)
                // HELD NOTES: the share of the line spent on a pitch that stays put (within 35 cents for 120 ms or more). A melody has
                // notes that hold, however fast or slidey; a rap contour only glides. This is what tells them apart.
                const hw = Math.max(2, Math.round(0.12 / hopSec)), inHeld = new Uint8Array(L.endFrame - L.start + 1);
                for (let i = L.start; i + hw < L.endFrame && i + hw < track.midi.length; i++) {
                    let ok = true, mn = 1e9, mx = -1e9;
                    for (let j = i; j <= i + hw; j++) { const m = track.midi[j]; if (isNaN(m)) { ok = false; break; } if (m < mn) mn = m; if (m > mx) mx = m; }
                    if (ok && (mx - mn) * 100 <= 70) for (let j = i; j <= i + hw; j++) inHeld[j - L.start] = 1;
                }
                let held = 0, vc = 0; for (let k = L.start; k < L.endFrame && k < track.midi.length; k++) if (!isNaN(track.midi[k])) { vc++; if (inHeld[k - L.start]) held++; }
                L.held = vc ? held / vc : 0;
                let tot = 0, bad = 0;
                L.notes.forEach((ni) => { const w = (notes[ni].end - notes[ni].start); tot += w; if (absErrOf(ni) > selectSoft) bad += w; });
                L.clash = tot ? bad / tot : 0;                                       // share of the line that is clearly away from the key
                L.melodic = smoothstep(L.pitched, 0.5, 0.85) * smoothstep(L.held, 0.03, 0.25);
                L.lift = L.melodic * L.clash;
            });
        }

        for (let ni = 0; ni < notes.length; ni++) {

            const nt = notes[ni];
            const move = o.transposeTotal || 0;
            const zn = zoneOf(nt.start), zk = zn && zn.strength != null ? Math.max(0, Math.min(1, zn.strength)) : 1;
            const target = smart
                ? smart.targets[ni]
                : nearestNote(nt.center - ref + move, zn ? zn.rootPc : o.rootPc, zn ? zn.mask : mask, o.chromatic) + ref;

            // Centre error before strength / selective (cents)
            const errCents = (target - (nt.center + move)) * 100;
            const absErr = Math.abs(errCents);
            // "Spoken to sung": ON pulls talk-sing and rap lines onto notes. OFF leaves them exactly as performed (speech has
            // no notes to snap to, and snapping it is what makes rap sound robotic). Either way a sung note is never touched by this.
            let speech = speechiness(nt);
            if (speechContext(ni)) speech = Math.max(speech, 0.65);
            const isSpeech = speech >= 0.45;
            const lift = spokenAuto && isSpeech && lineOf[ni] >= 0 ? lineInfo[lineOf[ni]].lift : 0;
            const melodicLift = lift > 0.12;                                       // a melodic line that clashes: tune it, in proportion
            const talk = (spokenSung && isSpeech) || melodicLift;
            const speechLeft = !spokenSung && isSpeech && !melodicLift;

            // How hard this note is pulled (0 = leave, 1 = full strength)
            let notePull = 1;
            if (selective && !talk) {
                if (absErr < selectThresh) notePull = 0;
                else if (absErr < selectSoft) {
                    // smoothstep between thresh and soft
                    const t = (absErr - selectThresh) / Math.max(1e-6, selectSoft - selectThresh);
                    notePull = t * t * (3 - 2 * t);
                }
            } else if (selective && talk) {
                // Spoken / talk-sing: pull earlier so weak pitch sits on a note
                const talkThresh = 10;
                const talkSoft = 28;
                if (absErr < talkThresh) notePull = 0.35;
                else if (absErr < talkSoft) {
                    const t = (absErr - talkThresh) / Math.max(1e-6, talkSoft - talkThresh);
                    notePull = 0.45 + 0.55 * (t * t * (3 - 2 * t));
                } else notePull = 1;
            }

            const locked = !!(melodicLift && o.lockMelodic && lift >= 0.5);                         // a confidently melodic, clashing line
            if (locked) notePull = 1;                                                              // land every note of it on the key
            else if (melodicLift) notePull *= Math.min(1, lift * 1.25);   // as much as the evidence says, not more (a confidently melodic, clashing line is locked fully onto the key)
            if (speechLeft) { notePull = 0; spokenLeft++; }
            if (zk <= 0.02) notePull = 0;                       // this line was set to be left exactly as sung or rapped
            if (notePull <= 0.02) skipped++;
            else if (notePull < 0.95) partial++;
            else corrected++;
            if (talk && notePull > 0.2) { spokenLifted++; if (melodicLift) melodicLifted++; }

            let resid = errCents;
            const dead = full ? 0 : (o.deadzone != null ? o.deadzone : 8);
            const cap = full ? 9999 : (o.maxShift || 150);

            if (!full) {
                if (Math.abs(resid) < dead) resid = 0;
                resid = Math.max(-cap, Math.min(cap, resid));
            }
            resid *= (locked ? 1 : effStrength) * notePull * (locked ? 1 : zk);                   // locked notes go the whole way, whatever the strength slider says

            const offset = move * 100 + resid;
            const isLong = (nt.end - nt.start) >= longNoteFrames;
            if (isLong && notePull > 0.02) longPulled++;

            // Flatten: quadratic on long notes so default 40% still keeps vibrato.
            // Talk-sing gets extra flatten so the line holds a pitch instead of sliding.
            let flatten = Math.max(0, Math.min(1, o.flatten === undefined ? 0.35 : o.flatten));
            if (talk) flatten = Math.min(1, Math.max(flatten, 0.55 + 0.35 * speech));
            flatten *= Math.min(1, Math.max(0, strength)) * zk;          // the strength slider is the master amount: at 0 nothing is flattened either
            const longFlatten = isLong ? (flatten * flatten * (0.8 + 0.2 * flatten)) : flatten;
            // A note that Selective leaves alone keeps its vibrato at the default setting (the slider's resting place is 40 %);
            // push Flatten above that and the vibrato of in-tune notes is flattened too, up to completely flat at 100 %.
            const skipFlat = speechLeft ? 0 : Math.max(0, Math.min(1, (flatten - 0.4) / 0.6));

            for (let k = nt.start; k < nt.end; k++) {
                if (isNaN(track.midi[k])) continue;

                if (exact && notePull > 0.02) {
                    // the whole note goes to its key note: centre error corrected in full, and the wobble inside the note reduced by `flatten`
                    // (1 = dead flat, 0.85 = a 26-cent vibrato becomes about 4 cents). No blend with the frame error, no attenuation on big pulls.
                    raw[k] = offset - Math.max(0, Math.min(1, flatten)) * (track.midi[k] - nt.center) * 100;
                } else if (isLong && notePull > 0.02) {
                    // Heavier centre blend (0.28 frame / 0.72 centre) so tracker
                    // jitter on held vowels does not become audible warble.
                    let frameResid = (target - (track.midi[k] + move)) * 100;
                    const centerResid = errCents;
                    frameResid = 0.28 * frameResid + 0.72 * centerResid;
                    if (Math.abs(frameResid) < dead) frameResid = 0;
                    frameResid = Math.max(-cap, Math.min(cap, frameResid));
                    frameResid *= (locked ? 1 : effStrength) * notePull;
                    const drift = (track.midi[k] - nt.center) * 100;
                    // Preserve more vibrato when pull is only partial
                    const flatAmt = longFlatten * (0.25 + 0.75 * notePull);
                    raw[k] = move * 100 + frameResid - flatAmt * drift * (1 - Math.min(1, Math.abs(frameResid) / 100));
                } else if (isLong && notePull <= 0.02) {
                    // Selective skip: only global transpose, keep singer's shape (unless Flatten is raised above its default)
                    raw[k] = move * 100 - skipFlat * (track.midi[k] - nt.center) * 100;
                } else {
                    const drift = (track.midi[k] - nt.center) * 100;
                    const flatAmt = flatten * (0.3 + 0.7 * Math.max(notePull, notePull <= 0.02 ? 0 : 1));
                    if (notePull <= 0.02) {
                        raw[k] = move * 100 - skipFlat * drift;
                    } else {
                        raw[k] = offset - flatAmt * drift;
                    }
                }
            }

            // Intra-note median smooth on long pulls: kill residual frame spikes
            if (isLong && notePull > 0.02 && (nt.end - nt.start) >= 5) {
                const a = nt.start, b = nt.end;
                const tmp = new Float32Array(b - a);
                for (let k = a; k < b; k++) tmp[k - a] = raw[k];
                const r = 2; // ±2 frames
                for (let k = a; k < b; k++) {
                    if (isNaN(track.midi[k])) continue;
                    const lo = Math.max(0, (k - a) - r);
                    const hi = Math.min(tmp.length - 1, (k - a) + r);
                    const vals = [];
                    for (let i = lo; i <= hi; i++) {
                        if (!isNaN(track.midi[a + i])) vals.push(tmp[i]);
                    }
                    if (vals.length) {
                        vals.sort((x, y) => x - y);
                        raw[k] = vals[vals.length >> 1];
                    }
                }
            }

            info.push({
                start: nt.start,
                end: nt.end,
                center: nt.center,
                target,
                offsetCents: offset,
                errorCents: errCents,
                pull: notePull,
                long: isLong,
                talk: talk
            });
        }

        // ---- Glides, not notes. The note splitter chops a fast slide into fragments (23-58 ms on a real take). A fragment shorter than
        // twice the retune time cannot be settled onto (the pitch is still travelling when it ends), and forcing each one onto its own
        // nearest note makes stair-steps, which is what sounds robotic. So a fragment gets no target of its own: the correction glides
        // through it from the shift of the real note before to the shift of the real note after. Real notes are untouched by this.
        let glided = 0;
        if (o.glideShort !== false && notes.length > 2) {
            const settleMs = Math.max(o.retuneMs || 0, o.minRetuneMs != null ? o.minRetuneMs : 0, 14);
            // what counts as too short to land on: if short notes settle on their own clock (settleShortNotes) a note only needs
            // enough length for that clock (8 ms floor / settle fraction); otherwise it needs twice the retune time
            const microMs = o.settleShortNotes ? 8 / (o.settleFraction || 0.14) : 2 * settleMs;
            const microFrames = Math.ceil(microMs / hopMs);
            const isMicro = notes.map((nt) => (nt.end - nt.start) < microFrames);
            let i = 0;
            while (i < notes.length) {
                if (!isMicro[i]) { i++; continue; }
                let j = i; while (j + 1 < notes.length && isMicro[j + 1] && notes[j + 1].start - notes[j].end <= 3) j++;
                const a = notes[i].start, b = notes[j].end;
                const prevOk = i > 0 && !isMicro[i - 1] && a - notes[i - 1].end <= 3, nextOk = j + 1 < notes.length && !isMicro[j + 1] && notes[j + 1].start - b <= 3;
                if (prevOk || nextOk) {
                    const v0 = prevOk ? raw[notes[i - 1].end - 1] : raw[notes[j + 1].start], v1 = nextOk ? raw[notes[j + 1].start] : raw[notes[i - 1].end - 1];
                    for (let k = a; k < b; k++) { const t = (k - a + 0.5) / Math.max(1, b - a); raw[k] = v0 + (v1 - v0) * t; }
                    for (let q = i; q <= j; q++) { info[q].glide = true; glided++; }
                }
                i = j + 1;
            }
        }

        // Make it sound sung, not just corrected (can be switched off with natural: false)
        const natural = o.natural !== false ? naturalize(track, notes, info, raw, o, hopSec) : null;

        // Retune smoothing: high strength + selective must glide more or the
        // correction sounds robotic. Non-musicians leave strength at 100%.
        let retuneMs = o.retuneMs || 0;
        if (o.minRetuneMs != null) {
            retuneMs = Math.max(retuneMs, o.minRetuneMs);
        } else if (selective) {
            // strength 0 → 14 ms floor, strength 1 → ~28 ms floor
            const strengthFloor = 14 + effStrength * 14;
            retuneMs = Math.max(retuneMs, strengthFloor);
        }
        if (o.minRetuneMs != null) {
            // the person chose the speed: honour it (0 is a hard retune; 4 ms only keeps it from clicking)
            retuneMs = Math.max(retuneMs, 4);
        } else {
            // Extra glide when long notes were pulled
            if (longPulled > 0) retuneMs = Math.max(retuneMs, 20 + Math.min(12, longPulled));
            if (corrected + partial > 0 && retuneMs < 18) retuneMs = Math.max(retuneMs, 18);
        }

        // ---- Short notes must be able to settle. One retune time for every note cannot land a 90 ms note: it is still travelling when
        // the note ends. A note's retune time is capped at 30% of its own length (so it has arrived by about a third of the way
        // through, then holds), but never below 8 ms. Long notes, scoops, slides and vibrato keep the slow, natural glide.
        let perFrameRetune = null;
        if (o.settleShortNotes && retuneMs > 8) {
            perFrameRetune = new Float32Array(raw.length).fill(retuneMs);
            notes.forEach((nt, i) => {
                if (info[i] && info[i].glide) return;
                const rt = Math.max(8, (o.settleFraction || 0.14) * (nt.end - nt.start) * hopMs);
                if (rt < retuneMs) for (let k = nt.start; k < nt.end && k < perFrameRetune.length; k++) perFrameRetune[k] = rt;
            });
        }

        return {
            shift: smoothRuns(raw, track.midi, hopMs, retuneMs, perFrameRetune),
            notes: info,
            biasCents: smart ? smart.biasCents : 0,
            ambiguous: smart ? smart.ambiguous : 0,
            selective: {
                skipped, partial, corrected, thresh: selectThresh, soft: selectSoft, spokenLifted, spokenLeft, melodicLifted, glided,
                lines: lineInfo.map((L) => ({ startSec: +(L.start * hopSec).toFixed(2), endSec: +(L.endFrame * hopSec).toFixed(2), notes: L.notes.length, pitched: +L.pitched.toFixed(2), range: +L.range.toFixed(1), held: +L.held.toFixed(2), clash: +L.clash.toFixed(2), melodic: +L.melodic.toFixed(2), lift: +L.lift.toFixed(2) }))
            },
            natural: natural,
            retuneMsUsed: retuneMs
        };
    }

    // ---------------------------------------------------------
    // TD-PSOLA
    // ---------------------------------------------------------

    function boxLowpass(x, w) {
        const n = x.length, y = new Float32Array(n), half = w >> 1;
        const P = new Float64Array(n + 1);
        for (let i = 0; i < n; i++) P[i + 1] = P[i] + x[i];
        for (let i = 0; i < n; i++) {
            const a = Math.max(0, i - half), b = Math.min(n, i + half + 1);
            y[i] = (P[b] - P[a]) / (b - a);
        }
        return y;
    }

    // One analysis mark per glottal period inside [runStart, runEnd].
    // Returns an array of sample positions, or null if the run is too short.
    function findMarks(lp, n, periodAt, runStart, runEnd) {

        const T0 = periodAt(runStart);
        if (!(T0 > 0)) return null;

        let posSum = 0, negSum = 0;
        for (let p = runStart; p + T0 < runEnd; p += Math.round(T0)) {
            let mx = -Infinity, mn = Infinity;
            for (let i = p; i < p + T0; i++) { if (lp[i] > mx) mx = lp[i]; if (lp[i] < mn) mn = lp[i]; }
            posSum += mx; negSum += -mn;
        }
        const pol = posSum >= negSum ? 1 : -1;

        let best = runStart, bv = -Infinity;
        for (let i = runStart; i < Math.min(n, runStart + Math.round(T0)); i++) {
            if (pol * lp[i] > bv) { bv = pol * lp[i]; best = i; }
        }

        const marks = [best];
        for (;;) {
            const last = marks[marks.length - 1];
            const T = periodAt(last);
            if (!(T > 0)) break;
            const pred = last + T;
            if (pred > runEnd - 0.5 * T) break;

            const lo = Math.round(pred - 0.2 * T), hi = Math.round(pred + 0.2 * T);
            let bi = Math.round(pred), bs = -Infinity;
            for (let i = lo; i <= hi; i++) {
                const v = pol * lp[i];
                const pen = 1 - 0.25 * Math.abs(i - pred) / (0.2 * T);
                const sc = v > 0 ? v * pen : v;
                if (sc > bs) { bs = sc; bi = i; }
            }
            marks.push(bi);
        }

        return marks.length >= 4 ? marks : null;
    }

    function buildPlan(mono, sr, track, shift, o) {

        o = o || {};

        const hop = track.hop, midi = track.midi, frames = midi.length, n = mono.length;
        const lp = boxLowpass(mono, Math.max(3, Math.round(sr / 2000) | 1));

        const period = new Float64Array(frames);
        for (let k = 0; k < frames; k++) {
            period[k] = isNaN(midi[k]) ? NaN : sr / (440 * Math.pow(2, (midi[k] - 69) / 12));
        }

        function periodAt(pos) {
            const f = pos / hop, k = Math.floor(f), t = f - k;
            const a = period[Math.min(frames - 1, k)], b = period[Math.min(frames - 1, k + 1)];
            if (isNaN(a)) return b;
            if (isNaN(b)) return a;
            return a + (b - a) * t;
        }

        function shiftAt(pos) {
            const f = pos / hop, k = Math.floor(f), t = f - k;
            const a = shift[Math.min(frames - 1, k)], b = shift[Math.min(frames - 1, k + 1)];
            return a + (b - a) * t;
        }

        const plan = { ana: [], left: [], right: [], syn: [], vw: new Float32Array(n), runs: 0 };
        const minActive = o.force ? -1 : 3;
        const fade = Math.round(0.006 * sr);

        let k = 0;
        while (k < frames) {

            if (isNaN(midi[k])) { k++; continue; }

            let r = k;
            while (r < frames && !isNaN(midi[r])) r++;

            let maxShift = 0;
            for (let i = k; i < r; i++) maxShift = Math.max(maxShift, Math.abs(shift[i]));

            const runStart = Math.max(0, k * hop - (hop >> 1));
            const runEnd = Math.min(n - 1, (r - 1) * hop + (hop >> 1));
            k = r;

            if (maxShift < minActive) continue;

            const marks = findMarks(lp, n, periodAt, runStart, runEnd);
            if (!marks) continue;

            const M = marks.length;

            // ----- synthesis -----
            const gapLeft = (i) => (i > 0 ? marks[i] - marks[i - 1] : marks[1] - marks[0]);
            const gapRight = (i) => (i < M - 1 ? marks[i + 1] - marks[i] : marks[M - 1] - marks[M - 2]);

            let idx = 0;
            let tSyn = marks[0];
            const tEnd = marks[M - 1];

            while (tSyn <= tEnd) {

                while (idx + 1 < M && Math.abs(marks[idx + 1] - tSyn) <= Math.abs(marks[idx] - tSyn)) idx++;

                const ratio = Math.max(0.5, Math.min(2, Math.pow(2, shiftAt(tSyn) / 1200)));

                // Going DOWN spaces the output grains further apart, so they must be wider or they stop
                // overlapping (at an octave down they would just touch and the pitch would not move).
                const widen = ratio < 1 ? 1 / ratio : 1;
                const l = gapLeft(idx), rr = gapRight(idx);
                plan.ana.push(marks[idx]);
                plan.left.push(Math.round(l * widen));
                plan.right.push(Math.round(rr * widen));
                plan.syn.push(Math.round(tSyn));

                tSyn += rr / ratio;   // at ratio 1 this lands exactly on the next analysis mark
            }

            // ----- how much of this region is replaced by PSOLA output -----
            const a = marks[0], b = marks[M - 1];
            const f = Math.max(1, Math.min(fade, (b - a) >> 2));
            for (let i = a; i <= b; i++) {
                const w = Math.min(1, (i - a) / f, (b - i) / f);
                if (w > plan.vw[i]) plan.vw[i] = w;
            }
            plan.runs++;
        }

        return plan;
    }

    function accumulate(x, plan, out, wsum) {

        const n = x.length, m = out.length;

        for (let e = 0; e < plan.ana.length; e++) {

            const a = plan.ana[e], s = plan.syn[e], l = plan.left[e], r = plan.right[e];

            for (let i = -l; i < 0; i++) {
                const ai = a + i, si = s + i;
                if (ai < 0 || si < 0 || ai >= n || si >= m) continue;
                const w = 0.5 * (1 + Math.cos((Math.PI * i) / l));
                out[si] += x[ai] * w;
                if (wsum) wsum[si] += w;
            }
            for (let i = 0; i < r; i++) {
                const ai = a + i, si = s + i;
                if (ai < 0 || si < 0 || ai >= n || si >= m) continue;
                const w = 0.5 * (1 + Math.cos((Math.PI * i) / r));
                out[si] += x[ai] * w;
                if (wsum) wsum[si] += w;
            }
        }
    }

    // Applies a per-frame shift (cents) to every channel. Marks are found
    // once on the mono mix so left and right stay phase-aligned.
    function applyShift(channels, mono, sr, track, shift, o) {

        // A single pass cannot go much further than ~10 semitones DOWN (the grains stop overlapping).
        // Deeper moves are made in two halves, re-measuring the pitch in between.
        let deepest = 0;
        for (let i = 0; i < shift.length; i++) if (shift[i] < deepest) deepest = shift[i];
        if (deepest < -900 && !(o && o._half)) {
            const half = Float32Array.from(shift, v => v / 2);
            const first = applyShift(channels, mono, sr, track, half, Object.assign({}, o, { _half: 1 }));
            const mono1 = mixDown(first);
            return applyShift(first, mono1, sr, trackClean(mono1, sr, { guard: false }), half, Object.assign({}, o, { _half: 2 }));
        }

        const plan = buildPlan(mono, sr, track, shift, o);

        if (plan.runs === 0) return channels.map(c => Float32Array.from(c));

        const n = mono.length;
        const wsum = new Float32Array(n);
        const results = [];

        for (let c = 0; c < channels.length; c++) {

            const x = channels[c];
            const out = new Float32Array(n);
            accumulate(x, plan, out, c === 0 ? wsum : null);

            results.push({ x, out });
        }

        const ys = results.map(({ x, out }) => {
            const y = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const vw = plan.vw[i];
                if (vw > 0 && wsum[i] > 1e-3) y[i] = x[i] * (1 - vw) + (out[i] / wsum[i]) * vw;
                else y[i] = x[i];
            }
            return y;
        });

        // A big pitch move leaves the voice a little quieter (fewer harmonics under the same vowel).
        // Win the loudness back, 40 ms at a time, never turning anything down.
        const loud = mono, blk = Math.round(0.04 * sr), blocks = Math.floor(n / blk);
        const gains = new Float32Array(blocks + 1).fill(1);
        for (let b = 0; b < blocks; b++) {
            let sx = 0, sy = 0, voiced = 0;
            for (let i = b * blk; i < (b + 1) * blk; i += 3) { sx += loud[i] * loud[i]; const v = ys[0][i]; sy += v * v; voiced += plan.vw[i]; }
            if (voiced > 0.5 * (blk / 3) && sy > 1e-12 && sx > 1e-12) gains[b] = Math.max(1, Math.min(2.2, Math.sqrt(sx / sy)));
        }
        for (let pass = 0; pass < 2; pass++) for (let b = 1; b < blocks; b++) gains[b] = (gains[b - 1] + 2 * gains[b] + gains[b + 1]) / 4;
        if (o && o.keepLoudness === false) return ys;
        return ys.map((y) => {
            for (let i = 0; i < n; i++) {
                if (plan.vw[i] === 0) continue;
                const u = i / blk, b = Math.min(blocks - 1, Math.floor(u)), f = u - b;
                const g = gains[b] + (gains[Math.min(blocks, b + 1)] - gains[b]) * f;
                y[i] *= 1 + (g - 1) * plan.vw[i];
            }
            return y;
        });
    }

    // ---------------------------------------------------------
    // Time warp: move parts of the vocal earlier or later without changing
    // pitch. anchors = { tIn: [...], tOut: [...] } in samples, both rising,
    // starting at (0, 0). Between anchors time is stretched linearly; after
    // the last one it is simply shifted. Voiced parts use pitch-synchronous
    // grains (so the voice stays clean), the rest uses short jittered grains.
    // ---------------------------------------------------------

    function applyWarp(channels, mono, sr, track, anchors, o) {

        o = o || {};

        const n = mono.length, hop = track.hop, midi = track.midi, frames = midi.length;
        const tIn = anchors.tIn, tOut = anchors.tOut, A = tIn.length;
        const rand = mulberry32(o.seed || 11);

        const outLen = Math.max(1, Math.round(
            tOut[A - 1] + (n - tIn[A - 1])));

        function g(t) {                                  // output time -> input time
            if (t >= tOut[A - 1]) return tIn[A - 1] + (t - tOut[A - 1]);
            let lo = 0, hi = A - 1;
            while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tOut[m] <= t) lo = m; else hi = m; }
            const d = tOut[hi] - tOut[lo];
            return d <= 0 ? tIn[lo] : tIn[lo] + ((t - tOut[lo]) / d) * (tIn[hi] - tIn[lo]);
        }

        // ----- analysis marks over the whole signal -----
        const lp = boxLowpass(mono, Math.max(3, Math.round(sr / 2000) | 1));
        const period = new Float64Array(frames);
        for (let k = 0; k < frames; k++) {
            period[k] = isNaN(midi[k]) ? NaN : sr / (440 * Math.pow(2, (midi[k] - 69) / 12));
        }
        function periodAt(pos) {
            const f = pos / hop, k = Math.floor(f), t = f - k;
            const a = period[Math.min(frames - 1, k)], b = period[Math.min(frames - 1, k + 1)];
            if (isNaN(a)) return b;
            if (isNaN(b)) return a;
            return a + (b - a) * t;
        }

        const marks = [];
        const hopU = () => Math.round((0.0035 + rand() * 0.002) * sr);

        function fillUnvoiced(a, b) {                    // marks for [a, b)
            let p = a;
            while (p < b) { marks.push(p); p += hopU(); }
        }

        let cursor = 0, k = 0;
        while (k < frames) {
            if (isNaN(midi[k])) { k++; continue; }
            let r = k;
            while (r < frames && !isNaN(midi[r])) r++;
            const runStart = Math.max(0, k * hop - (hop >> 1));
            const runEnd = Math.min(n - 1, (r - 1) * hop + (hop >> 1));
            k = r;

            const vm = findMarks(lp, n, periodAt, runStart, runEnd);
            if (!vm || vm[0] < cursor) continue;

            fillUnvoiced(cursor, Math.max(cursor, vm[0] - Math.round(0.002 * sr)));
            for (const m of vm) marks.push(m);
            cursor = vm[vm.length - 1] + Math.round(0.002 * sr);
        }
        fillUnvoiced(cursor, n);
        marks.push(n - 1);

        const M = marks.length;

        // ----- synthesis: follow the inverse map, repeating / skipping grains -----
        const plan = { ana: [], left: [], right: [], syn: [] };
        let idx = 0, t = marks[0];

        while (t < outLen) {
            const target = g(t);
            while (idx + 1 < M && Math.abs(marks[idx + 1] - target) <= Math.abs(marks[idx] - target)) idx++;

            const l = idx > 0 ? marks[idx] - marks[idx - 1] : marks[1] - marks[0];
            const r = idx < M - 1 ? marks[idx + 1] - marks[idx] : l;
            if (l <= 0 || r <= 0) { t += 1; continue; }

            plan.ana.push(marks[idx]); plan.left.push(l); plan.right.push(r); plan.syn.push(Math.round(t));
            t += r;
        }

        const wsum = new Float32Array(outLen);
        const outs = channels.map((x, c) => {
            const out = new Float32Array(outLen);
            accumulate(x, plan, out, c === 0 ? wsum : null);
            return out;
        });

        return outs.map(out => {
            for (let i = 0; i < outLen; i++) out[i] = wsum[i] > 1e-3 ? out[i] / wsum[i] : 0;
            return out;
        });
    }

    // ---------------------------------------------------------
    // Deliberate detuning, so the correction has something real to fix
    // ---------------------------------------------------------

    function makeDetune(track, notes, o) {

        const rand = mulberry32(o.seed || 7);
        const mask = scaleMask(o.rootPc, o.scale, o.alsoAllow);
        const ref = (o.refCents || 0) / 100;
        const hopMs = (1000 * track.hop) / track.sampleRate;
        const minFrames = Math.ceil(0.12 / (track.hop / track.sampleRate));

        const sustained = [];
        notes.forEach((nt, i) => { if (nt.end - nt.start >= minFrames) sustained.push(i); });

        // DEBUG TEST:
        // Deliberately detune a much larger portion of sustained notes
        // so the difference is clearly audible during testing.
        const wrongCount = Math.max(5, Math.round(sustained.length * 0.35));

        const chosenWrong = new Set();
        const pool = sustained.slice();

        while (chosenWrong.size < Math.min(wrongCount, pool.length)) {
            chosenWrong.add(pool[Math.floor(rand() * pool.length)]);
        }
        const raw = new Float32Array(track.midi.length);
        const events = [];

        for (const i of sustained) {

            const nt = notes[i];
            let cents = 0, kind = null;

            if (chosenWrong.has(i)) {
                const base = Math.round(nt.center - ref);
                const options = [2, -2].filter(d => !mask[(((base + d) % 12) + 12) % 12]);
                if (options.length) {
                    cents = 100 * options[Math.floor(rand() * options.length)];
                    kind = "wrong-note";
                }
            } else if (rand() < 0.75) {
                // Stronger off-pitch test: 60–100 cents
                // so the detuned version is clearly audible.
                cents = (60 + rand() * 40) * (rand() < 0.5 ? -1 : 1);
                kind = "off-pitch";
            }

            if (!kind) continue;

            for (let k = nt.start; k < nt.end; k++) if (!isNaN(track.midi[k])) raw[k] = cents;
            events.push({ note: i, start: nt.start, end: nt.end, cents, kind, center: nt.center });
        }

        return { shift: smoothRuns(raw, track.midi, hopMs, 10), events };
    }

    // ---------------------------------------------------------
    // Full job
    // ---------------------------------------------------------

    function process(channels, sr, options, progress) {

        progress = progress || function () { };

        const o = Object.assign({
            rootPc: 0, scale: "major", refCents: 0,
            strength: 1, flatten: 0.35, retuneMs: 30, selective: true, selectiveCents: 6, selectiveSoftCents: 14,
            spokenSung: false,
            deadzone: 6, maxShift: 150, chromatic: false,
            testDetune: false, seed: 7
        }, options || {});

        const result = { audio: {}, stats: {}, contours: {}, options: o };

        let mono = mixDown(channels);

        progress(0.05, "Tracking pitch");
        let track = trackClean(mono, sr);
        result.stats.original = measure(track, o);
        result.contours.original = Float32Array.from(track.midi);
        result.keyFit = keyFit(track, o);
        const origTrack = track;

        // Whole-vocal move: the user's own (manualSemitones) plus, if the vocal is clearly in another key,
        // the one move that fits it into the beat's key best. Decided on the real vocal, before any test detune.
        o.manualSemitones = Math.round(o.manualSemitones || 0);
        let autoMove = { s: 0, before: null, after: null };
        // a deliberate manual move always wins: auto-matching would simply undo it
        if (o.autoTranspose !== false && !o.chromatic && o.manualSemitones === 0) autoMove = bestTransposition(segmentNotes(track.midi), o);
        o.transposeTotal = o.manualSemitones + autoMove.s;

        // How raw is this take? Judged AFTER the whole-vocal move (a vocal sung in another key is not a bad singer).
        // The rawer it is, the more notes get pulled, the more a held note is steadied, and the more vibrato it gets.
        if (o.adaptive !== false) {
            const sMoved = measure(origTrack, Object.assign({}, o, { refCents: (o.refCents || 0) - o.transposeTotal * 100 }));
            if (sMoved.voicedFrames > 100) {
                const c01 = (x) => Math.max(0, Math.min(1, x));
                // mostly how far the singing sits from the notes (in key at the semitone level is almost always true)
                const rawness = 0.4 * c01((78 - sMoved.within25Pct) / 42) + 0.4 * c01((sMoved.medianCents - 8) / 18) + 0.2 * c01((90 - sMoved.inKeyPct) / 40);
                const lerp = (a, b, t) => a + (b - a) * t;
                // A rougher take is pulled a little MORE, never less: the leave-alone zone only widens from 4 to 6 cents (it used to open to 12-34)
                o.selectiveCents = Math.min(o.selectiveCents, lerp(o.selectiveCents, 6, rawness));
                o.selectiveSoftCents = Math.min(o.selectiveSoftCents, lerp(o.selectiveSoftCents, 14, rawness));
                o.flatten = Math.max(o.flatten, 0.30 + 0.30 * rawness);
                if (o.vibratoAmount == null) o.vibratoAmount = 0.3 + 0.15 * rawness;
                if (o.attackTighten == null) o.attackTighten = 0.40 + 0.30 * rawness;     // reach the note sooner
                if (o.endHold == null) o.endHold = 0.25 + 0.20 * rawness;                  // sag less at the end
                result.adaptive = { rawness: rawness, within25Pct: sMoved.within25Pct, inKeyPct: sMoved.inKeyPct, selectiveCents: o.selectiveCents, flatten: o.flatten };
            }
        }
        result.transposeAuto = autoMove.s;
        result.transposeManual = o.manualSemitones;
        result.transposeFit = { before: autoMove.before, after: autoMove.after };

        let work = channels;

        if (o.testDetune) {
            progress(0.25, "Detuning the vocal for the test");
            const d = makeDetune(track, segmentNotes(track.midi), o);
            work = applyShift(channels, mono, sr, track, d.shift);
            mono = mixDown(work);
            track = trackClean(mono, sr, { guard: false });
            result.stats.detuned = measure(track, o);
            result.contours.detuned = Float32Array.from(track.midi);
            result.audio.detuned = work;
            const hopSec = track.hop / sr;
            result.detuneEvents = d.events.map(e => ({
                startSec: e.start * hopSec, endSec: e.end * hopSec,
                cents: Math.round(e.cents), kind: e.kind
            }));
        }

        progress(0.45, "Planning the correction");
        const notes = segmentNotes(track.midi);
        const plan = planCorrection(track, notes, o);

        progress(0.55, "Retuning");
        let tuned = applyShift(work, mono, sr, track, plan.shift);
        // Retuning brings the room noise back louder and swishy inside the notes; lower it evenly so the take sounds clean.
        const cleanDb = o.cleanDb == null ? 3 : o.cleanDb, cleanComb = o.cleanComb == null ? 10 : o.cleanComb;
        let afterTrack = null;
        if (cleanDb > 0 || cleanComb > 0) {
            progress(0.78, "Cleaning the noise");
            try {
                afterTrack = trackClean(mixDown(tuned), sr);          // also used for the final check below (cleaning does not move pitch)
                const cl = cleanNoise(tuned, sr, cleanDb, afterTrack, cleanComb);
                if (cl.applied) tuned = cl.channels;
                result.noiseClean = { applied: cl.applied, reason: cl.reason || null, reduceDb: cl.reduceDb || 0, noiseDbfs: cl.noiseDbfs };
            } catch (e) { result.noiseClean = { applied: false, reason: "error" }; }
        }
        result.audio.tuned = tuned;

        progress(0.85, "Checking the result");
        const after = afterTrack || trackClean(mixDown(tuned), sr);
        result.stats.tuned = measure(after, o);
        result.contours.tuned = Float32Array.from(after.midi);

        result.hop = track.hop;
        result.sampleRate = sr;
        result.notes = plan.notes.length;
        // Notes that were actually pulled (selective pull > ~0, or legacy offset)
        result.corrected = plan.notes.filter(n => {
            if (n.pull != null) return n.pull > 0.05 && Math.abs(n.offsetCents - (o.transposeTotal || 0) * 100) >= 8;
            return Math.abs(n.offsetCents) >= 15;
        }).length;
        result.biasCents = plan.biasCents;
        result.ambiguousNotes = plan.ambiguous;
        result.selective = plan.selective || null;
        result.natural = plan.natural || null;

        progress(1, "Done");
        return result;
    }


    // ---------------------------------------------------------
    // Noise cleanup after retuning.
    // Shifting pitch re-spaces short grains of the voice. The room noise riding inside each grain is repeated and re-timed with it, so
    // it comes back a few dB louder and swishy, but only while the singer sings (between phrases nothing was touched). That reads as
    // "the singer brought the noise". This learns the noise colour from the quiet gaps and lowers it everywhere, evenly, so the take is
    // clean in the notes and in the gaps alike. It does nothing when there is no clear gap or the recording is already clean.
    // ---------------------------------------------------------
    function cleanNoise(channels, sr, reduceDb, pitchTrack, combDbIn) {
        const n = channels[0].length, N = 2048, H = 512;
        reduceDb = Math.max(0, Math.min(24, reduceDb));
        const combDb = Math.max(0, Math.min(14, combDbIn == null ? 0 : combDbIn));
        if ((reduceDb < 1 && combDb < 1) || n < N * 8) return { channels: channels, applied: false, reason: "off" };
        const fft = fftFor(N);
        const win = new Float64Array(N);
        for (let i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / N));      // sqrt-Hann: analysis and synthesis
        const nFr = Math.floor((n - N) / H) + 1, bins = N / 2 + 1;
        // analyse the mono mix (one set of gains for every channel keeps the stereo image untouched)
        const mono = new Float32Array(n);
        for (let c = 0; c < channels.length; c++) { const x = channels[c]; for (let i = 0; i < n; i++) mono[i] += x[i] / channels.length; }
        const P = new Float32Array(nFr * bins), E = new Float64Array(nFr);
        const re = new Float64Array(N), im = new Float64Array(N);
        const k1 = Math.round(100 * N / sr), k2 = Math.min(bins - 1, Math.round(10000 * N / sr));
        for (let f = 0; f < nFr; f++) {
            const o0 = f * H;
            for (let i = 0; i < N; i++) { re[i] = mono[o0 + i] * win[i]; im[i] = 0; }
            fft(re, im);
            let e = 0;
            for (let k = 0; k < bins; k++) { const pw = re[k] * re[k] + im[k] * im[k]; P[f * bins + k] = pw; if (k >= k1 && k <= k2) e += pw; }
            E[f] = e;
        }
        // noise frames: the quietest 12% (needs a real gap: the loud frames must be far above them)
        const order = Array.from(E.keys()).sort((a, b) => E[a] - E[b]);
        const nq = Math.max(6, Math.floor(nFr * 0.12));
        const loud = E[order[Math.floor(nFr * 0.92)]], quiet = E[order[Math.floor(nq / 2)]];
        const dr = 10 * Math.log10((loud + 1e-20) / (quiet + 1e-20));
        const quietDb = 10 * Math.log10(quiet / ((k2 - k1 + 1) * N * N / 4 * 0.5) + 1e-20);      // rough per-bin level, only for the "already clean" test
        if (dr < 20) return { channels: channels, applied: false, reason: "no clear gap" };
        const Nn = new Float64Array(bins);
        for (let q = 0; q < nq; q++) { const f = order[q]; for (let k = 0; k < bins; k++) Nn[k] += P[f * bins + k] / nq; }
        // smooth the profile across frequency (noise is smooth; a few harmonic leftovers must not be learned)
        const Ns = new Float64Array(bins);
        for (let k = 0; k < bins; k++) { let a = 0, c = 0; for (let d = -3; d <= 3; d++) { const kk = k + d; if (kk >= 0 && kk < bins) { a += Nn[kk]; c++; } } Ns[k] = a / c; }
        // already clean? (noise floor below about -78 dBFS in the band): leave the take alone
        let nb = 0; for (let k = k1; k <= k2; k++) nb += Ns[k];
        const noiseRms = Math.sqrt(nb / (N * N * 0.375)) / Math.sqrt(2);
        if (noiseRms < Math.pow(10, -78 / 20)) return { channels: channels, applied: false, reason: "already clean" };

        const gmin = Math.pow(10, -reduceDb / 20), alpha = 1.5;
        // the broad noise cut fades out above 5 kHz (gone by 9 kHz): S sounds and air are not noise, and this is where a cut dulls a vocal
        const gminK = new Float64Array(bins);
        for (let k = 0; k < bins; k++) { const fk = (k * sr) / N, t = fk < 5000 ? 0 : fk > 9000 ? 1 : (fk - 5000) / 4000; gminK[k] = Math.pow(gmin, 1 - t); }
        const G = new Float32Array(nFr * bins), Gc = new Float32Array(nFr * bins).fill(1);
        for (let f = 0; f < nFr; f++) {
            for (let k = 0; k < bins; k++) {
                const pw = P[f * bins + k] + 1e-20;
                const g2 = reduceDb < 1 ? 1 : Math.max(gminK[k] * gminK[k], 1 - (alpha * Ns[k]) / pw);
                G[f * bins + k] = Math.sqrt(g2);
            }
            // Inside a sung note the noise that matters sits BETWEEN the harmonics. The note's own pitch says where the harmonics are,
            // so the gaps between them are lowered too (never the harmonics themselves). It fades out above ~6 kHz, where the air lives.
            if (pitchTrack && pitchTrack.midi && combDb > 0) {
                const ti = Math.min(pitchTrack.midi.length - 1, Math.max(0, Math.round((f * H + N / 2) / pitchTrack.hop)));
                const m0 = pitchTrack.midi[ti];
                if (!isNaN(m0)) {
                    const f0 = 440 * Math.pow(2, (m0 - 69) / 12);
                    if (f0 > 70 && f0 < 900) {
                        const binHz = sr / N;
                        for (let k = Math.round(100 / binHz); k < bins; k++) {
                            const fk = k * binHz;
                            if (fk > 8000) break;
                            const m = Math.max(1, Math.round(fk / f0)), d = Math.abs(fk - m * f0);
                            const w = 2.4 * binHz + m * f0 * 0.012, t = d <= w ? 0 : d >= 2 * w ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * (d - w) / w);
                            const air = fk < 3000 ? 1 : Math.max(0, 1 - (fk - 3000) / 3000);
                            const gv = Math.pow(10, -combDb * air / 20);
                            const gk = 1 - t * (1 - gv);                                   // 1 on a harmonic, gv between harmonics
                            Gc[f * bins + k] = gk;
                        }
                    }
                }
            }
            // smooth across frequency a little so no single bin flutters ("musical noise")
            const row = G.subarray(f * bins, (f + 1) * bins), tmp = Float32Array.from(row);
            for (let k = 1; k < bins - 1; k++) row[k] = 0.25 * tmp[k - 1] + 0.5 * tmp[k] + 0.25 * tmp[k + 1];
        }
        // smooth across time: open instantly (never dull a vowel), close slowly (~90 ms) so the noise never "breathes"
        const rel = Math.exp(-H / (sr * 0.09));
        for (let k = 0; k < bins; k++) {
            let g = 1;
            for (let f = 0; f < nFr; f++) { const t = G[f * bins + k]; g = t > g ? t : rel * g + (1 - rel) * t; G[f * bins + k] = g; }
        }
        // look-ahead mirror so a note start is opened before it arrives (a backward pass with the same fast-open rule)
        for (let k = 0; k < bins; k++) {
            let g = 1;
            for (let f = nFr - 1; f >= 0; f--) { const t = G[f * bins + k]; g = t > g ? t : rel * g + (1 - rel) * t; G[f * bins + k] = Math.max(G[f * bins + k], Math.min(g, 1)); }
        }
        // the harmonic valley gain is exact for each frame (it follows the pitch), so it is merged after the time smoothing, which would reopen it
        for (let i = 0; i < G.length; i++) if (Gc[i] < G[i]) G[i] = Gc[i];
        const outCh = [];
        for (let c = 0; c < channels.length; c++) {
            const x = channels[c], y = new Float32Array(n), norm = new Float32Array(n);
            for (let f = 0; f < nFr; f++) {
                const o0 = f * H;
                for (let i = 0; i < N; i++) { re[i] = x[o0 + i] * win[i]; im[i] = 0; }
                fft(re, im);
                for (let k = 0; k < bins; k++) { const g = G[f * bins + k]; re[k] *= g; im[k] *= g; if (k > 0 && k < N / 2) { re[N - k] *= g; im[N - k] *= g; } }
                // inverse FFT via conjugate trick
                for (let i = 0; i < N; i++) im[i] = -im[i];
                fft(re, im);
                for (let i = 0; i < N; i++) { const v = (re[i] / N) * win[i]; y[o0 + i] += v; norm[o0 + i] += win[i] * win[i]; }
            }
            for (let i = 0; i < n; i++) y[i] = norm[i] > 1e-3 ? y[i] / norm[i] : x[i];
            outCh.push(y);
        }
        return { channels: outCh, applied: true, reduceDb: reduceDb, gapDynamicDb: dr, noiseDbfs: 20 * Math.log10(noiseRms + 1e-12) };
    }

    // ---------------------------------------------------------
    // A harmony: every note moved up a number of SCALE steps (2 = a third above, 7 = an octave above),
    // so it can never leave the key. Breaths and consonants are not moved.
    // ---------------------------------------------------------

    function harmonize(channels, sr, options, progress) {

        progress = progress || function () { };
        const o = Object.assign({ rootPc: 0, scale: "major", refCents: 0, degrees: 2, retuneMs: 25 }, options || {});
        const mask = scaleMask(o.rootPc, o.scale, o.alsoAllow), ref = (o.refCents || 0) / 100;

        const mono = mixDown(channels);
        progress(0.1, "Finding the notes to harmonise");
        const track = trackClean(mono, sr);
        const notes = segmentNotes(track.midi);
        const raw = new Float32Array(track.midi.length);

        // positive steps go up the scale, negative steps go down it (3rd below = -2), so a part below the lead stays in the key too
        const stepUp = (m, steps) => { let c = m, k = 0; const dir = steps < 0 ? -1 : 1, want = Math.abs(steps); while (k < want) { c += dir; if (mask[((c % 12) + 12) % 12]) k++; } return c; };

        for (const nt of notes) {
            const home = nearestNote(nt.center - ref, o.rootPc, mask, false);
            const target = stepUp(home, o.degrees) + ref;
            const cents = (target - nt.center) * 100;
            for (let k = nt.start; k < nt.end; k++) if (!isNaN(track.midi[k])) raw[k] = cents;
        }

        progress(0.4, "Building the harmony");
        const shift = smoothRuns(raw, track.midi, (1000 * track.hop) / sr, o.retuneMs);
        const out = applyShift(channels, mono, sr, track, shift, { force: true });
        progress(1, "Done");
        return { audio: { harmony: out }, contours: {}, notes: notes.length, degrees: o.degrees };
    }

    // ---------------------------------------------------------
    // Octave lift: a vocal sung an octave below where the song wants it (a cover sung low).
    //   octaveProfile  where each line of the vocal sits: a median pitch per line and for the whole take.
    //   octaveRaise    moves the low lines up with the PSOLA shifter (which keeps the voice's own tone) and leaves lines already sung high alone.
    // Every note of a raised line moves by the same amount, so the way the melody dips and lifts (and the singer's vibrato) is kept
    // exactly; only the register changes. Breaths and consonants (unvoiced) pass through untouched. A line is a stretch of singing
    // with no gap of 0.35 s or more, so the raise changes only in the pauses between lines, never in the middle of a phrase.
    // ---------------------------------------------------------
    function octaveLines(midi, hop, sr, gapSec) {
        const gapFrames = Math.max(2, Math.round((gapSec || 0.35) * sr / hop)), n = midi.length, lines = [];
        let k = 0;
        while (k < n) {
            if (isNaN(midi[k])) { k++; continue; }
            let a = k, last = k, j = k;
            while (j < n && (j - last) <= gapFrames) { if (!isNaN(midi[j])) last = j; j++; }
            const vals = [];
            for (let i = a; i <= last; i++) if (!isNaN(midi[i])) vals.push(midi[i]);
            vals.sort((x, y) => x - y);
            const q = (f) => vals[Math.min(vals.length - 1, Math.floor(vals.length * f))];
            lines.push({ start: a, end: last + 1, voiced: vals.length, median: q(0.5), p05: q(0.05), p95: q(0.95), startSec: a * hop / sr, endSec: (last + 1) * hop / sr });
            k = last + 1;
        }
        return lines;
    }
    function weightedQuantile(lines, f, key) {
        const all = []; lines.forEach((L) => all.push([L[key], L.voiced]));
        all.sort((x, y) => x[0] - y[0]);
        const tot = all.reduce((t, v) => t + v[1], 0); let acc = 0;
        for (const v of all) { acc += v[1]; if (acc >= tot * f) return v[0]; }
        return all.length ? all[all.length - 1][0] : NaN;
    }
    function octaveProfile(channels, sr, o) {
        o = o || {};
        const mono = mixDown(channels), track = trackClean(mono, sr);
        const lines = octaveLines(track.midi, track.hop, sr, o.gapSec).filter((L) => L.voiced >= Math.round(0.1 * sr / track.hop));
        if (!lines.length) return { lines: [], median: NaN, p05: NaN, p95: NaN, voicedSec: 0, hist: [], histFirst: 20, steadyShare: 0 };
        // the whole pitch distribution of the singing (frames per semitone, MIDI 20..99) and how much of it is steady held notes
        // (sung) rather than constantly sliding (rapped / spoken): a frame is steady when its pitch stays within half a semitone
        // over about a tenth of a second either side
        const hist = new Array(80).fill(0), mid = track.midi, w = Math.max(1, Math.round(0.1 * sr / track.hop));
        let voiced = 0, steady = 0;
        for (let k = 0; k < mid.length; k++) {
            if (isNaN(mid[k])) continue;
            const hi = Math.round(mid[k]) - 20; if (hi >= 0 && hi < 80) hist[hi]++;
            voiced++;
            let ok = true; for (let j = Math.max(0, k - w); j <= Math.min(mid.length - 1, k + w); j++) if (isNaN(mid[j]) || Math.abs(mid[j] - mid[k]) > 0.5) { ok = false; break; }
            if (ok) steady++;
        }
        return {
            hist, histFirst: 20, steadyShare: voiced ? steady / voiced : 0,
            lines: lines.map((L) => ({ startSec: L.startSec, endSec: L.endSec, median: L.median, p05: L.p05, p95: L.p95, voicedSec: L.voiced * track.hop / sr })),
            median: weightedQuantile(lines, 0.5, "median"), p05: weightedQuantile(lines, 0.05, "p05"), p95: weightedQuantile(lines, 0.95, "p95"),
            voicedSec: lines.reduce((t, L) => t + L.voiced, 0) * track.hop / sr
        };
    }
    function octaveRaise(channels, sr, o) {
        o = Object.assign({ semis: 12, skipAbove: 6, ceilingMidi: 88, floorMidi: 34, gapSec: 0.35 }, o || {});
        const mono = mixDown(channels), track = trackClean(mono, sr), frames = track.midi.length;
        const lines = octaveLines(track.midi, track.hop, sr, o.gapSec);
        const report = { lines: [], shifted: 0, skipped: 0, medianBefore: NaN, medianAfter: NaN, semis: o.semis };
        if (!lines.length) return { channels: channels.map((c) => Float32Array.from(c)), report };
        const M = weightedQuantile(lines, 0.5, "median"), shift = new Float32Array(frames);
        const after = [];
        lines.forEach((L) => {
            let why = null;
            if (o.semis > 0) {
                if (L.median >= M + o.skipAbove) why = "already sung high, left where it was";
                else if (L.p95 + o.semis > o.ceilingMidi) why = "would go too high, left where it was";
            } else {
                if (L.median <= M - o.skipAbove) why = "already sung low, left where it was";
                else if (L.p05 + o.semis < o.floorMidi) why = "would go too low, left where it was";
            }
            const info = { startSec: +L.startSec.toFixed(2), endSec: +L.endSec.toFixed(2), medianBefore: +L.median.toFixed(1), shifted: !why, reason: why };
            if (!why) { for (let k = L.start; k < L.end; k++) shift[k] = o.semis * 100; report.shifted++; } else report.skipped++;
            report.lines.push(info);
            after.push({ median: L.median + (why ? 0 : o.semis), voiced: L.voiced });
        });
        const srt = after.slice().sort((a, b) => a.median - b.median), tot = srt.reduce((t, v) => t + v.voiced, 0); let acc = 0, mA = NaN;
        for (const v of srt) { acc += v.voiced; if (acc >= tot / 2) { mA = v.median; break; } }
        report.medianBefore = M; report.medianAfter = mA;
        if (!report.shifted) return { channels: channels.map((c) => Float32Array.from(c)), report };
        const out = applyShift(channels, mono, sr, track, shift, { force: true });
        return { channels: out, report };
    }

    // ---------------------------------------------------------
    // Where does the beat's pitched body live? (what a producer hears as "where the bass and chords sit")
    // Looks at up to 45 s from the middle of the beat (past the intro) and keeps, for every frequency, the MEDIAN level over time:
    // drums come and go, bass, pads and chords stay, so the median is the sustained harmonic body. That is folded into semitone
    // bins (MIDI 28..84) and read as: where the bass sits, where the middle of the body sits, and how crowded each stretch of the
    // range is (share of the sustained energy), so a vocal's spot can be compared with the room the beat leaves.
    // ---------------------------------------------------------
    const BR_LO = 28, BR_HI = 84;
    function beatRegister(channels, sr, o) {
        o = o || {};
        const mono = mixDown(channels), N = 8192, hopN = N;
        const len = Math.min(mono.length, Math.round((o.maxSec || 45) * sr)), start = Math.max(0, Math.floor((mono.length - len) / 2));
        if (len < N * 8) return null;
        const fft = fftFor(N), win = new Float64Array(N);
        for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
        const kLo = Math.max(2, Math.floor((28 * N) / sr)), kHi = Math.min(N / 2 - 2, Math.ceil((1700 * N) / sr));
        const frames = [], re = new Float64Array(N), im = new Float64Array(N);
        for (let p = start; p + N <= start + len; p += hopN) {
            let e = 0; for (let i = 0; i < N; i++) { const v = mono[p + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
            if (e / N < 1e-9) continue;                                           // silence tells nothing
            fft(re, im);
            const mag = new Float32Array(kHi - kLo + 1);
            for (let k = kLo; k <= kHi; k++) mag[k - kLo] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
            frames.push(mag);
        }
        if (frames.length < 6) return null;
        const nb = kHi - kLo + 1, med = new Float64Array(nb), col = new Float32Array(frames.length);
        for (let b = 0; b < nb; b++) { for (let f = 0; f < frames.length; f++) col[f] = frames[f][b]; const srt = Float32Array.from(col).sort(); med[b] = srt[srt.length >> 1]; }
        const E = new Float64Array(BR_HI - BR_LO + 1);
        for (let b = 0; b < nb; b++) { const hz = ((b + kLo) * sr) / N, m = Math.round(69 + 12 * Math.log2(hz / 440)); if (m >= BR_LO && m <= BR_HI) E[m - BR_LO] += med[b] * med[b]; }
        let tot = 0; for (let i = 0; i < E.length; i++) tot += E[i];
        if (!(tot > 0)) return null;
        const share = Array.from(E, (v) => v / tot);
        const smooth = (i) => (share[Math.max(0, i - 1)] + 2 * share[i] + share[Math.min(share.length - 1, i + 1)]) / 4;
        let bi = 0, bv = -1, meanLow = 0, nl = 0;
        for (let m = 28; m <= 52; m++) { const v = smooth(m - BR_LO); meanLow += v; nl++; if (v > bv) { bv = v; bi = m; } }
        meanLow /= nl;
        // the beat's own gap between its bass and its chords: from the bass peak upward, the first dip in the sustained energy
        // (if there is none, one octave above the bass peak, where its first harmonic ends)
        let valley = bi + 12;
        for (let m = bi + 2; m < Math.min(BR_HI - 2, bi + 24); m++) { const a = smooth(m - 1 - BR_LO), b = smooth(m - BR_LO), c = smooth(m + 1 - BR_LO); if (b <= a && b <= c && b < bv * 0.5) { valley = m; break; } }
        const lo = Math.min(valley + 1, BR_HI - 6);
        const wq = (a, b, f) => { let t = 0; for (let m = a; m <= b; m++) t += share[m - BR_LO]; let acc = 0; for (let m = a; m <= b; m++) { acc += share[m - BR_LO]; if (acc >= t * f) return m; } return b; };
        return {
            bassMidi: bi, bassStrength: meanLow > 0 ? bv / meanLow : 1, bassLo: bi - 3, valleyMidi: valley,
            bodyMidi: wq(lo, BR_HI, 0.5), bodyP25: wq(lo, BR_HI, 0.25), bodyP75: wq(lo, BR_HI, 0.75), topMidi: wq(lo, BR_HI, 0.9),
            share, firstMidi: BR_LO, frames: frames.length, confidence: Math.min(1, frames.length / 40)
        };
    }

    return {
        octaveProfile, octaveRaise, beatRegister,
        NOTE_NAMES, SCALES, harmonize,
        estimateTuning, trackPitch, trackClean, cleanTrack, segmentNotes,
        measure, keyFit, keyListen, planCorrection, smartTargets, bestTransposition, makeDetune, applyShift, applyWarp, buildPlan, process,
        mixDown, scaleMask, nearestNote
    };
}


/* =========================================================
   BROWSER WRAPPER
   Runs the whole job in a Web Worker so the page stays responsive.
   ========================================================= */

function tuneVocal(channelData, sampleRate, options, onProgress) {

    // Copies, so the page's own AudioBuffer is never detached.
    const channels = channelData.map(c => Float32Array.from(c));

    return new Promise((resolve, reject) => {

        function runHere() {
            try {
                const eng = createTuneEngine();
                resolve(options && options.task === "harmony" ? eng.harmonize(channels, sampleRate, options, onProgress) : options && options.task === "keylisten" ? eng.keyListen(channels, sampleRate, options) : eng.process(channels, sampleRate, options, onProgress));
            } catch (err) {
                reject(err);
            }
        }

        let worker, url;

        try {

            const source =
                "const engine = (" + createTuneEngine.toString() + ")();\n" +
                "self.onmessage = function (e) {\n" +
                "  try {\n" +
                "    const task = e.data.options && e.data.options.task === 'harmony' ? 'harmonize' : e.data.options && e.data.options.task === 'keylisten' ? 'keyListen' : 'process';\n" +
                "    const r = engine[task](e.data.channels, e.data.sampleRate, e.data.options,\n" +
                "      function (f, label) { self.postMessage({ progress: f, label: label }); });\n" +
                "    const t = [];\n" +
                "    for (const k in r.audio) r.audio[k].forEach(function (a) { t.push(a.buffer); });\n" +
                "    for (const k in r.contours) t.push(r.contours[k].buffer);\n" +
                "    self.postMessage({ result: r }, t);\n" +
                "  } catch (err) { self.postMessage({ error: String(err && err.stack || err) }); }\n" +
                "};";

            url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
            worker = new Worker(url);

            worker.onmessage = (event) => {
                const d = event.data;
                if (d.progress !== undefined) {
                    if (onProgress) onProgress(d.progress, d.label);
                    return;
                }
                URL.revokeObjectURL(url);
                worker.terminate();
                if (d.error) reject(new Error(d.error)); else resolve(d.result);
            };

            worker.onerror = (event) => {
                URL.revokeObjectURL(url);
                worker.terminate();
                reject(new Error(event.message || "Pitch correction worker failed."));
            };

            worker.postMessage({ channels, sampleRate, options });

        } catch (error) {
            runHere();
        }
    });
}

// Beat tuning is cheap enough to run on the main thread.
function estimateBeatTuning(audioBuffer) {
    const channels = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) channels.push(audioBuffer.getChannelData(c));
    const engine = createTuneEngine();
    return engine.estimateTuning(engine.mixDown(channels), audioBuffer.sampleRate);
}

if (typeof window !== "undefined") {
    window.VLTune = {
        tuneVocal,
        harmonizeVocal: (channels, sr, options, onProgress) => tuneVocal(channels, sr, Object.assign({}, options, { task: "harmony" }), onProgress),
        keyListen: (channels, sr, options) => tuneVocal(channels, sr, Object.assign({}, options, { task: "keylisten" })),      // v2.33.0: listen to a finished voice against a key
        estimateBeatTuning,
        noteNames: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    };
}
