/*
 * Voxloop — Backing vocals (v2.39.0): what a producer does to harmonies and adlibs that a lead vocal does not need.
 *
 * Plain Float32Array DSP, so Node can test it (the only browser parts are the room and the octave layer, which come in through `deps`).
 *
 * HARMONIES (the bus: every harmony lane is summed, treated once, and added back):
 *   - humanize   a harmony the app BUILT from the lead has the lead's exact timing and vibrato, so it sounds like a copy of the lead, not
 *                like another singer. Each phrase starts a little later than the lead (a different amount each phrase, changed only in
 *                the silences so nothing smears) and a small slow drift in pitch of its own is added.
 *   - duck       the bus sits a little UNDER the lead while the lead sings and comes back up in the gaps, and a narrow dip around the
 *                voice's presence is made only while the lead sings, so the lead's words stay in front.
 *   - glue       one gentle compressor and a touch of warmth for the whole bus, so three layers behave like one section.
 *   - room       one shared reverb for the bus (a little wetter than the lead), dipping out of the way while the lead sings.
 *
 * ADLIBS (each clip is one phrase; the effect is chosen per lane, or Auto):
 *   - echo throw  the last word repeats in time with the beat and trails away
 *   - radio       telephone / radio filter, level kept
 *   - wide        chorus: three slightly detuned, slightly late copies spread left and right
 *   - octave      the same voice an octave up, a quiet layer under it
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.VLBacking = api;
})(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";

    const TAU = Math.PI * 2;
    const dbLin = (d) => Math.pow(10, d / 20), linDb = (l) => 20 * Math.log10(Math.max(l, 1e-9));
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    const copy = (ch) => ch.map((c) => Float32Array.from(c));
    function mono(ch) { if (ch.length === 1) return ch[0]; const o = new Float32Array(ch[0].length); for (const c of ch) for (let i = 0; i < o.length; i++) o[i] += c[i] / ch.length; return o; }

    // ---- RBJ biquads ----------------------------------------------------------------------------------
    function bq(type, f, sr, q, gDb) {
        f = clamp(f, 10, sr * 0.49); q = q || 0.7071;
        const w = TAU * f / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), A = Math.pow(10, (gDb || 0) / 40);
        let b0, b1, b2, a0, a1, a2;
        if (type === "lp") { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
        else if (type === "hp") { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
        else { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }       // peak
        return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
    }
    function run(x, c) {
        const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < x.length; i++) { const v = x[i], o = c[0] * v + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
        return y;
    }

    // how loud something sounds while it is sounding (silences ignored), as RMS in dB
    function activeRmsDb(x, sr) {
        const win = Math.max(32, Math.round(0.05 * sr)); let sum = 0, cnt = 0;
        for (let a = 0; a + win <= x.length; a += win) { let s = 0; for (let i = a; i < a + win; i++) s += x[i] * x[i]; const ms = s / win; if (linDb(Math.sqrt(ms)) > -55) { sum += ms; cnt++; } }
        return cnt ? 10 * Math.log10(sum / cnt) : -120;
    }

    // ---- where the lead is singing ---------------------------------------------------------------------
    // 0 = the lead is quiet, 1 = the lead is singing, per sample, smoothed (quick to follow, slow to let go).
    function leadActivity(lead, sr, o) {
        o = Object.assign({ windowMs: 40, attackMs: 12, releaseMs: 180, belowActiveDb: 14, rangeDb: 6 }, o || {});
        const n = lead.length, win = Math.max(16, Math.round(o.windowMs / 1000 * sr)), hop = Math.max(8, win >> 1), frames = Math.max(1, Math.ceil(n / hop));
        const db = new Float32Array(frames);
        for (let f = 0; f < frames; f++) { let s = 0; const a = f * hop, b = Math.min(n, a + win); for (let i = a; i < b; i++) s += lead[i] * lead[i]; db[f] = 10 * Math.log10(s / Math.max(1, b - a) + 1e-12); }
        const live = []; for (let f = 0; f < frames; f++) if (db[f] > -62) live.push(db[f]);
        const act = new Float32Array(n); if (!live.length) return act;
        live.sort((p, q) => p - q);
        const thr = live[Math.floor(live.length * 0.85)] - o.belowActiveDb;
        const target = new Float32Array(frames); for (let f = 0; f < frames; f++) target[f] = clamp((db[f] - thr) / o.rangeDb, 0, 1);
        const ac = Math.exp(-1 / (o.attackMs / 1000 * sr)), rc = Math.exp(-1 / (o.releaseMs / 1000 * sr));
        let y = 0;
        for (let i = 0; i < n; i++) {
            const f = i / hop, k = Math.min(frames - 1, Math.floor(f)), k2 = Math.min(frames - 1, k + 1), t = f - k, tv = target[k] * (1 - t) + target[k2] * t;
            y = tv > y ? ac * y + (1 - ac) * tv : rc * y + (1 - rc) * tv; act[i] = y;
        }
        return act;
    }

    // ---- duck and carve ---------------------------------------------------------------------------------
    // While the lead sings (activity 1) the bus is `swingDb / 2` under where it was and a dip of `carveDb` is made around `carveHz`;
    // in the gaps (activity 0) the bus is `swingDb / 2` over. So the average level is where the mix put it; only the balance moves.
    function duckAndCarve(ch, sr, activity, o) {
        o = Object.assign({ swingDb: 3, carveDb: 3.5, carveHz: 3000, carveQ: 1 }, o || {});
        const lo = dbLin(-o.swingDb / 2), hi = dbLin(o.swingDb / 2), cf = bq("peak", o.carveHz, sr, o.carveQ, -o.carveDb);
        return ch.map((x) => {
            const carved = o.carveDb > 0 ? run(x, cf) : x, y = new Float32Array(x.length);
            for (let i = 0; i < x.length; i++) { const a = activity[i] || 0, g = hi + (lo - hi) * a; y[i] = (x[i] * (1 - a) + carved[i] * a) * g; }
            return y;
        });
    }

    // ---- glue: one gentle compressor + a touch of warmth, level neutral ------------------------------------
    function glue(ch, sr, o) {
        o = Object.assign({ ratio: 2, atkMs: 15, relMs: 170, kneeDb: 8, driveAmt: 1.4, warmth: 0.18, belowAvgDb: 1 }, o || {});
        const n = ch[0].length, m = mono(ch), avg = activeRmsDb(m, sr);
        if (avg < -100) return { channels: copy(ch), grDb: 0 };
        const thr = avg - o.belowAvgDb, slope = 1 / o.ratio - 1, kn = o.kneeDb;
        const ac = Math.exp(-1 / (o.atkMs / 1000 * sr)), rc = Math.exp(-1 / (o.relMs / 1000 * sr)), hold = Math.exp(-1 / (0.008 * sr));
        const out = ch.map(() => new Float32Array(n)); let gr = 0, held = 0, grSum = 0, grCnt = 0;
        for (let i = 0; i < n; i++) {
            let lv = 0; for (let c = 0; c < ch.length; c++) { const v = Math.abs(ch[c][i]); if (v > lv) lv = v; }
            held = lv > held ? lv : held * hold;
            const over = linDb(held) - thr; let target = 0;
            if (2 * over < -kn) target = 0; else if (2 * Math.abs(over) <= kn) target = slope * Math.pow(over + kn / 2, 2) / (2 * kn); else target = slope * over;
            gr = target < gr ? ac * gr + (1 - ac) * target : rc * gr + (1 - rc) * target;
            if (held > 1e-4) { grSum += gr; grCnt++; }
            const g = dbLin(gr); for (let c = 0; c < ch.length; c++) out[c][i] = ch[c][i] * g;
        }
        // level neutral: bring the compressed bus back to where its sounding level was
        const mk = dbLin(avg - activeRmsDb(mono(out), sr)); for (const c of out) for (let i = 0; i < n; i++) c[i] *= mk;
        // warmth: peaks bend a little (relative to the bus's own peak level, so it does the same thing loud or quiet)
        if (o.warmth > 0) {
            const pk = []; const m2 = mono(out); for (let i = 0; i < n; i += 97) pk.push(Math.abs(m2[i])); pk.sort((a, b) => a - b);
            const ref = Math.max(1e-4, pk[Math.floor(pk.length * 0.99)] || 1e-4), d = o.driveAmt;
            for (const c of out) for (let i = 0; i < n; i++) { const x = c[i], s = ref * Math.tanh(d * x / ref) / d; c[i] = x * (1 - o.warmth) + s * o.warmth * 1.0; }
        }
        return { channels: out, grDb: grCnt ? grSum / grCnt : 0 };
    }

    // ---- humanize: so a built harmony sounds like another singer ----------------------------------------------
    // layer = 0, 1, 2 ... (the 2nd and 3rd layer are later and drift differently from the 1st)
    function humanize(ch, sr, o) {
        o = Object.assign({ layer: 0, seed: 11, baseMs: 16, stepMs: 9, jitterMs: 7, vibCents: 7, vibHz: 4.7, driftCents: 5, driftHz: 0.33, gapMs: 140 }, o || {});
        const n = ch[0].length, m = mono(ch), r = rng(o.seed * 31 + o.layer * 977 + 5);
        // phrases of this layer: stretches of sound separated by at least gapMs of quiet
        const win = Math.max(16, Math.round(0.01 * sr)), fr = Math.ceil(n / win), lv = new Float32Array(fr);
        for (let f = 0; f < fr; f++) { let s = 0; const a = f * win, b = Math.min(n, a + win); for (let i = a; i < b; i++) s += m[i] * m[i]; lv[f] = Math.sqrt(s / Math.max(1, b - a)); }
        const sorted = Array.from(lv).sort((a, b) => a - b), top = sorted[Math.floor(sorted.length * 0.9)] || 0, quiet = Math.max(top * 0.03, 1e-5);
        const minGap = Math.max(2, Math.round(o.gapMs / 10)); const cuts = [0]; let run0 = 0;
        for (let f = 0; f < fr; f++) { if (lv[f] < quiet) { run0++; if (run0 === minGap) cuts.push((f - Math.floor(minGap / 2)) * win); } else run0 = 0; }
        cuts.push(n);
        const delays = []; let prev = o.baseMs + o.layer * o.stepMs;
        for (let k = 0; k + 1 < cuts.length; k++) { const d = clamp(o.baseMs + o.layer * o.stepMs + (r() * 2 - 1) * o.jitterMs, 5, 48); delays.push(d); prev = d; }
        // slow pitch of its own: a small vibrato at another rate and a slower drift, as a delay that moves by a fraction of a millisecond
        const vA = (o.vibCents / 1731) / (TAU * o.vibHz), dA = (o.driftCents / 1731) / (TAU * o.driftHz), ph1 = r() * TAU, ph2 = r() * TAU;
        const out = ch.map(() => new Float32Array(n)), fade = Math.round(0.005 * sr);
        const rd = (x, pos) => { const k = Math.floor(pos); if (k < 0 || k >= x.length - 1) return 0; const f = pos - k; return x[k] * (1 - f) + x[k + 1] * f; };
        for (let k = 0; k + 1 < cuts.length; k++) {
            const a = cuts[k], b = cuts[k + 1], dl = delays[k] / 1000 * sr;
            for (let i = a; i < b; i++) {
                const t = i / sr, mod = (vA * Math.sin(TAU * o.vibHz * t + ph1) + dA * Math.sin(TAU * o.driftHz * t + ph2)) * sr;
                let f = 1; if (i - a < fade) f = (i - a) / fade; else if (b - i < fade) f = (b - i) / fade;
                // the segment is written where it will be heard (shifted later); reading from the original timeline
                const src = i - dl - mod;
                for (let c = 0; c < ch.length; c++) out[c][i] += rd(ch[c], src) * (a === 0 && i - a < fade ? 1 : f);
            }
        }
        return out;
    }

    // ---- echo throw: the last word repeats in time with the beat, then trails away -----------------------------
    const SYNC = { "1/4": 1, "1/8 dotted": 0.75, "1/8": 0.5, "1/16": 0.25 };
    function echoThrow(ch, sr, o) {
        o = Object.assign({ bpm: 96, sync: "1/8 dotted", enter: 0.55, mix: 0.32, fb: 0.4, hp: 350, lp: 5500, tailSec: 2.5, pingpong: 0.7 }, o || {});
        const beatSec = 60 / clamp(o.bpm || 96, 50, 200), dSec = beatSec * (SYNC[o.sync] || 0.75), d = Math.max(8, Math.round(dSec * sr));
        const n0 = ch[0].length, fb = clamp(o.fb, 0, 0.85);
        const rep = fb > 0 ? Math.min(o.tailSec, dSec * (Math.log(0.01) / Math.log(Math.max(0.05, fb)))) : dSec;
        const n = n0 + Math.round(rep * sr), m = mono(ch), send = new Float32Array(n);
        // the echo only comes in near the end: from `enter` of the clip, over a short ramp
        const dur = n0 / sr, tStart = o.enterFromEndSec != null ? Math.max(0, dur - o.enterFromEndSec) : dur * o.enter, ramp = Math.min(0.25, Math.max(0.04, dur * 0.12));
        for (let i = 0; i < n0; i++) { const u = clamp((i / sr - tStart) / ramp, 0, 1); send[i] = m[i] * u * u * (3 - 2 * u); }
        const fl = run(run(send, bq("hp", o.hp, sr)), bq("lp", o.lp, sr)), yL = new Float32Array(n), yR = new Float32Array(n);
        for (let i = d; i < n; i++) { yL[i] = fl[i - d] + fb * yR[i - d]; yR[i] = fb * yL[i - d]; }
        const pp = o.pingpong, L = new Float32Array(n), R = new Float32Array(n);
        for (let i = 0; i < n; i++) { const c = 0.5 * (yL[i] + yR[i]); L[i] = (i < n0 ? ch[0][i] : 0) + o.mix * (pp * yL[i] + (1 - pp) * c); R[i] = (i < n0 ? (ch[ch.length > 1 ? 1 : 0][i]) : 0) + o.mix * (pp * yR[i] + (1 - pp) * c); }
        return ch.length > 1 || o.stereo ? [L, R] : [L.map((v, i) => 0.5 * (v + R[i]))];
    }

    // ---- radio / telephone: band-limited, a little push in the middle, a little grit, same level -----------------
    function radio(ch, sr, o) {
        o = Object.assign({ hp: 450, lp: 3400, bellHz: 1800, bellDb: 3, drive: 1.8, grit: 0.25 }, o || {});
        const before = activeRmsDb(mono(ch), sr);
        const hp = bq("hp", o.hp, sr, 0.8), hp2 = bq("hp", o.hp, sr, 0.7071), lp = bq("lp", o.lp, sr, 0.8), lp2 = bq("lp", o.lp, sr, 0.7071), bell = bq("peak", o.bellHz, sr, 1.2, o.bellDb);
        const out = ch.map((x) => {
            const f = run(run(run(run(run(x, hp), hp2), lp), lp2), bell), y = new Float32Array(f.length);
            let pk = 0; for (let i = 0; i < f.length; i++) pk = Math.max(pk, Math.abs(f[i])); const ref = Math.max(1e-4, pk * 0.7);
            for (let i = 0; i < f.length; i++) y[i] = f[i] * (1 - o.grit) + o.grit * ref * Math.tanh(o.drive * f[i] / ref);
            return y;
        });
        const mk = dbLin(clamp(before - activeRmsDb(mono(out), sr), -12, 12)); for (const c of out) for (let i = 0; i < c.length; i++) c[i] *= mk;
        return out;
    }

    // ---- chorus (wide): three slightly detuned, slightly late copies spread left, centre, right ------------------------
    function chorus(ch, sr, o) {
        o = Object.assign({ mix: 0.5, depthMs: 2.4, rates: [0.37, 0.53, 0.71], baseMs: [11, 17, 23], pans: [-0.85, 0, 0.85], seed: 4 }, o || {});
        const m = mono(ch), n = m.length, L = new Float32Array(n), R = new Float32Array(n), r = rng(o.seed);
        const rd = (x, pos) => { const k = Math.floor(pos); if (k < 0 || k >= x.length - 1) return 0; const f = pos - k; return x[k] * (1 - f) + x[k + 1] * f; };
        const voices = o.rates.length, per = o.mix / Math.sqrt(voices);
        for (let v = 0; v < voices; v++) {
            const ph = r() * TAU, base = o.baseMs[v] / 1000 * sr, depth = o.depthMs / 1000 * sr, w = TAU * o.rates[v] / sr, th = (o.pans[v] + 1) * Math.PI / 4, gl = Math.cos(th) * Math.SQRT2, gr = Math.sin(th) * Math.SQRT2;
            for (let i = 0; i < n; i++) { const s = rd(m, i - base - depth * (1 + Math.sin(w * i + ph)) * 0.5); L[i] += s * per * gl; R[i] += s * per * gr; }
        }
        const dryL = ch[0], dryR = ch.length > 1 ? ch[1] : ch[0];
        for (let i = 0; i < n; i++) { L[i] += dryL[i]; R[i] += dryR[i]; }
        return [L, R];
    }

    // ---- is it sung or spoken? (one adlib clip) -------------------------------------------------------------------------
    // `engine` is the pitch engine (createTuneEngine()). Share of the voiced time that sits in held notes.
    function sungShare(ch, sr, engine) {
        try {
            const tr = engine.trackClean(mono(ch), sr), notes = engine.segmentNotes(tr.midi), hop = tr.hop / sr;
            let voiced = 0; for (let i = 0; i < tr.midi.length; i++) if (!isNaN(tr.midi[i])) voiced++;
            let held = 0; for (const nn of notes) { const len = (nn.end - nn.start) * hop; if (len >= 0.15) held += len; }
            return voiced ? clamp(held / (voiced * hop), 0, 1) : 0;
        } catch (e) { return 0.5; }
    }

    const STYLES = {
        auto: { label: "Auto", blurb: "Echo throws on the phrase ends; a radio filter on short spoken adlibs, a chorus on sung ones." },
        clean: { label: "Clean", blurb: "No effect. Only the level and room Autopilot gave it." },
        echo: { label: "Echo throws", blurb: "The last word repeats in time with the beat and trails away." },
        radio: { label: "Radio / telephone", blurb: "Band-limited, a little grit, with a light echo throw." },
        wide: { label: "Wide chorus", blurb: "Three slightly detuned copies spread left and right, with a light echo throw." },
        octave: { label: "Octave layer", blurb: "The same voice an octave up, quietly underneath, with a light echo throw." }
    };
    // what Auto picks for one clip, and why
    function autoStyle(info) {
        const dur = info.durSec || 0, sung = info.sung == null ? 0.5 : info.sung;
        if (sung < 0.45 && dur < 1.4) return { id: "radio", why: "short and spoken, so a radio filter" };
        if (sung >= 0.55) return { id: "wide", why: "sung, so a chorus" };
        return { id: "echo", why: "echo throw only" };
    }

    // The phrases in a take: stretches of sound separated by at least `gapSec` of quiet. An adlib lane is often ONE long take recorded over the whole
    // song, with silence between the adlibs, so the looks and the echo throw belong to each phrase, not to the clip. [{ a, b }] in samples.
    function phrases(ch, sr, o) {
        o = Object.assign({ gapSec: 0.3, minSec: 0.08, padSec: 0.03, floorDb: -58, belowActiveDb: 34 }, o || {});
        const m = mono(ch), n = m.length, win = Math.max(16, Math.round(0.01 * sr)), fr = Math.ceil(n / win), lv = new Float32Array(fr);
        for (let f = 0; f < fr; f++) { let q = 0; const a = f * win, b = Math.min(n, a + win); for (let i = a; i < b; i++) q += m[i] * m[i]; lv[f] = 10 * Math.log10(q / Math.max(1, b - a) + 1e-14); }
        const live = []; for (let f = 0; f < fr; f++) if (lv[f] > o.floorDb) live.push(lv[f]);
        if (!live.length) return [];
        live.sort((p, q) => p - q); const thr = Math.max(o.floorDb, live[Math.floor(live.length * 0.9)] - o.belowActiveDb);
        const out = []; let start = -1, last = -1;
        for (let f = 0; f < fr; f++) {
            if (lv[f] > thr) { if (start < 0) start = f; last = f; }
            else if (start >= 0 && (f - last) * win / sr >= o.gapSec) { out.push([start, last]); start = -1; }
        }
        if (start >= 0) out.push([start, last]);
        const pad = Math.round(o.padSec * sr);
        return out.map(([a, b]) => ({ a: Math.max(0, a * win - pad), b: Math.min(n, (b + 1) * win + pad) })).filter((r) => (r.b - r.a) / sr >= o.minSec);
    }

    // One adlib TAKE -> the treated take (maybe longer: the echo rings after it). Each phrase in it gets its own look and its own throw.
    // env: { bpm, engine, deps }.  Returns { channels, style, why, notes, phrases }
    async function treatAdlib(ch, sr, style, env) {
        env = env || {}; style = STYLES[style] ? style : "auto";
        if (style === "clean") return { channels: ch, style: "clean", why: "left as it is", notes: [], phrases: 0 };
        const spans = phrases(ch, sr);
        if (!spans.length) return { channels: ch, style, why: "nothing to treat", notes: [], phrases: 0 };
        const parts = []; let longest = ch[0].length; const tally = {}, whys = {};
        for (const sp of spans) {
            const seg = ch.map((c) => Float32Array.from(c.subarray(sp.a, sp.b)));
            const r = await treatAdlibPhrase(seg, sr, style, env);
            parts.push({ sp, r }); longest = Math.max(longest, sp.a + r.channels[0].length);
            const key = r.style; tally[key] = (tally[key] || 0) + 1; if (r.why && !whys[key]) whys[key] = r.why;
        }
        // the quiet between phrases is kept as recorded; every phrase is swapped for its treated version (which rings on past its end)
        const nch = Math.max.apply(null, parts.map((q) => q.r.channels.length)), out = [];
        for (let c = 0; c < nch; c++) { const o2 = new Float32Array(longest), src = ch[Math.min(c, ch.length - 1)]; o2.set(src.subarray(0, Math.min(src.length, longest))); out.push(o2); }
        for (const { sp, r } of parts) {
            for (let c = 0; c < nch; c++) {
                const src = ch[Math.min(c, ch.length - 1)], seg = r.channels[Math.min(c, r.channels.length - 1)];
                for (let i = 0; i < seg.length && sp.a + i < longest; i++) out[c][sp.a + i] += seg[i] - (sp.a + i < sp.b ? src[sp.a + i] : 0);
            }
        }
        const names = Object.keys(tally), notes = [];
        for (const k of names) notes.push(tally[k] + " × " + (k === "echo" ? "echo throw" : k === "radio" ? "radio filter + echo throw" : k === "wide" ? "chorus + echo throw" : k === "octave" ? "octave layer + echo throw" : k));
        return { channels: out, style: names.length === 1 ? names[0] : "auto", why: names.map((k) => whys[k]).filter(Boolean).join("; "), notes, phrases: spans.length };
    }

    // One phrase.
    async function treatAdlibPhrase(ch, sr, style, env) {
        const dur = ch[0].length / sr; let id = style, why = "";
        if (style === "auto") { const a = autoStyle({ durSec: dur, sung: env.engine ? sungShare(ch, sr, env.engine) : null }); id = a.id; why = a.why; }
        let cur = ch; const notes = [];
        if (id === "radio") { cur = radio(cur, sr); notes.push("radio filter"); }
        else if (id === "wide") { cur = chorus(cur, sr); notes.push("chorus"); }
        else if (id === "octave") {
            const deps = env.deps || root.VLFx;
            if (deps && deps.runTask) {
                try { const sh = (await deps.runTask("shiftConst", { channels: cur, sr, cents: 1200 })).channels, g = dbLin(-11), out = cur.map((c) => Float32Array.from(c));
                    for (let k = 0; k < out.length; k++) { const s = sh[Math.min(k, sh.length - 1)]; for (let i = 0; i < out[k].length && i < s.length; i++) out[k][i] += s[i] * g; }
                    cur = out; notes.push("octave layer"); } catch (e) { notes.push("octave layer skipped"); }
            } else notes.push("octave layer skipped");
        }
        // the throw: strong for "Echo throws", light under the other looks
        const strong = id === "echo";
        cur = echoThrow(cur, sr, { bpm: env.bpm || 96, sync: env.sync || (strong ? "1/8 dotted" : "1/8"), mix: strong ? 0.36 : 0.22, fb: strong ? 0.42 : 0.3, enterFromEndSec: clamp(dur * 0.45, 0.2, 0.7), stereo: cur.length > 1 });
        notes.push("echo throw (" + (strong ? "1/8 dotted" : "1/8") + ")");
        return { channels: cur, style: id, why, notes };
    }

    // The room for a bus: one reverb, wet only, set so it is `belowDb` under the bus while it sings, dipping while the lead sings.
    async function room(ch, sr, o, env) {
        const deps = (env && env.deps) || root.VLFx;
        if (!deps || !deps.P || !deps.P.reverb) return null;
        o = Object.assign({ belowDb: 13, decay: 1.9, predelay: 36, lp: 6200, hp: 260, duckWith: null, duckDepth: 0.5 }, o || {});
        const n = ch[0].length, m = mono(ch), p = Object.assign(deps.defaults("reverb"), { ret: "return (wet only)", mix: 100, decay: o.decay, predelay: o.predelay, lp: o.lp, hp: o.hp, highMul: 0.4 });
        const wet = (await deps.P.reverb.process([m], sr, p, {})).channels, L = wet[0], R = wet[1] || wet[0];
        const target = activeRmsDb(m, sr) - o.belowDb, got = activeRmsDb(mono([L.subarray(0, n), R.subarray(0, n)]), sr), g = dbLin(target - got);
        const out = [new Float32Array(n), new Float32Array(n)];
        for (let i = 0; i < n; i++) { const dk = o.duckWith ? 1 - o.duckDepth * o.duckWith[i] : 1; out[0][i] = (L[i] || 0) * g * dk; out[1][i] = (R[i] || 0) * g * dk; }
        return out;
    }

    // The whole harmony bus. bus = summed harmony lanes (1 or 2 channels). lead = the lead on its own (or null).
    async function treatHarmonyBus(bus, sr, lead, o, env) {
        o = Object.assign({ duck: true, glue: true, room: true, swingDb: 3, carveDb: 3.5, roomBelowDb: 13 }, o || {});
        const notes = []; let cur = bus;
        if (activeRmsDb(mono(bus), sr) < -100) return { channels: bus, notes };
        const act = lead && o.duck ? leadActivity(lead, sr) : null;
        if (act) { cur = duckAndCarve(cur, sr, act, { swingDb: o.swingDb, carveDb: o.carveDb }); notes.push("Harmonies sit " + (o.swingDb / 2) + " dB under the lead while it sings and come back up in the gaps, with a " + o.carveDb + " dB dip around 3 kHz while the lead sings so its words stay clear."); }
        if (o.glue) { const g = glue(cur, sr); cur = g.channels; notes.push("Harmonies share one compressor and a touch of warmth (" + Math.abs(g.grDb).toFixed(1) + " dB of levelling) so the layers behave like one section."); }
        if (o.room) {
            const w = await room(cur, sr, { belowDb: o.roomBelowDb, duckWith: act }, env);
            if (w) { const out = cur.map((c) => Float32Array.from(c)); for (let c = 0; c < out.length; c++) { const wc = out.length === 1 ? null : w[c]; for (let i = 0; i < out[c].length; i++) out[c][i] += wc ? wc[i] : 0.5 * (w[0][i] + w[1][i]); } cur = out; notes.push("Harmonies share one room, " + o.roomBelowDb + " dB under them, a little wetter than the lead so they sit behind it."); }
        }
        return { channels: cur, notes };
    }


    // ---- sit back (v2.43.2) -------------------------------------------------------------------------------
    // An adlib or tag that sings OVER the lead (not in its gaps) is a second voice on the same words. At the usual adlib level it reads as "many
    // vocals, one a bit quieter" and, because two takes never share pitch and vibrato exactly, the pair beats. A producer sits such a layer further
    // back: lower, and out of the way while the lead sings. Measured, per clip: the share of the clip's sounding time that falls while the lead is
    // singing. Below 25% (a real adlib, in the gaps) nothing changes. Above it the clip goes up to `maxDb` lower (in proportion to the share, plus
    // `longDb` more if it sounds for a big part of the whole lead, which makes it a double rather than an adlib) and ducks under the lead.
    // leadAct = leadActivity() of the lead on the composite's timeline (what the duck follows); o.shareAct = a more generous leadActivity (the lead
    // counts as singing down to quiet phrases) used only to decide whether a clip overlaps the lead; startSample = where this clip begins on that timeline.
    function sitBack(ch, sr, leadAct, startSample, o) {
        o = Object.assign({ minShare: 0.25, maxDb: 4, longDb: 1.5, leadSec: 0, longShare: 0.35, swingDb: 4, carveDb: 3.5 }, o || {});
        const none = { channels: ch, share: 0, extraDb: 0, soundingSec: 0, notes: [] };
        if (!leadAct || !leadAct.length) return none;
        const m = mono(ch), win = Math.max(64, Math.round(0.05 * sr)); let total = 0, over = 0;
        for (let a = 0; a + win <= m.length; a += win) {
            let e = 0; for (let i = a; i < a + win; i++) e += m[i] * m[i];
            if (linDb(Math.sqrt(e / win)) <= -50) continue;
            total++; let act = 0; for (let i = a; i < a + win; i++) act += (o.shareAct || leadAct)[startSample + i] || 0;
            if (act / win > 0.5) over++;
        }
        const soundingSec = total * win / sr, share = total ? over / total : 0;
        if (share < o.minShare) return Object.assign({}, none, { share, soundingSec });
        const laneSec = o.soundingSecLane || soundingSec, long = o.leadSec > 0 && laneSec > o.longShare * o.leadSec;
        const extraDb = Math.round((Math.min(o.maxDb, o.maxDb * share) + (long ? o.longDb : 0)) * 2) / 2;
        const slice = new Float32Array(m.length); for (let i = 0; i < m.length; i++) slice[i] = leadAct[startSample + i] || 0;
        const channels = duckAndCarve(ch, sr, slice, { swingDb: o.swingDb, carveDb: o.carveDb });
        return { channels, share, extraDb, soundingSec, long, notes: ["sits " + extraDb + " dB further back and under the lead while it sings (" + Math.round(share * 100) + "% of it sounds with the lead" + (long ? ", and it runs for much of the song like a double" : "") + ")"] };
    }

    // ---- backing budget (v2.43.2) ------------------------------------------------------------------------
    // However many adlib / tag / double lanes are stacked, together they must stay behind the lead. sitBack() treats each lane on its own; this looks
    // at them ALL at once: while the lead sings, the summed power of every backing layer (at the gains they will have in the mix) is compared with the
    // lead's. If its typical (median) value is above `budgetDb` the layers get a shared cut, at most `maxCutDb`. leadCh = the lead on the composite's
    // timeline; items = [{ ch: mono Float32Array, start: sample, gLin }]. Returns { medianDb, cutDb, frames }.
    function backingBudget(leadCh, items, sr, o) {
        o = Object.assign({ budgetDb: -6, maxCutDb: 4, frameSec: 0.05, minFrames: 20 }, o || {});
        const w = Math.max(64, Math.round(o.frameSec * sr)), nF = Math.floor(leadCh.length / w);
        const lead = new Float32Array(nF), back = new Float32Array(nF);
        for (let f = 0; f < nF; f++) { let e = 0; for (let i = f * w; i < (f + 1) * w; i++) e += leadCh[i] * leadCh[i]; lead[f] = e / w; }
        for (const it of items) {
            const g2 = (it.gLin || 0) * (it.gLin || 0); if (!g2) continue;
            for (let a = 0; a + w <= it.ch.length; a += w) {
                const fi = Math.round(((it.start || 0) + a) / w); if (fi < 0 || fi >= nF) continue;
                let e = 0; for (let i = a; i < a + w; i++) e += it.ch[i] * it.ch[i]; back[fi] += e / w * g2;
            }
        }
        const r = [];
        for (let f = 0; f < nF; f++) if (linDb(Math.sqrt(lead[f])) > -50 && back[f] > 0) r.push(10 * Math.log10(back[f] / lead[f]));
        if (r.length < o.minFrames) return { medianDb: null, cutDb: 0, frames: r.length };
        r.sort((x, y) => x - y); const medianDb = r[r.length >> 1];
        const cutDb = Math.round(Math.max(0, Math.min(o.maxCutDb, medianDb - o.budgetDb)) * 2) / 2;
        return { medianDb, cutDb, frames: r.length };
    }

    return { backingBudget, sitBack, dbLin, linDb, activeRmsDb, leadActivity, duckAndCarve, glue, humanize, echoThrow, radio, chorus, phrases, sungShare, STYLES, autoStyle, treatAdlib, room, treatHarmonyBus };
});
