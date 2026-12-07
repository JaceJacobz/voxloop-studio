// =====================================================================
// Key check after the master: is the voice that is IN the song in the beat's key?
//
// WHY: the listen-check after mastering (listencheck.js) heard true peak, loudness, bass, low-mids, rumble, left/right and the top end, and nothing
// about the singing itself. The tuner moves the voice onto the notes of the key it was given, so if that key was wrong the voice would be moved onto
// the wrong notes and nothing afterwards would say so; the Tune card warns about a voice that fits another key, but only on that card.
//
// WHAT IT HEARS (numbers from the tuner's own pitch tracker, pitchcorrect.js `keyListen`):
//   1. the finished voice against the key's seven notes: how much of the singing is on them, how far the held notes sit from the middle of a note,
//      and which notes are out of key. (After tuning this is nearly 100% by construction, so a good number here says "the tuning held", not "the key is right".)
//   2. the voice AS RECORDED against every key (the tuner's keyFit, taken from the Tune step, or measured here if the voice was not tuned): if another
//      key's seven notes explain the singing clearly better than the beat's key, that is the sign of a wrong key reading or of a voice sung in another key.
//
// WHAT IT DOES NOT DO: change anything. The voice is already inside the master, and the key is never moved because of the notes sung (a singer
// who is off key is not evidence about the beat: autodecide.js `keyDecision`). It reports, with the numbers, and says what to do about it.
//
// Pure: no DOM, no audio. `judge` takes numbers and returns words, so it runs in Node for tests.
// =====================================================================
(function (root, factory) {
    const api = factory();
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    root.VLKeyListen = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
    "use strict";

    const NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const LIMITS = {
        minVoicedSec: 4,        // less singing than this is not enough to judge
        minNotes: 8,            // fewer held notes than this (a rap, a spoken part, a few words) is not judged
        minNotesPerSec: 0.45,   // held notes per second of voice: below this it is speech-like
        okInKeyPct: 92,         // this much of the voice on the key's notes = in key
        looseCents: 30,         // held notes sitting further than this from the middle of a note, on average, are loose
        doubtGapPct: 12,        // another key explains the voice this many points better than the beat's key ...
        doubtMinPct: 75,        // ... and explains at least this much of it (a voice that is in no key at all gets about 60-70% from any key, by chance)
        agreePct: 5,            // the beat's key is within this many points of the best key for the voice: they agree
        raiseNotesPct: 3        // an out-of-key note is named only above this share of the voice
    };

    const nameOf = (rootPc, scale) => NOTE[((rootPc % 12) + 12) % 12] + " " + (String(scale).toLowerCase().indexOf("min") === 0 ? "minor" : "major");
    const relativeOf = (rootPc, scale) => String(scale).toLowerCase().indexOf("min") === 0 ? nameOf(rootPc + 3, "major") : nameOf(rootPc + 9, "minor");
    const pc = (v) => Math.round(v);
    const keyWords = (rootPc, scale) => nameOf(rootPc, scale) + ", which are also the notes of " + relativeOf(rootPc, scale);
    const cents = (n) => { const r = Math.round(n); return r + (r === 1 ? " cent" : " cents"); };

    // can the voice be judged at all?
    function judgeable(m, L) {
        if (!m) return false;
        if (!(m.voicedSec >= L.minVoicedSec)) return false;
        if (!(m.notes >= L.minNotes)) return false;
        return m.notes / Math.max(1, m.voicedSec) >= L.minNotesPerSec;
    }

    /**
     * @param c { key: {rootPc, scale, source}, finished: keyListen result of the voice in the song, tuned: boolean,
     *            raw: { fit: {selectedPct, bestPct, best:[{root, scale, pct}]}, inKeyPct } | null (the voice as recorded, when it was tuned),
     *            transposed: boolean (the tuner moved the whole voice into the key), limits }
     * @returns { status, lines, numbers }
     *   status: "in-key" | "off-key" | "doubt" | "skipped" | "no-key"
     */
    function judge(c) {
        const o = c || {}, L = Object.assign({}, LIMITS, o.limits || {}), k = o.key, m = o.finished;
        if (!k || k.rootPc == null) return { status: "no-key", lines: ["Key check: skipped, the beat's key is not known."], numbers: null };
        if (!judgeable(m, L)) {
            return { status: "skipped", lines: ["Key check: not judged. " + (m && m.voicedSec != null ? "There are only " + (m.notes || 0) + " held notes in " + m.voicedSec.toFixed(0) + " s of voice, which is rap or speech rather than singing, so there are no notes to check against a key." : "There is no voice to listen to.")], numbers: m ? { voicedSec: m.voicedSec, notes: m.notes } : null };
        }
        const lines = [], name = nameOf(k.rootPc, k.scale), words = keyWords(k.rootPc, k.scale);
        const numbers = { key: name, inKeyPct: m.inKeyPct, within25Pct: m.within25Pct, medianCents: m.medianCents, notes: m.notes, notesInKey: m.notesInKey, tuned: !!o.tuned };
        let status = "in-key";

        // ---- 1. the voice in the song against the key's notes
        if (m.inKeyPct >= L.okInKeyPct) {
            const loose = m.noteMedianCents != null && m.noteMedianCents > L.looseCents;
            lines.push(`Key check: the voice in the song sits in the beat's key. ${pc(m.inKeyPct)}% of the singing is on the notes of ${words}; the held notes sit ${cents(m.noteMedianCents != null ? m.noteMedianCents : m.medianCents)} from the middle of a note on average` + (loose ? " (loose: it is not tuned tightly)." : "."));
        } else {
            status = "off-key";
            const outs = (m.outOfKey || []).filter((x) => x.share * 100 >= L.raiseNotesPct).slice(0, 3).map((x) => `${NOTE[x.pc]} ${pc(x.share * 100)}%`);
            lines.push(`Key check: only ${pc(m.inKeyPct)}% of the singing in the song is on the notes of ${words}.` + (outs.length ? ` The notes off the key: ${outs.join(", ")}.` : "") + " " +
                (o.tuned ? "The tuner left these alone (lines it treated as rapped or as notes outside the key on purpose, or a note it could not hold), so they are as you sang them." : "The voice was not tuned, so these notes are as you sang them."));
        }

        // ---- 2. the voice as recorded against every key: does another key explain the singing clearly better?
        const fit = o.raw && o.raw.fit ? o.raw.fit : (!o.tuned && m.fit ? m.fit : null);
        if (fit && fit.best && fit.best.length && !o.transposed) {
            const sel = fit.selectedPct * 100, best = fit.bestPct * 100;
            numbers.rawSelectedPct = sel; numbers.rawBestPct = best;
            if (best - sel >= L.doubtGapPct && best >= L.doubtMinPct) {
                const alt = fit.best.slice(0, 2).map((b) => nameOf(b.root, b.scale)).join(" / ");
                status = status === "in-key" ? "doubt" : status;
                lines.unshift(`Key check, doubt: as recorded, ${pc(best)}% of your notes fit ${alt} but only ${pc(sel)}% fit ${name}. ` + (o.tuned ? `The tuner moved the singing onto ${name}'s notes, so it sits in the beat's key now, but notes that were right may have been bent. ` : "") +
                    `Either the beat's key was read wrong (set it by hand under the key card and run again), or you sang in another key than the beat (Tune can move the whole vocal into the beat's key).`);
            } else if (best - sel < L.agreePct && best >= L.doubtMinPct && o.tuned && o.raw && o.raw.inKeyPct != null) {
                lines.push(`As recorded, ${pc(o.raw.inKeyPct)}% of your singing was already on those notes, and no other key fits it better, so ${name} is a good reading for what you sang.`);
            }
        }
        return { status, lines, numbers };
    }

    /**
     * Listen: measure the voice in the song (a worker task, VLTune.keyListen) and judge it.
     * ctx = { tune: window.VLTune, key: {rootPc, scale, refCents, alsoAllow, source}, tuned, raw, transposed }
     */
    async function listen(channels, sr, ctx) {
        const o = ctx || {};
        if (!o.key || o.key.rootPc == null) return judge({ key: null });
        if (!o.tune || !o.tune.keyListen) return null;
        const finished = await o.tune.keyListen(channels, sr, { rootPc: o.key.rootPc, scale: String(o.key.scale || "major").toLowerCase(), refCents: o.key.refCents || 0, alsoAllow: o.key.alsoAllow });
        const r = judge({ key: o.key, finished, tuned: o.tuned, raw: o.raw, transposed: o.transposed, limits: o.limits });
        r.finished = finished;
        return r;
    }

    return { LIMITS, judge, listen, nameOf, relativeOf };
});
