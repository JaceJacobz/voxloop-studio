/* Voxloop Studio: earlier versions of each project, so you can go back to before something broke. Audio is stored once per unique take. */
(function () {
    "use strict";
    const api = () => window.VLDAW.api, KEEP = 10;
    let db = null;
    const open = () => db || (db = new Promise((res, rej) => { const r = indexedDB.open("vl-history", 1); r.onupgradeneeded = () => { r.result.createObjectStore("versions"); r.result.createObjectStore("audio"); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const run = async (store, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
    const keyOf = (b) => { let h = 0; for (let c = 0; c < b.numberOfChannels; c++) { const x = b.getChannelData(c); for (let i = 0; i < x.length; i += 97) h = (Math.imul(h, 31) + Math.round(x[i] * 32767)) | 0; } return [b.length, b.numberOfChannels, b.sampleRate, h].join("-"); };
    async function put(b) {
        if (!b) return null; const k = keyOf(b);
        if (!(await run("audio", "readonly", (s) => s.getKey(k)))) await run("audio", "readwrite", (s) => s.put({ sr: b.sampleRate, ch: Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice()) }, k));
        return k;
    }
    async function get(k) {
        if (!k) return undefined; const a = await run("audio", "readonly", (s) => s.get(k)); if (!a) throw new Error("missing audio");
        const b = api().ensureCtx().createBuffer(a.ch.length, a.ch[0].length, a.sr); a.ch.forEach((x, c) => b.copyToChannel(x, c)); return b;
    }
    const list = async (id) => (await run("versions", "readonly", (s) => s.get(id))) || [];
    async function save(id) {
        const s = api().snapshotProject(), data = { playhead: s.playhead, zoom: s.zoom, melody: null, beat: s.beat ? Object.assign({}, s.beat, { buffer: await put(s.beat.buffer) }) : null, lanes: [] };
        for (const l of s.lanes) { const clips = []; for (const c of l.clips) clips.push(Object.assign({}, c, { buffer: await put(c.buffer), dry: c.dry ? await put(c.dry) : undefined })); data.lanes.push(Object.assign({}, l, { clips })); }
        const all = await list(id), mark = JSON.stringify([data.beat && data.beat.buffer, data.lanes.map((l) => [l.name, l.muted, l.volDb, l.clips.map((c) => [c.buffer, c.start])])]);
        if (all[0] && all[0].mark === mark) return;
        all.unshift({ at: Date.now(), mark, data, tracks: data.lanes.length });
        await run("versions", "readwrite", (st) => st.put(all.slice(0, KEEP), id));
    }
    async function restore(id, at) {
        const v = (await list(id)).find((x) => x.at === at); if (!v) return false;
        const d = v.data, beat = d.beat ? Object.assign({}, d.beat, { buffer: await get(d.beat.buffer) }) : null, lanes = [];
        for (const l of d.lanes) { const clips = []; for (const c of l.clips) clips.push(Object.assign({}, c, { buffer: await get(c.buffer), dry: await get(c.dry) })); lanes.push(Object.assign({}, l, { clips })); }
        api().restoreProject(Object.assign({}, d, { beat, lanes })); return true;
    }
    window.VLHistory = { list, save, restore };
})();
