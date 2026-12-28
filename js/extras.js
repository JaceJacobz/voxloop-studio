/* Voxloop Studio: creative touches on their OWN layer (never baked into the singer's voice), and light level matching. */
(function (root) {
    "use strict";
    const KEY = "vl-extras", DEF = { echo: false, harmony: false, match: true };
    const get = () => { try { return Object.assign({}, DEF, JSON.parse(root.localStorage.getItem(KEY) || "{}")); } catch (e) { return Object.assign({}, DEF); } };
    const set = (k, v) => { const p = get(); p[k] = !!v; try { root.localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode */ } };
    function phrases(x, sr) {                              // [start, end] in samples of each sung line
        const h = Math.round(0.05 * sr), e = []; let top = 0;
        for (let i = 0; i + h <= x.length; i += h) { let s = 0; for (let k = i; k < i + h; k++) s += x[k] * x[k]; e.push(s / h); if (s / h > top) top = s / h; }
        const out = []; let a = -1, quiet = 0;
        e.forEach((v, i) => {
            if (v > top * 0.01) { if (a < 0) a = i; quiet = 0; }
            else if (a >= 0 && ++quiet > 7) { out.push([a * h, (i - quiet + 1) * h]); a = -1; }
        });
        if (a >= 0) out.push([a * h, x.length]);
        return out.filter((p) => p[1] - p[0] > 0.3 * sr);
    }
    function matchGain(ref, other) {                       // turns `other` toward `ref`'s singing level, at most 6 dB
        const level = (x) => { const p = phrases(x, 44100); let s = 0, n = 0; p.forEach((q) => { for (let i = q[0]; i < q[1]; i += 3) { s += x[i] * x[i]; n++; } }); return n ? Math.sqrt(s / n) : 0; };
        const a = level(ref), b = level(other);
        return a && b ? Math.max(0.5, Math.min(2, a / b)) : 1;
    }
    // the extras alone, as a stereo layer the same length as the voice
    async function layer(channels, sr, env, prefs) {
        const x = channels[0], n = x.length, out = [new Float32Array(n), new Float32Array(n)], lines = phrases(x, sr), done = [];
        const add = async (s, e, type, params, keep) => {
            const dry = channels.map((c) => c.slice(s, e)); if (dry.length < 2) dry.push(dry[0].slice());
            const r = await root.VLFx.runChain(dry.map((c) => c.slice()), sr, [{ type, params }], env);
            for (let c = 0; c < 2; c++) { const w = r.channels[c] || r.channels[0]; for (let i = 0; i < w.length && s + i < n; i++) if (i >= keep) out[c][s + i] += w[i] - (i < dry[c].length ? dry[c][i] : 0); }
        };
        if (prefs.echo) {
            const ends = lines.filter((p, i) => (i + 1 < lines.length ? lines[i + 1][0] : n) - p[1] > 0.6 * sr).filter((p, i) => i % 2 === 0);      // every other pause, so it stays special
            for (const p of ends) await add(Math.max(p[0], p[1] - Math.round(0.6 * sr)), Math.min(n, p[1] + Math.round(1.2 * sr)), "delay", { mix: 22, enter: 0 }, 0);
            if (ends.length) done.push("echo on " + ends.length + " line endings");
        }
        if (prefs.harmony && env && env.key) {
            const loud = (p) => { let s = 0; for (let i = p[0]; i < p[1]; i += 4) s += x[i] * x[i]; return s / (p[1] - p[0]); };
            const big = lines.slice().sort((a, b) => loud(b) - loud(a)).slice(0, Math.ceil(lines.length / 3));
            for (const p of big) await add(p[0], p[1], "harmony", { v1: "3rd above", level: -17 }, 0);
            if (big.length) done.push("soft harmony on " + big.length + " big lines");
        }
        return { channels: out, done };
    }
    root.VLExtras = { get, set, phrases, matchGain, layer };
})(typeof window !== "undefined" ? window : globalThis);
