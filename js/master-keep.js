/* Voxloop Studio: the finished master is kept with its project, so it plays again without re-running anything. */
(function () {
    "use strict";
    let db = null;
    const open = () => db || (db = new Promise((res, rej) => { const r = indexedDB.open("vl-masters", 1); r.onupgradeneeded = () => r.result.createObjectStore("m"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const run = async (mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction("m", mode), q = fn(t.objectStore("m")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
    const current = () => { try { return JSON.parse(localStorage.getItem("vl-active") || "{}").studio || null; } catch (e) { return null; } };
    window.VLMasters = {
        get: (id) => run("readonly", (s) => s.get(id)),
        drop: (id) => run("readwrite", (s) => s.delete(id)),
    };
    let seen = "", timer = 0;
    async function keep() {
        const a = document.getElementById("mix-download"), id = window.VLMasterFor;
        if (!a || !id || !/^(blob|data):/.test(a.getAttribute("href") || "") || a.href === seen) return;
        seen = a.href;
        try { const blob = await (await fetch(a.href)).blob(); await run("readwrite", (s) => s.put({ blob, at: Date.now() }, id)); if (window.VLUI) window.VLUI.toast("Master saved in your project."); }
        catch (e) { console.warn("master keep", e); }
    }
    document.addEventListener("click", (e) => {                 // remember which project this song is being finished from
        if (!(e.target.closest && e.target.closest(".mini-send, #studio-send, .studio-toolbar button"))) return;
        if (window.VLDrafts) window.VLDrafts.keep().then(() => { window.VLMasterFor = current(); }).catch(() => { window.VLMasterFor = null; });
    }, true);
    document.addEventListener("change", (e) => { if ((e.target.id === "vocal-input" || e.target.id === "beat-input") && e.isTrusted) window.VLMasterFor = null; }, true);
    window.addEventListener("load", () => new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(keep, 500); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["href"] }));
})();
