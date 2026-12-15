"use strict";
// A small multi-section "beat" generator with a KNOWN key, for measuring the key detector (tests/keyhard.test.js).
// It is built to be hard in the ways real beats are: percussive hits, a gliding 808 bass, pads and plucks with harmonics, a recording that is
// a little flat or sharp, and sections that do not all start in the same chords (an intro on other chords, a key change in the body).
// No dependencies; deterministic for a given seed. Pure JS.
//
// render({ bpm, sr, tuneCents, seed, sections: [{ bars, tonic (MIDI), prog: [[semitonesAboveTonic, isMinorChord], ...], barsPerChord, bass, pad, pluck, drums }] })
//   returns { x (Float32Array mono), sr, truth: [{ start, end, tonicPc, scale }] }
const PROGS = {
  minor4: [[0, 1], [8, 0], [3, 0], [10, 0]],          // i VI III VII
  minor4b: [[0, 1], [5, 1], [10, 0], [3, 0]],         // i iv VII III
  minor3: [[0, 1], [8, 0], [10, 0]],                  // i VI VII
  minorV: [[0, 1], [3, 0], [8, 0], [7, 0]],           // i III VI V (harmonic-minor flavoured dominant)
  major4: [[0, 0], [7, 0], [9, 1], [5, 0]],           // I V vi IV
  major4b: [[0, 0], [9, 1], [5, 0], [7, 0]],          // I vi IV V
  major3: [[0, 0], [5, 0], [7, 0]],                   // I IV V
  rnbMinor: [[0, 1], [5, 1], [7, 1], [0, 1]]          // i iv v i (all-minor chords)
};
const rng = (s) => { let a = (s >>> 0) || 1; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; };
const hz = (m, cents) => 440 * Math.pow(2, (m - 69) / 12 + (cents || 0) / 1200);

function render(o) {
  const sr = o.sr || 44100, bpm = o.bpm || 100, beat = 60 / bpm, bar = 4 * beat, r = rng(o.seed || 1), cents = o.tuneCents || 0;
  const secs = o.sections, totalBars = secs.reduce((s, x) => s + x.bars, 0), N = Math.ceil((totalBars * bar + 1) * sr), x = new Float32Array(N);
  const truth = []; let t = 0;
  const add = (t0, dur, f) => { const i0 = Math.max(0, Math.round(t0 * sr)), i1 = Math.min(N, Math.round((t0 + dur) * sr)); for (let i = i0; i < i1; i++) x[i] += f((i - i0) / sr, i); };
  for (const sec of secs) {
    const prog = typeof sec.prog === "string" ? PROGS[sec.prog] : sec.prog, per = sec.barsPerChord || 1, scale = sec.scale || (prog[0][1] ? "minor" : "major");
    truth.push({ start: t, end: t + sec.bars * bar, tonicPc: ((sec.tonic % 12) + 12) % 12, scale });
    let prevBass = null;
    for (let b = 0; b < sec.bars; b++) {
      const t0 = t + b * bar, ch = prog[Math.floor(b / per) % prog.length], root = sec.tonic + ch[0], third = root + (ch[1] ? 3 : 4), fifth = root + 7;
      if (sec.pad !== false) {                                                      // pad: three notes, rich, slow attack
        for (const m of [root + 12, third + 12, fifth + 12, root + 24]) {
          const f0 = hz(m, cents), g = 0.05;
          add(t0, bar, (tt) => { const env = Math.min(1, tt / 0.25) * Math.min(1, (bar - tt) / 0.15); let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f0 * h * tt + h) / (h * h * 0.6 + 0.4); return g * env * s; });
        }
      }
      if (sec.bass !== false) {                                                     // 808-style bass: glides from the last note, long tail, plus a second hit
        const bm = root - 12 - (root - 12 >= 45 ? 12 : 0), f1 = hz(bm, cents), f0 = prevBass == null ? f1 : prevBass;
        for (const [off, len, gl] of [[0, beat * 2.6, 0.09], [beat * 2.5, beat * 1.2, 0.04]]) {
          let ph = 0;
          add(t0 + off, len, (tt) => { const f = tt < gl ? f0 + (f1 - f0) * (tt / gl) : f1; ph += 2 * Math.PI * f / sr; const env = Math.min(1, tt / 0.004) * Math.exp(-tt * 1.4); return 0.34 * env * (Math.sin(ph) + 0.25 * Math.sin(2 * ph)); });
        }
        prevBass = f1;
      }
      if (sec.pluck !== false) {                                                    // plucked arpeggio of chord tones, eighth notes
        const arp = [root + 12, third + 12, fifth + 12, third + 24, fifth + 12, third + 12, root + 24, fifth + 12];
        for (let k = 0; k < 8; k++) {
          const f0 = hz(arp[k], cents);
          add(t0 + k * beat / 2, beat * 0.45, (tt) => { const env = Math.exp(-tt * 9) * Math.min(1, tt / 0.003); let s = 0; for (let h = 1; h <= 8; h++) s += Math.sin(2 * Math.PI * f0 * h * tt) / h; return 0.07 * env * s; });
        }
      }
      if (sec.drums !== false) {                                                    // kick on 1 and 3-and, snare on 2 and 4, hats on eighths
        for (const kb of [0, 2.5]) add(t0 + kb * beat, 0.3, (tt) => { const f = 45 + 85 * Math.exp(-tt * 28); return 0.5 * Math.exp(-tt * 9) * Math.sin(2 * Math.PI * f * tt); });
        for (const sb of [1, 3]) add(t0 + sb * beat, 0.25, (tt) => Math.exp(-tt * 16) * (0.28 * (r() * 2 - 1) + 0.25 * Math.sin(2 * Math.PI * 190 * tt)));
        for (let k = 0; k < 8; k++) { let lp = 0; add(t0 + k * beat / 2, 0.06, (tt) => { const n = r() * 2 - 1; const hp = n - lp; lp += 0.5 * (n - lp); return 0.12 * Math.exp(-tt * 70) * hp; }); }
      }
    }
    t += sec.bars * bar;
  }
  let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(x[i])); const gn = 0.8 / (pk || 1); for (let i = 0; i < N; i++) x[i] *= gn;
  return { x, sr, truth, bpm, bar };
}

module.exports = { render, PROGS, hz };
