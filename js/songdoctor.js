/**
 * Voxloop — Song Doctor (v2.41.0)
 *
 * The other brains decide (fxbrain: what goes on a take; mixbrain: how the song is mixed; mixreview: is the finished mix
 * balanced). None of them LOOK AT WHAT THEIR OWN DECISION DID TO THE AUDIO. That gap is what made a rapper's sung chorus come
 * out robotic: the brain decided "this is sung, tune it", the tuner did exactly that, and nothing measured that 25% of the
 * voiced audio had become perfectly flat, which a natural voice never is (0.1% on the untouched take).
 *
 * The Song Doctor is a small decision layer that checks results the way a producer would listen back to them:
 *
 *   robotScore    how much of a take's voiced audio is "locked": the pitch holds perfectly still (under about 12 cents of wobble, as the tuner's tracker reads it, over
 *                 140 ms) AND sits right on a note. A natural voice, even a well-tuned one, almost never does that.
 *   judgeTune     compares a take before and after tuning and says keep / soften / drop, and why, in plain words.
 *   relaxChain    returns the same effect chain with the tuning backed off (soften) or removed (drop).
 *   leadReference the level every lead take is matched to. It used to be the FIRST lead take, so one take's noise floor or
 *                 dynamics could move every other take by several dB. The median of the lead takes cannot be moved by one take.
 *
 * Pure functions (no DOM). robotScore needs the tune engine's pitch tracker (createTuneEngine from pitchcorrect.js).
 * Every verdict carries `why` (plain words) so the Autopilot can show what it noticed and what it did.
 */
(function (root) {
    "use strict";

    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

    // What counts as robotic. Calibrated on a real take with this tracker: the untouched sung chorus reads 1% locked, the same chorus after
    // Autopilot's tuning 15% (a synthetic natural voice reads 0.1%).
    const LIMITS = {
        flatCents: 12,           // pitch wobble (std, cents, as read by the tune engine's tracker) under this over the window = "perfectly still"
        nearCents: 8,            // ... and this close to a note
        windowSec: 0.14,
        minVoicedSec: 1.5,       // not enough voiced audio = no verdict (never judge a take on a few words)
        roboticShare: 0.06,      // at or above this share of locked frames the take sounds robotic ...
        roboticRise: 0.04,       // ... and the tuning is what raised it by at least this much
        dropShare: 0.14          // a take this locked is not worth softening, the tuning goes
    };

    // pcs: allowed pitch classes (0-11) of the song's key; omitted = any semitone counts as "a note"
    function nearestOffCents(midi, pcs) {
        let best = 1e9;
        if (pcs && pcs.length) { for (const pc of pcs) { const k = Math.round((midi - pc) / 12); const c = (midi - (k * 12 + pc)) * 100; if (Math.abs(c) < Math.abs(best)) best = c; } }
        else best = (midi - Math.round(midi)) * 100;
        return best;
    }

    // x: mono Float32Array. Returns { voicedSec, flatShare, inKeyShare } or null when there is no pitch tracker.
    function robotScore(x, sr, opts) {
        opts = opts || {};
        const eng = opts.engine || (root.createTuneEngine ? root.createTuneEngine() : null);
        if (!eng || !eng.trackPitch) return null;
        const t = eng.trackPitch(x, sr, {});
        const n = t.midi.length, hopSec = t.hop / (t.sampleRate || sr);
        const voiced = new Uint8Array(n);
        let nv = 0;
        for (let i = 0; i < n; i++) { const m = t.midi[i]; if (isFinite(m) && m > 33 && m < 100 && (!t.conf || t.conf[i] >= 0.5)) { voiced[i] = 1; nv++; } }
        const voicedSec = nv * hopSec;
        if (!nv) return { voicedSec: 0, flatShare: 0, inKeyShare: 0 };
        const flatC = opts.flatCents == null ? LIMITS.flatCents : opts.flatCents, nearC = opts.nearCents == null ? LIMITS.nearCents : opts.nearCents, winS = opts.windowSec == null ? LIMITS.windowSec : opts.windowSec;
        const W = Math.max(5, Math.round(winS / hopSec)), h = W >> 1;
        let flat = 0, inKey = 0, judged = 0;
        for (let i = 0; i < n; i++) {
            if (!voiced[i]) continue;
            const c = nearestOffCents(t.midi[i], opts.pcs);
            if (Math.abs(c) <= 25) inKey++;
            const a = Math.max(0, i - h), b = Math.min(n - 1, i + h);
            let ok = true, s = 0, s2 = 0, k = 0;
            for (let j = a; j <= b; j++) { if (!voiced[j]) { ok = false; break; } const m = t.midi[j] * 100; s += m; s2 += m * m; k++; }
            if (!ok || k < W) continue;
            judged++;
            const mean = s / k, sd = Math.sqrt(Math.max(0, s2 / k - mean * mean));
            if (sd < flatC && Math.abs(c) <= nearC) flat++;
        }
        return { voicedSec, flatShare: flat / nv, inKeyShare: inKey / nv, judgedFrames: judged };
    }

    // before / after: robotScore results of the same take untuned and tuned. Returns { action: keep|soften|drop, why }
    function judgeTune(before, after) {
        if (!before || !after) return { action: "keep", why: "No pitch tracker here, so the tuning was not checked." };
        if (after.voicedSec < LIMITS.minVoicedSec) return { action: "keep", why: "Too little voiced audio to judge the tuning." };
        const rise = after.flatShare - before.flatShare, pct = (v) => Math.round(v * 100) + "%";
        if (after.flatShare >= LIMITS.roboticShare && rise >= LIMITS.roboticRise) {
            if (after.flatShare >= LIMITS.dropShare) return { action: "drop", why: "The tuning made " + pct(after.flatShare) + " of the voiced audio perfectly flat (it was " + pct(before.flatShare) + "), so it was taken off." };
            return { action: "soften", why: "The tuning made " + pct(after.flatShare) + " of the voiced audio perfectly flat (it was " + pct(before.flatShare) + "), so it was eased off." };
        }
        return { action: "keep", why: "Tuning checked: " + pct(after.flatShare) + " of the voiced audio is perfectly flat (limit " + pct(LIMITS.roboticShare) + ")." };
    }

    const hasTune = (chain) => (chain || []).some((c) => (c.type === "tune" || c.type === "pitchedit") && !c.bypass);

    // level: "soften" = half the tuning, notes already near a note are left alone, slower and more human; "drop" = no tuning at all
    function relaxChain(chain, level) {
        const out = [];
        for (const it of chain || []) {
            if (it.type === "pitchedit" && level !== "keep") continue;                       // the automatic pitch edit goes with any relaxing
            if (it.type === "tune") {
                if (level === "drop") continue;
                const p = Object.assign({}, it.params);
                p.amount = Math.round((p.amount == null ? 100 : p.amount) * (level === "gentle" ? 0.4 : 0.5));
                p.flex = Math.max(p.flex == null ? 6 : p.flex, level === "gentle" ? 60 : 40);
                p.speed = Math.min(300, Math.max(Math.round((p.speed == null ? 60 : p.speed) * 1.6), level === "gentle" ? 120 : 0));
                p.humanize = Math.max(p.humanize == null ? 40 : p.humanize, level === "gentle" ? 85 : 70);
                p.landing = "natural";      // v2.44.3: an eased-off tune no longer keeps "exact landing", which is what made the take flat in the first place
                out.push(Object.assign({}, it, { params: p, reason: ((it.reason || "") + " (eased off: it was making the take robotic)").trim() }));
                continue;
            }
            out.push(it);
        }
        return out;
    }

    // levels: [{ db, sec }] of the lead takes (activeLevel of each). Returns the level every lead take is matched to.
    // Median (weighted by nothing on purpose): with three or more takes no single take can move it; with two it is their midpoint
    // pulled toward the longer one, so a short odd take cannot drag a long one.
    function leadReference(levels) {
        const v = (levels || []).filter((l) => l && isFinite(l.db) && l.db > -100);
        if (!v.length) return null;
        if (v.length === 1) return v[0].db;
        if (v.length === 2) { const a = v[0], b = v[1], tot = (a.sec || 1) + (b.sec || 1); return (a.db * (a.sec || 1) + b.db * (b.sec || 1)) / tot; }
        return median(v.map((l) => l.db));
    }


    // "Tune only these parts": "1:18-2:08, 0:00-0:20" (or plain seconds "78-128") -> [{from,to}] in seconds. Bad pieces are reported, not guessed.
    function parseRanges(text) {
        const out = [], bad = [];
        const sec = (t) => { const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(t.trim()); return m ? (m[1] ? +m[1] * 60 : 0) + +m[2] : NaN; };
        String(text || "").split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).forEach((piece) => {
            const m = /^(.+?)\s*(?:-|–|—|to)\s*(.+)$/.exec(piece);
            const a = m ? sec(m[1]) : NaN, b = m ? sec(m[2]) : NaN;
            if (isFinite(a) && isFinite(b) && b > a) out.push({ from: a, to: b }); else bad.push(piece);
        });
        return { ranges: out, bad };
    }

    // Keeps the tuned audio only inside the ranges and the original everywhere else, with a short fade at every edge so there is no click.
    // origCh / tunedCh: arrays of Float32Array (same sample rate). Returns new Float32Arrays; the inputs are not changed.
    function blendRanges(origCh, tunedCh, ranges, sr, fadeSec) {
        const fade = Math.max(1e-3, fadeSec == null ? 0.3 : fadeSec);
        const weight = (t) => { let w = 0; for (const r of ranges) { const a = clamp((t - (r.from - fade)) / fade, 0, 1), b = clamp(((r.to + fade) - t) / fade, 0, 1); w = Math.max(w, Math.min(a, b)); } return w; };
        return tunedCh.map((t, c) => {
            const o = origCh[Math.min(c, origCh.length - 1)], out = new Float32Array(t.length);
            let cur = -1, w = 0;
            for (let i = 0; i < t.length; i++) { const blk = (i / 256) | 0; if (blk !== cur) { cur = blk; w = weight(i / sr); } out[i] = (i < o.length ? o[i] : 0) * (1 - w) + t[i] * w; }
            return out;
        });
    }

    // ---- Section balance --------------------------------------------------------------------------------------------------------------
    // The producer check compares the WHOLE finished mix with the beat, so a song where one singer sits 6 dB hotter against the beat than
    // the other passes every limit. This listens window by window: how far the voice's band (300 Hz - 4 kHz) stands above the SAME band of
    // the beat, where someone is singing, and which stretches sit far from the song's typical value. Report only: at this point the voice is
    // not on its own track, so the check says where it sounds off and by how much and leaves the audio alone.
    function fft(re, im) {
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
        for (let len = 2; len <= n; len <<= 1) {
            const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
            for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
        }
    }
    function bandDb(chs, sr, t0, t1, lo, hi) {
        const N = 4096, a = Math.floor(t0 * sr), b = Math.min(chs[0].length, Math.floor(t1 * sr));
        const re = new Float64Array(N), im = new Float64Array(N), w = new Float64Array(N);
        for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
        const k0 = Math.floor(lo * N / sr), k1 = Math.ceil(hi * N / sr); let p = 0, frames = 0;
        for (let s = a; s + N <= b; s += N) {
            for (let i = 0; i < N; i++) { let v = 0; for (const c of chs) v += c[s + i]; re[i] = (v / chs.length) * w[i]; im[i] = 0; }
            fft(re, im); for (let k = k0; k <= k1; k++) p += re[k] * re[k] + im[k] * im[k]; frames++;
        }
        return frames ? 10 * Math.log10(p / frames + 1e-20) : -200;
    }
    // mix, beat: arrays of Float32Array at the same sample rate. Returns { medianDb, sections: [{ from, to, devDb }], windows } or null.
    function sectionBalance(mix, beat, sr, opts) {
        const o = Object.assign({ winSec: 6, hopSec: 3, activeOverBeatDb: 3, limitDb: 4, minActive: 4 }, opts || {});
        if (!mix || !beat || !mix.length || !beat.length || !mix[0].length || !beat[0].length) return null;
        const total = Math.min(mix[0].length, beat[0].length) / sr, win = [];
        for (let t = 0; t + o.winSec <= total + 1e-9; t += o.hopSec) {
            const m = bandDb(mix, sr, t, t + o.winSec, 300, 4000), b = bandDb(beat, sr, t, t + o.winSec, 300, 4000);
            if (b > -90 && m - b >= o.activeOverBeatDb) win.push({ from: t, to: t + o.winSec, vob: m - b });
        }
        if (win.length < o.minActive) return null;
        const med0 = median(win.map((x) => x.vob)), med = o.vobRangeDb ? clamp(med0, o.vobRangeDb[0], o.vobRangeDb[1]) : med0, sections = [];
        win.forEach((x) => {
            const dev = x.vob - med; if (Math.abs(dev) < o.limitDb) return;
            const last = sections[sections.length - 1];
            if (last && x.from <= last.to + 1e-9 && Math.sign(dev) === Math.sign(last.devDb)) { last.to = x.to; last.devDb = (last.devDb * last.n + dev) / (last.n + 1); last.n++; }
            else sections.push({ from: x.from, to: x.to, devDb: dev, n: 1 });
        });
        sections.forEach((x) => { delete x.n; });
        return { medianDb: med0, refDb: med, sections, windows: win.length };
    }
    const mmss = (t) => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
    function describeSections(sb) {
        if (!sb || !sb.sections.length) return [];
        return sb.sections.map((x) => "Producer check (section balance): " + mmss(x.from) + "-" + mmss(x.to) + " sits " + Math.abs(x.devDb).toFixed(1) + " dB " + (x.devDb > 0 ? "hotter" : "quieter") + " against your beat than the rest of the song. Left as it is (the voice is not on its own track at this point); the lane levels or the vocal loudness control are where to even it out.");
    }

    // ======================================================================================================================================
    // v2.42.0 - absolute targets, a fault catalog, joint planning of the takes, and loudness-over-the-beat balance
    // ======================================================================================================================================
    // Until now every decision about a take was either "toward a generic curve" (the EQ) or "toward the other take" (the take match). The first
    // ignores the style of the song; the second is only as good as the take it copies (if one singer is only 50% there, matching the other to
    // him copies his flaws). Here each take is judged against what a vocal should sound like OVER THIS KIND OF BEAT, and takes are then pulled
    // toward that target AND toward each other, trusting the target more when the takes, taken together, sit far from it.
    //
    // HONEST NOTE ON THE NUMBERS: the base tone curve is the one Voxloop already used. The per-style offsets, loudness windows and dynamics
    // windows below are starting points chosen from how these styles are generally mixed and from ONE finished song the singer approved; they
    // were not measured from a library of finished records. They are plain constants so they can be calibrated (see targetFor).

    const MATCH_CENTRES = [160, 320, 500, 800, 1300, 2000, 3200, 5000, 8000];      // the bands the VL Match plugin has (same as studio.js)
    const STYLES = {
        universal: { label: "Universal", tone: [], vob: [6.5, 10.5], crest: [8, 15], snr: 18 },
        rap: { label: "Rap / Hip-Hop", tone: [[200, 500, -1.0], [2000, 5000, 1.0], [8000, 16000, -1.5]], vob: [7.0, 10.5], crest: [8, 14], snr: 18 },
        trap: { label: "Trap", tone: [[200, 400, -1.5], [2500, 6000, 1.5], [8000, 16000, 1.0]], vob: [8.0, 11.5], crest: [7, 13], snr: 18 },
        rnb: { label: "R&B", tone: [[200, 400, 1.0], [3000, 8000, 0.5]], vob: [6.5, 10.0], crest: [10, 16], snr: 20 },
        afrobeats: { label: "Afrobeats", tone: [[250, 500, 0.5], [3000, 6000, 0.5]], vob: [6.5, 10.0], crest: [9, 15], snr: 18 },
        amapiano: { label: "Amapiano", tone: [[200, 400, 0.5], [5000, 12000, 0.5]], vob: [6.5, 10.0], crest: [9, 15], snr: 18 }
    };

    // baseTone / centres: the engine's TARGET_DB and BAND_CENTRES. vobOffsetDb converts the loudness window from "finished mix" terms to the
    // terms of a take measured before the mix (calibrate it per app version; the default is measured on one song, see README).
    function targetFor(styleId, baseTone, centres, vobOffsetDb) {
        const st = STYLES[styleId] || STYLES.universal, id = STYLES[styleId] ? styleId : "universal";
        const toneDb = baseTone.map((v, i) => { let d = 0; st.tone.forEach(([lo, hi, db]) => { if (centres[i] >= lo && centres[i] <= hi) d += db; }); return v + d; });
        const off = vobOffsetDb == null ? 0 : vobOffsetDb;
        return { id, label: st.label, toneDb, voiceOverBeatDb: [st.vob[0] + off, st.vob[1] + off], crestDb: st.crest.slice(), snrMinDb: st.snr, source: "built-in estimate (not measured from a library of records)" };
    }

    const refLevelOf = (db, centres) => { let t = 0, n = 0; centres.forEach((f, i) => { if (f >= 500 && f <= 2000) { t += db[i]; n++; } }); return n ? t / n : 0; };
    // how much more (+) or less (-) energy each band has than the target, after both are brought to the same overall level
    function deviation(measuredDb, targetDb, centres) {
        const rm = refLevelOf(measuredDb, centres), rt = refLevelOf(targetDb, centres);
        return measuredDb.map((v, i) => (v - rm) - (targetDb[i] - rt));
    }

    // ---- what is wrong with a take, with no second take needed ------------------------------------------------------------------------
    // x: mono Float32Array. Returns the recording facts the fault catalog needs, or null when there is not enough audio.
    function takeStats(x, sr) {
        const N = 2048, nF = Math.floor(x.length / N);
        if (nF < 8) return null;
        const rms = new Float64Array(nF), pk = new Float64Array(nF); let dcSum = 0;
        for (let f = 0; f < nF; f++) { let s2 = 0, d = 0, m = 0; for (let i = f * N, e = i + N; i < e; i++) { const v = x[i]; s2 += v * v; d += v; const a = v < 0 ? -v : v; if (a > m) m = a; } rms[f] = Math.sqrt(s2 / N); pk[f] = m; dcSum += d; }
        const sorted = Array.from(rms).sort((a, b) => a - b), pct = (q) => sorted[Math.min(nF - 1, Math.floor(q * nF))];
        const thr = Math.max(1e-6, pct(0.95) * 0.1), db = (v) => 20 * Math.log10(v + 1e-12);
        const actIdx = []; for (let f = 0; f < nF; f++) if (rms[f] >= thr) actIdx.push(f);
        if (actIdx.length < 5) return null;
        const actDb = actIdx.map((f) => db(rms[f])).sort((a, b) => a - b);
        const activeDb = median(actDb), dynDb = actDb[Math.floor(actDb.length * 0.9)] - actDb[Math.floor(actDb.length * 0.1)];
        const quiet = sorted.filter((v) => v > 1e-5), floorDb = quiet.length ? db(quiet[Math.floor(quiet.length * 0.1)]) : -120;
        const crestDb = median(actIdx.map((f) => db(pk[f] / (rms[f] + 1e-12))));
        let clipRun = 0, clipN = 0, nz = 0;
        for (const f of actIdx) for (let i = f * N, e = i + N; i < e; i++) { const a = x[i] < 0 ? -x[i] : x[i]; nz++; if (a >= 0.985) { clipRun++; } else { if (clipRun >= 3) clipN += clipRun; clipRun = 0; } }
        if (clipRun >= 3) clipN += clipRun;
        // long-term spectrum of the quiet frames (hum) and of the active frames (rumble)
        const NF = 4096, spectrumOf = (frames) => { const P = new Float64Array(NF / 2), re = new Float64Array(NF), im = new Float64Array(NF); let n = 0;
            for (const f of frames) { const base = f * N; if (base + NF > x.length) continue; for (let i = 0; i < NF; i++) { re[i] = x[base + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (NF - 1))); im[i] = 0; } fft(re, im); for (let k = 0; k < NF / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k]; n++; }
            return n ? { P, n } : null; };
        const binHz = sr / NF, bin = (hz) => Math.round(hz / binHz);
        const quietFrames = []; { const qthr = pct(0.25); for (let f = 0; f < nF && quietFrames.length < 60; f++) if (rms[f] > 1e-5 && rms[f] <= qthr) quietFrames.push(f); }
        let humDb = 0, humHz = 0; const qs = quietFrames.length >= 12 ? spectrumOf(quietFrames) : null;
        if (qs) for (const f0 of [50, 60]) {
            let tot = 0, cnt = 0;
            for (let h = 1; h <= 3; h++) { const kc = bin(f0 * h); let peak = 0; for (let k = kc - 1; k <= kc + 1; k++) peak = Math.max(peak, qs.P[k]); const nb = []; for (let k = kc - 24; k <= kc + 24; k++) if (Math.abs(k - kc) > 3 && k > 1) nb.push(qs.P[k]); tot += 10 * Math.log10((peak + 1e-20) / (median(nb) + 1e-20)); cnt++; }
            if (tot / cnt > humDb) { humDb = tot / cnt; humHz = f0; }
        }
        let rumbleDb = -60; const as = spectrumOf(actIdx.filter((_, i) => i % Math.max(1, Math.floor(actIdx.length / 120)) === 0));
        if (as) { let lo = 0, hi = 0; for (let k = bin(20); k <= bin(70); k++) lo += as.P[k]; for (let k = bin(150); k <= bin(2000); k++) hi += as.P[k]; rumbleDb = 10 * Math.log10((lo + 1e-20) / (hi + 1e-20)); }
        return { activeDb, floorDb, snrDb: Math.max(0, activeDb - floorDb), dynDb, crestDb, clipShare: nz ? clipN / nz : 0, dc: dcSum / (nF * N), peakDb: db(sorted[nF - 1]), humDb, humHz, rumbleDb, activeSec: actIdx.length * N / sr };
    }

    // The faults a vocal take can have, each with how bad it is (0..1) and what, if anything, Voxloop does about it.
    //   fix.kind "tone"  -> corrected by the take plan (match EQ);  "hum"/"hp" -> notch / high-pass in the same step;  null -> reported, not fixable here
    const TONE_FAULTS = [
        { id: "boomy", label: "boomy (too much 100-200 Hz)", lo: 100, hi: 200, sign: 1, thr: 4, ramp: 6 },   // v2.44.7: was not looked for at all
        { id: "muddy", label: "muddy (too much 160-320 Hz)", lo: 150, hi: 320, sign: 1, thr: 4, ramp: 6 },
        { id: "boxy", label: "boxy (too much 320-650 Hz)", lo: 320, hi: 650, sign: 1, thr: 4, ramp: 6 },
        { id: "nasal", label: "nasal / honky (too much 800 Hz-1.6 kHz)", lo: 800, hi: 1600, sign: 1, thr: 4, ramp: 6 },
        { id: "harsh", label: "harsh (too much 2.5-5 kHz)", lo: 2500, hi: 5100, sign: 1, thr: 4, ramp: 6 },
        { id: "thin", label: "thin (too little 200-500 Hz)", lo: 200, hi: 520, sign: -1, thr: 5, ramp: 6 },
        { id: "dull", label: "dull (too little 1.5-5 kHz)", lo: 1500, hi: 5100, sign: -1, thr: 4, ramp: 6 },
        { id: "airless", label: "airless (too little above 8 kHz)", lo: 8000, hi: 13000, sign: -1, thr: 6, ramp: 6 },
        { id: "hissy", label: "hissy (too much above 6 kHz)", lo: 6000, hi: 13000, sign: 1, thr: 4, ramp: 6 }
    ];
    const LIMITS_FAULT = { humDb: 9, rumbleDb: -8, clipShare: 0.0005, dc: 0.004, quietDb: -38, dynDb: 16, crestLowDb: 7, sibilantRiseDb: 6 };
    function diagnose(stats, devDb, centres, target) {
        const out = [], ramp = (x, thr, span) => clamp((x - thr) / span + 0.2, 0.2, 1);
        const mean = (lo, hi) => { let t = 0, n = 0; centres.forEach((f, i) => { if (f >= lo && f <= hi) { t += devDb[i]; n++; } }); return n ? t / n : 0; };
        if (devDb) {
            TONE_FAULTS.forEach((f) => { const v = f.sign * mean(f.lo, f.hi); if (v >= f.thr) out.push({ id: f.id, label: f.label, severity: ramp(v, f.thr, f.ramp), value: +v.toFixed(1), unit: "dB", fix: { kind: "tone" } }); });
            const sib = mean(5000, 9000) - mean(2000, 4000);
            if (sib >= LIMITS_FAULT.sibilantRiseDb) out.push({ id: "sibilant", label: "sibilant (S sounds stand out)", severity: ramp(sib, LIMITS_FAULT.sibilantRiseDb, 6), value: +sib.toFixed(1), unit: "dB", fix: null, note: "the De-Esser in the effects chain handles this" });
        }
        if (stats) {
            const snrMin = (target && target.snrMinDb) || 18;
            if (stats.snrDb < snrMin) out.push({ id: "noisy", label: "noisy (the room is only " + stats.snrDb.toFixed(0) + " dB under the voice)", severity: ramp(snrMin - stats.snrDb, 0, 12), value: +stats.snrDb.toFixed(0), unit: "dB", fix: null, note: "the Pipeline's clean-up step reduces it" });
            if (stats.humDb >= LIMITS_FAULT.humDb) out.push({ id: "hum", label: "mains hum at " + stats.humHz + " Hz", severity: ramp(stats.humDb, LIMITS_FAULT.humDb, 12), value: +stats.humDb.toFixed(0), unit: "dB", fix: { kind: "hum", hz: stats.humHz } });
            if (stats.rumbleDb >= LIMITS_FAULT.rumbleDb) out.push({ id: "rumble", label: "low rumble under 70 Hz", severity: ramp(stats.rumbleDb, LIMITS_FAULT.rumbleDb, 12), value: +stats.rumbleDb.toFixed(0), unit: "dB", fix: { kind: "hp", hz: 90 } });
            if (Math.abs(stats.dc) >= LIMITS_FAULT.dc) out.push({ id: "dc", label: "a constant offset in the recording (DC)", severity: 0.3, value: +stats.dc.toFixed(4), unit: "", fix: { kind: "hp", hz: 20 } });
            if (stats.clipShare >= LIMITS_FAULT.clipShare) out.push({ id: "clipped", label: "clipped (" + (stats.clipShare * 100).toFixed(2) + "% of the audio hit the ceiling)", severity: ramp(stats.clipShare, LIMITS_FAULT.clipShare, 0.01), value: +(stats.clipShare * 100).toFixed(2), unit: "%", fix: null, note: "recorded too hot; that cannot be undone afterwards" });
            if (stats.activeDb < LIMITS_FAULT.quietDb) out.push({ id: "quiet", label: "very quiet recording (" + stats.activeDb.toFixed(0) + " dBFS)", severity: 0.4, value: +stats.activeDb.toFixed(0), unit: "dBFS", fix: null, note: "the lane level brings it up to the song" });
            const crest = (target && target.crestDb) || [8, 15];
            if (stats.dynDb > LIMITS_FAULT.dynDb) out.push({ id: "uneven", label: "very uneven level (" + stats.dynDb.toFixed(0) + " dB between soft and loud words)", severity: ramp(stats.dynDb, LIMITS_FAULT.dynDb, 8), value: +stats.dynDb.toFixed(0), unit: "dB", fix: null, note: "the compressor in the effects chain evens it" });
            if (stats.crestDb < Math.min(LIMITS_FAULT.crestLowDb, crest[0] - 1)) out.push({ id: "squashed", label: "already squashed (peaks only " + stats.crestDb.toFixed(0) + " dB over the average)", severity: ramp(crest[0] - stats.crestDb, 0, 6), value: +stats.crestDb.toFixed(0), unit: "dB", fix: null, note: "compression was already applied when it was recorded; more would only hurt" });
        }
        return out.sort((a, b) => b.severity - a.severity);
    }

    // ---- planning all the takes together ----------------------------------------------------------------------------------------------
    // takes: [{ id, devDb (deviation from the target, per band), secs, stats? }]. Returns one plan per take: match-EQ gains plus the numbers behind them.
    //   quality  how close a take already is to the target (1 = on it)
    //   consensus the quality- and length-weighted tone of all the takes
    //   alpha    how much to trust the TARGET over the other takes: 1 for a single take; otherwise higher the further the takes, taken together,
    //            are from the target (a pair of takes that agree with each other but are both off the target should be pulled to the target,
    //            not left agreeing with each other's flaws)
    function planTakes(takes, options) {
        const o = Object.assign({ strength: 0.8, maxCut: -8, maxBoost: 3, deadband: 1.0, minGap: 1.5, centres: null, alphaMin: 0.3, alphaMax: 0.9 }, options || {});
        const C = o.centres, idx = []; C.forEach((f, i) => { if (f >= 250 && f <= 12700) idx.push(i); });
        const gapOf = (dev) => idx.reduce((s, i) => s + Math.abs(dev[i]), 0) / idx.length;
        // how far the WORST stretch of the tone is from the target (three neighbouring bands): a boxy or dull take has one bad region, and an
        // average over all the bands would hide it
        const worstOf = (dev) => { let w = 0; for (let k = 0; k + 2 < idx.length; k++) { const m = (Math.abs(dev[idx[k]]) + Math.abs(dev[idx[k + 1]]) + Math.abs(dev[idx[k + 2]])) / 3; if (m > w) w = m; } return w; };
        const ts = takes.map((t) => { const q = Math.exp(-worstOf(t.devDb) / 8); return { t, q, w: q * Math.max(1, t.secs || 1) }; });
        const W = ts.reduce((s, x) => s + x.w, 0) || 1, qc = ts.reduce((s, x) => s + x.w * x.q, 0) / W;
        const alpha = takes.length === 1 ? 1 : clamp(1 - qc, o.alphaMin, o.alphaMax);
        const cons = C.map((_, i) => ts.reduce((s, x) => s + x.w * x.t.devDb[i], 0) / W);
        const rnd = (g) => Math.round(g * 2) / 2;
        return ts.map((x) => {
            // Between the take's own tone and the target (0): the other takes only decide HOW FAR it moves, never away from the target. A take that is
            // already on the target is therefore never dragged toward a worse one, and one that is off is never pushed past the target.
            const goal = cons.map((c, i) => { const d = x.t.devDb[i]; return clamp((1 - alpha) * c, Math.min(0, d), Math.max(0, d)); });
            const raw = goal.map((g, i) => g - x.t.devDb[i]);                                  // + = this take needs more energy here
            const inRange = idx.map((i) => raw[i]).sort((a, b) => a - b), off = inRange[inRange.length >> 1];
            const diff = raw.map((v) => v - off);                                              // the overall level is handled elsewhere
            const around = (f) => { let t = 0, c = 0; C.forEach((fc, i) => { if (Math.abs(Math.log2(fc / f)) <= 1 / 3 + 1e-6) { t += diff[i]; c++; } }); return c ? t / c : 0; };
            const noisy = x.t.stats && x.t.stats.snrDb != null && x.t.stats.snrDb < 15;       // never boost the top of a noisy take: it lifts the hiss
            const gains = {};
            MATCH_CENTRES.forEach((f) => { let g = clamp(o.strength * around(f), o.maxCut, o.maxBoost); if (f < 250 && g > 0) g = 0; /* the low band only ever CUTS: boosting it makes a take boomy */ if (noisy && f >= 5000 && g > 0) g = 0; if (Math.abs(g) < o.deadband) g = 0; gains["g" + f] = rnd(g); });
            let as = 0, ac = 0; C.forEach((f, i) => { if (f >= 10000 && f <= 12700) { as += diff[i]; ac++; } });
            let air = clamp(o.strength * (as / (ac || 1)), o.maxCut, noisy ? 0 : 2); if (Math.abs(air) < o.deadband) air = 0; gains.air = rnd(air);
            const remaining = idx.reduce((s, i) => s + Math.abs(diff[i]), 0) / idx.length;
            return { id: x.t.id, gains, quality: x.q, alpha, gapToTargetDb: gapOf(x.t.devDb), worstDb: worstOf(x.t.devDb), gapToPlanDb: remaining, needed: Object.keys(gains).some((k) => gains[k] !== 0) };            // a localized fault (one bad stretch) must count: the mean gap would hide it
        });
    }

    // ---- balance: how loud each singer sits over the beat -------------------------------------------------------------------------------
    // vocal, beat: mono Float32Array at the same rate and the same time zero. Returns the median (over the stretches where the voice is singing)
    // of how far the voice's 300 Hz-4 kHz band stands above the same band of the beat, or null when there is too little singing to judge.
    function voiceOverBeatDb(vocal, beat, sr, opts) {
        const o = Object.assign({ winSec: 2, minActive: 3, activeBelowPeakDb: 18 }, opts || {});
        const total = Math.min(vocal.length, beat.length) / sr, win = [];
        for (let t = 0; t + o.winSec <= total + 1e-9; t += o.winSec) win.push({ v: bandDb([vocal], sr, t, t + o.winSec, 300, 4000), b: bandDb([beat], sr, t, t + o.winSec, 300, 4000) });
        const peak = Math.max(...win.map((w) => w.v));
        const act = win.filter((w) => w.v > -90 && w.v >= peak - o.activeBelowPeakDb && w.b > -90);
        if (act.length < o.minActive) return null;
        return { vobDb: median(act.map((w) => w.v - w.b)), windows: act.length };
    }
    // lanes: [{ id, vobDb (INCLUDING the gain the lane already gets), secs }]. Returns the level they are all brought to and a trim for each.
    // The level is the lanes' median (the weighted midpoint for two), kept inside the style's loudness window: if the singer who happens to be the
    // MAJORITY is the one sitting too hot, the median would call the quiet singer wrong; the window decides who is off.
    function planBalance(lanes, window_, options) {
        const o = Object.assign({ strength: 0.8, cap: 6, deadband: 1.0 }, options || {});
        const v = lanes.filter((l) => l && l.vobDb != null && isFinite(l.vobDb));
        if (v.length < 2) return { refDb: v.length ? v[0].vobDb : null, trims: {}, moved: [] };
        let ref = leadReference(v.map((l) => ({ db: l.vobDb, sec: l.secs })));
        if (window_ && window_.length === 2) ref = clamp(ref, window_[0], window_[1]);
        const trims = {}, moved = [];
        v.forEach((l) => { const d = ref - l.vobDb; if (Math.abs(d) < o.deadband) { trims[l.id] = 0; return; } const t = Math.round(clamp(o.strength * d, -o.cap, o.cap) * 2) / 2; trims[l.id] = t; if (t) moved.push({ id: l.id, trimDb: t, fromDb: l.vobDb, toDb: l.vobDb + t }); });
        return { refDb: ref, trims, moved };
    }

    // ---- Per-take tuning: when is each lead take singing? ---------------------------------------------------------------------------------
    // x: mono Float32Array on the song's own time (a lane timeline). Returns [{from,to}] seconds where it is singing: frames within 35 dB of its loudest
    // (and above -50 dBFS), gaps shorter than a second joined, blips under 0.3 s dropped.
    function activityRanges(x, sr, opts) {
        const o = Object.assign({ frameSec: 0.1, belowPeakDb: 35, floorDb: -50, joinSec: 1.0, minSec: 0.3 }, opts || {});
        const N = Math.max(1, Math.round(o.frameSec * sr)), nF = Math.floor(x.length / N), db = new Float64Array(nF); let peak = -200;
        for (let f = 0; f < nF; f++) { let s2 = 0; for (let i = f * N, e = i + N; i < e; i++) s2 += x[i] * x[i]; db[f] = 10 * Math.log10(s2 / N + 1e-20); if (db[f] > peak) peak = db[f]; }
        const thr = Math.max(o.floorDb, peak - o.belowPeakDb), raw = []; let a = -1;
        for (let f = 0; f <= nF; f++) { const on = f < nF && db[f] >= thr; if (on && a < 0) a = f; if (!on && a >= 0) { raw.push({ from: a * o.frameSec, to: f * o.frameSec }); a = -1; } }
        return mergeRanges(raw, o.joinSec).filter((r) => r.to - r.from >= o.minSec);
    }
    function mergeRanges(ranges, joinSec) {
        const r = ranges.slice().sort((p, q) => p.from - q.from), out = [];
        for (const x of r) { const last = out[out.length - 1]; if (last && x.from <= last.to + (joinSec || 0)) last.to = Math.max(last.to, x.to); else out.push({ from: x.from, to: x.to }); }
        return out;
    }
    // everything in [0,total] that is NOT inside the given ranges
    function complementRanges(ranges, total) {
        const m = mergeRanges(ranges, 0), out = []; let t = 0;
        for (const r of m) { if (r.from > t) out.push({ from: t, to: Math.min(r.from, total) }); t = Math.max(t, r.to); }
        if (t < total) out.push({ from: t, to: total });
        return out.filter((r) => r.to > r.from);
    }

    // ---- Translation: will the finished mix hold up on other speakers? -----------------------------------------------------------------------
    // This cannot HEAR a phone or a car. It measures the finished mix for the things that make a mix fall apart on them, and reports plainly.
    //   mono       summed to mono (a phone, a club system, a smart speaker) a mix with a phase problem loses level and can lose the voice
    //   phone      a small speaker plays nothing under about 150 Hz: how much of the mix's energy is down there is how much it loses
    //   car/boom   a lot of energy under 60 Hz booms in a car and eats headroom on a big system
    //   width      much more energy in the sides than in the middle collapses on a phone and sounds hollow in mono
    function translation(chs, sr, opts) {
        const o = Object.assign({ monoLossDb: -3, phoneLossDb: 6, subShareDb: -8, sideOverMidDb: 0 }, opts || {});
        const L = chs[0], R = chs.length > 1 ? chs[1] : chs[0], N = 8192, hop = 16384, n = Math.min(L.length, R.length);
        if (n < N * 4) return null;
        const bandSum = (P, lo, hi) => { let t = 0; for (let k = Math.max(1, Math.floor(lo * N / sr)); k <= Math.min(N / 2 - 1, Math.ceil(hi * N / sr)); k++) t += P[k]; return t; };
        const w = new Float64Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
        const Pm = new Float64Array(N / 2), Ps = new Float64Array(N / 2), Pl = new Float64Array(N / 2), Pr = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N);
        let frames = 0;
        const acc = (sel, P) => { for (let i = 0; i < N; i++) { re[i] = sel(i) * w[i]; im[i] = 0; } fft(re, im); for (let k = 0; k < N / 2; k++) P[k] += re[k] * re[k] + im[k] * im[k]; };
        for (let st = 0; st + N <= n; st += hop) { acc((i) => (L[st + i] + R[st + i]) / 2, Pm); acc((i) => (L[st + i] - R[st + i]) / 2, Ps); acc((i) => L[st + i], Pl); acc((i) => R[st + i], Pr); frames++; }
        const dB = (x) => 10 * Math.log10(x + 1e-20), full = (P) => bandSum(P, 20, 20000);
        const out = [];
        // mono: power of (L+R)/2 against the average power of the two channels (0 dB when both are identical, -inf when they cancel)
        const monoLoss = dB(full(Pm)) - dB((full(Pl) + full(Pr)) / 2);
        if (chs.length > 1 && monoLoss < o.monoLossDb) out.push({ id: "mono", severity: clamp((o.monoLossDb - monoLoss) / 9 + 0.3, 0.3, 1), value: +monoLoss.toFixed(1), label: "Summed to mono (a phone, a club system, a smart speaker) the mix loses " + Math.abs(monoLoss).toFixed(1) + " dB: parts of it are out of phase between left and right." });
        // phone: loudness lost when everything under 150 Hz and over 8 kHz is gone
        const tot = full(Pm) + full(Ps), keep = bandSum(Pm, 150, 8000) + bandSum(Ps, 150, 8000), phoneLoss = dB(tot) - dB(keep);
        if (phoneLoss > o.phoneLossDb) out.push({ id: "phone", severity: clamp((phoneLoss - o.phoneLossDb) / 8 + 0.3, 0.3, 1), value: +phoneLoss.toFixed(1), label: "On a phone speaker (nothing under about 150 Hz) the mix loses " + phoneLoss.toFixed(1) + " dB, because most of its energy is bass. The voice and the rest should carry it there." });
        const sub = dB(bandSum(Pm, 30, 60)) - dB(tot);
        if (sub > o.subShareDb) out.push({ id: "boom", severity: clamp((sub - o.subShareDb) / 6 + 0.3, 0.3, 1), value: +sub.toFixed(1), label: "A lot of the energy sits under 60 Hz (" + sub.toFixed(1) + " dB of the total): it can boom in a car and eat headroom on a big system." });
        const sideMid = dB(full(Ps)) - dB(full(Pm));
        if (chs.length > 1 && sideMid > o.sideOverMidDb) out.push({ id: "wide", severity: clamp(sideMid / 6 + 0.3, 0.3, 1), value: +sideMid.toFixed(1), label: "The sides carry more energy than the middle (" + sideMid.toFixed(1) + " dB): very wide, and it will sound hollow on a phone or in mono." });
        return { findings: out, monoLossDb: monoLoss, phoneLossDb: phoneLoss, subShareDb: sub, sideOverMidDb: sideMid };
    }
    function describeTranslation(t) { return t && t.findings.length ? t.findings.map((f) => "Producer check (translation): " + f.label + " Reported only.") : []; }

    // ---- Smoothness: is a take steady? ---------------------------------------------------------------------------------------------------------
    // Added after a listener said a mix "was not smooth, like shaking". Measured in isolation, none of the processing stages added shake (timing warp,
    // tuning, the Studio effects and the noise clean-up each changed fast pitch wobble by under 1.5 cents), so the first question is how steady each take
    // is to begin with. Pitch wobble is read inside steady voiced runs (at least half a second) from the tune engine's tracker, with the slow trend
    // (note changes, slow drift) removed and any reading more than 60 cents off the trend thrown away: those are tracker errors (octave slips), which
    // on the first attempt made a harmless stage look like it tripled the wobble.
    //   vibCents   wobble at vibrato speed (4-8 Hz)        midCents   8-12 Hz        fastCents   12-30 Hz         loudDb  loudness wobble 4-8 Hz
    // A natural voice (measured on a synthetic singer and on real takes) has vibrato of 15-25 cents and almost nothing above 12 Hz; a take that is
    // shaky shows up as wobble at 8 Hz and above, and loudness wobble. This is REPORTED, never fixed automatically: whether it is "shaky" or simply
    // a voice is a decision for ears.
    function smoothness(x, sr, opts) {
        opts = opts || {};
        const eng = opts.engine || (root.createTuneEngine ? root.createTuneEngine() : null);
        if (!eng || !eng.trackPitch) return null;
        const t = eng.trackPitch(x, sr, {}), n = t.midi.length, hopS = t.hop / (t.sampleRate || sr), fsT = 1 / hopS;
        const ok = (k) => isFinite(t.midi[k]) && t.midi[k] > 33 && t.midi[k] < 100 && (!t.conf || t.conf[k] >= 0.5);
        const env = (k) => { let s2 = 0, c = 0; for (let j = k * t.hop, e = Math.min(x.length, (k + 1) * t.hop); j < e; j++) { s2 += x[j] * x[j]; c++; } return 10 * Math.log10(s2 / Math.max(1, c) + 1e-12); };
        const acc = { v: 0, m: 0, f: 0, l: 0, n: 0 }, W = 35;
        const detr = (v) => v.map((val, k) => { let s = 0, c = 0; for (let m = Math.max(0, k - (W >> 1)); m <= Math.min(v.length - 1, k + (W >> 1)); m++) { s += v[m]; c++; } return val - s / c; });
        const band = (v, lo, hi) => { let nn = 1; while (nn < v.length) nn <<= 1; nn = Math.max(nn, 256); const re = new Float64Array(nn), im = new Float64Array(nn); for (let i = 0; i < v.length; i++) re[i] = v[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (v.length - 1))); fft(re, im); let p = 0; for (let k = 1; k < nn / 2; k++) { const f = k * fsT / nn; if (f >= lo && f <= hi) p += re[k] * re[k] + im[k] * im[k]; } return p / (nn * v.length / 2); };
        let i = 0;
        while (i < n) {
            if (!ok(i)) { i++; continue; }
            let j = i; while (j < n && ok(j)) j++;
            if (j - i >= Math.round(0.5 / hopS)) {
                const c = [], e = []; for (let k = i; k < j; k++) { c.push(t.midi[k] * 100); e.push(env(k)); }
                const rc = detr(c).map((v) => clamp(v, -60, 60)), re_ = detr(e), len = rc.length;
                acc.v += band(rc, 4, 8) * len; acc.m += band(rc, 8, 12) * len; acc.f += band(rc, 12, 30) * len; acc.l += band(re_, 4, 8) * len; acc.n += len;
            }
            i = j;
        }
        const voicedSec = acc.n * hopS;
        if (voicedSec < (opts.minVoicedSec == null ? 2 : opts.minVoicedSec)) return null;
        const r = (v) => Math.sqrt(v / acc.n);
        return { vibCents: r(acc.v), midCents: r(acc.m), fastCents: r(acc.f), loudDb: r(acc.l), voicedSec };
    }
    // takes: [{ id, sm }] (sm from smoothness). A take is "less steady than the others" when its wobble at 8 Hz and above is at least twice the others'
    // (median) and clearly above what a natural voice has (12 cents), or its loudness wobble is at least twice the others' and over 1.5 dB.
    function compareSmoothness(takes) {
        const t = takes.filter((x) => x && x.sm), out = [];
        if (t.length < 2) return out;
        const med = (a) => { const s = a.slice().sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
        t.forEach((x) => {
            const others = t.filter((y) => y !== x), fast = x.sm.midCents + x.sm.fastCents, ofast = med(others.map((y) => y.sm.midCents + y.sm.fastCents)), oloud = med(others.map((y) => y.sm.loudDb));
            const shaky = fast >= 12 && fast >= 2 * ofast, tremolo = x.sm.loudDb >= 1.5 && x.sm.loudDb >= 2 * oloud;
            if (shaky || tremolo) out.push({ id: x.id, shaky, tremolo, fastCents: +fast.toFixed(1), othersFastCents: +ofast.toFixed(1), loudDb: +x.sm.loudDb.toFixed(2), othersLoudDb: +oloud.toFixed(2),
                why: x.id + " is less steady than the other lead takes: " + (shaky ? "its pitch wobbles " + fast.toFixed(0) + " cents at 8 Hz and above (the others " + ofast.toFixed(0) + ")" : "") + (shaky && tremolo ? " and " : "") + (tremolo ? "its loudness wobbles " + x.sm.loudDb.toFixed(1) + " dB (the others " + oloud.toFixed(1) + ")" : "") + ". Reported only: it may simply be the voice." });
        });
        return out;
    }


    // ---- phrase guard (v2.43.2) ----------------------------------------------------------------------------------
    // The Pipeline's tuner works on the whole vocal at once, and nothing checked what it did to each phrase. On the real song it produced (a) a
    // 0.2 s glitch where the tuned pitch sat at three times the sung one, and (b) stretches of fast singing moved 30-50 cents with extra stair-steps,
    // which is what "robotic" sounds like. midiO / midiT = the pitch tracks (semitones, NaN = unvoiced) of the vocal before and after tuning, on the
    // same frames. Each `win` seconds is judged on its own and handed back untuned if (1) a run of frames moved more than `glitchCents` (a correction
    // never legitimately moves a note that far: v2.44.5 raised this from 150, which flagged ordinary key-snapping (a note a semitone or two off the
    // key) and put about 70% of the song back untuned; the real glitches measured 1200-1950), or (2) the tuned pitch jumps in steps (> `jumpCents` between neighbouring frames) at least
    // `jumpDelta` more times a second than the sung one did, or (3) it was moved by `shiftMed` cents or more (median) AND became flatter by
    // `flatDelta` or more (a larger share of frames that do not move at all). Returns { revert: [{from, to, why}], judged }.
    function phraseGuard(midiO, midiT, hopSec, o) {
        o = Object.assign({ win: 1.0, glitchCents: 400, glitchFrames: 3, jumpCents: 35, jumpDelta: 2, shiftMed: 25, flatDelta: 0.05, flatCents: 3, minVoiced: 0.35 }, o || {});
        const n = Math.min(midiO.length, midiT.length), W = Math.max(8, Math.round(o.win / hopSec)), out = [];
        let judged = 0;
        for (let a = 0; a + W <= n; a += W) {
            const sh = [], dO = [], dT = []; let run = 0, maxRun = 0, voiced = 0, prevO = NaN, prevT = NaN;
            for (let i = a; i < a + W; i++) {
                const mo = midiO[i], mt = midiT[i], ok = isFinite(mo) && isFinite(mt);
                if (!ok) { run = 0; prevO = prevT = NaN; continue; }
                voiced++;
                const d = Math.abs(mt - mo) * 100; sh.push(d);
                if (d > o.glitchCents) { run++; if (run > maxRun) maxRun = run; } else run = 0;
                if (isFinite(prevO)) { dO.push(Math.abs(mo - prevO) * 100); dT.push(Math.abs(mt - prevT) * 100); }
                prevO = mo; prevT = mt;
            }
            if (voiced < o.minVoiced * W || dO.length < 10) continue;
            judged++;
            const secs = W * hopSec, jmp = (arr) => arr.filter((x) => x > o.jumpCents).length / secs / 2, flat = (arr) => arr.filter((x) => x < o.flatCents).length / arr.length;
            sh.sort((x, y) => x - y); const med = sh[sh.length >> 1];
            let why = "";
            if (maxRun >= o.glitchFrames) why = "a glitch: the tuned pitch jumped far from the sung one";
            else if (jmp(dT) - jmp(dO) >= o.jumpDelta) why = "tuning added pitch steps";
            else if (med >= o.shiftMed && flat(dT) - flat(dO) >= o.flatDelta) why = "heavy correction that made it flatter";
            if (why) out.push({ from: a * hopSec, to: (a + W) * hopSec, why });
        }
        const merged = [];
        out.forEach((r) => { const l = merged[merged.length - 1]; if (l && r.from - l.to < 0.01) { l.to = r.to; if (l.why.indexOf(r.why) < 0) l.why += "; " + r.why; } else merged.push(Object.assign({}, r)); });
        return { revert: merged, judged };
    }


    // ---- per-singer voice verdict (v2.44.5) --------------------------------------------------------------------
    // Voice ID used to give ONE label for the whole song (the mix of every lead lane). A song with a rapper and a singer, or one singer who raps
    // one verse, got an average that fitted nobody. Each lead lane is judged on its own audio in Studio; this combines them: a lane that is clearly
    // rapped is left as performed (unticked in "Tune these takes"), the rest decide the song's label (all sung = sung, anything else = mixed). All
    // lanes rapped = rapped. Fewer than two judged lanes, or a Vocals choice made by the person, leaves the whole-song label alone (returns null).
    // lanes = [{ label, ranges: [{from,to}], delivery, overridden }]
    function singerVerdict(lanes) {
        const known = (lanes || []).filter((l) => /^(sung|mixed|rapped)$/.test(l.delivery || ""));
        if (known.length < 2 || known.some((l) => l.overridden)) return null;
        const secs = (l) => (l.ranges || []).reduce((t, r) => t + Math.max(0, r.to - r.from), 0);
        const rapped = known.filter((l) => l.delivery === "rapped"), rest = known.filter((l) => l.delivery !== "rapped");
        let delivery;
        if (!rest.length) delivery = "rapped";
        else delivery = rest.every((l) => l.delivery === "sung") ? "sung" : "mixed";
        const skip = rest.length ? rapped : [];
        const parts = known.map((l) => l.label + ": " + l.delivery);
        return { delivery, skip: skip.map((l) => l.label), perSinger: known.map((l) => ({ label: l.label, delivery: l.delivery, secs: Math.round(secs(l)) })),
            note: "Judged singer by singer (" + parts.join(", ") + "), so the song is read as " + delivery + (skip.length ? "; " + skip.map((l) => l.label).join(" and ") + " left exactly as performed (rapped)" : "") + "." };
    }

    root.VLSongDoctor = { singerVerdict, phraseGuard, LIMITS, robotScore, judgeTune, relaxChain, hasTune, leadReference, nearestOffCents, parseRanges, blendRanges, sectionBalance, describeSections, smoothness, compareSmoothness, translation, describeTranslation, activityRanges, mergeRanges, complementRanges, STYLES, MATCH_CENTRES, targetFor, deviation, takeStats, diagnose, TONE_FAULTS, LIMITS_FAULT, planTakes, voiceOverBeatDb, planBalance, bandDb };
    if (typeof module !== "undefined" && module.exports) module.exports = root.VLSongDoctor;
})(typeof window !== "undefined" ? window : globalThis);
