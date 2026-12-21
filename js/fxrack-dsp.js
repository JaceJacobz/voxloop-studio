/**
 * Voxloop Studio — FX Rack: plugin library (DSP only, no UI)
 *
 * Every plugin is:  { id, name, cat, blurb, easy:[param keys], params:[...], presets:{...}, process(channels, sr, p, env) }
 * process() takes plain Float32Array channels and returns (a Promise of) { channels } — possibly LONGER than the
 * input (reverb / echo tails). The rack decides how to place the tail.
 *
 * These are Voxloop's own tools that do the same JOB as well-known plugins (tuner, EQ, compressor, reverb,
 * stereo imager, auto-pan ...). They are not copies of any brand's plugin.
 */
(function (root) {
    "use strict";

    const TAU = Math.PI * 2;
    const dbLin = (d) => Math.pow(10, d / 20);
    const linDb = (l) => 20 * Math.log10(Math.max(l, 1e-9));
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

    function mulberry(seed) {
        let a = seed >>> 0;
        return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }

    const copy = (ch) => ch.map((c) => Float32Array.from(c));
    const stereo = (ch) => (ch.length >= 2 ? [ch[0], ch[1]] : [ch[0], Float32Array.from(ch[0])]);
    function padTo(ch, n) { return ch.map((c) => { if (c.length >= n) return c; const o = new Float32Array(n); o.set(c); return o; }); }
    function mono(ch) {
        if (ch.length === 1) return ch[0];
        const o = new Float32Array(ch[0].length);
        for (const c of ch) for (let i = 0; i < o.length; i++) o[i] += c[i] / ch.length;
        return o;
    }
    function rms(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); }
    function peak(ch) { let p = 0; for (const c of ch) for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > p) p = v; } return p; }

    // ---------- tiny RBJ biquad (used in places where native nodes are awkward) ----------
    function bqCoef(type, f, sr, q, gDb) {
        f = clamp(f, 10, sr * 0.49); q = q || 0.7071;
        const w = TAU * f / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), A = Math.pow(10, (gDb || 0) / 40);
        let b0, b1, b2, a0, a1, a2;
        if (type === "lp") { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
        else if (type === "hp") { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
        else if (type === "notch") { b0 = 1; b1 = -2 * cs; b2 = 1; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
        else if (type === "bp") { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
        else if (type === "peak") { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
        else { // high shelf
            const sq = 2 * Math.sqrt(A) * al;
            b0 = A * ((A + 1) + (A - 1) * cs + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - sq);
            a0 = (A + 1) - (A - 1) * cs + sq; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - sq;
        }
        return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
    }
    function bqRun(x, c) {
        const y = new Float32Array(x.length);
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < x.length; i++) {
            const v = x[i], o = c[0] * v + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
            x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
        }
        return y;
    }

    // Put a processed piece back into a take (v2.26.2: bake() used to do this one sample at a time, with a weight worked out for every sample,
    // which froze the screen for about a second on a 4-minute take). Samples of the piece replace the take's inside the segment (the middle is
    // one block copy), crossfade over `fade` samples at a cut that has audio next to it, and add on past the segment (a reverb tail).
    // rc: the take's channel (already holds the old audio), oc: the processed piece, s0: where it starts in the take, segLen: how much of the
    // take it replaces, outLen: how long the piece is, n0: the take's old length, fade: crossfade length in samples.
    function mixInto(rc, oc, s0, segLen, outLen, n0, fade) {
        const startFade = s0 > 0, endFade = s0 + segLen < n0;
        const mid0 = Math.min(startFade ? Math.min(fade, segLen) : 0, outLen);
        let mid1 = endFade ? Math.max(mid0, segLen - fade + 1) : segLen;
        mid1 = Math.max(mid0, Math.min(mid1, segLen, outLen));
        const one = (i) => {
            const idx = s0 + i;
            if (i < segLen) {
                let w = 1;
                if (startFade && i < fade) w = i / fade;
                else if (i > segLen - fade && endFade) w = (segLen - i) / fade;
                rc[idx] = rc[idx] * (1 - w) + oc[i] * w;
            } else rc[idx] += oc[i];
        };
        for (let i = 0; i < mid0; i++) one(i);
        if (mid1 > mid0) rc.set(oc.subarray(mid0, mid1), s0 + mid0);
        for (let i = mid1; i < outLen; i++) one(i);
    }

    // ---------- run native Web Audio nodes offline ----------
    async function runOffline(channels, sr, tailSec, outCh, build) {
        const n0 = channels[0].length, n = n0 + Math.max(0, Math.round(tailSec * sr));
        const ctx = new OfflineAudioContext(outCh, n, sr);
        const buf = ctx.createBuffer(channels.length, n0, sr);
        channels.forEach((c, i) => buf.copyToChannel(c, i));
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const out = build(ctx, src, buf);
        out.connect(ctx.destination);
        src.start(0);
        const r = await ctx.startRendering();
        const res = [];
        for (let c = 0; c < outCh; c++) res.push(Float32Array.from(r.getChannelData(c)));
        return res;
    }

    // =====================================================================
    // PITCH WORKER (runs the existing tune engine from pitchcorrect.js off the main thread)
    // =====================================================================
    function createTasks(engine) {
        const clampL = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
        return {
            // a.track = { midi, hop }: the pitch track of this very audio from an earlier "analyze". Reading the pitch off the audio is the slow
            // part, and it comes out the same every time, so a second look (another key, the note planner) reuses it instead of redoing it (v2.26.2).
            analyze(a) {
                const track = a.track ? { sampleRate: a.sr, hop: a.track.hop, midi: a.track.midi } : engine.trackClean(a.mono, a.sr);
                const notes = engine.segmentNotes(track.midi);
                let stats = null;
                try { stats = engine.measure(track, { rootPc: a.rootPc || 0, scale: a.scale || "major", refCents: a.refCents || 0 }); } catch (e) { stats = null; }
                let keyFit = null;
                try { keyFit = engine.estimateTuning ? null : null; } catch (e) { keyFit = null; }
                return { hop: track.hop, sr: a.sr, midi: track.midi, notes, stats, keyFit };
            },
            tune(a) {
                const r = engine.process(a.channels, a.sr, a.options, function () { });
                return { channels: r.audio.tuned, stats: r.stats, corrected: r.corrected, notes: r.notes, keyFit: r.keyFit || null, transpose: r.transposeTotal != null ? r.transposeTotal : (r.transposeAuto || 0) };
            },
            edit(a) {
                const mono = engine.mixDown(a.channels);
                const track = engine.trackClean(mono, a.sr);
                const notes = engine.segmentNotes(track.midi);
                const frames = track.midi.length;
                const shift = new Float32Array(frames);
                const vf = a.variation == null ? 1 : a.variation;
                // A move belongs to the note that starts on its frame. When the audio reaching the editor is not exactly the audio the notes
                // were read from (VL Clean runs first in an Autopilot chain, a part was cut out of a take), the same note can start a frame or
                // two away: a note then takes the nearest move that no other note has claimed, within 3 frames (v2.26.0).
                const hand = a.moves || {}, keys = Object.keys(hand).map(Number), claimed = {}, moveOf = new Array(notes.length).fill(null);
                notes.forEach((nt, i) => { if (hand[nt.start] !== undefined) { moveOf[i] = hand[nt.start]; claimed[nt.start] = 1; } });
                notes.forEach((nt, i) => {
                    if (moveOf[i] !== null) return;
                    let best = null, bd = 4;
                    for (const k of keys) { if (claimed[k]) continue; const d = Math.abs(k - nt.start); if (d < bd) { bd = d; best = k; } }
                    if (best !== null) { claimed[best] = 1; moveOf[i] = hand[best]; } else moveOf[i] = 0;
                });
                for (let ni = 0; ni < notes.length; ni++) {
                    const nt = notes[ni];
                    const move = moveOf[ni] || 0;     // semitones
                    const target = nt.center + move;
                    for (let k = nt.start; k < nt.end && k < frames; k++) {
                        const m = track.midi[k];
                        if (isNaN(m)) continue;
                        const newM = target + (m - nt.center) * vf;
                        shift[k] = (newM - m) * 100;
                    }
                }
                // soften the steps between notes (about 25 ms)
                const sm = new Float32Array(frames);
                for (let k = 0; k < frames; k++) {
                    let s = 0, c = 0;
                    for (let j = -2; j <= 2; j++) { const i = k + j; if (i >= 0 && i < frames) { s += shift[i]; c++; } }
                    sm[k] = isNaN(track.midi[k]) ? 0 : s / c;
                }
                const out = engine.applyShift(a.channels, mono, a.sr, track, sm, { force: false });
                return { channels: out };
            },
            // Where should every note sit? (v2.26.0) This is the producer's look at the Pitch editor's graph: read the notes, compare them
            // with the beat's key, and write down a move for each note that is really in the wrong place. The Pitch editor then makes the
            // moves, and the tuner only has the small leftovers to fix.
            //   1. A vocal sung in another key is moved ONCE as a whole (the engine's own rule: it needs clear evidence), so the melody keeps its shape.
            //   2. Each note then goes to its best scale note, chosen over the whole phrase so the singer's own intervals survive.
            //   3. Notes within `leaveCents` of their target are left for the tuner; very short notes and rapped or whispered stretches are left alone;
            //      a lone note far from its neighbours is taken as a tracking slip or a deliberate jump and left too.
            //   4. A harmony (a.lead = the lead's final notes in this clip's time) must also make a pleasant interval with the lead: a
            //      note that lands a second, a tritone or a seventh from the lead moves to the nearest scale note that does not.
            // Returns moves keyed by the note's first frame (exactly what the Pitch editor's own blobs use), the notes with where they go, and
            // how in tune the singing is before and after, so the tuner's setting can be chosen from what is really left.
            planNotes(a) {
                const track = a.track ? { sampleRate: a.sr, hop: a.track.hop, midi: a.track.midi } : engine.trackClean(a.mono, a.sr), hopSec = track.hop / a.sr, midi = track.midi;
                const notes = engine.segmentNotes(midi);
                const base = { rootPc: a.rootPc || 0, scale: a.scale || "major", alsoAllow: a.alsoAllow, refCents: a.refCents || 0, zones: a.zones, manualSemitones: 0 };
                const mask = engine.scaleMask(base.rootPc, base.scale, base.alsoAllow), ref = base.refCents / 100;
                const skip = a.skip || [];
                const skipped = (nt) => { const t0 = nt.start * hopSec, t1 = nt.end * hopSec; return skip.some((z) => Math.min(t1, z.end) - Math.max(t0, z.start) > 0.5 * (t1 - t0)); };
                const use = notes.filter((nt) => !skipped(nt));
                const med = (v) => { if (!v.length) return NaN; const s = v.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
                const dist = (m) => Math.abs((m - ref) - engine.nearestNote(m - ref, base.rootPc, mask, false)) * 100;
                const stats = (moveOf) => {
                    const d = []; let k0 = 0;
                    for (const nt of notes) { if (skipped(nt)) continue; const mv = moveOf.get(nt) || 0; for (let k = nt.start; k < nt.end && k < midi.length; k++) if (!isNaN(midi[k])) d.push(dist(midi[k] + mv)); k0++; }
                    const within = (c) => (d.length ? 100 * d.filter((x) => x <= c).length / d.length : 0);
                    return { voicedFrames: d.length, within10Pct: within(10), within25Pct: within(25), medianCents: d.length ? med(d) : 0 };
                };
                const before = stats(new Map());
                if (use.length < (a.transpose != null ? 1 : 2)) return { moves: {}, notes: [], shift: 0, shiftInfo: null, hop: track.hop, sr: a.sr, drawn: 0, total: use.length, before, after: before, kept: 0, fixedIntervals: 0 };

                // 1. one whole-vocal move, only on clear evidence
                let shift = 0, shiftInfo = null;
                if (a.transpose != null) shift = a.transpose;
                else if (a.allowShift !== false) {
                    // The engine's own rule asks for one clear winner. A melody that uses only a few notes can fit the key after two different
                    // moves (say +1 and -4); a producer then picks the one that puts the melody's home note on the beat's own tonic. That is the
                    // Krumhansl key profile of the beat's mode against the pitch classes that were sung, with the last note counted extra.
                    const long = use.filter((nt) => nt.end - nt.start >= 6);
                    if (long.length >= 6) {
                        const fit = (sft) => { let num = 0, den = 0; for (const nt of long) { const m = nt.center - ref + sft, d = Math.abs(m - engine.nearestNote(m, base.rootPc, mask, false)) * 100, w = nt.end - nt.start; num += w * Math.exp(-Math.pow(d / 55, 2)); den += w; } return num / den; };
                        const KP = String(base.scale).toLowerCase() === "minor" ? [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] : [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
                        const pcw = new Array(12).fill(0); let tot = 0;
                        long.forEach((nt, i) => { const w = (nt.end - nt.start) * (i === long.length - 1 ? 2.5 : 1), pc = ((Math.round(nt.center - ref) % 12) + 12) % 12; pcw[pc] += w; tot += w; });
                        const home = (sft) => { let v = 0; for (let pc = 0; pc < 12; pc++) v += pcw[pc] * KP[((pc + sft - base.rootPc) % 12 + 12) % 12]; return v / (tot || 1); };
                        const fits = {}; let bestF = -1;
                        for (let sft = -6; sft <= 6; sft++) { fits[sft] = fit(sft); if (fits[sft] > bestF) bestF = fits[sft]; }
                        const before0 = fits[0];
                        if (bestF >= 0.8 && bestF - before0 >= 0.15) {
                            let pick = null;
                            for (let sft = -6; sft <= 6; sft++) {
                                if (fits[sft] < bestF - 0.04) continue;
                                if (sft === 6 && fits[-6] >= bestF - 0.04) continue;          // +6 and -6 are the same notes: one of them is enough
                                const sc = home(sft);
                                if (!pick || sc > pick.sc + 1e-9 || (Math.abs(sc - pick.sc) <= 1e-9 && Math.abs(sft) < Math.abs(pick.s))) pick = { s: sft, sc };
                            }
                            if (pick && pick.s !== 0) { shift = pick.s; shiftInfo = { s: shift, before: before0, after: fits[shift], home: pick.sc }; }
                        }
                    }
                }

                // 2. the best scale note for each note, over the whole phrase
                const tg = engine.smartTargets(use, hopSec, Object.assign({}, base, { transposeTotal: shift }));
                const minFrames = Math.max(2, Math.round(0.07 / hopSec)), leave = (a.leaveCents != null ? a.leaveCents : 22) / 100;
                const items = use.map((nt, i) => ({ nt, i, t0: nt.start * hopSec, t1: nt.end * hopSec, from: nt.center, to: tg.targets[i], drawn: false, why: "" }));

                // 4. a harmony has to fit the lead
                let fixedIntervals = 0;
                const lead = (a.lead || []).slice().sort((x, y) => x.t0 - y.t0);
                if (lead.length) {
                    const leadAt = (t0, t1) => { let acc = [], tot = 0; for (const L of lead) { const o = Math.min(t1, L.t1) - Math.max(t0, L.t0); if (o > 0.04) { acc.push([L.midi, o]); tot += o; } } if (!acc.length) return NaN; acc.sort((x, y) => x[0] - y[0]); let c = 0; for (const v of acc) { c += v[1]; if (c >= tot / 2) return v[0]; } return acc[acc.length - 1][0]; };
                    const ok = [3, 4, 5, 7, 8, 9], soft = [2, 10];
                    const mod12 = (v) => ((Math.round(v) % 12) + 12) % 12;
                    items.forEach((it) => {
                        const L = leadAt(it.t0, it.t1); if (isNaN(L)) return;
                        const m = mod12(it.to - L), want = it.nt.center + shift;
                        const bad = m === 1 || m === 6 || m === 11 || (soft.indexOf(m) >= 0 && Math.abs(want - it.to) > 0.25);
                        if (!bad) return;
                        let best = null;
                        for (let t = Math.round(it.to - ref) - 4; t <= Math.round(it.to - ref) + 4; t++) {      // t: whole semitones in the beat's own tuning
                            if (!mask[((t % 12) + 12) % 12]) continue;
                            if (ok.indexOf(mod12(t + ref - L)) < 0) continue;
                            const d = Math.abs(t + ref - want); if (!best || d < best.d) best = { t: t + ref, d };
                        }
                        if (best) { it.to = best.t; it.why = "interval with the lead fixed"; fixedIntervals++; }
                    });
                }

                // 3. which moves are worth drawing
                const moves = {}, mv = new Map(); let drawn = 0, kept = 0;
                items.forEach((it) => {
                    const nt = it.nt, dur = nt.end - nt.start, move = it.to - nt.center;
                    const near = items.filter((o) => o !== it && Math.abs(o.t0 - it.t0) < 1.5).map((o) => o.from);
                    if (dur < minFrames) { it.why = it.why || "too short: left to the tuner"; kept++; return; }
                    if (near.length >= 3 && Math.abs(it.from - med(near)) >= 9 && dur * hopSec < 0.3) { it.why = "a lone note far from its neighbours: left as sung"; kept++; return; }
                    if (shift === 0 && !it.why && Math.abs(move) < leave) { it.why = "already close: left to the tuner"; kept++; return; }
                    if (Math.abs(move) < 0.005) { kept++; return; }
                    it.drawn = true; it.move = move; moves[nt.start] = Math.round(move * 1000) / 1000; mv.set(nt, move); drawn++;
                });
                const after = stats(mv);
                return {
                    moves, shift, shiftInfo: shiftInfo && { s: shiftInfo.s, before: shiftInfo.before, after: shiftInfo.after },
                    notes: items.map((it) => ({ t0: it.t0, t1: it.t1, from: it.from, to: it.to, drawn: it.drawn, why: it.why })),
                    hop: track.hop, sr: a.sr, drawn, kept, total: items.length, before, after, fixedIntervals, biasCents: tg.biasCents
                };
            },
            harmonize(a) {
                const r = engine.harmonize(a.channels, a.sr, a.options, function () { });
                return { channels: r.audio.harmony };
            },
            shiftConst(a) {
                const mono = engine.mixDown(a.channels);
                const track = engine.trackClean(mono, a.sr);
                const shift = new Float32Array(track.midi.length).fill(a.cents);
                const out = engine.applyShift(a.channels, mono, a.sr, track, shift, { force: true });
                return { channels: out };
            },
            beatRegister(a) { return engine.beatRegister(a.channels, a.sr, a.options || {}); },
            octaveProfile(a) { return engine.octaveProfile(a.channels, a.sr, a.options || {}); },
            octaveRaise(a) { const r = engine.octaveRaise(a.channels, a.sr, a.options || {}); return { channels: r.channels, report: r.report }; }
        };
    }

    // ---- Who may run now (v2.26.2). Every task gets its own short-lived worker, as before, but at most a few run at once, and the
    // audio they hold at the same time is capped: a 4-minute take is about 48 MB per copy, and a phone has little memory to spare.
    // The first in the queue goes first; a task that is bigger than the whole allowance still runs, alone. A task can be cancelled
    // while it waits or while it runs (its worker is simply stopped), and then it rejects with an error whose .cancelled is true.
    const sched = { running: 0, bytes: 0, queue: [], peak: 0, started: 0 };
    function maxWorkers() {
        const o = root.VL_TASK_CONCURRENCY; if (o > 0) return Math.floor(o);                              // a test or a power user can set this
        const hc = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2;
        return hc <= 2 ? 1 : Math.min(3, hc - 1);                                                        // leave a core for the screen
    }
    function byteBudget() {
        const o = root.VL_TASK_BYTES; if (o > 0) return o;
        const dm = (typeof navigator !== "undefined" && navigator.deviceMemory) || 4;
        return (dm <= 2 ? 96 : dm <= 4 ? 160 : 256) * 1048576;
    }
    function argBytes(args) {
        let b = 0; if (args.channels) args.channels.forEach((c) => { b += c.byteLength; }); if (args.mono) b += args.mono.byteLength;
        return b * 2;                                                                                       // the copy in the worker, and its result
    }
    function cancelError() { const e = new Error("Cancelled"); e.cancelled = true; return e; }
    function admit(weight, signal) {
        return new Promise((resolve, reject) => {
            if (signal && signal.aborted) { reject(cancelError()); return; }
            const job = { weight, resolve, reject, signal, onAbort: null };
            if (signal) { job.onAbort = () => { const i = sched.queue.indexOf(job); if (i >= 0) { sched.queue.splice(i, 1); reject(cancelError()); } }; signal.addEventListener("abort", job.onAbort, { once: true }); }
            sched.queue.push(job); drain();
        });
    }
    function drain() {
        while (sched.queue.length) {
            const j = sched.queue[0];
            if (sched.running > 0 && (sched.running >= maxWorkers() || sched.bytes + j.weight > byteBudget())) break;
            sched.queue.shift(); if (j.signal && j.onAbort) j.signal.removeEventListener("abort", j.onAbort);
            sched.running++; sched.bytes += j.weight; sched.started++; sched.peak = Math.max(sched.peak, sched.running);
            j.resolve();
        }
    }
    function release(weight) { sched.running = Math.max(0, sched.running - 1); sched.bytes = Math.max(0, sched.bytes - weight); drain(); }

    let workerUrl = null;
    // opts.signal: an AbortSignal; when it fires the task stops and rejects with .cancelled = true
    async function runTask(task, args, opts) {
        const hasEngine = typeof root.createTuneEngine === "function";
        if (!hasEngine) throw new Error("pitchcorrect.js is not loaded");
        const signal = opts && opts.signal, weight = argBytes(args);
        await admit(weight, signal);
        try { return await runNow(task, args, signal); } finally { release(weight); }
    }
    function runNow(task, args, signal) {
        if (signal && signal.aborted) return Promise.reject(cancelError());
        // copies for running here on the page: the engine may change what it is given. (A worker gets its own copy by itself.)
        const copyArgs = () => { const c = Object.assign({}, args); if (args.channels) c.channels = args.channels.map((x) => Float32Array.from(x)); if (args.mono) c.mono = Float32Array.from(args.mono); if (args.track) c.track = { hop: args.track.hop, midi: Float32Array.from(args.track.midi) }; return c; };
        // what goes to a worker: a view onto a bigger buffer would copy the whole buffer, so a slice is made compact first
        const compact = (c) => (c.byteOffset === 0 && c.byteLength === c.buffer.byteLength ? c : Float32Array.from(c));
        const here = () => {
            const tasks = createTasks(root.createTuneEngine());
            return Promise.resolve(tasks[task](copyArgs()));
        };
        if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) return here();

        return new Promise((resolve, reject) => {
            let worker, settled = false, onAbort = null;
            const finish = (fn, v) => { if (settled) return; settled = true; if (signal && onAbort) signal.removeEventListener("abort", onAbort); try { worker && worker.terminate(); } catch (e) { /* already gone */ } fn(v); };
            try {
                if (!workerUrl) {
                    const src = "const engine = (" + root.createTuneEngine.toString() + ")();\n" +
                        "const tasks = (" + createTasks.toString() + ")(engine);\n" +
                        "self.onmessage = function (e) {\n" +
                        "  try {\n" +
                        "    const r = tasks[e.data.task](e.data.args);\n" +
                        "    const t = [];\n" +
                        "    if (r.channels) r.channels.forEach(function (c) { t.push(c.buffer); });\n" +
                        "    if (r.midi) t.push(r.midi.buffer);\n" +
                        "    self.postMessage({ result: r }, t);\n" +
                        "  } catch (err) { self.postMessage({ error: String(err && err.stack || err) }); }\n" +
                        "};";
                    workerUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
                }
                worker = new Worker(workerUrl);
            } catch (e) { here().then(resolve, reject); return; }
            if (signal) { onAbort = () => finish(reject, cancelError()); signal.addEventListener("abort", onAbort, { once: true }); }
            worker.onmessage = (ev) => { if (ev.data.error) finish(reject, new Error(ev.data.error)); else finish(resolve, ev.data.result); };
            worker.onerror = () => { if (settled) return; settled = true; if (signal && onAbort) signal.removeEventListener("abort", onAbort); try { worker.terminate(); } catch (e) { /* gone */ } here().then(resolve, reject); };
            const send = Object.assign({}, args);
            if (args.channels) send.channels = args.channels.map(compact);
            if (args.mono) send.mono = compact(args.mono);
            worker.postMessage({ task, args: send });
        });
    }
    // for tests and the diagnostics line: how many workers ran at the same time, at most
    const schedStats = () => ({ running: sched.running, queued: sched.queue.length, peak: sched.peak, started: sched.started });
    const schedReset = () => { sched.peak = 0; sched.started = 0; };

    // =====================================================================
    // SMALL DSP BUILDING BLOCKS
    // =====================================================================

    // Waveform for LFOs, phase in radians
    function lfo(shape, ph) {
        const u = ((ph / TAU) % 1 + 1) % 1;
        switch (shape) {
            case "triangle": return 1 - 4 * Math.abs(u - 0.5);
            case "saw": return 2 * u - 1;
            case "square": return Math.tanh(4 * Math.sin(ph));
            default: return Math.sin(ph);
        }
    }

    function onePole(x, hz, sr, high) {
        const a = Math.exp(-TAU * hz / sr), y = new Float32Array(x.length);
        let s = 0;
        for (let i = 0; i < x.length; i++) { s = (1 - a) * x[i] + a * s; y[i] = high ? x[i] - s : s; }
        return y;
    }

    // Reverb impulse response with its own decay for lows / mids / highs ("decay rate EQ")
    const irCache = new Map();
    function makeIR(sr, p) {
        const key = [sr, p.decay, p.predelay, p.size, p.lowMul, p.highMul, p.midBoost, p.highDip, p.hp, p.lp, p.width].join("|");
        if (irCache.has(key)) return irCache.get(key);
        const decay = clamp(p.decay, 0.2, 8), pre = Math.round(clamp(p.predelay, 0, 250) / 1000 * sr);
        const len = pre + Math.round(decay * 1.15 * sr);
        const out = [new Float32Array(len), new Float32Array(len)];
        const shared = mulberry(99);
        const sh = new Float32Array(len); for (let i = 0; i < len; i++) sh[i] = shared() * 2 - 1;
        const wid = clamp(p.width, 0, 1);
        const early = [0.011, 0.017, 0.023, 0.031, 0.043, 0.059, 0.071, 0.089];
        for (let c = 0; c < 2; c++) {
            const r = mulberry(4000 + c * 733);
            const nz = new Float32Array(len);
            for (let i = 0; i < len; i++) nz[i] = (1 - wid * 0.9) * sh[i] + (0.3 + 0.7 * wid) * (r() * 2 - 1);
            const lowB = bqRun(bqRun(nz, bqCoef("lp", 350, sr, 0.7)), bqCoef("lp", 350, sr, 0.7));
            const highB = bqRun(bqRun(nz, bqCoef("hp", 3200, sr, 0.7)), bqCoef("hp", 3200, sr, 0.7));
            const midB = new Float32Array(len);
            for (let i = 0; i < len; i++) midB[i] = nz[i] - lowB[i] - highB[i];
            const rl = decay * clamp(p.lowMul, 0.2, 2), rm = decay, rh = decay * clamp(p.highMul, 0.1, 1.5);
            const x = out[c];
            for (let i = pre; i < len; i++) {
                const t = (i - pre) / sr;
                const ramp = Math.min(1, t / (0.004 + 0.03 * p.size));          // soft start so the tail does not click in
                x[i] = ramp * (lowB[i] * Math.pow(10, -3 * t / rl) + midB[i] * 1.4 * Math.pow(10, -3 * t / rm) + highB[i] * 0.9 * Math.pow(10, -3 * t / rh));
            }
            early.forEach((sec, k) => {
                const at = pre + Math.round((sec * (0.6 + p.size) + c * 0.0017 * (k + 1)) * sr);
                if (at < len) x[at] += (k % 2 ? -1 : 1) * 0.5 * Math.pow(0.8, k);
            });
            let y = x;
            if (p.midBoost) y = bqRun(y, bqCoef("peak", 650, sr, 0.8, p.midBoost));
            if (p.highDip) y = bqRun(y, bqCoef("hs", 8000, sr, 0.7, -Math.abs(p.highDip)));
            if (p.hp > 20) { const k = bqCoef("hp", p.hp, sr, 0.7071); y = bqRun(bqRun(y, k), k); }
            if (p.lp > 0 && p.lp < sr * 0.45) { const k = bqCoef("lp", p.lp, sr, 0.7071); y = bqRun(bqRun(y, k), k); }
            const fade = Math.round(0.08 * sr);
            for (let i = 0; i < fade && i < len; i++) y[len - 1 - i] *= i / fade;
            out[c] = Float32Array.from(y);
        }
        let e = 0;
        for (let c = 0; c < 2; c++) for (let i = 0; i < len; i++) e += out[c][i] * out[c][i];
        const g = 1 / Math.sqrt(e / 2);
        for (let c = 0; c < 2; c++) for (let i = 0; i < len; i++) out[c][i] *= g;
        if (irCache.size > 6) irCache.clear();
        irCache.set(key, out);
        return out;
    }

    // Time stretch without changing pitch (WSOLA). Used by the "character" voice change.
    function wsola(x, sr, stretch) {
        const win = Math.round(0.035 * sr) & ~1, hs = win >> 1, ha = hs / stretch, tol = Math.round(0.009 * sr);
        const outLen = Math.round(x.length * stretch);
        const out = new Float32Array(outLen + win), wsum = new Float32Array(outLen + win);
        const w = new Float32Array(win); for (let i = 0; i < win; i++) w[i] = 0.5 - 0.5 * Math.cos(TAU * (i + 0.5) / win);
        let prev = 0, m = 0;
        for (let o = 0; o < outLen; o += hs, m++) {
            const nominal = Math.round(m * ha);
            let best = nominal;
            if (m > 0) {
                const ref = prev + hs;
                let bestC = -1e30;
                for (let d = -tol; d <= tol; d += 2) {
                    const s = nominal + d;
                    if (s < 0 || s + win > x.length || ref + win > x.length) continue;
                    let c = 0;
                    for (let i = 0; i < win; i += 3) c += x[s + i] * x[ref + i];
                    if (c > bestC) { bestC = c; best = s; }
                }
            }
            if (best + win > x.length) best = Math.max(0, x.length - win);
            for (let i = 0; i < win; i++) { out[o + i] += x[best + i] * w[i]; wsum[o + i] += w[i]; }
            prev = best;
        }
        const r = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) r[i] = wsum[i] > 1e-4 ? out[i] / wsum[i] : 0;
        return r;
    }
    function resample(x, ratio) { // ratio>1 = reads faster (higher pitch, shorter)
        const n = Math.floor(x.length / ratio), y = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const p = i * ratio, k = Math.floor(p), f = p - k;
            const a = x[k], b = x[Math.min(x.length - 1, k + 1)];
            y[i] = a + (b - a) * f;
        }
        return y;
    }

    // =====================================================================
    // PLUGINS
    // =====================================================================
    const P = {};
    const R = (k, label, min, max, step, def, unit, extra) => Object.assign({ k, label, min, max, step, def, unit: unit || "", type: "range" }, extra || {});
    const S = (k, label, options, def, extra) => Object.assign({ k, label, options, def, type: "select" }, extra || {});

    const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const SCALE_OPTS = ["major", "minor", "dorian", "mixolydian", "lydian", "phrygian"];

    // ---- Tune (auto pitch correction) ----
    P.tune = {
        id: "tune", name: "VL Tune", cat: "Pitch", icon: "p-tune",
        blurb: "Pulls off-key notes into the song's key. Notes that are already close are left alone (Flex-Tune), so the voice keeps its own movement. Low retune speed + Flex-Tune 0 = the hard, obvious Auto-Tune sound.",
        likeA: "Auto-Tune style",
        easy: ["amount", "speed", "key", "scale"],
        params: [
            R("amount", "Mix", 0, 100, 1, 100, "%", { easyLabel: "How much tuning" }),
            R("speed", "Retune speed", 1, 300, 1, 60, " ms", { easyLabel: "Natural ← → Robotic", invert: true }),
            S("key", "Key", ["auto"].concat(NOTE_NAMES), "auto", { easyLabel: "Song key" }),
            S("scale", "Scale", SCALE_OPTS, "major", { easyLabel: "Major or minor" }),
            // Flex-Tune 0 snaps EVERY note onto the grid. Above 0, notes closer than about 0.6 x Flex cents (never under 4) to a
            // scale note are left as sung. The default 6 leaves only notes within 4 cents, so every note still lands exactly on the key.
            R("flex", "Flex-Tune", 0, 100, 1, 6, "", {}),
            // This ADDS a synthetic vibrato to held straight notes. It does not "keep" the singer's own (that is Humanize).
            R("vibrato", "Added vibrato (straight notes)", 0, 1.5, 0.05, 0, "", {}),
            R("humanize", "Humanize", 0, 100, 1, 40, "", {}),
            // Retuning re-spaces tiny grains of the voice, which brings room noise back louder and swishy only while the singer sings.
            // This lowers the noise between the voice's harmonics (and a little everywhere) so the take stays clean. 60 = the tested default.
            R("clean", "Noise cleanup", 0, 100, 1, 60, " %", { easyLabel: "Remove tuning noise" }),
            R("transpose", "Transpose", -12, 12, 1, 0, " st", {}),
            R("detune", "Detune (A = Hz)", 420, 460, 0.5, 440, " Hz", {}),
            S("lines", "Line by line", ["auto", "off", "key only"], "auto", { easyLabel: "Allow each line's own notes" }),
            // "natural" (the default for a hand-tuned take) leaves notes that are already close and keeps most of the voice's own wobble.
            // "exact" (what Autopilot uses) puts the MIDDLE of every sung note on its key note: no leave-alone zone, the real centre of a note with
            // vibrato, the wobble calmed by Humanize, and a quick move onto the note (Retune speed). Rapped or spoken lines are still left as performed.
            S("landing", "Landing", ["natural", "exact"], "natural", { easyLabel: "Land on the note" })
        ],
        presets: {
            "Default": {},
            "Natural": { speed: 80, humanize: 60, flex: 8, vibrato: 0 },
            "Modern pop": { speed: 30, humanize: 25, flex: 4, vibrato: 0 },
            "Hard (T-Pain)": { speed: 3, humanize: 0, flex: 0, vibrato: 0 }
        },
        async process(ch, sr, p, env) {
            let rootPc = 0, scale = p.scale, chromatic = false, beatRef = 0;
            if (p.key === "auto") {
                if (env && env.key) { rootPc = env.key.rootPc; scale = env.key.scale || scale; beatRef = env.key.refCents || 0; }
                else chromatic = true;
            } else rootPc = Math.max(0, NOTE_NAMES.indexOf(p.key));
            // Two keys that differ only by a note the beat never plays (B or B-flat in Am - F - C - Dm): both notes are left alone,
            // as long as the key used here is still the one the beat was read as.
            let alsoAllow;
            if (env && env.key && Array.isArray(env.key.alsoAllow) && env.key.alsoAllow.length && rootPc === env.key.rootPc && String(scale).toLowerCase() === String(env.key.scale).toLowerCase()) alsoAllow = env.key.alsoAllow.slice();
            const options = {
                rootPc, scale, alsoAllow, chromatic, refCents: 1200 * Math.log2((p.detune || 440) / 440) + beatRef,
                strength: 1, retuneMs: p.speed, selective: p.flex > 0, selectiveCents: Math.max(4, p.flex * 0.6), selectiveSoftCents: Math.max(10, p.flex * 1.2),
                flatten: 0.6 * (1 - p.humanize / 100), vibratoAmount: p.vibrato, manualSemitones: Math.round(p.transpose),
                cleanDb: 5 * (p.clean == null ? 60 : p.clean) / 100, cleanComb: 16.7 * (p.clean == null ? 60 : p.clean) / 100,
                adaptive: false, autoTranspose: false
            };
            if (p.landing === "exact") {
                Object.assign(options, {
                    exact: true, selective: false, vibratoAmount: 0, flatten: Math.max(0.75, 1 - 0.25 * p.humanize / 100),
                    minRetuneMs: p.speed, lockMelodic: true, settleShortNotes: true, spokenAuto: true, natural: true
                });
            }
            // Line by line: each line is checked for notes that belong to the song but not to its plain key (a blue note, a lift
            // to the 4th) and keeps them; rapped lines are left as performed. Only for a major or minor key that is known.
            // "key only" (what Autopilot uses): rapped / mixed lines are still found, but no line keeps a note outside the beat's key.
            let lineInfo = null;
            if (p.lines !== "off" && !chromatic && (scale === "major" || scale === "minor") && root.PhraseBrain) {
                try {
                    const a = await runTask("analyze", { mono: mono(ch), sr, rootPc, scale, refCents: options.refCents });
                    const res = root.PhraseBrain.analyze({ notes: a.notes, hopSec: a.hop / sr, key: { rootPc, scale, alsoAllow }, keyOnly: p.lines === "key only", refCents: options.refCents, totalSec: ch[0].length / sr });
                    if (res.zones.length && !res.globalMismatch && res.keyCoverage >= 0.55) { options.zones = res.zones; lineInfo = res; }
                } catch (e) { lineInfo = null; }
            }
            const r = await runTask("tune", { channels: ch, sr, options });
            if (lineInfo) r.lineInfo = { lines: lineInfo.summary.lines, changedKey: lineInfo.summary.changedKey, rapped: lineInfo.summary.rapped, notes: lineInfo.lines };
            let out = r.channels;
            if (p.amount < 100) {
                const w = p.amount / 100;
                out = out.map((c, i) => { const d = ch[Math.min(i, ch.length - 1)], o = new Float32Array(c.length); for (let k = 0; k < o.length; k++) o[k] = d[k] * (1 - w) + c[k] * w; return o; });
            }
            return { channels: out, info: r };
        }
    };

    // ---- Pitch editor (blob editor: moves per note + pitch variation) ----
    P.pitchedit = {
        id: "pitchedit", name: "VL Pitch Editor", cat: "Pitch", icon: "p-pitchedit",
        blurb: "Grab a note blob and drag it up or down to fix it by hand. The Variation knob calms (or exaggerates) wobble inside notes.",
        likeA: "Melodyne style",
        easy: ["variation"],
        params: [R("variation", "Pitch variation", 0, 200, 1, 100, "%", { easyLabel: "Wobble: steady ← → expressive" })],
        hidden: { moves: {} },
        presets: { "Default": {}, "Steadier": { variation: 55 }, "Flat & robotic": { variation: 0 }, "More expressive": { variation: 150 } },
        async process(ch, sr, p) {
            const r = await runTask("edit", { channels: ch, sr, moves: p.moves || {}, variation: (p.variation == null ? 100 : p.variation) / 100 });
            return { channels: r.channels };
        }
    };


    // ---- Harmony (key-aware pitch harmonizer: up to 3 voices, each moved a number of SCALE steps so it cannot leave the key) ----
    const HARM_STEPS = { "off": null, "3rd above": 2, "4th above": 3, "5th above": 4, "6th above": 5, "octave above": 7, "3rd below": -2, "5th below": -4, "octave below": -7 };
    const HARM_OPTS = Object.keys(HARM_STEPS);
    P.harmony = {
        id: "harmony", name: "VL Harmony", cat: "Pitch", icon: "p-harmony",
        blurb: "Adds backing voices a third, fifth or octave away. Every note is moved by SCALE steps in the song's key, so the harmony can't land on a wrong note. Needs the key (set on the beat or in the plugin).",
        likeA: "Vocal harmonizer",
        easy: ["v1", "v2", "level"],
        params: [
            S("v1", "Voice 1", HARM_OPTS, "3rd above", { easyLabel: "First harmony" }),
            S("v2", "Voice 2", HARM_OPTS, "off", { easyLabel: "Second harmony" }),
            S("v3", "Voice 3", HARM_OPTS, "off", {}),
            R("level", "Harmony level", -30, -4, 0.5, -14, " dB", { easyLabel: "How loud (under the lead)" }),
            S("pair", "Left + right pair", ["off", "on"], "off", { easyLabel: "One voice, copied left and right" }),
            R("spread", "Stereo spread", 0, 100, 1, 70, "%", { easyLabel: "Width" }),
            R("late", "Timing offset", 0, 40, 1, 14, " ms", {}),
            R("speed", "Retune speed", 5, 120, 1, 30, " ms", {}),
            R("tone", "Tone (high cut)", 3000, 16000, 100, 8000, " Hz", {}),
            S("key", "Key", ["auto"].concat(NOTE_NAMES), "auto", {}),
            S("scale", "Scale", SCALE_OPTS, "major", {})
        ],
        presets: {
            "Default": {}, "Third up": { v1: "3rd above", v2: "off", v3: "off" }, "Third + fifth": { v1: "3rd above", v2: "5th above", v3: "off", level: -16 },
            "Low support": { v1: "octave below", v2: "off", v3: "off", level: -16 }, "Full stack": { v1: "3rd above", v2: "5th above", v3: "octave below", level: -17, spread: 90 }, "Pair (left + right)": { v1: "3rd above", v2: "off", v3: "off", pair: "on", level: -14, spread: 70 }
        },
        async process(ch, sr, p, env) {
            let wanted = [p.v1, p.v2, p.v3].map((v) => HARM_STEPS[v]).filter((v) => v != null);
            // "pair": a single voice is sung twice, one copy left and one right (the second a touch later), instead of leaning to one side
            if (p.pair === "on" && wanted.length === 1) wanted = [wanted[0], wanted[0]];
            const n = ch[0].length, dry = ch.length > 1 ? ch : [ch[0], ch[0]];
            if (!wanted.length) return { channels: [Float32Array.from(dry[0]), Float32Array.from(dry[1])], info: { note: "no voices chosen" } };
            let rootPc = 0, scale = p.scale, haveKey = true, ref = 0;
            if (p.key === "auto") { if (env && env.key) { rootPc = env.key.rootPc; scale = env.key.scale || scale; ref = env.key.refCents || 0; } else haveKey = false; }
            else rootPc = Math.max(0, NOTE_NAMES.indexOf(p.key));
            const L = new Float32Array(n + Math.round(0.08 * sr)), Rr = new Float32Array(L.length);
            for (let i = 0; i < n; i++) { L[i] = dry[0][i]; Rr[i] = dry[1][i]; }
            const skipped = [];
            let idx = 0; const made = {};
            for (const steps of wanted) {
                let layer;
                if (made[steps]) layer = made[steps];
                else if (haveKey) layer = made[steps] = (await runTask("harmonize", { channels: ch, sr, options: { rootPc, scale, refCents: ref, degrees: steps, retuneMs: p.speed } })).channels;
                else if (Math.abs(steps) === 7) layer = made[steps] = (await runTask("shiftConst", { channels: ch, sr, cents: steps > 0 ? 1200 : -1200 })).channels;
                else { skipped.push(steps); idx++; continue; }
                let m = mono(layer);
                // keep it out of the lead's way: no low rumble from a part moved down, no hiss, a little later like a second take
                const hpC = bqCoef("hp", steps < 0 ? 180 : 250, sr, 0.7071), lpC = bqCoef("lp", p.tone, sr, 0.7071);
                m = bqRun(bqRun(bqRun(m, hpC), hpC), lpC);
                const g = dbLin(p.level) / Math.sqrt(wanted.length), d = Math.round((p.late * (1 + 0.35 * idx)) / 1000 * sr);
                const pan = wanted.length === 1 ? 0.6 * (p.spread / 100) : (idx % 2 === 0 ? -1 : 1) * (p.spread / 100) * (idx === 2 ? 0.5 : 1);
                const th = (pan + 1) * Math.PI / 4, gl = Math.cos(th) * Math.SQRT2 * g, gr = Math.sin(th) * Math.SQRT2 * g;
                for (let i = 0; i < m.length && i + d < L.length; i++) { L[i + d] += m[i] * gl; Rr[i + d] += m[i] * gr; }
                idx++;
            }
            return { channels: [L, Rr], info: { skipped, usedKey: haveKey } };
        }
    };


    // ---- Gate (downward expander with look-ahead, plus an optional mains-hum notch) ----
    P.gate = {
        id: "gate", name: "VL Gate", cat: "Clean", icon: "p-gate",
        blurb: "Quiets the room between lines (hiss, breaths, bleed) without chopping word starts: it looks a few milliseconds ahead. The hum option removes mains hum (50 or 60 Hz and its harmonics).",
        likeA: "Noise gate / expander",
        easy: ["thr", "range", "hum"],
        params: [
            R("thr", "Opens above", -70, -20, 0.5, -48, " dB", { easyLabel: "Opens above (lower = more open)" }),
            R("range", "Quiets by", 0, 40, 0.5, 12, " dB", { easyLabel: "How much quieter between lines" }),
            R("atk", "Attack", 0.5, 30, 0.5, 3, " ms", {}),
            R("hold", "Hold", 0, 300, 5, 60, " ms", {}),
            R("rel", "Release", 20, 800, 5, 220, " ms", {}),
            S("hum", "Remove hum", ["off", "50 Hz", "60 Hz"], "off", { easyLabel: "Remove mains hum" }),
            R("humDepth", "Hum removal", 6, 40, 1, 24, " dB", {})
        ],
        presets: { "Default": {}, "Gentle": { range: 8, rel: 300 }, "Tight (dry takes)": { thr: -42, range: 20, rel: 150 }, "Hum only": { range: 0, hum: "50 Hz" } },
        process(ch, sr, p) {
            const n = ch[0].length, out = ch.map((c) => Float32Array.from(c));
            if (p.hum && p.hum !== "off") {
                const f0 = p.hum === "60 Hz" ? 60 : 50, q = 30 + (40 - p.humDepth) * 0.5;   // deeper cut = a slightly wider notch
                // A notch takes about a second to settle, so a clip that starts mid-hum would leak at its start. The filter is first run over
                // a whole number of hum cycles (1.5 s) and its state kept, so it starts the clip already settled.
                const warmN = Math.min(n, Math.round(sr * Math.ceil(1.5 * f0) / f0));
                for (const o of out) for (let h = 1; h <= 5; h++) {
                    const f = f0 * h; if (f >= sr * 0.45) continue;
                    const c = bqCoef("notch", f, sr, q); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
                    for (let pass = 0; pass < 2; pass++) {
                        const lim = pass === 0 ? warmN : n;
                        for (let i = 0; i < lim; i++) { const v = o[i], w = c[0] * v + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = v; y2 = y1; y1 = w; if (pass === 1) o[i] = w; }
                        if (pass === 0 && warmN >= n) { x1 = x2 = y1 = y2 = 0; }
                    }
                }
            }
            if (p.range <= 0.01) return { channels: out };
            // detector: the louder of the channels, peak-held for ~6 ms so the gate follows the envelope, not the waveform
            const hold = Math.exp(-1 / (0.006 * sr)), env = new Float32Array(n); let e = 0;
            for (let i = 0; i < n; i++) { let v = 0; for (let c = 0; c < out.length; c++) { const a = Math.abs(out[c][i]); if (a > v) v = a; } e = v > e ? v : e * hold; env[i] = e; }
            const thr = p.thr, rng = p.range, knee = 6, g = new Float32Array(n);
            const aA = Math.exp(-1 / (Math.max(0.2, p.atk) / 1000 * sr)), aR = Math.exp(-1 / (p.rel / 1000 * sr)), holdN = Math.round(p.hold / 1000 * sr);
            let gr = rng, heldFor = 1e9;                                          // gain reduction in dB (starts closed)
            for (let i = 0; i < n; i++) {
                const lv = 20 * Math.log10(Math.max(env[i], 1e-9));
                const want = lv >= thr ? 0 : lv <= thr - knee ? rng : rng * (thr - lv) / knee;   // soft knee below the threshold
                if (want < gr - 0.001) { gr = aA * gr + (1 - aA) * want; heldFor = 0; }          // opening: attack
                else { heldFor++; if (heldFor > holdN) gr = aR * gr + (1 - aR) * want; }          // closing: after the hold, release
                g[i] = Math.pow(10, -gr / 20);
            }
            // look-ahead: the gain that was worked out for the sound a few ms from now is applied to the sound now
            const L = Math.round(0.004 * sr);
            for (const o of out) for (let i = 0; i < n; i++) o[i] *= g[Math.min(n - 1, i + L)];
            return { channels: out };
        }
    };

    // ---- EQ ----
    P.eq = {
        id: "eq", name: "VL EQ", cat: "Tone", icon: "p-eq",
        blurb: "Shapes the tone: cut rumble and mud, add presence and air.",
        likeA: "Pro-Q / Parametric EQ style",
        easy: ["hp", "mudG", "presG", "air"],
        params: [
            R("hp", "Low cut", 0, 400, 1, 90, " Hz", { easyLabel: "Remove rumble" }),
            R("lowShelf", "Low shelf (120 Hz)", -12, 12, 0.5, 0, " dB", {}),
            R("mudG", "Mud cut gain", -12, 6, 0.5, 0, " dB", { easyLabel: "Boxy/muddy cut →", invert: true }),
            R("mudF", "Mud cut freq", 150, 600, 1, 300, " Hz", {}),
            R("midG", "Bell gain", -12, 12, 0.5, 0, " dB", {}),
            R("midF", "Bell freq", 400, 5000, 1, 2500, " Hz", {}),
            R("midQ", "Bell width (Q)", 0.3, 6, 0.1, 1, "", {}),
            R("presG", "Presence gain", -8, 8, 0.5, 0, " dB", { easyLabel: "Softer ← → clearer" }),
            R("presF", "Presence freq", 2000, 6000, 10, 3500, " Hz", {}),
            R("air", "Air shelf (10 kHz)", -10, 10, 0.5, 0, " dB", { easyLabel: "Air / sparkle" }),
            R("lp", "High cut", 0, 20000, 50, 0, " Hz", {})
        ],
        presets: {
            "Default": {},
            "Clean-up": { hp: 90, mudG: -2.5, presG: 1.5, air: 1.5 },
            "Reverb return trim": { hp: 200, lp: 7500, mudG: 0, air: 0 },
            "Telephone": { hp: 400, lp: 3200, midG: 4, midF: 1500 }
        },
        async process(ch, sr, p) {
            const nodesNeeded = [];
            if (p.hp > 20) nodesNeeded.push(["highpass", p.hp, 0.7071, 0]);
            if (Math.abs(p.lowShelf) > 0.05) nodesNeeded.push(["lowshelf", 120, 0.7071, p.lowShelf]);
            if (Math.abs(p.mudG) > 0.05) nodesNeeded.push(["peaking", p.mudF, 1.1, p.mudG]);
            if (Math.abs(p.midG) > 0.05) nodesNeeded.push(["peaking", p.midF, p.midQ, p.midG]);
            if (Math.abs(p.presG) > 0.05) nodesNeeded.push(["peaking", p.presF, 0.9, p.presG]);
            if (Math.abs(p.air) > 0.05) nodesNeeded.push(["highshelf", 10000, 0.7071, p.air]);
            if (p.lp > 0 && p.lp < sr * 0.45) nodesNeeded.push(["lowpass", p.lp, 0.7071, 0]);
            if (!nodesNeeded.length) return { channels: copy(ch) };
            const out = await runOffline(ch, sr, 0, ch.length, (ctx, src) => {
                let last = src;
                for (const [type, f, q, g] of nodesNeeded) {
                    const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = g;
                    last.connect(b); last = b;
                }
                return last;
            });
            return { channels: out };
        }
    };

    // ---- Match EQ (v2.40.0): the gentle tone match Autopilot adds so two takes recorded on different devices sound like one song ----
    P.match = {
        id: "match", name: "VL Match", cat: "Tone", icon: "p-eq",
        blurb: "Pulls this take's tone part of the way toward another take's, so two singers recorded on different devices sound like one song.",
        likeA: "Match EQ",
        easy: ["amount"],
        params: [
            R("amount", "How much", 0, 100, 1, 100, " %", { easyLabel: "How much to match" }),
            R("g160", "160 Hz (boom)", -8, 8, 0.5, 0, " dB", {}), R("g320", "320 Hz", -8, 8, 0.5, 0, " dB", {}), R("g500", "500 Hz", -8, 8, 0.5, 0, " dB", {}), R("g800", "800 Hz", -8, 8, 0.5, 0, " dB", {}),
            R("g1300", "1.3 kHz", -8, 8, 0.5, 0, " dB", {}), R("g2000", "2 kHz", -8, 8, 0.5, 0, " dB", {}), R("g3200", "3.2 kHz", -8, 8, 0.5, 0, " dB", {}),
            R("g5000", "5 kHz", -8, 8, 0.5, 0, " dB", {}), R("g8000", "8 kHz", -8, 8, 0.5, 0, " dB", {}), R("air", "Air shelf (10 kHz)", -8, 8, 0.5, 0, " dB", {}),
            R("hp", "High-pass (0 = off)", 0, 250, 5, 0, " Hz", {}), R("hum", "Hum notch (0 = off; 50 or 60)", 0, 60, 1, 0, " Hz", {})
        ],
        presets: { "Default": {} },
        async process(ch, sr, p) {
            const k = clamp((p.amount == null ? 100 : p.amount) / 100, 0, 1), nodes = [];
            [160, 320, 500, 800, 1300, 2000, 3200, 5000, 8000].forEach((f) => { const g = (p["g" + f] || 0) * k; if (Math.abs(g) > 0.05) nodes.push(["peaking", f, 1.0, g]); });
            const air = (p.air || 0) * k; if (Math.abs(air) > 0.05) nodes.push(["highshelf", 10000, 0.7071, air]);
            if ((p.hp || 0) > 0) nodes.unshift(["highpass", p.hp, 0.7071, 0]);                                  // rumble / DC: not scaled by "How much"
            if ((p.hum || 0) > 0) for (let h = 1; h <= 4; h++) nodes.push(["notch", p.hum * h, 25, 0]);          // mains hum and its first three harmonics
            if (!nodes.length) return { channels: copy(ch) };
            const out = await runOffline(ch, sr, 0, ch.length, (ctx, src) => {
                let last = src;
                for (const [type, f, q, g] of nodes) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = g; last.connect(b); last = b; }
                return last;
            });
            return { channels: out };
        }
    };

    // ---- Compressor ----
    P.comp = {
        id: "comp", name: "VL Comp", cat: "Dynamics", icon: "p-comp",
        blurb: "Evens out loud and quiet parts so the vocal stays steady in the mix.",
        likeA: "Pro-C style",
        easy: ["amount"],
        params: [
            R("amount", "Amount", 0, 100, 1, 50, "%", { easyLabel: "How much levelling", virtual: true }),
            R("thr", "Threshold", -50, 0, 0.5, -20, " dB", {}),
            R("ratio", "Ratio", 1, 20, 0.1, 3, " :1", {}),
            R("atk", "Attack", 0.1, 100, 0.1, 12, " ms", {}),
            R("rel", "Release", 10, 800, 1, 140, " ms", {}),
            R("knee", "Knee", 0, 24, 0.5, 8, " dB", {}),
            R("makeup", "Makeup", -6, 18, 0.5, 3, " dB", {}),
            R("mix", "Mix (parallel)", 0, 100, 1, 100, "%", {})
        ],
        presets: { "Default": {}, "Gentle level": { thr: -18, ratio: 2.2, makeup: 2 }, "Punchy": { thr: -24, ratio: 4.5, atk: 20, rel: 90, makeup: 5 }, "Adlib squash": { thr: -28, ratio: 6, atk: 5, rel: 120, makeup: 7, mix: 70 } },
        mapEasy(p) { // easy "Amount" drives threshold/ratio/makeup together
            const a = p.amount / 100;
            return Object.assign({}, p, { thr: -10 - 22 * a, ratio: 1.5 + 4 * a, makeup: 1 + 5 * a });
        },
        process(ch, sr, p0) {
            const p = p0._easy ? P.comp.mapEasy(p0) : p0;
            const n = ch[0].length, out = ch.map(() => new Float32Array(n));
            const ac = Math.exp(-1 / (Math.max(0.1, p.atk) / 1000 * sr)), rc = Math.exp(-1 / (Math.max(5, p.rel) / 1000 * sr));
            const slope = 1 / p.ratio - 1, kn = Math.max(0.01, p.knee), mk = dbLin(p.makeup), mix = p.mix / 100;
            let grDb = 0, held = 0;
            // The level detector holds each peak for ~8 ms (a real compressor reads the signal's envelope, not each raw sample).
            // Reading raw samples let the gain spring back between the peaks of the waveform, so low voices were compressed
            // less than the ratio said (measured: -2 dB in gave -14.3 out instead of -15.5 at 4:1).
            const hold = Math.exp(-1 / (0.008 * sr));
            for (let i = 0; i < n; i++) {
                let lv = 0;
                for (let c = 0; c < ch.length; c++) { const v = Math.abs(ch[c][i]); if (v > lv) lv = v; }
                held = lv > held ? lv : held * hold; lv = held;
                const over = linDb(lv) - p.thr;
                let target = 0;
                if (2 * over < -kn) target = 0;
                else if (2 * Math.abs(over) <= kn) target = slope * Math.pow(over + kn / 2, 2) / (2 * kn);
                else target = slope * over;
                // grDb is <= 0; moving to a lower value = more reduction = attack
                grDb = target < grDb ? ac * grDb + (1 - ac) * target : rc * grDb + (1 - rc) * target;
                const g = dbLin(grDb) * mk;
                for (let c = 0; c < ch.length; c++) out[c][i] = ch[c][i] * (1 - mix) + ch[c][i] * g * mix;
            }
            return { channels: out };
        }
    };

    // ---- De-esser ----
    P.deess = {
        id: "deess", name: "VL De-Esser", cat: "Dynamics", icon: "p-deess",
        blurb: "Softens harsh 'S' and 'T' sounds without dulling the whole voice.",
        likeA: "Pro-DS style",
        easy: ["amount"],
        params: [
            R("amount", "Amount", 1, 12, 0.5, 6, " dB", { easyLabel: "How strong" }),
            R("freq", "Frequency", 3500, 9000, 50, 5800, " Hz", {}),
            R("sens", "Sensitivity", 2, 14, 0.5, 6.5, "", { invert: true })
        ],
        presets: { "Default": {}, "Gentle": { amount: 4, sens: 8 }, "Strong": { amount: 9, sens: 4.5 } },
        process(ch, sr, p) {
            const eng = root.VLStudio && root.VLStudio.engine;
            if (!eng) return { channels: copy(ch) };
            const r = eng.deEss(ch, sr, { freq: p.freq, maxCutDb: p.amount, aboveMedianDb: p.sens, maxActivePct: 30 });
            return { channels: r && r.channels ? r.channels : copy(ch) };
        }
    };

    // ---- Saturator ----
    P.sat = {
        id: "sat", name: "VL Warmth", cat: "Tone", icon: "p-sat",
        blurb: "Adds gentle analog-style warmth and thickness.",
        likeA: "Saturn style (simple)",
        easy: ["drive"],
        params: [R("drive", "Drive", 1.05, 2.2, 0.05, 1.35, "", { easyLabel: "Warmth" }), R("mix", "Mix", 0, 22, 1, 10, "%", {})],
        presets: { "Default": {}, "Subtle": { drive: 1.2, mix: 6 }, "Thick": { drive: 1.9, mix: 20 } },
        process(ch, sr, p) {
            const eng = root.VLStudio && root.VLStudio.engine;
            if (!eng) return { channels: copy(ch) };
            return { channels: eng.saturate(ch, { drive: p.drive, mix: p.mix / 100 }) };
        }
    };

    // ---- Limiter ----
    // ---- Level (a fader and a pan for a clip or a part of one) ----
    // Autopilot uses it for the two jobs a fader does in a mix: bring a part down that would stick out (humming in an intro, a shouted
    // line), and place a backing part left or right when there are two or more of them.
    P.level = {
        id: "level", name: "VL Level", cat: "Dynamics", icon: "p-level",
        blurb: "A fader and a pan: make a clip (or part of one) quieter or louder, and place it left or right. The ends are faded a few milliseconds so nothing clicks.",
        likeA: "Clip gain and pan",
        easy: ["gain", "pan"],
        params: [
            R("gain", "Level", -30, 12, 0.5, 0, " dB", { easyLabel: "Quieter ← → louder" }),
            R("pan", "Pan", -100, 100, 1, 0, "%", { easyLabel: "Left ← → right" }),
            R("fade", "Soft ends", 0, 200, 1, 8, " ms", {})
        ],
        presets: { "Default": {}, "Quieter (-6 dB)": { gain: -6 }, "Much quieter (-10 dB)": { gain: -10 }, "Left": { pan: -60 }, "Right": { pan: 60 } },
        process(ch, sr, p) {
            const g = dbLin(p.gain), pan = Math.max(-1, Math.min(1, p.pan / 100)), th = (pan + 1) * Math.PI / 4;
            const gl = pan === 0 ? 1 : Math.cos(th) * Math.SQRT2, gr = pan === 0 ? 1 : Math.sin(th) * Math.SQRT2;
            const n = ch[0].length, A = ch[0], B = ch.length > 1 ? ch[1] : ch[0], fadeN = Math.min(n >> 1, Math.round(p.fade / 1000 * sr));
            const l = new Float32Array(n), r = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                let f = 1; if (fadeN) { if (i < fadeN) f = i / fadeN; else if (i > n - 1 - fadeN) f = (n - 1 - i) / fadeN; }
                l[i] = A[i] * g * gl * f; r[i] = B[i] * g * gr * f;
            }
            return { channels: ch.length === 1 && pan === 0 ? [l] : [l, r] };
        }
    };
    P.limit = {
        id: "limit", name: "VL Limiter", cat: "Dynamics", icon: "p-limit",
        blurb: "A safety ceiling so nothing clips. Push the gain to make it louder.",
        likeA: "Pro-L style",
        easy: ["gain"],
        params: [R("gain", "Gain", 0, 12, 0.5, 0, " dB", { easyLabel: "Make louder" }), R("ceiling", "Ceiling", -6, 0, 0.1, -1, " dB", {}), R("release", "Release", 40, 600, 5, 220, " ms", {})],
        presets: { "Default": {}, "Safety only": { gain: 0, ceiling: -1 }, "Loud": { gain: 5, ceiling: -1 } },
        process(ch, sr, p) {
            const eng = root.VLStudio && root.VLStudio.engine;
            const g = dbLin(p.gain);
            const boosted = ch.map((c) => c.map((v) => v * g));
            if (!eng) { const cl = dbLin(p.ceiling); return { channels: boosted.map((c) => c.map((v) => Math.max(-cl, Math.min(cl, v)))) }; }
            return { channels: eng.limiter(boosted, sr, p.ceiling, { releaseSec: p.release / 1000 }).channels };
        }
    };

    // ---- Stereo imager ----
    P.imager = {
        id: "imager", name: "VL Imager", cat: "Space", icon: "p-imager",
        blurb: "Makes a vocal wider (or narrower). Bass stays in the middle so the mix stays solid.",
        likeA: "S1 Stereo Imager style",
        easy: ["width"],
        params: [R("width", "Width", 0, 200, 1, 130, "%", { easyLabel: "Wider →" }), R("monoBelow", "Keep bass mono below", 0, 400, 5, 150, " Hz", {}), R("haas", "Spread delay (mono sources)", 4, 30, 1, 12, " ms", {})],
        presets: { "Default": {}, "Subtle": { width: 115 }, "Wide": { width: 160 }, "Doubled lead width": { width: 175, haas: 16 } },
        process(ch, sr, p) {
            const n = ch[0].length, w = p.width / 100;
            let L = ch[0], Rr = ch.length > 1 ? ch[1] : null;
            // v2.44.0: a mono recording saved as a stereo file (the same signal in both channels: Voice Memos, phone recorders, most home recordings) has no
            // side signal, so the stereo path widened nothing at all (measured: side energy stayed at -228 to -241 dB at any width). Channels that differ by
            // less than 1% of the power (-20 dB) are treated as the mono source they are, and get the delay spread below.
            if (Rr) { let pm = 0, ps = 0; const step = Math.max(1, (n / 200000) | 0); for (let i = 0; i < n; i += step) { const a = 0.5 * (L[i] + Rr[i]), d = 0.5 * (L[i] - Rr[i]); pm += a * a; ps += d * d; } if (ps < 0.01 * pm) { L = new Float32Array(n); for (let i = 0; i < n; i++) L[i] = 0.5 * (ch[0][i] + Rr[i]); Rr = null; } }
            const mid = new Float32Array(n), side = new Float32Array(n);
            if (Rr) {
                for (let i = 0; i < n; i++) { mid[i] = 0.5 * (L[i] + Rr[i]); side[i] = 0.5 * (L[i] - Rr[i]); }
            } else {
                const d = Math.round(p.haas / 1000 * sr);
                const del = new Float32Array(n);
                for (let i = d; i < n; i++) del[i] = L[i - d];
                const hp = onePole(del, 250, sr, true);
                for (let i = 0; i < n; i++) { mid[i] = L[i]; side[i] = 0.55 * hp[i]; }
            }
            const lowSide = p.monoBelow > 20 ? onePole(side, p.monoBelow, sr, false) : null;
            const gSide = Rr ? w : Math.min(1.5, w);
            const sideOut = new Float32Array(n);
            for (let i = 0; i < n; i++) sideOut[i] = (side[i] - (lowSide ? lowSide[i] : 0)) * gSide;
            const l = new Float32Array(n), r = new Float32Array(n);
            for (let i = 0; i < n; i++) { l[i] = mid[i] + sideOut[i]; r[i] = mid[i] - sideOut[i]; }
            return { channels: [l, r] };
        }
    };

    // ---- Doubler ("chorus doubs") ----
    P.doubler = {
        id: "doubler", name: "VL Doubler", cat: "Space", icon: "p-doubler",
        blurb: "Makes it sound like the singer recorded it twice: thicker and bigger, great for choruses.",
        likeA: "Vocal doubling",
        easy: ["level", "spread"],
        params: [
            R("level", "Double level", -24, 0, 0.5, -8, " dB", { easyLabel: "How loud the doubles" }),
            R("spread", "Stereo spread", 0, 100, 1, 80, "%", { easyLabel: "Width" }),
            R("delay", "Offset", 8, 45, 1, 18, " ms", {}),
            R("detune", "Drift (detune)", 0, 20, 0.5, 6, " cents", {}),
            R("tone", "Tone (high cut)", 3000, 16000, 100, 9000, " Hz", {}),
            R("centre", "Original in the middle", 0, 100, 1, 100, "%", { easyLabel: "Keep the original in the middle" })
        ],
        presets: { "Default": {}, "Tight": { delay: 12, detune: 4, level: -10 }, "Big chorus": { delay: 26, detune: 9, level: -6, spread: 100 }, "Left + right pair (backing part)": { centre: 0, level: -3, delay: 16, detune: 6, spread: 85 } },
        async process(ch, sr, p) {
            const voices = [{ pan: -1, d: p.delay / 1000, f: 0.31 }, { pan: 1, d: (p.delay * 1.45) / 1000, f: 0.43 }];
            const depthSec = (Math.pow(2, p.detune / 1200) - 1) * 0.5;       // small pitch drift from a slowly moving delay
            const out = await runOffline(mono(ch) ? [mono(ch)] : ch, sr, 0.06, 2, (ctx, src) => {
                const sum = ctx.createGain();
                const dry = ctx.createGain(); dry.gain.value = (p.centre == null ? 100 : p.centre) / 100;
                const dryPan = ctx.createStereoPanner(); dryPan.pan.value = 0;
                src.connect(dry); dry.connect(dryPan); dryPan.connect(sum);
                voices.forEach((v) => {
                    const dl = ctx.createDelay(0.2); dl.delayTime.value = v.d;
                    const o = ctx.createOscillator(); o.frequency.value = v.f * 4; const og = ctx.createGain(); og.gain.value = Math.min(0.004, depthSec * 40);
                    o.connect(og); og.connect(dl.delayTime); o.start();
                    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = p.tone;
                    const g = ctx.createGain(); g.gain.value = dbLin(p.level);
                    const pn = ctx.createStereoPanner(); pn.pan.value = v.pan * p.spread / 100;
                    src.connect(dl); dl.connect(lp); lp.connect(g); g.connect(pn); pn.connect(sum);
                });
                return sum;
            });
            return { channels: out };
        }
    };

    // ---- Crowd (stack many copies) ----
    P.crowd = {
        id: "crowd", name: "VL Crowd", cat: "Creative", icon: "p-crowd",
        blurb: "Stacks many slightly different copies of the vocal to sound like a crowd singing back.",
        likeA: "Crowd / gang vocal stacking",
        easy: ["size", "level"],
        params: [
            R("size", "Crowd size", 3, 24, 1, 10, " voices", { easyLabel: "How many people" }),
            R("level", "Crowd level", -30, 0, 0.5, -10, " dB", { easyLabel: "How loud" }),
            R("looseness", "Looseness (timing)", 10, 160, 1, 70, " ms", {}),
            R("detune", "Pitch scatter", 0, 40, 1, 14, " cents", {}),
            R("spread", "Stereo spread", 0, 100, 1, 90, "%", {}),
            R("dry", "Keep original", 0, 100, 1, 100, "%", {})
        ],
        presets: { "Default": {}, "Small group": { size: 5, level: -9, looseness: 45 }, "Stadium": { size: 20, level: -7, looseness: 120, detune: 22 } },
        async process(ch, sr, p) {
            const rnd = mulberry(2026);
            const loose = p.looseness / 1000, tail = loose + 0.25;
            const m = mono(ch);
            const per = dbLin(p.level) / Math.sqrt(p.size);
            const out = await runOffline([m], sr, tail, 2, (ctx, src, buf) => {
                const sum = ctx.createGain();
                const dry = ctx.createGain(); dry.gain.value = p.dry / 100; src.connect(dry); dry.connect(sum);
                const rate0 = 1;
                for (let i = 0; i < p.size; i++) {
                    const s = ctx.createBufferSource(); s.buffer = buf;
                    const cents = (rnd() * 2 - 1) * p.detune;
                    s.playbackRate.value = Math.pow(2, cents / 1200) * rate0;
                    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 120 + rnd() * 260;
                    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3800 + rnd() * 5200;
                    const g = ctx.createGain(); g.gain.value = per * (0.6 + rnd() * 0.8);
                    const pn = ctx.createStereoPanner(); pn.pan.value = (rnd() * 2 - 1) * p.spread / 100;
                    s.connect(hp); hp.connect(lp); lp.connect(g); g.connect(pn); pn.connect(sum);
                    s.start(0.008 + rnd() * loose);
                }
                return sum;
            });
            return { channels: out };
        }
    };

    // ---- Reverb ----
    P.reverb = {
        id: "reverb", name: "VL Hall", cat: "Space", icon: "p-reverb",
        blurb: "Puts the vocal in a room. Keep the lows and harsh highs of the reverb trimmed so the mix stays clean.",
        likeA: "Pro-R style",
        easy: ["mix", "decay"],
        params: [
            R("mix", "Reverb amount", 0, 100, 1, 25, "%", { easyLabel: "How much reverb" }),
            R("decay", "Space (decay)", 0.3, 6, 0.01, 2.04, " s", { easyLabel: "Room size" }),
            R("predelay", "Predelay", 0, 200, 1, 30, " ms", { easyLabel: "Keeps the voice clear" }),   // past ~40 ms the room is heard as a separate repeat, not as space
            R("size", "Early reflections", 0, 1, 0.01, 0.5, "", {}),
            R("lowMul", "Bass decay ×", 0.2, 1.8, 0.01, 0.8, "", {}),
            R("highMul", "Treble decay ×", 0.1, 1.2, 0.01, 0.45, "", {}),
            R("midBoost", "Mid glow (650 Hz)", -6, 8, 0.5, 3, " dB", {}),
            R("highDip", "Soften highs (8 kHz)", 0, 12, 0.5, 4, " dB", {}),
            R("hp", "Reverb low cut", 20, 600, 1, 200, " Hz", {}),
            R("lp", "Reverb high cut", 2000, 20000, 50, 8000, " Hz", {}),
            R("width", "Width", 0, 1, 0.01, 0.9, "", {}),
            S("ret", "Mode", ["insert", "return (wet only)"], "insert", {})
        ],
        presets: {
            "Default": {}, "Rich hall": {}, "Vocal plate": { decay: 1.3, predelay: 30, lowMul: 0.7, highMul: 0.55, mix: 22 },
            "Tight room": { decay: 0.6, predelay: 12, mix: 15, highMul: 0.6 }, "Big & airy": { decay: 3.4, predelay: 80, mix: 30, highMul: 0.6 }
        },
        async process(ch, sr, p) {
            const ir = makeIR(sr, p);
            const tail = ir[0].length / sr;
            const wetOnly = p.ret && String(p.ret).indexOf("return") === 0;
            // v2.44.0: a stereo input used to be summed to mono BEFORE anything else, so the dry signal came out identical in both channels and any width
            // the Imager, Doubler or a chorus had just given a backing part was thrown away (measured: side energy -3.9 dB before the Hall, -18.4 dB after).
            // Now the dry signal keeps its channels and only the SEND to the reverb is the mono sum, so the reverb sounds exactly as before.
            // A mono (or identical-channel) input comes out the same as it always did.
            const out = await runOffline(ch.length > 1 ? ch : [mono(ch)], sr, tail, 2, (ctx, src) => {
                const sum = ctx.createGain();
                if (!wetOnly) { const d = ctx.createGain(); d.gain.value = 1; src.connect(d); d.connect(sum); }
                const send = ctx.createGain(); send.channelCount = 1; send.channelCountMode = "explicit"; send.channelInterpretation = "speakers"; src.connect(send);
                const conv = ctx.createConvolver(); conv.normalize = false;
                const ib = ctx.createBuffer(2, ir[0].length, sr); ib.copyToChannel(ir[0], 0); ib.copyToChannel(ir[1], 1);
                conv.buffer = ib;
                const w = ctx.createGain(); w.gain.value = wetOnly ? p.mix / 100 : p.mix / 100 * 0.35;
                send.connect(conv); conv.connect(w); w.connect(sum);
                return sum;
            });
            return { channels: out };
        }
    };

    // ---- Echo / delay (with "tail-end throw") ----
    P.delay = {
        id: "delay", name: "VL Echo", cat: "Space", icon: "p-delay",
        blurb: "Repeats that trail off. 'Enter at' makes the echo only appear near the END of your selection, for tail-end spice.",
        likeA: "Delay + volume automation",
        easy: ["mix", "enter"],
        params: [
            R("mix", "Echo amount", 0, 100, 1, 35, "%", { easyLabel: "How loud the echoes" }),
            R("enter", "Enter at (throw)", 0, 95, 1, 65, "% of selection", { easyLabel: "Echo starts at…" }),
            S("sync", "Time", ["1/4", "1/8", "1/8 dotted", "1/16", "free"], "1/8 dotted", {}),
            R("time", "Free time", 40, 900, 1, 300, " ms", {}),
            R("fb", "Repeats", 0, 85, 1, 38, "%", {}),
            R("hp", "Echo low cut", 50, 1500, 5, 350, " Hz", {}),
            R("lp", "Echo high cut", 1500, 16000, 50, 5500, " Hz", {}),
            R("pingpong", "Ping-pong", 0, 100, 1, 70, "%", {})
        ],
        presets: { "Default": {}, "Tail-end throw": { enter: 70, mix: 40 }, "Whole-phrase slap": { enter: 0, sync: "1/16", fb: 18, mix: 22 }, "Dreamy": { enter: 0, sync: "1/4", fb: 55, mix: 30 } },
        process(ch, sr, p, env) {
            const bpm = (env && env.bpm) || 100, beat = 60000 / bpm;
            const ms = { "1/4": beat, "1/8": beat / 2, "1/8 dotted": beat * 0.75, "1/16": beat / 4 }[p.sync] || p.time;
            const d = Math.max(8, Math.round(ms / 1000 * sr)), fb = p.fb / 100;
            const n0 = ch[0].length, tail = fb > 0 ? Math.min(5, (ms / 1000) * (Math.log(0.002) / Math.log(Math.max(0.05, fb)))) : ms / 1000;
            const n = n0 + Math.round(tail * sr), m = mono(ch);
            const send = new Float32Array(n);
            const dur = n0 / sr, tStart = dur * p.enter / 100, ramp = Math.min(0.3, Math.max(0.04, dur * 0.12));
            for (let i = 0; i < n0; i++) {
                let g = 1;
                if (p.enter > 0) { const u = clamp((i / sr - tStart) / ramp, 0, 1); g = u * u * (3 - 2 * u); }
                send[i] = m[i] * g;
            }
            const hpC = bqCoef("hp", p.hp, sr, 0.7071), lpC = bqCoef("lp", p.lp, sr, 0.7071);
            const fl = bqRun(bqRun(send, hpC), lpC);
            const pp = p.pingpong / 100, g = p.mix / 100;
            const yL = new Float32Array(n), yR = new Float32Array(n);
            for (let i = d; i < n; i++) {                       // echoes bounce left, right, left ...
                yL[i] = fl[i - d] + fb * yR[i - d];
                yR[i] = fb * yL[i - d];
            }
            const dryL = ch[0], dryR = ch.length > 1 ? ch[1] : ch[0];
            const L = new Float32Array(n), Rr = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                const c = 0.5 * (yL[i] + yR[i]);
                L[i] = (i < n0 ? dryL[i] : 0) + g * (pp * yL[i] + (1 - pp) * c);
                Rr[i] = (i < n0 ? dryR[i] : 0) + g * (pp * yR[i] + (1 - pp) * c);
            }
            return { channels: [L, Rr] };
        }
    };

    // ---- Orbit (slow auto-pan / AM / FM movement) ----
    P.orbit = {
        id: "orbit", name: "VL Orbit", cat: "Creative", icon: "p-orbit",
        blurb: "Slowly moves the vocal around the stereo field. Best heard on headphones.",
        likeA: "MondoMod style",
        easy: ["rate", "rotation"],
        params: [
            R("rate", "Speed", 0.05, 6, 0.01, 0.2, " Hz", { easyLabel: "How fast it moves" }),
            R("rotation", "Rotation range", 0, 180, 1, 120, "°", { easyLabel: "How far it travels" }),
            R("am", "AM depth (volume wobble)", 0, 100, 1, 50, "", {}),
            R("amPhase", "AM phase", 0, 360, 1, 270, "°", {}),
            R("fm", "FM depth (pitch wobble)", 0, 100, 1, 50, "", {}),
            R("fmPhase", "FM phase", 0, 360, 1, 180, "°", {}),
            S("shape", "Waveform", ["sine", "triangle", "saw", "square"], "sine", {}),
            R("mix", "Mix", 0, 100, 1, 100, "%", {})
        ],
        presets: { "Default": {}, "Gentle drift": { am: 15, fm: 10, rotation: 80, rate: 0.12 }, "Wobbly": { rate: 0.8, fm: 70, am: 60 } },
        process(ch, sr, p) {
            const n = ch[0].length, L0 = ch[0], R0 = ch.length > 1 ? ch[1] : ch[0];
            const l = new Float32Array(n), r = new Float32Array(n);
            const w = TAU * p.rate / sr, amP = p.amPhase * Math.PI / 180, fmP = p.fmPhase * Math.PI / 180;
            const amD = p.am / 100 * 0.5, fmMax = (p.fm / 100) * 0.0025 * sr, panR = Math.min(1, p.rotation / 180), mix = p.mix / 100;
            const base = Math.ceil(fmMax) + 2;
            const rd = (x, pos) => { const k = Math.floor(pos); if (k < 0) return 0; const f = pos - k; return x[k] * (1 - f) + (x[k + 1] === undefined ? 0 : x[k + 1]) * f; };
            for (let i = 0; i < n; i++) {
                const ph = w * i;
                const am = 1 - amD * (1 + lfo(p.shape, ph + amP));
                const dl = base + fmMax * lfo(p.shape, ph + fmP);
                const a = rd(L0, i - dl), b = rd(R0, i - dl);
                const pos = panR * lfo(p.shape, ph), th = (pos + 1) * Math.PI / 4, gl = Math.cos(th) * Math.SQRT2, gr = Math.sin(th) * Math.SQRT2;
                const m = 0.5 * (a + b);
                l[i] = L0[i] * (1 - mix) + m * am * gl * mix;
                r[i] = R0[i] * (1 - mix) + m * am * gr * mix;
            }
            return { channels: [l, r] };
        }
    };

    // ---- Voice change ----
    P.voice = {
        id: "voice", name: "VL Voice Change", cat: "Creative", icon: "p-voice",
        blurb: "Shifts the pitch of a chopped phrase. 'Same voice' keeps it sounding like you; 'Character' changes the voice itself (chipmunk / deep).",
        likeA: "Sampler pitch / time-stretch",
        easy: ["semi", "mode"],
        params: [
            R("semi", "Pitch", -12, 12, 0.5, 5, " st", { easyLabel: "Up / down" }),
            S("mode", "Style", ["same voice", "character"], "character", { easyLabel: "Style" }),
            R("mix", "Mix", 0, 100, 1, 100, "%", {})
        ],
        presets: { "Default": {}, "Chipmunk": { semi: 7, mode: "character" }, "Deep": { semi: -5, mode: "character" }, "Octave up (same voice)": { semi: 12, mode: "same voice" } },
        async process(ch, sr, p) {
            let wet;
            if (p.mode === "same voice") {
                const r = await runTask("shiftConst", { channels: ch, sr, cents: p.semi * 100 });
                wet = r.channels;
            } else {
                const ratio = Math.pow(2, p.semi / 12);
                wet = ch.map((c) => { const target = c.length; const rs = resample(c, ratio); const st = wsola(rs, sr, ratio); const o = new Float32Array(target); o.set(st.subarray(0, Math.min(target, st.length))); return o; });
            }
            const w = p.mix / 100;
            return { channels: wet.map((c, i) => { const d = ch[i]; const o = new Float32Array(c.length); for (let k = 0; k < o.length; k++) o[k] = (d[k] || 0) * (1 - w) + c[k] * w; return o; }) };
        }
    };

    // ---- Resonance: natural double + one soft echo + ghost harmony (the maths lives in resonance.js, shared with the Pipeline) ----
    P.resonance = {
        id: "resonance", name: "VL Resonance", cat: "Space", icon: "p-resonance",
        blurb: "A shimmer layer under the voice: a natural double, one soft echo that never keeps repeating, and a faint ghost harmony. It sounds like the singer sang it again.",
        likeA: "Voloco-style resonance",
        easy: ["amount", "halo"],
        params: [
            R("amount", "Shimmer", 0, 200, 1, 100, "%", { easyLabel: "How much shimmer" }),
            S("halo", "Ghost harmony", ["octave", "third", "fifth", "off"], "octave", { easyLabel: "Ghost harmony" }),
            R("dblDelay", "Double offset", 10, 45, 1, 20, " ms", {}),
            R("dblDrift", "Double drift", 0, 15, 0.5, 6, " cents", {}),
            R("dblBelow", "Double level (dB under voice)", 6, 30, 0.5, 14, " dB", {}),
            R("echoTime", "Echo time", 40, 220, 1, 100, " ms", {}),
            R("echoBelow", "Echo level (dB under voice)", 8, 34, 0.5, 18, " dB", {}),
            R("haloBelow", "Ghost level (dB under voice)", 8, 34, 0.5, 19, " dB", {}),
            R("tone", "Layer tone (high cut)", 3000, 12000, 100, 7500, " Hz", {})
        ],
        presets: {
            "Default": {}, "Subtle halo": { amount: 65 }, "Airy octave": { halo: "octave", haloBelow: 16 },
            "Faint chord (third)": { halo: "third" }, "Double + echo only": { halo: "off" }, "Bold": { amount: 150 }
        },
        async process(ch, sr, p, env) {
            const RS = root.VLResonance;
            if (!RS || !RS.ready() || p.amount <= 0) return { channels: copy(ch) };
            const shift = -20 * Math.log10(Math.max(p.amount, 1) / 100);        // more shimmer = a smaller "dB under the voice"
            const params = { dblOn: true, dblDelay: p.dblDelay, dblDrift: p.dblDrift, dblBelow: p.dblBelow + shift, dblLp: p.tone,
                echoOn: true, echoTime: p.echoTime, echoBelow: p.echoBelow + shift, echoLp: Math.max(2000, p.tone - 700),
                halo: p.halo, haloBelow: p.haloBelow + shift, haloLp: p.tone, haloHaas: 11 };
            let halo = null;
            if (p.halo !== "off") {
                const key = env && env.key;
                if (p.halo === "octave" || !key) halo = (await runTask("shiftConst", { channels: ch, sr, cents: 1200 })).channels;
                else halo = (await runTask("harmonize", { channels: ch, sr, options: { rootPc: key.rootPc, scale: key.scale, refCents: key.refCents || 0, degrees: RS.DEGREES[p.halo] || 2, retuneMs: 25 } })).channels;
            }
            const layer = RS.buildAsync ? await RS.buildAsync(ch, sr, params, halo) : RS.build(ch, sr, params, halo);      // (v2.26.2) hands control back along the way
            const n = layer.channels[0].length, dry = ch.length > 1 ? ch : [ch[0], ch[0]];
            const L = new Float32Array(n), Rr = new Float32Array(n);
            for (let i = 0; i < n; i++) { L[i] = (i < dry[0].length ? dry[0][i] : 0) + layer.channels[0][i]; Rr[i] = (i < dry[1].length ? dry[1][i] : 0) + layer.channels[1][i]; if ((i & 1048575) === 0 && root.VLYield) await root.VLYield(); }
            return { channels: [L, Rr] };
        }
    };

    const ORDER = ["tune", "pitchedit", "gate", "harmony", "deess", "eq", "match", "comp", "sat", "voice", "doubler", "resonance", "crowd", "imager", "orbit", "delay", "reverb", "level", "limit"];

    function defaults(id) {
        const pl = P[id], o = {};
        pl.params.forEach((q) => { o[q.k] = q.def; });
        if (pl.hidden) Object.assign(o, JSON.parse(JSON.stringify(pl.hidden)));
        return o;
    }
    function withPreset(id, name) {
        const base = defaults(id), pr = P[id].presets && P[id].presets[name];
        return Object.assign(base, pr || {});
    }

    // Run a whole chain. onStep(i) lets the rack cache per step.
    async function runChain(channels, sr, chain, env, cache, key0) {
        let cur = channels, key = key0 || "in", reused = 0;
        for (let i = 0; i < chain.length; i++) {
            const pl = chain[i];
            if (pl.bypass) continue;
            if (env && env.signal && env.signal.aborted) { const c = new Error("Cancelled"); c.cancelled = true; throw c; }      // (v2.26.2) Cancel: stop between plugins, nothing is baked yet
            const def = P[pl.type];
            key = key + ">" + pl.type + JSON.stringify(pl.params);
            if (cache && cache[i] && cache[i].key === key) { cur = cache[i].channels; reused++; continue; }
            if (cache) cache.length = Math.min(cache.length, i);
            const p = Object.assign({}, pl.params);
            const r = await def.process(cur, sr, p, env || {});
            cur = r.channels;
            if (cache) cache[i] = { key, channels: cur, info: r.info };
        }
        return { channels: cur, reused };
    }

    root.VLFx = { P, ORDER, NOTE_NAMES, SCALE_OPTS, defaults, withPreset, runChain, runTask, schedStats, schedReset, workerLimit: maxWorkers, byteBudget, util: { dbLin, linDb, rms, peak, mono, copy, stereo, padTo, bqCoef, bqRun, clamp, mulberry, mixInto } };
})(typeof window !== "undefined" ? window : globalThis);
