/* Voxloop Studio: the take as it was before Auto FX touched it. Pipeline is always sent this one, so nothing is processed twice. */
(function (root) {
    "use strict";
    const isAuto = (z) => /^Auto\b/.test((z && z.text) || "");
    // call before an effect is written into the take; `text` is the label that effect is logged under
    function remember(clip, text) {
        const log = clip.fxLog || [];
        if (!/^Auto\b/.test(text)) { delete clip.dry; return; }
        if (!clip.dry || log.length <= clip.dryLog) { clip.dry = clip.buffer; clip.dryLog = log.length; }
    }
    // does the take carry Auto work on top of the remembered one?
    function hasAuto(clip) {
        const log = clip.fxLog || [];
        return !!clip.dry && log.length > clip.dryLog && log.slice(clip.dryLog).every(isAuto) && clip.dry.duration <= clip.buffer.duration + 0.01
            && clip.buffer.duration - clip.dry.duration < 8;            // a split or trimmed take no longer lines up: leave it as it is
    }
    const pick = (clip) => (hasAuto(clip) ? clip.dry : clip.buffer);
    // before a hand effect: go back to the remembered take, so the hand effect sits on the recording and not on Auto's work
    function strip(clip) {
        if (!hasAuto(clip)) return false;
        clip.buffer = clip.dry; clip.duration = clip.dry.duration; clip.fxLog = clip.fxLog.slice(0, clip.dryLog); clip.apProduced = false; delete clip.dry; return true;
    }
    root.VLDry = { remember, hasAuto, pick, strip };
})(typeof window !== "undefined" ? window : globalThis);
