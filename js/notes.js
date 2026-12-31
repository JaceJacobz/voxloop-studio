/* Voxloop Studio: a lyrics notepad that stays readable while recording, saved with the project. Also: warn when a master has tuning off. */
(function () {
    "use strict";
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    const project = () => { try { return JSON.parse(localStorage.getItem("vl-active") || "{}").studio || "new"; } catch (e) { return "new"; } };
    const read = (id) => { try { return localStorage.getItem("vl-notes:" + id) || ""; } catch (e) { return ""; } };
    const write = (id, t) => { try { if (t) localStorage.setItem("vl-notes:" + id, t); else localStorage.removeItem("vl-notes:" + id); return true; } catch (e) { return false; } };
    let panel = null, area = null, shown = "new";
    function follow() {                                     // the notes belong to the project on screen
        const id = project(); if (id === shown) return;
        if (shown === "new" && read("new") && !read(id) && window.VLDAW && !window.VLDAW.api.isEmpty()) { write(id, read("new")); write("new", ""); }      // a song just got its project
        shown = id; if (area) area.value = read(id);
    }
    function toggle() {
        if (panel) { panel.remove(); panel = area = null; document.body.classList.remove("notes-open"); return; }
        follow(); panel = mk("section", "vl-notes"); panel.setAttribute("aria-label", "Lyrics and notes");
        const head = mk("div", "vl-notes-head"), size = (d) => { const s = Math.min(34, Math.max(14, parseFloat(area.style.fontSize || 19) + d)); area.style.fontSize = s + "px"; };
        const btn = (t, label, fn) => { const b = mk("button", "", t); b.type = "button"; b.setAttribute("aria-label", label); b.onclick = fn; head.append(b); };
        head.append(mk("strong", "", "Lyrics")); btn("A−", "Smaller text", () => size(-2)); btn("A+", "Bigger text", () => size(2)); btn("Close", "Close notes", toggle);
        area = mk("textarea"); area.placeholder = "Type or paste your lyrics here. They are saved with this song."; area.style.fontSize = "19px"; area.value = read(shown);
        area.readOnly = document.body.classList.contains("is-recording");
        area.oninput = () => { if (!write(shown, area.value) && window.VLUI) window.VLUI.toast("Storage is full: notes are not being saved."); };
        panel.append(head, area); document.body.append(panel); document.body.classList.add("notes-open");
    }
    function update() {
        follow();
        if (area) { const rec = document.body.classList.contains("is-recording"); if (area.readOnly !== rec) { area.readOnly = rec; if (rec) area.blur(); } }      // no keyboard while singing
        const mini = document.querySelector(".studio-mini");
        if (mini && !mini.querySelector(".mini-notes")) { const b = mk("button", "mini-notes", "Lyrics"); b.type = "button"; b.onclick = toggle; mini.insertBefore(b, mini.lastElementChild); }
        const a = document.getElementById("mix-download"), off = !!a && /no-tune/.test(a.getAttribute("download") || ""), host = document.querySelector(".fin-player");
        let warn = document.getElementById("vl-notune");
        if (off && host && !warn) { warn = mk("p", "", "Tuning is OFF in this version. Set Tuning back on below before you save it."); warn.id = "vl-notune"; host.prepend(warn); }
        else if (!off && warn) warn.remove();
    }
    window.addEventListener("load", () => {
        new MutationObserver(update).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "download"] });
        setInterval(follow, 1500); update();
    });
    document.addEventListener("click", (e) => { if (panel && e.target.closest && e.target.closest(".home-back, .home-tabs button, .mini-send")) toggle(); }, true);
})();
