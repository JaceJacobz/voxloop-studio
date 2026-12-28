/**
 * Voxloop Studio — FX Rack (Studio mode)
 *
 *  1. Tap a vocal clip to pick it, then drag the two grips to pick just a part (a mouse can also drag across it). Tap it again for the plug-in icon
 *  2. Pick plugins (or a one-tap "recipe"), tweak, and hear a looping LIVE PREVIEW over the beat
 *  3. Apply → the effect is baked into just that part of the clip (undo any time)
 *  4. Auto: Voxloop listens to the vocal + beat and only adds what is actually needed
 *
 * Needs: fxrack-dsp.js (VLFx), fxbrain.js (VLBrain, optional), daw.js (VLDAW bridge).
 */
(function () {
    "use strict";
    const Fx = window.VLFx;
    if (!Fx) { console.warn("[FX Rack] fxrack-dsp.js is missing"); return; }

    const $ = (s, r) => (r || document).querySelector(s);
    const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const fmtT = (s) => { const m = Math.floor(s / 60); return m + ":" + (s - m * 60).toFixed(1).padStart(4, "0"); };
    const NOTE = Fx.NOTE_NAMES;
    const noteName = (m) => NOTE[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
    const clone = (o) => JSON.parse(JSON.stringify(o));

    const st = {
        sel: null,               // { laneId, clipId, start, end }  start/end in CLIP seconds
        chain: [],
        easy: true,
        tab: "chain",
        beatOn: true,
        ab: "fx",
        open: false,
        rev: 0,
        token: 0, running: false, again: false, timer: null,
        cache: [], out: null, dry: null, outSr: 44100,
        pv: null,                // live preview voice
        pitch: null, snap: "scale",
        beatInfo: null, beatFor: null,
        heard: null,             // findings from "Auto this"
        plan: null, planStyle: "polished", intensity: "normal", flavors: { doubs: false, tails: false, crowd: false, voice: false, orbit: false, ride: false, resonance: false, harmony: false },
        busyMsg: ""
    };
    try { const v = localStorage.getItem("vl-rack-easy"); if (v != null) st.easy = v === "1"; } catch (e) { /* ignore */ }

    let panel = null, D = null;

    // ------------------------------------------------------------------ bridge to daw.js
    const lanes = () => (D && D.lanes) || [];
    const beat = () => (D && D.beat) || { buffer: null };
    const api = () => (D && D.api) || {};
    const status = (m) => { if (api().status) api().status(m); const el = $("#fx-status"); if (el) el.textContent = m; };
    function findClip(sel) {
        sel = sel || st.sel; if (!sel) return null;
        for (const l of lanes()) { if (l.id !== sel.laneId) continue; const c = l.clips.find((x) => x.id === sel.clipId); if (c) return { lane: l, clip: c }; }
        return null;
    }
    function segAudio(clip, a, b) {
        const buf = clip.buffer, sr = buf.sampleRate;
        const s0 = clamp(Math.round(a * sr), 0, buf.length), s1 = clamp(Math.round(b * sr), s0 + 1, buf.length);
        const ch = []; for (let c = 0; c < buf.numberOfChannels; c++) ch.push(Float32Array.from(buf.getChannelData(c).subarray(s0, s1)));
        return { channels: ch, sr, s0, s1 };
    }
    function env() { const b = st.beatInfo; return { bpm: b && b.bpm, key: b && b.key ? { rootPc: b.key.rootPc, scale: b.key.scale, refCents: b.key.refCents || 0, alsoAllow: b.key.alsoAllow } : null }; }
    async function ensureBeatInfo() {
        const b = beat().buffer;
        if (!b || !window.VLBrain) return null;
        if (st.beatFor === b && st.beatInfo) return st.beatInfo;
        st.beatFor = b;
        try { st.beatInfo = await window.VLBrain.analyzeBeat(b); } catch (e) { st.beatInfo = null; }
        updateHeader();
        return st.beatInfo;
    }

    // ------------------------------------------------------------------ panel markup
    function buildPanel() {
        const layout = $(".studio-layout");
        if (!layout || $("#fx-rack")) return;
        panel = document.createElement("section");
        panel.id = "fx-rack"; panel.className = "fx-rack hidden";
        panel.innerHTML =
            '<div class="fx-head">' +
            '  <div class="fx-sel" id="fx-sel-info"></div>' +
            '  <div class="fx-head-btns">' +
            '    <div class="fx-seg" role="group" aria-label="Easy or Pro"><button type="button" data-mode="easy">Easy</button><button type="button" data-mode="pro">Pro</button></div>' +
            '    <button type="button" class="fx-x" id="fx-close" aria-label="Close FX rack">' + VLI("close", 16) + '</button>' +
            '  </div>' +
            '</div>' +
            '<div class="fx-tabs" role="tablist">' +
            '  <button type="button" data-tab="chain" role="tab">Effects</button>' +
            '  <button type="button" data-tab="pitch" role="tab">Pitch editor</button>' +
            '  <button type="button" data-tab="auto" role="tab">' + VLI("sparkle", 14) + ' Auto</button>' +
            '</div>' +
            '<div class="fx-pvbar" id="fx-pvbar">' +
            '  <button type="button" class="fx-btn fx-play" id="fx-play">' + VLI("play", 15) + ' Preview</button>' +
            '  <div class="fx-seg fx-ab" role="group" aria-label="Compare"><button type="button" data-ab="dry">Original</button><button type="button" data-ab="fx">With effects</button></div>' +
            '  <label class="fx-chk"><input type="checkbox" id="fx-beat" checked> Beat</label>' +
            '  <span class="fx-busy" id="fx-busy" hidden>working…</span>' +
            '  <span class="fx-status" id="fx-status"></span>' +
            '</div>' +
            '<div class="fx-body" id="fx-body"></div>' +
            '<div class="fx-foot" id="fx-foot">' +
            '  <button type="button" class="fx-btn fx-apply" id="fx-apply">' + VLI("check", 15) + ' <span class="btn-label">Apply to selection</span></button>' +
            '  <button type="button" class="fx-btn" id="fx-undo" title="Undo last" aria-label="Undo last">' + VLI("undo", 15) + ' <span class="btn-label">Undo last</span></button>' +
            '  <button type="button" class="fx-btn fx-ghost" id="fx-revert" title="Back to the original clip" aria-label="Back to the original clip">' + VLI("rewind", 15) + ' <span class="btn-label">Back to original clip</span></button>' +
            '</div>';
        const transport = $(".studio-transport", layout);
        layout.insertBefore(panel, transport || null);

        $("#fx-close", panel).addEventListener("click", closeRack);
        $$(".fx-seg [data-mode]", panel).forEach((b) => b.addEventListener("click", () => { st.easy = b.dataset.mode === "easy"; try { localStorage.setItem("vl-rack-easy", st.easy ? "1" : "0"); } catch (e) { /* ignore */ } renderAll(); }));
        $$(".fx-tabs [data-tab]", panel).forEach((b) => b.addEventListener("click", () => { st.tab = b.dataset.tab; renderAll(); }));
        $$("[data-ab]", panel).forEach((b) => b.addEventListener("click", () => { st.ab = b.dataset.ab; markAB(); if (st.pv) restartPreview(); }));
        $("#fx-beat", panel).addEventListener("change", (e) => { st.beatOn = e.target.checked; if (st.pv) restartPreview(); });
        $("#fx-play", panel).addEventListener("click", togglePreview);
        $("#fx-apply", panel).addEventListener("click", applyDraft);
        $("#fx-undo", panel).addEventListener("click", undoLast);
        $("#fx-revert", panel).addEventListener("click", revertClip);
    }

    function injectToolbar() {
        const box = $(".studio-toolbar-actions");
        if (!box || $("#fx-open-btn")) return;
        const b1 = document.createElement("button");
        b1.type = "button"; b1.id = "fx-open-btn"; b1.className = "secondary-button studio-tool-btn"; b1.innerHTML = VLI("rack", 18) + '<span class="btn-label">FX Rack</span>'; b1.setAttribute("aria-label", "FX Rack");
        b1.title = "Pick a part of a vocal, add plugins, and hear it live before you commit";
        const b2 = document.createElement("button");
        b2.type = "button"; b2.id = "fx-auto-btn"; b2.className = "secondary-button studio-tool-btn fx-auto-btn"; b2.innerHTML = VLI("sparkle", 18) + '<span class="btn-label">Auto-produce</span>'; b2.setAttribute("aria-label", "Auto-produce");
        b2.title = "Voxloop listens to your vocals and beat and only adds what's needed";
        box.insertBefore(b2, box.firstChild); box.insertBefore(b1, box.firstChild);
        b1.addEventListener("click", () => { if (st.open && st.tab !== "auto") closeRack(); else openRack("chain"); });
        b2.addEventListener("click", () => { openRack("auto"); });
    }

    function openRack(tab) {
        if (!panel) return;
        st.open = true; if (tab) st.tab = tab;
        if (!st.sel && tab !== "auto") autoPickSelection();
        panel.classList.remove("hidden");
        renderAll();
        ensureBeatInfo();
        panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function closeRack() { stopPreview(); st.open = false; panel.classList.add("hidden"); afterRender(); }

    function autoPickSelection() {
        const ls = lanes();
        const lane = ls.find((l) => l.armed && l.clips.length) || ls.find((l) => l.clips.length);
        if (lane) { const c = lane.clips[lane.clips.length - 1]; select({ laneId: lane.id, clipId: c.id, start: 0, end: c.duration }); }
    }

    // ------------------------------------------------------------------ selecting part of a clip
    // The finger and mouse gestures on a clip (tap, tap again, press and hold to move, the two edge handles) live in
    // clipgesture.js. This file only keeps what is picked (st.sel) and paints it.
    function bindSelection() { /* gestures: js/clipgesture.js */ }
    // The highlighted part of a clip, with a grip at each end so the part can be changed with a finger (the grips are
    // handled by clipgesture.js; their touch area is 44 px wide, or less when the part is narrow).
    function paintSel(el, a, b, dur) {
        let o = $(".fx-sel-box", el);
        if (!o) {
            o = document.createElement("div"); o.className = "fx-sel-box";
            o.innerHTML = '<i class="fx-handle" data-edge="a" aria-hidden="true"></i><i class="fx-handle" data-edge="b" aria-hidden="true"></i>';
            el.appendChild(o);
        }
        o.style.left = (a / dur * 100) + "%"; o.style.width = ((b - a) / dur * 100) + "%";
    }
    function select(sel) {
        const changed = !st.sel || st.sel.clipId !== sel.clipId || Math.abs(st.sel.start - sel.start) > 1e-3 || Math.abs(st.sel.end - sel.end) > 1e-3;
        st.sel = sel;
        if (changed) { st.cache = []; st.out = null; st.pitch = null; st.heard = null; st.chain.forEach((p) => { if (p.type === "pitchedit") p.params.moves = {}; }); }
        // Selecting only highlights the part, so it can be copied, cut, split or deleted with the timeline in view.
        // The Effects panel opens from the edit bar (or when a plugin is asked for).
        if (!st.open && sel.openPanel) { st.open = true; panel.classList.remove("hidden"); if (st.tab === "auto") st.tab = "chain"; }
        afterRender();
        renderAll();
        ensureBeatInfo();
        if (st.pv) schedule(); 
    }
    function afterRender() {
        $$(".studio-clip .fx-sel-box").forEach((n) => n.remove());
        $$(".studio-clip .fx-badge").forEach((n) => n.remove());
        $$(".fx-plug").forEach((n) => n.remove());           // the plug-in icon belongs to the pick that was just changed
        lanes().forEach((l) => l.clips.forEach((c) => {
            const el = $('.studio-clip[data-clip-id="' + c.id + '"]');
            if (!el) return;
            if (c.fxLog && c.fxLog.length) { const b = document.createElement("span"); b.className = "fx-badge"; b.textContent = "fx " + c.fxLog.length; b.title = c.fxLog.map((z) => z.text).join("\n"); el.appendChild(b); }
            if (st.sel && st.sel.clipId === c.id) paintSel(el, st.sel.start, st.sel.end, c.duration);
        }));
    }

    // ------------------------------------------------------------------ rendering the UI
    function renderAll() {
        if (!panel) return;
        $$(".fx-seg [data-mode]", panel).forEach((b) => b.classList.toggle("is-on", (b.dataset.mode === "easy") === st.easy));
        $$(".fx-tabs [data-tab]", panel).forEach((b) => b.classList.toggle("is-on", b.dataset.tab === st.tab));
        panel.classList.toggle("fx-easy", st.easy);
        markAB(); updateHeader();
        const showPv = st.tab !== "auto";
        $("#fx-pvbar").hidden = !showPv; $("#fx-foot").hidden = !showPv;
        if (st.tab === "chain") renderChain();
        else if (st.tab === "pitch") renderPitch();
        else renderAuto();
    }
    function markAB() { $$("[data-ab]", panel).forEach((b) => b.classList.toggle("is-on", b.dataset.ab === st.ab)); const bt = $("#fx-beat", panel); if (bt) bt.checked = st.beatOn; }
    function updateHeader() {
        const el = $("#fx-sel-info"); if (!el) return;
        const f = findClip();
        let beatTxt = "";
        if (st.beatInfo) beatTxt = '<span class="fx-chip">' + (st.beatInfo.bpm ? Math.round(st.beatInfo.bpm) + " BPM" : "BPM ?") + (st.beatInfo.key ? " · " + esc(st.beatInfo.key.label) : "") + "</span>";
        el.innerHTML = f && st.sel
            ? '<strong>' + esc(f.lane.name) + '</strong> · ' + esc(f.clip.name) + ' <span class="fx-range">' + fmtT(f.clip.start + st.sel.start) + ' → ' + fmtT(f.clip.start + st.sel.end) + ' (' + (st.sel.end - st.sel.start).toFixed(1) + ' s)</span> ' + beatTxt
            : '<span class="fx-hint">Tap a vocal clip to pick it, then drag its two grips to pick just a part.</span> ' + beatTxt;
    }

    function fmtVal(q, v) {
        const dec = (String(q.step).split(".")[1] || "").length;
        return Number(v).toFixed(dec) + (q.unit || "");
    }
    function chainItem(type, preset) { return { type, params: Fx.withPreset(type, preset || "Default"), bypass: false, reason: "" }; }

    const RECIPES = [
        ["Fix the notes (auto-tune style)", () => [chainItem("tune")], "Select the part with off notes. Lower 'speed' = more robotic."],
        ["Hand-fix notes (blob editor)", () => [chainItem("pitchedit")], "Open the Pitch editor tab and drag a note blob up or down."],
        ["Radio-ready lead", () => { const e = chainItem("eq", "Clean-up"), c = chainItem("comp", "Gentle level"), d = chainItem("deess", "Gentle"), r = chainItem("reverb", "Vocal plate"); return [d, e, c, r]; }, "A safe all-round chain: clean-up, de-ess, level, a little space."],
        ["Chorus doubs (wide doubled vocal)", () => [chainItem("doubler"), chainItem("imager", "Doubled lead width")], "Select a chorus line. Makes it sound doubled and wide."],
        ["Rich hall reverb", () => [chainItem("reverb", "Rich hall")], "Long hall with the lows and harsh highs of the reverb trimmed."],
        ["Slow stereo movement (headphones)", () => [chainItem("orbit")], "Listen on headphones. The voice drifts slowly around you."],
        ["Crowd response", () => [chainItem("crowd")], "Select a short phrase to be 'sung back' by a crowd."],
        ["Voice change chop", () => [chainItem("voice")], "Select a short chopped bit. Change 'Style' for chipmunk / deep."],
        ["Tail-end echo spice", () => [chainItem("delay", "Tail-end throw")], "Select just the last word. The echo only comes in near the end."]
    ];

    function renderChain() {
        const body = $("#fx-body");
        const cats = {}; Fx.ORDER.forEach((id) => { const p = Fx.P[id]; (cats[p.cat] = cats[p.cat] || []).push(p); });
        let addOpts = '<option value="">+ Add a plugin…</option>';
        Object.keys(cats).forEach((c) => { addOpts += '<optgroup label="' + esc(c) + '">' + cats[c].map((p) => '<option value="' + p.id + '">' + esc(p.name) + (st.easy ? "" : " — " + esc(p.likeA)) + "</option>").join("") + "</optgroup>"; });
        let recOpts = '<option value="">Quick start…</option>' + RECIPES.map((r, i) => '<option value="' + i + '">' + esc(r[0]) + "</option>").join("");

        let html = '<div class="fx-addrow"><select id="fx-recipe" aria-label="Quick start">' + recOpts + '</select><select id="fx-add" aria-label="Add plugin">' + addOpts + "</select>" +
            '<button type="button" class="fx-btn fx-ghost" id="fx-whole" title="Select the whole clip" aria-label="Select the whole clip">' + VLI("wave", 15) + ' <span class="btn-label">Select whole clip</span></button></div>';
        html += '<div id="fx-recipe-tip" class="fx-tip" hidden></div>';
        if (st.heard) html += '<div class="fx-heard"><strong>What I heard</strong><ul>' + st.heard.map((f) => '<li class="' + (f.ok ? "ok" : "warn") + '">' + esc(f.text) + "</li>").join("") + "</ul></div>";
        if (!st.chain.length) html += '<div class="fx-empty">No plugins yet. Pick a <b>Quick start</b>, add a plugin, or press <b>Auto</b> and let Voxloop decide what this part needs.</div>';
        html += '<div class="fx-chain" id="fx-chain">';
        st.chain.forEach((pl, i) => { html += cardHtml(pl, i); });
        html += "</div>";
        html += '<div class="fx-autoone"><button type="button" class="fx-btn fx-auto" id="fx-auto-one">' + VLI("sparkle", 15) + ' Auto: what does this part need?</button></div>';
        body.innerHTML = html;

        $("#fx-add").addEventListener("change", (e) => { if (e.target.value) addPlugin(e.target.value); });
        $("#fx-recipe").addEventListener("change", (e) => {
            if (e.target.value === "") return;
            const r = RECIPES[+e.target.value];
            st.chain = r[1](); st.cache = [];
            if (st.chain.some((p) => p.type === "pitchedit")) st.tab = "pitch";
            renderAll();
            const tip = $("#fx-recipe-tip"); if (tip) { tip.hidden = false; tip.textContent = "Tip: " + r[2]; }
            schedule();
        });
        $("#fx-whole").addEventListener("click", () => { const f = findClip(); if (f) select({ laneId: f.lane.id, clipId: f.clip.id, start: 0, end: f.clip.duration }); });
        $("#fx-auto-one").addEventListener("click", autoThis);
        bindCards(body);
    }

    function cardHtml(pl, i) {
        const def = Fx.P[pl.type];
        const keys = st.easy ? def.easy : def.params.map((q) => q.k);
        let rows = "";
        keys.forEach((k) => {
            const q = def.params.find((x) => x.k === k); if (!q) return;
            const label = st.easy && q.easyLabel ? q.easyLabel : q.label;
            const v = pl.params[k];
            if (q.type === "select") {
                rows += '<label class="fx-p"><span>' + esc(label) + '</span><select data-i="' + i + '" data-k="' + k + '">' + q.options.map((o) => '<option' + (String(o) === String(v) ? " selected" : "") + ">" + esc(o) + "</option>").join("") + "</select></label>";
            } else {
                const pos = q.invert ? q.min + q.max - v : v;
                rows += '<label class="fx-p"><span>' + esc(label) + '</span><input type="range" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" value="' + pos + '" data-i="' + i + '" data-k="' + k + '"><output>' + fmtVal(q, v) + "</output></label>";
            }
        });
        const presets = Object.keys(def.presets || {});
        return '<div class="fx-card' + (pl.bypass ? " is-bypassed" : "") + '" data-i="' + i + '">' +
            '<div class="fx-card-h"><button type="button" class="fx-pow" data-act="bypass" aria-label="Turn on or off" title="On / off">' + VLI("power", 14) + "</button>" +
            '<div class="fx-card-t"><strong>' + VLI(def.icon, 16) + " " + esc(def.name) + "</strong>" + (st.easy ? "" : '<small>' + esc(def.likeA) + "</small>") + "</div>" +
            '<select class="fx-preset" data-act="preset" aria-label="Preset"><option value="">Preset…</option>' + presets.map((p) => "<option>" + esc(p) + "</option>").join("") + "</select>" +
            '<div class="fx-card-b"><button type="button" data-act="autoplugin" class="fx-aplug" title="Auto: set this plugin from the audio" aria-label="Auto for this plugin">Auto</button><button type="button" data-act="up" title="Move earlier" aria-label="Move earlier">' + VLI("up", 14) + '</button><button type="button" data-act="down" title="Move later" aria-label="Move later">' + VLI("down", 14) + '</button><button type="button" data-act="del" title="Remove" aria-label="Remove">' + VLI("close", 14) + '</button></div></div>' +
            (st.easy ? '<p class="fx-blurb">' + esc(def.blurb) + "</p>" : "") +
            (pl.reason ? '<p class="fx-why">Why: ' + esc(pl.reason) + "</p>" : "") +
            '<div class="fx-params">' + rows + "</div></div>";
    }

    function bindCards(root) {
        $$("#fx-chain .fx-card", root).forEach((card) => {
            const i = +card.dataset.i;
            card.addEventListener("click", (e) => {
                const act = e.target.dataset && e.target.dataset.act; if (!act) return;
                if (act === "bypass") { st.chain[i].bypass = !st.chain[i].bypass; st.cache = []; renderChain(); schedule(); }
                else if (act === "del") { st.chain.splice(i, 1); st.cache = []; renderChain(); schedule(); }
                else if (act === "autoplugin") { autoPlugin(i); }
                else if (act === "up" && i > 0) { [st.chain[i - 1], st.chain[i]] = [st.chain[i], st.chain[i - 1]]; st.cache = []; renderChain(); schedule(); }
                else if (act === "down" && i < st.chain.length - 1) { [st.chain[i + 1], st.chain[i]] = [st.chain[i], st.chain[i + 1]]; st.cache = []; renderChain(); schedule(); }
            });
            const pre = $('[data-act="preset"]', card);
            pre.addEventListener("change", () => {
                if (!pre.value) return;
                const pl = st.chain[i], keepMoves = pl.params.moves;
                pl.params = Fx.withPreset(pl.type, pre.value); if (keepMoves) pl.params.moves = keepMoves; pl.reason = "";
                renderChain(); schedule();
            });
            $$("[data-k]", card).forEach((inp) => {
                const k = inp.dataset.k, pl = st.chain[i], def = Fx.P[pl.type], q = def.params.find((x) => x.k === k);
                inp.addEventListener("input", () => {
                    let v = inp.type === "range" ? +inp.value : inp.value;
                    if (q.type === "range") { if (q.invert) v = q.min + q.max - v; inp.parentNode.querySelector("output").textContent = fmtVal(q, v); }
                    pl.params[k] = v; pl.reason = "";
                    if (pl.type === "comp") { if (k === "amount") pl.params._easy = 1; else delete pl.params._easy; }
                    schedule();
                });
            });
        });
    }

    function addPlugin(id) {
        const it = chainItem(id);
        if (id === "pitchedit" || id === "tune") st.chain.unshift(it); else st.chain.push(it);
        if (id === "pitchedit") { const j = st.chain.indexOf(it); if (j > 0) { st.chain.splice(j, 1); st.chain.unshift(it); } }
        st.cache = [];
        if (id === "pitchedit") st.tab = "pitch";
        renderAll(); schedule();
    }

    // ------------------------------------------------------------------ render the draft (what you hear in preview)
    function setBusy(on, msg) { const b = $("#fx-busy"); if (b) { b.hidden = !on; if (msg) b.textContent = msg; } }
    function schedule() {
        if (!st.sel || !findClip()) return;
        clearTimeout(st.timer);
        st.timer = setTimeout(runDraft, 140);
    }
    async function runDraft() {
        const f = findClip(); if (!f) return;
        if (st.running) { st.again = true; return; }
        st.running = true; setBusy(true, "working…");
        try {
            do {
                st.again = false;
                const seg = segAudio(f.clip, st.sel.start, st.sel.end);
                const key0 = f.clip.id + ":" + st.rev + ":" + seg.s0 + ":" + seg.s1;
                const r = await Fx.runChain(seg.channels, seg.sr, st.chain, env(), st.cache, key0);
                st.out = r.channels; st.dry = seg.channels; st.outSr = seg.sr;
                if (!st.again) { if (st.pv) restartPreview(); }
            } while (st.again);
        } catch (e) { console.warn("[FX Rack] render failed", e); status("Effect failed: " + (e.message || e).toString().split("\n")[0]); }
        st.running = false; setBusy(false);
    }

    // ------------------------------------------------------------------ live preview (loops the selection over the beat)
    function previewBuffers() {
        const ctx = api().ensureCtx(), sr = st.outSr;
        const wet = st.ab === "fx" ? st.out : st.dry;
        const len = Math.max(st.out[0].length, st.dry[0].length);
        const nch = Math.max(wet.length, 1);
        const vb = ctx.createBuffer(nch, len, sr);
        for (let c = 0; c < nch; c++) { const src = wet[Math.min(c, wet.length - 1)]; const d = new Float32Array(len); d.set(src.subarray(0, Math.min(src.length, len))); vb.copyToChannel(d, c); }
        let bb = null;
        const B = beat();
        if (st.beatOn && B.buffer) {
            const f = findClip(), t0 = f.clip.start + st.sel.start, bsr = B.buffer.sampleRate;
            const n = Math.round(len / sr * bsr);
            bb = ctx.createBuffer(B.buffer.numberOfChannels, n, bsr);
            const a = Math.round(t0 * bsr);
            for (let c = 0; c < B.buffer.numberOfChannels; c++) { const d = new Float32Array(n), s = B.buffer.getChannelData(c); for (let i = 0; i < n && a + i < s.length; i++) d[i] = s[a + i]; bb.copyToChannel(d, c); }
        }
        return { ctx, vb, bb, L: len / sr };
    }
    function startPreview(pos) {
        if (!st.out) return;
        stopVoice();
        if (api().pause) api().pause();
        const { ctx, vb, bb, L } = previewBuffers();
        const t0 = ctx.currentTime + 0.03, off = (pos || 0) % L;
        const v = ctx.createBufferSource(); v.buffer = vb; v.loop = true; v.loopEnd = L;
        const vg = ctx.createGain(); vg.gain.value = 1; v.connect(vg); vg.connect(ctx.destination); v.start(t0, off);
        const nodes = [v];
        if (bb) { const b = ctx.createBufferSource(); b.buffer = bb; b.loop = true; b.loopEnd = L; const bg = ctx.createGain(); bg.gain.value = 0.85; b.connect(bg); bg.connect(ctx.destination); b.start(t0, off); nodes.push(b); }
        st.pv = { ctx, nodes, t0, off, L };
        $("#fx-play").innerHTML = VLI("stop", 15) + " Stop preview"; $("#fx-play").classList.add("is-on");
    }
    function stopVoice() { if (st.pv) { st.pv.nodes.forEach((n) => { try { n.stop(); } catch (e) { /* ignore */ } }); st.pv = null; } }
    function stopPreview() { stopVoice(); const p = $("#fx-play"); if (p) { p.innerHTML = VLI("play", 15) + " Preview"; p.classList.remove("is-on"); } }
    function restartPreview() {
        if (!st.pv || !st.out) return;
        const pos = ((st.pv.ctx.currentTime - st.pv.t0) + st.pv.off) % st.pv.L;
        const keepL = st.pv.L;
        startPreview(Math.min(pos, keepL));
    }
    async function togglePreview() {
        if (st.pv) { stopPreview(); return; }
        if (!st.sel || !findClip()) { status("Select part of a vocal clip first"); return; }
        if (!st.out) { clearTimeout(st.timer); await runDraft(); }
        if (st.out) startPreview(0);
    }

    // ------------------------------------------------------------------ bake into the clip
    // Every effect step keeps the audio from before it (so "Undo last" works), which is a full copy of the clip each time. A 3-minute
    // stereo vocal is about 60 MB a copy, so ten of them is more than a phone can hold. Keep as many as fit in a memory budget
    // (never fewer than the latest one); "Remove all effects" still goes back to the original whatever happens here (v2.25.5).
    function historyBudgetBytes() {
        const gb = typeof navigator !== "undefined" && navigator.deviceMemory;       // Chrome reports 0.25 to 8; other browsers do not report it
        return (gb && gb <= 4 ? 150 : 400) * 1048576;
    }
    function trimHistory(clip) {
        const h = clip.fxHistory, keep = clip.original && clip.original.buffer, bytes = (e) => (e.buffer === keep ? 0 : e.buffer.length * e.buffer.numberOfChannels * 4);
        let total = h.reduce((a, e) => a + bytes(e), 0);
        const budget = historyBudgetBytes();
        while (h.length > 1 && total > budget) total -= bytes(h.shift());
    }
    function bake(clip, s0, segLen, out, sr, text, meta) {
        if (window.VLDry) window.VLDry.remember(clip, text);
        const ctx = api().ensureCtx(), buf = clip.buffer;
        const n0 = buf.length, nch = Math.max(buf.numberOfChannels, out.length), outLen = out[0].length, newLen = Math.max(n0, s0 + outLen);
        // v2.25.5: write straight into the new buffer (this used to build a second full copy first and then copy it over).
        const nb = ctx.createBuffer(nch, newLen, sr);
        for (let c = 0; c < nch; c++) nb.getChannelData(c).set(buf.getChannelData(Math.min(c, buf.numberOfChannels - 1)));
        // v2.46.1: 6 ms is right to avoid a click, but it switched the doubles / shimmer / echo layers on and off within 6 ms at the edges of a section, which a
        // listener hears as "it is doubled". Those layers fade in and out over up to 0.45 s (never more than a third of the section).
        const fade = meta && meta.fadeSec ? Math.max(2, Math.min(Math.round(meta.fadeSec * sr), Math.floor(segLen / 3))) : Math.max(2, Math.round(0.006 * sr));
        for (let c = 0; c < nch; c++) Fx.util.mixInto(nb.getChannelData(c), out[Math.min(c, out.length - 1)], s0, segLen, outLen, n0, fade);
        clip.fxHistory = clip.fxHistory || [];
        if (!clip.original) clip.original = { buffer: buf, duration: clip.duration };
        clip.fxHistory.push({ buffer: buf, duration: clip.duration, log: (clip.fxLog || []).length });
        if (clip.fxHistory.length > 10) clip.fxHistory.shift();
        trimHistory(clip);
        clip.buffer = nb; clip.duration = newLen / sr;
        clip.fxLog = (clip.fxLog || []).concat([Object.assign({ text }, meta || {})]);
        st.rev++; st.cache = [];
    }
    function refreshDaw() { const a = api(); if (a.renderLanes) a.renderLanes(); if (a.updateTotals) a.updateTotals(); if (a.refreshRoles) a.refreshRoles(); }
    const chainText = (chain, a, b) => chain.filter((p) => !p.bypass).map((p) => Fx.P[p.type].name).join(" + ") + " @ " + fmtT(a) + "–" + fmtT(b);

    async function applyDraft() {
        const f = findClip();
        if (!f || !st.sel) { status("Select part of a vocal clip first"); return; }
        if (!st.chain.filter((p) => !p.bypass).length) { status("Add at least one plugin first"); return; }
        stopPreview();
        setBusy(true, "applying…");
        try {
            clearTimeout(st.timer);
            while (st.running) await new Promise((r) => setTimeout(r, 30));
            if (window.VLDry) window.VLDry.strip(f.clip);
            const seg = segAudio(f.clip, st.sel.start, st.sel.end);
            const r = await Fx.runChain(seg.channels, seg.sr, st.chain, env());
            // a chain that carries the Pitch editor is the person's own note work: mark it, so Autopilot does not tune over it later
            const hand = st.chain.filter((p) => !p.bypass && window.VLAutoPolicy && window.VLAutoPolicy.isHandItem(p)).map((p) => p.type);       // Autopilot's own note drawing (by:"autopilot") is not hand work
            bake(f.clip, seg.s0, seg.s1 - seg.s0, r.channels, seg.sr, chainText(st.chain, f.clip.start + st.sel.start, f.clip.start + st.sel.end), hand.length ? { hand } : null);
            st.chain = []; st.out = null; st.pitch = null; st.heard = null;
            refreshDaw(); afterRender(); renderAll();
            status("Applied. Press Undo last if you don't like it.");
        } catch (e) { console.warn(e); status("Could not apply: " + (e.message || e).toString().split("\n")[0]); }
        setBusy(false);
    }
    function undoLast() {
        const f = findClip(); if (!f || !f.clip.fxHistory || !f.clip.fxHistory.length) { status("Nothing to undo on this clip"); return; }
        stopPreview();
        const h = f.clip.fxHistory.pop();
        f.clip.buffer = h.buffer; f.clip.duration = h.duration; f.clip.fxLog = (f.clip.fxLog || []).slice(0, h.log);
        st.rev++; st.cache = []; st.out = null; st.pitch = null;
        refreshDaw(); afterRender(); renderAll(); status("Undid the last effect");
    }
    function revertClip() {
        const f = findClip(); if (!f || !f.clip.original) { status("This clip has no effects to remove"); return; }
        stopPreview();
        f.clip.buffer = f.clip.original.buffer; f.clip.duration = f.clip.original.duration; f.clip.fxLog = []; f.clip.fxHistory = []; f.clip.apProduced = false; delete f.clip.original;
        if (st.sel) st.sel.end = Math.min(st.sel.end, f.clip.duration);
        st.rev++; st.cache = []; st.out = null; st.pitch = null;
        refreshDaw(); afterRender(); renderAll(); status("Clip is back to how it was recorded");
    }

    // ------------------------------------------------------------------ Auto on the selection
    async function autoThis() {
        const f = findClip(); if (!f || !st.sel) { status("Select part of a vocal clip first"); return; }
        if (!window.VLBrain) { status("fxbrain.js is not loaded"); return; }
        setBusy(true, "listening…");
        try {
            const bi = await ensureBeatInfo();
            const seg = segAudio(f.clip, st.sel.start, st.sel.end);
            const POL = window.VLAutoPolicy;
            const r = await window.VLBrain.analyzeClip(seg.channels, seg.sr, { type: f.lane.type, tuneMode: f.lane.tuneMode, sourceMode: f.lane.sourceMode, role: f.lane.type === "harmony" ? "harmony" : null, style: st.planStyle, beat: bi || {}, voiceOverride: st.voice, beatKeyConfidence: bi && bi.source && (bi.source.key === "Beat Lab" || bi.source.key === "set by you") ? 1 : 0, handPitched: !!(POL && POL.handPitched(f.clip)) });
            if (POL) POL.respectHandWork(r.chain, r.findings, f.clip);            // never a hand tool; no tuning over notes fixed by hand
            st.heard = r.findings; st.chain = POL ? POL.keepHand(st.chain, r.chain) : r.chain; st.cache = [];     // a hand tool already on the chain stays as it is
            st.tab = "chain"; renderAll(); schedule();
            status(r.chain.length ? "Here's what this part needs. Press Preview to hear it." : "This part already sounds good. Nothing needed.");
        } catch (e) { console.warn(e); status("Could not analyse: " + (e.message || e)); }
        setBusy(false);
    }

    // Auto for ONE plugin: listen to the selected audio, take only this plugin's settings from what the brain decides.
    // If the brain would not use this plugin on this audio, it is switched off and the reason is shown.
    async function autoPlugin(i) {
        const pl = st.chain[i], f = findClip();
        if (!pl) return;
        // Autopilot only decides the plugins its policy says it decides (autopolicy.js). A hand tool (the Pitch editor) or an extra that is
        // placed on part of a clip (doubler, delay, crowd...) is left exactly as it is, instead of being switched off with "not needed".
        const POL = window.VLAutoPolicy, pm = POL ? POL.modeOf(pl.type) : "chain", pname = Fx.P[pl.type].name;
        if (POL && POL.isHandItem(pl) && pm === "chain") { status(pname + " holds your own note moves. Autopilot leaves them exactly as you set them."); return; }
        if (pm !== "chain") {
            const e = POL && POL.entry(pl.type);
            status(pm === "extra" ? pname + " is an extra. Auto-produce places it " + (e ? e.where : "where it suits the song") + ". Here you set it by hand."
                                  : pname + " is a hand tool. Autopilot leaves it exactly as you set it.");
            return;
        }
        if (!f || !st.sel) { status("Select part of a vocal clip first, then press Auto on a plugin"); return; }
        if (!window.VLBrain) { status("fxbrain.js is not loaded"); return; }
        setBusy(true, "listening…");
        try {
            const bi = await ensureBeatInfo();
            const seg = segAudio(f.clip, st.sel.start, st.sel.end);
            const r = await window.VLBrain.analyzeClip(seg.channels, seg.sr, { type: f.lane.type, tuneMode: f.lane.tuneMode, sourceMode: f.lane.sourceMode, role: f.lane.type === "harmony" ? "harmony" : null, style: st.planStyle, beat: bi || {}, voiceOverride: st.voice, beatKeyConfidence: bi && bi.source && (bi.source.key === "Beat Lab" || bi.source.key === "set by you") ? 1 : 0, handPitched: !!(POL && POL.handPitched(f.clip)) });
            const hit = r.chain.find((c) => c.type === pl.type);
            const keepMoves = pl.params.moves;
            if (hit) { pl.params = Object.assign({}, hit.params); if (keepMoves && !hit.params.moves) pl.params.moves = keepMoves; if (hit.by) pl.by = hit.by; pl.reason = hit.reason || "Set by Auto from this audio."; pl.bypass = false; status("Auto set " + Fx.P[pl.type].name + " from this audio."); }
            else { pl.bypass = true; pl.reason = "Auto: this audio does not need it, so it is switched off."; status(Fx.P[pl.type].name + " is not needed here, so Auto switched it off."); }
            st.cache = []; renderChain(); schedule();
        } catch (e) { console.warn(e); status("Could not analyse: " + (e.message || e)); }
        setBusy(false);
    }

    // ------------------------------------------------------------------ Pitch editor (blob view)
    let eng = null;
    const tuneEng = () => { if (!eng && typeof window.createTuneEngine === "function") eng = window.createTuneEngine(); return eng; };

    async function ensurePitch() {
        const f = findClip(); if (!f || !st.sel) return null;
        const seg = segAudio(f.clip, st.sel.start, st.sel.end);
        const key = f.clip.id + ":" + st.rev + ":" + seg.s0 + ":" + seg.s1;
        if (st.pitch && st.pitch.key === key) return st.pitch;
        st.pitch = { key, loading: true };
        const k = env().key || { rootPc: 0, scale: "major" };
        const mono = Fx.util.mono(seg.channels);
        const r = await Fx.runTask("analyze", { mono, sr: seg.sr, rootPc: k.rootPc, scale: k.scale });
        if (!st.pitch || st.pitch.key !== key) return null;
        st.pitch = Object.assign({ key, hopSec: r.hop / r.sr, dur: (seg.s1 - seg.s0) / seg.sr }, r);
        return st.pitch;
    }
    function pitchItem(create) {
        let it = st.chain.find((p) => p.type === "pitchedit");
        if (!it && create) { it = chainItem("pitchedit"); st.chain.unshift(it); }
        return it;
    }
    function devPct(P, n) { let s = 0, c = 0; for (let k = n.start; k < n.end && k < P.midi.length; k++) { const m = P.midi[k]; if (!isNaN(m)) { s += Math.abs(m - n.center) * 100; c++; } } return c ? s / c : 0; }

    async function renderPitch() {
        const body = $("#fx-body");
        const f = findClip();
        if (!f || !st.sel) { body.innerHTML = '<div class="fx-empty">Select part of a vocal clip, then come back here to see its notes as blobs.</div>'; return; }
        body.innerHTML = '<div class="fx-empty">Reading the notes…</div>';
        let P;
        try { P = await ensurePitch(); } catch (e) { body.innerHTML = '<div class="fx-empty">Could not read the pitch: ' + esc(e.message || e) + "</div>"; return; }
        if (!P || st.tab !== "pitch") return;
        if (!P.notes || !P.notes.length) { body.innerHTML = '<div class="fx-empty">I couldn\'t find clear sung notes in this selection. Try selecting a held vowel or a longer phrase.</div>'; return; }
        const it = pitchItem(false);
        const moves = (it && it.params.moves) || {}, vf = it ? (it.params.variation == null ? 100 : it.params.variation) / 100 : 1;
        const avg = P.notes.reduce((a, n) => a + devPct(P, n), 0) / P.notes.length;
        body.innerHTML =
            '<div class="fx-pitch-top">' +
            '<span class="fx-chip" title="How much the pitch wobbles inside each note, on average">Pitch variation: ' + (avg * vf).toFixed(2) + '%</span>' +
            '<label class="fx-p fx-p-inline"><span>' + (st.easy ? "Wobble: steady ← → expressive" : "Pitch variation") + '</span><input type="range" id="fx-var" min="0" max="200" step="1" value="' + (it ? it.params.variation : 100) + '"><output id="fx-var-o">' + (it ? it.params.variation : 100) + '%</output></label>' +
            '<div class="fx-seg" id="fx-snap" role="group" aria-label="Snap"><button type="button" data-snap="scale">Snap: key</button><button type="button" data-snap="semitone">Semitone</button><button type="button" data-snap="free">Free</button></div>' +
            '<button type="button" class="fx-btn" id="fx-snapall">Snap all to key</button>' +
            '<button type="button" class="fx-btn fx-ghost" id="fx-resetnotes">Reset notes</button>' +
            "</div>" +
            '<div class="fx-pitch-wrap" id="fx-pitch-wrap"><canvas id="fx-pitch" aria-label="Pitch blobs. Drag a note up or down."></canvas><div class="fx-pitch-tip" id="fx-pitch-tip" hidden></div></div>' +
            '<p class="fx-tip">Drag a blob up or down to move that note. Double-tap a blob to snap it to the key. ' + (env().key ? "Key: " + esc(st.beatInfo.key.label) + "." : "No beat key known yet, so notes snap to the nearest semitone.") + "</p>";
        $$("#fx-snap [data-snap]").forEach((b) => { b.classList.toggle("is-on", b.dataset.snap === st.snap); b.addEventListener("click", () => { st.snap = b.dataset.snap; renderPitch(); }); });
        $("#fx-var").addEventListener("input", (e) => { const p = pitchItem(true); delete p.by; p.params.variation = +e.target.value; $("#fx-var-o").textContent = e.target.value + "%"; drawPitch(P); schedule(); });
        $("#fx-resetnotes").addEventListener("click", () => { const p = pitchItem(false); if (p) { delete p.by; p.params.moves = {}; p.params.variation = 100; } st.cache = []; renderPitch(); schedule(); });
        $("#fx-snapall").addEventListener("click", () => {
            const p = pitchItem(true), E = tuneEng(), k = env().key; delete p.by;
            P.notes.forEach((n) => { const t = snapTarget(n.center, k, E, "scale"); p.params.moves[n.start] = t - n.center; });
            st.cache = []; drawPitch(P); schedule();
        });
        bindPitchCanvas(P);
        drawPitch(P);
        if (!st.out) schedule();
    }

    function snapTarget(m, key, E, mode) {
        if (mode === "free") return m;
        if (mode === "scale" && key && E) { try { const mask = E.scaleMask(key.rootPc, key.scale); return E.nearestNote(m, key.rootPc, mask, false); } catch (e) { /* fall through */ } }
        return Math.round(m);
    }

    const PV = { pxSec: 150, gutter: 40, H: (window.innerWidth <= 720 ? 210 : 300), lo: 0, hi: 0, rowH: 10, blobs: [], drag: null };
    function drawPitch(P) {
        const cv = $("#fx-pitch"); if (!cv) return;
        const wrap = $("#fx-pitch-wrap");
        const it = pitchItem(false), moves = (it && it.params.moves) || {}, vf = it ? (it.params.variation == null ? 100 : it.params.variation) / 100 : 1;
        const W = Math.max(wrap.clientWidth || 600, Math.ceil(P.dur * PV.pxSec) + PV.gutter + 20), H = PV.H;
        const dpr = window.devicePixelRatio || 1;
        cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
        const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        let lo = 1e9, hi = -1e9;
        P.notes.forEach((n) => { const c = n.center + (moves[n.start] || 0); lo = Math.min(lo, c, n.center); hi = Math.max(hi, c, n.center); });
        PV.lo = Math.floor(lo) - 3; PV.hi = Math.ceil(hi) + 3; if (PV.hi - PV.lo < 12) PV.hi = PV.lo + 12;
        PV.rowH = H / (PV.hi - PV.lo);
        const yOf = (m) => H - (m - PV.lo + 0.5) * PV.rowH;
        const key = env().key, E = tuneEng(), mask = key && E ? E.scaleMask(key.rootPc, key.scale) : null;
        const cs = getComputedStyle(document.documentElement);
        const col = (n, d) => (cs.getPropertyValue(n).trim() || d);
        g.fillStyle = col("--surface", "#181521"); g.fillRect(0, 0, W, H);
        for (let m = PV.lo; m <= PV.hi; m++) {
            const pc = ((m % 12) + 12) % 12, black = [1, 3, 6, 8, 10].indexOf(pc) >= 0, inKey = mask ? mask[pc] : !black;
            const y = H - (m - PV.lo + 1) * PV.rowH;
            g.fillStyle = inKey ? "rgba(124,92,252,0.10)" : "rgba(255,255,255,0.015)"; g.fillRect(PV.gutter, y, W, PV.rowH);
            g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect(PV.gutter, y + PV.rowH - 1, W, 1);
            if (pc === 0 || inKey) { g.fillStyle = inKey ? "#c6c2d8" : "#6b6585"; g.font = "10px system-ui"; g.textBaseline = "middle"; g.fillText(noteName(m), 4, y + PV.rowH / 2); }
        }
        PV.blobs = [];
        P.notes.forEach((n) => {
            const mv = (PV.drag && PV.drag.n === n) ? PV.drag.move : (moves[n.start] || 0);
            const x0 = PV.gutter + n.start * P.hopSec * PV.pxSec, w = Math.max(6, (n.end - n.start) * P.hopSec * PV.pxSec);
            const cy = yOf(n.center + mv), h = Math.max(8, PV.rowH * 0.78);
            PV.blobs.push({ n, x: x0, y: cy - h / 2, w, h, mv });
            if (mv) { g.setLineDash([3, 3]); g.strokeStyle = "rgba(255,255,255,0.35)"; g.beginPath(); g.moveTo(x0, yOf(n.center)); g.lineTo(x0 + w, yOf(n.center)); g.stroke(); g.setLineDash([]); }
            const grad = g.createLinearGradient(0, cy - h / 2, 0, cy + h / 2);
            grad.addColorStop(0, mv ? "#a894ff" : "#8a6cff"); grad.addColorStop(1, mv ? "#7c5cfc" : "#5f43e0");
            g.fillStyle = grad; g.strokeStyle = mv ? "#d8ceff" : "rgba(255,255,255,0.25)";
            const r = Math.min(h / 2, 10); g.beginPath();
            if (g.roundRect) g.roundRect(x0, cy - h / 2, w, h, r); else g.rect(x0, cy - h / 2, w, h);
            g.fill(); g.stroke();
            // the real pitch curve inside the blob (with the variation setting applied)
            g.strokeStyle = col("--vocal", "#3fd0b8"); g.lineWidth = 1.6; g.beginPath();
            let pen = false;
            for (let k = n.start; k < n.end && k < P.midi.length; k++) {
                const m = P.midi[k]; if (isNaN(m)) { pen = false; continue; }
                const mm = n.center + mv + (m - n.center) * vf, x = PV.gutter + k * P.hopSec * PV.pxSec, y = yOf(mm);
                if (!pen) { g.moveTo(x, y); pen = true; } else g.lineTo(x, y);
            }
            g.stroke(); g.lineWidth = 1;
        });
    }

    function bindPitchCanvas(P) {
        const cv = $("#fx-pitch"), tip = $("#fx-pitch-tip"), wrap = $("#fx-pitch-wrap");
        if (!cv) return;
        const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
        const hit = (p) => PV.blobs.find((b) => p.x >= b.x - 2 && p.x <= b.x + b.w + 2 && p.y >= b.y - 4 && p.y <= b.y + b.h + 4);
        const E = tuneEng();
        const showTip = (b, e) => {
            const it = pitchItem(false), vf = it ? (it.params.variation == null ? 100 : it.params.variation) / 100 : 1;
            tip.hidden = false;
            tip.textContent = noteName(b.n.center + b.mv) + "  ·  variation: " + (devPct(P, b.n) * vf).toFixed(2) + "%" + (b.mv ? "  ·  moved " + (b.mv > 0 ? "+" : "") + b.mv.toFixed(2) + " st" : "");
            const wr = wrap.getBoundingClientRect();
            tip.style.left = clamp(e.clientX - wr.left + wrap.scrollLeft + 12, 0, 2000) + "px"; tip.style.top = clamp(e.clientY - wr.top - 30, 0, 300) + "px";
        };
        cv.style.touchAction = "pan-x";
        cv.addEventListener("pointerdown", (e) => {
            const p = pos(e), b = hit(p); if (!b) return;
            const it = pitchItem(true);
            PV.drag = { n: b.n, y0: p.y, move0: it.params.moves[b.n.start] || 0, move: it.params.moves[b.n.start] || 0, id: e.pointerId };
            cv.setPointerCapture(e.pointerId); cv.style.touchAction = "none"; e.preventDefault();
        });
        cv.addEventListener("pointermove", (e) => {
            const p = pos(e);
            if (PV.drag && e.pointerId === PV.drag.id) {
                const k = env().key, d = PV.drag;
                let target = d.n.center + d.move0 - (p.y - d.y0) / PV.rowH;
                target = snapTarget(target, k, E, st.snap);
                d.move = target - d.n.center;
                drawPitch(P);
                const b = PV.blobs.find((x) => x.n === d.n); if (b) showTip(b, e);
                return;
            }
            const b = hit(p); cv.style.cursor = b ? "grab" : "default";
            if (b) showTip(b, e); else tip.hidden = true;
        });
        const up = (e) => {
            if (!PV.drag || e.pointerId !== PV.drag.id) return;
            const d = PV.drag; PV.drag = null; cv.style.touchAction = "pan-x";
            const it = pitchItem(true);
            if (Math.abs(d.move - d.move0) > 0.001) delete it.by;                  // you moved a note: this is your work now, Autopilot will not change it
            if (Math.abs(d.move) < 0.001) delete it.params.moves[d.n.start]; else it.params.moves[d.n.start] = d.move;
            st.cache = []; drawPitch(P); schedule();
        };
        cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
        cv.addEventListener("pointerleave", () => { if (!PV.drag) tip.hidden = true; });
        cv.addEventListener("dblclick", (e) => {
            const b = hit(pos(e)); if (!b) return;
            const it = pitchItem(true), t = snapTarget(b.n.center, env().key, E, st.snap === "free" ? "semitone" : st.snap);
            delete it.by;
            const mv = t - b.n.center; if (Math.abs(mv) < 0.001) delete it.params.moves[b.n.start]; else it.params.moves[b.n.start] = mv;
            st.cache = []; drawPitch(P); schedule();
        });
    }

    // ------------------------------------------------------------------ Auto-produce (whole project)
    // What Autopilot does with each plugin, in words (from autopolicy.js). A plugin with no line there shows as "not known yet".
    function policyHtml() {
        const POL = window.VLAutoPolicy;
        if (!POL) return "";
        const label = { chain: "decided for the whole clip", extra: "placed on part of a clip", hand: "your hand tool", unknown: "hand tool (Autopilot does not know it yet)" };
        const rows = POL.describe(Fx.ORDER, (id) => Fx.P[id].name).map((r) =>
            "<li><b>" + esc(r.name) + "</b> <small>" + esc(label[r.mode] || label.unknown) + (r.handGuard ? "; your own moves are never changed" : "") + (r.byDefault ? "; chosen by itself: " + esc(r.byDefault) : "") + "</small><br>" +
            (r.where ? "<span>Where: " + esc(r.where) + ".</span> " : "") + (r.use ? "<span>Used when: " + esc(r.use) + ".</span> " : "") + (r.never ? "<span>Left alone when: " + esc(r.never) + ".</span>" : "") + "</li>").join("");
        return '<details class="fx-flav fx-policy"><summary>What Autopilot does with each plugin</summary><ul class="fx-policy-list">' + rows + "</ul></details>";
    }

    function renderAuto() {
        const body = $("#fx-body");
        const styles = [["natural", "Natural", "Keeps it sounding like you. Gentle tuning, light space."], ["polished", "Polished", "Radio-ready balance. Tight tuning, clean tone."], ["big", "Big", "Thicker, wider, more reverb. Strong tuning."]];
        const fl = [["doubs", "Doubles in the big parts of the song"], ["tails", "Echo on the last word of lines"], ["crowd", "Crowd answering back"], ["voice", "Voice-change spice on the final sound"], ["orbit", "Slow stereo movement (headphones)"], ["ride", "Even out phrase loudness with volume automation (Auto-ride)"], ["resonance", "Shimmer layer: natural double + soft echo + ghost harmony (resonance)"], ["harmony", "Key-locked backing harmonies in the big parts"]];
        let html = '<div class="fx-auto-pane">' +
            '<p class="fx-lead">Voxloop listens to your beat and each vocal, then adds <b>only what is needed</b>. If something already sounds good it is left alone, and you\'ll see why.</p>' +
            '<div class="fx-aware" id="fx-aware"></div>' +
            '<div class="fx-styles" role="radiogroup" aria-label="Style">' + styles.map((s) => '<button type="button" role="radio" aria-checked="' + (st.planStyle === s[0]) + '" class="fx-style' + (st.planStyle === s[0] ? " is-on" : "") + '" data-style="' + s[0] + '"><strong>' + s[1] + "</strong><small>" + s[2] + "</small></button>").join("") + "</div>" +
            '<details class="fx-flav"' + (Object.values(st.flavors).some(Boolean) ? " open" : "") + "><summary>Optional extras (style, not needs)</summary>" +
            fl.map((f) => '<label class="fx-chk"><input type="checkbox" data-flav="' + f[0] + '"' + (st.flavors[f[0]] ? " checked" : "") + "> " + f[1] + "</label>").join("") +
            '<div class="fx-intens"><span>How much:</span><div class="fx-seg" id="fx-intens" role="group" aria-label="How much">' + [["subtle", "Subtle"], ["normal", "Normal"], ["lots", "Lots"]].map((i) => '<button type="button" data-int="' + i[0] + '" class="' + (st.intensity === i[0] ? "is-on" : "") + '">' + i[1] + "</button>").join("") + "</div></div></details>" +
            '<label class="fx-ap-row"><input type="checkbox" id="fx-ap"' + (apOn() ? " checked" : "") + '> <span><b>Autopilot</b>: produce my vocals automatically when I send the mix to Pipeline</span></label>' +
            '<label class="fx-ap-row"><input type="checkbox" id="fx-ap-tune"' + (apPrefs().tune !== false ? " checked" : "") + '> <span><b>Tune in Studio</b>: let Autopilot pitch-correct takes it hears as sung (turn off to tune only in the Pipeline, where you choose how much and which parts)</span></label>' +
            '<label class="fx-ap-row"><input type="checkbox" id="fx-ap-guard"' + (apPrefs().guard !== false ? " checked" : "") + '> <span><b>Tune guard</b>: listen back to each tuned take and ease the tuning off if it made the take sound robotic</span></label>' +
            '<label class="fx-ap-row"><input type="checkbox" id="fx-bk"' + (window.VLDAW && window.VLDAW.backing && window.VLDAW.backing.on ? " checked" : "") + '> <span><b>Backing polish</b>: glue harmonies under the lead (shared compressor and room, ducking) and give adlibs echo throws and a look, when I send the mix to Pipeline</span></label>' +
                        '<div class="fx-intens"><span>Voice:</span><div class="fx-seg" id="fx-voice" role="group" aria-label="Voice type (Auto detects it; tap to correct it)">' + [["auto", "Auto"], ["sung", "Sung"], ["rapped", "Rapped"], ["low", "Low"], ["mid", "Mid"], ["high", "High"]].map((i) => '<button type="button" data-vc="' + i[0] + '" class="' + ((i[0] === "auto" && !st.voice) || (st.voice && (st.voice.delivery === i[0] || st.voice.range === i[0])) ? "is-on" : "") + '">' + i[1] + "</button>").join("") + "</div></div>" +
            policyHtml() +
            '<button type="button" class="fx-btn fx-auto" id="fx-listen">' + VLI("sparkle", 15) + ' Listen & make a plan</button> <span class="fx-busy" id="fx-plan-busy" hidden></span>' +
            '<div id="fx-plan"></div></div>';
        body.innerHTML = html;
        if (window.VLEdit) window.VLEdit.paintAware();
        $$(".fx-style", body).forEach((b) => b.addEventListener("click", () => { st.planStyle = b.dataset.style; renderAuto(); }));
        $$("[data-flav]", body).forEach((c) => c.addEventListener("change", () => { st.flavors[c.dataset.flav] = c.checked; }));
        $$("#fx-intens [data-int]", body).forEach((b) => b.addEventListener("click", () => { st.intensity = b.dataset.int; $$("#fx-intens button", body).forEach((x) => x.classList.toggle("is-on", x === b)); }));
        const apBox = $("#fx-ap"); if (apBox) apBox.addEventListener("change", () => apSet(apBox.checked));
        const apT = $("#fx-ap-tune"); if (apT) apT.addEventListener("change", () => apPref("tune", apT.checked));
        const apG = $("#fx-ap-guard"); if (apG) apG.addEventListener("change", () => apPref("guard", apG.checked));
        const bkBox = $("#fx-bk"); if (bkBox) bkBox.addEventListener("change", () => { if (window.VLDAW && window.VLDAW.backing) window.VLDAW.backing.set(bkBox.checked); });
                $$("#fx-voice [data-vc]", body).forEach((b) => b.addEventListener("click", () => {
            const k = b.dataset.vc, v = Object.assign({}, st.voice || {});
            if (k === "auto") st.voice = null;
            else { if (k === "sung" || k === "rapped") v.delivery = v.delivery === k ? "auto" : k; else v.range = v.range === k ? "auto" : k; st.voice = (v.delivery && v.delivery !== "auto") || (v.range && v.range !== "auto") ? v : null; }
            $$("#fx-voice button", body).forEach((x) => { const c = x.dataset.vc; x.classList.toggle("is-on", c === "auto" ? !st.voice : !!st.voice && (st.voice.delivery === c || st.voice.range === c)); });
        }));
        $("#fx-listen").addEventListener("click", () => makePlan());
        if (st.plan) renderPlan();
    }

    // One progress bar and one Cancel for a piece of heavy work (v2.26.2). `lo`..`hi` is the part of the bar this step fills, so Autopilot's
    // "listen" and "apply" fill one bar between them. The bar only appears when there is a real amount of audio to work through.
    function newJob(title, long) {
        const ctl = typeof AbortController !== "undefined" ? new AbortController() : { signal: { aborted: false, addEventListener() {}, removeEventListener() {} }, abort() { this.signal.aborted = true; } };
        const bar = long && window.VLProgress ? window.VLProgress.start(title, { onCancel: () => ctl.abort() }) : null;
        return { signal: ctl.signal, abort: () => ctl.abort(), lo: 0, hi: 1, set(frac, text) { if (bar) bar.set(frac, text); }, done() { if (bar) bar.done(); } };
    }
    const longSec = () => (window.VL_LONG_SEC != null ? window.VL_LONG_SEC : 20);   // under this much audio there is nothing to wait for, so no bar
    const secondsOf = (list) => list.reduce((t, l) => t + l.clips.reduce((u, c) => u + (c.buffer ? c.buffer.duration : 0), 0), 0);

    // ext: when Autopilot drives, it hands over its job so one bar covers listening AND producing
    async function makePlan(ext) {
        if (!window.VLBrain) { status("fxbrain.js is not loaded"); return; }
        const withClips = lanes().filter((l) => l.clips.some((c) => c.buffer));
        if (!withClips.length) { $("#fx-plan").innerHTML = '<div class="fx-empty">Record or import a vocal first, then I can listen to it.</div>'; return; }
        const busy = $("#fx-plan-busy"); busy.hidden = false; busy.textContent = "Listening to the beat…";
        $("#fx-listen").disabled = true;
        const job = ext || newJob("Listening to the beat…", secondsOf(withClips) > longSec()), lo = job.lo, hi = job.hi;
        let cancelled = false;
        try {
            const plan = await window.VLBrain.planProject(withClips, beat().buffer, {
                style: st.planStyle, flavors: st.flavors, autoFlavors: st.apRun, intensity: st.intensity, voiceOverride: st.voice, signal: job.signal,
                onStep: (s) => { busy.textContent = s.label; job.set(lo + s.frac * (hi - lo), s.label); }
            });
            plan.lanes.forEach((e) => { e.include = true; });
            st.plan = plan; st.beatInfo = plan.beat || st.beatInfo; st.beatFor = beat().buffer;
            updateHeader();
        } catch (e) {
            if (e && e.cancelled) { cancelled = true; st.plan = null; $("#fx-plan").innerHTML = '<div class="fx-empty">Stopped. Nothing was changed.</div>'; status("Stopped. Nothing was changed."); }
            else { console.warn(e); $("#fx-plan").innerHTML = '<div class="fx-empty">Something went wrong while listening: ' + esc(e.message || e) + "</div>"; }
        }
        if (!ext) job.done();
        busy.hidden = true; $("#fx-listen").disabled = false;
        if (cancelled) return { cancelled: true };
        renderPlan();
    }

    // one block of the plan: what will be added (and why), and the extras placed on part of it
    function planBlockHtml(chain, extra, lane, part) {
        const pa = part == null ? "" : ' data-part="' + part + '"';
        let h = "";
        if (chain.length) h += '<div class="fx-doing"><b>I\'ll add:</b> ' + chain.map((c) => '<span class="fx-pill" title="' + esc(c.reason) + '">' + esc(Fx.P[c.type].name) + "</span>").join("") + "</div>" + '<ul class="fx-reasons">' + chain.map((c) => "<li><b>" + esc(Fx.P[c.type].name) + ":</b> " + esc(c.reason) + "</li>").join("") + "</ul>";
        else h += '<div class="fx-doing"><b>Nothing needed</b>: this one already sounds good.</div>';
        if (extra.length) h += '<div class="fx-doing"><b>Extras (tap one to hear it):</b> ' + extra.map((z, zi) => '<button type="button" class="fx-pill alt fx-zone" data-lane="' + lane + '"' + pa + ' data-zone="' + zi + '" title="' + esc(z.chain[0].reason) + '">' + esc(z.label) + " @ " + fmtT(z.start) + "</button>").join("") + "</div>" + '<ul class="fx-reasons">' + extra.map((z) => "<li><b>" + esc(z.label) + ":</b> " + esc(z.chain[0].reason) + "</li>").join("") + "</ul>";
        return h;
    }

    function renderPlan() {
        const host = $("#fx-plan"); if (!host || !st.plan) return;
        const b = st.plan.beat || {};
        let html = (st.plan.vibe ? '<div class="fx-vibe"><b>What I hear in the beat:</b> ' + esc(st.plan.vibe) + "</div>" : "") + '<div class="fx-beatline">' + (beat().buffer ? "Beat: <b>" + (b.bpm ? Math.round(b.bpm) + " BPM" : "tempo unknown") + "</b> · <b>" + (b.key ? esc(b.key.label) : "key unknown") + "</b>" + (b.source && b.source.key ? " (" + esc(b.source.key) + ")" : "") + " · " + ((b.sections || []).length ? (b.sections.length + " big section" + (b.sections.length > 1 ? "s" : "")) : "no big sections found") : "No beat loaded, so I judged the vocals on their own.") + "</div>";
        st.plan.lanes.forEach((e, i) => {
            html += '<div class="fx-lane-plan"><label class="fx-lane-h"><input type="checkbox" data-inc="' + i + '"' + (e.include ? " checked" : "") + '> <strong>' + esc(e.laneName) + "</strong> <small>" + esc(e.clipName) + (e.role === "harmony" ? " · backing harmony" : "") + "</small></label>" +
                (e.vocal ? '<div class="fx-vocalline">I hear: ' + esc(e.vocal) + "</div>" : "") +
                (e.role === "harmony" && e.levelRel != null ? '<div class="fx-vocalline"><b>Harmony level:</b> ' + Math.abs(e.levelRel) + " dB under the lead. " + esc(e.levelWhy || "") + (e.stereo === "pair" ? " Placed as a left and right pair." : typeof e.stereo === "number" ? " Placed " + Math.abs(e.stereo) + "% " + (e.stereo < 0 ? "left" : "right") + "." : "") + "</div>" : "") +
                '<ul class="fx-find">' + e.findings.map((f) => '<li class="' + (f.ok ? "ok" : "warn") + '">' + esc(f.text) + "</li>").join("") + "</ul>";
            if (e.parts && e.parts.length) {
                e.parts.forEach((p, pi) => {
                    html += '<div class="fx-part fx-part-' + esc(p.kind) + '"><div class="fx-part-h"><b>' + esc(p.label) + "</b> <small>" + fmtT(p.start) + "–" + fmtT(p.end) + "</small></div>" +
                        '<ul class="fx-find">' + p.findings.map((f) => '<li class="' + (f.ok ? "ok" : "warn") + '">' + esc(f.text) + "</li>").join("") + "</ul>" + planBlockHtml(p.chain, p.extra, i, pi) +
                        '<button type="button" class="fx-btn fx-ghost" data-open="' + i + '" data-part="' + pi + '">Open this part in the rack to preview</button></div>';
                });
            } else {
                html += planBlockHtml(e.chain, e.extra, i, null);
                if (e.skippedResonance) html += '<div class="fx-doing"><b>Resonance skipped:</b> ' + esc(e.skippedResonance.replace(/^Resonance left off: /, "")) + "</div>";
                if (e.harmonyCovered) html += '<div class="fx-doing"><b>Generated harmony skipped</b> where you recorded a harmony yourself.</div>';
                if (e.skippedHarmony) html += '<div class="fx-doing"><b>Harmony skipped:</b> it needs a known key and a sung (not rapped) vocal.</div>';
                if (e.skippedCrowd) html += '<div class="fx-doing"><b>Crowd skipped:</b> it rarely suits this style. Choose "Lots" if you want it anyway.</div>';
                html += '<button type="button" class="fx-btn fx-ghost" data-open="' + i + '">Open in rack to preview</button>';
            }
            html += "</div>";
        });
        html += '<div class="fx-plan-foot"><button type="button" class="fx-btn fx-apply" id="fx-plan-apply">Apply to checked vocals</button><span class="fx-hint">You can undo each clip afterwards.</span></div>';
        host.innerHTML = html;
        $$("[data-inc]", host).forEach((c) => c.addEventListener("change", () => { st.plan.lanes[+c.dataset.inc].include = c.checked; }));
        const blockOf = (e, part) => (part == null || !e.parts ? e : e.parts[part]);
        $$("[data-open]", host).forEach((b2) => b2.addEventListener("click", () => {
            const e = st.plan.lanes[+b2.dataset.open], blk = blockOf(e, b2.dataset.part == null ? null : +b2.dataset.part), f = findClip({ laneId: e.laneId, clipId: e.clipId });
            if (!f) return;
            // select first (a new selection clears note moves), then put the plan's chain, with the notes Autopilot drew, in the rack
            select({ laneId: e.laneId, clipId: e.clipId, start: blk.start != null && e.parts ? blk.start : 0, end: blk.end != null && e.parts ? Math.min(f.clip.duration, blk.end) : f.clip.duration });
            st.chain = clone(blk.chain); st.heard = blk.findings; st.cache = []; st.tab = "chain";
            renderAll(); schedule();
        }));
        $$(".fx-zone", host).forEach((b3) => b3.addEventListener("click", () => {
            const e = st.plan.lanes[+b3.dataset.lane], blk = blockOf(e, b3.dataset.part == null ? null : +b3.dataset.part), z = blk.extra[+b3.dataset.zone], f = findClip({ laneId: e.laneId, clipId: e.clipId });
            if (!f || !z) return;
            const off = e.parts && blk.start != null ? blk.start : 0;
            select({ laneId: e.laneId, clipId: e.clipId, start: Math.max(0, off + z.start - 0.4), end: Math.min(f.clip.duration, off + z.end + 0.2) });
            st.chain = clone(z.chain); st.heard = null; st.cache = []; st.tab = "chain";
            renderAll(); schedule();
            status("Press Preview to hear: " + z.label);
        }));
        $("#fx-plan-apply").addEventListener("click", () => applyPlan());
    }

    // ext: when Autopilot drives, it hands over its job (one bar, one Cancel) and the share of the bar this step fills
    // ---- Song Doctor helpers (v2.41.0)
    const doctorLog = [];
    const KEY_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11], phrygian: [0, 1, 3, 5, 7, 8, 10] };
    function keyPcs(key) { if (!key || key.rootPc == null || !KEY_SCALES[key.scale]) return null; return KEY_SCALES[key.scale].map((x) => (x + key.rootPc) % 12); }
    async function applyPlan(ext) {
        const todo = st.plan.lanes.filter((e) => e.include && (e.chain.length || e.extra.length || (e.parts && e.parts.length) || e.levelRel != null));
        if (!todo.length) { status("Nothing to apply"); return; }
        stopPreview();
        const btn = $("#fx-plan-apply"); btn.disabled = true;
        const busy = $("#fx-plan-busy"); busy.hidden = false;
        const clipsOf = todo.map((e) => findClip({ laneId: e.laneId, clipId: e.clipId })).filter(Boolean);
        const totalSec = clipsOf.reduce((t, f) => t + f.clip.duration, 0);
        const job = ext || newJob("Producing your vocals…", totalSec > longSec()), lo = job.lo, hi = job.hi;
        const sig = job.signal, B = window.VLBrain;
        const say = (text) => { busy.textContent = text; job.set(lo + (doneSec / Math.max(1, totalSec)) * (hi - lo), text); };
        let done = 0, splitInto = 0, doneSec = 0, cancelled = false;
        const produced = [];                                                             // ids of the takes that are finished (so a stopped run can say which)
        try {
            const bi = st.beatInfo || {};
            const runEnv = { bpm: bi.bpm, key: bi.key ? { rootPc: bi.key.rootPc, scale: bi.key.scale, refCents: bi.key.refCents || 0, alsoAllow: bi.key.alsoAllow } : null };
            // run a chain on a whole clip, then the extras on parts of it (the pieces are baked into the clip, so Undo works).
            // `abortable`: Cancel may stop the main chain between its plugins; nothing is baked until the chain is finished, so the clip is then untouched.
            // (Once the main chain is baked, the extras on that clip are finished, so a clip is never left half done.)
            // Song Doctor: the tuning is checked by LISTENING BACK to what it did. A natural voice is almost never perfectly still AND on a
            // note; a take the tuner made that way sounds robotic, so the tuning is eased off (then taken off) and the take is re-produced.
            // With "Tune in Studio" off the tuning is not applied here at all (the Pipeline's Tune step does it, with your choices).
            const SD = window.VLSongDoctor, prefs = apPrefs();
            const guardedRun = async (clip, seg, chain0, env, who) => {
                // v2.72.0: Pipeline does the one tune and the one space. Doing both here as well made voices sound thick and gargly
                let chain = chain0.filter((it) => it.type !== "reverb"), note = "";
                if (prefs.tune !== true && SD && SD.hasTune(chain)) { chain = SD.relaxChain(chain, "drop"); note = " (tuning left to the Pipeline)"; }
                let r = await Fx.runChain(seg.channels, seg.sr, chain, env);
                if (SD && prefs.guard !== false && SD.hasTune(chain) && !chain.some((it) => it.userMode)) {
                    try {
                        const pcs = keyPcs(env && env.key), score = (ch) => SD.robotScore(ch[0], seg.sr, { pcs });
                        const before = score(seg.channels);
                        let after = score(r.channels), v = SD.judgeTune(before, after), level = "keep";
                        if (v.action === "soften") {
                            const c2 = SD.relaxChain(chain, "soften"), r2 = await Fx.runChain(seg.channels, seg.sr, c2, env), a2 = score(r2.channels), v2 = SD.judgeTune(before, a2);
                            if (v2.action === "keep") { chain = c2; r = r2; level = "soften"; v.why += " Now " + Math.round(a2.flatShare * 100) + "%."; }
                            else {
                                // v2.44.3: one more, gentler step before giving up, so a take is not left untuned when a lighter tune would have passed
                                const c2b = SD.relaxChain(chain, "gentle"), r2b = await Fx.runChain(seg.channels, seg.sr, c2b, env), a2b = score(r2b.channels), v2b = SD.judgeTune(before, a2b);
                                if (v2b.action === "keep") { chain = c2b; r = r2b; level = "gentle"; v.why += " Eased off twice; now " + Math.round(a2b.flatShare * 100) + "%."; }
                                else v = Object.assign({}, v, { action: "drop" });
                            }
                        }
                        if (v.action === "drop") { const c3 = SD.relaxChain(chain0, "drop"); r = await Fx.runChain(seg.channels, seg.sr, c3, env); chain = c3; level = "drop"; }
                        if (level !== "keep") note += " (tuning " + (level === "drop" ? "taken off" : level === "gentle" ? "eased off a lot" : "eased off") + ": it was making the take robotic)";
                        doctorLog.push({ lane: who, level, why: v.why, flatBefore: before ? before.flatShare : null, flatAfter: after ? after.flatShare : null });
                    } catch (e) { console.warn("tune guard", e); }
                }
                return { r, chain, note };
            };
            const produceOne = async (clip, chain, extra, who, abortable) => {
                if (chain.length) {
                    const seg = segAudio(clip, 0, clip.duration);
                    const g = await guardedRun(clip, seg, chain, abortable ? Object.assign({}, runEnv, { signal: sig }) : runEnv, who);
                    bake(clip, 0, seg.s1, g.r.channels, seg.sr, "Auto: " + g.chain.filter((c) => !c.bypass).map((c) => Fx.P[c.type].name).join(" + ") + g.note);
                }
                for (const z of extra) {
                    say("Adding " + z.label.toLowerCase() + " on " + who + "…");
                    const seg = segAudio(clip, z.start, z.end);
                    const r = await Fx.runChain(seg.channels, seg.sr, z.chain, { bpm: bi.bpm, key: null });
                    const soft = z.chain.some((c) => /^(doubler|resonance|crowd|orbit|delay)$/.test(c.type));
                    bake(clip, seg.s0, seg.s1 - seg.s0, r.channels, seg.sr, "Auto: " + z.label, soft ? { fadeSec: 0.45 } : undefined);
                }
            };
            const work = [];
            for (const e of todo) {
                const f = findClip({ laneId: e.laneId, clipId: e.clipId }); if (!f) continue;
                work.push({ e, f, sec: f.clip.duration });
            }
            // 2. produce the takes, several at once where memory allows (each take is its own clip, so they do not touch each other)
            const biggest = work.reduce((m, w) => Math.max(m, w.sec * Math.max(1, w.f.clip.buffer.numberOfChannels)), 0);
            const limit = B && B.parallelFor ? B.parallelFor(biggest, window.VL_APPLY_PARALLEL) : 1;
            const runOne = async (w) => {
                const { e, f } = w;
                say("Processing " + e.laneName + " (" + (done + 1) + "/" + work.length + ")…");
                if (e.parts && e.parts.length) {
                    // a take with parts that sound different is cut at the quiet points first (quick; this one take only), then each piece is produced
                    const t0 = f.clip.start, E = window.VLEdit;
                    const made = E && E.splitAt ? E.splitAt(e.laneId, e.clipId, e.parts.slice(1).map((p) => p.start)) : null;
                    if (made && made.length) splitInto += made.length - 1;
                    if (made && made.length) {
                        for (const c of made) {
                            const part = e.parts.reduce((best, p) => (Math.abs(p.start - (c.start - t0)) < Math.abs(best.start - (c.start - t0)) ? p : best), e.parts[0]);
                            say("Processing " + part.label.toLowerCase() + " on " + e.laneName + "…");
                            await produceOne(c, part.chain, part.extra, e.laneName);
                            if (part.humPart) c.humPart = true;
                        }
                    } else {
                        // no splitting here: the chains go on the same clip, one part at a time
                        for (const part of e.parts) {
                            if (!part.chain.length) continue;
                            const seg = segAudio(f.clip, part.start, part.end);
                            const g = await guardedRun(f.clip, seg, part.chain, runEnv, e.laneName);
                            bake(f.clip, seg.s0, seg.s1 - seg.s0, g.r.channels, seg.sr, "Auto (" + part.label.toLowerCase() + "): " + g.chain.map((c) => Fx.P[c.type].name).join(" + ") + g.note);
                        }
                    }
                } else {
                    await produceOne(f.clip, e.chain, e.extra, e.laneName, true);
                    if (e.humPart) f.clip.humPart = true;
                }
                // a backing harmony's place in the mix is decided from the beat and the voice (honoured while the lane is on Auto)
                if (e.role === "harmony" && e.levelRel != null) { f.lane.autoRelDb = e.levelRel; f.lane.autoRelWhy = e.levelWhy || ""; }
                done++; doneSec += w.sec; produced.push(e.clipId);
                lanes().forEach((l) => l.clips.forEach((c) => { if (c.id === e.clipId) c.apProduced = true; }));          // v2.45.0: finished for real (the mark in apDone is made when the run STARTS)
                try { if (window.VLAutosave) window.VLAutosave.touch(); } catch (saveErr) { /* v2.45.0: save after every finished lane, so a page the phone closes mid-run loses at most one lane */ }
                say("Produced " + e.laneName + " (" + done + "/" + work.length + ")");
            };
            const stopIf = () => { if (sig && sig.aborted) { const c = new Error("Cancelled"); c.cancelled = true; throw c; } };
            const run = B && B.pmap ? () => B.pmap(work, limit, runOne, sig) : async () => { for (const w of work) { stopIf(); await runOne(w); } };
            try { await run(); }
            finally {
                // 3. ride the fader once per lane, after all of its clips are done (it measures the lane's finished audio)
                if (st.flavors.ride && window.VLAuto) {
                    const seen = new Set();
                    for (const w of work) { if (seen.has(w.f.lane)) continue; seen.add(w.f.lane); say("Riding the fader on " + w.e.laneName + "…"); window.VLAuto.ride(w.f.lane); if (window.VLYield) await window.VLYield(); }
                }
            }
            refreshDaw(); afterRender();
            if (window.VLAutosave && window.VLAutosave.touch) window.VLAutosave.touch();     // the produced audio must reach the autosave (see autosave.js)
            status("Auto-produce done on " + done + " clip" + (done === 1 ? "" : "s") + (splitInto ? " (" + splitInto + " cut into parts that sound different)" : "") + ". Select a clip to fine-tune or undo.");
            st.plan = null; st.out = null; st.pitch = null;
            renderAuto();
            $("#fx-plan").innerHTML = '<div class="fx-done">' + VLI("check", 15) + ' Done. Press play to listen. Tap a clip to tweak or undo its effects.</div>';
        } catch (err) {
            if (err && err.cancelled) {
                cancelled = true; refreshDaw(); afterRender(); st.plan = null; st.out = null; st.pitch = null; renderAuto();
                const m = "Stopped after " + done + " of " + clipsOf.length + " clip" + (clipsOf.length === 1 ? "" : "s") + ". The rest are as they were; Undo is on each clip.";
                status(m); $("#fx-plan").innerHTML = '<div class="fx-empty">' + esc(m) + "</div>";
            } else { console.warn(err); status("Auto-produce stopped: " + (err.message || err)); }
        }
        if (!ext) job.done();
        busy.hidden = true; btn.disabled = false;
        return cancelled ? { cancelled: true, produced } : undefined;
    }

    // ------------------------------------------------------------------ Studio autopilot
    // A take that appears in a lane (recorded or imported) is listened to and produced by itself, once the beat is loaded.
    // Everything it does is baked into the clip like a manual Auto-produce, so it can be undone from the clip.
    function apPrefs() { try { return JSON.parse(localStorage.getItem("vl-autopilot") || "{}"); } catch (e) { return {}; } }
    function apOn() { return apPrefs().studio !== false; }
    function apPref(k, v) { const p = apPrefs(); p[k] = !!v; try { localStorage.setItem("vl-autopilot", JSON.stringify(p)); } catch (e) { /* private mode */ } }
    function apSet(v) { const p = apPrefs(); p.studio = !!v; try { localStorage.setItem("vl-autopilot", JSON.stringify(p)); } catch (e) { /* private mode */ } }
    const apDone = new WeakSet(); let apBusy = false;
    // Autopilot no longer polls. It runs once, from "Send mix to Pipeline" (daw.js awaits VLStudioAutopilot.runNow()),
    // so recording or importing a lane never triggers a production pass by itself.
    // ---- Doctor pass (v2.42.0): after Autopilot has produced the takes, judge every LEAD take against what a vocal should sound like over this beat
    // The v2.40.0 take match copied the cleanest take, which is only right when that take is itself good. Now each lead take is measured against a
    // per-style target (tone, loudness over the beat, dynamics, noise), faults are named, and the takes are pulled toward that target and toward each
    // other (the further they all are from the target, the more the target is trusted). Tone faults, hum, rumble and offset are corrected in the VL
    // Match step; noise, clipping, squashed or very uneven takes are REPORTED, not claimed as fixed. A corrected take keeps its level, and finally the
    // lead takes' loudness OVER THE BEAT is brought together (a lane trim) so one singer does not sit several dB hotter than the other in the mix.
    const VOB_OFFSET_DB = 0;      // (unused for the lane balance: see the comment in the balance step)
    async function apDoctorPass() {
        const eng = window.VLStudio && window.VLStudio.engine, SD = window.VLSongDoctor, SL = window.VLStudioLevels;
        if (!eng || !SD || !SD.planTakes || !Fx.P.match || !SL) return null;
        // A take this pass already handled is not handled again (running Auto-produce twice, or adding more takes and running it again, must not correct
        // the same take twice); the balance below still looks at ALL the lead takes.
        const mainsAll = lanes().filter((l) => l.type === "main" && l.clips.some((c) => c.buffer)), mains = mainsAll.filter((l) => !l.clips.every((c) => c.doctored));
        if (!mainsAll.length) return null;
        const bi = (beat() && beat().info) || {}, target = SD.targetFor(bi.genreId || "universal", eng.TARGET_DB, eng.BAND_CENTRES, VOB_OFFSET_DB);
        const lvl = (l, orig) => SL.activeLevel(l.clips.filter((c) => c.buffer).map((c) => ({ data: (orig && c.original ? c.original.buffer : c.buffer).getChannelData(0), sr: c.buffer.sampleRate })));
        const catCh = (l) => { let n = 0; const parts = []; l.clips.forEach((c) => { if (c.buffer) { const d = c.buffer.getChannelData(0); parts.push(d); n += d.length; } }); const out = new Float32Array(n); let k = 0; parts.forEach((d) => { out.set(d, k); k += d.length; }); return out; };
        const timeline = (l, sr) => { let end = 0; l.clips.forEach((c) => { if (c.buffer) end = Math.max(end, c.start + c.buffer.duration); }); const out = new Float32Array(Math.ceil(end * sr) + 1); l.clips.forEach((c) => { if (!c.buffer) return; const d = c.buffer.getChannelData(0), o = Math.floor(c.start * sr); for (let i = 0; i < d.length && o + i < out.length; i++) out[o + i] += d[i]; }); return out; };
        const takes = [];
        for (const l of mains) {
            if (l.sourceMode === "produced" || (l.sourceMode !== "raw" && l.voiceInfo && l.voiceInfo.produced)) continue;      // v2.45.3: an already-produced vocal gets no tone matching or fixes
            const sr = l.clips[0].buffer.sampleRate, x = catCh(l), meas = eng.bandSpectrum([x], sr);
            if (!meas) continue;
            const stats = SD.takeStats(x, sr), dev = SD.deviation(meas, target.toneDb, eng.BAND_CENTRES), faults = SD.diagnose(stats, dev, eng.BAND_CENTRES, target);
            takes.push({ id: l.name, lane: l, sr, devDb: dev, stats, faults, secs: stats ? stats.activeSec : l.clips.reduce((t, c) => t + (c.buffer ? c.buffer.duration : 0), 0), before: lvl(l, false), orig: lvl(l, true) });
        }
        const plans = takes.length ? SD.planTakes(takes, { centres: eng.BAND_CENTRES }) : [], report = { style: target.id, styleLabel: target.label, target: { voiceOverBeatDb: target.voiceOverBeatDb, source: target.source }, lanes: [] };
        const hasTone = (t) => t.faults.some((f) => f.fix && f.fix.kind === "tone");
        for (let i = 0; i < takes.length; i++) {
            const t = takes[i], plan = plans[i], params = Object.assign({ amount: 100 }, plan.gains);
            const hum = t.faults.find((f) => f.id === "hum"), hp = t.faults.filter((f) => f.fix && f.fix.kind === "hp").reduce((m, f) => Math.max(m, f.fix.hz), 0);
            if (hum) params.hum = hum.fix.hz; if (hp) params.hp = hp;
            const entry = { lane: t.id, faults: t.faults.map((f) => ({ id: f.id, label: f.label, severity: +f.severity.toFixed(2), value: f.value, unit: f.unit, corrected: !!f.fix, note: f.note || null })), quality: +plan.quality.toFixed(2), trustTarget: +plan.alpha.toFixed(2), worstDb: +plan.worstDb.toFixed(1), done: false };
            if (plan.needed || params.hum || params.hp) {
                const bits = []; if (plan.needed) bits.push("tone moved toward the " + target.label + " target"); if (params.hum) bits.push(params.hum + " Hz hum notched"); if (params.hp) bits.push("high-passed at " + params.hp + " Hz");
                for (const c of t.lane.clips) {
                    if (!c.buffer) continue;
                    const chs = []; for (let k = 0; k < c.buffer.numberOfChannels; k++) chs.push(c.buffer.getChannelData(k));
                    const r = await Fx.P.match.process(chs, c.buffer.sampleRate, params);
                    bake(c, 0, c.buffer.length, r.channels, c.buffer.sampleRate, "Auto: VL Match (" + bits.join(", ") + ")", { match: plan.gains });
                }
                entry.done = true; entry.gains = plan.gains; entry.also = bits.slice(plan.needed ? 1 : 0);
            }
            report.lanes.push(entry);
            t.lane.clips.forEach((c) => { c.doctored = true; });
        }
        // A tone fix must not make a take quieter. Producing a take lowers its level by about the same amount on every take without tone faults;
        // cutting energy from a faulty take lowered it about 4 dB MORE, which moved the other lanes (they are levelled against the lead). Bring each
        // faulty take back to the change the others got; a take only touched by this pass goes back to the level it had.
        let tsum = 0, wsum = 0; takes.filter((t) => !hasTone(t)).forEach((t) => { if (t.before.db > -100 && t.orig.db > -100) { tsum += (t.before.db - t.orig.db) * t.secs; wsum += t.secs; } });
        const typical = wsum ? tsum / wsum : null;
        for (let i = 0; i < takes.length; i++) {
            const t = takes[i]; if (!report.lanes[i].done && !hasTone(t)) continue;
            const now = lvl(t.lane, false); if (now.db <= -100 || t.orig.db <= -100) continue;
            const goal = hasTone(t) && typical != null ? t.orig.db + typical : t.before.db, comp = Math.max(-6, Math.min(6, goal - now.db));
            if (Math.abs(comp) < 0.5) continue;
            const k = Math.pow(10, comp / 20);
            for (const c of t.lane.clips) {
                if (!c.buffer) continue;
                const out = []; for (let ch = 0; ch < c.buffer.numberOfChannels; ch++) { const d = c.buffer.getChannelData(ch), o = new Float32Array(d.length); for (let n = 0; n < d.length; n++) o[n] = d[n] * k; out.push(o); }
                bake(c, 0, c.buffer.length, out, c.buffer.sampleRate, "Auto: level kept (" + (comp >= 0 ? "+" : "") + comp.toFixed(1) + " dB) so the tone fix does not make this take quieter", { levelKeptDb: comp });
            }
            report.lanes[i].levelKeptDb = +comp.toFixed(1);
        }
        // Backing lanes (adlib, harmony, tag): RECORDING faults only (mains hum, rumble, a DC offset). They are NOT pulled toward the lead's tone target: a
        // harmony is meant to be darker and less present than the lead, an adlib may be bright or filtered, and the brain already shapes each on purpose.
        // (v2.43.0 pulled them toward the lead's target, which made them sound like more copies of the lead; fixed in v2.44.0.) Tone faults are reported
        // for information only. Their level is left exactly as it was.
        const backs = lanes().filter((l) => (l.type === "adlib" || l.type === "harmony" || l.type === "tag") && l.clips.some((c) => c.buffer) && !l.clips.every((c) => c.doctored));
        for (const l of backs) {
            const sr = l.clips[0].buffer.sampleRate, x = catCh(l), meas = eng.bandSpectrum([x], sr); if (!meas) continue;
            const stats = SD.takeStats(x, sr), dev = SD.deviation(meas, target.toneDb, eng.BAND_CENTRES), faults = SD.diagnose(stats, dev, eng.BAND_CENTRES, target);
            const entry = { lane: l.name, kind: l.type, faults: faults.map((f) => ({ id: f.id, label: f.label, severity: +f.severity.toFixed(2), value: f.value, unit: f.unit, corrected: !!f.fix && f.fix.kind !== "tone", note: f.note || (f.fix && f.fix.kind === "tone" ? "left as it is: backing parts are shaped differently from the lead" : null) })), done: false };
            const hum = faults.find((f) => f.id === "hum"), hp = faults.filter((f) => f.fix && f.fix.kind === "hp").reduce((m, f) => Math.max(m, f.fix.hz), 0);
            if (hum || hp) {
                const params = { amount: 100 }; if (hum) params.hum = hum.fix.hz; if (hp) params.hp = hp;
                const before = lvl(l, false), bits = []; if (params.hum) bits.push(params.hum + " Hz hum notched"); if (params.hp) bits.push("high-passed at " + params.hp + " Hz");
                for (const c of l.clips) { if (!c.buffer) continue; const chs = []; for (let k = 0; k < c.buffer.numberOfChannels; k++) chs.push(c.buffer.getChannelData(k)); const r = await Fx.P.match.process(chs, c.buffer.sampleRate, params); bake(c, 0, c.buffer.length, r.channels, c.buffer.sampleRate, "Auto: VL Match (" + bits.join(", ") + ")", { match: {} }); }
                const now = lvl(l, false), comp = Math.max(-6, Math.min(6, before.db - now.db));
                if (before.db > -100 && now.db > -100 && Math.abs(comp) >= 0.5) { const k = Math.pow(10, comp / 20); for (const c of l.clips) { if (!c.buffer) continue; const out = []; for (let ch = 0; ch < c.buffer.numberOfChannels; ch++) { const d = c.buffer.getChannelData(ch), o = new Float32Array(d.length); for (let n = 0; n < d.length; n++) o[n] = d[n] * k; out.push(o); } bake(c, 0, c.buffer.length, out, c.buffer.sampleRate, "Auto: level kept (" + (comp >= 0 ? "+" : "") + comp.toFixed(1) + " dB)", { levelKeptDb: comp }); } entry.levelKeptDb = +comp.toFixed(1); }
                entry.done = true; entry.also = bits;
            }
            (report.backing = report.backing || []).push(entry);
            l.clips.forEach((c) => { c.doctored = true; });
        }
        // Smoothness (report only): how steady each lead take is. A take that is much less steady than the others is named, with the numbers, and
        // compared with how it was recorded; nothing is changed (whether it is "shaky" or just the voice is a decision for ears).
        try {
            if (SD.smoothness) {
                const sms = mainsAll.map((l) => ({ id: l.name, lane: l, sr: l.clips[0].buffer.sampleRate, sm: SD.smoothness(catCh(l), l.clips[0].buffer.sampleRate) }));
                const flags = SD.compareSmoothness(sms);
                flags.forEach((f) => { const z = sms.find((q) => q.id === f.id); let n = 0; const parts = []; z.lane.clips.forEach((c) => { const b = c.original ? c.original.buffer : c.buffer; if (b) { const d = b.getChannelData(0); parts.push(d); n += d.length; } }); const o = new Float32Array(n); let k = 0; parts.forEach((d) => { o.set(d, k); k += d.length; }); f.asRecorded = SD.smoothness(o, z.sr); });
                const r1 = (v) => +v.toFixed(1);
                report.smoothness = { takes: sms.filter((z) => z.sm).map((z) => ({ lane: z.id, vibratoCents: r1(z.sm.vibCents), midCents: r1(z.sm.midCents), fastCents: r1(z.sm.fastCents), loudnessDb: +z.sm.loudDb.toFixed(2), voicedSec: r1(z.sm.voicedSec) })), lessSteady: flags };
            }
        } catch (e) { console.warn("smoothness", e); }
        // Balance: loudness OVER THE BEAT of each lead take, brought together inside the style's window
        const bb = beat() && beat().buffer, api = window.VLDAW && window.VLDAW.api;
        if (bb && api && api.laneGain) {
            const bch = bb.getChannelData(0), vo = [];
            mainsAll.forEach((lane) => {
                lane.beatTrimDb = 0;
                const sr = lane.clips[0].buffer.sampleRate; if (sr !== bb.sampleRate) return;
                const v = SD.voiceOverBeatDb(timeline(lane, sr), bch, sr); if (!v) return;
                const g = api.laneGain(lane), gdb = g && g.db != null ? g.db : 0, secs = lane.clips.reduce((t, c) => t + (c.buffer ? c.buffer.duration : 0), 0), ti = takes.findIndex((t) => t.lane === lane);
                vo.push({ id: lane.name, vobDb: v.vobDb + gdb, secs, lane, idx: ti, rawDb: v.vobDb, gainDb: gdb });
            });
            if (vo.length >= 2) {
                // Only the RELATIVE balance is meaningful here: the Pipeline's mix raises the whole vocal by an amount that is not known yet (lane-level voice-over-beat
                // reads about -1 dB on a song that ends at +8), so the style's loudness window (finished-mix terms) is used later, by the producer check, not now.
                const bp = SD.planBalance(vo, null);
                vo.forEach((x) => { const trim = bp.trims[x.id] || 0; x.lane.beatTrimDb = trim; if (x.idx >= 0 && report.lanes[x.idx]) Object.assign(report.lanes[x.idx], { overBeatDb: +x.vobDb.toFixed(1), balanceTrimDb: trim }); });
                report.balance = { refDb: +bp.refDb.toFixed(1), relativeOnly: true, moved: bp.moved.map((m) => ({ lane: m.id, trimDb: m.trimDb })) };
                if (bp.moved.length && api.renderLanes) api.renderLanes();
            } else vo.forEach((x) => { if (x.idx >= 0 && report.lanes[x.idx]) Object.assign(report.lanes[x.idx], { overBeatDb: +x.vobDb.toFixed(1) }); });
        }
        return report;
    }
    // v2.44.4: change ONE lane's tuning after Autopilot (lane menu "Tuning"). The lane goes back to the take as recorded and Autopilot produces just
    // that lane again with the person's choice. A clip with notes fixed by hand is never touched (that would throw their work away).
    async function apRetuneLane(lane) {
        if (apBusy || !lane) return "busy";
        const POL = window.VLAutoPolicy; let skipped = 0, n = 0;
        for (const clip of lane.clips) {
            if (!clip.buffer) continue;
            if (POL && POL.handPitched && POL.handPitched(clip)) { skipped++; continue; }
            if (clip.original && clip.original.buffer) { clip.buffer = clip.original.buffer; clip.duration = clip.original.duration; clip.fxLog = []; clip.fxHistory = []; clip.apProduced = false; delete clip.original; }
            apDone.delete(clip); n++;
        }
        if (!n) return skipped ? "hand" : false;
        const r = await apRunNow();
        return r;
    }
    async function apRunNow(only) {          // only: lane ids picked by hand (works with Autopilot off too)
        if (apBusy || (!apOn() && !only) || !D) { window.__apWhy = "busy=" + apBusy + " on=" + apOn() + " D=" + !!D; return false; }
        const b = beat(); if (!b || !b.buffer) { window.__apWhy = "no beat"; return false; }
        const chosen = (l) => !only || only.indexOf(l.id) >= 0;
        const fresh = lanes().filter((l) => chosen(l) && l.clips.some((c) => c.buffer && !apDone.has(c)));
        if (!fresh.length) { window.__apWhy = "nothing fresh (lanes " + lanes().length + ")"; return false; }
        apBusy = true;
        let ran = false, cancelled = false, produced = [];
        const marked = [];
        // (v2.26.2) one bar and one Cancel for the whole run: listening fills the first half, producing the second
        const job = newJob("Autopilot is listening…", secondsOf(lanes()) > longSec());
        try {
            // (v2.26.0) the whole song is listened to, so a harmony can be fitted to the lead, but a take Autopilot already produced is not produced again
            const before = new Set(); lanes().forEach((l) => l.clips.forEach((c) => { if (apDone.has(c)) before.add(c.id); }));
            fresh.forEach((l) => l.clips.forEach((c) => { if (!apDone.has(c)) { apDone.add(c); marked.push(c); } }));
            if (!st.open) openRack("auto");
            st.apRun = true;                                                       // lets the brain choose the extras too
            job.lo = 0; job.hi = 0.5;
            const r1 = await makePlan(job);
            if (r1 && r1.cancelled) cancelled = true;
            else if (st.plan) {
                st.plan.lanes.forEach((e) => { if (before.has(e.clipId) || (only && !lanes().some((l) => chosen(l) && l.clips.some((c) => c.id === e.clipId)))) e.include = false; });
                job.lo = 0.5; job.hi = 1;
                const r2 = await applyPlan(job);
                if (r2 && r2.cancelled) { cancelled = true; produced = r2.produced || []; } else { ran = true; try { st.doctorReport = await apDoctorPass(); } catch (e) { console.warn("take match", e); } }
            }
        } catch (e) { console.warn("Studio autopilot", e); }
        job.done();
        if (cancelled) marked.forEach((c) => { if (produced.indexOf(c.id) < 0) apDone.delete(c); });          // stopped by the person: whatever was not produced stays open for the next run
        st.apRun = false;
        apBusy = false;
        return cancelled ? "cancelled" : ran;
    }
    window.VLFxRack = { st, select, paint: paintSel, realign: () => { if (st.pv) schedule(); }, openEffects: () => { if (st.sel) select(Object.assign({}, st.sel, { openPanel: true })); }, autoPlugin, autoThis, addPlugin };      // also lets tests drive the rack without pointer gestures
    window.VLStudioAutopilot = { retuneLane: apRetuneLane, get doctor() { return doctorLog; }, get lastMatch() { return st.doctorReport ? st.doctorReport.lanes : null; }, get report() { return st.doctorReport || null; }, markDone: (c) => apDone.add(c), isDone: (c) => apDone.has(c), runNow: apRunNow, get on() { return apOn(); }, get busy() { return apBusy; }, set: apSet };

    // ------------------------------------------------------------------ boot
    function init() {
        D = window.VLDAW;
        if (!D) { setTimeout(init, 200); return; }
        buildPanel(); injectToolbar(); bindSelection();
        $("#tr-play") && $("#tr-play").addEventListener("click", stopPreview);
        $$(".mode-btn").forEach((b) => b.addEventListener("click", () => { if (b.dataset.mode !== "studio") stopPreview(); }));
        window.addEventListener("vl-set-beat-studio", () => { st.beatInfo = null; st.beatFor = null; st.plan = null; setTimeout(() => { if (st.open) ensureBeatInfo(); }, 400); });
        afterRender();
    }
    // used by the Reference panel: drop a plugin into the draft chain with specific settings
    function addPluginWith(id, params, reason) {
        if (!Fx.P[id]) return;
        if (!st.open) openRack("chain");
        const it = chainItem(id);
        Object.assign(it.params, params || {});
        it.reason = reason || "";
        const same = st.chain.findIndex((p) => p.type === id);
        if (same >= 0) st.chain.splice(same, 1);             // replace, never stack two of the same suggestion
        if (id === "pitchedit" || id === "tune") st.chain.unshift(it); else st.chain.push(it);
        st.tab = "chain"; st.cache = [];
        renderAll(); schedule();
    }
    window.VLRack = { afterRender, select, open: openRack, state: st, addPlugin: addPluginWith };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
