/**
 * Voxloop Studio: editing, zoom and the beat read-out
 *
 *  Edit bar     Undo / Redo, Split at the playhead, Copy, Cut, Paste, Delete, Zoom - / + / Fit
 *  Rules        - Split cuts the clip under the playhead into two clips.
 *               - Delete removes the selected part of a clip (or the whole clip if all of it is selected); the rest stays where it was.
 *               - Copy / Cut keep the selected part. Paste puts a NEW clip at the playhead on the active lane (tap a lane's name or
 *                 an empty spot of it; it follows the armed lane and the selected clip). Nothing is replaced: if the lane already has
 *                 a vocal there, the pasted one is layered with it and both play (they show in two rows).
 *               - Everything can be undone (a recorded take too).
 *  Moving       press and hold a clip, slide it, let go (js/clipgesture.js does the touching; moveClip() here does the move).
 *               Everything is relative to the beat, so a moved vocal is mixed, heard, exported and sent to the Pipeline from its new
 *               spot. Snap (edit bar, on by default) clicks a clip onto the beat, the playhead or another clip's edge. The Earlier /
 *               Later buttons nudge the picked clip by 10 ms or 100 ms (the step button switches). Undo puts the clip back exactly.
 *  Zoom         pinch with two fingers, Ctrl + mouse wheel, or the buttons.
 *  Beat chip    the beat's tempo, key and style, worked out when it is loaded; tap it to correct it. Autopilot decides from the same
 *               numbers.
 *  Keys         Ctrl/Cmd + Z, Shift+Z, C, X, V, Delete, S (split); Shift + Left / Right nudges the picked clip 100 ms (Alt too: 10 ms)
 * Needs: daw.js (VLDAW), fxrack.js (selection), fxbrain.js (beat analysis).
 */
(function () {
    "use strict";
    const $ = (s, r) => (r || document).querySelector(s);
    const D = () => window.VLDAW;
    const api = () => (D() && D().api) || {};
    const lanes = () => (D() && D().lanes) || [];
    const rack = () => (window.VLFxRack && window.VLFxRack.st) || null;
    const status = (m) => { if (api().status) api().status(m); };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const fmt = (s) => { const m = Math.floor(s / 60); return m + ":" + (s - m * 60).toFixed(1).padStart(4, "0"); };

    // ------------------------------------------------------------------ undo / redo
    const undoStack = [], redoStack = [];
    const snapshot = () => lanes().map((l) => ({ id: l.id, clips: l.clips.map((c) => Object.assign({}, c, { fxLog: c.fxLog ? c.fxLog.slice() : c.fxLog })) }));
    function checkpoint() { undoStack.push(snapshot()); if (undoStack.length > 40) undoStack.shift(); redoStack.length = 0; refresh(); }
    function restore(snap) {
        snap.forEach((s) => { const l = lanes().find((x) => x.id === s.id); if (l) l.clips = s.clips.map((c) => Object.assign({}, c)); });
        const r = rack(); if (r && r.sel && !lanes().some((l) => l.clips.some((c) => c.id === r.sel.clipId))) r.sel = null;
        redraw();
    }
    function undo() { if (!undoStack.length) { status("Nothing to undo"); return; } redoStack.push(snapshot()); restore(undoStack.pop()); status("Undone"); }
    function redo() { if (!redoStack.length) { status("Nothing to redo"); return; } undoStack.push(snapshot()); restore(redoStack.pop()); status("Redone"); }
    function redraw() {
        const a = api();
        if (a.renderLanes) a.renderLanes();
        if (a.updateTotals) a.updateTotals();
        if (a.refreshRoles) a.refreshRoles();
        refresh();
    }

    // ------------------------------------------------------------------ clips
    function slice(buf, a, b) {
        const sr = buf.sampleRate, s0 = clamp(Math.round(a * sr), 0, buf.length), s1 = clamp(Math.round(b * sr), s0 + 1, buf.length);
        const out = api().ensureCtx().createBuffer(buf.numberOfChannels, s1 - s0, sr);
        for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(s0, s1), c);
        return out;
    }
    function makeClip(buf, name, start, from) {
        const file = new File([api().audioBufferToWav(buf)], name.replace(/\s+/g, "_") + ".wav", { type: "audio/wav" });
        const c = { id: api().uid(), name, blob: file, file, buffer: buf, start, duration: buf.duration, fxLog: from && from.fxLog ? from.fxLog.slice() : undefined };
        // a piece cut from a take Autopilot already produced must not be produced a second time
        const ap = window.VLStudioAutopilot;
        if (ap && ap.markDone && (!from || ap.isDone(from))) ap.markDone(c);
        return c;
    }
    function find(laneId, clipId) {
        const lane = lanes().find((l) => l.id === laneId);
        const clip = lane && lane.clips.find((c) => c.id === clipId);
        return clip ? { lane, clip } : null;
    }
    function selected() { const r = rack(); return r && r.sel ? find(r.sel.laneId, r.sel.clipId) && Object.assign({ sel: r.sel }, find(r.sel.laneId, r.sel.clipId)) : null; }
    function clearSel() { const r = rack(); if (r) r.sel = null; }

    function targetLane() {
        const L = lanes(), id = api().getActiveLane && api().getActiveLane();
        return L.find((l) => l.id === id) || L.find((l) => l.armed) || (selected() && selected().lane) || L[0] || null;
    }

    function split() {
        const ph = api().getPlayhead();
        let hit = null;
        const sel = selected();
        const inside = (c) => ph > c.start + 0.03 && ph < c.start + c.duration - 0.03;
        if (sel && inside(sel.clip)) hit = sel;
        if (!hit) {
            const t = targetLane();
            const order = [t].concat(lanes().filter((l) => l !== t)).filter(Boolean);
            for (const lane of order) { const c = lane.clips.slice().reverse().find(inside); if (c) { hit = { lane, clip: c }; break; } }
        }
        if (!hit) { status("Put the playhead on a clip to split it"); return; }
        checkpoint();
        const { lane, clip } = hit, at = ph - clip.start, i = lane.clips.indexOf(clip);
        const a = makeClip(slice(clip.buffer, 0, at), clip.name, clip.start, clip);
        const b = makeClip(slice(clip.buffer, at, clip.duration), clip.name, ph, clip);
        lane.clips.splice(i, 1, a, b);
        clearSel();
        if (api().setActiveLane) api().setActiveLane(lane.id);
        redraw();
        status("Split at " + fmt(ph));
    }

    // Cut one clip at several moments (seconds inside the clip). Autopilot uses it to give a part of a take that sounds different (a hum,
    // a belted note, a whisper) its own treatment (v2.26.0). One Undo puts the whole clip back. Returns the new clips in order, or null.
    function splitAt(laneId, clipId, times, opt) {
        const lane = lanes().find((l) => l.id === laneId), clip = lane && lane.clips.find((c) => c.id === clipId);
        if (!clip || !clip.buffer) return null;
        const cuts = (times || []).filter((t) => t > 0.05 && t < clip.duration - 0.05).sort((a, b) => a - b);
        if (!cuts.length) return null;
        if (!(opt && opt.noCheckpoint)) checkpoint();
        const edges = [0].concat(cuts, [clip.duration]), i = lane.clips.indexOf(clip), made = [];
        for (let k = 0; k < edges.length - 1; k++) made.push(makeClip(slice(clip.buffer, edges[k], edges[k + 1]), clip.name, clip.start + edges[k], clip));
        lane.clips.splice(i, 1, ...made);
        clearSel(); redraw();
        return made;
    }

    function removeSelected() {
        const s = selected();
        if (!s) { status("Tap a clip first, then Delete"); return false; }
        const { lane, clip } = s, a = s.sel.start, b = s.sel.end, d = clip.duration, i = lane.clips.indexOf(clip);
        const pieces = [];
        if (a > 0.02) pieces.push(makeClip(slice(clip.buffer, 0, a), clip.name, clip.start, clip));
        if (d - b > 0.02) pieces.push(makeClip(slice(clip.buffer, b, d), clip.name, clip.start + b, clip));
        lane.clips.splice(i, 1, ...pieces);
        clearSel();
        return true;
    }
    function del() { const s = selected(); if (!s) { removeSelected(); return; } checkpoint(); const w = s.sel.end - s.sel.start; removeSelected(); redraw(); status("Deleted " + w.toFixed(1) + " s"); }

    let clipboard = null;
    function copy(quiet) {
        const s = selected();
        if (!s) { status("Tap a clip first, then Copy"); return false; }
        const buf = slice(s.clip.buffer, s.sel.start, s.sel.end);
        clipboard = { buffer: buf, name: s.clip.name, fxLog: s.clip.fxLog ? s.clip.fxLog.slice() : undefined, from: s.clip };
        if (!quiet) status("Copied " + buf.duration.toFixed(1) + " s. Move the playhead, tap a lane, then Paste");
        refresh();
        return true;
    }
    function cut() {
        const s = selected();
        if (!s) { status("Tap a clip first, then Cut"); return; }
        copy(true); checkpoint(); removeSelected(); redraw();
        status("Cut " + clipboard.buffer.duration.toFixed(1) + " s. Move the playhead, tap a lane, then Paste");
    }
    // Paste adds a new clip at the playhead. It never replaces anything: a lane that already has a vocal there keeps it.
    function paste() {
        if (!clipboard) { status("Copy something first"); return; }
        const lane = targetLane();
        if (!lane) { status("Add a vocal lane first"); return; }
        const start = api().getPlayhead();
        checkpoint();
        const buf = slice(clipboard.buffer, 0, clipboard.buffer.duration);
        const clip = makeClip(buf, clipboard.name, start, clipboard.from);
        lane.clips = window.VLPunch ? window.VLPunch.replace(lane.clips, clip, (chs, sr) => { const b = api().ensureCtx().createBuffer(chs.length, chs[0].length, sr); chs.forEach((c, i) => b.copyToChannel(c, i)); return b; }) : lane.clips.concat([clip]);          // v2.85.0: pasting replaces what it lands on
        if (api().setActiveLane) api().setActiveLane(lane.id);
        redraw();
        const over = lane.clips.some((c) => c !== clip && c.start < start + clip.duration - 0.01 && c.start + c.duration > start + 0.01);
        status("Pasted on " + lane.name + " at " + fmt(start) + (over ? " (replaced what was there)" : ""));
    }

    // ------------------------------------------------------------------ moving a clip
    // Snap: a clip clicks onto the beat, the playhead and other clips' edges while it is dragged (not when nudged).
    let snapOn = true;
    try { snapOn = localStorage.getItem("vl-clip-snap") !== "0"; } catch (e) { /* ignore */ }
    function setSnap(on) {
        snapOn = !!on;
        try { localStorage.setItem("vl-clip-snap", snapOn ? "1" : "0"); } catch (e) { /* ignore */ }
        status(snapOn ? "Snap on: a moved clip clicks onto the beat, the playhead and other clips" : "Snap off: a moved clip goes exactly where you drop it");
        refresh();
    }
    const STEPS = [0.01, 0.1];
    let stepI = 0, lastNudge = { id: "", at: 0 };
    const ms = (s) => { const v = Math.round(Math.abs(s) * 1000); return v >= 1000 ? (v / 1000).toFixed(2) + " s" : v + " ms"; };

    // Put a clip at a new start. One undo step (several nudges in a row on the same clip count as one). Nothing else about the clip changes:
    // its audio, effects and lane stay; the beat and melody are not clips, so they never move. Returns true when it moved.
    function moveClip(laneId, clipId, newStart, opt) {
        const f = find(laneId, clipId);
        if (!f) return false;
        const want = Number(newStart);
        if (!isFinite(want)) return false;
        const to = Math.max(0, Math.round(want * 1000) / 1000);
        const delta = to - f.clip.start;
        if (Math.abs(delta) < 0.0005) { if (want < 0) status("A clip cannot start before 0:00"); return false; }
        const merge = opt && opt.merge && lastNudge.id === clipId && Date.now() - lastNudge.at < 1500;
        if (!merge) checkpoint();
        lastNudge = { id: opt && opt.merge ? clipId : "", at: Date.now() };
        f.clip.start = to;
        redraw();
        if (api().reschedule) api().reschedule();                                  // playing: the clip is heard from its new spot at once
        if (window.VLFxRack && window.VLFxRack.realign) window.VLFxRack.realign(); // an effect preview over the beat lines up again
        const g = api().gridInfo && api().gridInfo();
        let where = fmt(to);
        if (g) { const bar = Math.floor(to / g.barSec + 1e-6), beatN = Math.floor((to - bar * g.barSec) / g.beatSec + 1e-6); where = "bar " + (bar + 1) + ", beat " + (beatN + 1); }
        status("Moved " + f.clip.name + " " + ms(delta) + (delta > 0 ? " later" : " earlier") + " (now at " + where + "). Undo puts it back.");
        return true;
    }
    function nudge(dir, big) {
        const s = selected();
        if (!s) { status("Tap a clip first, then nudge it"); return false; }
        const by = (big ? STEPS[1] : STEPS[stepI]) * dir;
        return moveClip(s.lane.id, s.clip.id, s.clip.start + by, { merge: true });
    }
    function cycleStep() { stepI = (stepI + 1) % STEPS.length; status("Nudge step: " + ms(STEPS[stepI])); refresh(); }

    // ------------------------------------------------------------------ zoom
    function zoomBy(f, x) { const a = api(); if (a.setZoom) a.setZoom(a.getZoom() * f, x); refresh(); }
    function fit() {
        const a = api(), host = $("#studio-lanes"), head = $(".studio-ruler-head");
        const dur = a.totalDuration ? a.totalDuration() : 0;
        if (!host || !dur) return;
        const base = a.pxPerSec() / a.getZoom();
        a.setZoom(((host.clientWidth - (head ? head.offsetWidth : 0)) - 24) / (dur * base));
        host.scrollLeft = 0; refresh();
    }
    function bindZoomGestures() {
        const host = $("#studio-lanes"), ruler = $("#studio-ruler-scroll");
        if (!host || host.dataset.zoomBound) return;
        host.dataset.zoomBound = "1";
        let pinch = null;
        const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
        const start = (e) => { if (e.touches.length === 2) pinch = { d: dist(e.touches), z: api().getZoom() }; };
        const move = (e) => {
            if (!pinch || e.touches.length !== 2) return;
            e.preventDefault();
            api().setZoom(pinch.z * dist(e.touches) / pinch.d, (e.touches[0].clientX + e.touches[1].clientX) / 2);
        };
        const end = (e) => { if (e.touches.length < 2) pinch = null; };
        [host, ruler].forEach((el) => {
            if (!el) return;
            el.addEventListener("touchstart", start, { passive: true });
            el.addEventListener("touchmove", move, { passive: false });
            el.addEventListener("touchend", end, { passive: true });
            el.addEventListener("touchcancel", end, { passive: true });
            el.addEventListener("wheel", (e) => {
                if (!(e.ctrlKey || e.metaKey)) return;
                e.preventDefault();
                zoomBy(Math.exp(-e.deltaY * 0.012), e.clientX);
            }, { passive: false });
        });
    }

    // ------------------------------------------------------------------ the edit bar
    const ICON = {
        undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
        redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
        split: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
        copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
        cut: '<path d="M6 3v6a6 6 0 0 0 12 0V3"/><path d="M4 21h16"/>',
        paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
        del: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
        zin: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
        zout: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>',
        fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
        snap: '<path d="M6 15a6 6 0 0 0 12 0V3h-4v12a2 2 0 0 1-4 0V3H6z"/><path d="M6 8h4M14 8h4"/>',
        earlier: '<path d="M15 6l-6 6 6 6"/><path d="M5 5v14"/>',
        later: '<path d="M9 6l6 6-6 6"/><path d="M19 5v14"/>',
        step: '',
        check: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9"/>',
        fx: '<path d="M12 3l1.8 4.7L18.5 9l-4.7 1.8L12 15.5l-1.8-4.7L5.5 9l4.7-1.3z"/><path d="M18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'
    };
    const BTN = [
        ["fx", "Effects", () => { if (window.VLFxRack) { if (selected()) window.VLFxRack.openEffects(); else status("Tap a clip first, then Effects"); } }], null,
        ["check", "Take check", () => { const s = selected(); if (s && s.clip.quality && window.VLTakeCheck) window.VLTakeCheck.show(s.clip); else status(s ? "This take was not recorded here, so there is nothing to check" : "Tap a recorded take first"); }], null,
        ["undo", "Undo", undo], ["redo", "Redo", redo], null,
        ["split", "Split", split], ["copy", "Copy", () => copy()], ["cut", "Cut", cut], ["paste", "Paste", paste], ["del", "Delete", del], null,
        ["snap", "Snap", () => setSnap(!snapOn)], ["earlier", "Earlier", () => nudge(-1)], ["later", "Later", () => nudge(1)], ["step", "10 ms", cycleStep], null,
        ["zout", "Zoom out", () => zoomBy(1 / 1.5)], ["zin", "Zoom in", () => zoomBy(1.5)], ["fit", "Fit", fit]
    ];
    let bar = null;
    function buildBar() {
        const wrap = $(".studio-timeline-wrap");
        if (!wrap || $("#studio-editbar")) return;
        bar = document.createElement("div");
        bar.id = "studio-editbar"; bar.className = "studio-editbar"; bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Edit the take");
        BTN.forEach((b) => {
            if (!b) { const s = document.createElement("span"); s.className = "eb-sep"; bar.appendChild(s); return; }
            const el = document.createElement("button");
            el.type = "button"; el.className = "eb-btn"; el.dataset.act = b[0]; el.title = b[1]; el.setAttribute("aria-label", b[1]);
            el.innerHTML = (ICON[b[0]] ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[b[0]] + "</svg>" : "") + "<span>" + b[1] + "</span>";
            if (b[0] === "snap") el.setAttribute("aria-pressed", "false");
            if (b[0] === "earlier" || b[0] === "later") el.title = b[1] + " (nudge the picked clip)";
            el.addEventListener("click", b[2]);
            bar.appendChild(el);
        });
        wrap.parentNode.insertBefore(bar, wrap);
        refresh();
    }
    function refresh() {
        if (!bar) return;
        const s = selected();
        const on = { fx: !!s, check: !!(s && s.clip.quality), undo: undoStack.length > 0, redo: redoStack.length > 0, split: lanes().some((l) => l.clips.length), copy: !!s, cut: !!s, paste: !!clipboard && lanes().length > 0, del: !!s, earlier: !!s, later: !!s, step: !!s };
        bar.querySelectorAll(".eb-btn").forEach((b) => { if (b.dataset.act in on) b.disabled = !on[b.dataset.act]; });
        const sn = bar.querySelector('[data-act="snap"]');
        if (sn) { sn.classList.toggle("is-on", snapOn); sn.setAttribute("aria-pressed", snapOn ? "true" : "false"); sn.title = snapOn ? "Snap is on: a moved clip clicks onto the beat, the playhead and other clips" : "Snap is off: a moved clip goes exactly where you drop it"; }
        const stp = bar.querySelector('[data-act="step"]');
        if (stp) { const t = stp.querySelector("span"); if (t) t.textContent = ms(STEPS[stepI]); stp.title = "Nudge step: " + ms(STEPS[stepI]) + " (tap to switch)"; stp.setAttribute("aria-label", "Nudge step " + ms(STEPS[stepI]) + ", tap to switch"); }
    }

    document.addEventListener("keydown", (e) => {
        const panel = $("#mode-studio");
        if (!panel || panel.classList.contains("hidden")) return;
        const t = e.target;
        if (t && (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || t.isContentEditable)) return;
        const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
        if (mod && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
        else if (mod && k === "y") { e.preventDefault(); redo(); }
        else if (mod && k === "c") { if (selected()) { e.preventDefault(); copy(); } }
        else if (mod && k === "x") { if (selected()) { e.preventDefault(); cut(); } }
        else if (mod && k === "v") { if (clipboard) { e.preventDefault(); paste(); } }
        else if (!mod && (k === "delete" || k === "backspace")) { if (selected()) { e.preventDefault(); del(); } }
        else if (!mod && !e.altKey && k === "s") { e.preventDefault(); split(); }
        else if (!mod && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && selected()) { e.preventDefault(); nudge(e.key === "ArrowLeft" ? -1 : 1, !e.altKey); }
    });

    // ------------------------------------------------------------------ the beat chip: what the beat is, and a way to correct it
    const ROOTS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const SCALES = ["major", "minor", "dorian", "mixolydian", "lydian", "phrygian"];
    let chip = null, pop = null;
    const beatNow = () => (D() && D().beat) || {};

    function chipText() {
        const b = beatNow();
        if (!b.buffer) return "";
        if (b.listening) return "Listening to the beat…";
        const i = b.info;
        if (!i) return "";
        return (i.bpm ? Math.round(i.bpm) + " BPM" : "Tempo ?") + " · " + keyText(i) + (i.genre && i.genre.decided ? " · " + i.genre.label : "");
    }
    // v2.32.1: a listened key whose relative major/minor is just as possible is shown with both names ("G# major or F minor"): they are the
    // same seven notes, and which one counts as home is a judgement call that the other tools of the same kind (BandLab, Tunebat) can make differently.
    function keyText(i) {
        if (!i.key) return "Key ?";
        const k = i.key, rel = i.source && i.source.key === "listened" && Array.isArray(k.alsoFits) ? k.alsoFits.find((f) => f && f.relative && f.key && f.scale) : null;
        return rel ? k.label + " or " + rel.key + " " + String(rel.scale).toLowerCase() : k.label;
    }
    function buildChip() {
        const slot = $(".studio-beat-slot");
        if (!slot || $("#st-beat-chip")) return;
        chip = document.createElement("button");
        chip.type = "button"; chip.id = "st-beat-chip"; chip.className = "beat-chip"; chip.hidden = true;
        chip.title = "What Autopilot knows about this beat. Tap to correct it.";
        chip.addEventListener("click", togglePop);
        slot.appendChild(chip);
        paintChip();
    }
    function paintChip() {
        if (!chip) return;
        const txt = chipText();
        chip.hidden = !txt;
        chip.textContent = txt;
        chip.classList.toggle("is-listening", !!beatNow().listening);
        paintAware();
        if (pop && !pop.hidden) fillPop();
    }
    function sourceText(i, what) { const s = i.source && i.source[what]; return s === "Beat Lab" ? "from Beat Lab" : s === "set by you" ? "set by you" : "listened to"; }
    function fillPop() {
        const b = beatNow(), i = b.info;
        if (!i) { pop.hidden = true; return; }
        const k = i.key;
        pop.innerHTML =
            '<p class="bp-lead"><b>Autopilot decides from this.</b> It tunes to the key, times delay and reverb to the tempo, and places extras in the big parts. Correct anything that sounds wrong.</p>' +
            '<div class="bp-row"><label>Tempo (BPM)</label><input type="number" id="bp-bpm" min="40" max="240" step="1" value="' + (i.bpm ? Math.round(i.bpm) : "") + '"><button type="button" class="bp-mini" data-bp="half">½</button><button type="button" class="bp-mini" data-bp="double">×2</button><small>' + (i.bpm ? sourceText(i, "bpm") : "not found") + (i.tempoNote ? ". " + i.tempoNote : "") + "</small></div>" +
            '<div class="bp-row"><label>Key</label><select id="bp-root">' + ROOTS.map((r, n) => '<option value="' + r + '"' + (k && k.rootPc === n ? " selected" : "") + ">" + r + "</option>").join("") + '</select><select id="bp-scale">' + SCALES.map((s) => '<option value="' + s + '"' + (k && k.scale === s ? " selected" : "") + ">" + s + "</option>").join("") + "</select><small>" + (k ? sourceText(i, "key") : "not found") + "</small></div>" +
            (i.genre && i.genre.decided ? '<div class="bp-row"><label>Style</label><span>' + i.genre.label + "</span></div>" : "") +
            (i.sections && i.sections.length ? '<div class="bp-row"><label>Big parts</label><span>' + i.sections.length + " found</span></div>" : "") +
            '<div class="bp-actions"><button type="button" class="eb-primary" id="bp-apply">Use this</button><button type="button" class="bp-mini" id="bp-close">Close</button></div>';
        pop.querySelectorAll("[data-bp]").forEach((x) => x.addEventListener("click", () => { const f = $("#bp-bpm", pop); const v = +f.value; if (v) f.value = Math.round(x.dataset.bp === "half" ? v / 2 : v * 2); }));
        $("#bp-apply", pop).addEventListener("click", () => {
            api().setBeatInfo(+$("#bp-bpm", pop).value, $("#bp-root", pop).value + " " + $("#bp-scale", pop).value);
            pop.hidden = true;
            status("Autopilot will use " + Math.round(beatNow().info.bpm) + " BPM · " + beatNow().info.key.label);
        });
        $("#bp-close", pop).addEventListener("click", () => { pop.hidden = true; });
    }
    function togglePop() {
        if (!beatNow().info) return;
        if (!pop) { pop = document.createElement("div"); pop.className = "beat-pop"; pop.hidden = true; (chip.closest(".studio-toolbar") || chip.parentNode).appendChild(pop); }
        pop.hidden = !pop.hidden;
        if (!pop.hidden) fillPop();
    }

    // The Auto tab says what Autopilot is working from
    function paintAware() {
        const host = $("#fx-aware");
        if (!host) return;
        const b = beatNow();
        if (!b.buffer) { host.innerHTML = "<b>Autopilot:</b> load a beat and it will read the tempo, key and style first, then decide."; return; }
        if (b.listening) { host.innerHTML = "<b>Autopilot:</b> listening to the beat…"; return; }
        const i = b.info;
        if (!i) { host.textContent = ""; return; }
        host.innerHTML = "<b>Autopilot is working from your beat:</b> " + chipText() + (i.sections && i.sections.length ? " · " + i.sections.length + " big part" + (i.sections.length > 1 ? "s" : "") : "") +
            ". Tuning follows the key, delay and reverb follow the tempo and style. <button type=\"button\" class=\"link-button\" id=\"fx-aware-fix\">Not right? Correct it</button>";
        const fix = $("#fx-aware-fix", host);
        if (fix) fix.addEventListener("click", () => { if (chip) { chip.scrollIntoView({ block: "nearest" }); togglePop(); } });
    }

    window.addEventListener("vl-beat-info", paintChip);
    // v2.85.0 drag a picked clip's edge. `dl` / `dr` are seconds moved; what was trimmed off can be dragged back until the app closes
    const whole = new WeakMap();
    function trim(laneId, clipId, dl, dr) {
        const f = find(laneId, clipId); if (!f) return;
        const lane = f.lane, clip = f.clip, src = whole.get(clip.buffer) || { buffer: clip.buffer, from: 0 };
        const from = Math.max(0, src.from + dl), to = Math.min(src.buffer.duration, src.from + clip.duration + dr);
        if (to - from < 0.1) return;
        checkpoint();
        const buf = slice(src.buffer, from, to); whole.set(buf, { buffer: src.buffer, from });
        const made = Object.assign({}, clip, { buffer: buf, duration: buf.duration, start: Math.max(0, clip.start + (from - src.from)) });
        ["original", "dry", "dryLog", "blob", "file"].forEach((k) => delete made[k]);
        lane.clips[lane.clips.indexOf(clip)] = made; clearSel(); redraw();
    }
    function shift(laneId, clipId, sec) {
        const f = find(laneId, clipId); if (!f) return;
        checkpoint(); f.lane.clips[f.lane.clips.indexOf(f.clip)] = Object.assign({}, f.clip, { start: Math.max(0, f.clip.start + sec) }); clearSel(); redraw();
    }
    window.VLEdit = { shift, trim, checkpoint, undo, redo, split, splitAt, copy, cut, paste, del, paintAware, moveClip, nudge, snapOn: () => snapOn, setSnap, get clipboard() { return clipboard; } };

    function init() {
        buildBar(); buildChip(); bindZoomGestures();
        setInterval(refresh, 400);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
