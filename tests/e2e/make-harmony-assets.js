// Writes a small "song" for the Studio harmony tests: a beat in A minor, a baritone lead, a harmony a diatonic third above the lead
// sung like a SECOND singer (a little late, its own vibrato, a little off), and a short adlib. Every file is as long as the beat,
// so they all drop in at 0:00.   node make-harmony-assets.js <outdir>
// Writes beat.wav, lead.wav, harm.wav, adlib.wav, truth.json ({ leadNotes, harmNotes, adlibNotes } in MIDI, seconds).
"use strict";
const fs = require("fs"), path = require("path"), S = require("../synth-voice"), B = require("../synth-beat");
function wav(ch, sr) { const n = ch[0].length, nc = ch.length, buf = Buffer.alloc(44 + n * nc * 2); buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * nc * 2, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(nc, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * nc * 2, 28); buf.writeUInt16LE(nc * 2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * nc * 2, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(ch[c][i] * 32767))), 44 + (i * nc + c) * 2); return buf; }
const out = process.argv[2] || "/tmp/e2e_harm"; fs.mkdirSync(out, { recursive: true });
const bpm = 96, bars = 16, beat = B.render({ bpm, pattern: "rnb", prog: "minor4", bars, seed: 5, tonic: 57 });
const total = beat.channels[0].length / beat.sr;
// A natural minor, as semitones above A
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const noteOf = (deg) => { const oct = Math.floor(deg / 7), k = ((deg % 7) + 7) % 7; return 45 + MINOR[k] + 12 * oct; };      // degree 0 = A2 (MIDI 45)
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r = rng(21), notes = [];
// the lead: held notes of A minor between A2 and A3, a rest or two, from bar 2 to bar 14
const barSec = 4 * 60 / bpm; let t = 2 * barSec + 0.05;
while (t < 14 * barSec) { const deg = Math.floor(r() * 8) - 0, dur = 0.55 + r() * 0.7; notes.push({ t0: t, dur, deg, midi: noteOf(deg) }); t += dur + 0.06 + (r() < 0.2 ? 0.45 : 0); }
const sr = 44100;
function plan(list, o) {
  return list.map((n, i) => {
    const vr = o.vr + (i % 3) * 0.2, vd = o.vd, ph = o.ph + i * 1.3, off = o.late, m0 = n.midi + (o.cents ? (rng(i * 7 + 3)() - 0.5) * 2 * o.cents / 100 : 0);
    return { t0: n.t0 + off, dur: n.dur, vowel: (i * 2 + o.vowel) % 5, hz: (tt) => S.midiHz(m0 + vd * Math.sin(2 * Math.PI * vr * tt + ph) * (tt > 0.12 ? 1 : 0.3)) };
  });
}
const lead = notes.map((n) => ({ t0: n.t0, dur: n.dur, midi: n.midi, deg: n.deg }));
const harm = notes.map((n) => ({ t0: n.t0 + 0.03, dur: n.dur - 0.02, midi: noteOf(n.deg + 2), deg: n.deg + 2 }));     // a diatonic THIRD above, in the key
// adlibs: a few short phrases at the ends of lines, a fifth above the lead's register
const adl = [], lastEnds = notes.filter((_, i) => i % 5 === 4).slice(0, 4);
lastEnds.forEach((n, i) => adl.push({ t0: n.t0 + n.dur + 0.25, dur: 0.38, midi: noteOf(n.deg + 4), deg: n.deg + 4 }));
function track(list, o, seed) {
  const v = S.render(plan(list, o), { tract: 1, sibHz: 5400, seed, noise: 0.0005 });
  const x = new Float32Array(Math.ceil(total * sr)); x.set(v.x.subarray(0, Math.min(v.x.length, x.length))); return x;
}
const L = track(lead, { vr: 5.4, vd: 0.28, ph: 0, late: 0, vowel: 0 }, 3);
const H = track(harm, { vr: 4.9, vd: 0.42, ph: 2.1, late: 0, vowel: 2, cents: 14 }, 5);
const A = track(adl, { vr: 5.8, vd: 0.2, ph: 0.7, late: 0, vowel: 4 }, 9);
fs.writeFileSync(path.join(out, "beat.wav"), wav(beat.channels, beat.sr));
fs.writeFileSync(path.join(out, "lead.wav"), wav([L], sr)); fs.writeFileSync(path.join(out, "harm.wav"), wav([H], sr)); fs.writeFileSync(path.join(out, "adlib.wav"), wav([A], sr));
fs.writeFileSync(path.join(out, "truth.json"), JSON.stringify({ lead, harm, adl, bar: beat.bar }));
console.log(JSON.stringify({ out, notes: notes.length, adlibs: adl.length, seconds: +total.toFixed(1) }));
