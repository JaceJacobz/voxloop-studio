"use strict";
// Long songs (v2.26.2): the same answers, sooner, with a progress bar and a way to stop.
//   1. the engine scheduler: at most N workers at once, a memory allowance for the audio they hold, cancel while queued and while running,
//      a slice of a big buffer is not copied whole, a failing worker falls back to running here
//   2. planning several takes side by side gives EXACTLY the plan that planning them one at a time gives, and the progress moves forward only
//   3. Cancel stops the planning; the hum check and the EQ measurement give the same numbers when they hand control back as when they do not
// A regression check with synthetic material and a pretend worker; the real timing is measured in a browser (tests/e2e/speed.js).
const fs = require("fs"), path = require("path"), vm = require("vm"), S = require("./synth-voice"), SB = require("./synth-beat");
const g = globalThis; g.window = g; g.self = g;
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), { filename: f });
load("pitchcorrect.js"); g.createTuneEngine = createTuneEngine;
["fxrack-dsp.js", "yield.js", "studio.js", "vlclean.js", "voiceid.js", "phrasebrain.js", "autopolicy.js", "passages.js", "fxbrain.js"].forEach(load);
const Fx = g.VLFx, U = Fx.util, Brain = g.VLBrain, SR = 44100;
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ============================================================== 1. the scheduler, with a pretend Worker
const W = { live: 0, peak: 0, made: 0, posted: [], killed: 0, mode: "echo" };
class MockWorker {
    constructor() { W.made++; W.live++; W.peak = Math.max(W.peak, W.live); this.dead = false; }
    postMessage(msg) {
        W.posted.push(msg);
        if (W.mode === "fail") { setTimeout(() => { if (!this.dead && this.onerror) this.onerror({}); }, 5); return; }
        setTimeout(() => { if (this.dead) return; this.onmessage({ data: { result: { echo: msg.task + ":" + msg.args.tag } } }); }, msg.args.delay || 30);
    }
    terminate() { if (!this.dead) { this.dead = true; W.live--; W.killed++; } }
}
const realWorker = g.Worker, realBlob = g.Blob, realCreate = g.URL && g.URL.createObjectURL;
const mockOn = () => { g.Worker = MockWorker; g.Blob = g.Blob || function () {}; g.URL.createObjectURL = () => "blob:mock"; };
const mockOff = () => { g.Worker = realWorker; g.Blob = realBlob; if (realCreate) g.URL.createObjectURL = realCreate; };
const reset = () => { W.live = 0; W.peak = 0; W.made = 0; W.posted = []; W.killed = 0; W.mode = "echo"; Fx.schedReset(); };
const job = (tag, delay, samples, opts) => Fx.runTask("analyze", { mono: new Float32Array(samples || 1000), sr: SR, tag, delay }, opts);

(async () => {
    mockOn();
    // ---- a cap on how many run at once, and every task still comes back with ITS OWN answer
    reset(); g.VL_TASK_CONCURRENCY = 2; delete g.VL_TASK_BYTES;
    let t0 = Date.now();
    let res = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => job("t" + i, 40)));
    let took = Date.now() - t0;
    check("scheduler: no more than the allowed number of workers run at once", W.peak === 2, "peak " + W.peak + " of 2");
    check("scheduler: every task gets its own answer, in order", res.every((r, i) => r.echo === "analyze:t" + (i + 1)), res.map((r) => r.echo).join(" "));
    check("scheduler: running two at a time is faster than one at a time", took < 6 * 40 * 0.8, took + " ms for 6 x 40 ms");
    check("scheduler: nothing is left running or waiting", Fx.schedStats().running === 0 && Fx.schedStats().queued === 0 && W.live === 0);

    reset(); g.VL_TASK_CONCURRENCY = 1;
    await Promise.all([1, 2, 3].map((i) => job("s" + i, 10)));
    check("scheduler: with one allowed it runs strictly one after the other", W.peak === 1, "peak " + W.peak);

    // ---- the memory allowance: big takes wait for each other, small ones do not; a take bigger than the whole allowance still runs (alone)
    reset(); g.VL_TASK_CONCURRENCY = 3; g.VL_TASK_BYTES = 1000000;
    await Promise.all([1, 2, 3, 4].map((i) => job("b" + i, 20, 400000)));                   // 400000 samples = 1.6 MB, x2 > the allowance
    check("memory: a take bigger than the allowance runs alone, and all of them finish", W.peak === 1 && W.made === 4, "peak " + W.peak + ", made " + W.made);
    reset();
    await Promise.all([1, 2, 3, 4, 5, 6].map((i) => job("m" + i, 20, 50000)));              // 200 KB x2 = 400 KB each: two fit in 1 MB, three do not
    check("memory: small takes run side by side up to the allowance", W.peak === 2, "peak " + W.peak);
    delete g.VL_TASK_BYTES;

    // ---- cancel
    reset(); g.VL_TASK_CONCURRENCY = 1;
    const c1 = new AbortController();
    const a = job("A", 60), b = job("B", 60, 1000, { signal: c1.signal }).then(() => "ran", (e) => (e && e.cancelled ? "cancelled" : "other:" + e));
    await sleep(10); c1.abort();
    check("cancel: a task that is still waiting is dropped, and never starts a worker", (await b) === "cancelled" && W.made === 1);
    check("cancel: the one that was running is not disturbed", (await a).echo === "analyze:A");

    reset(); g.VL_TASK_CONCURRENCY = 1;
    const c2 = new AbortController();
    const run = job("R", 200, 1000, { signal: c2.signal }).then(() => "ran", (e) => (e && e.cancelled ? "cancelled" : "other:" + e));
    const next = job("N", 10);
    await sleep(20); c2.abort();
    check("cancel: a task that is running is stopped (its worker is terminated) and says it was cancelled", (await run) === "cancelled" && W.killed >= 1);
    check("cancel: the next task in line then starts and finishes", (await next).echo === "analyze:N");
    check("cancel: nothing is left running or waiting afterwards", Fx.schedStats().running === 0 && W.live === 0, JSON.stringify(Fx.schedStats()));
    reset();
    const c3 = new AbortController(); c3.abort();
    const pre = await job("P", 10, 1000, { signal: c3.signal }).then(() => "ran", (e) => (e && e.cancelled ? "cancelled" : "other"));
    check("cancel: an already-cancelled task never starts", pre === "cancelled" && W.made === 0);

    // ---- what goes to a worker
    reset(); g.VL_TASK_CONCURRENCY = 2;
    const big = new Float32Array(100000); big.fill(0.5);
    const view = big.subarray(20000, 30000);
    await Fx.runTask("analyze", { mono: view, sr: SR, tag: "v", delay: 5 });
    const sent = W.posted[0].args.mono;
    check("worker: a slice of a big buffer is sent as just the slice, not the whole buffer", sent.length === 10000 && sent.buffer.byteLength === 40000, sent.buffer.byteLength + " bytes");
    check("worker: the original is left alone", big.length === 100000 && view.length === 10000 && view[0] === 0.5);
    reset();
    const whole = new Float32Array(5000);
    await Fx.runTask("analyze", { mono: whole, sr: SR, tag: "w", delay: 5 });
    check("worker: a whole buffer is sent as it is (no extra copy made first)", W.posted[0].args.mono === whole);

    // ---- a worker that cannot start: the engine runs here instead, and the slot is given back
    reset(); W.mode = "fail";
    const tone = new Float32Array(SR); for (let i = 0; i < tone.length; i++) tone[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / SR);
    const fb = await Fx.runTask("analyze", { mono: tone, sr: SR, rootPc: 9, scale: "minor" });
    check("fallback: when the worker fails, the task is done here and still gives an answer", !!fb && fb.midi && fb.midi.length > 10, fb && fb.midi ? fb.midi.length + " frames" : "no result");
    check("fallback: the slot is given back", Fx.schedStats().running === 0);
    mockOff(); delete g.VL_TASK_CONCURRENCY; delete g.VL_TASK_BYTES;

    // ---- reading the pitch once: the note planner and a second key reading give exactly the same answers from a saved track as from the audio
    {
        const mkTone = (secs) => { const x = new Float32Array(Math.round(secs * SR)); for (let i = 0; i < x.length; i++) { const t = i / SR, f = 220 * Math.pow(2, Math.floor(t * 2.5) / 12 * 1.7); x[i] = 0.3 * Math.sin(2 * Math.PI * f * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t)); } return x; };
        const mono = mkTone(5);
        const first = await Fx.runTask("analyze", { mono, sr: SR, rootPc: 9, scale: "minor" });
        const j = (o) => JSON.stringify(o, (k, v) => (v && v.length != null && typeof v !== "string" && ArrayBuffer.isView(v) ? Array.from(v).map((n) => Math.round(n * 1e6) / 1e6) : typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v));
        const viaAudio = await Fx.runTask("planNotes", { mono, sr: SR, rootPc: 9, scale: "minor", refCents: 0, leaveCents: 22 });
        const viaTrack = await Fx.runTask("planNotes", { track: { midi: first.midi, hop: first.hop }, sr: SR, rootPc: 9, scale: "minor", refCents: 0, leaveCents: 22 });
        check("reuse: the note plan from a saved pitch track is exactly the plan from the audio", j(viaAudio) === j(viaTrack) && viaAudio.total > 2, viaAudio.total + " notes");
        const other = await Fx.runTask("analyze", { mono, sr: SR, rootPc: 2, scale: "major" });
        const otherT = await Fx.runTask("analyze", { track: { midi: first.midi, hop: first.hop }, sr: SR, rootPc: 2, scale: "major" });
        check("reuse: a second key reading from the saved track is exactly the one from the audio", j(other) === j(otherT) && other.midi.length === otherT.midi.length);
        check("reuse: the saved track was not used up (still readable afterwards)", first.midi.length > 100 && !isNaN(first.midi.find((v) => !isNaN(v))));
    }

    // ============================================================== 2. the same plan, side by side or one by one
    const buf = (chs, sr) => ({ numberOfChannels: chs.length, sampleRate: sr, length: chs[0].length, duration: chs[0].length / sr, getChannelData: (i) => chs[Math.min(i, chs.length - 1)] });
    const V = (plan, seed, o) => S.render(plan, Object.assign({ seed, lpk: 0.9, breath: 0.06 }, o || {})).x;
    const rmsDb = (x) => { let s = 0, n = 0; for (let i = 0; i < x.length; i++) { const v = x[i] * x[i]; if (v > 1e-8) { s += v; n++; } } return 10 * Math.log10(s / Math.max(1, n) + 1e-12); };
    const norm = (x, db) => { const k = Math.pow(10, (db - rmsDb(x)) / 20); return Float32Array.from(x, (v) => v * k); };
    const lp = (x, hz, n) => { let y = x; for (let k = 0; k < n; k++) y = U.bqRun(y, U.bqCoef("lp", hz, SR, 0.7)); return y; };
    const cat = (parts, gap) => { const tot = parts.reduce((a, p) => a + p.length + Math.round(gap * SR), 0), y = new Float32Array(tot); let at = 0; parts.forEach((p) => { y.set(p, at); at += p.length + Math.round(gap * SR); }); return y; };
    const nt = (m, secs, seed, o, v) => V([{ t0: 0.05, dur: secs, vowel: v || 0, hz: (t) => S.midiHz(m + 0.2 * Math.sin(2 * Math.PI * 5.5 * t)) }], seed, o);
    const DEG = [0, 2, 3, 5, 7, 5, 3, 2, 0, 3, 7, 12, 10, 7, 5, 3, 0, 2, 3, 5];
    function melody(root, shift, seed, o) {
        const plan = []; let t = 0.2;
        DEG.forEach((d, i) => { const m = root + d + shift; plan.push({ t0: t, dur: 0.55, vowel: (i + (seed % 3)) % 5, hz: (tt) => S.midiHz(m + 0.18 * Math.sin(2 * Math.PI * 5.5 * tt)) }); t += 0.62; });
        return V(plan, seed, Object.assign({ lpk: 0.35 }, o || {}));
    }
    const lane = (id, name, type, y) => ({ id, name, type, clips: [{ id: id + "c", name: name + " take", buffer: buf([y], SR), start: 0, duration: y.length / SR }] });
    const bt = SB.render({ bpm: 100, pattern: "afroOffbeat", prog: "minor4", bars: 12, seed: 3 }), beatBuf = buf(bt.channels, bt.sr);
    g.VLStudioKnownBeat = { buffer: beatBuf, bpm: 100, key: "A minor" };

    const sung = norm(V(S.sung(200, 7, 6), 7, { breath: 0.06 }), -22), sung2 = norm(V(S.sung(200, 9, 5), 9, { breath: 0.06 }), -22);
    const hum = norm(lp(nt(55, 2.2, 2, { lpk: 0.9, breath: 0.02 }, 2), 800, 2), -22);
    const fal = norm(nt(67, 0.9, 4, { lpk: 0.22, breath: 0.07 }), -34);
    const mk = () => [
        lane("L1", "Lead", "main", melody(57, 0, 5)),
        lane("L2", "Harmony", "harmony", melody(57, 4, 6)),
        lane("L3", "Verse two", "main", cat([hum, sung, fal, sung2], 0.35)),           // has parts that sound different
        lane("L4", "Ad-lib", "main", melody(57, 0, 7))
    ];
    const strip = (plan) => JSON.stringify(plan.lanes, (k, v) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v));

    const seq1 = await Brain.planProject(mk(), beatBuf, { style: "polished", parallel: 1 });
    const seq2 = await Brain.planProject(mk(), beatBuf, { style: "polished", parallel: 1 });
    const par = await Brain.planProject(mk(), beatBuf, { style: "polished", parallel: 4 });
    check("plan: the planning is repeatable (the check below means something)", strip(seq1) === strip(seq2));
    check("plan: planning four takes side by side gives exactly the plan planning them one by one gives", strip(seq1) === strip(par), strip(seq1).length + " vs " + strip(par).length + " characters");
    check("plan: the takes stay in the order of the lanes", par.lanes.map((e) => e.laneName).join() === "Lead,Harmony,Verse two,Ad-lib", par.lanes.map((e) => e.laneName).join());
    check("plan: the take with parts still has its parts, and the harmony still counts as one", !!par.lanes[2].parts && par.lanes[2].parts.length > 1 && par.lanes[1].role === "harmony", "parts " + (par.lanes[2].parts || []).length + ", role " + par.lanes[1].role);

    // ---- progress
    const steps = []; const ticks = [];
    await Brain.planProject(mk(), beatBuf, { style: "polished", parallel: 3, onStep: (s) => steps.push(s), onProgress: (n) => ticks.push(n) });
    let mono = true; for (let i = 1; i < steps.length; i++) if (steps[i].frac < steps[i - 1].frac - 1e-9) mono = false;
    check("progress: it never goes backwards", mono && steps.length > 6, steps.length + " updates");
    check("progress: it starts near 0 and gets close to the end", steps[0].frac < 0.05 && steps[steps.length - 1].frac > 0.85, steps[0].frac.toFixed(2) + " -> " + steps[steps.length - 1].frac.toFixed(2));
    check("progress: every update names what is being done", steps.every((s) => typeof s.label === "string" && s.label.length > 5), steps.slice(0, 3).map((s) => s.label).join(" | "));
    check("progress: the older per-lane callback still fires (one per take, plus harmony and parts)", ticks.length >= 4, ticks.length + " calls");

    // ============================================================== 3. cancel, and the same numbers with or without breathing room
    const ctl = new AbortController(); let seen = 0;
    const stopped = await Brain.planProject(mk(), beatBuf, { style: "polished", parallel: 2, signal: ctl.signal, onStep: () => { if (++seen === 3) ctl.abort(); } }).then(() => "finished", (e) => (e && e.cancelled ? "cancelled" : "other:" + (e && e.message)));
    check("cancel: tapping Cancel while it listens stops the planning with a 'cancelled' error", stopped === "cancelled", stopped);
    const ctl2 = new AbortController(); ctl2.abort();
    const never = await Brain.planProject(mk(), beatBuf, { style: "polished", signal: ctl2.signal }).then(() => "finished", (e) => (e && e.cancelled ? "cancelled" : "other"));
    check("cancel: if it was cancelled before it began, it does not do the work", never === "cancelled");
    const after = await Brain.planProject(mk(), beatBuf, { style: "polished", parallel: 2 });
    check("cancel: the next run is not affected by the one that was stopped", strip(after) === strip(seq1));

    const take = norm(melody(57, 0, 5), -22), hummy = Float32Array.from(take, (v, i) => v + 0.004 * Math.sin(2 * Math.PI * 50 * i / SR) + 0.0015 * Math.sin(2 * Math.PI * 100 * i / SR));
    const sync = Brain.measureVocal([hummy], SR), asy = await Brain.measureVocalAsync([hummy], SR);
    const same = (x, y) => JSON.stringify(x, (k, v) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v)) === JSON.stringify(y, (k, v) => (typeof v === "number" ? Math.round(v * 1e9) / 1e9 : v));
    check("measure: handing control back along the way changes none of the numbers", same(sync, asy));
    check("measure: the 50 Hz hum is still found, at the same strength", !!sync.hum && sync.hum.hz === 50 && asy.hum && Math.abs(asy.hum.strengthDb - sync.hum.strengthDb) < 1e-9, sync.hum ? sync.hum.hz + " Hz, " + sync.hum.strengthDb.toFixed(1) + " dB" : "none");
    check("measure: a clean take still has no hum", Brain.measureVocal([take], SR).hum === null);
    const eng = g.VLStudio && g.VLStudio.engine;
    if (eng && eng.bandSpectrumSteps) { const g1 = eng.bandSpectrumSteps([take], SR); let n = 0, r; while (!(r = g1.next()).done) n++; check("measure: the EQ measurement hands control back along the way and gives the same bands", same(r.value, eng.bandSpectrum([take], SR)), n + " pauses"); }

    // ============================================================== 4. putting a processed piece back into a take (bake), and the resonance layer
    {
        // the way bake() did it before v2.26.2, sample by sample
        const reference = (rc, oc, s0, segLen, outLen, n0, fade) => {
            for (let i = 0; i < outLen; i++) {
                const idx = s0 + i;
                if (i < segLen) { let w = 1; if (s0 > 0 && i < fade) w = i / fade; else if (i > segLen - fade && s0 + segLen < n0) w = (segLen - i) / fade; rc[idx] = rc[idx] * (1 - w) + oc[i] * w; } else rc[idx] += oc[i];
            }
        };
        const rnd = U.mulberry(99); let cases = 0, same2 = 0;
        const arr = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = rnd() * 2 - 1; return a; };
        for (let k = 0; k < 400; k++) {
            const n0 = 50 + Math.floor(rnd() * 3000), s0 = rnd() < 0.3 ? 0 : Math.floor(rnd() * n0 * 0.9), segLen = Math.max(1, Math.min(n0 - s0, Math.floor(rnd() * n0))), whole = rnd() < 0.25;
            const outLen = whole ? segLen : segLen + (rnd() < 0.5 ? 0 : Math.floor(rnd() * 400)), fade = 2 + Math.floor(rnd() * 300), newLen = Math.max(n0, s0 + outLen);
            const base = arr(n0), a = new Float32Array(newLen), b = new Float32Array(newLen); a.set(base); b.set(base);
            const oc = arr(outLen); reference(a, oc, s0, segLen, outLen, n0, fade); U.mixInto(b, oc, s0, segLen, outLen, n0, fade);
            cases++; let eq = true; for (let i = 0; i < newLen; i++) if (a[i] !== b[i]) { eq = false; break; } if (eq) same2++;
        }
        check("bake: putting a piece back gives exactly the same samples as the old sample-by-sample way (400 random cuts, tails and fades)", same2 === cases, same2 + " of " + cases);
        const big = new Float32Array(SR * 60 * 4), piece = new Float32Array(SR * 60 * 4); const tt = Date.now(); U.mixInto(big, piece, 0, big.length, piece.length, big.length, 264);
        check("bake: a 4-minute take is put back in well under half a second", Date.now() - tt < 500, (Date.now() - tt) + " ms");

        const RS = g.VLResonance;
        if (!RS) { try { load("resonance.js"); } catch (e) { /* needs nothing else */ } }
        const RS2 = g.VLResonance;
        if (RS2 && RS2.buildAsync) {
            const x = new Float32Array(SR * 3); for (let i = 0; i < x.length; i++) x[i] = 0.3 * Math.sin(2 * Math.PI * 220 * i / SR) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 2 * i / SR));
            const p = { dblOn: true, dblDelay: 20, dblDrift: 12, dblBelow: 12, dblLp: 6000, echoOn: true, echoTime: 180, echoBelow: 16, echoLp: 4000, halo: "off", haloBelow: 14, haloLp: 6000, haloHaas: 11 };
            const A = RS2.build([x], SR, p, null), B2 = await RS2.buildAsync([x], SR, p, null);
            let eq = A.channels[0].length === B2.channels[0].length; for (let c = 0; c < 2 && eq; c++) for (let i = 0; i < A.channels[c].length; i++) if (A.channels[c][i] !== B2.channels[c][i]) { eq = false; break; }
            check("resonance: the layer made while handing control back is sample for sample the layer made in one go", eq);
        }
    }

    console.log(bad ? bad + " problem(s)" : "all as expected");
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
