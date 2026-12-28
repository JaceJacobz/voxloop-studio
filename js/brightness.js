/* Voxloop Studio: the voice's own brightness target. The numbers are starting points, not yet tuned by ear. */
(function (root) {
    "use strict";
    function bq(x, type, hz, sr, db) {                 // RBJ biquad: "hp", "lp" or "hs" (high shelf)
        const w = 2 * Math.PI * hz / sr, c = Math.cos(w), al = Math.sin(w) / Math.SQRT2, A = Math.pow(10, (db || 0) / 40);
        let b0, b1, b2, a0, a1, a2;
        if (type === "hs") {
            const k = 2 * Math.sqrt(A) * al;
            b0 = A * (A + 1 + (A - 1) * c + k); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - k);
            a0 = A + 1 - (A - 1) * c + k; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - k;
        } else {
            const s = type === "hp" ? 1 : -1;
            b0 = (1 + s * c) / 2; b1 = -s * (1 + s * c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
        }
        const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
        return y;
    }
    function fft(re, im) {                              // radix-2, in place
        const n = re.length;
        for (let i = 1, j = 0; i < n; i++) {
            let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j |= b;
            if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
        }
        for (let len = 2; len <= n; len <<= 1) {
            const w = -2 * Math.PI / len, wr = Math.cos(w), wi = Math.sin(w);
            for (let i = 0; i < n; i += len) {
                let cr = 1, ci = 0;
                for (let k = i; k < i + len / 2; k++) {
                    const m = k + len / 2, tr = re[m] * cr - im[m] * ci, ti = re[m] * ci + im[m] * cr;
                    re[m] = re[k] - tr; im[m] = im[k] - ti; re[k] += tr; im[k] += ti;
                    const c = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = c;
                }
            }
        }
    }
    // 4-9 kHz against 1-4 kHz from the spectrum, so mids cannot leak into the top reading. Middle value of the slices;
    // silence and sharp "S" slices (top above mids) are left out
    function measure(channels, sr) {
        const x = channels[0], n = 2048, f = [], bin = (hz) => Math.round(hz * n / sr); let loud = 0;
        for (let s = 0; s + n <= x.length; s += n) {
            const re = new Float64Array(n), im = new Float64Array(n);
            for (let i = 0; i < n; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
            fft(re, im);
            let m = 0, h = 0;
            for (let k = bin(1000); k < bin(9000); k++) { const e = re[k] * re[k] + im[k] * im[k]; if (k < bin(4000)) m += e; else h += e; }
            f.push([m, h]); if (m > loud) loud = m;
        }
        const r = f.filter((p) => p[0] > loud * 0.003 && p[1] < p[0]).map((p) => 10 * Math.log10((p[1] + 1e-20) / p[0])).sort((a, b) => a - b);
        return r.length < 10 ? null : r[r.length >> 1];
    }
    // 250-500 Hz against 500-2000 Hz, middle value of the sung slices
    function lowMids(channels, sr) {
        const x = channels[0], n = 2048, f = [], bin = (hz) => Math.round(hz * n / sr); let loud = 0;
        for (let s = 0; s + n <= x.length; s += n) {
            const re = new Float64Array(n), im = new Float64Array(n);
            for (let i = 0; i < n; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
            fft(re, im);
            let low = 0, mid = 0;
            for (let k = bin(250); k < bin(2000); k++) { const e = re[k] * re[k] + im[k] * im[k]; if (k < bin(500)) low += e; else mid += e; }
            f.push([low, mid]); if (low + mid > loud) loud = low + mid;
        }
        const r = f.filter((p) => p[0] + p[1] > loud * 0.003).map((p) => 10 * Math.log10((p[0] + 1e-20) / (p[1] + 1e-20))).sort((a, b) => a - b);
        return r.length < 10 ? null : r[r.length >> 1];
    }
    function bell(x, hz, sr, db) {                     // RBJ peaking filter, Q 1
        const w = 2 * Math.PI * hz / sr, al = Math.sin(w) / 2, A = Math.pow(10, db / 40), c = -2 * Math.cos(w), a0 = 1 + al / A;
        const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let i = 0; i < x.length; i++) { const v = ((1 + al * A) * x[i] + c * x1 + (1 - al * A) * x2 - c * y1 - (1 - al / A) * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
        return y;
    }
    // v2.55.0: trim a build-up in the low mids (one reference so far: at most 3 dB)
    function clearLowMids(channels, sr) {
        const before = lowMids(channels, sr);
        const cutDb = before === null || before < -3.5 ? 0 : Math.min(6, before + 4.5);   // v2.57.0: aim at the reference, even on low voices
        return { channels: cutDb ? channels.map((c) => bell(c, 350, sr, -cutDb)) : channels, beforeDb: before, cutDb };
    }
    function apply(channels, sr, o) {
        const before = measure(channels, sr), out = { channels, beforeDb: before, afterDb: before, liftDb: 0 };
        if (before === null || before < -40) return out;           // nothing recorded up there: a boost would only raise hiss
        const soft = /r&b|rnb|lust|soul/i.test(o.style) ? 1.5 : 0;                 // softer styles are meant to be darker
        const floor = (o.level > 1 ? -10 : o.level ? -13 : -15) - soft, cap = o.noisy ? 1.5 : o.level > 1 ? 5 : 3;
        if (floor - before < (o.level ? 0.8 : 1.5)) return out;       // Auto acts only on a clearly dull voice
        out.liftDb = Math.min(cap, floor - before);
        out.channels = channels.map((c) => bq(c, "hs", 4500, sr, out.liftDb));
        out.afterDb = measure(out.channels, sr);
        return out;
    }
    // v2.70.0 ambience measured on a reference vocal: 80 ms gap, about half a second of tail, dark, wide, ~15 dB under the voice
    function ambience(channels, sr) {
        const n = channels[0].length, dry = new Float32Array(n);
        channels.forEach((c) => { for (let i = 0; i < n; i++) dry[i] += c[i] / channels.length; });
        const feed = bq(bq(dry, "hp", 500, sr), "lp", 5000, sr), pre = Math.round(0.08 * sr);
        const side = (combs, passes) => {
            const out = new Float32Array(n);
            combs.forEach((ms) => {
                const d = Math.round(ms * sr / 1000), g = Math.pow(10, -3 * ms / 500), line = new Float32Array(d);
                for (let i = 0, k = 0; i < n; i++, k = (k + 1) % d) { const y = line[k]; line[k] = (i >= pre ? feed[i - pre] : 0) + g * y; out[i] += y; }
            });
            passes.forEach((ms) => {
                const d = Math.round(ms * sr / 1000), line = new Float32Array(d);
                for (let i = 0, k = 0; i < n; i++, k = (k + 1) % d) { const z = line[k], v = out[i] + 0.6 * z; line[k] = v; out[i] = z - 0.6 * v; }
            });
            return bq(out, "lp", 5000, sr);
        };
        const L = side([29.7, 37.1, 41.1, 43.7], [12.3, 5, 1.7]), R = side([31.3, 36.1, 40.3, 45.9], [13.7, 5.6, 1.9]);
        let d = 0, w = 0; for (let i = 0; i < n; i++) { d += dry[i] * dry[i]; w += (L[i] * L[i] + R[i] * R[i]) / 2; }
        const g = w ? Math.sqrt(d / w) * Math.pow(10, -19 / 20) : 0;
        let env = 0, peak = 0; const up = Math.exp(-1 / (0.01 * sr)), down = Math.exp(-1 / (0.15 * sr));
        for (let i = 0; i < n; i++) if (Math.abs(dry[i]) > peak) peak = Math.abs(dry[i]);
        for (let i = 0; i < n; i++) {
            const a = Math.abs(dry[i]); env = a > env ? a + up * (env - a) : a + down * (env - a);
            const duck = g * (1 - 0.65 * Math.min(1, env / (peak * 0.25 || 1)));      // held back about 3 dB under the singing
            L[i] *= duck; R[i] *= duck;
        }
        return [L, R];
    }
    root.VLBright = { ambience, measure, apply, lowMids, clearLowMids };
})(typeof window !== "undefined" ? window : globalThis);
