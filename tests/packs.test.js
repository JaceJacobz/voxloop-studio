"use strict";
// Packed recordings, and loading that tries again (v2.27.2).
//   1. tools/build-packs.py glues all the recordings into a few pack files whose slices are the ORIGINAL bytes, and writes the index
//   2. every sound the app can ask for (drum kits, instrument notes, fx) is in the index; the project's own js/packindex.js says null
//   3. samplebank.js cuts a recording out of its pack (one download per pack), and reads a plain file when there is no index
//   4. a load that fails for a reason that can pass (dropped connection, 5xx, 408, a timeout) is tried again twice; a file that is not there (404) is not
//   5. a failure that can pass is forgotten before the next beat asks for it; a file that is not there stays failed
// Node only, with a fake fetch and a fake decoder. (tests/e2e/hear.js does the same in a real browser, with a build that has no samples/ folder.)
const fs = require("fs"), path = require("path"), vm = require("vm"), os = require("os"), cp = require("child_process"), crypto = require("crypto");
const ROOT = path.join(__dirname, "..");
let bad = 0;
const check = (name, ok, extra) => { if (!ok) bad++; console.log((ok ? "PASS " : "FAIL ") + name + (extra ? "  (" + extra + ")" : "")); };
const sha = buf => crypto.createHash("sha1").update(Buffer.from(buf)).digest("hex");
const wait = ms => new Promise(r => setTimeout(r, ms));
const rd = f => fs.readFileSync(path.join(ROOT, f), "utf8");

// ---- 1: the tool
const out = fs.mkdtempSync(path.join(os.tmpdir(), "vl-packs-"));
const said = cp.execFileSync("python3", [path.join(ROOT, "tools/build-packs.py"), out], { encoding: "utf8" }).trim();
const indexSrc = fs.readFileSync(path.join(out, "js/packindex.js"), "utf8");
const INDEX = vm.runInNewContext(indexSrc + ";SAMPLE_PACK_INDEX");
const wanted = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(wav|mp3)$/.test(f)) wanted.push(path.relative(ROOT, p).split(path.sep).join("/")); } })(path.join(ROOT, "samples"));
check("every recording in samples/ is in the index", wanted.length === Object.keys(INDEX.files).length && wanted.every(f => INDEX.files[f]), wanted.length + " recordings; " + said);
const packBytes = INDEX.packs.map(p => fs.readFileSync(path.join(out, p)));
const differ = wanted.filter(f => { const [n, off, len] = INDEX.files[f], orig = fs.readFileSync(path.join(ROOT, f)); return !(len === orig.length && Buffer.compare(packBytes[n].subarray(off, off + len), orig) === 0); });
check("every slice is the original file, byte for byte", differ.length === 0, differ.slice(0, 3).join(", "));
const maxPack = Math.max(...packBytes.map(b => b.length));
check("a few pack files (under 60), none over 3 MB", INDEX.packs.length < 60 && maxPack < 3 * 1048576, INDEX.packs.length + " packs, largest " + (maxPack / 1048576).toFixed(2) + " MB");
check("the packs hold exactly the recordings (no gap, no overlap, nothing extra)", packBytes.every((b, n) => {
  const ent = Object.values(INDEX.files).filter(e => e[0] === n).sort((a, c) => a[1] - c[1]); let at = 0;
  for (const e of ent) { if (e[1] !== at) return false; at += e[2]; } return at === b.length;
}));

{
  const wavOut = fs.mkdtempSync(path.join(os.tmpdir(), "vl-packs-wav-"));
  cp.execFileSync("python3", [path.join(ROOT, "tools/build-packs.py"), wavOut, "wav"], { encoding: "utf8" });
  const idx = vm.runInNewContext(fs.readFileSync(path.join(wavOut, "js/packindex.js"), "utf8") + ";SAMPLE_PACK_INDEX");
  const same = idx.packs.length === INDEX.packs.length && idx.packs.every((n, i) => n === INDEX.packs[i].replace(/\.bin$/, ".wav") && fs.existsSync(path.join(wavOut, n)) && Buffer.compare(fs.readFileSync(path.join(wavOut, n)), packBytes[i]) === 0);
  check("the optional name ending (wav, for hosts that do not serve .bin) changes only the pack names, not a byte inside", same && JSON.stringify(idx.files) === JSON.stringify(INDEX.files));
}

// ---- a little world to run the app's loader in
function world(indexValue) {
  const log = [], plan = {};                                                    // plan[url] = outcomes used one per request: "net" | 404 | 503 | "slow"
  const fetchFake = url => {
    log.push(url);
    const step = (plan[url] || []).shift();
    if (step === "net") return Promise.reject(new TypeError("Failed to fetch"));
    if (typeof step === "number") return Promise.resolve({ ok: false, status: step });
    if (step === "slow") return new Promise(() => {});                             // never answers
    const from = INDEX.packs.includes(url) ? path.join(out, url) : path.join(ROOT, url);
    const b = fs.readFileSync(from);
    return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) });
  };
  const sb = { console: { log() {}, warn() {} }, setTimeout, clearTimeout, Date, Promise, Error, TypeError, ArrayBuffer, Uint8Array, localStorage: { getItem: () => null }, location: { protocol: "https:" }, fetch: fetchFake };
  sb.window = sb;
  sb.OfflineAudioContext = function () { this.decodeAudioData = (bytes) => Promise.resolve({ length: bytes.byteLength, hash: sha(bytes), numberOfChannels: 1 }); };
  const ctx = vm.createContext(sb);
  vm.runInContext(indexValue === null ? "const SAMPLE_PACK_INDEX = null;" : "const SAMPLE_PACK_INDEX = " + JSON.stringify(indexValue) + ";", ctx);
  for (const f of ["js/instrumentmap.js", "js/samplemap.js", "js/samplebank.js", "js/instrumentbank.js"]) vm.runInContext(rd(f), ctx, { filename: f });
  vm.runInContext("AUDIO_TUNING.retryMs = [5, 10]; AUDIO_TUNING.forgetAfterMs = 80; AUDIO_TUNING.fileTimeoutMs = 60; AUDIO_TUNING.packTimeoutMs = 60;", ctx);
  return { log, plan, run: expr => vm.runInContext(expr, ctx) };
}
const hashOf = f => sha(fs.readFileSync(path.join(ROOT, f)));

(async () => {
  // ---- 2: the index covers every sound the app can ask for; the project ships without one
  {
    const w = world(INDEX);
    const need = [];
    for (const [id, info] of Object.entries(w.run("INSTRUMENT_LIBRARY"))) for (const n of info.notes) need.push(w.run("instrumentUrl")(id, n));
    for (const genre of Object.keys(w.run("SAMPLE_LABELS"))) for (const t of w.run("SAMPLE_TYPES")) for (let n = 1; n <= w.run("SAMPLE_VARIANTS"); n++) need.push(w.run("sampleUrl")(genre, t, n));
    for (const name of w.run("FX_NAMES")) need.push("samples/fx/" + name + ".wav");
    const miss = need.filter(f => !INDEX.files[f]);
    check("every sound the app asks for is in the index", miss.length === 0 && need.length >= 500, need.length + " asked for" + (miss.length ? "; missing " + miss.slice(0, 3).join(", ") : ""));
    check("...and every one of those is a real file in samples/", need.every(f => fs.existsSync(path.join(ROOT, f))));
    check("the project's own js/packindex.js says null (the normal build uses plain files)", /^const SAMPLE_PACK_INDEX = null;/m.test(rd("js/packindex.js")));
  }

  // ---- 3: reading
  {
    const w = world(null);
    const url = "samples/afrobeats/kick/1.wav", b = await w.run("loadAudioBuffer")(url);
    check("no index: a recording is its own file", w.log.length === 1 && w.log[0] === url && b.hash === hashOf(url));
  }
  {
    const w = world(INDEX), L = w.run("loadAudioBuffer");
    const same = Object.keys(INDEX.files).filter(f => INDEX.files[f][0] === INDEX.files["samples/afrobeats/kick/1.wav"][0]).slice(0, 4);
    const got = await Promise.all(same.map(f => L(f)));
    check("with an index: four recordings of one pack are ONE download", w.log.length === 1 && w.log[0] === INDEX.packs[INDEX.files[same[0]][0]], w.log.length + " fetches");
    check("...and each decodes to its original bytes", got.every((b, i) => b.hash === hashOf(same[i])));
    const other = Object.keys(INDEX.files).find(f => INDEX.files[f][0] !== INDEX.files[same[0]][0]);
    const b2 = await L(other);
    check("a recording of another pack is the next download", w.log.length === 2 && b2.hash === hashOf(other));
    await L(same[0]);
    check("asking again does not download the pack again", w.log.length === 2);
    const plain = "samples/not-in-the-index.wav"; w.plan[plain] = [404];
    let e = null; try { await L(plain); } catch (err) { e = err; }
    check("a file the index does not know is fetched as itself", w.log[w.log.length - 1] === plain && e && /HTTP 404/.test(e.message));
  }

  // ---- 4: trying again
  {
    const w = world(null), L = w.run("loadAudioBuffer"), P = w.run("isPermanentAudioError"), url = "samples/afrobeats/snare/1.wav";
    check("what counts as permanent: 400 to 410 yes; 408, 429, 5xx, timeouts, dropped connections no",
      [new Error("HTTP 404"), new Error("HTTP 410"), new Error("HTTP 400")].every(P) && ![new Error("HTTP 408"), new Error("HTTP 429"), new Error("HTTP 503"), new Error("timed out: x"), new TypeError("Failed to fetch")].some(P));
    w.plan[url] = ["net", "net"]; let b = await L(url);
    check("two dropped connections, then it loads (3 fetches)", b.hash === hashOf(url) && w.log.length === 3);
    w.log.length = 0; w.plan[url] = [503, 408]; b = await L(url);
    check("a busy server (503) and a 408 are tried again", b.hash === hashOf(url) && w.log.length === 3);
    w.log.length = 0; w.plan[url] = ["slow", "net"]; b = await L(url);
    check("a download that never answers times out and is tried again", b.hash === hashOf(url) && w.log.length === 3);
    w.log.length = 0; w.plan[url] = ["net", "net", "net", "net"]; let e = null; try { await L(url); } catch (err) { e = err; }
    check("three failures in a row give up (3 fetches, not more)", e && w.log.length === 3, e && e.message);
    w.log.length = 0; w.plan[url] = [404]; e = null; try { await L(url); } catch (err) { e = err; }
    check("a 404 is not tried again (1 fetch)", e && /HTTP 404/.test(e.message) && w.log.length === 1);
  }
  {
    // a pack that fails once: the three recordings waiting on it all try again and share ONE new download
    const w = world(INDEX), L = w.run("loadAudioBuffer");
    const pack = INDEX.packs[INDEX.files["samples/afrobeats/hat/1.wav"][0]];
    const mine = Object.keys(INDEX.files).filter(f => INDEX.packs[INDEX.files[f][0]] === pack).slice(0, 3);
    w.plan[pack] = ["net"];
    const got = await Promise.all(mine.map(f => L(f)));
    check("a pack that failed once is fetched again, once, for everyone waiting on it", got.every((b, i) => b.hash === hashOf(mine[i])) && w.log.filter(u => u === pack).length === 2, w.log.filter(u => u === pack).length + " fetches of the pack");
  }

  // ---- 5: failures are forgotten
  {
    const w = world(null), key = "afrobeats/kick/1", url = "samples/afrobeats/kick/1.wav";
    const drums = { genre: "afrobeats", kick: 1 };
    // keep the other eight types out of the way: a beat with only a kick
    w.run("SAMPLE_TYPES.length = 0; SAMPLE_TYPES.push('kick')");
    w.plan[url] = ["net", "net", "net", "net", "net", "net"];                       // more than one ensureSamples' worth of tries
    await w.run("ensureSamples")(drums);
    check("a sample that failed three times is marked failed", w.run("SAMPLE_FAILED")[key] === true && w.run("AUDIO_FAIL_INFO")[key].permanent === false && w.log.length === 3);
    await w.run("ensureSamples")(drums);
    check("asked again at once, it is NOT tried again (so a beat is not held up)", w.log.length === 3 && w.run("SAMPLE_FAILED")[key] === true);
    w.plan[url] = [];
    await wait(100);
    await w.run("ensureSamples")(drums);
    check("asked again later, the failure is forgotten and the file loads", !w.run("SAMPLE_FAILED")[key] && !!w.run("SAMPLE_BANK")[key] && w.log.length === 4);
  }
  {
    const w = world(null), key = "afrobeats/kick/1", url = "samples/afrobeats/kick/1.wav", drums = { genre: "afrobeats", kick: 1 };
    w.run("SAMPLE_TYPES.length = 0; SAMPLE_TYPES.push('kick')");
    w.plan[url] = [404];
    await w.run("ensureSamples")(drums);
    await wait(100);
    await w.run("ensureSamples")(drums);
    check("a file that is not there stays failed and is not asked for again", w.run("SAMPLE_FAILED")[key] === true && w.run("AUDIO_FAIL_INFO")[key].permanent === true && w.log.length === 1);
  }
  {
    // instruments and effects heal the same way
    const w = world(null), sound = { bass: "s-808-boom" };
    const id = w.run("soundInstrumentIds")(sound)[0] || "808-boom";
    const info = w.run("instrumentInfo")(id), note = info.notes[0], k = id + "/" + note, u = w.run("instrumentUrl")(id, note);
    w.run("instrumentInfo")(id).notes.splice(1);                                    // one note is enough to show it
    w.plan[u] = ["net", "net", "net"];
    await w.run("ensureInstruments")(sound);
    const failed = w.run("INSTRUMENT_FAILED")[k] === true;
    await wait(100);
    await w.run("ensureInstruments")(sound);
    check("an instrument note that failed loads on the next ask once the wait has passed", failed && !w.run("INSTRUMENT_FAILED")[k] && !!w.run("INSTRUMENT_BANK")[k], id + " " + note);
    w.plan["samples/fx/crash.wav"] = ["net", "net", "net"];
    await w.run("ensureFx")();
    const fxFailed = w.run("FX_FAILED").crash === true;
    await wait(100);
    await w.run("ensureFx")();
    check("an effect that failed loads on the next ask once the wait has passed", fxFailed && !w.run("FX_FAILED").crash && !!w.run("FX_BANK").crash);
  }

  console.log(bad ? "\n" + bad + " FAILED" : "\nAll packs and retry checks passed.");
  process.exit(bad ? 1 : 0);
})().catch(e => { console.log("FAIL harness " + (e && e.stack || e)); process.exit(1); });
