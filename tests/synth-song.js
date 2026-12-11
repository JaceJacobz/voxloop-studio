"use strict";
// A small synthetic song for the backing-vocal tests (v2.40.0): an A-minor beat at 96 BPM, a baritone LEAD sung a little off the notes and
// a little off the grid, a HARMONY a diatonic third above it (sung "like a second singer": its own pitch slips, its own vibrato, a bit late)
// and one ADLIB phrase. Everything is made from numbers, so a test knows the truth: which note every moment of each voice is meant to be.
//   const song = require("./synth-song").make({ seed: 5 });   -> { sr, dur, bpm, beat, lead, harm, adlib, truth }
//   require("./synth-song").writeWav(path, samples, sr)
// SYNTHETIC audio: it checks the wiring and the arithmetic, not how any singer sounds.
const fs = require("fs");

const SR = 44100, TAU = Math.PI * 2;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const A_MINOR = [0, 2, 3, 5, 7, 8, 10];            // semitones above A
const inKey = (m) => A_MINOR.indexOf(((m - 57) % 12 + 12) % 12) >= 0;
// the diatonic third above (3 or 4 semitones, whichever stays in A minor)
const thirdAbove = (m) => (inKey(m + 3) ? m + 3 : m + 4);

// one sung note: a harmonic voice with vibrato, a short slide in from below and a soft attack/release
function note(out, t0, dur, midi, o) {
    const n0 = Math.round(t0 * SR), n = Math.round(dur * SR);
    let ph = o.phase || 0;
    for (let i = 0; i < n; i++) {
        const t = i / SR, k = n0 + i; if (k >= out.length) break;
        const vibIn = Math.min(1, Math.max(0, (t - 0.12) / 0.25));
        const cents = o.errCents + o.vibCents * vibIn * Math.sin(TAU * o.vibHz * t + o.vibPhase) - (t < 0.07 ? 70 * (1 - t / 0.07) : 0);
        const f = hz(midi) * Math.pow(2, cents / 1200);
        ph += TAU * f / SR;
        let s = 0; for (let h = 1; h <= 14; h++) s += Math.sin(h * ph) / (h * 1.25);
        const env = Math.min(1, t / 0.03) * Math.min(1, (dur - t) / 0.06);
        out[k] += o.amp * env * s;
    }
}

function make(opts) {
    opts = opts || {}; const R = rng(opts.seed || 5);
    const bpm = 96, beatSec = 60 / bpm, step = beatSec / 4;
    const bars = opts.bars || 10, dur = bars * 4 * beatSec + 1.5, N = Math.round(dur * SR);
    const lead = new Float32Array(N), harm = new Float32Array(N), adlib = new Float32Array(N), beat = new Float32Array(N);
    const truth = { lead: [], harm: [], adlib: [], onsetsLead: [], bpm, step };

    // a melody in A minor for a baritone (A2 to G3); phrases of 4-6 notes with a pause between phrases
    const melody = [[45, 48, 50, 52, 50], [48, 50, 52, 53, 52, 50], [55, 53, 52, 50, 48], [50, 52, 53, 55, 53, 52], [48, 50, 48, 45, 47], [52, 53, 55, 57, 55, 53], [50, 48, 47, 45, 48], [52, 50, 48, 50, 45]];
    let g = 6;                                                  // start at the 7th 16th note of the song
    for (let p = 0; p < melody.length; p++) {
        const ph = melody[p];
        for (let j = 0; j < ph.length; j++) {
            const len = (j === ph.length - 1 ? 5 : 3 + (j % 2)) * step;                    // grid lengths of 3-5 sixteenths
            const onsetDev = (R() < 0.7 ? 1 : 0) * (R() * 2 - 1) * 0.034;                    // up to ~34 ms off the grid (most notes)
            const t0 = g * step + onsetDev;
            if (t0 + len > dur - 0.2) break;
            const errL = (R() * 2 - 1) * 28, errH = (R() * 2 - 1) * 24;                       // each singer's own slip, in cents
            note(lead, t0, len - 0.04, ph[j], { amp: 0.28, errCents: errL, vibCents: 12, vibHz: 5.1 + R() * 0.6, vibPhase: R() * TAU });
            truth.lead.push({ t0, t1: t0 + len - 0.04, midi: ph[j], errCents: errL });
            truth.onsetsLead.push(t0);
            const hm = thirdAbove(ph[j]), lag = 0.025 + R() * 0.012;                          // the second singer comes in a little late
            note(harm, t0 + lag, len - 0.04, hm, { amp: 0.2, errCents: errH, vibCents: 16, vibHz: 4.6 + R() * 0.6, vibPhase: R() * TAU });
            truth.harm.push({ t0: t0 + lag, t1: t0 + lag + len - 0.04, midi: hm, errCents: errH, lag });
            g += Math.round(len / step) + 1;
        }
        g += 6;                                                                              // the pause between phrases
    }
    // one adlib phrase near the end (two short sung syllables)
    const aT = Math.max(dur - 4.2, 1);
    note(adlib, aT, 0.45, 57, { amp: 0.18, errCents: 14, vibCents: 8, vibHz: 5, vibPhase: 1 });
    note(adlib, aT + 0.55, 0.7, 60, { amp: 0.18, errCents: -12, vibCents: 8, vibHz: 5, vibPhase: 2 });
    truth.adlib.push({ t0: aT, t1: aT + 0.45, midi: 57 }, { t0: aT + 0.55, t1: aT + 1.25, midi: 60 });

    // the beat: kick on every beat, hat on every 8th, a snare on 2 and 4, and an A-minor pad
    const noise = rng(99);
    for (let b = 0; b * beatSec < dur - 0.3; b++) {
        const t = b * beatSec, n0 = Math.round(t * SR);
        for (let i = 0; i < 0.22 * SR && n0 + i < N; i++) { const tt = i / SR; beat[n0 + i] += 0.5 * Math.sin(TAU * (48 + 90 * Math.exp(-tt * 28)) * tt) * Math.exp(-tt * 12); }
        if (b % 2 === 1) for (let i = 0; i < 0.12 * SR && n0 + i < N; i++) { const tt = i / SR; beat[n0 + i] += 0.22 * (noise() * 2 - 1) * Math.exp(-tt * 30); }
        for (let h = 0; h < 2; h++) { const n1 = Math.round((t + h * beatSec / 2) * SR); for (let i = 0; i < 0.03 * SR && n1 + i < N; i++) beat[n1 + i] += 0.08 * (noise() * 2 - 1) * Math.exp(-i / SR * 120); }
    }
    for (const m of [57, 60, 64]) { const f = hz(m - 12); for (let i = 0; i < N; i++) beat[i] += 0.035 * Math.sin(TAU * f * i / SR); }
    return { sr: SR, dur, bpm, beat, lead, harm, adlib, truth };
}

function writeWav(path, x, sr) {
    const n = x.length, buf = Buffer.alloc(44 + n * 2);
    buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
    buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
    fs.writeFileSync(path, buf);
}

module.exports = { make, writeWav, hz, SR, inKey, thirdAbove, A_MINOR };
