/*
 * Voxloop — Studio lanes through the Pipeline (v2.40.0): the lead and the backing lanes travel as SEPARATE vocals.
 *
 * Before this, "Send to Pipeline" mixed every Studio lane into ONE vocal, and the Pipeline then tuned and tightened that one vocal as
 * if a single person had sung it. A pitch tracker follows one voice; on a lead with a harmony under it, it follows a blend of the two and
 * corrects notes the wrong amount (27-37 cents in tests), and the timing step lines up the syllables of the harmonies to the lead's.
 *
 * Now the Pipeline's vocal IS the lead (so the analysis, clean-up, timing and tuning all listen to one voice), and the backing lanes ride
 * along as stems:
 *   - clean-up:  every stem is cleaned, stretched and re-timed with the SAME time map the lead got (so a harmony stays where the lead is);
 *   - tuning:    every stem is tuned on its own (each is one voice), to the same key and settings, and moved by the same whole-vocal move
 *                the lead got when it was sung in another key;
 *   - the mix:   the stems are put back with the lead (a harmony built from the lead is built from the TUNED lead), with the backing
 *                treatment (harmony bus, adlib looks) that Studio chose, and the mix goes on exactly as it did with a single vocal.
 *
 * Which stems belong to which version of the lead is remembered per lead buffer (a WeakMap), so everything that swaps the lead for an
 * earlier or later version (the Finish page, "Return to default", a re-run of Tune) automatically gets the stems that match it.
 *
 * Pure bookkeeping and option rules, no audio of its own: the page passes in the engines. Runs in the page (window.VLStack) and in Node
 * (tests/backingstack.test.js).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.VLStack = api;
})(typeof self !== "undefined" ? self : this, function (root) {
    "use strict";

    const byLead = new WeakMap();      // lead buffer (a version of the lead) -> its stems
    const assembled = new WeakMap();   // lead buffer -> { key, result } the last assembly, so a re-mix does not rebuild it
    let pending = Promise.resolve();

    const same = (a, b) => Math.abs(a - b) < 0.02;

    // The stack that goes with this Pipeline vocal, or null. It is the lead's (the vocal is the lead alone) when the lengths agree; a vocal
    // the person loaded after Studio never matches, so a stale stack is ignored.
    function activeFor(state) {
        const st = state && state.studioStack, v = state && state.vocalBuffer;
        if (!st || !st.split || !Array.isArray(st.split.stems) || !st.split.stems.length || !v) return null;
        if (!same(st.split.leadSec, v.duration)) return null;
        return st;
    }

    // stems that belong to this exact version of the lead (null when we have none)
    function stemsFor(state, lead) {
        const st = activeFor(state); if (!st || !lead) return null;
        if (lead === state.vocalBuffer) return st.split.stems;
        return byLead.get(lead) || null;
    }
    function remember(lead, stems) { if (lead && stems) byLead.set(lead, stems); return stems; }

    // the newest version of the lead and the stems that match it. If the newest has no stems (the stem step failed), the stems of the
    // version before it are used when their length still fits, so the backing never disappears.
    function pick(state) {
        const st = activeFor(state); if (!st) return null;
        const chain = [state.tunedVocal, state.preparedVocal, state.vocalBuffer].filter(Boolean);
        const lead = chain[0];
        for (let i = 0; i < chain.length; i++) {
            const stems = stemsFor(state, chain[i]);
            if (stems && fits(stems, lead)) return { lead, stems, stage: i === 0 ? "current" : "earlier", stack: st };
        }
        return { lead, stems: null, stage: "none", stack: st };
    }
    // every audible stem has the lead's length (built stems carry no audio yet)
    function fits(stems, lead) {
        return stems.every((s) => !s.channels || (s.channels[0] && s.channels[0].length === lead.length));
    }

    // new stems: the same lanes, other audio
    function withAudio(stems, audioById) {
        return stems.map((s) => (audioById[s.id] ? Object.assign({}, s, { channels: audioById[s.id] }) : s));
    }
    const recorded = (stems) => (stems || []).filter((s) => s.kind === "recorded" && s.channels && s.channels.length);

    // How a backing stem is tuned: like the lead (same key, speed, strength, reference pitch), except for what only suits the lead's own
    // notes. The lead's line-by-line zones are the lead's; the whole-vocal move is the one the lead needed (so a vocal sung a step off the key
    // moves together with its harmonies, which keeps the intervals the singer sang).
    function stemTuneOptions(leadOptions, leadResult) {
        const o = Object.assign({}, leadOptions || {});
        delete o.zones;
        const moved = (leadResult && ((leadResult.transposeAuto || 0) + (leadResult.transposeManual || 0))) || (leadOptions && leadOptions.manualSemitones) || 0;
        o.manualSemitones = Math.round(moved);
        o.autoTranspose = false;
        o.testDetune = false;
        return o;
    }

    // Tune every recorded stem on its own and remember the result for the tuned lead.
    //   deps: { tune: { tuneVocal(channels, sr, options, onProgress) }, status(text) }
    function tuneStems(state, inLead, outLead, leadOptions, leadResult, deps) {
        const job = (async () => {
            const stems = stemsFor(state, inLead); if (!stems || !outLead) return null;
            const list = recorded(stems); if (!list.length) return remember(outLead, stems);
            const opts = stemTuneOptions(leadOptions, leadResult), out = {}, sr = inLead.sampleRate;
            for (let i = 0; i < list.length; i++) {
                const s = list[i];
                if (deps && deps.status) deps.status("Tuning backing lane " + (i + 1) + " of " + list.length + "…");
                const r = await deps.tune.tuneVocal(s.channels.map((c) => Float32Array.from(c)), sr, opts, (f) => { if (deps.status) deps.status("Tuning backing lane " + (i + 1) + " of " + list.length + "… " + Math.round(f * 100) + "%"); });
                const ch = r && r.audio && r.audio.tuned;
                if (!ch || !ch[0] || ch[0].length !== s.channels[0].length) throw new Error("tuning " + (s.name || s.id) + " returned the wrong length");
                out[s.id] = ch;
            }
            return remember(outLead, withAudio(stems, out));
        })();
        pending = pending.then(() => job, () => job).catch((e) => { console.warn("Backing lanes could not be tuned", e); });
        return job;
    }
    // the clean-up step registers its result the same way
    function prepared(state, inLead, outLead, audioById) {
        const stems = stemsFor(state, inLead); if (!stems || !outLead) return null;
        return remember(outLead, withAudio(stems, audioById));
    }

    // Put the lead and its stems together: { vocal, lead, leadReference, report, stage }.
    // The stack's own assemble() (Studio made it: it knows each lane's gain, harmony degrees and adlib look) does the work.
    async function assemble(state, opts) {
        const st = activeFor(state); if (!st) return null;
        try { await pending; } catch (e) { /* a failed stem tune is reported by its own caller; pick() falls back */ }
        const p = pick(state); if (!p) return null;
        const polish = !!(opts && opts.polish !== false);
        const key = (p.stems ? p.stems.map((s) => s.id).join(",") : "") + "|" + p.stage + "|" + polish;
        const hit = assembled.get(p.lead);
        if (hit && hit.key === key && hit.stems === p.stems) return hit.result;
        const note = [];
        if (!p.stems) note.push("Your backing lanes could not follow the clean-up and tuning, so they were left out of this mix.");
        else if (p.stage === "earlier") note.push("Your backing lanes are as the clean-up left them (they could not be tuned), so they may be a touch less exact than the lead.");
        const r = p.stems
            ? await st.split.assemble({ lead: p.lead, stems: p.stems, status: opts && opts.status, polish })
            : { buffer: p.lead, report: [] };
        const result = { vocal: r.buffer, lead: p.lead, leadReference: monoOf(p.lead, r.leadReference), report: note.concat(r.report || []), stage: p.stage };
        assembled.set(p.lead, { key, stems: p.stems, result });
        return result;
    }
    // the lead on its own as a mono reference (the mix balances against it)
    function monoOf(lead, given) { return given || lead; }

    function ready() { return pending; }
    function reset() { pending = Promise.resolve(); }

    return { activeFor, stemsFor, remember, pick, fits, withAudio, recorded, stemTuneOptions, tuneStems, prepared, assemble, ready, reset };
});
