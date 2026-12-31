/*
 * Voxloop — Finish page (v2.38.0)
 *
 * Autopilot ends here. One page to listen, change a few things, and download:
 *   Timing, Tuning, Voice depth, Vocal loudness   (each shows which choice Autopilot made, and what changing it costs in time)
 *   Apply changes -> only the stages that must run again do (finishcore.js decides), using the same clean-up, tuning and mix steps Autopilot drove
 *   Return to default -> exactly what Autopilot gave, instantly (it is never thrown away)
 *   a player that switches between Autopilot's version and yours at the SAME loudness, so you hear the change and not the volume
 *   Download
 * The rules are in finishcore.js. This file is the page and the part that drives the steps.
 */
(function () {
    "use strict";
    if (typeof document === "undefined") return;
    const Core = window.VLFinishCore;
    if (!Core) return;

    const $ = (id) => document.getElementById(id);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const fire = (el, type) => el && el.dispatchEvent(new Event(type, { bubbles: true }));
    const setCheck = (id, on) => { const e = $(id); if (!e) return; e.checked = !!on; fire(e, "change"); };
    const fmtTime = (s) => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };

    const F = { base: null, W: null, versions: [], sel: null, busy: false, nextId: 1, stageSec: {}, built: false, from: null, note: "", noteKind: "" };
    const P = { ctx: null, src: null, which: "work", playing: false, pos: 0, t0: 0, raf: 0, gains: { base: 1, work: 1 }, dragging: false };
    let root = null, ui = {};
    const lufsCache = new WeakMap();

    // ------------------------------------------------------------------ what Autopilot gave
    function baseSettings(b) {
        return Core.normalize({ timing: b.timing, tune: Core.tuneStopOf(b.tuneOn, b.tuneCap), depth: "off", loud: "0" });
    }
    function startFrom(b) {
        const made = Date.now();
        F.base = { id: F.nextId++, made, used: made, settings: baseSettings(b), prepared: b.prepared, tuned: b.tuned, tuneMeta: b.tuneMeta || {}, mix: b.mix, report: b.report, levelPlan: b.levelPlan };
        F.W = F.base; F.versions = [F.base]; F.sel = Object.assign({}, F.base.settings); F.from = b;
        F.stageSec = Object.assign({}, b.stageSec || {});
        F.note = ""; F.noteKind = "";
        P.which = "work"; P.pos = 0; stopSrc(); P.playing = false;
    }
    const A = () => (window.VLAutopilot && window.VLAutopilot.state) || {};
    const S = () => window.VLState;

    // ------------------------------------------------------------------ the page
    const CARDS = [
        { id: "timing", title: "Timing", what: "Nudges words that land a little off the beat onto it. Fast runs are lined up with 32nd notes, and words that fall between the beat lines are pulled part of the way, never more than 45 ms.", stops: Core.TIMING_STOPS, cost: ["prep", "tune", "mix"] },
        { id: "tune", title: "Tuning", what: "How strongly sung notes are pulled onto the notes of the beat's key.", stops: Core.TUNE_STOPS, cost: ["tune", "mix"] },
        { id: "depth", title: "Voice depth", what: "Makes the voice sound bigger and older without changing its pitch. Good if it sounds light or thin.", stops: Core.DEPTH_STOPS, cost: ["mix"] },
        { id: "loud", title: "Vocal loudness", what: "Moves your voice up or down against the beat. The whole song stays the same loudness.", stops: Core.LOUD_STOPS, cost: ["mix"] }
    ];
    const stopLabel = (card, stop) => stop.label;
    const subLabel = (card, stop) => (card.id === "loud" ? (stop.db > 0 ? "+" : stop.db < 0 ? "−" : "") + Math.abs(stop.db) + " dB" : "");

    function build() {
        if (F.built) return;
        root = document.createElement("div");
        root.id = "finish-page"; root.className = "fin"; root.hidden = true;
        root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Finish your song");
        root.innerHTML =
            '<header class="fin-top"><button type="button" class="fin-back" id="fin-back">Back to my steps</button><span class="fin-brand">Finish</span></header>' +
            '<div class="fin-scroll" id="fin-scroll"><main class="fin-main">' +
            '<section class="fin-hero"><h1 id="fin-title" tabindex="-1">Your song is ready</h1><p class="fin-sub" id="fin-sub"></p></section>' +

            '<section class="fin-player" aria-label="Listen">' +
            '<div class="fin-ab" id="fin-ab" role="radiogroup" aria-label="Which version to hear" hidden>' +
            '<button type="button" role="radio" data-which="base" class="fin-ab-btn">Autopilot’s</button><button type="button" role="radio" data-which="work" class="fin-ab-btn">Yours</button></div>' +
            '<div class="fin-transport"><button type="button" class="fin-play" id="fin-play" aria-label="Play"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fin-ic-play" d="M8 5.5v13l11-6.5z"/><path class="fin-ic-pause" d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg></button>' +
            '<div class="fin-scrub"><input type="range" id="fin-seek" min="0" max="1" step="0.05" value="0" aria-label="Position in the song"><div class="fin-times"><span id="fin-cur">0:00</span><span id="fin-len">0:00</span></div></div></div>' +
            '<p class="fin-fair" id="fin-fair" hidden>Both versions play at the same loudness, so you hear what changed, not just what is louder.</p></section>' +

            '<section class="fin-controls" aria-label="Change your song"><div class="fin-sechead"><h2>Change it</h2><span class="fin-legend"><i class="fin-pip" aria-hidden="true"></i> Autopilot’s choice</span></div>' +
            CARDS.map((c) =>
                '<section class="fin-card" data-ctl="' + c.id + '"><header class="fin-card-head"><h3>' + c.title + '</h3><span class="fin-cost" data-cost></span></header>' +
                '<p class="fin-what">' + c.what + "</p>" +
                '<div class="fin-seg" role="radiogroup" aria-label="' + c.title + '">' + c.stops.map((s) =>
                    '<button type="button" role="radio" class="fin-opt" data-ctl="' + c.id + '" data-stop="' + s.id + '"><span class="fin-opt-l">' + esc(stopLabel(c, s)) + "</span>" + (subLabel(c, s) ? '<span class="fin-opt-s">' + subLabel(c, s) + "</span>" : "") + '<i class="fin-pip" aria-hidden="true"></i></button>').join("") + "</div>" +
                '<p class="fin-note" data-note></p><button type="button" class="fin-reset" data-reset hidden>Back to Autopilot’s choice</button></section>').join("") +
            "</section>" +

            '<section class="fin-download" aria-label="Download"><h2>Download</h2>' +
            '<p class="fin-dl-what" id="fin-dl-what"></p>' +
            '<div class="fin-seg fin-seg-2" id="fin-bits" role="radiogroup" aria-label="File quality"><button type="button" role="radio" class="fin-opt" data-bits="24"><span class="fin-opt-l">24-bit</span><span class="fin-opt-s">best quality</span></button><button type="button" role="radio" class="fin-opt" data-bits="16"><span class="fin-opt-l">16-bit</span><span class="fin-opt-s">smaller file</span></button></div>' +
            '<button type="button" class="primary-button fin-dl" id="fin-dl">Download</button><p class="fin-dl-file" id="fin-dl-file"></p>' +
            '<button type="button" class="fin-link" id="fin-dl-base" hidden>Download Autopilot’s version instead</button></section>' +

            '<details class="fin-did" id="fin-did"><summary>What Autopilot did</summary><div id="fin-did-body"></div></details>' +
            "</main></div>" +

            '<footer class="fin-bar" id="fin-bar"><div class="fin-bar-info"><p class="fin-bar-line" id="fin-bar-line" aria-live="polite"></p><div class="fin-prog" id="fin-prog" hidden><div class="fin-prog-fill" id="fin-prog-fill"></div></div><ol class="fin-stages" id="fin-stages" hidden></ol></div>' +
            '<div class="fin-bar-act"><button type="button" class="fin-undo" id="fin-undo" hidden>Return to default</button><button type="button" class="primary-button fin-apply" id="fin-apply" disabled>Apply changes</button></div></footer>';
        document.body.appendChild(root);
        const q = (s) => root.querySelector(s);
        ui = { back: q("#fin-back"), title: q("#fin-title"), sub: q("#fin-sub"), ab: q("#fin-ab"), play: q("#fin-play"), seek: q("#fin-seek"), cur: q("#fin-cur"), len: q("#fin-len"), fair: q("#fin-fair"),
            bits: q("#fin-bits"), dl: q("#fin-dl"), dlWhat: q("#fin-dl-what"), dlFile: q("#fin-dl-file"), dlBase: q("#fin-dl-base"), did: q("#fin-did-body"), barLine: q("#fin-bar-line"), prog: q("#fin-prog"), progFill: q("#fin-prog-fill"),
            stages: q("#fin-stages"), undo: q("#fin-undo"), apply: q("#fin-apply"), scroll: q("#fin-scroll") };
        wire();
        F.built = true;
    }

    function wire() {
        ui.back.addEventListener("click", () => close(true));
        root.addEventListener("click", (ev) => {
            const opt = ev.target.closest && ev.target.closest(".fin-opt[data-stop]");
            if (opt && !opt.disabled && !F.busy) { select(opt.dataset.ctl, opt.dataset.stop); return; }
            const rs = ev.target.closest && ev.target.closest("[data-reset]");
            if (rs && !F.busy) { const id = rs.closest(".fin-card").dataset.ctl; select(id, baseValue(id)); return; }
            const ab = ev.target.closest && ev.target.closest(".fin-ab-btn");
            if (ab && !ab.disabled) { switchTo(ab.dataset.which); return; }
            const bt = ev.target.closest && ev.target.closest("#fin-bits .fin-opt");
            if (bt) { bitsChoice = bt.dataset.bits; paint(); }
        });
        ui.apply.addEventListener("click", apply);
        ui.undo.addEventListener("click", returnToDefault);
        ui.play.addEventListener("click", toggle);
        ui.seek.addEventListener("input", () => { P.dragging = true; ui.cur.textContent = fmtTime(parseFloat(ui.seek.value) * dur()); });
        ui.seek.addEventListener("change", () => { P.dragging = false; seek(parseFloat(ui.seek.value) * dur()); });
        ui.dl.addEventListener("click", () => download(F.W));
        ui.dlBase.addEventListener("click", () => download(F.base));
    }
    let bitsChoice = "24";

    const baseValue = (id) => ({ timing: F.base.settings.timing ? "on" : "off", tune: F.base.settings.tune, depth: F.base.settings.depth, loud: F.base.settings.loud })[id];
    function select(id, stop) {
        const n = Core.normalize(F.sel);
        if (id === "timing") n.timing = stop === "on"; else n[id] = stop;
        F.sel = n; F.note = ""; paint();
    }

    // ------------------------------------------------------------------ painting
    const stopOfCard = (id, s) => (id === "timing" ? (s.timing ? "on" : "off") : s[id]);
    const dirty = () => F.force || !Core.sameSettings(F.sel, F.W.settings || F.base.settings);
    const customised = () => F.W !== F.base || !Core.sameSettings(F.sel, F.base.settings);

    function availability() {
        const s = S(), bpm = !!(s && s.beatBpm), key = !!(s && s.beatKey);
        return { timing: bpm, tune: key || F.base.settings.tune !== "off" };
    }
    function costText(card) {
        const sec = Object.assign({ prep: 10, tune: 25, mix: 35 }, F.stageSec);
        let t = card.cost.reduce((n, k) => n + (sec[k] || 0), 0) + Core.OVERHEAD_SEC;
        if (card.id === "timing" && F.sel.tune === "off") t -= sec.tune;
        const what = card.cost.length === 3 ? "Redoes the whole song" : card.cost.length === 2 ? "Re-tunes, then remixes" : "Remix only";
        return what + " · " + Core.sayDuration(t);
    }
    function paint() {
        if (!F.base) return;
        const av = availability(), a = A(), st = S();
        const sel = Core.normalize(F.sel), base = F.base.settings;
        // cards
        CARDS.forEach((c) => {
            const card = root.querySelector('.fin-card[data-ctl="' + c.id + '"]'), cur = stopOfCard(c.id, sel), bv = stopOfCard(c.id, base);
            const disabled = F.busy || (c.id === "timing" && !av.timing) || (c.id === "tune" && !av.tune);
            card.classList.toggle("is-changed", cur !== bv);
            card.querySelectorAll(".fin-opt").forEach((b) => {
                const on = b.dataset.stop === cur;
                b.setAttribute("aria-checked", on ? "true" : "false"); b.classList.toggle("is-on", on); b.classList.toggle("is-auto", b.dataset.stop === bv); b.disabled = disabled;
            });
            card.querySelector("[data-cost]").textContent = c.id === "timing" && !av.timing ? "Needs the beat’s tempo" : c.id === "tune" && !av.tune ? "Needs the beat’s key" : costText(c);
            card.querySelector("[data-reset]").hidden = cur === bv || F.busy;
            card.querySelector("[data-note]").textContent = noteFor(c, cur, bv, a);
        });
        // heading
        const custom = F.W !== F.base;
        ui.sub.textContent = F.note || (custom ? "This is your version. Switch to Autopilot’s above to compare them." : "This is what Autopilot made. Change anything below, listen, then download.");
        ui.sub.dataset.kind = F.noteKind || "";
        // player
        ui.ab.hidden = !custom;
        ui.fair.hidden = !custom;
        ui.ab.querySelectorAll(".fin-ab-btn").forEach((b) => { const on = b.dataset.which === P.which; b.setAttribute("aria-checked", on ? "true" : "false"); b.classList.toggle("is-on", on); b.disabled = F.busy; });
        paintPlayer();
        // download
        ui.bits.querySelectorAll(".fin-opt").forEach((b) => { const on = b.dataset.bits === bitsChoice; b.setAttribute("aria-checked", on ? "true" : "false"); b.classList.toggle("is-on", on); });
        const work = F.W === F.base ? "Autopilot’s version" : "Your version";
        const ch = F.W.settings ? Core.changes(F.W.settings, base) : [];
        ui.dlWhat.textContent = work + (ch.length ? ": " + ch.map((x) => x.text.toLowerCase()).join(", ") + "." : custom ? "." : ".");
        const nm = fileName(F.W), mb = fileMb(F.W.mix);
        ui.dlFile.textContent = nm + (mb ? " · " + mb + " MB" : "") + (F.W.mix ? " · " + fmtTime(F.W.mix.duration) : "");
        ui.dl.textContent = "Download " + (F.W === F.base ? "Autopilot’s version" : "your version");
        ui.dl.disabled = F.busy || !F.W.mix;
        ui.dlBase.hidden = !custom;
        ui.dlBase.disabled = F.busy;
        // bar
        const plan = Core.planRender(F.versions, sel, F.stageSec), d = dirty();
        ui.apply.disabled = F.busy || !d;
        ui.apply.textContent = plan.instant && d ? "Switch to it" : "Apply changes";
        ui.undo.hidden = !customised() || F.busy;
        if (!F.busy) {
            ui.prog.hidden = true; ui.stages.hidden = true;
            const n = Core.changes(sel, F.W.settings || base).length;
            ui.barLine.textContent = d ? n + (n === 1 ? " change" : " changes") + " to apply · " + (plan.instant ? "already made, switches at once" : Core.sayDuration(plan.seconds)) : (custom ? "Your version is on screen." : "Nothing changed yet.");
        }
    }
    function noteFor(c, cur, bv, a) {
        const dec = a.decisions || {};
        const first = (list, re) => (list || []).find((l) => re.test(l)) || "";
        if (c.id === "timing") {
            const mine = cur === "on" ? "On: every word within about 45 ms of a beat line moves onto it. Words farther away are left as sung." : "Off: your timing exactly as you sang it.";
            const was = bv === "on" ? "Autopilot turned this on" + (timingMoved() ? " and " + timingMoved() : "") + "." : "Autopilot left this off" + (first(dec.clean, /timing tighten off/i) ? ": " + first(dec.clean, /timing tighten off/i).replace(/^Timing tighten off:\s*/i, "").replace(/\.$/, "") + "." : ".");
            return cur === bv ? was : mine + " (" + was.replace(/\.$/, "") + ".)";
        }
        if (c.id === "tune") {
            const stop = Core.byId(Core.TUNE_STOPS, cur);
            const was = F.base.settings.tune === "off" ? "Autopilot left your pitch alone" + (first(dec.tune, /untuned|left/i) ? ": " + first(dec.tune, /untuned|left/i).replace(/^Left the rap untuned:\s*/i, "").replace(/\.$/, "") + "." : ".") : "Autopilot tuned at " + Core.byId(Core.TUNE_STOPS, F.base.settings.tune).label.toLowerCase() + " strength.";
            return cur === bv ? was : stop.hint + " (" + was.replace(/\.$/, "") + ".)";
        }
        if (c.id === "depth") {
            const stop = Core.byId(Core.DEPTH_STOPS, cur), low = a.prof && a.prof.voice && a.prof.voice.lowMale;
            return (cur === "off" ? (low ? "Your voice is low. If it sounds light or thin to you, try one of these." : "Autopilot does not change this unless you ask.") : stop.hint);
        }
        const stop = Core.byId(Core.LOUD_STOPS, cur);
        return cur === "0" ? "Voice and beat are balanced the way Autopilot set them." : "Voice " + Math.abs(stop.db) + " dB " + (stop.db > 0 ? "louder" : "softer") + " against the beat.";
    }
    // what the clean-up said about timing, in the singer's terms: "181 of 230 syllable starts, the typical slip 18 ms -> 3 ms"
    function timingMoved() {
        const l = (F.from && F.from.prepReport || []).find((x) => /^Tightened \d+ of \d+ syllable starts/.test(x));
        const m = l && l.match(/^Tightened (\d+) of (\d+) syllable starts.*?slip of (\d+) ms.*?about (\d+) ms/);
        return m ? "moved " + m[1] + " of " + m[2] + " syllable starts onto the beat (the typical slip went from " + m[3] + " ms to about " + m[4] + " ms)" : "";
    }
    function fileMb(buf) { return buf ? Math.round(buf.length * buf.numberOfChannels * (parseInt(bitsChoice, 10) / 8) / 1048576 * 10) / 10 : 0; }
    function fileName(v) {
        const typed = ($("export-filename") && $("export-filename").value || "").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().replace(/\.wav$/i, "");
        const tag = v && v.settings && v !== F.base ? Core.fileTag(v.settings, F.base.settings) : "";
        return (typed ? typed + (tag ? " - " + tag.replace(/-/g, " ") : "") : "voxloop-master-" + bitsChoice + "bit" + (tag ? "-" + tag : "")) + ".wav";
    }

    // ------------------------------------------------------------------ the player (Web Audio, so a switch lands on the same moment)
    const dur = () => { const b = bufOf(P.which); return b ? b.duration : 0; };
    const bufOf = (which) => (which === "raw" && F.raw ? F.raw : which === "base" ? F.base.mix : F.W.mix);
    const curPos = () => (P.playing ? Math.min(dur(), Math.max(P.pos, P.pos + (P.ctx.currentTime - P.t0))) : P.pos);
    function lufsOf(buf) {
        if (!buf) return null;
        if (lufsCache.has(buf)) return lufsCache.get(buf);
        let v = null;
        try {
            const eng = window.VLLevels && window.VLLevels.engine, ch = [];
            for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c));
            if (eng) v = eng.integrated(eng.momentary(eng.hopPowers(ch, buf.sampleRate)));
        } catch (e) { console.warn("Could not measure the loudness for the fair comparison:", e); }
        lufsCache.set(buf, v); return v;
    }
    function setGains() {
        P.gains = { base: 1, work: 1 };
        if (F.W === F.base) return;
        const a = lufsOf(F.base.mix), b = lufsOf(F.W.mix);
        if (a == null || b == null || !isFinite(a) || !isFinite(b) || typeof matchedGains !== "function") return;
        const m = matchedGains(a, b); P.gains = { base: m.gainA, work: m.gainB };
    }
    function stopSrc() { if (P.src) { try { P.src.onended = null; P.src.stop(); } catch (e) { /* already stopped */ } P.src = null; } cancelAnimationFrame(P.raf); }
    function start(at) {
        stopSrc();
        const b = bufOf(P.which), st = S();
        if (!b || !st || !st.audioContext) return;
        const ctx = st.audioContext; if (ctx.state === "suspended") ctx.resume();
        const src = ctx.createBufferSource(), g = ctx.createGain();
        src.buffer = b; g.gain.value = P.gains[P.which] || 1; src.connect(g).connect(ctx.destination);
        const when = ctx.currentTime + 0.03;
        src.start(when, Math.min(Math.max(0, at), Math.max(0, b.duration - 0.05)));
        src.onended = () => { if (P.src === src) { P.src = null; P.playing = false; P.pos = 0; paintPlayer(); } };
        P.src = src; P.ctx = ctx; P.pos = at; P.t0 = when; P.playing = true; tick();
    }
    function pause() { if (!P.playing) return; P.pos = curPos(); stopSrc(); P.playing = false; paintPlayer(); }
    // ------------------------------------------------------------------ before Voxloop, and "what sounds wrong?"
    async function rawMix() {              // your upload and the beat as they were, at the same loudness as the finished song
        const s = S(), ctx = s.audioContext;
        const load = async (id, fallback) => { const el = $(id), f = el && el.files && el.files[0]; return f ? ctx.decodeAudioData(await f.arrayBuffer()) : fallback; };
        const v = await load("vocal-input", s.vocalBuffer), b = await load("beat-input", s.beatBuffer);
        if (!v || !b) return null;
        const o = new OfflineAudioContext(2, Math.max(v.length, Math.ceil(b.duration * v.sampleRate)), v.sampleRate);
        [v, b].forEach((x) => { const n = o.createBufferSource(); n.buffer = x; n.connect(o.destination); n.start(); });
        return o.startRendering();
    }
    const power = (x) => { const d = x.getChannelData(0); let p = 0; for (let i = 0; i < d.length; i += 11) p += d[i] * d[i]; return p / d.length; };
    function addHelpers(root) {
        const player = root.querySelector(".fin-player"); if (!player || player.querySelector(".fin-help")) return;
        const box = document.createElement("div"); box.className = "fin-help";
        const chips = [["muffled", "My voice is muffled"], ["loud", "Voice too loud"], ["quiet", "Voice too quiet"], ["robot", "Sounds robotic"], ["pitch", "Sounds off key"], ["echo", "Too much echo"], ["time", "Timing feels off"]];
        box.innerHTML = '<button type="button" class="fin-edit">Edit in Studio</button><button type="button" class="fin-before" aria-pressed="false">Hear it before Voxloop</button><h3>What sounds wrong?</h3><div>' + chips.map((c) => '<button type="button" data-fix="' + c[0] + '">' + c[1] + "</button>").join("") + "</div>";
        const tuneOct = $("tune-octave");
        if (tuneOct) {                                                  // the octave the voice was tuned in, and a way to change it
            const l = document.createElement("label"); l.className = "fin-oct"; l.textContent = "Octave";
            const c = tuneOct.cloneNode(true); c.removeAttribute("id"); c.value = tuneOct.value;
            const note = document.createElement("small"); note.textContent = ($("tune-octave-note") || {}).textContent || "";
            c.addEventListener("change", () => { if (F.busy) return; note.textContent = "Changed by you. Switch between the two versions above to compare."; tuneOct.value = c.value; tuneOct.dispatchEvent(new Event("change", { bubbles: true })); F.retune = true; F.force = true; apply(); });
            l.append(c, note); box.prepend(l);
        }
        player.append(box);
        box.addEventListener("click", async (e) => {
            const t = e.target.closest("button"); if (!t || F.busy) return;
            if (t.classList.contains("fin-edit")) { stopSrc(); P.playing = false; window.VLEditFinished(t); return; }
            if (t.classList.contains("fin-before")) {
                if (P.which === "raw") { switchTo(F.W === F.base ? "base" : "work"); t.textContent = "Hear it before Voxloop"; t.setAttribute("aria-pressed", "false"); return; }
                try { F.raw = F.raw || await rawMix(); } catch (err) { console.warn(err); }
                if (!F.raw) { t.textContent = "The original upload is not available"; return; }
                P.gains.raw = Math.min(4, Math.sqrt(power(F.base.mix) / (power(F.raw) || 1)) * (P.gains.base || 1));
                switchTo("raw"); t.textContent = "Back to the finished song"; t.setAttribute("aria-pressed", "true"); return;
            }
            const what = t.dataset.fix, n = Core.normalize(F.sel), step = (list, id, by) => list[Math.max(0, Math.min(list.length - 1, list.findIndex((x) => x.id === id) + by))].id;
            F.clear = F.clear || what === "muffled"; F.dry = F.dry || what === "echo";
            if (what === "muffled" || what === "echo") F.force = true;
            if (what === "loud") select("loud", step(Core.LOUD_STOPS, n.loud, -1));
            if (what === "quiet") select("loud", step(Core.LOUD_STOPS, n.loud, 1));
            if (what === "robot") select("tune", step(Core.TUNE_STOPS, n.tune, -1));
            if (what === "pitch") select("tune", Core.TUNE_STOPS[Core.TUNE_STOPS.length - 1].id);
            if (what === "time") select("timing", n.timing ? "off" : "on");
            if (dirty()) apply(); else { F.note = "That is already as far as it goes."; F.noteKind = "warn"; paint(); }
        });
    }
    function toggle() { if (F.busy) return; P.playing ? pause() : start(P.pos >= dur() - 0.1 ? 0 : P.pos); }
    function seek(t) { P.pos = Math.max(0, Math.min(t, dur())); if (P.playing) start(P.pos); else paintPlayer(); }
    function switchTo(which) {
        if (which === P.which || F.busy) return;
        const was = P.playing, p = curPos();
        stopSrc(); P.playing = false; P.which = which; P.pos = p;
        if (was) start(p); else paintPlayer();
        paint();
    }
    function tick() { paintPlayer(); if (P.playing) P.raf = requestAnimationFrame(tick); }
    function paintPlayer() {
        if (!ui.play) return;
        const d = dur(), p = curPos();
        root.querySelector("#fin-play").classList.toggle("is-playing", P.playing);
        ui.play.setAttribute("aria-label", P.playing ? "Pause" : "Play");
        ui.len.textContent = fmtTime(d);
        if (!P.dragging) { ui.cur.textContent = fmtTime(p); ui.seek.value = d ? String(p / d) : "0"; }
        ui.seek.style.setProperty("--fin-fill", (d ? (p / d) * 100 : 0) + "%");
    }

    // ------------------------------------------------------------------ driving the steps
    async function waitFor(cond, ms, what) {
        const t0 = Date.now();
        for (;;) {
            let v; try { v = cond(); } catch (e) { v = false; }
            if (v) return v;
            if (Date.now() - t0 > ms) throw new Error("Timed out waiting for " + what);
            await sleep(120);
        }
    }
    function stageUi(stages, active, text, frac) {
        ui.stages.hidden = false; ui.prog.hidden = false;
        const names = { prep: "Timing", tune: "Tuning", mix: "Mix & master" }, order = stages.slice();
        ui.stages.innerHTML = order.map((s) => '<li data-st="' + (order.indexOf(s) < order.indexOf(active) ? "done" : s === active ? "now" : "todo") + '">' + names[s] + "</li>").join("");
        ui.barLine.textContent = text || "";
        ui.progFill.style.width = Math.round(Math.max(0.04, Math.min(1, frac || 0)) * 100) + "%";
    }
    async function runPrep(timing) {
        const s = S(), b = F.from, st = $("prep-status");
        setCheck("prep-denoise", b.denoise); setCheck("prep-tempo", b.tempo); setCheck("prep-timing", timing && !!s.beatBpm);
        st.textContent = "";
        $("prep-run-button").click();
        await waitFor(() => /Done|Nothing|failed/i.test(st.textContent) && !$("prep-run-button").disabled, 240000, "the clean-up");
        if (/failed/i.test(st.textContent)) throw new Error("the clean-up failed");
        return s.preparedVocal || null;
    }
    async function runTune(stopId) {
        const s = S(), b = F.from, st = $("tune-status");
        const tuneBase = { tuneOn: b.tuneOn, tune: F.base.settings.tune, tuneCap: b.tuneCap };
        s.autopilotTuneCap = Core.tuneCapFor(stopId, tuneBase);
        // a take Autopilot left alone (it read it as rapped) is tuned the way a sung take is: every sung note onto the key, line by line
        s.autopilotKeyOnly = b.tuneOn ? b.tuneKeyOnly : true;
        s.autopilotExact = b.tuneOn ? b.tuneExact : true;
        s.autopilotDelivery = b.delivery;
        st.textContent = "";
        try {
            $("tune-run-button").click();
            await waitFor(() => /done|Tuned|failed|corrected/i.test(st.textContent) && !$("tune-run-button").disabled, 300000, "pitch correction");
        } finally { s.autopilotKeyOnly = false; s.autopilotExact = false; s.autopilotTuneCap = null; }
        if (/failed/i.test(st.textContent) || !s.tunedVocal) throw new Error("the pitch step did not finish");
        return { tuned: s.tunedVocal, meta: metaOf(s) };
    }
    const metaOf = (s) => ({ tuneListen: s.tuneListen || null, phraseResult: s.phraseResult || null, tuneWhy: s.tuneWhy || null, octaveResult: s.octaveResult || null, tuneOptionsUsed: s.tuneOptionsUsed || null, tuneOptions: s.tuneOptions || null });
    const NO_TUNE = { tuneListen: null, phraseResult: null, tuneWhy: null, octaveResult: null, tuneOptionsUsed: null, tuneOptions: null };
    async function runMix(t) {
        const s = S(), st = $("automix-status");
        s.finishAdjust = { depth: Core.depthOf(t), trimDb: Core.trimDbOf(t) };
        s.autopilotFillGate = !!F.from.fillGate;
        st.textContent = "";
        try {
            $("automix-button").click();
            await waitFor(() => /complete|failed|error/i.test(st.textContent) && !$("automix-button").disabled, 600000, "the mix and master");
        } finally { s.autopilotFillGate = false; }
        if (/failed|error/i.test(st.textContent)) throw new Error(st.textContent.replace(/^Automix failed:\s*/i, ""));
        return { mix: s.mixBuffer, report: s.mixReport || null, levelPlan: s.levelPlan || null };
    }

    /** Put a finished version back as the state of the app, so the steps, the report and the next re-render all agree with it. */
    function install(v) {
        const s = S();
        s.preparedVocal = v.prepared || null; s.tunedVocal = v.tuned || null;
        Object.assign(s, NO_TUNE, v.tuneMeta || {});
        if (v.levelPlan) s.levelPlan = v.levelPlan;
        const t = v.settings;
        s.finishAdjust = t ? { depth: Core.depthOf(t), trimDb: Core.trimDbOf(t) } : null;
        if (window.VLMixShow) window.VLMixShow(v.mix, v.report, t ? Core.depthOf(t) : "off", true);
        else { s.mixBuffer = v.mix; if (v.report) s.mixReport = v.report; }
    }
    function activate(v) {
        v.used = Date.now(); F.W = v; install(v); setGains();
        P.which = "work"; stopSrc(); P.playing = false; P.pos = Math.min(P.pos, v.mix ? v.mix.duration : 0);
    }

    async function apply() {
        if (F.busy || !dirty()) return;
        const t = Core.normalize(F.sel);
        if (window.VLPreTuned && F.W.settings) t.tune = (F.W.settings || F.base.settings).tune;      // each voice was tuned on its own: never twice
        let plan = Core.planRender(F.versions, t, F.stageSec);
        if (F.force) {          // a complaint that only changes the mix: redo the mix from the version on screen
            F.force = false; const stages = F.retune ? ["tune", "mix"] : ["mix"]; F.retune = false;
            plan = { instant: false, stages, seconds: plan.seconds || 40, donors: { prep: { prepared: F.W.prepared }, tune: { tuned: F.W.tuned, tuneMeta: F.W.tuneMeta } } };
        }
        if (plan.instant) { activate(plan.donors.mix); F.note = "Switched to the version you already made."; F.noteKind = "ok"; paint(); return; }
        F.busy = true; stopSrc(); P.playing = false; F.note = ""; F.noteKind = "";
        const prev = F.W, s = S();
        paint(); ui.apply.textContent = "Working…";
        const stages = plan.stages, d = plan.donors, t0 = Date.now();
        const total = Math.max(10, plan.seconds);
        let active = stages[0], poll = null;
        const watch = () => {
            const ids = { prep: "prep-status", tune: "tune-status", mix: "automix-status" }, el = $(ids[active]), txt = el ? el.textContent : "";
            const frac = Math.min(0.95, (Date.now() - t0) / 1000 / total);
            stageUi(stages, active, (txt && !/^(done|automix complete)/i.test(txt) ? txt : { prep: "Re-timing the vocal…", tune: "Re-tuning…", mix: "Mixing and mastering…" }[active]), frac);
        };
        poll = setInterval(watch, 250); watch();
        try {
            let prepared, tuned, meta;
            if (stages.indexOf("prep") >= 0) { active = "prep"; prepared = await runPrep(t.timing); }
            else prepared = d.prep.prepared;
            s.preparedVocal = prepared; s.tunedVocal = null;
            if (t.tune === "off") { tuned = null; meta = NO_TUNE; }
            else if (stages.indexOf("tune") >= 0) { active = "tune"; const r = await runTune(t.tune); tuned = r.tuned; meta = r.meta; }
            else { tuned = d.tune.tuned; meta = d.tune.tuneMeta; }
            s.tunedVocal = tuned; Object.assign(s, NO_TUNE, meta || {});
            active = "mix";
            const c0 = window.VLLite ? window.VLLite.clarity : 0;
            if (F.clear && window.VLLite) window.VLLite.setClarity(2);
            let m;
            try { window.VLSpaceOff = !!F.dry; m = await runMix(t); } finally { window.VLSpaceOff = false; if (window.VLLite) window.VLLite.setClarity(c0); }
            const made = Date.now();
            const v = { id: F.nextId++, made, used: made, settings: t, prepared, tuned, tuneMeta: meta || {}, mix: m.mix, report: m.report, levelPlan: m.levelPlan };
            F.versions.push(v);
            activate(v);
            F.note = "Done. You are hearing your version. Switch to Autopilot’s above to compare."; F.noteKind = "ok";
            // Autopilot's version plus at most `limit` more, the one on screen being one of them
            const drop = Core.evict(F.versions, [F.base.id, F.W.id], Core.cacheLimit(navigator.deviceMemory) - (F.W !== F.base ? 1 : 0));
            F.versions = F.versions.filter((x) => drop.indexOf(x.id) < 0);
        } catch (e) {
            console.error("Finish page re-render failed:", e);
            install(prev); setGains();
            F.note = "That did not work (" + String(e && e.message || e).replace(/\.$/, "") + "). Your last version is unchanged."; F.noteKind = "warn";
        } finally {
            clearInterval(poll); F.busy = false;
            ui.prog.hidden = true; ui.stages.hidden = true;
            paint();
            try { ui.scroll.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { ui.scroll.scrollTop = 0; }
        }
    }
    function returnToDefault() {
        if (F.busy) return;
        F.sel = Object.assign({}, F.base.settings);
        if (F.W !== F.base) activate(F.base);
        F.note = "Back to exactly what Autopilot gave you."; F.noteKind = "ok";
        paint();
    }

    // ------------------------------------------------------------------ download
    function download(v) {
        if (!v || !v.mix || F.busy) return;
        try {
            const bits = parseInt(bitsChoice, 10), chans = [];
            for (let c = 0; c < v.mix.numberOfChannels; c++) chans.push(v.mix.getChannelData(c));
            const blob = new Blob([window.encodeWav ? window.encodeWav(chans, v.mix.sampleRate, bits) : encodeWav(chans, v.mix.sampleRate, bits)], { type: "audio/wav" });
            const name = fileName(v);
            if (typeof downloadBlob === "function") downloadBlob(blob, name);
            else { const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
            F.note = "Saved " + name + "."; F.noteKind = "ok"; paint();
        } catch (e) { console.error(e); F.note = "Could not make the file: " + (e && e.message || e); F.noteKind = "warn"; paint(); }
    }

    // ------------------------------------------------------------------ what Autopilot did
    function paintDid() {
        const a = A(), by = {}, names = { align: "Align", analyze: "Analyze", clean: "Clean-up", tune: "Tune", mix: "Mix & master" };
        (a.summary || []).forEach((x) => (by[x.step] = by[x.step] || []).push(x.text));
        ui.did.innerHTML = Object.keys(by).map((k) => "<h4>" + esc(names[k] || k) + "</h4><ul>" + by[k].map((t) => "<li>" + esc(t) + "</li>").join("") + "</ul>").join("") || "<p>Nothing to show.</p>";
    }

    // ------------------------------------------------------------------ open / close
    function open(opts) {
        document.body.classList.toggle("vl-pretuned", !!window.VLPreTuned);
        F.raw = null; F.force = false; F.clear = false; F.dry = false; setTimeout(() => { const r = document.querySelector(".fin-player"); if (r) addHelpers(r.parentNode); }, 0);
        const a = A(), b = a.base, s = S();
        if (!b || !b.mix || !s) return false;
        build();
        const foreign = F.base && F.from === b && s.mixBuffer && F.W && s.mixBuffer !== F.W.mix;
        if (!F.base || F.from !== b) startFrom(b);
        else if (foreign) {
            // the mix step was run by hand since: that result is shown as "Yours", nothing is reused from it
            const made = Date.now();
            F.W = { id: F.nextId++, made, used: made, settings: null, prepared: s.preparedVocal || null, tuned: s.tunedVocal || null, tuneMeta: metaOf(s), mix: s.mixBuffer, report: s.mixReport || null, levelPlan: s.levelPlan || null };
            F.note = "You changed things in the steps, so this is your own mix. Return to default brings Autopilot’s back."; F.noteKind = "";
        }
        setGains(); paintDid();
        root.hidden = false; document.documentElement.classList.add("finish-open");
        ui.scroll.scrollTop = 0;
        paint();
        try { ui.title.focus({ preventScroll: true }); } catch (e) { /* older browsers */ }
        return true;
    }
    function close(toSteps) {
        if (!root || root.hidden) return;
        pause(); stopSrc();
        if (S()) S().finishAdjust = null;          // a mix started by hand from the steps is a fresh mix, not one with the Finish page's depth and loudness
        root.hidden = true; document.documentElement.classList.remove("finish-open");
        if (F.W && window.VLMixShow) window.VLMixShow(F.W.mix, F.W.report, F.W.settings ? Core.depthOf(F.W.settings) : "off", false);   // refresh the mix step in full
        if (toSteps) { const m = $("mix-section"); if (m) m.scrollIntoView({ behavior: "smooth", block: "start" }); }
    }

    window.VLFinish = {
        open, close,
        get isOpen() { return !!root && !root.hidden; },
        state() { return F.base ? { busy: F.busy, selected: Core.normalize(F.sel), applied: F.W && F.W.settings ? Core.normalize(F.W.settings) : null, base: F.base.settings, versions: F.versions.length, custom: F.W !== F.base, which: P.which } : null; },
        select, apply, returnToDefault,
        _F: F
    };
})();
