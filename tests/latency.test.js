// Delay measurement (js/latency.js): the analysis finds a KNOWN delay in synthetic recordings, refuses recordings it cannot trust,
// and the saved number reaches delayFor(). The whole run() is also driven with a fake recorder that behaves like a phone with a known delay.
// Synthetic sound, not a real phone: it proves the arithmetic and the refusals, not how a particular speaker or earbud behaves.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let bad = 0; const check = (n, ok, x) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n + (x !== undefined ? "  " + x : "")); };

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }

function load(extra) {
  const store = {}; let storeBroken = false;
  const sb = Object.assign({ console, Math, Float32Array, Float64Array, Array, Object, Promise, Date, JSON, isFinite, setTimeout, clearTimeout,
    localStorage: { getItem: k => { if (storeBroken) throw new Error("blocked"); return k in store ? store[k] : null; }, setItem: (k, v) => { if (storeBroken) throw new Error("blocked"); store[k] = String(v); }, removeItem: k => { delete store[k]; } } }, extra || {});
  vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/latency.js"), "utf8"), sb, { filename: "latency.js" });
  return { L: sb.VLLatency, sb, store, breakStore: () => { storeBroken = true; } };
}

const SR = 48000;
function loopRecording(delays, opt) {                       // beeps at (scheduled + delay) over room noise, one echo, an optional hum
  opt = opt || {}; const r = rng(opt.seed || 7), L = load().L, tpl = L._test.chirp(SR), n = Math.round(SR * (opt.len || 8));
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = (opt.noise == null ? 0.02 : opt.noise) * gauss(r) + (opt.hum ? 0.03 * Math.sin(2 * Math.PI * 120 * i / SR) : 0);
  const first = opt.first == null ? 10 : opt.first, times = [first + 0.8], gaps = L._test.LIMITS.listen.gaps;
  for (let k = 1; k < (opt.count || 8); k++) times.push(times[k - 1] + gaps[(k - 1) % gaps.length]);
  times.forEach((t, k) => {
    if (opt.skip && opt.skip.includes(k)) return;
    const d = Array.isArray(delays) ? delays[k] : delays, a = Math.round((t + d - first) * SR), amp = opt.amp == null ? 0.2 : opt.amp;
    for (let i = 0; i < tpl.length; i++) { if (a + i < n) x[a + i] += amp * tpl[i]; if (a + i + 192 < n) x[a + i + 192] += amp * 0.35 * tpl[i]; }    // echo 4 ms later
  });
  return { x, first, times };
}
function clapRecording(delay, jitter, opt) {                 // claps: a short decaying noise burst near (click + delay + human jitter)
  opt = opt || {}; const r = rng(opt.seed || 11), n = Math.round(SR * (opt.len || 10)), x = new Float32Array(n), first = 20, times = [];
  for (let i = 0; i < n; i++) x[i] = (opt.noise == null ? 0.004 : opt.noise) * gauss(r) + 0.01 * Math.sin(2 * Math.PI * 50 * i / SR);
  for (let k = 0; k < 10; k++) times.push(first + 0.6 + k * 0.7);
  times.forEach((t, k) => {
    const a = Math.round((t + delay + jitter * gauss(r) - first) * SR), amp = opt.amp || 0.5;
    for (let i = 0; i < Math.round(0.04 * SR); i++) if (a + i < n && a + i >= 0) x[a + i] += amp * Math.exp(-i / (0.006 * SR)) * gauss(r);
  });
  return { x, first, times };
}
const maxAbsErr = (arr, d) => Math.max(...arr.filter(v => v != null).map(v => Math.abs(v - d)));

(async () => {
  const { L } = load(), T = L._test;

  // ---- the beep
  const tpl = T.chirp(SR);
  check("beep: 20 ms long, peak below full scale", tpl.length === 960 && Math.max(...tpl) <= 0.91 && Math.max(...tpl) > 0.5, tpl.length + " samples");

  // ---- speaker + mic test
  for (const D of [0.012, 0.183, 0.31, 0.47]) {
    const rec = loopRecording(D), found = T.findLoopback(rec.x, SR, rec.first, rec.times), s = T.summarize(found, "listen");
    check("listen: a " + Math.round(D * 1000) + " ms delay is measured to within 1 ms", s.ok && Math.abs(s.sec - D) < 0.001 && s.hits === 8, "got " + s.ms + " ms, hits " + s.hits + (s.reason ? " (" + s.reason + ")" : ""));
  }
  { const rec = loopRecording(0.2, { noise: 0.08, amp: 0.25 }), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: still right with loud room noise (beep about 12 dB over it)", s.ok && Math.abs(s.sec - 0.2) < 0.0015, "got " + s.ms + " ms" + (s.reason ? " (" + s.reason + ")" : "")); }
  { const rec = loopRecording(0.2, { hum: true }), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: a steady hum in the room does not confuse it", s.ok && Math.abs(s.sec - 0.2) < 0.0015, "got " + s.ms + " ms"); }
  { const rec = loopRecording(0.2, { skip: [2, 5, 6] }), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: 5 of 8 beeps heard is enough", s.ok && s.hits === 5, "hits " + s.hits); }
  { const rec = loopRecording(0.2, { skip: [0, 1, 2, 3] }), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: 4 of 8 heard is refused (\"few\")", !s.ok && s.reason === "few", s.reason); }
  { const rec = loopRecording(0.2, { amp: 0 }), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: no beeps at all (earbuds on, phone cannot hear them) is refused", !s.ok && s.reason === "few" && s.hits <= 1, s.reason + ", hits " + s.hits); }
  { const r = rng(3), rec = loopRecording(0.2, { amp: 0 }); for (let i = 0; i < rec.x.length; i++) rec.x[i] += 0.1 * Math.sin(2 * Math.PI * 440 * i / SR) + 0.1 * Math.sin(2 * Math.PI * 3100 * i / SR) * (Math.sin(2 * Math.PI * 3 * i / SR) > 0 ? 1 : 0);
    const s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen"); check("listen: loud tones and speech-like sound are not mistaken for the beep", !s.ok, s.reason + ", hits " + s.hits); }
  { const rec = loopRecording([0.18, 0.18, 0.18, 0.18, 0.4, 0.18, 0.18, 0.18]), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: one beep that came back late (a bump) is dropped, the rest decide", s.ok && Math.abs(s.sec - 0.18) < 0.001 && s.kept === 7, "kept " + s.kept); }
  { const rec = loopRecording([0.1, 0.25, 0.12, 0.3, 0.15, 0.35, 0.1, 0.3]), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen");
    check("listen: beeps that come back all over the place are refused (\"scattered\")", !s.ok && s.reason === "scattered", s.reason); }
  { const rec = loopRecording(0.72), s = T.summarize(T.findLoopback(rec.x, SR, rec.first, rec.times), "listen"); check("listen: a delay beyond what is believable is refused", !s.ok, s.reason); }

  // ---- clap along (the first 2 of 10 are warm-up and are not counted)
  for (const [D, J] of [[0.05, 0.012], [0.21, 0.015], [0.34, 0.02]]) {
    const rec = clapRecording(D, J), found = T.findClaps(rec.x, SR, rec.first, rec.times.slice(2)), s = T.summarize(found, "clap");
    check("clap: " + Math.round(D * 1000) + " ms delay with a " + Math.round(J * 1000) + " ms wobble is measured to within 15 ms", s.ok && Math.abs(s.sec - D) < 0.015, "got " + s.ms + " ms, hits " + s.hits + (s.reason ? " (" + s.reason + ")" : ""));
  }
  { const rec = clapRecording(0.2, 0.012, { noise: 0.05 }), s = T.summarize(T.findClaps(rec.x, SR, rec.first, rec.times.slice(2)), "clap");
    check("clap: still right with noisy room (claps 15+ dB over it)", s.ok && Math.abs(s.sec - 0.2) < 0.02, "got " + s.ms + " ms" + (s.reason ? " (" + s.reason + ")" : "")); }
  { const rec = clapRecording(0.2, 0.012, { amp: 0.004, noise: 0.01 }), s = T.summarize(T.findClaps(rec.x, SR, rec.first, rec.times.slice(2)), "clap");
    check("clap: claps buried in the noise are refused", !s.ok, s.reason + ", hits " + s.hits); }
  { let refused = 0; for (const seed of [12, 13, 14, 15, 16]) { const rec = clapRecording(0.2, 0.12, { seed }), s = T.summarize(T.findClaps(rec.x, SR, rec.first, rec.times.slice(2)), "clap"); if (!s.ok && s.reason === "scattered") refused++; }
    check("clap: a clapper who is all over the beat (120 ms wobble) is refused in at least 4 of 5 tries", refused >= 4, refused + " of 5"); }
  { let ok = 0; for (const seed of [21, 22, 23, 24, 25]) { const rec = clapRecording(0.2, 0.02, { seed }), s = T.summarize(T.findClaps(rec.x, SR, rec.first, rec.times.slice(2)), "clap"); if (s.ok && Math.abs(s.sec - 0.2) < 0.02) ok++; }
    check("clap: a normal clapper (20 ms wobble) gets a good result in at least 4 of 5 tries", ok >= 4, ok + " of 5"); }
  { const rec = clapRecording(0.2, 0.01, { amp: 0 }); for (let i = 0; i < rec.x.length; i++) rec.x[i] = 0.002 * Math.sin(i * 0.3);
    const s = T.summarize(T.findClaps(rec.x, SR, rec.first, rec.times.slice(2)), "clap"); check("clap: a silent recording is refused", !s.ok && s.reason === "few", s.reason); }

  // ---- summarize
  check("summarize: equal delays", T.summarize([0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15], "listen").ms === 150);
  check("summarize: a small negative (wired, mic ahead of the clock) is clamped to 0", (() => { const s = T.summarize(Array(8).fill(-0.004), "listen"); return s.ok && s.ms === 0; })());
  check("summarize: a big negative is refused", !T.summarize(Array(8).fill(-0.08), "listen").ok);

  // ---- what a take loses
  { const ctx = { outputLatency: 0.01, baseLatency: 0.005 }, w = { label: "AirPods Pro", wireless: true }, wired = { label: "Wired headset", wireless: false };
    const a = L.delayFor(ctx, w); check("delayFor: wireless earbuds, nothing measured: the 170 ms guess plus 30 ms input", a.estimated && !a.measured && Math.abs(a.total - 0.2) < 1e-9, a.total);
    const b = L.delayFor({ outputLatency: 0.12, baseLatency: 0.01 }, w); check("delayFor: when the browser reports a real wireless delay it is believed", !b.estimated && Math.abs(b.total - 0.145) < 1e-9, b.total);
    const c = L.delayFor(ctx, wired); check("delayFor: wired, nothing measured: what the browser reports + 15 ms", !c.estimated && Math.abs(c.total - 0.03) < 1e-9, c.total);
    const t = L.delayFor(ctx, { label: "x", wireless: false, track: { getSettings: () => ({ latency: 0.04 }) } }); check("delayFor: the mic's own reported latency is used", Math.abs(t.total - 0.055) < 1e-9, t.total);
    L.save({ ms: 235, kind: "clap", kept: 8, total: 8, spread: 0.01 }, w);
    const d = L.delayFor(ctx, w); check("delayFor: a saved measurement replaces the guess", d.measured && !d.estimated && Math.abs(d.total - 0.235) < 1e-9 && d.exact, JSON.stringify(d));
    const e = L.delayFor(ctx, { label: "Beats Studio", wireless: true }); check("delayFor: other wireless earbuds use it too, marked as not exact", e.measured && !e.exact, JSON.stringify(e));
    const f = L.delayFor(ctx, wired); check("delayFor: a wired mic does NOT use a measurement made with wireless ones", !f.measured && Math.abs(f.total - 0.03) < 1e-9, JSON.stringify(f));
    check("delayFor: out + in add up to the measured total", Math.abs(d.out + d.inn - d.total) < 1e-9);
    check("describe: says what was measured", /Measured: 235 ms with AirPods Pro \(clapping along/.test(L.describe()), L.describe());
    L.clear(); check("clear: back to the guess", !L.get() && L.delayFor(ctx, w).estimated && /Not measured yet/.test(L.describe()));
  }
  { const k = load(); k.store["vl-latency"] = JSON.stringify({ ms: 9999, wireless: true }); check("saved value out of range is ignored", k.L.get() === null);
    k.store["vl-latency"] = "{not json"; check("damaged saved value is ignored", k.L.get() === null);
    const k2 = load(); k2.breakStore(); k2.L.save({ ms: 120, kind: "listen" }, { label: "", wireless: false }); check("storage blocked: the measurement still works for this visit", k2.L.delayFor({}, { wireless: false }).total === 0.12); }

  // ---- the whole run, with a fake phone whose delay is known
  async function fakeRun(kind, D, jitter) {
    const T0 = Date.now(), starts = [], clicks = [], r = rng(5), tplx = load().L._test.chirp(SR);
    const ctx = { sampleRate: SR, state: "running", destination: {}, get currentTime() { return (Date.now() - T0) / 1000; }, resume: async () => {},
      createBuffer: () => ({ copyToChannel(a) { this.d = a; } }), createBufferSource: () => ({ connect() {}, start(t) { starts.push(t); } }) };
    const engine = { kind: "worklet", start() { this.t = ctx.currentTime; }, discard() { this.gone = true; },
      async stop() {
        const sr = SR, n = Math.round((ctx.currentTime - this.t) * sr), x = new Float32Array(n);
        for (let i = 0; i < n; i++) x[i] = 0.004 * gauss(r);
        (kind === "listen" ? starts : clicks).forEach((t) => { const a = Math.round((t + D + (kind === "clap" ? jitter * gauss(r) : 0) - this.t) * sr);
          if (kind === "listen") for (let i = 0; i < tplx.length; i++) { if (a + i < n && a + i >= 0) x[a + i] += 0.2 * tplx[i]; }
          else for (let i = 0; i < 1900; i++) if (a + i < n && a + i >= 0) x[a + i] += 0.5 * Math.exp(-i / 290) * gauss(r); });
        return { samples: x, sampleRate: sr, firstTime: this.t };
      } };
    let stopped = 0, paused = 0;
    const ex = { VLDAW: { api: { ensureCtx: () => ctx, pause: () => { paused++; }, makeRecEngine: async () => engine } },
      VLMic: { open: async () => ({ stream: { getTracks: () => [{ stop: () => { stopped++; } }] }, label: "Test earbuds", wireless: true }), isWireless: (s) => /earbuds/i.test(s || "") },
      VLClick: { ready: async () => true, hit: (c, t) => { clicks.push(t); return true; } } };
    const k = load(ex), say = [];
    const res = await k.L.run(kind, { say: (t) => say.push(t) });
    return { res, k, say, stopped, paused, engine, starts, clicks };
  }
  { const f = await fakeRun("listen", 0.172);
    check("run(listen): measures the fake phone's 172 ms and saves it", f.res.ok && Math.abs(f.res.sec - 0.172) < 0.001 && f.res.saved && f.res.saved.ms === 172, JSON.stringify({ ms: f.res.ms, hits: f.res.hits }));
    check("run(listen): the mic is closed, playback was paused first, 8 beeps were played", f.stopped === 1 && f.paused === 1 && f.starts.length === 8, "stopped " + f.stopped + " starts " + f.starts.length);
    check("run(listen): the saved number is what a take then loses", f.k.L.delayFor({}, { label: "Test earbuds", wireless: true }).total === 0.172);
    check("run(listen): progress was reported", f.say.length > 5 && /Listening/.test(f.say.join("|"))); }
  { const f = await fakeRun("clap", 0.236, 0.012);
    check("run(clap): measures the fake phone's 236 ms (claps wobble 12 ms) within 15 ms", f.res.ok && Math.abs(f.res.sec - 0.236) < 0.015 && f.res.total === 8, JSON.stringify({ ms: f.res.ms, hits: f.res.hits, total: f.res.total, why: f.res.reason }));
    check("run(clap): 10 clicks played, 3-second get-ready shown, mic closed", f.clicks.length === 10 && f.say.some((t) => /starting in 3/.test(t)) && f.stopped === 1, f.clicks.length + " clicks"); }
  { const ctl = { cancelled: false }, T0 = Date.now(); let stopped = 0, discarded = false;
    const ctx = { sampleRate: SR, state: "running", get currentTime() { return (Date.now() - T0) / 1000; }, resume: async () => {} };
    const ex = { VLDAW: { api: { ensureCtx: () => ctx, pause() {}, makeRecEngine: async () => ({ kind: "worklet", start() {}, discard() { discarded = true; }, stop: async () => ({}) }) } },
      VLMic: { open: async () => ({ stream: { getTracks: () => [{ stop: () => { stopped++; } }] }, label: "x", wireless: false }), isWireless: () => false }, VLClick: { ready: async () => true, hit: () => true } };
    const k = load(ex); setTimeout(() => { ctl.cancelled = true; }, 300);
    const res = await k.L.run("clap", { ctl, say() {} }); check("run: Cancel stops cleanly, closes the mic and saves nothing", res.cancelled === true && stopped === 1 && discarded && !k.L.get()); }
  { const k = load({ VLDAW: { api: { ensureCtx: () => ({ state: "running" }), pause() {} } }, VLMic: { open: async () => ({}) } });
    let msg = ""; try { await k.L.run("listen", {}); } catch (e) { msg = e.message; } check("run: no recorder available gives a plain message, not a crash", /not ready/.test(msg), msg); }
  { const ex = { VLDAW: { api: { ensureCtx: () => ({ state: "running", sampleRate: SR }), pause() {}, makeRecEngine: async () => ({}) } }, VLMic: { open: async () => { throw new Error("The microphone is blocked. Allow it for this site in your browser settings, then try again."); } } };
    const k = load(ex); let msg = ""; try { await k.L.run("listen", {}); } catch (e) { msg = e.message; } check("run: a blocked microphone passes its plain-language message on", /blocked/.test(msg), msg); }

  // ---- the hint after a take
  { const calls = []; const k = load({ VLUI: { toast: (m, a) => calls.push([m, a]) } });
    k.L.hint({ measured: true, estimated: false }); k.L.hint({ measured: false, estimated: false }); check("hint: nothing for measured or wired", calls.length === 0);
    k.L.hint({ measured: false, estimated: true }); k.L.hint({ measured: false, estimated: true });
    check("hint: once per visit, with a Measure button", calls.length === 1 && calls[0][1].label === "Measure" && typeof calls[0][1].run === "function", calls.length + " toasts"); }

  console.log(bad ? bad + " problem(s)" : "all as expected"); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
