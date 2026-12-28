document.addEventListener("DOMContentLoaded", () => {

    // =====================================================
    // 1. GET HTML ELEMENTS
    // =====================================================

    const vocalInput = document.getElementById("vocal-input");
    const beatInput = document.getElementById("beat-input");

    const vocalFileName = document.getElementById("vocal-file-name");
    const beatFileName = document.getElementById("beat-file-name");

    const uploadSection = document.getElementById("upload-section");
    const alignmentSection = document.getElementById("alignment-section");
    const analysisSection = document.getElementById("analysis-section");

    const startAlignmentButton = document.getElementById(
        "start-alignment-button"
    );

    const continueAnalysisButton = document.getElementById(
        "continue-analysis-button"
    );

    const alignmentVocalName = document.getElementById(
        "alignment-vocal-name"
    );

    const alignmentBeatName = document.getElementById(
        "alignment-beat-name"
    );

    const beatCanvas = document.getElementById("beat-waveform");
    const vocalCanvas = document.getElementById("vocal-waveform");

    const beatDurationDisplay = document.getElementById("beat-duration");

    const offsetSlider = document.getElementById("offset-slider");
    const offsetValue = document.getElementById("offset-value");

    const vocalOffsetDisplay = document.getElementById(
        "vocal-offset-display"
    );

    const autoAlignButton = document.getElementById("auto-align-button");

    const previewAlignmentButton = document.getElementById(
        "preview-alignment-button"
    );

    const nudgeButtons = document.querySelectorAll("[data-nudge]");

    const playhead = document.getElementById("playhead");
    const loopRegion = document.getElementById("loop-region");
    const loopToggle = document.getElementById("loop-toggle");
    const loopLengthSelect = document.getElementById("loop-length");


    // =====================================================
    // 2. AUDIO VARIABLES
    // =====================================================

    let audioContext;

    let vocalBuffer = null;
    let beatBuffer = null;

    // Positive values move the vocal later relative to the beat.
    let vocalOffset = 0;

    // Read-only window onto the audio state, used by tune.js (step 4).
    window.VLState = {
        get vocalBuffer() { return vocalBuffer; },
        get beatBuffer() { return beatBuffer; },
        get audioContext() { return audioContext; },
        get vocalOffset() { return vocalOffset; },
        get beatBpm() { return detectedBpm; },
        beatKey: null,         // set by runBeatKeyAnalysis
        vocalPitch: null,      // set by runVocalPitchAnalysis (range, lowest note, pitch curve)
        // Used by Beat Lab handoff
        setBeatBuffer(buf) { beatBuffer = buf; },
        setVocalBuffer(buf) { vocalBuffer = buf; },
        ensureAudioContext() {
            if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
            return audioContext;
        }
    };

    // Beat Lab → Pipeline handoff
    // A beat whose tempo/key are already known: told by the Beat Lab (matched by the decoded buffer), or carried from Studio with
    // what the person corrected there (matched by the beat file, because the Pipeline decodes its own copy of it).
    function knownBeatFor(buf) {
        const k = window.VLKnownBeat; if (!k) return null;
        if (k.buffer && k.buffer === buf) return k;
        if (k.fileKey) { const f = beatInput && beatInput.files && beatInput.files[0]; if (f && (f.name + "|" + f.size) === k.fileKey) return k; }
        return null;
    }
    window.addEventListener("vl-set-beat", (ev) => {
        const { buffer, name, meta } = ev.detail || {};
        if (!buffer) return;
        beatBuffer = buffer;
        // The Beat Lab made this beat, so it KNOWS its tempo and key. Using those is exact; re-detecting them from the audio
        // was wrong about one beat in two (a dorian beat read as a major key, a fifth off, the tempo off by 25%).
        window.VLKnownBeat = meta ? { buffer, bpm: meta.bpm, key: meta.key } : null;
        if (beatFileName) beatFileName.textContent = name || "Beat Lab instrumental";
        const chip = document.getElementById("role-beat-chip");
        if (chip) chip.textContent = "Beat: " + (name || "Beat Lab");
        // Clear stale analysis tied to a previous beat
        window.VLState.beatKey = null;
        try {
            if (typeof drawWaveform === "function" && beatCanvas) drawWaveform(beatCanvas, beatBuffer);
        } catch (e) {}
        console.log("[Voxloop] Beat Lab beat loaded into Pipeline", buffer.duration.toFixed(1) + "s");
    });


    // =====================================================
    // 3. DISPLAY SELECTED FILE NAMES
    // =====================================================

    vocalInput.addEventListener("change", () => {

        const file = vocalInput.files[0];

        vocalFileName.textContent = file
            ? file.name
            : "No vocal selected";

    });


    beatInput.addEventListener("change", () => {

        const file = beatInput.files[0];

        beatFileName.textContent = file
            ? file.name
            : "No beat selected";

    });


    // =====================================================
    // 4. LOAD AUDIO AND OPEN ALIGNMENT
    // =====================================================

    startAlignmentButton.addEventListener("click", async () => {

        const vocalFile = vocalInput.files[0];
        const beatFile = beatInput.files[0];
        const hasBeat = !!(beatFile || beatBuffer);

        // Vocal is required; beat can come from file or Beat Lab.
        if (!vocalFile || !hasBeat) {

            if (window.VLModal) {
                window.VLModal.alert(
                    hasBeat
                        ? "Select a vocal track to continue."
                        : "Select a vocal track and an instrumental beat (or create one in Beat Lab).",
                    "Missing tracks"
                );
            }

            return;
        }

        try {

            startAlignmentButton.disabled = true;
            startAlignmentButton.textContent = "Loading audio...";

            // Create the browser audio engine.
            audioContext = new (
                window.AudioContext || window.webkitAudioContext
            )();

            // Decode both audio files.
            if (beatFile) {
                [vocalBuffer, beatBuffer] = await Promise.all([
                    decodeFile(audioContext, vocalFile),
                    decodeFile(audioContext, beatFile)
                ]);
            } else {
                // Beat already provided by Beat Lab
                vocalBuffer = await decodeFile(audioContext, vocalFile);
            }

            // Display selected track names.
            alignmentVocalName.textContent = vocalFile.name;
            // (a beat made in the Beat Lab has no file, only its name: using beatFile.name here crashed the alignment step)
            alignmentBeatName.textContent = beatFile ? beatFile.name : (beatFileName && beatFileName.textContent) || "Beat Lab instrumental";

            // Display beat duration.
            beatDurationDisplay.textContent = formatTime(
                beatBuffer.duration
            );

            // Start with zero offset.
            vocalOffset = 0;

            offsetSlider.value = "0";

            updateOffsetDisplay();

            // Hide upload section.
            uploadSection.classList.add("hidden");

            // Show alignment section.
            alignmentSection.classList.remove("hidden");

            // Draw the waveforms now that the section has a real width.
            drawWaveform(beatCanvas, beatBuffer);
            drawWaveform(vocalCanvas, vocalBuffer);

            // Park the playhead just before the vocal comes in.
            setPlayhead(detectAudioStart(vocalBuffer) - 1, false);

            alignmentSection.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });

        } catch (error) {

            console.error(error);

            if (window.VLModal) {
                window.VLModal.alert(
                    "Could not read one of the audio files. Try another format (WAV, MP3, M4A).",
                    "Could not load audio"
                );
            }

        } finally {

            startAlignmentButton.disabled = false;

            startAlignmentButton.textContent = "Continue to Alignment";

        }

    });


    // =====================================================
    // 5. VOCAL POSITION SLIDER
    // =====================================================

    offsetSlider.addEventListener("input", () => {

        setVocalOffset(parseFloat(offsetSlider.value));

    });


    // Fine adjustment: 1 ms and 10 ms nudges.
    nudgeButtons.forEach((button) => {

        button.addEventListener("click", () => {

            if (!vocalBuffer) return;

            setVocalOffset(
                vocalOffset + parseFloat(button.dataset.nudge)
            );

        });

    });


    // =====================================================
    // 6. DRAG THE VOCAL WAVEFORM
    // =====================================================

    let dragging = false;

    let dragStartX = 0;
    let dragStartOffset = 0;


    // Remember where the drag started.
    vocalCanvas.addEventListener("pointerdown", (event) => {

        if (!vocalBuffer) return;

        dragging = true;

        dragStartX = event.clientX;

        dragStartOffset = vocalOffset;

        vocalCanvas.setPointerCapture(event.pointerId);

    });


    // Update vocal offset while dragging.
    vocalCanvas.addEventListener("pointermove", (event) => {

        if (!dragging || !vocalBuffer) return;

        const secondsPerPixel = getTimelineSecondsPerPixel();

        const movementSeconds =
            (event.clientX - dragStartX) * secondsPerPixel;

        setVocalOffset(dragStartOffset + movementSeconds);

    });


    // Stop dragging when the pointer is released.
    vocalCanvas.addEventListener("pointerup", () => {

        dragging = false;

    });


    vocalCanvas.addEventListener("pointercancel", () => {

        dragging = false;

    });


    // =====================================================
    // 7. AUTOMATIC ALIGNMENT
    // =====================================================

    autoAlignButton.addEventListener("click", async () => {

        if (!vocalBuffer || !beatBuffer) return;

        autoAlignButton.disabled = true;

        autoAlignButton.textContent = "Analyzing...";

        try {

            // Find the first audible point in both tracks.
            const vocalStart = detectAudioStart(vocalBuffer);

            const beatStart = detectAudioStart(beatBuffer);

            // Calculate the difference between their start times.
            setVocalOffset(beatStart - vocalStart);

        } finally {

            autoAlignButton.disabled = false;

            autoAlignButton.textContent = "Auto Align";

        }

    });


    // =====================================================
    // 8. PLAYHEAD AND LIVE PREVIEW
    // =====================================================
    // The white line is the playhead: it marks where playback starts.
    // Play Preview plays the beat and the vocal from there. With Loop
    // on, the same few seconds repeat, so you can adjust the vocal and
    // hear the result immediately without waiting for the song.
    // Moving the vocal re-times ONLY the vocal. The beat never changes.

    // How far ahead audio is scheduled. Both tracks are placed on the
    // audio clock, so the gap between them is exact to the sample.
    const PREVIEW_LEAD = 0.03;

    // Short crossfade when the vocal is re-timed, so it doesn't click.
    const PREVIEW_FADE = 0.008;

    // Tiny fades at loop edges so the loop point doesn't click.
    const EDGE_FADE = 0.002;

    let playheadTime = 0;       // where playback starts (seconds)
    let preview = null;         // null while stopped
    let scrubbing = false;      // true while the playhead is being dragged


    // ---------- playhead position and loop region ----------

    function getLoopLength() {

        return parseFloat(loopLengthSelect.value) || 4;

    }


    function drawPlayhead(seconds) {

        if (!beatBuffer) return;

        playhead.style.left =
            (seconds / beatBuffer.duration) * 100 + "%";

    }


    function drawLoopRegion() {

        if (!beatBuffer || !loopToggle.checked) {

            loopRegion.classList.add("hidden");

            return;
        }

        const length = Math.min(
            getLoopLength(),
            beatBuffer.duration - playheadTime
        );

        loopRegion.style.left =
            (playheadTime / beatBuffer.duration) * 100 + "%";

        loopRegion.style.width =
            (length / beatBuffer.duration) * 100 + "%";

        loopRegion.classList.remove("hidden");

    }


    function setPlayhead(seconds, restartIfPlaying = true) {

        if (!beatBuffer) return;

        playheadTime = clamp(
            seconds,
            0,
            Math.max(0, beatBuffer.duration - 0.1)
        );

        drawPlayhead(playheadTime);

        drawLoopRegion();

        if (restartIfPlaying && preview) {
            restartLivePreview();
        }

    }


    // ---------- moving the playhead with the mouse or finger ----------

    function timeFromPointer(event) {

        const rect = beatCanvas.getBoundingClientRect();

        return (
            (event.clientX - rect.left) / rect.width
        ) * beatBuffer.duration;

    }


    // Both the beat waveform (click anywhere) and the white line
    // itself (drag it) move the playhead.
    [beatCanvas, playhead].forEach((element) => {

        element.addEventListener("pointerdown", (event) => {

            if (!beatBuffer) return;

            scrubbing = true;

            element.setPointerCapture(event.pointerId);

            setPlayhead(timeFromPointer(event), false);

        });

        element.addEventListener("pointermove", (event) => {

            if (!scrubbing) return;

            setPlayhead(timeFromPointer(event), false);

        });

        const release = () => {

            if (!scrubbing) return;

            scrubbing = false;

            // If music is playing, jump to the new spot.
            if (preview) restartLivePreview();

        };

        element.addEventListener("pointerup", release);

        element.addEventListener("pointercancel", release);

    });


    loopToggle.addEventListener("change", () => {

        drawLoopRegion();

        if (preview) restartLivePreview();

    });

    loopLengthSelect.addEventListener("change", () => {

        drawLoopRegion();

        if (preview) restartLivePreview();

    });


    // ---------- play / stop ----------

    previewAlignmentButton.addEventListener("click", () => {

        if (preview) {
            stopLivePreview();
        } else {
            startLivePreview();
        }

    });


    function startLivePreview() {

        if (!audioContext || !vocalBuffer || !beatBuffer) return;

        if (audioContext.state === "suspended") {
            audioContext.resume();
        }

        const beatGain = audioContext.createGain();
        beatGain.gain.value = 0.75;
        beatGain.connect(audioContext.destination);

        const vocalBus = audioContext.createGain();
        vocalBus.gain.value = 1;
        vocalBus.connect(audioContext.destination);

        preview = {
            beatGain,
            vocalBus,
            passes: [],
            tickTimer: null,
            frame: null,
            refreshQueued: false
        };

        schedulePass(audioContext.currentTime + PREVIEW_LEAD);

        // Keeps the loop going and tidies up finished audio.
        preview.tickTimer = setInterval(previewTick, 25);

        preview.frame = requestAnimationFrame(animatePlayhead);

        previewAlignmentButton.innerHTML = VLI("stop", 16) + " Stop Preview";

    }


    function stopLivePreview() {

        if (!preview) return;

        const old = preview;

        preview = null;

        clearInterval(old.tickTimer);

        cancelAnimationFrame(old.frame);

        // Fade out quickly, then stop, so stopping doesn't click.
        const now = audioContext.currentTime;

        [old.beatGain, old.vocalBus].forEach((gain) => {

            gain.gain.cancelScheduledValues(now);

            gain.gain.setTargetAtTime(0, now, 0.004);

        });

        const stopAt = now + 0.03;

        old.passes.forEach((pass) => {

            try { pass.beatSource.stop(stopAt); } catch (error) { /* done */ }

            pass.vocals.forEach((vocal) => {

                try { vocal.source.stop(stopAt); } catch (error) { /* done */ }

            });

        });

        setTimeout(() => {

            old.beatGain.disconnect();

            old.vocalBus.disconnect();

        }, 150);

        // The line goes back to where playback began.
        drawPlayhead(playheadTime);

        previewAlignmentButton.innerHTML = VLI("play", 16) + " Play Preview";

    }


    function restartLivePreview() {

        stopLivePreview();

        startLivePreview();

    }


    // ---------- scheduling ----------

    // Fade in and out at the edges of a stretch of audio.
    function shapeEnvelope(param, from, to, fadeIn, fadeOut) {

        param.setValueAtTime(0, from);

        param.linearRampToValueAtTime(1, from + fadeIn);

        if (to - fadeOut > from + fadeIn) {

            param.setValueAtTime(1, to - fadeOut);

            param.linearRampToValueAtTime(0, to);

        }

    }


    // Schedules one pass of the beat (and the vocal under it) starting
    // at `ctxStart` on the audio clock. With Loop off there is a single
    // pass to the end of the song. With Loop on, each pass is one loop
    // length and the next pass is scheduled just before this one ends.
    function schedulePass(ctxStart) {

        const remaining = beatBuffer.duration - playheadTime;

        const length = loopToggle.checked
            ? Math.min(getLoopLength(), remaining)
            : remaining;

        const beatFade = audioContext.createGain();

        shapeEnvelope(
            beatFade.gain,
            ctxStart,
            ctxStart + length,
            EDGE_FADE,
            EDGE_FADE
        );

        beatFade.connect(preview.beatGain);

        const beatSource = audioContext.createBufferSource();

        beatSource.buffer = beatBuffer;

        beatSource.connect(beatFade);

        beatSource.start(ctxStart, playheadTime, length);

        const pass = {
            ctxStart,
            ctxEnd: ctxStart + length,
            beatStart: playheadTime,
            beatSource,
            beatFade,
            vocals: []
        };

        preview.passes.push(pass);

        scheduleVocal(pass, ctxStart, false);

    }


    // Places the vocal under the beat for the part of `pass` that is
    // still to come after `fromCtx`. The vocal's position is always
    //     (where the beat is) - (vocal offset)
    // so changing the offset moves the vocal and nothing else.
    function scheduleVocal(pass, fromCtx, crossfade) {

        const t = Math.max(fromCtx, pass.ctxStart);

        if (t >= pass.ctxEnd) return;

        const beatTime = pass.beatStart + (t - pass.ctxStart);

        const vocalPosition = beatTime - vocalOffset;

        let startCtx = t;
        let startPosition = vocalPosition;

        // Negative: the vocal hasn't started yet, so wait for it.
        if (vocalPosition < 0) {
            startCtx = t - vocalPosition;
            startPosition = 0;
        }

        const duration = pass.ctxEnd - startCtx;

        if (duration <= 0 || startPosition >= vocalBuffer.duration) return;

        const fade = audioContext.createGain();

        shapeEnvelope(
            fade.gain,
            startCtx,
            pass.ctxEnd,
            crossfade ? PREVIEW_FADE : EDGE_FADE,
            EDGE_FADE
        );

        fade.connect(preview.vocalBus);

        const source = audioContext.createBufferSource();

        source.buffer = vocalBuffer;

        source.connect(fade);

        source.start(startCtx, startPosition, duration);

        pass.vocals.push({ source, fade, startCtx });

    }


    // Re-time the vocal inside every pass that is playing or queued.
    function retimeVocal() {

        if (!preview) return;

        const when = audioContext.currentTime + PREVIEW_LEAD;

        preview.passes.forEach((pass) => {

            if (pass.ctxEnd <= when) return;

            pass.vocals.forEach((vocal) => {

                if (vocal.startCtx >= when) {

                    // Hasn't started yet: just cancel it.
                    try { vocal.source.stop(0); } catch (error) { /* done */ }

                } else {

                    // Already playing: fade it out as the new one fades in.
                    vocal.fade.gain.cancelScheduledValues(when);

                    vocal.fade.gain.setValueAtTime(1, when);

                    vocal.fade.gain.linearRampToValueAtTime(
                        0,
                        when + PREVIEW_FADE
                    );

                    try {
                        vocal.source.stop(when + PREVIEW_FADE);
                    } catch (error) { /* done */ }

                }

            });

            pass.vocals = [];

            scheduleVocal(pass, when, true);

        });

    }


    // Called whenever the offset changes. Several quick changes
    // (dragging the slider) are merged into one re-time per frame.
    function refreshLivePreview() {

        if (!preview || preview.refreshQueued) return;

        preview.refreshQueued = true;

        requestAnimationFrame(() => {

            if (!preview) return;

            preview.refreshQueued = false;

            retimeVocal();

        });

    }


    // Runs every 25 ms while playing.
    function previewTick() {

        if (!preview) return;

        const now = audioContext.currentTime;

        const last = preview.passes[preview.passes.length - 1];

        if (loopToggle.checked) {

            // Queue the next lap just before this one ends.
            if (now + 0.2 >= last.ctxEnd) {
                schedulePass(last.ctxEnd);
            }

        } else if (now > last.ctxEnd + 0.05) {

            // Reached the end of the song.
            stopLivePreview();

            return;
        }

        // Release laps that have finished.
        preview.passes = preview.passes.filter((pass) => {

            if (pass.ctxEnd + 0.3 >= now) return true;

            pass.beatFade.disconnect();

            pass.vocals.forEach((vocal) => vocal.fade.disconnect());

            return false;

        });

    }


    // Moves the white line along with the music.
    function animatePlayhead() {

        if (!preview) return;

        if (!scrubbing) {

            const now = audioContext.currentTime;

            const pass = preview.passes.find(
                (p) => now >= p.ctxStart && now < p.ctxEnd
            );

            if (pass) {
                drawPlayhead(pass.beatStart + (now - pass.ctxStart));
            }

        }

        preview.frame = requestAnimationFrame(animatePlayhead);

    }


    // =====================================================
    // 9. CONTINUE TO AUDIO ANALYSIS
    // =====================================================

continueAnalysisButton.addEventListener("click", () => {

    stopLivePreview();

    analysisSection.classList.remove("hidden");

    analysisSection.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });

    runBeatAnalysis();
    runBeatKeyAnalysis();
    runVocalPitchAnalysis();
    runVocalTempoAnalysis();

});


    // =====================================================
    // 9b. BEAT BPM ANALYSIS
    // =====================================================

    const beatBpmValue = document.getElementById("beat-bpm");
    const beatBpmStatus = document.getElementById("beat-bpm-status");
    const bpmAdjust = document.getElementById("bpm-adjust");
    const bpmHalfButton = document.getElementById("bpm-half-button");
    const bpmDoubleButton = document.getElementById("bpm-double-button");
    const bpmAltChips = document.getElementById("bpm-alt-chips");
    const analysisManualBpm = document.getElementById("analysis-manual-bpm");

    let analyzedBeatBuffer = null;
    let detectedBpm = null;
    let originalBpm = null;
    let bpmConfidence = 0;
    let bpmAlternatives = [];

    // Prep (or other steps) can set BPM when analysis missed it
    window.VLSetBeatBpm = function (bpm, meta) {
        const n = Number(bpm);
        if (!(n > 30 && n < 400)) return;
        detectedBpm = n;
        if (originalBpm == null) originalBpm = n;
        if (meta && typeof meta.confidence === "number") bpmConfidence = meta.confidence;
        try { showBpm(); } catch (e) { /* ignore */ }
        // Keep the analysis manual field in sync
        if (analysisManualBpm && document.activeElement !== analysisManualBpm) {
            analysisManualBpm.value = String(Math.round(n * 10) / 10);
        }
        // Unlock prep timing immediately
        try {
            window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: n } }));
        } catch (e) { /* ignore */ }
    };

    async function runBeatAnalysis() {

        // Only analyze each beat once.
        if (!beatBuffer || analyzedBeatBuffer === beatBuffer) return;

        const currentBeat = beatBuffer;

        analyzedBeatBuffer = currentBeat;

        beatBpmValue.textContent = "…";
        beatBpmStatus.textContent = "Analyzing beat…";
        bpmAdjust.classList.add("hidden");
        bpmAlternatives = [];
        if (bpmAltChips) bpmAltChips.innerHTML = "";

        try {

            const known = knownBeatFor(currentBeat);
            const result = (known && known.bpm > 30)
                ? { bpm: known.bpm, confidence: 1, alternatives: [] }          // told by the Beat Lab: no guessing
                : await window.VLAnalysis.analyzeBpm(currentBeat);

            // Ignore the result if a different beat was loaded meanwhile.
            if (analyzedBeatBuffer !== currentBeat) return;

            if (result.bpm === null) {

                beatBpmValue.textContent = "—";
                beatBpmStatus.textContent =
                    "Couldn’t read a clear tempo from this beat. " +
                    "If the file name or beat page shows a number (like 95 or 140), type it under Manual BPM — that unlocks timing tools.";
                // Still show adjust row so ÷2/×2 + alts can appear once they type
                bpmAdjust.classList.add("hidden");
                return;
            }

            detectedBpm = result.bpm;
            originalBpm = result.bpm;
            bpmConfidence = result.confidence;
            bpmAlternatives = Array.isArray(result.alternatives) ? result.alternatives : [];

            showBpm();

            bpmAdjust.classList.remove("hidden");
            renderBpmAlternatives();

            if (analysisManualBpm) {
                analysisManualBpm.value = String(Math.round(result.bpm * 10) / 10);
            }

            try {
                window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: result.bpm } }));
            } catch (e) { /* ignore */ }

            // Second opinion from music knowledge (only for tempos we listened for, not ones the Beat Lab told us).
            if (!(known && known.buffer === currentBeat && known.bpm > 30)) refineTempoByStyle(currentBeat, result.bpm);

        } catch (error) {

            console.error(error);

            analyzedBeatBuffer = null;

            beatBpmValue.textContent = "—";
            beatBpmStatus.textContent = "Couldn’t analyze this beat. Type the tempo number under Manual BPM if you have it.";

        }

    }


    // Half / double time is the one thing a tempo detector cannot settle by itself: 68 and 136 are the same pulse.
    // Once the beat's style is known (the genre sensor), the style's normal count decides. Never overrides a tempo the user changed.
    function refineTempoByStyle(beat, bpm) {
        setTimeout(function () {
            try {
                const MT = window.MusicTheory, G = window.VLGenre;
                if (!(MT && G && G.detect) || analyzedBeatBuffer !== beat || detectedBpm !== bpm || originalBpm !== bpm) return;
                const chans = []; for (let c = 0; c < Math.min(2, beat.numberOfChannels); c++) chans.push(beat.getChannelData(c).subarray(0, Math.min(beat.length, beat.sampleRate * 75)));
                const g = G.detect(chans, beat.sampleRate, { bpm: bpm });
                if (!g || !g.decided || g.confidence < 0.5) return;
                const rt = MT.reconcileTempo(bpm, g.sub === "amapiano" ? "amapiano" : g.styleId, { label: g.label });
                if (!rt.changed || analyzedBeatBuffer !== beat || detectedBpm !== bpm) return;
                detectedBpm = rt.bpm; originalBpm = rt.bpm;
                showBpm();
                beatBpmStatus.textContent = rt.reason + ". (Tap Double speed if this beat feels faster to you.)";
                if (analysisManualBpm) analysisManualBpm.value = String(Math.round(rt.bpm * 10) / 10);
                window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: rt.bpm } }));
            } catch (e) { /* the first answer stands */ }
        }, 60);
    }

    function formatBpm(bpm) {

        // Show whole numbers when the result is within 0.15 of one.
        return Math.abs(bpm - Math.round(bpm)) < 0.15
            ? String(Math.round(bpm))
            : bpm.toFixed(1);

    }


    function showBpm() {

        if (detectedBpm == null) {
            beatBpmValue.textContent = "—";
            return;
        }

        beatBpmValue.textContent = formatBpm(detectedBpm);

        if (originalBpm != null && Math.abs(detectedBpm - originalBpm) < 0.05) {

            if (bpmConfidence >= 0.7) {
                beatBpmStatus.textContent =
                    "Looks solid — this is the beat’s speed (beats per minute).";
            } else if (bpmConfidence >= 0.45) {
                beatBpmStatus.textContent =
                    "Good guess. If timing tools feel off later, try “Half speed” or “Double speed” below.";
            } else {
                beatBpmStatus.textContent =
                    "Unsure on this beat. If the song feels twice as fast or slow, tap Half / Double speed — you don’t need to know music theory.";
            }

        } else if (originalBpm != null) {

            beatBpmStatus.textContent =
                `Using ${formatBpm(detectedBpm)} (changed from ${formatBpm(originalBpm)}). Timing tools will use this.`;

        } else {

            beatBpmStatus.textContent =
                `Using ${formatBpm(detectedBpm)} BPM that you entered. Timing tools are unlocked.`;

        }

        bpmAdjust.classList.remove("hidden");

        // Keep half/double labels clear for non-musicians
        if (bpmHalfButton && detectedBpm != null) {
            const h = detectedBpm / 2;
            bpmHalfButton.textContent = h >= 20 ? `Half speed (${formatBpm(h)})` : "Half speed";
        }
        if (bpmDoubleButton && detectedBpm != null) {
            const d = detectedBpm * 2;
            bpmDoubleButton.textContent = d <= 400 ? `Double speed (${formatBpm(d)})` : "Double speed";
        }

        renderBpmAlternatives();

        // The vocal is judged against the beat, so refresh that comparison.
        showVocalTempo();

    }

    function renderBpmAlternatives() {
        if (!bpmAltChips) return;
        bpmAltChips.innerHTML = "";
        if (!bpmAlternatives.length || detectedBpm == null) return;
        const seen = {};
        bpmAlternatives.forEach((a) => {
            const b = Number(a.bpm);
            if (!(b > 40 && b < 240)) return;
            if (Math.abs(b - detectedBpm) / detectedBpm < 0.03) return;
            const key = formatBpm(b);
            if (seen[key]) return;
            seen[key] = true;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "chip-button";
            if (a.why === "half") {
                btn.textContent = `Try ${key} (half)`;
                btn.title = "Use if the current speed feels twice as fast as the song";
            } else if (a.why === "double") {
                btn.textContent = `Try ${key} (double)`;
                btn.title = "Use if the current speed feels twice as slow as the song";
            } else {
                btn.textContent = `Try ${key}`;
                btn.title = "Another strong guess from the beat";
            }
            btn.addEventListener("click", () => {
                detectedBpm = b;
                showBpm();
                if (analysisManualBpm) analysisManualBpm.value = key;
                try {
                    window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: b } }));
                } catch (e) { /* ignore */ }
            });
            bpmAltChips.appendChild(btn);
        });
    }


    // Fix half-time / double-time mistakes.
    bpmHalfButton.addEventListener("click", () => {

        if (detectedBpm === null || detectedBpm / 2 < 20) return;

        detectedBpm = detectedBpm / 2;
        showBpm();
        if (analysisManualBpm) analysisManualBpm.value = formatBpm(detectedBpm);
        try {
            window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: detectedBpm } }));
        } catch (e) { /* ignore */ }

    });


    bpmDoubleButton.addEventListener("click", () => {

        if (detectedBpm === null || detectedBpm * 2 > 400) return;

        detectedBpm = detectedBpm * 2;
        showBpm();
        if (analysisManualBpm) analysisManualBpm.value = formatBpm(detectedBpm);
        try {
            window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: detectedBpm } }));
        } catch (e) { /* ignore */ }

    });

    // Manual BPM on the analysis card — always unlocks timing tools
    if (analysisManualBpm) {
        const applyManual = () => {
            const n = parseFloat(analysisManualBpm.value);
            if (!(n > 30 && n < 400)) return;
            if (originalBpm == null) originalBpm = n;
            detectedBpm = n;
            bpmConfidence = 1;
            showBpm();
            try {
                window.dispatchEvent(new CustomEvent("vl-bpm-changed", { detail: { bpm: n } }));
            } catch (e) { /* ignore */ }
        };
        analysisManualBpm.addEventListener("change", applyManual);
        analysisManualBpm.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                applyManual();
            }
        });
    }

    // ============================================================
// 9c. BEAT KEY + SCALE ANALYSIS
// ============================================================

const beatKeyValue =
    document.getElementById("beat-key");

const beatKeyStatus =
    beatKeyValue
        ? beatKeyValue.parentElement.querySelector("small")
        : null;

let analyzedKeyBuffer = null;


// ------------------------------------------------------------
// Run beat key detection.
// ------------------------------------------------------------

async function runBeatKeyAnalysis() {

    if (!beatBuffer) {
        return;
    }

    // Do not analyse the same beat twice.
    if (analyzedKeyBuffer === beatBuffer) {
        return;
    }

    const currentBeat = beatBuffer;

    analyzedKeyBuffer = currentBeat;

    window.VLState.beatKey = null;
    if (window.VLKeyFits) window.VLKeyFits.render();

    beatKeyValue.textContent = "…";

    if (beatKeyStatus) {
        beatKeyStatus.textContent =
            "Detecting key…";
    }

    try {

        const knownBeat = knownBeatFor(currentBeat);
        const result = (knownBeat && knownBeat.key)
            ? Object.assign({ confidence: 1, source: knownBeat.source || "Beat Lab" }, knownBeat.key)       // told by the Beat Lab, or set by you in Studio: exact
            : await window.VLAnalysis.detectKey(
                currentBeat
            );

        // Make sure the user hasn't loaded another beat
        // while the analysis was running.
        if (analyzedKeyBuffer !== currentBeat) {
            return;
        }

        if (!result.key) {

            beatKeyValue.textContent = "—";

            if (beatKeyStatus) {
                beatKeyStatus.textContent =
                    result.reason ||
                    "Could not detect key.";
            }

            return;
        }

        // Example:
        // C# Minor
        // A Major
        // F Minor

        beatKeyValue.textContent =
            `${result.key} ${result.scale}`;

        // Step 4 (pitch correction) reads this.
        window.VLState.beatKey = result;

        if (beatKeyStatus) {

            const confidencePercent =
                Math.round(
                    result.confidence * 100
                );

            // Music Brain extras: the mode when it is not plain major/minor, and the chord loop it heard.
            const extras = [];
            if (result.mode && result.modeRoot && result.mode !== "ionian" && result.mode !== "aeolian") extras.push(`${result.modeRoot} ${result.mode} feel (same notes as ${result.key} ${result.scale})`);
            if (result.progression && result.progression.text) extras.push(`chords ${result.progression.text}`);
            if (result.tuningCents) extras.push(`recording is ${Math.abs(result.tuningCents)}¢ ${result.tuningCents > 0 ? "sharp" : "flat"}`);
            if (result.nearSet) { const nf = (result.alsoFits || []).find((f) => f.nearSet); extras.push(nf && nf.differsBy ? `not certain: plays both ${nf.differsBy.join(" and ")}` : "parts of the beat sit in a neighbouring key"); }
            beatKeyStatus.textContent = (result.source === "set by you"
                ? "Set by you in Studio • exact"
                : result.source === "Beat Lab"
                ? "From the Beat Lab • exact"
                : `Detected • ${confidencePercent}% confidence`) + (extras.length ? " • " + extras.join(" • ") : "");

        }

        // Two keys that only differ by a note the beat never plays: say so, and offer the other one in one tap.
        if (window.VLKeyFits) window.VLKeyFits.render();

    } catch (error) {

        console.error(
            "Beat key analysis failed:",
            error
        );

        analyzedKeyBuffer = null;

        beatKeyValue.textContent = "—";

        if (beatKeyStatus) {
            beatKeyStatus.textContent =
                "Could not analyze key.";
        }

    }

}

// ============================================================
// 9d. VOCAL PITCH ANALYSIS
// ============================================================

const vocalPitchValue =
    document.getElementById("vocal-pitch");

const vocalPitchStatus =
    vocalPitchValue
        ? vocalPitchValue.parentElement.querySelector("small")
        : null;

let analyzedVocalPitchBuffer = null;
let vocalPitchAnalysis = null;


// ------------------------------------------------------------
// Run vocal pitch detection.
// ------------------------------------------------------------

async function runVocalPitchAnalysis() {

    if (!vocalBuffer) {
        return;
    }

    // Don't analyse the same vocal twice.
    if (
        analyzedVocalPitchBuffer ===
        vocalBuffer
    ) {
        return;
    }

    const currentVocal =
        vocalBuffer;

    analyzedVocalPitchBuffer =
        currentVocal;

    // A new vocal: forget the old one's pitch until this analysis finishes.
    window.VLState.vocalPitch = null;

    vocalPitchValue.textContent = "…";

    if (vocalPitchStatus) {
        vocalPitchStatus.textContent =
            "Detecting vocal pitch…";
    }

    try {

        const result =
            await window.VLAnalysis
                .detectVocalPitch(
                    currentVocal
                );

        // Ignore stale results.
        if (
            analyzedVocalPitchBuffer !==
            currentVocal
        ) {
            return;
        }

        if (
            !result.frames ||
            result.minMidi === null
        ) {

            vocalPitchValue.textContent =
                "—";

            if (vocalPitchStatus) {
                vocalPitchStatus.textContent =
                    result.reason ||
                    "Could not detect vocal pitch.";
            }

            return;

        }

        // Save the complete pitch curve.
        // We'll need this later for pitch correction.
        vocalPitchAnalysis =
            result;

        // Share it with the mix stage (the high-pass sits below the lowest note).
        window.VLState.vocalPitch = result;

        // Display the detected vocal range.
        vocalPitchValue.textContent =
            result.noteRange;

        if (vocalPitchStatus) {

            const confidencePercent =
                Math.round(
                    result.confidence * 100
                );

            vocalPitchStatus.textContent =
                `Detected • ${confidencePercent}% confidence`;

        }

        console.log(
            "Vocal pitch analysis:",
            result
        );

    } catch (error) {

        console.error(
            "Vocal pitch analysis failed:",
            error
        );

        analyzedVocalPitchBuffer =
            null;

        vocalPitchValue.textContent =
            "—";

        if (vocalPitchStatus) {
            vocalPitchStatus.textContent =
                "Could not analyze vocal pitch.";
        }

    }

}
// ============================================================
// 9e. VOCAL TEMPO ANALYSIS
// ============================================================
// A vocal has no drums, so its tempo is read from where the
// syllables start. That is far less certain than reading a beat,
// so it is always shown next to the beat's BPM, and the search is
// centred on the beat's tempo (which also avoids half/double-time
// mistakes).
// ============================================================

const vocalTempoValue =
    document.getElementById("vocal-bpm");

const vocalTempoStatus =
    document.getElementById("vocal-bpm-status");

const vocalTempoCompare =
    document.getElementById("vocal-bpm-compare");

let analyzedVocalTempoBuffer = null;
let vocalTempoAnalysis = null;   // full result, including the tempogram
let vocalTempoMatch = null;      // vocal vs beat; used by time-stretching later

// Below this the vocal has no steady pulse worth reporting.
const MIN_VOCAL_TEMPO_CONFIDENCE = 0.3;


async function runVocalTempoAnalysis() {

    if (!vocalBuffer) {
        return;
    }

    // Don't analyse the same vocal twice.
    if (analyzedVocalTempoBuffer === vocalBuffer) {
        return;
    }

    const currentVocal = vocalBuffer;

    analyzedVocalTempoBuffer = currentVocal;
    vocalTempoAnalysis = null;
    vocalTempoMatch = null;

    vocalTempoValue.textContent = "…";
    vocalTempoStatus.textContent = "Analyzing vocal rhythm…";
    vocalTempoCompare.textContent = "";

    try {

        const result =
            await window.VLAnalysis
                .analyzeVocalTempo(currentVocal);

        // Ignore stale results.
        if (analyzedVocalTempoBuffer !== currentVocal) {
            return;
        }

        if (result.bpm === null) {

            vocalTempoValue.textContent = "—";
            vocalTempoStatus.textContent =
                result.reason || "Could not detect vocal tempo.";

            return;
        }

        vocalTempoAnalysis = result;

        showVocalTempo();

    } catch (error) {

        console.error("Vocal tempo analysis failed:", error);

        analyzedVocalTempoBuffer = null;

        vocalTempoValue.textContent = "—";
        vocalTempoStatus.textContent = "Could not analyze vocal tempo.";
        vocalTempoCompare.textContent = "";

    }

}


// Shows the vocal tempo next to the beat tempo. Called when the
// vocal finishes, when the beat BPM arrives, and when the user
// presses ÷2 or ×2 on the beat BPM.
function showVocalTempo() {

    if (!vocalTempoAnalysis) {
        return;
    }

    const analysis = window.VLAnalysis;

    // Beat tempo not known yet: show the vocal's own best guess.
    if (!detectedBpm) {

        vocalTempoMatch = null;

        vocalTempoValue.textContent =
            formatBpm(vocalTempoAnalysis.bpm);

        vocalTempoStatus.textContent =
            vocalTempoAnalysis.confidence < MIN_VOCAL_TEMPO_CONFIDENCE
                ? "No steady rhythm found"
                : "Detected • waiting for the beat BPM";

        vocalTempoCompare.textContent = "";

        return;
    }

    let near =
        analysis.findTempoNear(vocalTempoAnalysis, detectedBpm);

    // The vocal's overall tempo (read over the whole performance) is the strongest evidence there is. If it already sits on the
    // beat's tempo (within 6%), that IS a match, even when the narrower search around the beat is unsure or lands on its edge.
    // (A cover sung over a beat that still has the original vocals in it gave a flat tempogram near the beat, which flagged a
    // vocal that was in time as "doesn't match".)
    const overall =
        vocalTempoAnalysis.confidence >= MIN_VOCAL_TEMPO_CONFIDENCE
            ? vocalTempoAnalysis.bpm
            : null;
    const closeOverall =
        overall && Math.abs(overall - detectedBpm) / detectedBpm <= 0.06;
    const nearIsFine =
        near && near.confidence >= MIN_VOCAL_TEMPO_CONFIDENCE && !near.atEdge &&
        Math.abs(near.bpm - detectedBpm) / detectedBpm <= 0.06;

    if (closeOverall && !nearIsFine) {
        near = {
            bpm: Math.round(overall * 10) / 10,
            confidence: Math.max(MIN_VOCAL_TEMPO_CONFIDENCE, vocalTempoAnalysis.confidence),
            atEdge: false
        };
    }

    if (!near || near.confidence < MIN_VOCAL_TEMPO_CONFIDENCE || near.atEdge) {

        vocalTempoMatch = null;

        vocalTempoValue.textContent = "—";

        // Does the vocal have a steady pulse somewhere else?
        const ownGuess =
            vocalTempoAnalysis.confidence >= MIN_VOCAL_TEMPO_CONFIDENCE
                ? vocalTempoAnalysis.bpm
                : null;

        if (ownGuess) {

            // Say what is actually true: how far is it, and is it half or double time?
            const ratio = ownGuess / detectedBpm;
            const octave = Math.abs(ratio - 2) < 0.12 ? "double" : Math.abs(ratio - 0.5) < 0.06 ? "half" : null;
            const far = Math.abs(ratio - 1) > 0.2;

            if (octave) {
                vocalTempoStatus.textContent = octave === "double" ? "Vocal feels double-time" : "Vocal feels half-time";
                vocalTempoCompare.textContent =
                    `This vocal reads as about ${formatBpm(ownGuess)} BPM, ${octave} the beat (${formatBpm(detectedBpm)} BPM). ` +
                    `The beat BPM may be ${octave === "double" ? "half" : "double"} what it should be: try ${octave === "double" ? "×2" : "÷2"} on the beat BPM.`;
            } else if (far) {
                vocalTempoStatus.textContent = "Doesn't match the beat";
                vocalTempoCompare.textContent =
                    `This vocal reads as about ${formatBpm(ownGuess)} BPM, ` +
                    `more than 20% away from the beat (${formatBpm(detectedBpm)} BPM). If the beat BPM ` +
                    `looks half or double, press ÷2 or ×2.`;
            } else {
                vocalTempoStatus.textContent = "Not sure about the vocal's timing";
                vocalTempoCompare.textContent =
                    `This vocal reads as about ${formatBpm(ownGuess)} BPM, close to the beat (${formatBpm(detectedBpm)} BPM), ` +
                    `but the rhythm is not steady enough to be sure. You can continue as it is.`;
            }

        } else {

            vocalTempoStatus.textContent = "No steady rhythm found";
            vocalTempoCompare.textContent =
                "The vocal is too free-flowing to measure a tempo.";

        }

        return;
    }

    const level =
        near.confidence >= 0.7 ? "high"
        : near.confidence >= 0.45 ? "medium"
        : "low";

    vocalTempoValue.textContent = formatBpm(near.bpm);
    vocalTempoStatus.textContent = `Detected • ${level} confidence`;

    // Playback rate that would bring the vocal onto the beat's tempo.
    // 1.064 means play 6.4% faster; 0.943 means 5.7% slower.
    const rate = detectedBpm / near.bpm;
    const differencePercent = (near.bpm - detectedBpm) / detectedBpm * 100;

    vocalTempoMatch = {
        vocalBpm: near.bpm,
        beatBpm: detectedBpm,
        confidence: near.confidence,
        stretchRate: rate
    };

    if (Math.abs(differencePercent) < 1.5) {

        vocalTempoCompare.textContent =
            `In time with the beat (${formatBpm(detectedBpm)} BPM)`;

    } else {

        const slower = differencePercent < 0;
        const adjustPercent = Math.abs(rate - 1) * 100;

        vocalTempoCompare.textContent =
            `${Math.abs(differencePercent).toFixed(1)}% ` +
            `${slower ? "slower" : "faster"} than the beat ` +
            `(${formatBpm(detectedBpm)} BPM)\n` +
            `${slower ? "Speed up" : "Slow down"} ` +
            `${adjustPercent.toFixed(1)}% to match`;

    }

}


    // =====================================================
    // 10. UPDATE OFFSET LABELS
    // =====================================================

    // The ONE place the vocal offset is changed. Slider, drag, nudge
    // buttons and Auto Align all go through here.
    function setVocalOffset(seconds) {

        // Keep within the slider range and snap to whole milliseconds.
        vocalOffset = clamp(
            Math.round(seconds * 1000) / 1000,
            parseFloat(offsetSlider.min),
            parseFloat(offsetSlider.max)
        );

        offsetSlider.value = vocalOffset.toFixed(3);

        updateOffsetDisplay();

        // Only the position changed, so just slide the waveform.
        // (Redrawing the whole waveform on every tick is slow.)
        if (beatBuffer && vocalBuffer) {
            layoutVocalCanvas();
        }

        // If the preview is playing, re-time the vocal right now.
        refreshLivePreview();

    }


    function updateOffsetDisplay() {

        const sign = vocalOffset > 0 ? "+" : "";

        const formatted = `${sign}${vocalOffset.toFixed(3)}s`;

        offsetValue.textContent = formatted;

        vocalOffsetDisplay.textContent = `Offset: ${formatted}`;

    }


    // =====================================================
    // 11. DRAW AN AUDIO WAVEFORM
    // =====================================================

    function drawWaveform(canvas, buffer) {

        if (!buffer) return;

        // Size and position the vocal on the beat's timeline before measuring.
        if (canvas === vocalCanvas && beatBuffer) {
            layoutVocalCanvas();
        }

        const rect = canvas.getBoundingClientRect();

        const dpr = window.devicePixelRatio || 1;

        // Scale the canvas for sharper rendering.
        canvas.width = Math.max(
            1,
            Math.floor(rect.width * dpr)
        );

        canvas.height = Math.max(
            1,
            Math.floor(rect.height * dpr)
        );

        const ctx = canvas.getContext("2d");

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const width = rect.width;
        const height = rect.height;

        ctx.clearRect(0, 0, width, height);


        // Draw vertical timeline grid lines.
        ctx.strokeStyle = "#24262d";

        ctx.lineWidth = 1;

        for (let x = 0; x < width; x += 50) {

            ctx.beginPath();

            ctx.moveTo(x, 0);

            ctx.lineTo(x, height);

            ctx.stroke();

        }


        // Read the first audio channel.
        const data = buffer.getChannelData(0);

        const samplesPerPixel = Math.max(
            1,
            Math.floor(data.length / width)
        );


        // Draw the waveform.
        ctx.beginPath();

        ctx.strokeStyle = "#ff5500";

        ctx.lineWidth = 1.2;

        for (let x = 0; x < width; x++) {

            const start = x * samplesPerPixel;

            const end = Math.min(
                start + samplesPerPixel,
                data.length
            );

            let min = 1;
            let max = -1;

            for (let i = start; i < end; i++) {

                const value = data[i];

                if (value < min) min = value;

                if (value > max) max = value;

            }

            const y1 = ((1 + min) / 2) * height;

            const y2 = ((1 + max) / 2) * height;

            ctx.moveTo(x, y1);

            ctx.lineTo(x, y2);

        }

        ctx.stroke();


        // Draw the centre line.
        ctx.strokeStyle = "#363942";

        ctx.beginPath();

        ctx.moveTo(0, height / 2);

        ctx.lineTo(width, height / 2);

        ctx.stroke();

    }


    // =====================================================
    // 11b. POSITION THE VOCAL ON THE BEAT TIMELINE
    // =====================================================

    function layoutVocalCanvas() {

        const trackWidth =
            vocalCanvas.parentElement.getBoundingClientRect().width;

        if (!trackWidth) return;

        const pixelsPerSecond = trackWidth / beatBuffer.duration;

        // Width matches the vocal's real length relative to the beat.
        vocalCanvas.style.width =
            Math.max(1, vocalBuffer.duration * pixelsPerSecond) + "px";

        // Slide the vocal left or right by its offset.
        vocalCanvas.style.transform =
            `translateX(${vocalOffset * pixelsPerSecond}px)`;

    }


    // =====================================================
    // 12. DETECT THE FIRST AUDIBLE POINT
    // =====================================================

    function detectAudioStart(buffer) {

        const data = buffer.getChannelData(0);

        // Examine approximately the first 10 seconds.
        const maxSamples = Math.min(
            data.length,
            Math.floor(buffer.sampleRate * 10)
        );

        let peak = 0;

        for (let i = 0; i < maxSamples; i++) {

            peak = Math.max(
                peak,
                Math.abs(data[i])
            );

        }

        // Handle a silent recording.
        if (peak === 0) return 0;

        // Set a threshold relative to the recording's peak.
        const threshold = Math.max(
            0.01,
            peak * 0.08
        );

        // Require approximately 20 milliseconds of audible samples.
        const minimumRun = Math.floor(
            buffer.sampleRate * 0.02
        );

        let run = 0;

        for (let i = 0; i < maxSamples; i++) {

            if (Math.abs(data[i]) >= threshold) {

                run++;

                if (run >= minimumRun) {

                    return Math.max(
                        0,
                        (i - minimumRun) / buffer.sampleRate
                    );

                }

            } else {

                run = 0;

            }

        }

        return 0;

    }


    // =====================================================
    // 13. RENDER THE ALIGNED PREVIEW
    // =====================================================

    async function renderAlignmentPreview() {

        const sampleRate = Math.max(
            vocalBuffer.sampleRate,
            beatBuffer.sampleRate
        );

        // The BEAT never moves. It always starts at 0.
        // Only the vocal is shifted:
        //   positive offset -> vocal starts later (delayed)
        //   negative offset -> vocal starts earlier (its first
        //                      seconds are skipped, because nothing
        //                      can start before time 0)
        const vocalDelay = Math.max(0, vocalOffset);
        const vocalTrim = Math.max(0, -vocalOffset);

        // Work out how long the combined audio needs to be.
        const beatLength = Math.ceil(
            beatBuffer.duration * sampleRate
        );

        const vocalLength = Math.ceil(
            Math.max(0, vocalBuffer.duration - vocalTrim) * sampleRate
        );

        const vocalEnd =
            Math.ceil(vocalDelay * sampleRate) + vocalLength;

        const totalLength = Math.max(
            1,
            Math.max(beatLength, vocalEnd) +
            Math.floor(sampleRate * 0.25)
        );


        // Create an offline audio engine for rendering.
        const offline = new OfflineAudioContext(
            2,
            totalLength,
            sampleRate
        );


        // Create the beat source.
        const beatSource = offline.createBufferSource();

        beatSource.buffer = beatBuffer;


        // Create the vocal source.
        const vocalSource = offline.createBufferSource();

        vocalSource.buffer = vocalBuffer;


        // Set individual track volumes.
        const beatGain = offline.createGain();

        beatGain.gain.value = 0.75;

        const vocalGain = offline.createGain();

        vocalGain.gain.value = 1;


        // Connect audio sources to the output.
        beatSource.connect(beatGain);

        beatGain.connect(offline.destination);

        vocalSource.connect(vocalGain);

        vocalGain.connect(offline.destination);


        // Beat starts at 0. Vocal starts after its delay,
        // skipping `vocalTrim` seconds from the start of the recording.
        beatSource.start(0);

        vocalSource.start(vocalDelay, vocalTrim);


        // Render and return the combined audio.
        return await offline.startRendering();

    }


    // =====================================================
    // 14. DECODE AN UPLOADED AUDIO FILE
    // =====================================================

    async function decodeFile(ctx, file) {

        const arrayBuffer = await file.arrayBuffer();

        const decodedBuf = await ctx.decodeAudioData(arrayBuffer);
        return window.VLLite ? window.VLLite.trim(ctx, decodedBuf) : decodedBuf;          // v2.45.1 test length

    }


    // =====================================================
    // 15. CALCULATE TIMELINE MOVEMENT
    // =====================================================

    function getTimelineSecondsPerPixel() {

        if (!beatBuffer) return 0.01;

        const width = beatCanvas.getBoundingClientRect().width || 1;

        return beatBuffer.duration / width;

    }


    // =====================================================
    // 16. KEEP VALUES WITHIN A RANGE
    // =====================================================

    function clamp(value, min, max) {

        return Math.min(
            Math.max(value, min),
            max
        );

    }


    // =====================================================
    // 17. FORMAT AUDIO DURATION
    // =====================================================

    function formatTime(seconds) {

        const minutes = Math.floor(seconds / 60);

        const remaining = Math.floor(seconds % 60)
            .toString()
            .padStart(2, "0");

        return `${minutes}:${remaining}`;

    }


    // =====================================================
    // 18. CONVERT AUDIO TO A WAV FILE
    // =====================================================

    function audioBufferToWavBlob(buffer) {

        const numberOfChannels = buffer.numberOfChannels;

        const sampleRate = buffer.sampleRate;

        // Each sample uses 16 bits = 2 bytes.
        const dataLength =
            buffer.length * numberOfChannels * 2;

        const bufferLength = 44 + dataLength;

        const arrayBuffer = new ArrayBuffer(bufferLength);

        const view = new DataView(arrayBuffer);


        // Write the WAV header.
        writeString(view, 0, "RIFF");

        view.setUint32(4, bufferLength - 8, true);

        writeString(view, 8, "WAVE");

        writeString(view, 12, "fmt ");

        view.setUint32(16, 16, true);

        // PCM audio format.
        view.setUint16(20, 1, true);

        view.setUint16(22, numberOfChannels, true);

        view.setUint32(24, sampleRate, true);

        view.setUint32(
            28,
            sampleRate * numberOfChannels * 2,
            true
        );

        view.setUint16(32, numberOfChannels * 2, true);

        view.setUint16(34, 16, true);

        writeString(view, 36, "data");

        view.setUint32(40, dataLength, true);


        // Get the audio samples for each channel.
        const channels = [];

        for (let channel = 0; channel < numberOfChannels; channel++) {

            channels.push(
                buffer.getChannelData(channel)
            );

        }


        // Write interleaved 16-bit PCM samples.
        let offset = 44;

        for (let sample = 0; sample < buffer.length; sample++) {

            for (
                let channel = 0;
                channel < numberOfChannels;
                channel++
            ) {

                const value = clamp(
                    channels[channel][sample],
                    -1,
                    1
                );

                const intValue = value < 0
                    ? value * 32768
                    : value * 32767;

                view.setInt16(
                    offset,
                    intValue,
                    true
                );

                offset += 2;

            }

        }


        // Return the WAV file as a Blob.
        return new Blob(
            [arrayBuffer],
            { type: "audio/wav" }
        );

    }


    // =====================================================
    // 19. WRITE TEXT INTO A WAV HEADER
    // =====================================================

    function writeString(view, offset, string) {

        for (let i = 0; i < string.length; i++) {

            view.setUint8(
                offset + i,
                string.charCodeAt(i)
            );

        }

    }


    // =====================================================
    // 20. REDRAW WAVEFORMS WHEN WINDOW RESIZES
    // =====================================================

    window.addEventListener("resize", () => {

        if (beatBuffer) {
            drawWaveform(beatCanvas, beatBuffer);
        }

        if (vocalBuffer) {
            drawWaveform(vocalCanvas, vocalBuffer);
        }

    });


    // =====================================================
    // 21. CLEAN UP AUDIO URL WHEN PAGE IS CLOSED
    // =====================================================

    window.addEventListener("beforeunload", () => {

        stopLivePreview();

        if (audioContext && audioContext.state !== "closed") {

            audioContext.close();

        }

    });

    // =====================================================
    // 22. AUTOMIX ENGINE TRIGGER
    // =====================================================

    // Step 04 -> Step 05
    const continueMixButton = document.getElementById("continue-mix-button");
    const mixSection = document.getElementById("mix-section");

    if (continueMixButton && mixSection) {
        continueMixButton.addEventListener("click", () => {

            // Stop the pitch-correction player so it doesn't play under the mix.
            const pitchStop = document.getElementById("pitch-stop-btn");
            if (pitchStop) pitchStop.click();

            mixSection.classList.remove("hidden");
            mixSection.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    }

    const autoMixButton = document.getElementById("automix-button");
    const autoMixStatus = document.getElementById("automix-status");
    const mixAudioPlayer = document.getElementById("mix-audio-player");

    // Shows a finished mix in the player and the download (mixui.js builds the 16/24-bit file and the fair before/after from state.mixBuffer).
    function showMix(mixedBuffer) {
        if (!mixAudioPlayer || !mixedBuffer) return;
        const wavBlob = audioBufferToWavBlob(mixedBuffer);
        // Free the previous mix before showing a new one.
        if (mixAudioPlayer.dataset.url) URL.revokeObjectURL(mixAudioPlayer.dataset.url);
        const mixUrl = URL.createObjectURL(wavBlob);
        mixAudioPlayer.dataset.url = mixUrl;
        mixAudioPlayer.src = mixUrl;

        const mixDownload = document.getElementById("mix-download");
        if (mixDownload) {
            mixDownload.href = mixUrl;
            mixDownload.classList.remove("hidden");
        }

        window.VLState.mixBuffer = mixedBuffer;
        window.VLState.mixDepthMode = depthSet.current;
        window.dispatchEvent(new Event("vl-mix-ready"));
    }

    // Voice depth versions of the finished mix (v2.37.1). The first mix has no depth change ("off"); under it the person can ask for the same
    // mix with the voice's resonances moved down. Each version is mixed again with the SAME settings (only the depth differs), kept in memory
    // so they can be switched between and downloaded. "off" is always kept; at most two others are kept (the newest) to spare a phone's memory.
    const depthSet = { opts: null, fillGate: false, versions: {}, current: "off", busy: false };
    const DEPTH_LABEL = { off: "As mixed", touch: "A touch deeper", little: "Deeper", much: "Much deeper" };
    // The Finish page (v2.38.0) puts a version it already made back on screen. quiet = only the state changes (nothing is encoded again);
    // the mix step is refreshed in full when the person goes back to it.
    window.VLMixShow = function (buffer, report, depthMode, quiet) {
        const S = window.VLState;
        if (!buffer) return false;
        depthSet.current = depthMode || "off";
        depthSet.versions = { [depthSet.current]: { buffer, report } };
        if (report) S.mixReport = report;
        if (quiet) { S.mixBuffer = buffer; S.mixDepthMode = depthSet.current; return true; }
        showMix(buffer);
        return true;
    };
    window.VLMixDepth = {
        labels: DEPTH_LABEL,
        state() { return { available: !!depthSet.opts, current: depthSet.current, made: Object.keys(depthSet.versions), busy: depthSet.busy }; },
        async choose(mode) {
            const S = window.VLState;
            if (!depthSet.opts || depthSet.busy || !DEPTH_LABEL[mode]) return { ok: false };
            if (mode === depthSet.current) return { ok: true, same: true };
            const kept = depthSet.versions[mode];
            if (kept) {                                   // already made: switch, nothing to render
                depthSet.current = mode; S.mixReport = kept.report; showMix(kept.buffer);
                return { ok: true, cached: true };
            }
            depthSet.busy = true; autoMixButton.disabled = true;
            window.dispatchEvent(new CustomEvent("vl-mix-depth-busy", { detail: { mode } }));
            const before = depthSet.versions[depthSet.current];
            try {
                if (typeof stopLivePreview === "function") stopLivePreview();
                S.autopilotFillGate = depthSet.fillGate;  // same fill decision as the first mix
                const buffer = await window.VLAutomix.process(S, Object.assign({}, depthSet.opts, { depth: mode }));
                const made = { buffer, report: S.mixReport };
                depthSet.versions[mode] = made;
                const others = Object.keys(depthSet.versions).filter((k) => k !== "off" && k !== mode);
                while (others.length > 1) delete depthSet.versions[others.shift()];
                depthSet.current = mode; showMix(buffer);
                return { ok: true, made: true };
            } catch (error) {
                console.error("Voice depth version failed:", error);
                if (before) S.mixReport = before.report;
                return { ok: false, error: (error && error.message) ? error.message : String(error || "unknown error") };
            } finally {
                S.autopilotFillGate = false; depthSet.busy = false; autoMixButton.disabled = false;
                window.dispatchEvent(new CustomEvent("vl-mix-depth-busy", { detail: { mode: null } }));
            }
        }
    };

    if (autoMixButton) {
        autoMixButton.addEventListener("click", async () => {
            if (!vocalBuffer || !beatBuffer) {
                if (window.VLModal) {
                    window.VLModal.alert(
                        "Load both a vocal and a beat first.",
                        "Missing tracks"
                    );
                }
                return;
            }

            autoMixButton.disabled = true;
            if (autoMixStatus) autoMixStatus.textContent = "Processing automix...";

            try {
                if (typeof stopLivePreview === "function") {
                    stopLivePreview();
                }

                // Pass the full accumulated state to automix.js
                const beatEnhance = document.getElementById("beat-enhance")
                    ? document.getElementById("beat-enhance").checked
                    : true;
                const style = document.getElementById("mix-style")
                    ? document.getElementById("mix-style").value
                    : "universal";
                const polishLevel = document.getElementById("mix-polish")
                    ? document.getElementById("mix-polish").value
                    : "radio";
                const balanceMode = document.getElementById("mix-balance")
                    ? document.getElementById("mix-balance").value
                    : "balanced";
                const fillInstruments = document.getElementById("fill-instruments")
                    ? document.getElementById("fill-instruments").checked
                    : false;
                const harshness = document.getElementById("mix-calm")
                    ? document.getElementById("mix-calm").value
                    : "standard";
                const resonance = document.getElementById("mix-resonance")
                    ? document.getElementById("mix-resonance").value
                    : "off";
                const ambience = document.getElementById("mix-ambience")
                    ? document.getElementById("mix-ambience").value
                    : "auto";
                if (!window.VLAutomix || !window.VLAutomix.process) {
                    throw new Error("Automix engine not loaded (check automix.js / presets.js script tags).");
                }
                if (!window.VLState.vocalBuffer || !window.VLState.beatBuffer) {
                    throw new Error("Vocal or beat buffer missing from state.");
                }
                const mixOpts = {
                    beatEnhance,
                    style,
                    polishLevel,
                    balanceMode,
                    fillInstruments,
                    harshness,
                    resonance,
                    ambience,
                    depth: "off"
                };
                // Finish page (v2.38.0): the voice depth and loudness the singer picked there. Autopilot's own run never sets these.
                const fa = window.VLState.finishAdjust;
                if (fa) {
                    if (fa.depth && fa.depth !== "off") mixOpts.depth = fa.depth;
                    if (fa.trimDb) mixOpts.vocalTrimDb = fa.trimDb;
                }
                const mixedBuffer = await window.VLAutomix.process(window.VLState, mixOpts);

                if (autoMixStatus) autoMixStatus.textContent = "Automix complete!";

                // A new full mix starts a new set of voice-depth versions: this one is "As mixed".
                depthSet.opts = mixOpts;
                depthSet.fillGate = !!window.VLState.autopilotFillGate;
                depthSet.current = mixOpts.depth;
                depthSet.versions = { [mixOpts.depth]: { buffer: mixedBuffer, report: window.VLState.mixReport } };
                showMix(mixedBuffer);

            } catch (error) {
                console.error("Automix failed:", error);
                const msg = (error && error.message) ? error.message : String(error || "unknown error");
                if (autoMixStatus) autoMixStatus.textContent = "Automix failed: " + msg;
            } finally {
                autoMixButton.disabled = false;
            }
        });
    }
    

});