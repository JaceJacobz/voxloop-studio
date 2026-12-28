/* Voxloop Studio: clean lanes. Double-tap a lane's name for a pop-up (the lanes themselves never move). Also Undo/Redo beside Play, and Edit in Studio. */
(function () {
    "use strict";
    const api = () => window.VLDAW.api;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const wav = (buf, name) => { const out = api().audioBufferToWav(buf), a = mk("a"); a.href = URL.createObjectURL(out instanceof Blob ? out : new Blob([out], { type: "audio/wav" })); a.download = String(name).replace(/[\\/:*?"<>|]+/g, " ") + ".wav"; a.click(); };
    async function download(id, name) {
        const lane = api().snapshotProject().lanes.find((l) => String(l.id) === id), clips = lane ? lane.clips.filter((c) => c.buffer) : [];
        if (!clips.length) return false;
        const sr = clips[0].buffer.sampleRate, o = new OfflineAudioContext(2, Math.ceil(Math.max(...clips.map((c) => (c.start || 0) + c.buffer.duration)) * sr), sr);
        clips.forEach((c) => { const n = o.createBufferSource(); n.buffer = c.buffer; n.connect(o.destination); n.start(Math.max(0, c.start || 0)); });
        wav(await o.startRendering(), name); return true;
    }
    function popup(id) {
        const row = () => document.querySelector('.studio-lane[data-lane-id="' + id + '"]'); if (!row()) return;
        const q = (s) => row() && row().querySelector(s);
        const back = mk("div", "lane-pop-back"), box = mk("div", "lane-pop"); box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Lane settings");
        const close = () => back.remove(), field = (label, el) => { const l = mk("label", "", label); l.append(el); box.append(l); return el; };
        const change = (el, v) => { if (el) { el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); } };
        const name = field("Name", mk("input")); name.value = q(".lane-name-input") ? q(".lane-name-input").value : ""; name.maxLength = 60;
        name.onchange = () => change(q(".lane-name-input"), name.value.trim() || "Lane");
        const vol = q(".lane-vol"); if (vol) { const v = field("Volume", vol.cloneNode()); v.value = vol.value; v.onchange = () => change(q(".lane-vol"), v.value); }
        const toggles = mk("div", "lane-pop-row"); box.append(toggles);
        [["mute", "Mute"], ["solo", "Solo"]].forEach(([act, text]) => {
            const b = mk("button", "", text), paint = () => b.classList.toggle("is-on", !!(q('[data-act="' + act + '"]') && q('[data-act="' + act + '"]').getAttribute("aria-pressed") === "true"));
            b.type = "button"; b.onclick = () => { const t = q('[data-act="' + act + '"]'); if (t) t.click(); paint(); }; paint(); toggles.append(b);
        });
        row().querySelectorAll("select[data-act]").forEach((s) => {
            const copy = s.cloneNode(true), words = { level: "Mix level", srcmode: "Source", tunemode: "Tuning", dblmode: "Doubles", harmony: "Harmony", adlibstyle: "Style" };
            copy.value = s.value; field(words[s.dataset.act] || "Setting", copy);
            copy.onchange = () => change(q('select[data-act="' + s.dataset.act + '"]'), copy.value);
        });
        const actions = mk("div", "lane-pop-row"); box.append(actions);
        const button = (text, fn) => { const b = mk("button", "", text); b.type = "button"; b.onclick = () => fn(b); actions.append(b); };
        button("Download audio", async (b) => { try { if (!(await download(id, name.value))) b.textContent = "Nothing recorded yet"; } catch (e) { console.warn(e); b.textContent = "Could not download"; } });
        if (q('[data-act="del"]')) button("Remove lane", () => { const t = q('[data-act="del"]'); close(); if (t) t.click(); });
        const done = mk("button", "lane-pop-done", "Done"); done.type = "button"; done.onclick = close; box.append(done);
        back.onclick = (e) => { if (e.target === back) close(); };
        back.append(box); document.body.append(back);
    }
    let last = 0, lastId = null;
    document.addEventListener("click", (e) => {                 // two taps on the name area within 0.4 s
        const head = e.target.closest && e.target.closest(".studio-lane[data-lane-id] .studio-lane-head");
        if (!head || e.target.closest("button, select, .lane-vol")) return;
        const id = head.parentNode.dataset.laneId, now = Date.now();
        if (id === lastId && now - last < 400) { last = 0; popup(id); } else { last = now; lastId = id; }
    }, true);
    // the finished song as separate lanes: your processed voice, its space, and the beat
    async function editFinished(btn) {
        const s = window.VLStems;
        if (!s) { btn.textContent = "Run the mix once, then try again"; return; }
        if (window.VLDrafts && !(await window.VLDrafts.newSong())) return;
        const ctx = api().ensureCtx(), buf = (ch) => { const b = ctx.createBuffer(ch.length, ch[0].length, s.sr); ch.forEach((c, i) => b.copyToChannel(c, i)); return b; };
        const lane = (name, color, ch) => { const b = buf(ch), id = "fin-" + name.replace(/\W+/g, "") + Date.now(); return { id, name, type: "other", color, armed: false, muted: false, mixLevel: "keep", clips: [{ id: id + "c", name, buffer: b, start: 0, duration: b.duration }] }; };
        const lanes = [lane("Your voice", "#2fcfb2", s.voice)]; if (s.space) lanes.push(lane("Ambience", "#8a63ff", s.space));
        api().restoreProject({ beat: { buffer: buf(s.beat), name: "Beat" }, lanes, melody: null, playhead: 0, zoom: api().snapshotProject().zoom });
        document.querySelectorAll('[class*="apd"], #ap-deck').forEach((d) => { if (getComputedStyle(d).position === "fixed") d.hidden = true; });
        const x = document.querySelector('[class*="fin-"] [data-close], .fin-close, .fin-back'); if (x) x.click();
        window.VLDAW.setMode("studio");
    }
    window.VLEditFinished = editFinished;
    let asked = false;          // v2.81.0: measure the delay once, before the first recording on this device
    document.addEventListener("click", (e) => {
        if (asked || !window.VLLatency || window.VLLatency.get() || !(e.target.closest && e.target.closest("#tr-record"))) return;
        asked = true; e.stopPropagation(); e.preventDefault();
        if (window.VLUI) window.VLUI.toast("First, a 10 second timing test so your voice lands on the beat. Then press record again.");
        window.VLLatency.openDialog();
    }, true);
    window.addEventListener("load", () => {
        const stop = document.getElementById("tr-stop") || document.getElementById("tr-record"); if (!stop) return;
        ["redo", "undo"].forEach((act) => {
            const b = mk("button", "tr-btn tr-undo", act === "undo" ? "↶" : "↷"); b.type = "button"; b.title = b.ariaLabel = act === "undo" ? "Undo" : "Redo";
            b.onclick = () => { const t = document.querySelector('.eb-btn[data-act="' + act + '"]'); if (t && !t.disabled) t.click(); };
            stop.parentNode.insertBefore(b, stop.parentNode.firstChild);
        });
    });
})();
