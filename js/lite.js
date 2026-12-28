"use strict";
/* Test length (v2.45.1). A phone can close the page when a whole song is loaded: Autopilot works on copies of every take and peaks at about
   1.2 to 1.5 GB for a 2.5-minute song, and runs for minutes. "Test length" cuts every file you load to its first 60 or 90 seconds, so a phone can
   finish a run and you can judge the result; the whole song is the default and stays what the desktop app does. The vocal(s) and the beat are cut
   at the same point, so they stay in step. It applies to files loaded after you change it. */
(function (root) {
    const KEY = "vl-test-len", CHOICES = [[0, "Whole song"], [60, "First 60 s"], [90, "First 90 s"]];
    const get = () => { try { return Math.max(0, Number(localStorage.getItem(KEY)) || 0); } catch (e) { return 0; } };
    const set = (v) => { try { localStorage.setItem(KEY, String(Math.max(0, Number(v) || 0))); } catch (e) { /* private mode */ } };
    // buffer -> buffer (the same one when no cut is needed)
    function trim(ctx, buffer) {
        const sec = get();
        if (!buffer || !sec || buffer.duration <= sec + 0.5) return buffer;
        const n = Math.round(sec * buffer.sampleRate), out = ctx.createBuffer(buffer.numberOfChannels, n, buffer.sampleRate);
        for (let c = 0; c < buffer.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(0, n), c);
        return out;
    }
    function build() {
        const make = () => {
            const wrap = document.createElement("label");
            wrap.className = "vl-lite"; wrap.title = "Cuts every file you load to its first 60 or 90 seconds, so a phone can finish. Whole song = no cut. Applies to files loaded after you change it.";
            wrap.style.cssText = "display:inline-flex;gap:.5rem;align-items:center;margin:.5rem 0;font-size:.9rem;opacity:.95";
            const sp = document.createElement("span"); sp.textContent = "Test length:";
            const sel = document.createElement("select"); sel.setAttribute("aria-label", "Test length: cut loaded files to the first seconds");
            CHOICES.forEach(([v, t]) => { const o = document.createElement("option"); o.value = String(v); o.textContent = t; if (v === get()) o.selected = true; sel.appendChild(o); });
            sel.addEventListener("change", () => { set(sel.value); document.querySelectorAll(".vl-lite select").forEach((x) => { x.value = sel.value; }); });
            wrap.appendChild(sp); wrap.appendChild(sel);
            const sp2 = document.createElement("span"); sp2.textContent = "Clarity:"; sp2.style.marginLeft = "1rem"; sp2.title = "How forward and bright the voice is made in the final mix. Auto is gentle; More and Most lift presence and air, and add a little more of the harmonic lift. Applies the next time you mix.";
            const sel2 = document.createElement("select"); sel2.setAttribute("aria-label", "Clarity of the voice in the final mix");
            [[0, "Auto"], [1, "More"], [2, "Most"]].forEach(([v, t]) => { const o = document.createElement("option"); o.value = String(v); o.textContent = t; if (v === getC()) o.selected = true; sel2.appendChild(o); });
            sel2.addEventListener("change", () => { setC(sel2.value); document.querySelectorAll(".vl-lite select[aria-label^=Clarity]").forEach((x) => { x.value = sel2.value; }); });
            wrap.appendChild(sp2); wrap.appendChild(sel2); return wrap;
        };
        const a = document.getElementById("start-alignment-button"); if (a && a.parentNode && !document.querySelector("#start-alignment-button ~ .vl-lite, .vl-lite")) a.parentNode.insertBefore(make(), a);
        const v = document.getElementById("studio-voice-kind"); if (v) { const host = v.closest("label") || v; if (host.parentNode && host.parentNode.querySelectorAll(".vl-lite").length === 0) host.parentNode.insertBefore(make(), host); }
    }
    // Clarity (v2.46.1): 0 Auto, 1 More, 2 Most. How forward and bright the voice is made in the final mix (tone-guard floor, harmonic lift, presence at 3 kHz, air).
    const CK = "vl-clarity", getC = () => { try { return Math.max(0, Math.min(2, Number(localStorage.getItem(CK)) || 0)); } catch (e) { return 0; } }, setC = (v) => { try { localStorage.setItem(CK, String(Math.max(0, Math.min(2, Number(v) || 0)))); } catch (e) { /* private mode */ } };
    root.VLLite = { get seconds() { return get(); }, set, trim, choices: CHOICES, get clarity() { return getC(); }, setClarity: setC };
    if (typeof document !== "undefined") { if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build(); }
})(typeof window !== "undefined" ? window : globalThis);
