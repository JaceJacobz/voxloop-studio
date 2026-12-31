/* Voxloop Studio: the project page, and one clear panel for automatic vocal effects and finishing. */
(function () {
    "use strict";
    const $ = (s, r) => r.querySelector(s);
    const api = () => window.VLDAW.api, toast = (t) => window.VLUI && window.VLUI.toast(t);
    function page(html) {
        const p = document.createElement("section"); p.className = "vl-page";
        p.innerHTML = '<button type="button" class="vl-x">Back</button>' + html;
        $(".vl-x", p).onclick = () => p.remove(); document.body.append(p); return p;
    }
    // v2.87.0: after mastering, leave a player and a button on screen, so the file is never lost to a blocked automatic download
    function offer(after, channels, sr, name) {
        const buf = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: sr }); channels.forEach((c, i) => buf.copyToChannel(c, i));
        const out = api().audioBufferToWav(buf), url = URL.createObjectURL(out instanceof Blob ? out : new Blob([out], { type: "audio/wav" }));
        let box = document.getElementById("vl-result"); if (box) box.remove();
        box = document.createElement("div"); box.id = "vl-result";
        box.innerHTML = '<p>Your master is ready.</p><audio controls></audio><a class="vl-save">Save the file</a>';
        box.querySelector("audio").src = url; const a = box.querySelector("a"); a.href = url; a.download = name.replace(/[\\/:*?"<>|]+/g, " ") + ".wav";
        after.after(box); box.scrollIntoView({ block: "center" }); a.click();
    }
    function download(channels, sr, name) {
        const buf = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: sr });
        channels.forEach((c, i) => buf.copyToChannel(c, i));
        const out = api().audioBufferToWav(buf), a = document.createElement("a");
        a.href = URL.createObjectURL(out instanceof Blob ? out : new Blob([out], { type: "audio/wav" })); a.download = name.replace(/[\\/:*?"<>|]+/g, " ") + ".wav"; a.click();
    }
    const master = (ch, sr) => window.VLStudio.master(ch, sr, { targetLufs: -12 }).channels;
    async function songMix() {                                  // the beat plus the lanes at their Studio levels
        const snap = api().snapshotProject(), vox = snap.lanes.some((l) => l.clips.length) ? await api().renderMix() : null, beat = snap.beat && snap.beat.buffer;
        const sr = (vox || beat).sampleRate, len = Math.max(vox ? vox.length : 0, beat ? Math.ceil(beat.duration * sr) : 0);
        const o = new OfflineAudioContext(2, len, sr);
        [vox, beat].forEach((b) => { if (!b) return; const s = o.createBufferSource(); s.buffer = b; s.connect(o.destination); s.start(); });
        const r = await o.startRendering(); return { sr, channels: [r.getChannelData(0), r.getChannelData(1)] };
    }
    async function show(id) {
        const m = (await window.VLDrafts.list()).find((x) => x.id === id); if (!m) return;
        const song = m.kind === "song", s = m.summary || {};
        const p = page('<label>Name<input class="vl-name" maxlength="80"></label><p class="vl-info"></p><button type="button" class="vl-go">' + (song ? "Open in Studio" : "Open in Beat Lab") + "</button>" +
            (song ? '<button type="button" data-d="mix">Download mix</button><button type="button" data-d="master">Download mastered</button>' : "") + '<button type="button" class="vl-del">Delete project</button>');
        const name = $(".vl-name", p); name.value = m.name;
        if (song && window.VLMasters) window.VLMasters.get(id).then((m) => {
            if (!m) return;
            const url = URL.createObjectURL(m.blob), box = document.createElement("div"); box.id = "vl-result";
            box.innerHTML = "<p></p><audio controls></audio><a class='vl-save'>Save the master</a>";
            box.querySelector("p").textContent = "Finished master from " + new Date(m.at).toLocaleString() + ". Changes made after that are not in it.";
            box.querySelector("audio").src = url; const a = box.querySelector("a"); a.href = url; a.download = (name.value || "song") + " (master).wav";
            $(".vl-go", p).before(box);
        }).catch((e) => console.warn(e));
        if (song && window.VLHistory) window.VLHistory.list(id).then((all) => {
            if (!all.length) return;
            const box = document.createElement("div"); box.innerHTML = "<h3>History</h3><p>Go back to how the song was. What you have now is kept as a version too.</p>";
            all.forEach((v, i) => {
                const b = document.createElement("button"); b.type = "button"; b.className = "vl-ver";
                b.textContent = new Date(v.at).toLocaleString() + " · " + v.tracks + (v.tracks === 1 ? " track" : " tracks") + (i ? "" : " (latest)");
                b.onclick = async () => { p.remove(); if (!(await window.VLDrafts.newSong())) return; await window.VLDrafts.open(id); if (await window.VLHistory.restore(id, v.at)) toast("Went back to that version."); };
                box.append(b);
            });
            p.append(box);
        }).catch((e) => console.warn(e));
        name.onchange = async () => { await window.VLDrafts.rename(id, name.value); toast("Name saved"); };
        $(".vl-info", p).textContent = [song ? "Song" : "Beat", s.bpm ? s.bpm + " BPM" : "", s.key || "", "edited " + new Date(m.updatedAt).toLocaleString()].filter(Boolean).join(" · ");
        const load = async () => { if (song && !(await window.VLDrafts.newSong())) return false; await window.VLDrafts.open(id); return true; };
        $(".vl-go", p).onclick = async () => { p.remove(); await load(); };
        p.querySelectorAll("[data-d]").forEach((b) => b.onclick = async () => {
            b.disabled = true; toast("Preparing your download…");
            try {
                if (!(await load())) return;
                const mix = await songMix(); download(b.dataset.d === "master" ? master(mix.channels, mix.sr) : mix.channels, mix.sr, name.value + (b.dataset.d === "master" ? " (mastered)" : " (mix)"));
            } catch (e) { console.warn(e); toast("Could not make the download: " + e.message); } finally { b.disabled = false; }
        });
        $(".vl-del", p).onclick = (e) => {
            if (e.target.dataset.sure) { window.VLDrafts.drop(id).then(() => { if (window.VLMasters) window.VLMasters.drop(id); p.remove(); toast("Project deleted"); }); }
            else { e.target.dataset.sure = "1"; e.target.textContent = "Tap again to delete for good"; }
        };
    }
    function panel() {
        const rows = [["echo", "Echo on line endings", "A few line endings repeat softly."], ["harmony", "Soft harmony", "A quiet higher voice on your biggest lines. Needs the beat’s key."], ["match", "Match voices", "With two or more raw singers, brings them to the same level."]];
        const p = page("<h2>Extras for your song</h2><p>Tick what you want, then tap <b>Send mix to Pipeline</b>. You will hear them in the finished song.</p>" +
            rows.map((r) => '<label class="vl-extra"><input type="checkbox" data-x="' + r[0] + '"><span><b>' + r[1] + "</b><small>" + r[2] + "</small></span></label>").join(""));
        const now = window.VLExtras.get();
        p.querySelectorAll("[data-x]").forEach((i) => { i.checked = now[i.dataset.x]; i.onchange = () => window.VLExtras.set(i.dataset.x, i.checked); });
    }
    // v2.63.0: how much to turn the vocal so it sits level with the beat while it sings (at most 9 dB either way)
    function vocalGain(voice, beat) {
        const v = voice.getChannelData(0), b = beat.getChannelData(0), h = Math.round(voice.sampleRate / 2), f = [];
        for (let s = 0; s + h <= Math.min(v.length, b.length); s += h) {
            let x = 0, y = 0; for (let i = s; i < s + h; i++) { x += v[i] * v[i]; y += b[i] * b[i]; }
            f.push([x, y]);
        }
        const top = Math.max(0, ...f.map((q) => q[0]));
        const r = f.filter((q) => q[0] > top * 0.01 && q[1] > 0).map((q) => 10 * Math.log10(q[1] / q[0])).sort((p, q) => p - q);
        if (!r.length) return 1;
        return Math.pow(10, Math.max(-9, Math.min(9, r[r.length >> 1])) / 20);
    }
    // v2.62.0: one choice on the Pipeline upload screen. Master only = beat + finished vocal as they are, then mastered
    function finishChoice() {
        const sec = document.getElementById("upload-section"), grid = sec && sec.querySelector(".upload-grid"); if (!grid) return;
        const box = document.createElement("div"); box.className = "vl-finish";
        box.innerHTML = '<div class="vl-opts" hidden><label><input type="checkbox" data-o="balance"> Balance vocal and beat</label><label><input type="checkbox" data-o="loud" checked> Compression and loudness</label><label><input type="checkbox" data-o="noise"> Remove background noise from the vocal</label><label>Move vocal <select data-o="nudge"><option value="-100">100 ms earlier</option><option value="-50">50 ms earlier</option><option value="-25">25 ms earlier</option><option value="0" selected>Keep where it is</option><option value="25">25 ms later</option><option value="50">50 ms later</option><option value="100">100 ms later</option></select></label></div><label>What should Voxloop do?<select><option value="full">Full: clean, tune, mix and master</option><option value="mix">Mix only</option><option value="master">Master only (vocal already finished)</option></select></label><button type="button" hidden>Master and download</button>';
        grid.before(box); grid.after(box.querySelector("button"));
        const sel = $("select:not([data-o])", box), go = grid.nextElementSibling;
        sel.onchange = () => {
            const only = sel.value === "master"; $(".vl-opts", box).hidden = !only; window.VLFinishMode = only ? "full" : sel.value; go.hidden = !only; sec.classList.toggle("vl-masteronly", only);
            const auto = document.querySelector("#autopilot-card input[type=checkbox]");      // Autopilot must not start tuning a finished vocal
            if (auto && only === auto.checked) auto.click();
        };
        go.onclick = async () => {
            const files = ["vocal-input", "beat-input"].map((i) => document.getElementById(i).files[0]);
            if (!files[0] || !files[1]) { toast("Choose the finished vocal and the beat first."); return; }
            go.disabled = true; toast("Mastering…");
            try {
                const ctx = new AudioContext(), bufs = [];
                for (const f of files) bufs.push(await ctx.decodeAudioData(await f.arrayBuffer()));
                const sr = ctx.sampleRate; ctx.close();
                const o = new OfflineAudioContext(2, Math.max(bufs[0].length, bufs[1].length), sr);
                const loud = $('[data-o="loud"]', box).checked, k = $('[data-o="balance"]', box).checked ? vocalGain(bufs[0], bufs[1]) : 1;
                if ($('[data-o="noise"]', box).checked) {
                    const v = bufs[0], ch = []; for (let c = 0; c < v.numberOfChannels; c++) ch.push(v.getChannelData(c).slice());
                    const d = createDenoiseEngine().process(ch, v.sampleRate, { maxReductionDb: 7, pauseReductionDb: 12, oversubtract: 1.25, cleanBelowDb: -55, cleanGapDb: 38 });
                    window.VLNoiseReport = { applied: d.applied, noiseDb: d.noiseDb, reductionDb: d.reductionDb, reason: d.reason };
                    if (d.applied) (d.channels || ch).forEach((x, c) => v.copyToChannel(x, c));
                }
                bufs.forEach((b, i) => { const n = o.createBufferSource(), g = o.createGain(); n.buffer = b; g.gain.value = i ? 1 : k; n.connect(g); g.connect(o.destination); const move = i ? 0 : Number($('[data-o="nudge"]', box).value) / 1000; if (move < 0) n.start(0, -move); else n.start(move); });
                const r = await o.startRendering();
                const mix = [r.getChannelData(0), r.getChannelData(1)];
                offer(go, loud ? master(mix, sr) : window.VLStudio.master(mix, sr, { targetLufs: -12, glue: false, tidyLowEnd: false, maxLimiterDb: 2 }).channels, sr, files[0].name.replace(/\.[^.]+$/, "") + " (mastered)");
            } catch (e) { console.warn(e); toast("Could not master those files."); } finally { go.disabled = false; }
        };
    }
    window.VLProject = { show };
    window.addEventListener("load", () => {
        finishChoice();
        const b = document.createElement("button"); b.type = "button"; b.className = "vl-fxbtn"; b.textContent = "Extras"; b.onclick = panel; document.body.append(b);
    });
})();
