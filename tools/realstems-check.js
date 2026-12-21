#!/usr/bin/env node
/**
 * Voxloop real-stems check (v2.43.0). The unit tests use synthetic audio, so they cannot say whether Autopilot still does the right thing on a real
 * song. This runs the real app in a headless browser on a folder of real stems and asserts the things that went wrong on the first real song:
 *
 *   1. no lead take is left sounding robotic (the share of perfectly flat, on-the-note audio after Autopilot stays under the Song Doctor's limit)
 *   2. no lead take ends up FARTHER from the style target than the recording it started from
 *   3. the lead takes' loudness over the beat, after the balance trim, sits within 3 dB of each other
 *   4. the page throws no errors
 *
 * Usage:   node tools/realstems-check.js --stems /path/to/stems [--beat name-fragment] [--port 8081] [--only main] [--json out.json]
 * Stems:   WAV or MP3/M4A files in one folder, one of them the beat (its name contains "beat"). The lane type comes from the file name:
 *          adlib / harmony / tag in the name, otherwise a lead (Main) take. Needs playwright (npm i playwright) and ffmpeg (for m4a).
 * It starts its own tiny static server for the app folder (the one this file lives in). Exit code 0 = all checks passed, 1 = a check failed.
 */
"use strict";
const fs = require("fs"), path = require("path"), http = require("http");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const stemsDir = arg("stems"), only = arg("only", "all"), port = +arg("port", "8099"), jsonOut = arg("json"), beatFrag = arg("beat", "beat");
if (!stemsDir) { console.error("usage: node tools/realstems-check.js --stems DIR [--beat fragment] [--only main] [--port N] [--json out.json]"); process.exit(2); }
let chromium; try { chromium = require("playwright").chromium; } catch (e) { try { chromium = require("/opt/npm-tools/node_modules/playwright").chromium; } catch (e2) { console.error("playwright is not installed (npm i playwright)"); process.exit(2); } }
const appDir = path.resolve(__dirname, ".."), MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".wav": "audio/wav", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, r) => { let f = path.join(appDir, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html"; fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; r.end(); } else { r.setHeader("Content-Type", MIME[path.extname(f)] || "application/octet-stream"); r.end(d); } }); });

(async () => {
    const files = fs.readdirSync(stemsDir).filter((f) => /\.(wav|mp3|m4a|flac|ogg)$/i.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const beatFile = files.find((f) => f.toLowerCase().includes(beatFrag.toLowerCase()));
    if (!beatFile) { console.error("no file with '" + beatFrag + "' in its name: that is taken as the beat"); process.exit(2); }
    const typeOf = (f) => /adlib|ad-lib/i.test(f) ? "adlib" : /harmon/i.test(f) ? "harmony" : /\btag\b|[-_ ]tag/i.test(f) ? "tag" : "main";
    const stems = files.filter((f) => f !== beatFile).map((f) => ({ f, type: typeOf(f) })).filter((x) => only === "all" || x.type === only);
    if (!stems.some((x) => x.type === "main")) { console.error("no lead (Main) take found in " + stemsDir); process.exit(2); }
    await new Promise((res) => server.listen(port, res));
    const browser = await chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
    const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage();
    const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://localhost:" + port + "/index.html"); await page.waitForTimeout(1500);
    const menu = await page.$("#nav-toggle");
    if (menu && await menu.isVisible()) { await menu.click(); await page.waitForTimeout(300); await page.click('.nav-item[data-mode="studio"]'); } else await page.click('.mode-btn[data-mode="studio"]');
    await page.waitForTimeout(600);
    await page.setInputFiles("#studio-beat-input", path.join(stemsDir, beatFile));
    for (let i = 0; i < 90; i++) { if (await page.evaluate(() => VLDAW.beat && VLDAW.beat.info)) break; await page.waitForTimeout(1000); }
    for (const s of stems) {
        await page.selectOption("#studio-lane-type", s.type); await page.click("#studio-add-lane"); await page.waitForTimeout(200);
        const before = await page.evaluate(() => VLDAW.lanes.reduce((n, l) => n + l.clips.length, 0));
        await page.evaluate(() => VLDAW.api.setPlayhead(0));
        await page.setInputFiles("#studio-import-input", path.join(stemsDir, s.f));
        for (let i = 0; i < 80; i++) { if (await page.evaluate((b) => VLDAW.lanes.reduce((n, l) => n + l.clips.length, 0) > b, before)) break; await page.waitForTimeout(250); }
    }
    const t0 = Date.now(); const ran = await page.evaluate(async () => { try { return await VLStudioAutopilot.runNow(); } catch (e) { return "ERR " + e.message; } });
    const res = await page.evaluate(() => {
        const SD = VLSongDoctor, eng = VLStudio.engine, rep = VLStudioAutopilot.report, out = [];
        const style = (VLDAW.beat.info && VLDAW.beat.info.genreId) || "universal", target = SD.targetFor(style, eng.TARGET_DB, eng.BAND_CENTRES);
        const cat = (l, orig) => { let n = 0; const parts = []; l.clips.forEach((c) => { const b = orig && c.original ? c.original.buffer : c.buffer; if (b) { const d = b.getChannelData(0); parts.push(d); n += d.length; } }); const o = new Float32Array(n); let k = 0; parts.forEach((d) => { o.set(d, k); k += d.length; }); return o; };
        const worst = (dev) => { const idx = []; eng.BAND_CENTRES.forEach((f, i) => { if (f >= 250 && f <= 12700) idx.push(i); }); let w = 0; for (let k = 0; k + 2 < idx.length; k++) w = Math.max(w, (Math.abs(dev[idx[k]]) + Math.abs(dev[idx[k + 1]]) + Math.abs(dev[idx[k + 2]])) / 3); return w; };
        VLDAW.lanes.filter((l) => l.type === "main" && l.clips.some((c) => c.buffer)).forEach((l) => {
            const sr = l.clips[0].buffer.sampleRate, after = cat(l, false), before = cat(l, true), eng2 = createTuneEngine();
            const dB = SD.deviation(eng.bandSpectrum([before], sr), target.toneDb, eng.BAND_CENTRES), dA = SD.deviation(eng.bandSpectrum([after], sr), target.toneDb, eng.BAND_CENTRES);
            const ra = SD.robotScore(after, sr, { engine: eng2 }), rb = SD.robotScore(before, sr, { engine: eng2 }), rl = rep && rep.lanes.find((x) => x.lane === l.name);
            out.push({ lane: l.name, take: Array.from(new Set(l.clips.map((c) => c.name))).join("+"), robotFlatBefore: rb ? rb.flatShare : null, robotFlatAfter: ra ? ra.flatShare : null, worstBeforeDb: worst(dB), worstAfterDb: worst(dA), overBeatDb: rl && rl.overBeatDb != null ? rl.overBeatDb + (rl.balanceTrimDb || 0) : null, trimDb: rl ? rl.balanceTrimDb : null, faults: rl ? rl.faults.map((f) => f.id).join("+") : "" });
        });
        return { style, lanes: out, report: rep };
    });
    await browser.close(); server.close();
    const checks = [];
    const pct = (v) => (v == null ? "n/a" : (100 * v).toFixed(1) + "%"), lim = 0.06;
    console.log("\nstyle: " + res.style + " | Autopilot " + (ran === true ? "ran" : String(ran)) + " in " + ((Date.now() - t0) / 1000).toFixed(0) + " s\n");
    console.log("lead take".padEnd(28) + "robotic-flat before -> after".padEnd(32) + "worst tone stretch (dB) before -> after".padEnd(42) + "over beat (dB)  faults");
    res.lanes.forEach((l) => console.log(l.take.slice(0, 26).padEnd(28) + (pct(l.robotFlatBefore) + " -> " + pct(l.robotFlatAfter)).padEnd(32) + (l.worstBeforeDb.toFixed(1) + " -> " + l.worstAfterDb.toFixed(1)).padEnd(42) + (l.overBeatDb == null ? "n/a" : l.overBeatDb.toFixed(1)).padEnd(16) + l.faults));
    const sm = res.report && res.report.smoothness;
    if (sm) {
        console.log("\nsteadiness of each lead take after Autopilot (pitch wobble at vibrato speed / 8-12 Hz / 12-30 Hz in cents, loudness wobble in dB):");
        sm.takes.forEach((t) => console.log("  " + t.lane.padEnd(16) + t.vibratoCents.toFixed(1).padStart(6) + " /" + t.midCents.toFixed(1).padStart(6) + " /" + t.fastCents.toFixed(1).padStart(6) + "   " + t.loudnessDb.toFixed(2) + " dB   (" + t.voicedSec.toFixed(0) + " s of steady voice measured)"));
        sm.lessSteady.forEach((f) => console.log("  NOTE: " + f.why));
    }
    checks.push(["Autopilot ran", ran === true]);
    checks.push(["no lead take left robotic (under " + pct(lim) + " perfectly flat)", res.lanes.every((l) => l.robotFlatAfter == null || l.robotFlatAfter < lim)]);
    checks.push(["no lead take ends up farther from the style target than it started (0.5 dB allowed)", res.lanes.every((l) => l.worstAfterDb <= l.worstBeforeDb + 0.5)]);
    const ob = res.lanes.map((l) => l.overBeatDb).filter((v) => v != null);
    checks.push(["lead takes sit within 3 dB of each other over the beat (after the balance trim)" + (ob.length >= 2 ? " [" + (Math.max(...ob) - Math.min(...ob)).toFixed(1) + " dB apart]" : " [fewer than two lead takes: not applicable]"), ob.length < 2 || Math.max(...ob) - Math.min(...ob) <= 3]);
    checks.push(["the page threw no errors" + (errors.length ? " (" + errors[0].slice(0, 80) + ")" : ""), errors.length === 0]);
    console.log("");
    let bad = 0; checks.forEach(([n, ok]) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + n); });
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ result: res, checks: checks.map(([n, ok]) => ({ check: n, ok })) }, null, 1));
    console.log(bad ? "\n" + bad + " check(s) failed" : "\nall real-stems checks passed");
    process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); try { server.close(); } catch (x) { /* already closed */ } process.exit(1); });
