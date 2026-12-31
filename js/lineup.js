/* Voxloop Studio: line a take up with the beat by ear (works whatever delay the phone reports), show silent tracks. */
(function () {
    "use strict";
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const snap = () => window.VLDAW.api.snapshotProject();
    function lineUp(laneId, clipId) {
        const s = snap(), lane = s.lanes.find((l) => String(l.id) === laneId), clip = lane && lane.clips.find((c) => String(c.id) === clipId);
        if (!clip || !s.beat || !s.beat.buffer) { if (window.VLUI) window.VLUI.toast("Load a beat and pick a take first."); return; }
        const ctx = window.VLDAW.api.ensureCtx(), v = clip.buffer.getChannelData(0); let first = 0; while (first < v.length && Math.abs(v[first]) < 0.05) first++;
        const from = Math.max(0, clip.start + first / clip.buffer.sampleRate - 1), LEN = 6;
        let ms = 0, nodes = [], timer = 0;
        const stop = () => { clearInterval(timer); nodes.forEach((n) => { try { n.stop(); } catch (e) { /* ended */ } }); nodes = []; };
        const once = () => {
            const t = ctx.currentTime + 0.05, at = from - (clip.start + ms / 1000);       // where in the take the loop begins
            const b = ctx.createBufferSource(); b.buffer = s.beat.buffer; b.connect(ctx.destination); b.start(t, Math.min(from, s.beat.buffer.duration - 0.1), LEN);
            const a = ctx.createBufferSource(); a.buffer = clip.buffer; a.connect(ctx.destination); a.start(t + Math.max(0, -at), Math.max(0, at), LEN - Math.max(0, -at)); nodes = [a, b];
        };
        const play = () => { stop(); ctx.resume(); once(); timer = setInterval(() => { once(); }, LEN * 1000); };
        const back = mk("div", "lane-pop-back"), box = mk("div", "lane-pop"), read = mk("p", "lineup-read");
        const slider = mk("input"); slider.type = "range"; slider.min = -700; slider.max = 700; slider.step = 10; slider.value = 0; slider.setAttribute("aria-label", "Move voice earlier or later");
        const say = () => { read.textContent = ms === 0 ? "Not moved" : Math.abs(ms) + " ms " + (ms < 0 ? "earlier" : "later"); };
        slider.oninput = () => { ms = Number(slider.value); say(); }; slider.onchange = play;
        box.append(mk("h3", "", "Line up your voice"), mk("p", "", "Listen, then slide until your voice sits on the beat. Left is earlier, right is later."), slider, read);
        const row = mk("div", "lane-pop-row"), btn = (t, fn, cls) => { const x = mk("button", cls || "", t); x.type = "button"; x.onclick = fn; row.append(x); };
        const close = () => { stop(); back.remove(); };
        btn("Play", play); btn("Cancel", close);
        btn("Save", () => {
            close(); if (!ms) return;
            window.VLEdit.shift(laneId, clipId, ms / 1000);
            try { const S = window.VLSettings; if (S && S.set) { S.set("offsetMs", Math.max(-500, Math.min(500, (S.get("offsetMs") || 0) + ms))); if (window.VLUI) window.VLUI.toast("Saved. Your next takes will be moved the same way."); } } catch (e) { console.warn(e); }
        }, "lane-pop-done");
        box.append(row); back.append(box); document.body.append(back); say(); play();
    }
    window.VLLineUp = lineUp;
    // picked clip: offer it in the floating bar
    function button() {
        const bar = document.getElementById("studio-editbar"); if (!bar || bar.querySelector(".eb-line")) return;
        const b = mk("button", "eb-btn eb-line", "Line up"); b.type = "button";
        b.onclick = () => { const c = document.querySelector(".studio-clip .fx-sel-box"); if (c) { const el = c.closest(".studio-clip"); lineUp(el.dataset.laneId, el.dataset.clipId); } };
        bar.prepend(b);
    }
    // silent tracks look silent, and one tap turns solo off
    function silent() {
        const rows = [...document.querySelectorAll(".studio-lane")], on = (r, a) => !!r.querySelector('[data-act="' + a + '"][aria-pressed="true"]'), anySolo = rows.some((r) => on(r, "solo"));
        rows.forEach((r) => { const q = on(r, "mute") || (anySolo && !on(r, "solo")); if (r.classList.contains("is-silent") !== q) r.classList.toggle("is-silent", q); });
        let chip = document.getElementById("vl-solo");
        if (anySolo && !chip) {
            chip = mk("button", "", "Solo is on: other tracks are silent. Tap to turn off"); chip.id = "vl-solo"; chip.type = "button";
            chip.onclick = () => { document.querySelectorAll('.studio-lane [data-act="solo"][aria-pressed="true"]').forEach((x) => x.click()); };
            const mini = document.querySelector(".studio-mini"); if (mini) mini.after(chip);
        } else if (!anySolo && chip) chip.remove();
    }
    window.addEventListener("load", () => { new MutationObserver(() => { button(); silent(); }).observe(document.body, { childList: true, subtree: true }); });
})();
// v2.88.0: leave Autopilot's question screens for the Studio at any time
(function () {
    "use strict";
    const add = () => {
        const deck = document.getElementById("ap-deck"); if (!deck || deck.querySelector(".vl-back-studio")) return;
        const b = document.createElement("button"); b.type = "button"; b.className = "vl-back-studio"; b.textContent = "Back to Studio";
        b.addEventListener("click", () => {
            if (window.VLAutopilot) window.VLAutopilot.cancel();
            const answer = deck.querySelector(".apd-card.is-in button.primary-button, .apd-card.is-in button[class*='primary']");      // lets the waiting question finish
            if (answer) answer.click();
            setTimeout(() => { if (window.VLDAW) window.VLDAW.setMode("studio"); }, 400);
        });
        deck.append(b);
    };
    window.addEventListener("load", () => new MutationObserver(add).observe(document.body, { childList: true, subtree: true }));
})();
