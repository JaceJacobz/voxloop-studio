/* Voxloop Studio: firmer tuning for HELD notes only. Slides and quick runs are left exactly as sung. */
(function (root) {
    "use strict";
    const STEPS = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
    function pitchAt(x, s, sr) {                          // MIDI note of the 40 ms from s, or NaN
        const n = Math.round(0.04 * sr), lo = Math.floor(sr / 500), hi = Math.ceil(sr / 75), r = new Float64Array(hi + 1);
        let e = 0; for (let i = s; i < s + n; i++) e += x[i] * x[i];
        if (e / n < 1e-5) return NaN;
        let top = 0;
        for (let k = lo; k <= hi; k++) { let a = 0, b = 0, c = 0; for (let i = s; i < s + n - k; i += 2) { a += x[i] * x[i + k]; b += x[i] * x[i]; c += x[i + k] * x[i + k]; } r[k] = a / Math.sqrt(b * c + 1e-20); if (r[k] > top) top = r[k]; }
        if (top < 0.8) return NaN;
        for (let k = lo + 1; k < hi; k++) if (r[k] > 0.9 * top && r[k] >= r[k - 1] && r[k] >= r[k + 1]) {
            const d = (r[k - 1] - r[k + 1]) / (2 * (r[k - 1] - 2 * r[k] + r[k + 1]) || 1);
            return 69 + 12 * Math.log2(sr / (k + d) / 440);
        }
        return NaN;
    }
    function heldNotes(x, sr, rootPc, scale) {
        const hop = Math.round(0.01 * sr), P = [];
        for (let s = 0; s + 0.04 * sr < x.length; s += hop) P.push(pitchAt(x, s, sr));
        const ok = (STEPS[scale] || STEPS.major).map((i) => (rootPc + i) % 12), out = [];
        for (let i = 0; i < P.length;) {
            if (isNaN(P[i])) { i++; continue; }
            let j = i + 1, sum = P[i];
            while (j < P.length && !isNaN(P[j]) && Math.abs(P[j] - sum / (j - i)) < 0.7) sum += P[j++];
            if (j - i >= 25) {
                const m = P.slice(i + 4, j - 3).sort((a, b) => a - b), mid = m[m.length >> 1];
                let best = null; for (let note = Math.floor(mid) - 2; note <= mid + 3; note++) if (ok.indexOf(((note % 12) + 12) % 12) >= 0 && (best === null || Math.abs(note - mid) < Math.abs(best - mid))) best = note;
                const off = best - mid;
                if (Math.abs(off) > 0.25 && Math.abs(off) < 1.2) out.push({ from: i * hop, to: Math.min(x.length, j * hop), note: mid, semis: off });
            }
            i = j;
        }
        return out;
    }
    // pitch-synchronous overlap-add on one stretch: moves pitch, keeps length and vocal colour
    function shift(x, a, b, note, semis, sr) {
        const T = sr / (440 * Math.pow(2, (note - 69) / 12)), ratio = Math.pow(2, semis / 12), len = b - a;
        const marks = [];
        for (let p = a; p < b;) {                          // one mark per cycle, on that cycle's peak
            let best = Math.round(p), top = -Infinity;
            for (let i = Math.round(p - T * 0.2); i <= p + T * 0.2; i++) if (i >= 0 && i < x.length && x[i] > top) { top = x[i]; best = i; }
            marks.push(best); p = best + T;
        }
        const y = new Float32Array(len), w = new Float32Array(len), h = Math.round(T);
        for (let t = a, m = 0; t < b; t += T / ratio) {
            while (m + 1 < marks.length && Math.abs(marks[m + 1] - t) <= Math.abs(marks[m] - t)) m++;
            for (let k = -h; k < h; k++) {
                const src = marks[m] + k, dst = Math.round(t) + k - a; if (src < 0 || src >= x.length || dst < 0 || dst >= len) continue;
                const g = 0.5 + 0.5 * Math.cos(Math.PI * k / h); y[dst] += x[src] * g; w[dst] += g;
            }
        }
        const fade = Math.min(Math.round(0.03 * sr), len >> 2), out = new Float32Array(len);
        for (let i = 0; i < len; i++) { const f = Math.min(1, i / fade, (len - 1 - i) / fade); out[i] = x[a + i] * (1 - f) + (w[i] > 0.05 ? y[i] / w[i] : x[a + i]) * f; }
        return out;
    }
    function fix(channels, sr, rootPc, scale) {
        const notes = heldNotes(channels[0], sr, rootPc, scale);
        const out = channels.map((c) => { const d = c.slice(); notes.forEach((n) => d.set(shift(c, n.from, n.to, n.note, n.semis, sr), n.from)); return d; });
        return { channels: out, count: notes.length };
    }
    root.VLHeld = { fix, heldNotes, pitchAt };
})(typeof window !== "undefined" ? window : globalThis);
