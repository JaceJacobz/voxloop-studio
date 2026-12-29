/* Voxloop Studio: drag a picked clip's edges; choose where several imported files go. */
(function () {
    "use strict";
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    function handles() {
        document.querySelectorAll(".trim-grip").forEach((g) => { if (!g.parentNode.querySelector(".fx-sel-box")) g.remove(); });
        const box = document.querySelector(".studio-clip .fx-sel-box"); if (!box) return;
        const clip = box.closest(".studio-clip"); if (clip.querySelector(".trim-grip") || !clip.dataset.clipId) return;
        ["l", "r"].forEach((side) => {
            const g = mk("span", "trim-grip trim-" + side); clip.append(g);
            g.addEventListener("pointerdown", (e) => {
                e.stopPropagation(); e.preventDefault(); g.setPointerCapture(e.pointerId);
                const x = e.clientX, w = clip.offsetWidth, left = parseFloat(clip.style.left) || 0;
                const track = window.VLDAW.api.snapshotProject().lanes.find((l) => String(l.id) === clip.dataset.laneId), c = track && track.clips.find((q) => String(q.id) === clip.dataset.clipId);
                if (!c) return;
                const pps = w / c.duration; let d = 0;
                g.onpointermove = (m) => { d = m.clientX - x; if (side === "l") { clip.style.left = left + d + "px"; clip.style.width = Math.max(8, w - d) + "px"; } else clip.style.width = Math.max(8, w + d) + "px"; };
                g.onpointerup = () => { g.onpointermove = g.onpointerup = null; if (Math.abs(d) < 3) return; window.VLEdit.trim(clip.dataset.laneId, clip.dataset.clipId, side === "l" ? d / pps : 0, side === "r" ? d / pps : 0); };
            });
            g.addEventListener("click", (e) => e.stopPropagation());
        });
    }
    const count = () => window.VLDAW.api.snapshotProject().lanes.reduce((n, l) => n + l.clips.length, 0);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    async function separate(input, files) {
        for (let i = 0; i < files.length; i++) {
            if (window.VLUI) window.VLUI.toast("Adding " + (i + 1) + " of " + files.length + "…");
            document.getElementById("studio-add-lane").click(); await wait(150);
            const before = count(), dt = new DataTransfer(); dt.items.add(files[i]); input.files = dt.files; input.dataset.one = "1"; input.dispatchEvent(new Event("change", { bubbles: true }));
            for (let t = 0; t < 200 && count() === before; t++) await wait(100);
        }
    }
    document.addEventListener("change", (e) => {
        const input = e.target; if (input.id !== "studio-import-input") return;
        if (input.dataset.one) { delete input.dataset.one; return; }
        const files = [...input.files]; if (files.length < 2) return;
        e.stopImmediatePropagation();
        const back = mk("div", "lane-pop-back"), box = mk("div", "lane-pop"); box.append(mk("h3", "", "Add " + files.length + " files"));
        const choose = (text, fn) => { const row = mk("div", "lane-pop-row"), b = mk("button", "", text); b.type = "button"; b.onclick = () => { back.remove(); fn(); }; row.append(b); box.append(row); };
        choose("Each on its own track", () => separate(input, files));
        choose("All on one track", () => { const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f)); input.files = dt.files; input.dataset.one = "1"; input.dispatchEvent(new Event("change", { bubbles: true })); });
        choose("Cancel", () => { input.value = ""; });
        back.append(box); document.body.append(back);
    }, true);
    window.addEventListener("load", () => new MutationObserver(handles).observe(document.body, { childList: true, subtree: true }));
})();
