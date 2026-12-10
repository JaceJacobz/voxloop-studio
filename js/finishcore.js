/*
 * Voxloop — Finish page, the rules (v2.38.0)
 *
 * After Autopilot finishes, the Finish page lets the singer change four things before downloading:
 *   timing (snap to the beat, on/off), tuning (off / light / medium / full), voice depth, vocal loudness.
 * This file holds the rules and nothing that touches the page (so Node can test them):
 *   - what each choice means and which Autopilot choice it is measured against;
 *   - which stages a change forces (timing -> clean-up, tuning, mix; tuning -> tuning, mix; depth/loudness -> mix);
 *   - which earlier results can be reused (a version that already has the same timing has the same cleaned-up take, and so on);
 *   - how long it will take, said honestly from how long Autopilot's own run took;
 *   - how many finished versions to keep in memory.
 * The browser side (finish.js) drives the same clean-up, tuning and mix steps Autopilot used.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.VLFinishCore = api;
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    // ---- the choices -----------------------------------------------------------------------------------
    const TUNE_STOPS = [
        { id: "off", label: "Off", cap: 0, hint: "Your pitch exactly as you sang it." },
        { id: "light", label: "Light", cap: 40, hint: "Notes are pulled part of the way toward the key. Most of your natural pitch stays." },
        { id: "medium", label: "Medium", cap: 70, hint: "Notes are pulled firmly toward the key. Some natural movement stays." },
        { id: "full", label: "Full", cap: 100, hint: "Every sung note lands on its key note." }
    ];
    const DEPTH_STOPS = [
        { id: "off", label: "None", semis: 0, hint: "Your voice as it was recorded." },
        { id: "touch", label: "A touch", semis: 1.0, hint: "A little more body. Pitch unchanged." },
        { id: "little", label: "Deeper", semis: 1.5, hint: "Fuller and older sounding. Pitch unchanged." },
        { id: "much", label: "Much deeper", semis: 2.5, hint: "A big, dark voice. Pitch unchanged." }
    ];
    const LOUD_STOPS = [
        { id: "m3", label: "Much softer", db: -3 },
        { id: "m15", label: "Softer", db: -1.5 },
        { id: "0", label: "As set", db: 0 },
        { id: "p15", label: "Louder", db: 1.5 },
        { id: "p3", label: "Much louder", db: 3 }
    ];
    const TIMING_STOPS = [
        { id: "off", label: "Off", on: false },
        { id: "on", label: "On", on: true }
    ];
    const OVERHEAD_SEC = 4;
    const byId = (list, id) => list.find((s) => s.id === id) || null;

    /** The tuning stop that matches what Autopilot did: off when it left the take alone, else by how hard it tuned. */
    function tuneStopOf(on, cap) {
        if (!on) return "off";
        const c = cap == null ? 100 : cap;
        if (c >= 90) return "full";
        if (c >= 55) return "medium";
        return "light";
    }
    /** The strength cap (0..100) to tune with for a stop. The stop Autopilot itself chose keeps Autopilot's own cap. */
    function tuneCapFor(stopId, base) {
        const stop = byId(TUNE_STOPS, stopId);
        if (!stop) return 100;
        if (base && base.tuneOn && stopId === base.tune) return base.tuneCap == null ? stop.cap : base.tuneCap;
        return stop.cap;
    }

    /** One complete set of choices. */
    function normalize(s) {
        s = s || {};
        const tune = byId(TUNE_STOPS, s.tune) ? s.tune : "full";
        const depth = byId(DEPTH_STOPS, s.depth) ? s.depth : "off";
        const loud = byId(LOUD_STOPS, s.loud) ? s.loud : "0";
        return { timing: !!s.timing, tune, depth, loud };
    }
    const keyOf = (s) => { const n = normalize(s); return [n.timing ? "T1" : "T0", n.tune, n.depth, n.loud].join("|"); };
    const sameSettings = (a, b) => !!a && !!b && keyOf(a) === keyOf(b);
    const trimDbOf = (s) => (byId(LOUD_STOPS, normalize(s).loud) || { db: 0 }).db;
    const depthOf = (s) => normalize(s).depth;

    // ---- which stages a change forces -------------------------------------------------------------------
    /** from/to are two complete sets of choices. */
    function stagesFor(from, to) {
        const a = from ? normalize(from) : null, b = normalize(to);
        if (!a) return { prep: true, tune: true, mix: true, any: true };
        const prep = a.timing !== b.timing;
        const tune = prep || a.tune !== b.tune;
        const mix = tune || a.depth !== b.depth || a.loud !== b.loud;
        return { prep, tune, mix, any: mix };
    }

    /**
     * Pick what can be reused from the versions already made. A version is { settings, prepared, tuned, mix } (prepared and tuned may be null: that is a
     * real result, "nothing changed"). The newest version that fits wins.
     *   mix:  the exact same choices -> nothing to render
     *   tune: same timing and tuning -> the tuned take can be mixed again
     *   prep: same timing -> the cleaned-up take can be tuned again
     */
    function chooseDonors(versions, target) {
        const t = normalize(target), list = (versions || []).filter((v) => v && v.settings).slice().sort((x, y) => (y.made || 0) - (x.made || 0));
        const find = (fn) => list.find((v) => fn(normalize(v.settings))) || null;
        const mix = list.find((v) => v.mix && sameSettings(v.settings, t)) || null;
        const tune = find((s) => s.timing === t.timing && s.tune === t.tune);
        const prep = find((s) => s.timing === t.timing);
        return { mix, tune, prep };
    }

    /** What will have to run, and about how long it takes. stageSec = { prep, tune, mix } measured on this device during Autopilot's run. */
    function planRender(versions, target, stageSec) {
        const t = normalize(target), d = chooseDonors(versions, t);
        const sec = Object.assign({ prep: 10, tune: 25, mix: 35 }, stageSec || {});
        if (d.mix) return { instant: true, stages: [], seconds: 0, donors: d };
        const stages = [];
        if (!d.prep) stages.push("prep");
        if (!d.tune) stages.push("tune");
        stages.push("mix");
        // a tuning stop of "off" needs no tuning run at all
        const real = stages.filter((s) => !(s === "tune" && t.tune === "off"));
        const seconds = real.reduce((n, s) => n + (sec[s] || 0), 0) + OVERHEAD_SEC;     // plus putting the result on screen
        return { instant: false, stages: real, seconds, donors: d };
    }
    function sayDuration(sec) {
        if (sec <= 0) return "right away";
        if (sec < 15) return "a few seconds";
        if (sec < 50) return "about " + (Math.round(sec / 5) * 5) + " seconds";
        if (sec < 90) return "about a minute";
        return "about " + Math.round(sec / 60) + " minutes";
    }

    // ---- how a choice reads next to Autopilot's -----------------------------------------------------------
    /** Short plain phrases for the choices that differ from Autopilot's, for the bar at the bottom and for the file name. */
    function changes(settings, base) {
        const s = normalize(settings), b = normalize(base), out = [];
        if (s.timing !== b.timing) out.push({ key: "timing", text: s.timing ? "Timing on" : "Timing off", tag: s.timing ? "timing-on" : "timing-off" });
        if (s.tune !== b.tune) out.push({ key: "tune", text: "Tuning " + byId(TUNE_STOPS, s.tune).label.toLowerCase(), tag: s.tune === "off" ? "no-tune" : "tune-" + s.tune });
        if (s.depth !== b.depth) out.push({ key: "depth", text: s.depth === "off" ? "No voice depth" : "Voice depth: " + byId(DEPTH_STOPS, s.depth).label.toLowerCase(), tag: { touch: "a-touch-deeper", little: "deeper", much: "much-deeper", off: "no-depth" }[s.depth] });
        if (s.loud !== b.loud) { const l = byId(LOUD_STOPS, s.loud); out.push({ key: "loud", text: "Vocal " + l.label.toLowerCase(), tag: l.db > 0 ? "vocal-louder" : "vocal-softer" }); }
        return out;
    }
    function fileTag(settings, base) {
        return changes(settings, base).map((c) => c.tag).join("-");
    }

    // ---- memory ---------------------------------------------------------------------------------------------
    /**
     * Keep Autopilot's own version always, the one on screen always, and the newest of the rest up to `max` (1 on a phone short of memory).
     * Returns the versions to drop (the caller frees them). Versions share the buffers they have in common, so only new results cost memory.
     */
    function evict(versions, protectedIds, max) {
        const keep = new Set(protectedIds || []);
        const others = (versions || []).filter((v) => !keep.has(v.id)).sort((x, y) => (y.used || y.made || 0) - (x.used || x.made || 0));
        return others.slice(Math.max(0, max)).map((v) => v.id);
    }
    const cacheLimit = (deviceMemoryGb) => (deviceMemoryGb && deviceMemoryGb <= 4 ? 1 : 3);

    return { OVERHEAD_SEC, TUNE_STOPS, DEPTH_STOPS, LOUD_STOPS, TIMING_STOPS, byId, tuneStopOf, tuneCapFor, normalize, keyOf, sameSettings, trimDbOf, depthOf, stagesFor, chooseDonors, planRender, sayDuration, changes, fileTag, evict, cacheLimit };
});
