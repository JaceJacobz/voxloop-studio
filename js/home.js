/* Voxloop Studio: the Projects home (the Drafts screen, shown first), a bottom tab bar, and a way back from the Studio. */
(function () {
    "use strict";
    const go = (m) => window.VLDAW && window.VLDAW.setMode(m);
    const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; };
    function init() {
        const list = document.getElementById("mode-drafts");
        if (!list || !window.VLDAW || !window.VLDrafts) return;
        const hero = el(`<div class="home-new">
            <button type="button" class="home-main" data-a="song">Start new song</button>
            <button type="button" data-a="beat">Make a beat</button>
            <button type="button" data-a="finish">Finish a vocal</button></div>`);
        hero.addEventListener("click", async (e) => {
            const a = e.target.dataset && e.target.dataset.a;
            if (a === "song") { if (await window.VLDrafts.newSong()) go("studio"); }
            else if (a === "beat") go("beatlab");
            else if (a === "finish") go("pipeline");
        });
        const home = el(`<section id="vl-home" aria-label="Home"><header><img src="logo-mark.png" alt=""><strong>Voxloop</strong><button type="button" class="home-gear" aria-label="Settings" title="Settings"></button></header>
            <h1>Make your next song</h1><p>Record, tune and finish your vocals in one place.</p><div class="home-slot"></div>
            <div class="home-row"><h2>Recent projects</h2><button type="button" class="home-all">See all</button></div><div class="home-recent"></div></section>`);
        hero.querySelector(".home-main").innerHTML = "Start new song<small>Load a beat and record</small>";
        hero.querySelector('[data-a="beat"]').innerHTML = "Make a beat<small>Beat Lab</small>";
        hero.querySelector('[data-a="finish"]').innerHTML = "Finish a vocal<small>Tune, mix, master</small>";
        home.querySelector(".home-slot").append(hero);
        home.querySelector(".home-all").addEventListener("click", () => go("drafts"));
        document.body.append(home);
        home.querySelector(".home-gear").addEventListener("click", () => go("settings"));
        const brand = document.querySelector(".top-bar [class*=brand]"); if (brand) { brand.style.cursor = "pointer"; brand.title = "Home"; brand.addEventListener("click", () => { showHome(true); paint(); }); }
        const recent = async () => {
            const box = home.querySelector(".home-recent"); let all = [];
            try { all = await window.VLDrafts.list(); } catch (e) { box.textContent = "Projects cannot be kept in this browser."; return; }
            box.textContent = all.length ? "" : "Your saved songs and beats will show here.";
            all.slice(0, 4).forEach((m) => {
                const b = el('<button type="button" class="home-item"><strong></strong><small></small></button>');
                b.firstChild.textContent = m.name;
                b.lastChild.textContent = (m.kind === "beat" ? "Beat" : "Song") + " · " + new Date(m.updatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" });
                b.addEventListener("click", async () => { await window.VLProject.show(m.id); });
                box.append(b);
            });
        };
        window.addEventListener("vl-drafts-changed", recent);
        const showHome = (on) => { home.hidden = !on; if (on) { document.body.dataset.vlMode = "home"; recent(); } };
        const h = list.querySelector("h1,h2"); if (h) h.textContent = "Projects";
        const bar = el(`<nav class="home-tabs" aria-label="Main">${[["home", "Home"], ["drafts", "Projects"], ["studio", "Studio"], ["beatlab", "Beat Lab"], ["pipeline", "Pipeline"], ["settings", "Settings"]]
            .map(([m, n]) => `<button type="button" data-m="${m}">${n}</button>`).join("")}</nav>`);
        bar.addEventListener("click", (e) => { const m = e.target.dataset.m; if (!m) return; if (m === "home") { showHome(true); paint(); } else go(m); });
        const back = el('<button type="button" class="home-back" aria-label="Back to projects">Back to projects</button>');
        back.addEventListener("click", async () => { await window.VLDrafts.keep(); go("drafts"); });
        bar.prepend(el('<div class="side-brand"><img src="logo-mark.png" alt=""><span>Voxloop</span></div>'));
        document.body.append(bar, back);
        const paint = () => {
            const m = document.body.dataset.vlMode;
            bar.querySelectorAll("button").forEach((b) => b.classList.toggle("is-on", b.dataset.m === m));
        };
        const set = window.VLDAW.setMode;
        document.querySelectorAll('header .mode-btn[data-mode="drafts"]').forEach((b) => { const t = [...b.childNodes].find((n) => n.textContent.trim() === "Drafts"); if (t) t.textContent = "Projects"; });
        window.VLDAW.setMode = function (m) { home.hidden = true; const r = set.apply(this, arguments); document.body.dataset.vlMode = m; paint(); const t = document.getElementById("nav-current"); if (t && m === "drafts") t.textContent = "Projects"; if (m === "drafts") window.VLDrafts.render(); return r; };
        document.addEventListener("click", (e) => setTimeout(() => {
            if (!home.hidden) { if (!e.target.closest || !e.target.closest(".mode-btn")) return; home.hidden = true; }          // the menu and the app's own buttons switch screens too
            const on = document.querySelector(".mode-btn.is-active"), shown = list.offsetParent !== null;
            document.body.dataset.vlMode = shown ? "drafts" : on ? on.dataset.mode : ""; paint();
        }, 50));
        showHome(true); paint();
    }
    window.addEventListener("load", () => setTimeout(init, 0));
})();
