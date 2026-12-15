// =====================================================================
// Listen-check after mastering: listen, correct, listen again (a bounded loop).
//
// WHY THE OLD "LISTEN PASS" ALMOST NEVER CORRECTED ANYTHING (measured on full Autopilot runs, v2.32.0):
//   1. Its peak test was dead code. It fired above -0.5 dBFS SAMPLE peak, but the master guarantees -1.1 dBTP, so it could not
//      fire after mastering. A fix that gave loudness back could still push the TRUE peak over the ceiling and nobody looked.
//   2. It never looked at loudness. Two songs that the master stopped 2.7 and 3.2 LU short of their target were both called
//      "peaks and top end are clean too".
//   3. It listened once. A fix that fell short (a cap, a prediction that was a little off) was reported as done and never
//      checked against its limit again, and the whole check ran as a side effect of one function with no record of what it heard.
//   4. With a voice singing nearly the whole song the tonal measuring cannot leave the voice out, so the allowances are bigger
//      (limits of +3.5 to +4.5 dB over the beat); a real song sits inside them, which is by design (see mixreview.js).
// What this does about it: every round it listens to the finished master (true peak, loudness against the target the brain
// chose, bass / low-mids / rumble / left-right against the beat, top end), corrects what is over its limit with the smallest
// fix, listens AGAIN, and goes round once more only if the last round changed something. At most `maxPasses` rounds; the cuts
// in the low end have one shared cap across rounds; a round that changed nothing ends the loop. The report says what was
// heard, what was done and what it sounded like afterwards, including when nothing was wrong.
//
// Nothing here touches the DOM or an audio context: the measuring tools are passed in (ctx), so it runs in Node for tests.
//   ctx = { MR: window.VLMixReview, reference: { beat, sr, activity, limits }, studio: { truePeakDb, measureTop, calmMixTop },
//           meter: window.VLLevels.engine, targetLufs, harshness, ceilingDb, maxPasses }
// =====================================================================
(function (root, factory) {
    const api = factory();
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    root.VLListenCheck = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const LIMITS = {
        maxPasses: 3,        // listen-correct-listen rounds, never more
        ceilingDb: -1.0,     // true-peak ceiling of the finished file (the master's own)
        tpTolDb: 0.05,       // over the ceiling by more than this: turn the song down
        shortDb: 0.8,        // quieter than the target by more than this: look for headroom to give back
        raiseKeepDb: 0.15,   // always leave this much of the headroom unused
        minHeadroomDb: 0.4,  // less true-peak headroom than this: a raise is not worth it
        maxRaiseDb: 1.5,     // never raise by more than this (more would be the master's job, with its limiter)
        lowCapDb: 4.5,       // total bass shelf cut over all rounds (same cap as mixreview.js)
        mudCapDb: 4.5        // total low-mid cut over all rounds
    };

    const sgn = (v) => (v >= 0 ? "+" : "") + v.toFixed(1);
    const f1 = (v) => v.toFixed(1);

    function loudnessOf(ch, sr, meter) { return meter.integrated(meter.momentary(meter.hopPowers(ch, sr))); }

    // everything cheap that can be read off the finished song
    function hear(ch, sr, ctx) {
        const h = {};
        if (ctx.studio && ctx.studio.truePeakDb) h.tpDb = ctx.studio.truePeakDb(ch);
        if (ctx.meter) { try { h.lufs = loudnessOf(ch, sr, ctx.meter); } catch (e) { h.lufs = null; } }
        if (ctx.studio && ctx.studio.measureTop) { try { const t = ctx.studio.measureTop(ch, sr); h.topDb = t && t.medianDb != null ? t.medianDb : null; } catch (e) { h.topDb = null; } }
        return h;
    }

    function scale(ch, db) { const k = Math.pow(10, db / 20); for (const x of ch) for (let i = 0; i < x.length; i++) x[i] *= k; }

    /**
     * @param channels  the finished, mastered song (copied; the corrected copy is returned)
     * @returns { channels, lines, passes, fixes, settled, heard }
     */
    function run(channels, sr, ctx) {
        const o = ctx || {}, L = Object.assign({}, LIMITS, o.limitsOverride || {});
        if (o.ceilingDb != null) L.ceilingDb = o.ceilingDb;
        if (o.maxPasses != null) L.maxPasses = Math.max(1, Math.min(5, o.maxPasses));
        let chs = channels.map((c) => Float32Array.from(c));
        const MR = o.MR, ref = o.reference, haveRef = !!(MR && ref && ref.beat && ref.beat[0] && ref.beat[0].length);
        const studio = o.studio || {}, haveTarget = o.targetLufs != null && Number.isFinite(o.targetLufs) && !!o.meter && !!studio.truePeakDb;
        const lines = [], passes = [], used = { low: 0, mud: 0, raise: 0 };
        let topDone = false, rumbleDone = false, lastReview = null, firstHeard = null, noRoom = null;

        for (let pass = 1; pass <= L.maxPasses; pass++) {
            const rec = { pass, found: [], did: [], before: hear(chs, sr, o), after: null, notes: [] };
            if (!firstHeard) firstHeard = rec.before;
            const say = [];

            // ---- A. tonal: rumble, bass, low-mids, left/right, against the beat (mixreview.js) ----
            if (haveRef) {
                try {
                    const lim = Object.assign({}, ref.limits || {}, { maxLowCutDb: L.lowCapDb - used.low, maxMudCutDb: L.mudCapDb - used.mud });
                    const r = MR.review(chs, sr, { reference: ref.beat, referenceSr: ref.sr || sr, activity: ref.activity || null, limits: lim, genreId: (ref.brain && (ref.brain.genreId || (ref.brain.genre && ref.brain.genre.genreId))) || null });
                    lastReview = r;
                    r.fixes.forEach((id) => { rec.found.push(id); rec.did.push(id); });
                    if (r.heard && r.heard.cuts) { used.low += r.heard.cuts.lowDb || 0; used.mud += r.heard.cuts.mudDb || 0; }
                    if (r.fixes.length) say.push(...r.lines);
                    else if (pass === 1) say.push(...r.lines);          // "all inside the limits", with the numbers
                    rec.tonal = r.heard ? { before: r.heard.before, after: r.heard.after, beat: r.heard.beat, limits: r.heard.limits, masked: r.heard.masked } : null;
                } catch (error) {
                    console.error("Producer check failed:", error);
                    say.push("Producer check skipped (something went wrong); the mix was left as it is.");
                    lastReview = null;
                }
            }

            // ---- B. harsh top end, once (the cut is a known filter; the re-listen below reports what it sounds like) ----
            if (!topDone && studio.calmMixTop && o.harshness !== "off") {
                topDone = true;
                try {
                    const before = studio.measureTop(chs, sr), top = studio.calmMixTop(chs, sr);
                    if (top.applied) {
                        chs = top.channels; const after = studio.measureTop(chs, sr);
                        rec.found.push("top"); rec.did.push("top");
                        say.push(`Listen pass: the top end was bright (${f1(before.medianDb)} dB against the body, smooth is about -15), so it was eased by ${f1(top.cutDb)} dB around 6 kHz (now ${f1(after.medianDb)} dB).`);
                    }
                } catch (error) { console.error("Top-end check failed:", error); }
            }

            // ---- C. true peak, then loudness against the brain's target ----
            if (studio.truePeakDb) {
                let tp = studio.truePeakDb(chs);
                if (tp > L.ceilingDb + L.tpTolDb) {
                    const down = tp - L.ceilingDb + 0.02;
                    scale(chs, -down); rec.found.push("peak"); rec.did.push("peak");
                    say.push(`Listen check: the true peak was ${f1(tp)} dBTP (the ceiling is ${f1(L.ceilingDb)}); turned the song down ${f1(down)} dB so it cannot clip on a phone or in an MP3.`);
                } else if (haveTarget) {
                    const lufs = loudnessOf(chs, sr, o.meter), short = o.targetLufs - lufs, head = L.ceilingDb - tp;
                    if (short > L.shortDb) {
                        const left = L.maxRaiseDb - used.raise;                  // one shared cap for the whole loop, not one per round
                        if (head >= L.minHeadroomDb && left >= 0.2) {
                            const up = Math.min(short, head - L.raiseKeepDb, left);
                            scale(chs, up); used.raise += up; rec.found.push("quiet"); rec.did.push("quiet");
                            say.push(`Listen check: the song was ${f1(short)} LU quieter than the ${f1(o.targetLufs)} LUFS target and had ${f1(head)} dB of true-peak headroom left, so it was raised ${f1(up)} dB (the most this check may add is ${f1(L.maxRaiseDb)} dB) to ${f1(lufs + up)} LUFS.`);
                            noRoom = null;
                        } else noRoom = { short, lufs, head, capped: head >= L.minHeadroomDb };
                    } else noRoom = null;
                }
            }

            rec.after = hear(chs, sr, o);
            rec.say = say; passes.push(rec);
            lines.push(...say);
            if (!rec.did.length) break;                // listened, nothing to correct: finished
        }

        // ---- the re-listen summary: what it sounds like now, after the fixes ----
        const last = passes[passes.length - 1], changed = passes.some((p) => p.did.length), settled = !last.did.length;
        const fin = last.after || hear(chs, sr, o);
        if (changed) {
            const bits = [];
            const t = lastReview && lastReview.heard && lastReview.heard.after, b = lastReview && lastReview.heard && lastReview.heard.beat;
            if (t && b) { bits.push(`bass ${sgn(t.lowDb - b.lowDb)} dB against your beat`); bits.push(`low-mids ${sgn(t.mudDb - b.mudDb)} dB`); }
            if (fin.tpDb != null) bits.push(`true peak ${f1(fin.tpDb)} dBTP`);
            if (fin.lufs != null) bits.push(`${f1(fin.lufs)} LUFS`);
            lines.push(`Listened again after fixing (${passes.length} round${passes.length > 1 ? "s" : ""}): ${bits.join(", ")}.` + (settled ? " Nothing left to fix." : ` Stopped at the limit of ${L.maxPasses} rounds; what is left is described above.`));
        } else {
            const bits = [];
            if (fin.tpDb != null) bits.push(`true peak ${f1(fin.tpDb)} dBTP (ceiling ${f1(L.ceilingDb)})`);
            if (fin.lufs != null) bits.push(`${f1(fin.lufs)} LUFS` + (haveTarget ? ` (target ${f1(o.targetLufs)})` : ""));
            if (fin.topDb != null) bits.push(`top end ${f1(fin.topDb)} dB against the body`);
            lines.push(("Listen pass: " + (bits.length ? bits.join(", ") + ". " : "") + (noRoom ? "" : "Peaks, loudness and top end are clean too.")).trim());
        }
        if (noRoom) lines.push(noRoom.capped
            ? `Listen check: the song ended ${f1(noRoom.short)} LU under the ${f1(o.targetLufs)} LUFS target (${f1(noRoom.lufs)} LUFS). This check only gives back up to ${f1(L.maxRaiseDb)} dB of headroom; getting the rest is the master's job, and it stopped there on purpose to keep the drums open.`
            : `Listen check: the song ended ${f1(noRoom.short)} LU under the ${f1(o.targetLufs)} LUFS target (${f1(noRoom.lufs)} LUFS) with only ${f1(Math.max(0, noRoom.head))} dB of true-peak headroom, so it was left as it is: more level would need heavier limiting than the master allows, which squashes the drums. A quieter target keeps it open.`);

        const fixes = passes.reduce((n, p) => n + p.did.length, 0);
        return {
            channels: chs, lines, fixes, settled, passes: passes.map((p) => ({ pass: p.pass, found: p.found, did: p.did, before: p.before, after: p.after })),
            heard: lastReview && lastReview.heard ? lastReview.heard : null, firstHeard, final: fin, shortOfTarget: noRoom
        };
    }

    return { LIMITS, run, hear };
});
