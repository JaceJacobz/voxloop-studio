/**
 * automix.js - Voxloop Studio Automated Processing Engine
 *
 * Everything is decided from the audio itself, so the user never sets
 * anything. Rendered offline, so it is deterministic.
 *
 *   VOCAL     high-pass -> de-esser -> auto-EQ          (studio.js)
 *             -> two-stage compression                   (this file)
 *             -> warmth                                  (studio.js)
 *   LEVEL     the vocal fader rides the song: up when the beat gets louder
 *             or the singer softer, down when not        (levelmatch.js)
 *   SPACE     reverb + a short echo, ducking under the singing (studio.js)
 *   MASTER    glue, loudness target, true-peak limiter   (studio.js)
 *
 * Missing modules are skipped gracefully: without studio.js you still get
 * compression + level matching; without levelmatch.js, one fixed balance.
 *
 * Entry point used by the Automix button:
 *     window.VLAutomix.process(window.VLState) -> AudioBuffer
 *
 * Optional settings on the state object:
 *     state.masterTargetLufs   loudness target, default -12
 */

(function () {

/**
 * 1. Measures peak and loudness of an AudioBuffer.
 *    rmsDb is the loudness of the SINGING only: quiet gaps between
 *    phrases are left out, otherwise they drag the average down and the
 *    vocal ends up far too loud. All channels are measured.
 */
function analyzeAudioBuffer(audioBuffer) {
  const channels = [];
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) channels.push(audioBuffer.getChannelData(c));

  const n = audioBuffer.length;
  const block = Math.max(1, Math.round(audioBuffer.sampleRate * 0.05));   // 50 ms blocks
  const blockPower = [];
  let peak = 0;

  for (let start = 0; start < n; start += block) {
    const end = Math.min(n, start + block);
    let sum = 0;
    for (const x of channels) {
      for (let i = start; i < end; i++) {
        const v = x[i];
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
        sum += v * v;
      }
    }
    blockPower.push(sum / ((end - start) * channels.length));
  }

  // Singing = blocks within 30 dB of the loudest block (and not near-silent).
  const maxPower = Math.max(...blockPower, 1e-12);
  const gate = Math.max(maxPower * 1e-3, 1e-10);
  let sumActive = 0, active = 0;
  for (const p of blockPower) if (p >= gate) { sumActive += p; active++; }
  const meanPower = active ? sumActive / active : maxPower;

  const rms = Math.sqrt(meanPower);
  const peakDb = 20 * Math.log10(Math.max(peak, 0.00001));
  const rmsDb = 20 * Math.log10(Math.max(rms, 0.00001));

  return { peakDb, rmsDb, peak, rms };
}

/**
 * 2. Calculates mixing parameters from vocal + beat measurements.
 */
function calculateAutoMixParams(vocalBuffer, beatBuffer, metadata = {}) {
  const vocalStats = analyzeAudioBuffer(vocalBuffer);
  const beatStats = analyzeAudioBuffer(beatBuffer);

  // A. Auto High-Pass Cutoff (placed 25Hz below the vocal's lowest note)
  const lowestPitch = metadata.minPitchHz || 110;
  let hpfCutoff = Math.max(75, Math.min(150, lowestPitch - 25));
  // v2.37.0: a low male voice's lowest notes sit at 110-130 Hz, and a 98 Hz cut takes 1.4 dB off a 125 Hz note's fundamental (the warmth).
  // 0.62 x the lowest note keeps the whole fundamental and still removes everything that is rumble.
  if (metadata.lowMale) hpfCutoff = Math.max(60, Math.min(hpfCutoff, Math.round(lowestPitch * 0.62)));

  // B. Auto Compressor Thresholds (calibrated to the singing's own level)
  const peakThresh = Math.max(-36, vocalStats.peakDb - 7);    // Clamps top 7dB spikes
  const levelerThresh = Math.max(-48, vocalStats.rmsDb - 3);  // Smooths average body

  // C. Fixed fallback balance (sits vocal ~2.5dB above beat loudness).
  //    Only used when levelmatch.js is missing; it cannot know what the
  //    compressors will do to the level, so the normal path measures the
  //    processed vocal instead.
  const targetVocalRmsDb = beatStats.rmsDb + 2.5;
  const requiredGainDb = targetVocalRmsDb - vocalStats.rmsDb;
  const vocalGainMultiplier = Math.pow(10, requiredGainDb / 20);

  return {
    hpfCutoff,
    peakThresh,
    levelerThresh,
    vocalGainMultiplier,
    vocalStats,
    beatStats
  };
}

/**
 * Vocal processing chain: high-pass -> peak catcher -> leveler.
 * Returns { input, output } so it can be wired to any source and target.
 */
function createVocalChain(audioCtx, mixParams, options) {
  // 1. High-Pass Filter (Low-end mud cleanup). Skipped when studio.js has already done it.
  const useHpf = !(options && options.highpass === false);
  const hpf = useHpf ? audioCtx.createBiquadFilter() : null;
  if (hpf) {
    hpf.type = 'highpass';
    hpf.frequency.value = mixParams.hpfCutoff;
  }

  // 2. Serial Compression - Stage 1 (Fast Peak Catcher)
  const peakComp = audioCtx.createDynamicsCompressor();
  peakComp.threshold.value = mixParams.peakThresh;
  // (the numbers come from the vocal and the song's tempo via mixbrain.js; the old fixed values are the fallback)
  const ch = mixParams.chain;
  peakComp.knee.value = ch ? ch.peak.knee : 4;
  peakComp.ratio.value = ch ? ch.peak.ratio : 6;
  peakComp.attack.value = ch ? ch.peak.attack : 0.005;
  peakComp.release.value = ch ? ch.peak.release : 0.050;

  // 3. Serial Compression - Stage 2 (Smooth Leveler)
  const levelerComp = audioCtx.createDynamicsCompressor();
  levelerComp.threshold.value = mixParams.levelerThresh;
  levelerComp.knee.value = ch ? ch.leveler.knee : 12;
  levelerComp.ratio.value = ch ? ch.leveler.ratio : 2.5;
  levelerComp.attack.value = ch ? ch.leveler.attack : 0.030;
  levelerComp.release.value = ch ? ch.leveler.release : 0.200;

  if (hpf) hpf.connect(peakComp);
  peakComp.connect(levelerComp);

  return { input: hpf || peakComp, output: levelerComp, hpf, peakComp, levelerComp };
}

/**
 * 3. Builds the full Web Audio graph (vocal chain + gain + beat + limiter).
 *    Kept for the fixed-balance fallback. `destination` defaults to the
 *    speakers; pass an OfflineAudioContext's destination to render.
 */
function createAutomatedMixGraph(audioCtx, vocalSource, beatSource, mixParams, destination) {
  const chain = createVocalChain(audioCtx, mixParams);

  // 4. Auto Gain Balancing Node
  const vocalGain = audioCtx.createGain();
  vocalGain.gain.value = mixParams.vocalGainMultiplier;

  // 5. Master Brickwall Limiter (Prevents clipping on export/playback)
  const masterLimiter = audioCtx.createDynamicsCompressor();
  masterLimiter.threshold.value = -0.5; // Ceiling at -0.5dB
  masterLimiter.knee.value = 0;
  masterLimiter.ratio.value = 20;
  masterLimiter.attack.value = 0.001;  // 1ms
  masterLimiter.release.value = 0.050; // 50ms

  // Vocal Signal Flow: Vocal -> HPF -> Peak Comp -> Leveler -> Gain Node
  vocalSource.connect(chain.input);
  chain.output.connect(vocalGain);

  // Combine Vocal and Beat into Master Limiter
  vocalGain.connect(masterLimiter);
  beatSource.connect(masterLimiter);

  masterLimiter.connect(destination || audioCtx.destination);

  return {
    hpfNode: chain.hpf,
    peakCompNode: chain.peakComp,
    levelerCompNode: chain.levelerComp,
    vocalGainNode: vocalGain,
    masterLimiterNode: masterLimiter
  };
}

// ------------------------------------------------------------
// Offline rendering helpers
// ------------------------------------------------------------

/** How much delay do the two compressors add? (Measured, so it holds in any browser.) */
async function measureChainLatency(sampleRate) {
  const length = Math.round(sampleRate * 0.3);
  const ctx = new OfflineAudioContext(1, length, sampleRate);
  const buf = ctx.createBuffer(1, length, sampleRate);
  const at = Math.round(sampleRate * 0.1);
  buf.getChannelData(0)[at] = 0.5;

  const src = ctx.createBufferSource();
  src.buffer = buf;

  let node = src;
  for (let i = 0; i < 2; i++) {            // same two compressors, set to do nothing
    const c = ctx.createDynamicsCompressor();
    c.threshold.value = 0; c.ratio.value = 1; c.knee.value = 0;
    node.connect(c);
    node = c;
  }
  node.connect(ctx.destination);
  src.start();

  const out = (await ctx.startRendering()).getChannelData(0);
  let peak = 0, where = at;
  for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > peak) { peak = Math.abs(out[i]); where = i; }
  return Math.max(0, where - at);
}

/** Renders the vocal through the chain and returns a time-aligned AudioBuffer. */
async function renderVocalChain(vocalBuffer, mixParams, options) {
  const sr = vocalBuffer.sampleRate;
  const latency = await measureChainLatency(sr);
  const length = vocalBuffer.length + latency + Math.round(sr * 0.25);   // room for the release tail

  const ctx = new OfflineAudioContext(vocalBuffer.numberOfChannels, length, sr);
  const src = ctx.createBufferSource();
  src.buffer = vocalBuffer;

  const chain = createVocalChain(ctx, mixParams, options);
  src.connect(chain.input);
  chain.output.connect(ctx.destination);
  src.start();

  const rendered = await ctx.startRendering();

  // Drop the delay so the vocal lines up with the beat again.
  const out = new OfflineAudioContext(vocalBuffer.numberOfChannels, vocalBuffer.length, sr)
    .createBuffer(vocalBuffer.numberOfChannels, vocalBuffer.length, sr);
  for (let c = 0; c < out.numberOfChannels; c++) {
    out.copyToChannel(rendered.getChannelData(c).subarray(latency, latency + vocalBuffer.length), c);
  }
  return out;
}

/** Fixed-balance fallback: the original single-gain design, rendered offline. */
async function renderFixedMix(vocalBuffer, beatBuffer, offsetSec, mixParams) {
  const sr = beatBuffer.sampleRate;
  const length = Math.ceil(Math.max(beatBuffer.duration, offsetSec + vocalBuffer.duration) * sr);
  const ctx = new OfflineAudioContext(2, length, sr);

  const vocal = ctx.createBufferSource(); vocal.buffer = vocalBuffer;
  const beat = ctx.createBufferSource(); beat.buffer = beatBuffer;

  createAutomatedMixGraph(ctx, vocal, beat, mixParams);

  beat.start(0);
  if (offsetSec >= 0) vocal.start(offsetSec, 0);
  else vocal.start(0, -offsetSec);

  const rendered = await ctx.startRendering();

  // A compressor node is not a true brickwall: it can let peaks through.
  // Pull the whole mix down if it would clip (-1 dBFS ceiling).
  let peak = 0;
  for (let c = 0; c < rendered.numberOfChannels; c++) {
    const d = rendered.getChannelData(c);
    for (let i = 0; i < d.length; i++) { const a = d[i] < 0 ? -d[i] : d[i]; if (a > peak) peak = a; }
  }
  const ceiling = Math.pow(10, -1 / 20);
  if (peak > ceiling) {
    const k = ceiling / peak;
    for (let c = 0; c < rendered.numberOfChannels; c++) {
      const d = rendered.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= k;
    }
  }
  return rendered;
}

// ------------------------------------------------------------
// Entry point
// ------------------------------------------------------------

const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 20));   // lets the page repaint between stages

function setStatus(text) {
  const el = typeof document !== "undefined" && document.getElementById("automix-status");
  if (el) el.textContent = text;
}

function formatMixDuration(sec) {
  if (!(sec >= 0) || !isFinite(sec)) return "—";
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ":" + (r < 10 ? "0" : "") + r;
}

// A short, plain-language list of what was done, under the status line.
function showReport(lines) {
  if (typeof document === "undefined") return;
  const status = document.getElementById("automix-status");
  if (!status) return;

  // The summary of edits stays CLOSED until it is tapped: a finished master should not open with a wall of text.
  let box = document.getElementById("automix-summary");
  if (!box) {
    box = document.createElement("details");
    box.id = "automix-summary";
    box.className = "edit-summary";
    box.innerHTML = '<summary></summary><ul id="automix-report"></ul>';
    status.parentNode.insertBefore(box, status.nextSibling);
  }
  const list = box.querySelector("#automix-report");
  box.querySelector("summary").textContent = "What Voxloop changed (" + lines.length + " edit" + (lines.length === 1 ? "" : "s") + ")";
  box.open = false;
  list.innerHTML = "";
  for (const line of lines) {
    const li = document.createElement("li");
    li.textContent = line;
    list.appendChild(li);
  }
}

const channelsOf = (buffer) => {
  const out = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) out.push(buffer.getChannelData(c));
  return out;
};

const signed = (v) => (v >= 0 ? "+" : "") + v.toFixed(1);

/**
 * Listen to the dry vocal (and the beat) and decide how much space it can take.
 * Rough / already-wet / noisy vocals get almost no reverb. Clean dry vocals get more.
 * Dense beats also push space down so the vocal stays clear.
 */
function measureSpaceBudget(placedChannels, beatChannels, sr, bpm, vibe) {

  const mono = placedChannels.length === 1
    ? placedChannels[0]
    : (() => {
        const n = placedChannels[0].length, o = new Float32Array(n);
        for (let c = 0; c < placedChannels.length; c++)
          for (let i = 0; i < n; i++) o[i] += placedChannels[c][i] / placedChannels.length;
        return o;
      })();

  const n = mono.length;
  const hop = Math.max(1, Math.round(0.02 * sr));
  const frames = Math.ceil(n / hop);
  const rms = new Float64Array(frames);

  for (let f = 0; f < frames; f++) {
    let s = 0;
    const a = f * hop, b = Math.min(n, a + hop);
    for (let i = a; i < b; i++) s += mono[i] * mono[i];
    rms[f] = Math.sqrt(s / Math.max(1, b - a));
  }

  const sorted = Array.from(rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(frames * 0.10)] || 1e-6;
  const loud = sorted[Math.floor(frames * 0.90)] || floor * 10;
  const noiseDb = 20 * Math.log10(Math.max(floor, 1e-9));
  const loudDb = 20 * Math.log10(Math.max(loud, 1e-9));
  const gap = loudDb - noiseDb;   // how much headroom above the floor

  // How much energy lingers just after a loud phrase? High = already wet / roomy.
  let lingerSum = 0, lingerN = 0;
  for (let f = 2; f < frames - 2; f++) {
    if (rms[f - 1] > loud * 0.5 && rms[f] < loud * 0.2) {
      // look 80–160 ms after the drop
      const k = Math.min(frames - 1, f + Math.round(0.12 / 0.02));
      lingerSum += rms[k] / Math.max(floor, 1e-9);
      lingerN++;
    }
  }
  const linger = lingerN ? lingerSum / lingerN : 1;

  // Beat density in the vocal band (1–4 kHz proxy via overall RMS of beat)
  let beatMean = 0;
  if (beatChannels && beatChannels[0]) {
    const b = beatChannels[0];
    const step = Math.max(1, Math.floor(b.length / 2000));
    let s = 0, c = 0;
    for (let i = 0; i < b.length; i += step) { s += b[i] * b[i]; c++; }
    beatMean = Math.sqrt(s / Math.max(1, c));
  }
  const beatDb = 20 * Math.log10(Math.max(beatMean, 1e-9));
  // How crowded the beat is where the voice lives. With the beat's vibe this is the real mid-band crowding (0..1);
  // without it, the old overall-loudness guess is used.
  const crowd = vibe && typeof vibe.busy === "number" ? vibe.busy : null;
  const denseBeat = crowd != null ? crowd > 0.62 : beatDb > -22;

  // Score 0 = needs to stay dry, 1 = can take normal space
  let dryness = 1;
  if (gap < 18) dryness -= 0.45;             // noisy floor
  else if (gap < 24) dryness -= 0.25;
  if (linger > 4) dryness -= 0.35;           // already rings after phrases
  else if (linger > 2.5) dryness -= 0.2;
  if (noiseDb > -40) dryness -= 0.2;         // absolute floor is high
  if (crowd != null) dryness -= 0.22 * crowd;
  else if (denseBeat) dryness -= 0.15;
  dryness -= 0.1 * Math.max(0, Math.min(1, ((bpm || 0) - 110) / 50));      // fast songs get less space, gradually
  dryness = Math.max(0, Math.min(1, dryness));

  // Map dryness → effect amounts (higher belowDb = quieter effect)
  const reverbBelowDb = Math.round(16 + (1 - dryness) * 14);   // 16 … 30
  const echoBelowDb = Math.round(20 + (1 - dryness) * 10);     // 20 … 30
  const reverbSecMax = 0.55 + dryness * 0.85;                  // 0.55 … 1.4
  const useDoubler = dryness > 0.4;
  const doublerBelowDb = Math.round(19 + (1 - dryness) * 4);   // v2.54.0: ambience, not a second singer
  const useRoom = dryness > 0.35;
  const roomBelowDb = Math.round(20 + (1 - dryness) * 10);
  const roomRt60 = 0.28 + dryness * 0.22;
  const midDuckDb = crowd != null ? 0.9 + 1.1 * crowd : (denseBeat ? 1.6 : 1.2);
  const duckDepth = 0.45 + (1 - dryness) * 0.2;
  const harmonyBelowDb = Math.round(9 + (1 - dryness) * 6);

  let reason;
  if (dryness < 0.35) {
    reason = `Listened to the vocal: it is already noisy or wet (noise floor ${noiseDb.toFixed(0)} dBFS, only ${gap.toFixed(0)} dB above the floor), so space is kept very small so it stays clear.`;
  } else if (dryness < 0.65) {
    reason = `Listened to the vocal: moderate room/noise in the take, so reverb and width are held back.`;
  } else {
    reason = `Listened to the vocal: relatively dry and clean, so a normal amount of space is safe.`;
  }
  if (denseBeat) reason += " The beat is dense in the mids, so the vocal is kept more forward.";

  return {
    dryness, reverbBelowDb, echoBelowDb, reverbSecMax,
    useDoubler, doublerBelowDb, useRoom, roomBelowDb, roomRt60,
    midDuckDb, duckDepth, harmonyBelowDb, reason,
    noiseDb, gapDb: gap
  };
}


/**
 * How far the singing sits above the background (v2.29.1): the loud end of the take (90th percentile of the 46 ms levels) against the quiet end
 * (the mean of the quietest tenth). The same reading the cleaner uses. Digital silence is ignored. Returns { gapDb, noiseDb } or null.
 */
function takeGap(channels) {
  const n = channels[0].length, N = 2048, hop = 1024, rms = [];
  for (let s = 0; s + N <= n; s += hop) {
    let e = 0;
    for (let c = 0; c < channels.length; c++) { const x = channels[c]; for (let i = s; i < s + N; i += 2) e += x[i] * x[i]; }
    const r = Math.sqrt(e / (N / 2) / channels.length);
    if (r > 1e-6) rms.push(r);
  }
  if (rms.length < 30) return null;
  rms.sort((a, b) => a - b);
  const q = Math.max(5, Math.floor(rms.length * 0.1));
  let noise = 0; for (let i = 0; i < q; i++) noise += rms[i]; noise /= q;
  return { gapDb: 20 * Math.log10(rms[Math.floor(rms.length * 0.9)] / noise), noiseDb: 20 * Math.log10(noise) };
}

/** An AudioBuffer from plain channel arrays. */
function bufferFromChannels(channels, sr) {
  const buf = new OfflineAudioContext(channels.length, channels[0].length, sr).createBuffer(channels.length, channels[0].length, sr);
  for (let c = 0; c < channels.length; c++) buf.copyToChannel(channels[c], c);
  return buf;
}

/** Soften only the tallest peaks so a quiet take can be boosted without clipping. */
function peakSoften(channels, ceilingDb) {
  const ceil = Math.pow(10, (ceilingDb != null ? ceilingDb : -3) / 20);
  let peak = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak <= ceil || peak < 1e-9) return { channels, applied: false, peakDb: peak > 0 ? 20 * Math.log10(peak) : -120 };

  // Soft threshold: leave most of the wave, ease only above ~70% of ceiling path toward ceil
  const thr = ceil * 0.7;
  const out = channels.map((ch) => {
    const y = new Float32Array(ch.length);
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      const a = Math.abs(x);
      if (a <= thr) { y[i] = x; continue; }
      const s = x < 0 ? -1 : 1;
      const t = (a - thr) / Math.max(1e-9, peak - thr);
      // map [thr, peak] -> [thr, ceil]
      const b = thr + t * (ceil - thr);
      // blend toward soft limit
      y[i] = s * (0.35 * a + 0.65 * Math.min(a, b));
      if (Math.abs(y[i]) > ceil) y[i] = s * ceil * (1 + Math.tanh(Math.abs(y[i]) / ceil - 1) * 0.25);
    }
    return y;
  });
  let peak2 = 0;
  for (const ch of out) for (let i = 0; i < ch.length; i++) {
    const a = Math.abs(ch[i]); if (a > peak2) peak2 = a;
  }
  return {
    channels: out,
    applied: true,
    peakDb: peak > 0 ? 20 * Math.log10(peak) : -120,
    peakDbOut: peak2 > 0 ? 20 * Math.log10(peak2) : -120
  };
}

/**
 * Listen to the finished mix offline: peak + harsh top.
 * Fix at most 1–2 small things, then stop.
 */
function listenAndCorrect(channels, sr, harshness, ref) {
  // v2.32.0: the loop lives in listencheck.js (VLListenCheck): listen to the mastered song, correct what is over its limit, listen again,
  // at most three rounds. The measuring tools come from the Studio engine and the loudness meter.
  const LC = window.VLListenCheck, MR = window.VLMixReview, studio = window.VLStudio && window.VLStudio.engine;
  if (!LC) return { channels: channels.map((c) => Float32Array.from(c)), report: ["Listen pass skipped (the listen-check module is missing); the mix was left as it is."], fixes: 0, review: null, check: null };
  const n = channels[0].length;
  const hasRef = !!(ref && ref.beat && ref.beat[0] && ref.beat[0].length);
  let reference = null;
  if (MR && hasRef) {
    const MBr = window.VLMixBrain, lim = ref.brain && MBr && MBr.review ? MBr.review(ref.brain) : null;
    // where the singer sings (the finished vocal, shifted by the alignment offset), so the check can measure the parts without a voice
    let activity = null;
    try { if (ref.vocal && ref.vocal[0] && ref.vocal[0].length) activity = MR.activityMap(ref.vocal, sr, ref.offsetSec || 0, n / sr); } catch (e) { activity = null; }
    reference = { beat: ref.beat, sr: ref.sr || sr, activity, limits: lim ? lim.limits : null, notes: lim ? lim.notes : [] };
  }
  const out = LC.run(channels, sr, {
    MR, reference, studio, meter: window.VLLevels && window.VLLevels.engine,
    targetLufs: ref && Number.isFinite(ref.targetLufs) ? ref.targetLufs : null,   // only when the master ran: without it there is no loudness to hold the song to
    ceilingDb: ref && Number.isFinite(ref.ceilingDb) ? ref.ceilingDb : undefined,
    harshness
  });
  const report = out.lines.slice();
  if (reference && reference.notes.length && out.passes.some((p) => p.found.some((id) => ["low", "mud", "rumble", "balance"].includes(id)))) report.push(...reference.notes);
  return { channels: out.channels, report, fixes: out.fixes, review: out.heard, check: { passes: out.passes, settled: out.settled, final: out.final, first: out.firstHeard, shortOfTarget: out.shortOfTarget } };
}


/**
 * Quick listen: is this take already hot/strained, or thin/raw?
 * Used only to choose light vs full processing — no midrange carving.
 */
function assessVocalTake(buffer) {
  if (!buffer || !buffer.length) {
    return { path: "full", score: 0, rawScore: 0, hotScore: 0, rmsDb: -60, peakDb: -60 };
  }
  const n = buffer.length;
  const chs = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) chs.push(buffer.getChannelData(c));
  const sr = buffer.sampleRate || 44100;
  const hop = Math.max(1, Math.round(0.01 * sr));
  const frames = Math.ceil(n / hop);
  const rms = new Float32Array(frames);
  const zcr = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    const a = f * hop, b = Math.min(n, a + hop);
    let e = 0, zc = 0, prev = 0, cnt = 0;
    for (let i = a; i < b; i++) {
      let v = 0;
      for (const ch of chs) v += ch[i];
      v /= chs.length;
      e += v * v;
      const av = v < 0 ? -v : v;
      if (av > peak) peak = av;
      if (i > a && ((prev >= 0 && v < 0) || (prev < 0 && v >= 0))) zc++;
      prev = v;
      cnt++;
    }
    rms[f] = Math.sqrt(e / Math.max(1, cnt));
    zcr[f] = zc / Math.max(1, cnt);
  }
  const sorted = Float32Array.from(rms).sort();
  const p50 = sorted[Math.floor(frames * 0.5)] || 1e-9;
  const p90 = sorted[Math.min(frames - 1, Math.floor(frames * 0.9))] || p50;
  const p10 = sorted[Math.max(0, Math.floor(frames * 0.1))] || 1e-9;
  const rmsDb = 20 * Math.log10(Math.max(p90, 1e-12));
  const peakDb = 20 * Math.log10(Math.max(peak, 1e-12));
  const crest = peakDb - rmsDb;

  let zcLoud = 0, zcN = 0;
  for (let f = 0; f < frames; f++) {
    if (rms[f] < p50 * 1.2) continue;
    zcLoud += zcr[f];
    zcN++;
  }
  const meanZc = zcN ? zcLoud / zcN : 0;
  let hotScore = 0;
  if (rmsDb > -18) hotScore += 0.35;
  if (rmsDb > -12) hotScore += 0.25;
  if (crest < 8) hotScore += 0.25;
  if (meanZc > 0.16) hotScore += 0.25;
  hotScore = Math.min(1, hotScore);

  let rawScore = 0;
  if (rmsDb < -22) rawScore += 0.35;
  if (crest > 14) rawScore += 0.3;
  if (p90 > p10 * 8) rawScore += 0.2;
  if (meanZc < 0.1 && rmsDb < -18) rawScore += 0.15;
  rawScore = Math.min(1, rawScore);

  let path = "full";
  if (hotScore >= 0.55) path = "light";
  else if (rawScore >= 0.45) path = "smooth";

  return {
    path,
    score: path === "light" ? hotScore : (path === "smooth" ? rawScore : 0.5),
    hotScore: Math.round(hotScore * 100) / 100,
    rawScore: Math.round(rawScore * 100) / 100,
    rmsDb: Math.round(rmsDb * 10) / 10,
    peakDb: Math.round(peakDb * 10) / 10,
    crest: Math.round(crest * 10) / 10
  };
}

function applyAdaptiveRecipe(recipe, assessment, balanceMode) {
  const r = Object.assign({}, recipe);
  r.eq = Object.assign({}, recipe.eq || {
    presenceDb: recipe.presenceDb,
    airDb: recipe.airDb,
    cutStrength: recipe.cutStrength,
    boostStrength: recipe.boostStrength
  });
  r.sat = Object.assign({}, recipe.sat || { drive: 1.35, mix: 0.08 });

  const path = (assessment && assessment.path) || "full";

  // How hot/pushed and how raw/uneven the take is, 0..1. These used to flip a three-way switch at a hard edge
  // (a take just under the line got none of the care, one just over got all of it). Now they blend smoothly:
  // the extremes behave exactly as the old "light" and "smooth" paths.
  const lerp = (a, b, u) => a + (b - a) * u;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const hot = assessment && assessment.hotScore != null ? clamp01((assessment.hotScore - 0.25) / 0.35) : (path === "light" ? 1 : 0);
  const rawW = (assessment && assessment.rawScore != null ? clamp01((assessment.rawScore - 0.2) / 0.3) : (path === "smooth" ? 1 : 0)) * (1 - hot);
  const num = (v, d) => (v != null ? v : d);

  let pres = num(r.eq.presenceDb, 1), air = num(r.eq.airDb, 1.2), boost = num(r.eq.boostStrength, 0.4);
  pres = lerp(pres, Math.min(pres, 0.7), hot);
  pres = lerp(pres, Math.max(pres, 1.0), rawW);
  air = lerp(air, Math.min(air, 0.9), hot);
  air = lerp(air, Math.min(Math.max(air, 1.0), 1.6), rawW);
  boost = lerp(boost, Math.min(boost, 0.28), hot);
  r.eq.presenceDb = r.presenceDb = Math.round(pres * 100) / 100;
  r.eq.airDb = r.airDb = Math.round(air * 100) / 100;
  r.eq.boostStrength = Math.round(boost * 100) / 100;
  let drive = lerp(r.sat.drive, Math.min(r.sat.drive, 1.3), hot);
  drive = lerp(drive, Math.min(drive, 1.4), rawW);
  let satMix = lerp(r.sat.mix, Math.min(r.sat.mix, 0.06), hot);
  satMix = lerp(satMix, Math.min(satMix, 0.09), rawW);
  r.sat = { drive, mix: satMix };
  let tighten = lerp(r.compressTightenDb || 0, (r.compressTightenDb || 0) * 0.45, hot);
  tighten = lerp(tighten, Math.max(tighten, 1.8), rawW);
  r.compressTightenDb = tighten;
  if (rawW > 0) r._levelerExtraDb = 2.5 * rawW;
  if (hot > 0) r.vocalAboveBeatDb = lerp(num(r.vocalAboveBeatDb, 0.8), Math.min(num(r.vocalAboveBeatDb, 0.8), 0.4), hot);
  else if (rawW > 0) r.vocalAboveBeatDb = num(r.vocalAboveBeatDb, 0.8);

  if (hot >= 0.5) r._adaptiveNote = "Light path: this take was already loud/pushed (" + Math.round(hot * 100) + "% pushed) — less hype so strain stays natural.";
  else if (rawW >= 0.5) r._adaptiveNote = "Smooth path: take sounded raw/uneven (" + Math.round(rawW * 100) + "% raw) — more evening, gentle polish (not more grit).";
  else if (hot > 0.15 || rawW > 0.15) r._adaptiveNote = "Full path, eased " + (hot > rawW ? "toward lighter (" + Math.round(hot * 100) + "% pushed)" : "toward smoother (" + Math.round(rawW * 100) + "% raw)") + ": balanced polish for this take.";
  else r._adaptiveNote = "Full path: balanced polish for this take.";

  if (balanceMode === "closer") {
    r.vocalAboveBeatDb = Math.min(r.vocalAboveBeatDb, 0.2) - 0.3;
  } else if (balanceMode === "forward") {
    r.vocalAboveBeatDb = Math.min(2.2, (r.vocalAboveBeatDb || 0.8) + 0.8);
  }

  return r;
}

async function processAutomix(state, options) {
  const opt = Object.assign({ polish: true, effects: true, master: true, beatEnhance: true, fillInstruments: false, style: "universal", polishLevel: "radio" }, options || {});
  // Low-memory phones (e.g. Tecno Pop 20) crash the tab ("Aw, Snap!") when the optional extras each hold full-length copies of the
  // song. On those devices the optional extras are skipped so the core mix + master still finishes. Tap "Full quality" in code via
  // options.lowMemory = false to override.
  const dm = typeof navigator !== "undefined" && navigator.deviceMemory ? navigator.deviceMemory : 8;
  const lowMem = opt.lowMemory != null ? !!opt.lowMemory : dm <= 4;
  if (lowMem) {
    opt.fillInstruments = false; opt.beatEnhance = false; opt.resonance = "off"; opt.ambience = "off";
    try { setStatus("This phone has limited memory, so Voxloop is using a lighter mix to avoid crashing."); } catch (e) { /* status is optional */ }
  }
  const vocal = state.tunedVocal || state.preparedVocal || state.vocalBuffer;   // corrected, else cleaned-up, else as recorded
  const beat = state.beatBuffer;
  const offset = state.vocalOffset || 0;

  if (!vocal || !beat) throw new Error("Both a vocal and a beat are needed.");

  const Levels = window.VLLevels;
  const Studio = window.VLStudio;
  const Presets = window.VLPresets;
  // Genre sensor: "Auto" listens to the beat and picks the style. It also tells Amapiano from Afrobeats for the fill.
  let styleId = opt.style || "universal";
  let genreInfo = null;
  const Genre = window.VLGenre;
  if (Genre && Genre.detect && (styleId === "auto" || (opt.fillInstruments && styleId === "afrobeats"))) {
    try {
      const bch = [];
      for (let c = 0; c < beat.numberOfChannels; c++) bch.push(beat.getChannelData(c));
      genreInfo = Genre.detect(bch, beat.sampleRate, { bpm: state.beatBpm || state.bpm || 100 });
    } catch (e) { console.error("Genre sensor failed:", e); genreInfo = null; }
  }
  if (styleId === "auto") styleId = genreInfo ? genreInfo.styleId : "universal";
  let recipe = Presets && Presets.resolve
    ? Presets.resolve(styleId, opt.polishLevel || "radio")
    : null;

  const metadata = {};
  if (state.vocalPitch && state.vocalPitch.minMidi != null) {
    metadata.minPitchHz = 440 * Math.pow(2, (state.vocalPitch.minMidi - 69) / 12);
  }

  // Listen first: hot/strained → light path; raw/cracks → smooth path; else full
  const assessment = assessVocalTake(vocal);
  const _stackEarly = !!(state.studioStack && state.studioStack.leadReference && state.studioStack.extras > 0 &&
    Math.abs(state.studioStack.leadReference.duration - vocal.duration) < 0.02);
  if (_stackEarly && assessment.path === "smooth") { assessment.path = "full"; assessment.rawScore = 0; }   // uneven on purpose: soft intro, lower adlibs
  const balanceMode = (opt.balanceMode || (typeof document !== "undefined" && document.getElementById("mix-balance") && document.getElementById("mix-balance").value) || "balanced");
  if (recipe) {
    recipe = applyAdaptiveRecipe(recipe, assessment, balanceMode);
  }

  // Listen to the beat's vibe and the vocal's quality, and let them move every number (mixbrain.js).
  // The style table above is only the starting point.
  let brain = null;
  const MB = window.VLMixBrain;
  if (MB && MB.ready()) {
    try {
      brain = await MB.profile(state, { beat, vocal, genreInfo, styleId });
      if (brain && recipe) recipe = MB.adaptRecipe(recipe, brain);
    } catch (e) { console.error("Mix brain failed, using the plain style numbers:", e); brain = null; }
  }

  // Studio lanes: Studio mode also sent the lead on its own. Then the lanes' levels are deliberate (a soft intro, adlibs set a
  // bit under or over the lead), so nothing here may "even them out": no extra evening for an uneven-looking take, no phrase
  // evening across lanes, and the balance against the beat and the fader ride listen to the LEAD only.
  const studioStack = (state.studioStack && state.studioStack.leadReference && state.studioStack.extras > 0 &&
    Math.abs(state.studioStack.leadReference.duration - vocal.duration) < 0.02) ? state.studioStack : null;

  metadata.lowMale = !!(brain && brain.prof && brain.prof.lowMale);
  const first = calculateAutoMixParams(vocal, beat, metadata);
  if (brain) first.chain = MB.chain(brain);
  // Voice depth (v2.37.0): the voice's resonances move down a little (pitch untouched) so a low voice does not come out thin and young.
  // v2.37.1: only when asked for (the picker under the finished mix); the first mix never changes it by itself.
  const depthPlan = MB && MB.depth ? MB.depth(brain || {}, opt.depth || "off") : { semis: 0, note: null };
  let depthApplied = false;

  // No level-matching module: fall back to one fixed balance.
  if (!Levels) return renderFixedMix(vocal, beat, offset, first);

  const lines = [];
  const polish = !!(Studio && opt.polish);

  if (opt.style === "auto") {
    if (genreInfo && genreInfo.decided) {
      lines.push(`Listened to the beat: it sounds like ${genreInfo.label} (${Math.round(genreInfo.confidence * 100)}% sure)` +
        (genreInfo.reasons.length ? ` — ${genreInfo.reasons.join(", ")}` : "") + `. Used the ${genreInfo.styleId === "afrobeats" ? "Afrobeats / Amapiano" : genreInfo.label} style.`);
    } else {
      lines.push("Listened to the beat, but it did not clearly match one style, so the Universal style was used. You can pick a style yourself if you know it.");
    }
  }
  if (brain) {
    lines.push(`What I hear: the beat is ${brain.vibeText}. The vocal is a ${brain.vocalText}.` + (brain.prof.qualityNotes.length ? ` Take quality: ${brain.prof.qualityNotes.join(", ")}.` : ""));
  }
  if (recipe) {
    lines.push(`Style: ${recipe.styleLabel} · Polish: ${recipe.polishLabel} — ${recipe.blurb}`);
    if (recipe._adaptiveNote) lines.push(recipe._adaptiveNote);
    if (recipe._vibeNotes && recipe._vibeNotes.length) lines.push(...recipe._vibeNotes);
  } else {
    lines.push(assessment.path === "light"
      ? "Light processing: take already sounded pushed."
      : assessment.path === "smooth"
        ? "Smooth path: evening a raw/uneven take."
        : "Standard processing path.");
  }

  // 1. Vocal polish: high-pass, de-ess, auto-EQ
  let working = vocal;
  let params = first;
  let strainStrength = 0;     // 0..1, set by the vocal polish: how much strain was found in the take
  let sizzleCutDb = 0;        // dB the vocal polish turned the 8 kHz-and-up top down by, because the take hisses the whole time it sings (v2.29.2)
  let harshAuto = null;       // set when the harshness control is on Auto
  if (polish) {
    setStatus("Cleaning up and balancing the vocal…");
    await nextFrame();
    const prepOpts = { highPassHz: first.hpfCutoff };
    if (metadata.lowMale) prepOpts.lowVoice = true;                                        // a low voice keeps its body (v2.37.0)
    if (depthPlan.semis > 0) { prepOpts.depthSemis = depthPlan.semis; prepOpts.f0 = brain && brain.prof && brain.prof.f0 || 160; }
    // Harshness control (the Calm stage): off / gentle / standard / firm
    const CALM = {
      off: false,
      gentle: { amount: 0.6, sibTargetDb: -11, presTargetDb: -15 },                                     // only clearly harsh voices
      standard: { amount: 0.9 },                                                                         // targets -13 / -17 (see calmVoice)
      firm: { amount: 1, sibTargetDb: -16, presTargetDb: -20, maxSibCutDb: 10, maxPresCutDb: 7 }          // bright or strained voices
    };
    // "Auto" (the default) matches the harshness control to this voice and this beat; the other choices stay exactly as they were
    harshAuto = (brain && (opt.harshness === "auto" || opt.harshness == null)) ? MB.harshness(brain) : null;
    if (harshAuto) lines.push(harshAuto.note);
    if (brain) { const gt = MB.gate(brain); prepOpts.gateOpts = gt.opts; lines.push(gt.note); }
    prepOpts.calm = harshAuto ? harshAuto.calm : (CALM[opt.harshness] !== undefined ? CALM[opt.harshness] : CALM.standard);
    if (recipe) prepOpts.eq = recipe.eq;
    if (studioStack) prepOpts.phraseEven = false;      // it would lift the soft lanes and lower the lead toward each other
    const prepared = Studio.prepareVocal(vocal, prepOpts);
    lines.push(...prepared.report.filter((l) => !/^Voice depth:/.test(l)));        // the depth line below says why
    if (prepared.details && prepared.details.depth && prepared.details.depth.applied) { depthApplied = true; if (depthPlan.note) lines.push(depthPlan.note); }
    if (metadata.lowMale) lines.push("Low voice: kept its body. The low cut sits at " + Math.round(first.hpfCutoff) + " Hz (under your lowest note), the low-mid EQ may take away at most 1.5 dB, and there is no octave-up shimmer layer, because that is what makes a low voice sound light and young.");
    working = prepared.buffer;
    strainStrength = (prepared.details && prepared.details.strain && prepared.details.strain.strength) || 0;
    sizzleCutDb = (prepared.details && prepared.details.sizzle && prepared.details.sizzle.applied && prepared.details.sizzle.cutDb) || 0;
    // compressor settings follow the vocal as it is NOW (after the de-esser and EQ)
    params = Object.assign(calculateAutoMixParams(working, beat, metadata), { hpfCutoff: first.hpfCutoff, chain: first.chain });
  } else {
    lines.push(`Cleaned rumble below ${Math.round(first.hpfCutoff)} Hz.`);
  }

  // Style/polish: tighten or loosen compression thresholds
  if (recipe && recipe.compressTightenDb) {
    const tt = recipe.compressTightenDb;
    if (typeof params.peakThresh === "number") params.peakThresh -= tt * (assessment.path === "light" ? 0.5 : 1);
    if (typeof params.levelerThresh === "number") params.levelerThresh -= tt * 0.55;
  }
  // Raw/uneven takes: stronger leveler so cracks and quiet words sit more even
  if (recipe && recipe._levelerExtraDb && typeof params.levelerThresh === "number") {
    params.levelerThresh -= recipe._levelerExtraDb;
    lines.push("Extra evening on uneven lines so the vocal feels less raw.");
  }
  // Light path: slightly softer peak stage
  if (assessment.path === "light" && typeof params.peakThresh === "number") {
    params.peakThresh += 2; // higher threshold = less peak crushing
  }

  // 2. Compression (your two-stage chain), then warmth
  setStatus("Evening out the vocal…");
  await nextFrame();
  let finished = await renderVocalChain(working, params, { highpass: !polish });
  lines.push("Evened out loud and quiet words with two-stage compression.");
  if (params.chain && params.chain.notes) lines.push(...params.chain.notes);
  let warmOpts;
  if (polish) {
    // strained takes get less saturation: it adds harmonics exactly where the voice is already harsh
    warmOpts = recipe ? { sat: recipe.sat } : undefined;
    if (strainStrength > 0) {
      const base = (warmOpts && warmOpts.sat) || { drive: 1.35, mix: 0.08 };
      warmOpts = { sat: { drive: Math.max(1.1, base.drive * (1 - 0.15 * strainStrength)), mix: base.mix * (1 - 0.65 * strainStrength) } };
    }
    const warm = Studio.finishVocal(finished, warmOpts);
    finished = warm.buffer;
    lines.push(...warm.report);
  }

  // 2a. The background after the compressors (v2.29.1). Make-up gain lifts the pauses by more than it lifts the singing, so a hiss that
  // sat 30 dB under the voice can come out 12 dB under it. Noise limits how hard a take can be squeezed: listen to the gaps again, and if
  // they closed, compress less first, then turn the pauses down with a gate that lets go slowly (the room must not vanish the instant you stop).
  try {
    const Gate = window.VLFx && window.VLFx.P && window.VLFx.P.gate;
    if (brain && MB && MB.noiseGuard) {
      const before = takeGap(channelsOf(working));
      let after = takeGap(channelsOf(finished));
      const guard = before && after ? MB.noiseGuard({ beforeDb: before.gapDb, afterDb: after.gapDb, vibe: brain.vibe, beatMs: brain.beatMs }) : null;
      if (guard && guard.use) {
        setStatus("Settling the background noise…");
        await nextFrame();
        lines.push(guard.note);
        // 1. compress less: the thresholds up by what the song needs, rendered again; kept only if it really won the gap back
        if (typeof params.peakThresh === "number" && typeof params.levelerThresh === "number") {
          const eased = Object.assign({}, params, { peakThresh: params.peakThresh + guard.easeDb, levelerThresh: params.levelerThresh + guard.easeDb });
          let f2 = await renderVocalChain(working, eased, { highpass: !polish });
          if (polish) f2 = Studio.finishVocal(f2, warmOpts).buffer;
          const a2 = takeGap(channelsOf(f2));
          if (a2 && a2.gapDb > after.gapDb + 1.5) {
            lines.push("Compressed less on this take (thresholds up " + guard.easeDb + " dB) so the compressors do not lift the background: it now sits " + Math.round(a2.gapDb) + " dB under the singing.");
            finished = f2; after = a2; params = eased;
          }
        }
        // 2. what is still short: the pauses down, with the slow gate
        const remaining = guard.targetDb - after.gapDb, pauseDb = guard.gate(Math.min(remaining, guard.needDb));
        if (pauseDb > 0 && Gate) {
          const gp = { thr: Math.round((after.noiseDb + 15) * 2) / 2, range: pauseDb, atk: 3, hold: 150, rel: guard.releaseMs, hum: "off", humDepth: 24 };   // opens for anything more than ~6 dB over the hiss (the detector reads peaks, ~9 dB over its level)
          const out = Gate.process(channelsOf(finished), finished.sampleRate, gp).channels;
          finished = bufferFromChannels(out, finished.sampleRate);
          const now = takeGap(out);
          lines.push("Turned the pauses between lines down by up to " + pauseDb + " dB so the room stays calm" + (now ? " (the background now sits " + Math.round(now.gapDb) + " dB under the singing)." : "."));
        }
      }
    }
  } catch (guardErr) { console.warn("Noise guard failed", guardErr); }

  // 2b. Quiet-but-peaky takes: soften peaks first so level match can raise body without clipping
  {
    const vs = params.vocalStats || {};
    const crest = (vs.peakDb != null && vs.rmsDb != null) ? (vs.peakDb - vs.rmsDb) : 0;
    if (vs.rmsDb != null && vs.rmsDb < -18 && crest > 10) {
      const soft = peakSoften(channelsOf(finished), -6);
      if (soft.applied) {
        const sr0 = finished.sampleRate;
        const offline = new OfflineAudioContext(soft.channels.length, soft.channels[0].length, sr0);
        const buf = offline.createBuffer(soft.channels.length, soft.channels[0].length, sr0);
        for (let c = 0; c < soft.channels.length; c++) buf.copyToChannel(soft.channels[c], c);
        finished = buf;
        lines.push("Softened loud peaks on a quiet take so it can match the beat without clipping.");
      }
    }
  }

  // 3. Level matching: measure the finished vocal against the beat
  setStatus("Balancing the vocal against the beat…");
  await nextFrame();
  const engine = Levels.engine;
  const sr = beat.sampleRate;
  let levelOptions = (options && options.levels) || (Levels.readOptions && Levels.readOptions()) || undefined;
  if (recipe) {
    let above = recipe.vocalAboveBeatDb;
    if (above == null) above = 0;
    // Default goal: match the beat. "Vocal forward" may go slightly above.
    if (balanceMode === "closer") above = Math.min(above, -0.3);
    else if (balanceMode === "forward") above = Math.min(1.2, Math.max(above, 0.6));
    else above = Math.min(above, 0.25); // balanced → essentially match
    levelOptions = Object.assign({}, levelOptions || {}, {
      vocalAboveBeatDb: Math.min(above, 0) - 1.5,     // v2.71.0: 1.5 dB lower again, by ear
      //          // v2.58.0: level with the beat, as the reference vocal sits
      vocalPeakCeilingDb: -1.2,
      maxGainDb: 6
    });
  } else {
    levelOptions = Object.assign({}, levelOptions || {}, {
      vocalAboveBeatDb: balanceMode === "forward" ? 0.8 : (balanceMode === "closer" ? -0.3 : 0),
      vocalPeakCeilingDb: -1.2,
      maxGainDb: 6
    });
  }
  // Level riding is set from the beat and the take. A value you changed yourself in the level panel is never overridden.
  if (brain) {
    const lv = MB.levels(brain), dflt = Levels.defaults || {};
    levelOptions.maxGainDb = lv.options.maxGainDb;
    Object.keys(lv.options).forEach((k) => { if (k !== "maxGainDb" && (levelOptions[k] === undefined || levelOptions[k] === dflt[k])) levelOptions[k] = lv.options[k]; });
    lines.push(lv.note);
  }
  const vocalChannels = channelsOf(finished).map((c) => engine.resample(c, finished.sampleRate, sr));
  let beatChannels = channelsOf(beat);
  const beatAsGiven = beatChannels;       // what the singer was given: the reference for the producer check after mastering

  // Tone guard: clean-up, tuning and compression can leave the vocal duller than it was recorded (a cover sung over a bright
  // original is where this shows most). Measure the top end against the untouched take and put back what was lost.
  try {
    const eng = Studio && Studio.engine;
    if (opt.toneGuard !== false && eng && eng.restoreTop && state.vocalBuffer) {
      const q = brain && brain.prof && brain.prof.quality != null ? brain.prof.quality : 0.7;
      const brightBeat = brain && brain.vibe && brain.vibe.bright != null ? brain.vibe.bright : 0.5;
      const maxBoost = 1.5 + 3 * Math.max(0, Math.min(1, (q - 0.3) / 0.5));                                  // a rough take would only get its noise lifted: the cleaner the take, the more it can take
      // how bright should the voice be? As bright as the music it sits in: read the beat's own top end (the same measure) and use
      // that as the floor. Only if it cannot be measured does the beat's brightness reading stand in.
      const CLAR = (window.VLLite && window.VLLite.clarity) || 0;      // v2.46.1: the person's Clarity choice (0 Auto, 1 More, 2 Most)
      let floorDb = brightBeat > 0.65 ? -19 : brightBeat < 0.35 ? -16.5 : -17.5;
      try {
        const bd = beatChannels, n = Math.min(bd[0].length, Math.round(45 * sr)), st0 = Math.max(0, Math.floor((bd[0].length - n) / 2));
        const bm = eng.measureTop(bd.map((c) => c.subarray(st0, st0 + n)), sr);
        if (bm && bm.medianDb != null && isFinite(bm.medianDb)) floorDb = Math.max(-24, Math.min(-12.5, bm.medianDb + 2 + 2 * CLAR));      // v2.46.0: slightly brighter than the beat (was: as bright), or it sounds the same colour as the beat and does not separate
      } catch (beatTopErr) { /* keep the brightness-reading floor */ }
      // if the vocal was raised an octave the untouched take is in another register, so it is no fair reference: use the lively floor only
      const raised = !!(state.octaveResult && state.octaveResult.applied) || depthApplied;     // a deepened voice is no fair match for the raw take's top end either
      const rawCh = raised ? null : channelsOf(state.vocalBuffer);
      // A take whose very top was turned down for hiss must not get it back: the lift is a bell around 5 kHz, not a shelf that runs up
      // through 8-14 kHz, and it is small (the raw take's 4-9 kHz reading includes some of that hiss, so it is not a fair target)
      const tg = eng.restoreTop(vocalChannels, sr, rawCh, raised ? sr : state.vocalBuffer.sampleRate, sizzleCutDb > 0 ? { maxBoostDb: Math.min(maxBoost, 1.5), floorDb, bell: true } : { maxBoostDb: maxBoost, floorDb, ceilingDb: -12 });
      if (tg.applied) {
        for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = tg.channels[c];
        lines.push(`Tone guard: the vocal had lost some shine (top end ${tg.beforeDb.toFixed(1)} dB against the body${tg.rawDb != null ? `, ${tg.rawDb.toFixed(1)} dB as recorded` : ""}), so a gentle ${tg.boostDb.toFixed(1)} dB lift was added up high (now ${tg.afterDb.toFixed(1)} dB).`);
      } else if (tg.beforeDb !== null) {
        lines.push("Tone guard: the vocal kept its brightness through the processing (top end " + tg.beforeDb.toFixed(1) + " dB against the body, the floor is " + floorDb.toFixed(1) + " dB: the beat's own top end plus 2 dB), so nothing was added.");
      }
    }
  } catch (toneErr) { console.warn("Tone guard failed", toneErr); }

  // v2.46.0 gentle harmonic lift at 1.4-4.5 kHz (the voice's body lightly saturated, only the new harmonics mixed back in): a phone speaker that cannot
  // play the low notes still hears the voice. About 23 dB under the body, so it is felt rather than heard.
  const FxH = window.VLFxPlus && window.VLFxPlus.engine;
  if (FxH && FxH.harmonicLift && opt.harmonicLift !== false) {
    try {
      const CL2 = (window.VLLite && window.VLLite.clarity) || 0, hl = FxH.harmonicLift(vocalChannels, sr, { mix: 0.12 + 0.08 * CL2 });
      for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = hl.channels[c];
      lines.push("Added a gentle harmonic lift between 1.4 and 4.5 kHz (about 23 dB under the voice's body), so the voice is still heard on speakers that lose the low notes.");
      if (CL2 > 0 && Studio && Studio.engine && Studio.engine.design) {
        const E2 = Studio.engine, pres = E2.design.peaking(3200, 1.5 * CL2, 0.9, sr), air = E2.design.peaking(9000, 1.2 * CL2, 0.7, sr);
        for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = E2.runCascade(vocalChannels[c], [pres, air]);
        lines.push("Clarity " + (CL2 === 1 ? "More" : "Most") + " (your choice): the voice got +" + (1.5 * CL2).toFixed(1) + " dB of presence at 3.2 kHz and +" + (1.2 * CL2).toFixed(1) + " dB of air at 9 kHz, and the tone guard asked for a top end " + (2 + 2 * CL2) + " dB brighter than the beat's.");
      }
    } catch (hlErr) { console.warn("Harmonic lift failed", hlErr); }
  }

  // v2.78.0 held notes still flat or sharp after tuning are moved onto the key; slides and runs stay as sung
  if (window.VLHeld && state.tunedVocal) {
    try {
      const names = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"], bk = state.beatKey, to = state.tuneOptions;
      const root = bk && bk.key ? names.indexOf(bk.key) : to && to.rootPc != null ? to.rootPc : -1;
      if (root >= 0) {
        const held = window.VLHeld.fix(vocalChannels, sr, root, String((bk && bk.scale) || (to && to.scale) || "major").toLowerCase());
        for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = held.channels[c];
        if (held.count) lines.push("Moved " + held.count + " held notes that were still off onto the key.");
      }
    } catch (heldErr) { console.warn("Held-note tuning failed", heldErr); }
  }

  // v2.51.0 the voice's own brightness target (v2.52.0: Auto decides for itself; More / Most push further)
  if (window.VLBright && !window.VLAllProduced) {
    try {
      const style = String((brain && brain.vibe && brain.vibe.genre) || ""), level = (window.VLLite && window.VLLite.clarity) || 0;
      const low = window.VLBright.clearLowMids(vocalChannels, sr);
      if (low.cutDb) {
        for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = low.channels[c];
        lines.push("Trimmed a low-mid build-up in the voice by " + low.cutDb.toFixed(1) + " dB around 350 Hz, so it sounds less boxy.");
      }
      const r = window.VLBright.apply(vocalChannels, sr, { level, style, noisy: sizzleCutDb > 0 });
      if (r.beforeDb !== null) {
        for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = r.channels[c];
        lines.push("Voice brightness (top end against mids, sung parts only): " + r.beforeDb.toFixed(1) + " dB" + (r.liftDb ? ", " + (level ? "lifted" : "Auto judged the voice dull and lifted it") + " by " + r.liftDb.toFixed(1) + " dB to " + r.afterDb.toFixed(1) + " dB." : (r.beforeDb < -40 ? ", almost nothing was recorded in the top end, so nothing was added." : ", bright enough, so nothing was added.")));
      }
    } catch (brErr) { console.warn("Brightness target failed", brErr); }
  }

  // Auto beat enhance: only acts when kick/low end is thin vs the mids
  if (Studio && opt.beatEnhance !== false && Studio.engine && Studio.engine.enhanceBeat) {
    setStatus("Balancing the beat (kick, chords, hats)…");
    await nextFrame();
    let enhOpts = recipe ? { strength: recipe.beatEnhanceStrength } : undefined;
    if (brain) enhOpts = Object.assign({}, enhOpts || {}, MB.enhanceCaps(brain));
    const enh = Studio.engine.enhanceBeat(beatChannels, sr, enhOpts);
    beatChannels = enh.channels;
    lines.push(...enh.report);
    state.beatEnhance = enh.analysis;
  }

  // Optional fill: a producer's check for what the beat is missing. fillbrain.js decides (what the genre needs, what is really gone,
  // the least that fixes it); the parts are Beat Lab's own patterns in genre-only sounds, laid under the real beat.
  // From Autopilot (state.autopilotFillGate) it only adds when it is sure of the beat's grid and style; ticked by hand it adds what it found.
  if (opt.fillInstruments && window.VLFill && window.VLFill.fillMissing) {
    setStatus("Listening for missing instruments…");
    await nextFrame();
    let rootPc = 0;
    let scaleName = "major";
    let keyKnown = false;
    if (state.beatKey && state.beatKey.key) {
      const names = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
      const idx = names.indexOf(state.beatKey.key);
      if (idx >= 0) { rootPc = idx; keyKnown = true; }
      if (state.beatKey.scale) scaleName = String(state.beatKey.scale).toLowerCase();
    } else if (state.tuneOptions && state.tuneOptions.rootPc != null) {
      rootPc = state.tuneOptions.rootPc;
      scaleName = state.tuneOptions.scale || "major";
      keyKnown = true;
    }
    const bpm = state.beatBpm || state.bpm || 90;
    // if the key is not known the fill estimates it from the beat's own audio instead of guessing C major
    const fillOptions = {
      bpm: bpm,
      rootPc: rootPc,
      scale: scaleName,
      keyKnown: keyKnown,
      style: recipe ? recipe.styleId : "universal",
      subgenre: genreInfo && genreInfo.sub ? genreInfo.sub : null,
      tuningCents: (state.tuneOptions && state.tuneOptions.refCents) || 0,
      strength: 0.75,
      fromBeatLab: !!(state.beatKey && state.beatKey.source === "Beat Lab"),
      // a melody already in the beat, or one Studio wrote, means the beat does not need a second lick of its own
      hasMelody: !!((window.VLMelody && window.VLMelody.hasMelody && window.VLMelody.hasMelody()) || (window.VLDAW && window.VLDAW.beat && window.VLDAW.beat.melodyCheck && window.VLDAW.beat.melodyCheck.has)),
      gate: state.autopilotFillGate ? "autopilot" : null
    };
    setStatus("Choosing and loading the recordings the beat needs…");
    const fill = window.VLFill.fillMissingAsync ? await window.VLFill.fillMissingAsync(beatChannels, sr, fillOptions) : window.VLFill.fillMissing(beatChannels, sr, fillOptions);
    beatChannels = fill.channels;
    lines.push(...fill.report);
    state.instrumentFill = fill.detection;
    state.instrumentFillAdded = fill.added || [];
  }

  if (studioStack) {
    const SLv = window.VLStudioLevels;
    if (SLv && SLv.leadLikeProcessed && engine.hopPowers) {
      const refCh = channelsOf(studioStack.leadReference).map((c) => engine.resample(c, studioStack.leadReference.sampleRate, sr));
      const rawCh = channelsOf(vocal).map((c) => engine.resample(c, vocal.sampleRate, sr));
      levelOptions = Object.assign({}, levelOptions || {}, { measureChannels: SLv.leadLikeProcessed(refCh, rawCh, vocalChannels, sr, engine.hopPowers) });
      lines.push(`Studio lanes: balanced the lead against the beat and kept your ${studioStack.extras} other lane${studioStack.extras === 1 ? "" : "s"} at the level you set relative to it (no evening between lanes).`);
    }
  }

  const plan = engine.plan(vocalChannels, beatChannels, sr, offset, levelOptions);

  // Finish page: the singer asked for the voice louder or softer than Autopilot set it.
  // Applied AFTER the level plan on purpose: the plan's own job is to hold the vocal at its
  // target against the beat, so a trim fed through it would be undone (and a boost can be
  // clamped by its no-clipping rule). Everything built from the voice below (space, harmony,
  // mid dip, instrument balance) follows the new level, so the mix stays in proportion.
  const trimDb = Math.max(-9, Math.min(6, Number(opt.vocalTrimDb) || 0));
  // a finished vocal riding with the beat makes "the beat" louder than the instrumental, so take that back off the voice
  const besideDb = Math.min(6, Math.max(0, Number(window.VLBesideDb) || 0));
  if (besideDb >= 0.05) for (let c = 0; c < vocalChannels.length; c++) { const k = Math.pow(10, -besideDb / 20); vocalChannels[c] = vocalChannels[c].map((v) => v * k); }
  if (Math.abs(trimDb) >= 0.05) {
    const k = Math.pow(10, trimDb / 20);
    for (let c = 0; c < vocalChannels.length; c++) {
      const src = vocalChannels[c], out = new Float32Array(src.length);
      for (let i = 0; i < src.length; i++) out[i] = src[i] * k;
      vocalChannels[c] = out;
    }
    lines.push(`Vocal loudness: you asked for the voice ${Math.abs(trimDb).toFixed(1)} dB ${trimDb > 0 ? "louder" : "softer"} than Autopilot set it, against the beat.`);
  }

  if (plan.warning) lines.push(plan.warning);
  else if (plan.mode === "off") lines.push("Left the vocal and beat levels as they are.");
  else {
    lines.push(`Set the voice ${signed(plan.options.vocalAboveBeatDb)} LU against the beat` +
      (plan.mode === "dynamic" ? ` and rides it up to ±${plan.options.rangeDb} dB as the music changes (${plan.events.length} moves).` : "."));
  }

  // Without the studio stages, mix the levelled vocal and finish (the older path).
  if (!Studio || (!opt.effects && !opt.master)) {
    const out = await Levels.process(state, levelOptions, finished);
    state.autoMixParams = params;
    state.mixReport = { lines };
    showReport(lines);
    return out;
  }

  // 4. Space: reverb + echo, placed using the vocal's own fader.
  // Amounts are NOT fixed — they come from listening to how dry/rough the
  // vocal already is and how dense the beat is.
  const Fx = window.VLFxPlus && window.VLFxPlus.engine;
  let fx = null, stems = [], beatForMix = beatChannels;
  let space = null;
  if (opt.effects) {
    setStatus("Adding space…");
    await nextFrame();
    const placed = engine.placeVocal(vocalChannels, sr, plan, Math.ceil(plan.totalSec * sr));

    // ---- Listen: how much space can this vocal take before it gets rough? ----
    space = measureSpaceBudget(placed, beatChannels, sr, state.beatBpm, brain && brain.vibe);
    if (recipe) {
      space = Object.assign({}, space);
      space.reverbBelowDb = Math.max(8, (space.reverbBelowDb || 16) + recipe.reverbBelowAdd);
      space.echoBelowDb = Math.max(10, (space.echoBelowDb || 22) + recipe.echoBelowAdd);
      space.reverbSecMax = Math.max(0.35, (space.reverbSecMax || 1.4) * recipe.reverbScale);
      space.midDuckDb = Math.max(0, (space.midDuckDb || 0) * recipe.midDuckScale);
      if (recipe.preferDoubler === true) space.useDoubler = true;
      if (recipe.preferDoubler === false) space.useDoubler = false;
      if (recipe.forceMinimalFx) {
        space.useDoubler = false;
        space.useRoom = false;
        space.reverbBelowDb = Math.max(space.reverbBelowDb, 24);
        space.echoBelowDb = Math.max(space.echoBelowDb, 26);
        space.reverbSecMax = Math.min(space.reverbSecMax, 0.7);
      }
    }
    if (strainStrength > 0) {
      // keep the strained parts from being pushed forward: less dip in the beat, less width, less reverb
      space = Object.assign({}, space);
      space.midDuckDb = (space.midDuckDb || 0) * (1 - 0.6 * strainStrength);
      space.doublerBelowDb = (space.doublerBelowDb || 13) + 3 * strainStrength;
      space.reverbBelowDb = (space.reverbBelowDb || 16) + 2 * strainStrength;
      lines.push("This take has strained moments, so the mid dip in the beat, the double and the reverb are held back to keep them from standing out.");
    }
    lines.push(space.reason);

    // the echo repeats on a musical fraction of the beat when the tempo is known
    let synced = Fx ? Fx.echoTime(state.beatBpm) : null;
    if (brain) {
      const e = MB.echo(brain, synced);      // pick the note length whose repeats finish inside this singer's pauses
      if (e && e.sec) { synced = Object.assign({}, synced || {}, { sec: e.sec, label: e.label }); if (e.note) lines.push(e.note); }
    }
    // and the reverb tail shortens with the tempo: long tails smear fast music and make it feel slow
    let tail = Fx ? Fx.reverbTime(state.beatBpm) : null;
    if (tail && brain) tail = MB.reverbTail(brain, tail);
    // v2.71.0: one space only. The ambience replaces Pipeline's own reverb, echo and room, which stacked under the voice
    const oneSpace = !!(window.VLBright && !window.VLAllProduced);
    if (oneSpace) { space.reverbBelowDb = 60; space.echoBelowDb = 60; space.useRoom = false; }
    const fxOptions = {
      reverbBelowDb: space.reverbBelowDb,
      echoBelowDb: space.echoBelowDb,
      duckDepth: space.duckDepth
    };
    if (synced) fxOptions.echoSec = synced.sec;
    // Cap reverb length when the vocal is already wet/rough
    if (tail) fxOptions.reverbSec = Math.min(tail, space.reverbSecMax);
    else fxOptions.reverbSec = space.reverbSecMax;

    if (space.reverbBelowDb >= 28) {
      // Essentially dry: skip reverb, keep only a tiny echo if any
      fxOptions.reverb = false;
    }

    fx = await Studio.renderFx(placed, sr, fxOptions);
    if (synced) {
      const echoDb = space.echoBelowDb;
      fx.report = fx.report.map((l) => l.startsWith("Added a short echo")
        ? `Added an echo timed to ${synced.label} of the beat (${Math.round(synced.sec * 1000)} ms), ${echoDb} dB below the voice, dipping out of the way while you sing.`
        : l);
    }
    // Rewrite reverb report line with the adaptive level
    fx.report = fx.report.map((l) => {
      if (l.startsWith("Added a ") && l.includes("plate-style reverb")) {
        return `Added a ${Number(fxOptions.reverbSec).toFixed(1)} second plate-style reverb for depth, ${space.reverbBelowDb} dB below the voice, dipping out of the way while you sing.`;
      }
      return l;
    });
    if (space.reverbBelowDb >= 28) {
      fx.report = fx.report.filter((l) => !l.includes("plate-style reverb"));
      fx.report.unshift("Kept the vocal dry: this take is already wet or noisy, so reverb would make it rougher.");
    }
    lines.push(...fx.report);

    if (Fx) {
      setStatus("Widening the voice and making room in the beat…");
      await nextFrame();
      // optional: a higher harmony layer, built from the finished vocal and kept inside the key
      const degrees = state.harmonyDegrees || 0;
      const Tune = window.VLTune;
      if (degrees && Tune && Tune.harmonizeVocal) {
        const keyOpts = state.tuneOptions || (state.beatKey && state.beatKey.key
          ? { rootPc: Tune.noteNames.indexOf(state.beatKey.key), scale: String(state.beatKey.scale).toLowerCase(), refCents: 0 } : null);
        if (keyOpts) {
          setStatus("Building the harmony…");
          await nextFrame();
          try {
            const h = await Tune.harmonizeVocal(vocalChannels, sr, Object.assign({}, keyOpts, { degrees }), (f) => setStatus(`Building the harmony… ${Math.round(f * 100)}%`));
            // built from the lead, so it has the lead's exact timing and vibrato: make it sound like another singer (a little later, a drift of its own)
            const BK = window.VLBacking;
            let hAudio = h.audio.harmony, human = false;
            if (BK) { try { hAudio = BK.humanize(hAudio, sr, { layer: 0, seed: 17 }); human = true; } catch (e) { console.warn("harmony humanize failed", e); } }
            const hPlaced = engine.placeVocal(hAudio, sr, plan, Math.ceil(plan.totalSec * sr));
            const stem = Fx.harmonyStem(hPlaced, sr, { belowDb: space.harmonyBelowDb });
            const names = { 2: "a third", 4: "a fifth", 7: "an octave" };
            lines.push(`Added a harmony ${names[degrees] || "above"} above the lead, in the beat's key, ${stem.belowDb} dB below the voice.`);
            if (human) lines.push("The harmony comes in a little after the lead, each phrase by a slightly different amount, with a drift of its own, so it sounds like a second singer and not a copy.");
            // one room of its own, dipping under the lead while it sings (the harmony had no reverb at all before)
            let stemOut = stem.channels;
            if (BK && space.reverbBelowDb < 28) {
              try {
                const bus = await BK.treatHarmonyBus(stem.channels, sr, Fx.toMono(placed), { glue: false, roomBelowDb: Math.max(8, space.reverbBelowDb - 3), swingDb: 3, carveDb: 3.5 }, { deps: window.VLFx });
                stemOut = bus.channels; bus.notes.forEach((t) => lines.push(t));
              } catch (e) { console.warn("harmony room failed", e); lines.push("The harmony went in without its own room (it could not be built)."); }
            }
            stems.push(stemOut);
          } catch (error) {
            console.error(error);
            lines.push("Skipped the harmony: it could not be built for this vocal.");
          }
        } else {
          lines.push("Skipped the harmony: the beat's key is not known yet.");
        }
      }

      // Doubler only when the vocal is clean enough to take width
      if (window.VLBright && !window.VLAllProduced) {
        const space_ = window.VLSpaceOff ? null : window.VLBright.ambience(placed, sr);
        if (space_) stems.push(space_);
        window.VLStems = { sr, voice: placed.map((c) => c.slice()), space: space_, beat: beatChannels.map((c) => c.slice()) };      // for "Edit in Studio"
        lines.push("Added a short, dark stereo ambience behind the voice (no doubled copy): quiet while you sing, it blooms between lines.");
      } else if (space.useDoubler && !window.VLNoDouble && !window.VLAllProduced) {
        const dbl = Fx.doubler(placed, sr, { belowDb: space.doublerBelowDb });
        stems.push(dbl.channels);
        lines.push(`Added a subtle double (two copies a few cents apart, ${dbl.belowDb} dB below the voice) for width.`);
      } else {
        lines.push("Skipped the double: the vocal is already thick or noisy, so width would blur it.");
      }

      // Resonance: a calculated shimmer layer (natural double + one soft echo + ghost harmony). Only when you ask for it.
      const resMode = opt.resonance || "off";
      if (resMode !== "off") {
        const RS = window.VLResonance;
        if (!RS || !RS.ready() || !brain) {
          lines.push("Skipped resonance: it needs the mix brain and resonance.js to calculate it.");
        } else {
          const rp = RS.plan(brain, resMode);
          lines.push(...rp.notes);
          if (rp.use) {
            setStatus("Building the resonance layer…");
            await nextFrame();
            try {
              let haloPlaced = null;
              const hp = rp.params;
              if (hp.halo !== "off") {
                const Tune2 = window.VLTune;
                const keyO = state.tuneOptions || (state.beatKey && state.beatKey.key && Tune2
                  ? { rootPc: Tune2.noteNames.indexOf(state.beatKey.key), scale: String(state.beatKey.scale).toLowerCase(), refCents: 0 } : null);
                let hCh;
                if (hp.halo === "octave" || !keyO || !Tune2 || !Tune2.harmonizeVocal) {
                  hCh = (await window.VLFx.runTask("shiftConst", { channels: vocalChannels, sr, cents: 1200 })).channels;     // a plain octave up
                } else {
                  const h = await Tune2.harmonizeVocal(vocalChannels, sr, Object.assign({}, keyO, { degrees: RS.DEGREES[hp.halo] || 2 }));
                  hCh = h.audio.harmony;
                }
                haloPlaced = engine.placeVocal(hCh, sr, plan, Math.ceil(plan.totalSec * sr));
              }
              const layer = RS.build(placed, sr, hp, haloPlaced, { keepLength: true });
              stems.push(layer.channels);
            } catch (error) {
              console.error(error);
              lines.push("Skipped resonance: it could not be built for this vocal.");
            }
          }
        }
      }

      // Ambient bloom: keeps the room breathing after each line (calculated; "Off" skips it)
      const bloomMode = opt.ambience || "auto";
      if (bloomMode !== "off" && brain && Studio.renderBloom) {
        const bp = MB.bloom(brain, bloomMode);
        lines.push(...bp.notes);
        if (bp.use) {
          try {
            setStatus("Adding the room between the lines…");
            await nextFrame();
            const bl = await Studio.renderBloom(placed, sr, bp.options);
            stems.push(bl.channels);
          } catch (error) {
            console.error(error);
            lines.push("Skipped the ambient bloom (something went wrong building it).");
          }
        }
      }

      // v2.46.0: two bands, deeper, only while the voice sings: 3 kHz (where the voice is understood and snares, keys and hats compete) and 320 Hz
      // (the low-mid body of the chords and bass guitar that builds up under the voice). Kick and sub are left alone.
      const vm = Fx.toMono(placed), dHi = Math.min(3.6, Math.max(1.5, space.midDuckDb * 1.8)), dLo = Math.min(2.5, Math.max(1.0, space.midDuckDb * 1.2));
      const dip = Fx.duckBeatMid(beatChannels, vm, sr, { depthDb: dHi, maxDb: 4.5, centerHz: 3000, q: 1.2 });
      const dip2 = Fx.duckBeatMid(dip.channels, vm, sr, { depthDb: dLo, maxDb: 3, centerHz: 320, q: 0.9 });
      beatForMix = dip2.channels;
      lines.push(`Dipped the beat while you sing, so the voice sits on top of it: up to ${Number(dip.depthDb).toFixed(1)} dB around 3 kHz (where the voice is understood) and up to ${Number(dip2.depthDb).toFixed(1)} dB around 320 Hz (where chords and bass build up under it). Kick and sub are left alone.`);
    }
  }

  // 4b. Instrument balance: the beat's piano, keys, guitars, pads, snare and hats, so they are heard under the voice.
  // Measured against the voice as it is placed (after the mid dip above), and only as far as needed.
  const Bal = window.VLBalance;
  const balancePreset = typeof state.instrumentBalance === "string" ? state.instrumentBalance : "balanced";
  if (Bal && Bal.balanceBeat && balancePreset !== "off") {
    setStatus("Balancing the instruments…");
    await nextFrame();
    try {
      const placedForBalance = engine.placeVocal(vocalChannels, sr, plan, Math.ceil(plan.totalSec * sr));
      const mono = placedForBalance.length === 1 ? placedForBalance[0] : (() => {
        const m = new Float32Array(placedForBalance[0].length);
        for (let c = 0; c < placedForBalance.length; c++) for (let i = 0; i < m.length; i++) m[i] += placedForBalance[c][i] / placedForBalance.length;
        return m;
      })();
      const bal = Bal.balanceBeat(beatForMix, mono, sr, { preset: balancePreset });
      if (bal.applied) beatForMix = bal.channels;
      lines.push(...bal.report);
    } catch (error) {
      console.error("Instrument balance failed:", error);
      lines.push("Instrument balance skipped (something went wrong); the beat was left as it is.");
    }
  }

  // 4c. v2.46.0 phone check: play the mix the way a small phone speaker does (mono, about 300 Hz to 8 kHz) and measure how far the voice stands above the
  // beat in 1-4 kHz, where it is understood. If it is not clear (under +8 dB typically, under +5 dB at its weakest) the voice gets a small presence lift
  // and the beat a small dip at 3 kHz, up to 3 and 2.5 dB, and it is measured again.
  if (Fx && Fx.clarityCheck && Studio && Studio.engine && Studio.engine.design && opt.phoneCheck !== false) {
    try {
      setStatus("Checking how it sounds on a phone speaker…");
      await nextFrame();
      const zeros = (chs) => chs.map((c) => new Float32Array(c.length)), mixOpt = { extras: [], tailSec: 0, skipTrim: true }, E = Studio.engine;
      const measure = () => {
        const v = engine.mix(vocalChannels, zeros(beatForMix), sr, plan, mixOpt).channels, b = engine.mix(zeros(vocalChannels), beatForMix, sr, plan, mixOpt).channels;
        return Fx.clarityCheck(Fx.toMono(v), Fx.toMono(b), sr);
      };
      const cc = measure();
      if (cc.medianDb === null) lines.push("Phone check: too little singing to judge.");
      else {
        const CL3 = (window.VLLite && window.VLLite.clarity) || 0, need = Math.max(0, 8 + 2 * CL3 - cc.medianDb, 5 + 2 * CL3 - cc.weakDb);
        if (need <= 0.5) lines.push("Phone check: on a small phone speaker the voice stands " + cc.medianDb.toFixed(1) + " dB above the beat in 1-4 kHz (" + cc.weakDb.toFixed(1) + " dB at its weakest), which is clear, so nothing was changed.");
        else {
          const lift = Math.min(3, need * 0.6), cut = Math.min(2.5, need * 0.5);
          const up = E.design.peaking(3000, lift, 1.1, sr), down = E.design.peaking(3000, -cut, 1.1, sr);
          for (let c = 0; c < vocalChannels.length; c++) vocalChannels[c] = E.runCascade(vocalChannels[c], [up]);
          beatForMix = beatForMix.map((x) => E.runCascade(x, [down]));
          const after = measure();
          lines.push("Phone check: on a small phone speaker the voice stood only " + cc.medianDb.toFixed(1) + " dB above the beat in 1-4 kHz (" + cc.weakDb.toFixed(1) + " dB at its weakest), so the voice got +" + lift.toFixed(1) + " dB and the beat -" + cut.toFixed(1) + " dB at 3 kHz; now " + (after.medianDb !== null ? after.medianDb.toFixed(1) + " dB (" + after.weakDb.toFixed(1) + " at its weakest)." : "not measurable."));
        }
      }
    } catch (phoneErr) { console.warn("Phone check failed", phoneErr); lines.push("Phone check skipped (something went wrong); the mix was left as it is."); }
  }

  // 5. Mix
  setStatus("Mixing…");
  await nextFrame();
  const mixed = engine.mix(vocalChannels, beatForMix, sr, plan, {
    extras: (fx ? [fx.channels] : []).concat(stems),
    tailSec: fx ? fx.tailSec : 0,
    skipTrim: true
  });
  let channels = mixed.channels;

  // One small room around the whole mix — only when the vocal can take it.
  if (Fx && opt.effects && space && space.useRoom) {
    setStatus("Gluing the voice and beat together…");
    await nextFrame();
    const rm = Fx.room(channels, sr, { rt60: space.roomRt60, belowDb: space.roomBelowDb });
    for (let c = 0; c < channels.length; c++) {
      const w = rm.channels[c] || rm.channels[0], x = channels[c];
      for (let i = 0; i < x.length && i < w.length; i++) x[i] += w[i];
    }
    lines.push(`Put a little of one small room (${rm.rt60.toFixed(2)} s, ${rm.belowDb} dB below the mix) around both the voice and the beat, so they sound like they were recorded in the same space.`);
  } else if (Fx && opt.effects && space && !space.useRoom) {
    lines.push("Skipped the shared room: the vocal needs to stay dry and forward.");
  }

  // 6. Master
  let masterInfo = null, masterTarget = null;
  if (opt.master) {
    setStatus("Mastering…");
    await nextFrame();
    // A loudness target you picked is used as it is. On "Auto" the target is worked out from the beat, the style and the take.
    const mbs = brain ? MB.master(brain) : null;
    const userTarget = Number.isFinite(state.masterTargetLufs) ? state.masterTargetLufs : null;
    const target = userTarget != null ? userTarget : (mbs ? mbs.targetLufs : -12);
    masterTarget = target;
    if (mbs) lines.push(...(userTarget != null ? mbs.notes.slice(1) : mbs.notes));
    const mixOnly = window.VLFinishMode === "mix";       // v2.50.0: no glue or loudness push, left at about -18 LUFS for mastering elsewhere
    if (mixOnly) { masterTarget = -18; lines.push("Mix only (your choice): no mastering; the figures below are the quiet level it was left at."); }
    const m = Studio.master(channels, sr, mixOnly ? { targetLufs: -18, glue: false, tidyLowEnd: false, maxLimiterDb: 1 } : Object.assign({ targetLufs: target }, mbs ? { glueOpts: mbs.glueOpts, maxLimiterDb: mbs.maxLimiterDb } : {}));
    channels = m.channels;
    masterInfo = m.report;
    if (masterInfo.lowEnd && masterInfo.lowEnd.length) lines.push(...masterInfo.lowEnd);
    lines.push(`Mastered to ${masterInfo.outputLufs.toFixed(1)} LUFS (was ${masterInfo.inputLufs.toFixed(1)}), true peak ${masterInfo.truePeakDb.toFixed(1)} dBTP` +
      (masterInfo.limiterMaxDb >= 0.5 ? `, limiter working up to ${masterInfo.limiterMaxDb.toFixed(1)} dB.` : ", limiter barely needed."));
    if (!mixOnly && masterInfo.outputLufs < target - 0.6) {
      lines.push(`Stopped ${(target - masterInfo.outputLufs).toFixed(1)} LU short of the ${target} LUFS target: getting there would take more than ${(mbs ? mbs.maxLimiterDb : 4.5).toFixed(1)} dB of limiting on this track, which would squash the drums. Choose a quieter target for a more open sound.`);
    }
  } else {
    // safety: never hand back a mix that clips
    let peak = 0;
    for (const c of channels) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
    if (peak > 0.707) { const k = 0.707 / peak; for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= k; }
  }

  // ---- Final path (locked order): master → trim to beat → soft floor → export ----
  // Always end on the beat's exact length. FX are rendered with a short tail so
  // reverb doesn't click off; we then trim so 2:09 stays 2:09.
  const durationInSec = beat.duration;
  const targetLen = beat.length;
  const lengthBeforeTrim = channels[0].length;
  let didTrim = false;

  if (channels[0].length !== targetLen) {
    didTrim = true;
    const trimmed = [new Float32Array(targetLen), new Float32Array(targetLen)];
    const copyLen = Math.min(targetLen, channels[0].length);
    const fadeSamples = Math.min(Math.round(0.08 * sr), copyLen);
    for (let c = 0; c < 2; c++) {
      const src = channels[c] || channels[0];
      for (let i = 0; i < copyLen; i++) trimmed[c][i] = src[i];
      // fade only when we are cutting a longer buffer
      if (src.length > targetLen) {
        for (let i = 0; i < fadeSamples; i++) {
          trimmed[c][targetLen - fadeSamples + i] *= (fadeSamples - i) / fadeSamples;
        }
      }
    }
    channels = trimmed;
  }

  // Quiet-gap cleaner: only true near-silence. Partial floors (e.g. 0.35)
  // left a grainy "grind" that the master made obvious. We now duck gaps
  // much deeper, open fast on the next phrase, and close slowly so tails
  // don't turn into static.
  {
    const n = channels[0].length;
    const hop = Math.max(1, Math.round(0.01 * sr)); // ~10 ms
    const frames = Math.ceil(n / hop);
    const rms = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      const a = f * hop, b = Math.min(n, a + hop);
      let e = 0, cnt = 0;
      for (let i = a; i < b; i++) {
        for (const ch of channels) {
          const v = ch[i];
          e += v * v;
          cnt++;
        }
      }
      rms[f] = Math.sqrt(e / Math.max(1, cnt));
    }
    // The cleaner is only for stretches where the BEAT is silent too (before the song starts, after it ends, a full stop).
    // Where the beat is playing, the quiet between lines is the song's room and reverb tail: it is left alone, so the
    // ambience doesn't vanish the moment the singer stops.
    const beatRmsF = new Float32Array(frames);
    {
      const bch = [];
      for (let c = 0; c < Math.min(2, beat.numberOfChannels); c++) bch.push(beat.getChannelData(c));
      for (let f = 0; f < frames; f++) {
        const a = f * hop, b = Math.min(n, a + hop, bch[0].length);
        let e = 0, cnt = 0;
        for (let i = a; i < b; i++) for (const ch of bch) { e += ch[i] * ch[i]; cnt++; }
        beatRmsF[f] = cnt ? Math.sqrt(e / cnt) : 0;
      }
    }
    const beatSorted = Float32Array.from(beatRmsF).sort();
    const beatP50 = beatSorted[Math.floor(frames * 0.5)] || 0;
    const beatSilent = Math.max(beatP50 * 0.02, 3e-5);
    const sorted = Float32Array.from(rms).sort();
    const p05 = sorted[Math.max(0, Math.floor(frames * 0.05))] || 0;
    const p50 = sorted[Math.max(0, Math.floor(frames * 0.5))] || 0;
    const p90 = sorted[Math.min(frames - 1, Math.floor(frames * 0.9))] || p50;
    // Only act well under the musical floor — don't touch soft singing
    const thr = Math.max(p05 * 2.2, p50 * 0.025, p90 * 0.008, 1e-7);
    const floorG = 0.06; // ~-24 dB residual instead of -9 dB (was 0.35)
    const openA = 1 - Math.exp(-hop / (0.008 * sr));  // open quick for next line
    const closeA = 1 - Math.exp(-hop / (0.40 * sr)); // close slowly: nothing may be heard to switch off
    let g = 1;
    const gain = new Float32Array(n);
    for (let f = 0; f < frames; f++) {
      let want = 1;
      if (rms[f] < thr && beatRmsF[f] < beatSilent) {
        const ratio = Math.min(1, rms[f] / thr);
        // Smooth curve into the floor (not a hard step)
        want = floorG + (1 - floorG) * (ratio * ratio);
      }
      const alpha = want > g ? openA : closeA;
      g += alpha * (want - g);
      const a = f * hop, b = Math.min(n, a + hop);
      for (let i = a; i < b; i++) gain[i] = g;
    }
    for (const ch of channels) {
      for (let i = 0; i < n; i++) ch[i] *= gain[i];
    }
  }

  // Listen pass: measure finished mix, fix at most 1–2 small issues
  setStatus("Checking the mix…");
  await nextFrame();
  let producerCheck = null, listenCheck = null;
  {
    const qc = listenAndCorrect(channels, sr, harshAuto ? harshAuto.level : (opt.harshness === "auto" ? "standard" : opt.harshness), { beat: beatAsGiven, sr: beat.sampleRate, brain, vocal: vocalChannels, offsetSec: offset, targetLufs: masterTarget });
    channels = qc.channels;
    producerCheck = qc.review;
    listenCheck = qc.check;
    lines.push(...qc.report);
  }

  // v2.33.0: the key check. Listen to the voice that is IN the song against the beat's key (keylisten.js): is it on the key's notes, and does the
  // voice as recorded fit this key or another one? It reports; it never changes the key or the voice (the voice is already inside the master).
  let keyCheck = null;
  try {
    const KL = window.VLKeyListen, TuneK = window.VLTune;
    if (KL && TuneK && TuneK.keyListen && vocalChannels && vocalChannels[0] && vocalChannels[0].length) {
      const NN = TuneK.noteNames, tl = state.tuneListen || null, used = state.tuneOptionsUsed || state.tuneOptions || null, bk = state.beatKey || null, wasTuned = !!state.tunedVocal;
      let key = null;
      if (wasTuned && used && used.rootPc != null) key = { rootPc: used.rootPc, scale: used.scale, refCents: used.refCents || 0, alsoAllow: used.alsoAllow, source: "tune" };
      else if (bk && bk.key && NN.indexOf(bk.key) >= 0) key = { rootPc: NN.indexOf(bk.key), scale: bk.scale, refCents: (state.tuneOptions && state.tuneOptions.refCents) || 0, alsoAllow: bk.alsoAllow, source: bk.source };
      setStatus("Listening to the voice against the key…");
      await nextFrame();
      keyCheck = await KL.listen(vocalChannels, sr, { tune: TuneK, key, tuned: wasTuned, raw: wasTuned && tl ? { fit: tl.keyFit, inKeyPct: tl.inKeyPct } : null, transposed: !!(wasTuned && tl && tl.transposed) });
      if (keyCheck) lines.push(...keyCheck.lines);
    }
  } catch (error) {
    console.error("Key check failed:", error);
    lines.push("Key check skipped (something went wrong); the mix was left as it is.");
  }

  // Assert: soft floor must not change length
  if (channels[0].length !== targetLen) {
    const fixed = [new Float32Array(targetLen), new Float32Array(targetLen)];
    const n = Math.min(targetLen, channels[0].length);
    for (let c = 0; c < 2; c++) {
      const src = channels[c] || channels[0];
      for (let i = 0; i < n; i++) fixed[c][i] = src[i];
    }
    channels = fixed;
  }

  const durationOutSec = targetLen / sr;
  const inLabel = formatMixDuration(durationInSec);
  const outLabel = formatMixDuration(durationOutSec);
  const lengthMatch = Math.abs(durationInSec - durationOutSec) < 0.05;

  // Plain-language length line first (for non-musicians)
  if (lengthMatch && !didTrim) {
    lines.unshift(`Song length: ${inLabel} → ${outLabel} (same as the beat — nothing cut or stretched).`);
  } else if (lengthMatch && didTrim) {
    lines.unshift(`Song length: ${inLabel} → ${outLabel} (matched the beat; extra FX tail trimmed so the ending stays clean).`);
  } else {
    lines.unshift(`Song length: ${inLabel} → ${outLabel}. If these differ, re-run Automix — the final file should match the beat.`);
  }

  const out = new AudioBuffer({ numberOfChannels: 2, length: targetLen, sampleRate: sr });
  out.copyToChannel(channels[0], 0);
  out.copyToChannel(channels[1], 1);

  state.autoMixParams = params;
  state.levelPlan = plan;
  state.mixRecipe = recipe;
  state.vocalAssessment = assessment;
  state.mixReport = {
    lines,
    master: masterInfo,
    producerCheck: producerCheck,
    listenCheck: listenCheck,
    keyListen: keyCheck ? { status: keyCheck.status, numbers: keyCheck.numbers } : null,
    polish: polish,
    recipe: recipe,
    durationInSec,
    durationOutSec,
    durationInLabel: inLabel,
    durationOutLabel: outLabel,
    lengthMatch,
    didTrim,
    samplesIn: beat.length,
    samplesOut: targetLen,
    samplesBeforeTrim: lengthBeforeTrim
  };
  window.dispatchEvent(new Event("vl-levels-updated"));
  showReport(lines);

  return out;
}

window.VLAutomix = {
  process: processAutomix,
  analyzeAudioBuffer,
  calculateAutoMixParams,
  createVocalChain,
  createAutomatedMixGraph,
  renderVocalChain,
  measureChainLatency
};

})();