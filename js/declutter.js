/* Voxloop Studio: only what is needed stays on screen. Edit tools appear for a picked clip; the rest is under More. */
(function () {
    "use strict";
    const $ = (s, r) => (r || document).querySelector(s);
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const label = (b) => (b.textContent.trim() || b.getAttribute("aria-label") || b.title || "").replace(/\s+/g, " ").slice(0, 40);
    function sheet(title, items) {
        const back = mk("div", "lane-pop-back"), box = mk("div", "lane-pop"), close = () => back.remove();
        box.append(mk("h3", "", title));
        const grid = mk("div", "more-grid");
        items.forEach((el) => {
            if (el.tagName === "SELECT") {
                const l = mk("label", "", (el.previousElementSibling && el.previousElementSibling.textContent.trim().slice(0, 20)) || (el.previousSibling && el.previousSibling.textContent.trim().slice(0, 20)) || el.getAttribute("aria-label") || "New lane type"), c = el.cloneNode(true);
                c.removeAttribute("id"); c.value = el.value; c.onchange = () => { el.value = c.value; el.dispatchEvent(new Event("change", { bubbles: true })); }; l.append(c); box.append(l);
            } else { const b = mk("button", "", label(el)); b.type = "button"; b.disabled = el.disabled; const stays = /^(earlier|later|step)$/.test(el.dataset.act || "");        // nudging is done in several taps
                b.onclick = () => { if (!stays) close(); el.click(); if (stays) setTimeout(() => grid.querySelectorAll("button").forEach((x, i) => { const o = items.filter((q) => q.tagName !== "SELECT")[i]; x.textContent = label(o); x.disabled = o.disabled; }), 60); }; grid.append(b); }
        });
        const done = mk("button", "lane-pop-done", "Done"); done.type = "button"; done.onclick = close;
        box.append(grid, done); back.append(box); back.onclick = (e) => { if (e.target === back) close(); }; document.body.append(back);
    }
    const sendButton = () => [...document.querySelectorAll(".studio-toolbar button")].find((b) => /send/i.test(label(b)));
    function build() {
        const bar = $(".studio-toolbar"); if (!bar || $(".studio-mini")) return;
        const mini = mk("div", "studio-mini");
        const add = (text, cls, fn) => { const b = mk("button", cls, text); b.type = "button"; b.onclick = fn; mini.append(b); return b; };
        add("Load beat", "mini-beat", () => { const b = $('.studio-beat-slot button, .studio-beat-slot label'); if (b) b.click(); });
        add("＋ Track", "", () => { const b = $("#studio-add-lane"); if (b) b.click(); });
        add("Finish song", "mini-send", () => { const b = sendButton(); if (b) b.click(); });
        add("⋯ More", "", () => {
            const items = [...document.querySelectorAll(".studio-beat-slot button, .studio-toolbar-actions button, .studio-actions-row > button, .studio-toolbar select, #tr-phone, #tr-settings")].filter((e) => e !== sendButton() && e.id !== "studio-add-lane");
            const tools = [...document.querySelectorAll('.eb-btn[data-act="paste"], .eb-btn[data-act="snap"], .eb-btn[data-act="zin"], .eb-btn[data-act="zout"], .eb-btn[data-act="fit"]')];
            sheet("More", items.concat(tools));
        });
        bar.before(mini);
        const paint = () => { const has = !!(window.VLDAW && window.VLDAW.api.snapshotProject().beat && window.VLDAW.api.snapshotProject().beat.buffer); mini.classList.toggle("has-beat", has); };
        document.addEventListener("click", () => setTimeout(paint, 300)); setInterval(paint, 2000); paint();
    }
    function editBar() {                                        // shown only while a clip is picked
        const bar = $("#studio-editbar"); if (!bar) return;
        const fx = $('.eb-btn[data-act="fx"]', bar), on = !!fx && !fx.disabled;
        if (bar.classList.contains("has-sel") !== on) bar.classList.toggle("has-sel", on);
        if (!$(".eb-more", bar)) {
            const b = mk("button", "eb-btn eb-more", "⋯ More"); b.type = "button";
            b.onclick = () => sheet("This clip", [...bar.querySelectorAll('.eb-btn[data-act="paste"], .eb-btn[data-act="check"], .eb-btn[data-act="earlier"], .eb-btn[data-act="later"], .eb-btn[data-act="step"]')]);
            bar.append(b);
        }
    }
    window.addEventListener("load", () => {
        const run = () => { build(); editBar(); };
        new MutationObserver(run).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
        run();
    });
})();
// v2.83.0: a moving sign while the beat is being listened to (the animation keeps turning even when the phone is busy)
window.addEventListener("vl-beat-info", (e) => {
    let el = document.getElementById("vl-busy");
    if (e.detail && e.detail.state === "listening") {
        if (!el) { el = document.createElement("div"); el.id = "vl-busy"; el.setAttribute("role", "status"); el.innerHTML = "<i></i><span>Listening to your beat… the screen may pause for a moment.</span>"; document.body.append(el); }
    } else if (el) el.remove();
});
