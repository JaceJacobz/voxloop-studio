/* Voxloop Studio: when voices overlap, each is tuned on its own BEFORE they are combined (a tuner cannot follow two notes at once). */
(function (root) {
    "use strict";
    function overlapping(items) {                          // two voices sounding together for more than a second
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
            const a = items[i], b = items[j];
            if (Math.min(a.clip.start + a.buf.duration, b.clip.start + b.buf.duration) - Math.max(a.clip.start, b.clip.start) > 1) return true;
        }
        return false;
    }
    // "C minor or D# major" share their notes, so the first one named will do
    function keyFrom(info, label) {
        if (info) return info;
        const m = /^\s*([A-G]#?)\s+(major|minor)/i.exec(label || "");
        return m ? { rootPc: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].indexOf(m[1].toUpperCase()), scale: m[2].toLowerCase() } : null;
    }
    async function tune(items, key, bpm, make, onStep) {
        if (!key || !root.VLFx || !overlapping(items)) return 0;
        const env = { bpm: bpm || 0, key: { rootPc: key.rootPc, scale: key.scale, refCents: key.refCents || 0 } };
        const todo = items.filter((it) => it.lane.type !== "adlib"), done = [];          // ad-libs are often spoken: left as they are
        for (let i = 0; i < todo.length; i++) {
            if (onStep) onStep(i + 1, todo.length);
            const b = todo[i].buf, chs = []; for (let c = 0; c < b.numberOfChannels; c++) chs.push(b.getChannelData(c).slice());
            const r = await root.VLFx.runChain(chs.length > 1 ? chs : [chs[0], chs[0].slice()], b.sampleRate, [{ type: "tune", params: { amount: 60 } }], env);
            const held = root.VLHeld ? root.VLHeld.fix(r.channels, b.sampleRate, key.rootPc, String(key.scale).toLowerCase()) : r;
            done.push(make(held.channels, b.sampleRate));
        }
        todo.forEach((it, i) => { it.buf = done[i]; });          // only once all have worked, so a failure changes nothing
        return todo.length;
    }
    root.VLPreTune = { overlapping, keyFrom, tune };
    if (root.document) root.document.addEventListener("change", (e) => { if (e.target.id === "vocal-input" && e.isTrusted) root.VLPreTuned = false; }, true);   // only a file the person picked
})(typeof window !== "undefined" ? window : globalThis);
