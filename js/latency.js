/*
 * Voxloop: measure the delay between what you hear and what the phone records (v2.26.1)
 *
 * When you sing over a beat you hear the beat a moment late (the speaker or the Bluetooth earbuds take time) and the phone gets your voice a
 * moment late (the mic takes time). Studio and Vocal Sketch take that delay off every take so the voice lands on the beat. Until now it was a
 * guess (what the browser reports, or 170 ms if it sees wireless earbuds). This file measures it:
 *   "listen"  the phone plays 8 short beeps and listens for them with its mic (phone speaker + phone mic; no earbuds in the way).
 *   "clap"    10 clicks play in the earbuds and the person claps (or says "ta") on each one; the 8 that count are compared with the clicks.
 * Both use the SAME recorder and the same mic as a real take, so what is measured is what a take will have.
 *
 *   VLLatency.delayFor(ctx, {label, wireless, track}) -> {out, inn, total, estimated, measured, exact}   (seconds; what a take should lose)
 *   VLLatency.get() / save() / clear() / describe() / onChange(fn)
 *   VLLatency.run(kind, hooks)  -> Promise<result>      kind: "listen" | "clap"
 *   VLLatency.mount(el)         the card (buttons, status, result);  VLLatency.openDialog() the same card in a pop-up
 *   VLLatency.hint(delay)       once per visit: when wireless earbuds are only guessed, offers to measure
 *   VLLatency._test             the pure analysis, for tests/latency.test.js
 * Saved on this device (localStorage "vl-latency"), so "Back to defaults" in Settings does not wipe it.
 */
(function () {
  "use strict";
  const root = typeof window !== "undefined" ? window : globalThis;
  const KEY = "vl-latency";
  const CHIRP = { f0: 1800, f1: 5200, dur: 0.02 };
  const LIMITS = {
    listen: { count: 8, skip: 0, gaps: [0.6, 0.75, 0.55, 0.9, 0.65, 0.8, 0.6], lead: 0.8, minHits: 5, maxSpread: 0.012, band: 0.03, window: [-0.05, 0.55] },   // uneven gaps: a delay longer than a gap cannot pass for a short one
    clap: { count: 10, skip: 2, gaps: [0.7], lead: 0.6, minHits: 6, maxSpread: 0.03, band: 0.06, window: [-0.10, 0.50] }
  };
  const WIRELESS_GUESS = 0.17;

  // ---------------- pure analysis (no audio devices, no page) ----------------
  function median(a) { if (!a.length) return 0; const s = a.slice().sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  // The beep that is played and searched for: a short upward sweep, which gives one sharp match even through a speaker and a room
  function chirp(sr) {
    const n = Math.round(sr * CHIRP.dur), out = new Float32Array(n), k = (CHIRP.f1 - CHIRP.f0) / CHIRP.dur;
    for (let i = 0; i < n; i++) {
      const t = i / sr, ph = 2 * Math.PI * (CHIRP.f0 * t + 0.5 * k * t * t), u = i / (n - 1);
      const w = u < 0.2 ? 0.5 - 0.5 * Math.cos(Math.PI * u / 0.2) : u > 0.8 ? 0.5 - 0.5 * Math.cos(Math.PI * (1 - u) / 0.2) : 1;
      out[i] = 0.9 * w * Math.sin(ph);
    }
    return out;
  }

  // For each scheduled beep time (audio clock), where does the beep appear in the recording? -> delay in seconds, or null if it was not heard.
  // x: recording, firstTime: audio-clock time of x[0].
  function findLoopback(x, sr, firstTime, times) {
    const tpl = chirp(sr), L = tpl.length, W = LIMITS.listen.window, stride = 4, out = [];
    const ps = new Float64Array(x.length + 1); for (let i = 0; i < x.length; i++) ps[i + 1] = ps[i] + x[i] * x[i];
    let tE = 0; for (let i = 0; i < L; i++) tE += tpl[i] * tpl[i];
    const score = (j) => { let d = 0; for (let i = 0; i < L; i++) d += x[j + i] * tpl[i]; const ex = ps[j + L] - ps[j]; return ex > 1e-9 ? d / Math.sqrt(tE * ex) : 0; };
    for (const tk of times) {
      const a = Math.max(0, Math.floor((tk + W[0] - firstTime) * sr)), b = Math.min(x.length - L, Math.floor((tk + W[1] - firstTime) * sr));
      if (b - a < L) { out.push(null); continue; }
      let best = -2, bj = a; const coarse = [];
      for (let j = a; j <= b; j += stride) { const s = score(j); coarse.push(j, s); if (s > best) { best = s; bj = j; } }
      let pk = best, pj = bj;
      for (let j = Math.max(a, bj - stride); j <= Math.min(b, bj + stride); j++) { const s = score(j); if (s > pk) { pk = s; pj = j; } }
      const sep = Math.round(0.003 * sr); let sec = 0;
      for (let q = 0; q < coarse.length; q += 2) if (Math.abs(coarse[q] - pj) > sep && coarse[q + 1] > sec) sec = coarse[q + 1];
      out.push(pk >= 0.25 && pk >= 1.3 * sec ? (firstTime + pj / sr) - tk : null);
    }
    return out;
  }

  // For each click time, where does the loudest sudden sound (the clap, or the "t" of "ta") start in the recording? -> delay in seconds or null.
  function findClaps(x, sr, firstTime, times) {
    const bs = Math.max(1, Math.round(sr * 0.002)), nb = Math.floor(x.length / bs), e = new Float32Array(nb), W = LIMITS.clap.window, out = [];
    for (let b = 0; b < nb; b++) { let s = 0; for (let i = 0; i < bs; i++) { const v = x[b * bs + i]; s += v * v; } e[b] = 10 * Math.log10(s / bs + 1e-12); }
    const floor = Array.from(e).sort((p, q) => p - q)[Math.floor(nb * 0.25)] || -90;
    for (const tk of times) {
      const lo = Math.max(1, Math.floor((tk + W[0] - firstTime) * sr / bs)), hi = Math.min(nb - 1, Math.floor((tk + W[1] - firstTime) * sr / bs));
      if (hi <= lo) { out.push(null); continue; }
      let pj = lo; for (let j = lo; j <= hi; j++) if (e[j] > e[pj]) pj = j;
      if (e[pj] < floor + 14 || e[pj] < -62) { out.push(null); continue; }       // nothing stood out of the room noise
      let j = pj; while (j - 1 >= 1 && e[j - 1] > e[pj] - 15 && pj - j < 25) j--;
      out.push(firstTime + (j * bs) / sr - tk);
    }
    return out;
  }

  // Several delays -> one number, or the reason it cannot be trusted
  function summarize(delays, kind) {
    const P = LIMITS[kind], vals = delays.filter((v) => v != null && isFinite(v)), res = { kind, total: delays.length, hits: vals.length, ok: false };
    if (vals.length < P.minHits) { res.reason = "few"; return res; }
    const med = median(vals), spread = 1.4826 * median(vals.map((v) => Math.abs(v - med)));   // robust: a few wild ones do not matter, many do
    res.spread = spread;
    if (spread > P.maxSpread) { res.reason = "scattered"; return res; }
    const keep = vals.filter((v) => Math.abs(v - med) <= P.band);
    if (keep.length < P.minHits) { res.reason = "scattered"; return res; }
    const m2 = median(keep); res.kept = keep.length; res.sec = m2; res.ms = Math.round(m2 * 1000);
    if (m2 < -0.02 || m2 > 0.5) { res.reason = "range"; return res; }
    res.ms = Math.max(0, res.ms); res.ok = true; return res;
  }

  // ---------------- what is saved, and what a take should lose ----------------
  const listeners = [];
  const emit = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.warn(e); } });
  function get() {
    try {
      const o = JSON.parse(root.localStorage.getItem(KEY) || "null");
      if (o && isFinite(o.ms) && o.ms >= 0 && o.ms <= 500) return o;
    } catch (e) { /* no storage, or damaged: no measurement */ }
    return null;
  }
  function save(res, mic) {
    const o = { ms: res.ms, method: res.kind, label: (mic && mic.label) || "", wireless: !!(mic && mic.wireless), spread: Math.round((res.spread || 0) * 1000), hits: res.kept || 0, of: res.total || 0, at: Date.now() };
    try { root.localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* works for this visit only */ }
    memory = o; emit(); return o;
  }
  function clear() { memory = null; try { root.localStorage.removeItem(KEY); } catch (e) { /* nothing to remove */ } emit(); }
  let memory = null;
  const current = () => get() || memory;

  // info: {label, wireless, track}. The same numbers Studio always used (browser-reported output + input), unless a measurement for this kind
  // of earbuds (wireless or not) is saved: then the measured round trip is what a take loses.
  function delayFor(ctx, info) {
    info = info || {};
    const wireless = info.wireless != null ? !!info.wireless : !!(root.VLMic && root.VLMic.isWireless && root.VLMic.isWireless(info.label));
    let out = ((ctx && ctx.outputLatency) || 0) + ((ctx && ctx.baseLatency) || 0), inn = 0.015;
    try { const s = info.track && info.track.getSettings && info.track.getSettings(); if (s && s.latency) inn = s.latency; } catch (e) { /* keep 15 ms */ }
    let estimated = false;
    if (wireless && out < 0.06) { out = WIRELESS_GUESS; inn = Math.max(inn, 0.03); estimated = true; }   // browsers often report almost nothing for Bluetooth
    const cal = current();
    if (cal && cal.wireless === wireless) {
      const total = cal.ms / 1000;
      return { out: Math.max(0, total - inn), inn: Math.min(inn, total), total, estimated: false, measured: true, exact: !!info.label && cal.label === info.label, calLabel: cal.label };
    }
    return { out, inn, total: out + inn, estimated, measured: false, exact: false };
  }

  const ago = (t) => { const d = Math.max(0, Date.now() - t), m = d / 60000; return m < 2 ? "just now" : m < 90 ? Math.round(m) + " minutes ago" : m < 2880 ? Math.round(m / 60) + " hours ago" : Math.round(m / 1440) + " days ago"; };
  function describe() {
    const c = current();
    if (c) return "Measured: " + c.ms + " ms" + (c.label ? " with " + c.label : (c.wireless ? " with wireless earbuds" : "")) + " (" + (c.method === "clap" ? "clapping along" : "speaker test") + ", " + ago(c.at) + "). Studio and Vocal Sketch take this off every new take.";
    return "Not measured yet. Voxloop uses what your phone reports, or about " + Math.round(WIRELESS_GUESS * 1000) + " ms when it sees wireless earbuds. That is a guess.";
  }

  // ---------------- the measurement ----------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function run(kind, hooks) {
    hooks = hooks || {};
    const say = hooks.say || (() => {}), ctl = hooks.ctl || {}, P = LIMITS[kind];
    if (!P) throw new Error("Unknown test.");
    const D = root.VLDAW;
    if (!D || !D.api || !D.api.makeRecEngine || !root.VLMic) throw new Error("The recorder is not ready yet. Reload the page and try again.");
    const ctx = D.api.ensureCtx();                                     // inside the tap, so phones allow the audio to start
    try { D.api.pause(); } catch (e) { /* nothing was playing */ }
    say("Opening the microphone…");
    const mic = await root.VLMic.open();                               // the same mic a take uses; throws a plain-language error
    const stopMic = () => { try { mic.stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* already closed */ } };
    let engine = null;
    try {
      if (ctx.state !== "running") await ctx.resume();
      engine = await D.api.makeRecEngine(ctx, mic.stream);
      if (kind === "clap" && !(root.VLClick && await root.VLClick.ready())) throw new Error("The click recordings could not be loaded.");
    } catch (e) { stopMic(); throw e && e.message ? e : new Error("This browser could not start the recorder."); }
    const cancelled = () => { try { engine.discard(); } catch (e) { /* ignore */ } stopMic(); return { cancelled: true, ok: false }; };

    if (kind === "clap") for (let s = 3; s >= 1; s--) { if (ctl.cancelled) return cancelled(); say("Get ready. Clap on every click, starting in " + s + "…"); await sleep(1000); }
    if (ctl.cancelled) return cancelled();

    engine.start();
    const t0 = ctx.currentTime + P.lead, times = [];
    times.push(t0); for (let k = 1; k < P.count; k++) times.push(times[k - 1] + P.gaps[(k - 1) % P.gaps.length]);
    const tpl = chirp(ctx.sampleRate);
    if (kind === "listen") {
      const buf = ctx.createBuffer(1, tpl.length, ctx.sampleRate); buf.copyToChannel(tpl, 0);
      times.forEach((t) => { const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start(t); });
    } else times.forEach((t, k) => root.VLClick.hit(ctx, t, k % 4 === 0 ? "accent" : "beat", 0.9));

    const endAt = times[times.length - 1] + 0.9;
    while (ctx.currentTime < endAt) {
      if (ctl.cancelled) return cancelled();
      const n = times.filter((t) => t <= ctx.currentTime).length;
      say(kind === "listen" ? "Listening for the beeps… " + n + " of " + P.count + ". Stay quiet." : (n <= P.skip ? "Warm up: clap on each click…" : "Keep clapping on every click… " + n + " of " + P.count));
      await sleep(100);
    }
    let rec = null;
    try { rec = await engine.stop(); } catch (e) { /* handled below */ }
    stopMic();
    if (!rec || !rec.samples || rec.samples.length < rec.sampleRate || rec.firstTime == null) throw new Error("The recording came back empty. Check the microphone and try again.");
    say("Working it out…"); await sleep(30);
    let peak = 0; for (let i = 0; i < rec.samples.length; i += 7) { const v = Math.abs(rec.samples[i]); if (v > peak) peak = v; }
    const at = times.slice(P.skip), delays = kind === "listen" ? findLoopback(rec.samples, rec.sampleRate, rec.firstTime, at) : findClaps(rec.samples, rec.sampleRate, rec.firstTime, at);
    const res = summarize(delays, kind);
    res.mic = { label: mic.label || "", wireless: !!mic.wireless }; res.engine = engine.kind; res.peak = peak;
    if (peak < 0.003) { res.ok = false; res.reason = "silent"; }
    if (res.ok) res.saved = save(res, res.mic);
    return res;
  }

  // ---------------- the card ----------------
  const REASON = {
    listen: {
      few: "I could not hear the beeps. Turn the volume up, put the phone on a table with its speaker facing the mic, take the earbuds out and keep quiet. With earbuds on, use “Earbuds: clap along” instead.",
      scattered: "The beeps came back at different times (noise or echo in the room). Try again somewhere quieter."
    },
    clap: {
      few: "I could not hear enough claps. Clap (or say “ta”) louder and closer to the mic, exactly on each click.",
      scattered: "Your claps were too uneven to trust. Try again: clap right on the click, not after it. If it keeps failing, use the Timing slider above by ear."
    },
    silent: "The microphone heard almost nothing. Check that the right microphone is chosen and allowed in Settings.",
    range: "The result was not believable (it should be between 0 and 500 ms). Try again."
  };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  function mount(box) {
    if (!box) return null;
    let view = { mode: "idle", text: "", result: null }, ctl = null;
    const draw = () => {
      box.textContent = ""; box.classList.add("lat-card");
      if (view.mode === "run") {
        box.appendChild(el("p", "lat-big", view.text)).setAttribute("aria-live", "polite");
        const c = el("button", "secondary-button", "Cancel"); c.type = "button"; c.addEventListener("click", () => { if (ctl) ctl.cancelled = true; }); box.appendChild(c);
        return;
      }
      const r = view.result;
      if (r && r.ok) {
        box.appendChild(el("p", "lat-big", r.ms + " ms"));
        box.appendChild(el("p", "lat-line", "Saved. This is how late your phone hears you" + (r.mic.label ? " with " + r.mic.label : "") + ". Heard " + r.kept + " of " + r.total + ", steady to about ±" + Math.max(1, Math.round(r.spread * 1000)) + " ms. Studio and Vocal Sketch take it off every new take."));
        if (r.engine === "mediarecorder") box.appendChild(el("p", "settings-note", "This browser has no exact recorder, so timing is approximate."));
      } else if (r) {
        const m = r.reason === "silent" || r.reason === "range" ? REASON[r.reason] : REASON[r.kind][r.reason];
        box.appendChild(el("p", "lat-line lat-bad", m || "That did not work. Try again."));
      } else if (view.text) box.appendChild(el("p", "lat-line lat-bad", view.text));
      box.appendChild(el("p", "settings-now lat-now", describe()));
      const row = el("div", "lat-actions");
      const mk = (cls, label, kind) => { const b = el("button", cls, label); b.type = "button"; b.dataset.kind = kind; b.addEventListener("click", () => start(kind)); row.appendChild(b); };
      mk("primary-button", "Wired: earpiece on mic (most exact)", "listen");
        mk("secondary-button", "Bluetooth: clap along", "clap");
      mk("secondary-button", "Speaker: listen test", "listen");
      box.appendChild(row);
      box.appendChild(el("p", "settings-note", "Wired earpiece: keep it plugged in, HOLD one earbud against the mic you record with (the small one on the cable, or the phone’s), turn the volume up and stay quiet for 8 beeps. Bluetooth: clap or say “ta” on each click. Phone speaker: take earbuds out, put the phone on a table and stay quiet while it plays 8 beeps and listens for them."));
      if (current()) { const f = el("button", "lat-forget", "Forget my measurement"); f.type = "button"; f.addEventListener("click", () => { clear(); view = { mode: "idle", text: "", result: null }; draw(); }); box.appendChild(f); }
    };
    const start = async (kind) => {
      ctl = { cancelled: false }; view = { mode: "run", text: "Starting…", result: null }; draw();
      const say = (t) => { if (view.mode === "run") { view.text = t; const p = box.querySelector(".lat-big"); if (p) p.textContent = t; } };
      try { const r = await run(kind, { say, ctl }); view = r.cancelled ? { mode: "idle", text: "", result: null } : { mode: "idle", text: "", result: r }; }
      catch (e) { view = { mode: "idle", text: (e && e.message) || "That did not work.", result: null }; }
      ctl = null; draw();
    };
    listeners.push(() => { if (view.mode === "idle" && box.isConnected) draw(); });
    draw();
    return { cancel: () => { if (ctl) ctl.cancelled = true; } };
  }

  function openDialog() {
    if (document.querySelector(".lat-overlay")) return;
    const ov = el("div", "lat-overlay"), dlg = el("div", "lat-dialog"), head = el("div", "lat-dhead"), body = el("div", "lat-dbody");
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Measure my delay");
    head.appendChild(el("strong", null, "Measure my delay"));
    const x = el("button", "lat-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Close"); head.appendChild(x);
    dlg.appendChild(head); dlg.appendChild(el("p", "settings-note", "Singing over a beat, you hear it a moment late and the phone hears you a moment late. This finds out how much, so your voice lands on the beat.")); dlg.appendChild(body); ov.appendChild(dlg);
    const ctrl = mount(body);
    const close = () => { try { ctrl && ctrl.cancel(); } catch (e) { /* closing */ } ov.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    x.addEventListener("click", close); ov.addEventListener("click", (e) => { if (e.target === ov) close(); }); document.addEventListener("keydown", onKey);
    document.body.appendChild(ov); x.focus();
  }

  let hinted = false;
  // After a take: when wireless earbuds are only guessed, say so once and offer the measurement
  function hint(delay) {
    if (hinted || !delay || delay.measured || !delay.estimated || !root.VLUI || !root.VLUI.toast) return;
    hinted = true;
    root.VLUI.toast("Wireless earbuds: your delay is a guess. Measure it so takes line up exactly.", { label: "Measure", run: openDialog });
  }

  root.VLLatency = { get, save, clear, delayFor, describe, run, mount, openDialog, hint, onChange: (fn) => { listeners.push(fn); }, _test: { chirp, findLoopback, findClaps, summarize, median, LIMITS } };

  if (typeof document !== "undefined") {
    const go = () => { const box = document.getElementById("lat-mount"); if (box) mount(box); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  }
})();
