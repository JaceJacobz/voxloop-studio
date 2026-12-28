/* Voxloop Studio: singing over a part replaces only that part; the rest of the older take stays. */
(function (root) {
    "use strict";
    const MIN = 0.05, FADE = 0.008;
    // make(channels, sampleRate) builds an audio buffer
    function piece(clip, from, to, make, id) {
        const b = clip.buffer, sr = b.sampleRate, i0 = Math.round(from * sr), i1 = Math.min(b.length, Math.round(to * sr)), n = Math.min(Math.round(FADE * sr), (i1 - i0) >> 1), chs = [];
        for (let c = 0; c < b.numberOfChannels; c++) {
            const d = b.getChannelData(c).slice(i0, i1);
            for (let k = 0; k < n; k++) { if (from > 0) d[k] *= k / n; if (i1 < b.length) d[d.length - 1 - k] *= k / n; }
            chs.push(d);
        }
        const out = Object.assign({}, clip, { id, buffer: make(chs, sr), start: clip.start + from });
        out.duration = out.buffer.duration;
        ["original", "dry", "dryLog", "quality", "blob", "file"].forEach((k) => delete out[k]);
        return out;
    }
    function replace(clips, take, make) {
        const s = take.start, e = take.start + take.duration, out = [];
        clips.forEach((c) => {
            const a = c.start, z = c.start + c.duration;
            if (z <= s + 0.001 || a >= e - 0.001) { out.push(c); return; }
            take.retake = true;
            if (s - a > MIN) out.push(piece(c, 0, s - a, make, c.id));
            if (z - e > MIN) out.push(piece(c, e - a, c.duration, make, c.id + "r"));
        });
        out.push(take);
        return out.sort((x, y) => x.start - y.start);
    }
    root.VLPunch = { replace };
})(typeof window !== "undefined" ? window : globalThis);
