/**
 * Browser UI layer for the step sequencer.
 *
 * Responsibilities:
 * - render the sequencer grid
 * - react to user input
 * - schedule note playback using Web Audio
 * - delegate musical math and pattern logic to helper modules
 * - measure timer accuracy for the current scheduler
 * - persist the pattern locally through localStorage
 *
 * This version uses setInterval only as a polling mechanism.
 * Actual step execution is driven by an ideal session clock,
 * which reduces accumulated drift.
 */

(() => {
  const sequencerEl = document.getElementById("sequencer");
  const playButton = document.getElementById("playButton");
  const stopButton = document.getElementById("stopButton");
  const clearButton = document.getElementById("clearButton");
  const bpmInput = document.getElementById("bpmInput");
  const waveformSelect = document.getElementById("waveformSelect");
  const statusEl = document.getElementById("status");

  const metricTickCountEl = document.getElementById("metricTickCount");
  const metricExpectedIntervalEl = document.getElementById("metricExpectedInterval");
  const metricLastIntervalEl = document.getElementById("metricLastInterval");
  const metricAvgErrorEl = document.getElementById("metricAvgError");
  const metricMinErrorEl = document.getElementById("metricMinError");
  const metricMaxErrorEl = document.getElementById("metricMaxError");
  const metricDriftEl = document.getElementById("metricDrift");

  /**
   * localStorage key used to persist the current pattern.
   *
   * Keeping this in one place makes future migrations easier.
   */
  const PATTERN_STORAGE_KEY = "offline-step-sequencer-pattern-v1";

  if (
    !sequencerEl ||
    !playButton ||
    !stopButton ||
    !clearButton ||
    !bpmInput ||
    !waveformSelect ||
    !statusEl ||
    !metricTickCountEl ||
    !metricExpectedIntervalEl ||
    !metricLastIntervalEl ||
    !metricAvgErrorEl ||
    !metricMinErrorEl ||
    !metricMaxErrorEl ||
    !metricDriftEl
  ) {
    throw new Error("Missing required DOM elements. Check index.html IDs.");
  }

  if (!window.MusicTools) {
    throw new Error("MusicTools is not available. Check that music.js is loading correctly.");
  }

  if (!window.SequencerCore) {
    throw new Error("SequencerCore is not available. Check that sequencer-core.js is loading correctly.");
  }

  const { noteNameToFrequency } = window.MusicTools;
  const {
    createEmptyPattern,
    toggleCell,
    getActiveRowIndicesForStep,
    getNextStep,
    getStepDurationMs
  } = window.SequencerCore;

  const NOTES = [
    { name: "C5", freq: noteNameToFrequency("C5") },
    { name: "B4", freq: noteNameToFrequency("B4") },
    { name: "A4", freq: noteNameToFrequency("A4") },
    { name: "G4", freq: noteNameToFrequency("G4") },
    { name: "F4", freq: noteNameToFrequency("F4") },
    { name: "E4", freq: noteNameToFrequency("E4") },
    { name: "D4", freq: noteNameToFrequency("D4") },
    { name: "C4", freq: noteNameToFrequency("C4") }
  ];

  /**
   * The sequencer now uses 16 steps, which is a much more useful musical grid
   * than 8 for loop creation.
   */
  const STEP_COUNT = 16;
  const STEPS_PER_BEAT = 4;

  /**
   * Polling interval for the scheduler loop.
   *
   * Smaller values reduce scheduler latency at the cost of more wakeups.
   * 25 ms is a reasonable starting point for this prototype.
   */
  const SCHEDULER_POLL_MS = 25;

  let pattern = loadPatternFromStorage() ?? createEmptyPattern(NOTES.length, STEP_COUNT);
  let currentStep = 0;
  let isPlaying = false;
  let intervalId = null;
  let audioContext = null;

  /**
   * Scheduler state based on an ideal session clock.
   *
   * sessionStartTimeMs:
   *   Absolute timestamp of the first step in the session.
   *
   * nextStepDueTimeMs:
   *   Absolute timestamp when the next step should fire.
   *
   * This lets us compare real time against the ideal schedule
   * without chaining timing errors from one tick to the next.
   */
  let schedulerState = createEmptySchedulerState();

  /**
   * Timing statistics for the current playback session.
   */
  let timingStats = createEmptyTimingStats();

  /**
   * Creates a fresh scheduler state object.
   *
   * @returns {object}
   */
  function createEmptySchedulerState() {
    return {
      sessionStartTimeMs: 0,
      nextStepDueTimeMs: 0
    };
  }

  /**
   * Creates a fresh timing stats object.
   *
   * @returns {object}
   */
  function createEmptyTimingStats() {
    return {
      tickCount: 0,
      expectedIntervalMs: 0,
      sessionStartTimeMs: 0,
      lastTickTimeMs: 0,
      lastIntervalMs: 0,
      errorSumMs: 0,
      minErrorMs: Infinity,
      maxErrorMs: -Infinity,
      driftMs: 0
    };
  }

  /**
   * Formats a number as milliseconds for display.
   *
   * @param {number} value
   * @returns {string}
   */
  function formatMs(value) {
    if (!Number.isFinite(value)) {
      return "0.00 ms";
    }

    return `${value.toFixed(2)} ms`;
  }

  /**
   * Updates the UI status text.
   *
   * @param {string} message - Status message to display.
   */
  function setStatus(message) {
    statusEl.textContent = message;
  }

  /**
   * Returns true when a loaded value matches the expected pattern shape.
   *
   * This protects the app from corrupted or outdated localStorage payloads.
   *
   * @param {unknown} candidate - Parsed value from storage.
   * @returns {boolean}
   */
  function isValidStoredPattern(candidate) {
    if (!Array.isArray(candidate)) {
      return false;
    }

    if (candidate.length !== NOTES.length) {
      return false;
    }

    return candidate.every((row) => {
      return (
        Array.isArray(row) &&
        row.length === STEP_COUNT &&
        row.every((cell) => typeof cell === "boolean")
      );
    });
  }

  /**
   * Loads a saved pattern from localStorage.
   *
   * Returns null when:
   * - there is no saved pattern
   * - the saved data is invalid
   * - storage access fails
   *
   * @returns {boolean[][] | null}
   */
  function loadPatternFromStorage() {
    try {
      const raw = window.localStorage.getItem(PATTERN_STORAGE_KEY);

      if (!raw) {
        return null;
      }

      const parsed = JSON.parse(raw);

      if (!isValidStoredPattern(parsed)) {
        console.warn("Ignoring invalid stored pattern.");
        return null;
      }

      return parsed;
    } catch (error) {
      console.warn("Failed to load pattern from storage.", error);
      return null;
    }
  }

  /**
   * Saves the current pattern to localStorage.
   *
   * Failures are logged but do not break the app.
   */
  function savePatternToStorage() {
    try {
      window.localStorage.setItem(PATTERN_STORAGE_KEY, JSON.stringify(pattern));
    } catch (error) {
      console.warn("Failed to save pattern to storage.", error);
    }
  }

  /**
   * Updates the timing metrics panel.
   */
  function renderTimingStats() {
    const averageErrorMs =
      timingStats.tickCount > 1
        ? timingStats.errorSumMs / (timingStats.tickCount - 1)
        : 0;

    metricTickCountEl.textContent = String(timingStats.tickCount);
    metricExpectedIntervalEl.textContent = formatMs(timingStats.expectedIntervalMs);
    metricLastIntervalEl.textContent = formatMs(timingStats.lastIntervalMs);
    metricAvgErrorEl.textContent = formatMs(averageErrorMs);
    metricMinErrorEl.textContent = formatMs(
      timingStats.minErrorMs === Infinity ? 0 : timingStats.minErrorMs
    );
    metricMaxErrorEl.textContent = formatMs(
      timingStats.maxErrorMs === -Infinity ? 0 : timingStats.maxErrorMs
    );
    metricDriftEl.textContent = formatMs(timingStats.driftMs);
  }

  /**
   * Reads the current BPM value from the UI and converts it into
   * one step duration in milliseconds.
   *
   * With 16 steps and 4 steps per beat, the grid behaves like
   * a standard 16-step sequencer in 4/4 time.
   *
   * @returns {number}
   */
  function readStepDurationMs() {
    const bpm = Number(bpmInput.value) || 120;
    return getStepDurationMs(bpm, STEPS_PER_BEAT);
  }

  /**
   * Resets timing measurement state for a new playback run.
   *
   * @param {number} sessionStartTimeMs - Timestamp used as the ideal session origin.
   */
  function resetTimingStats(sessionStartTimeMs) {
    timingStats = createEmptyTimingStats();
    timingStats.expectedIntervalMs = readStepDurationMs();
    timingStats.sessionStartTimeMs = sessionStartTimeMs;
    renderTimingStats();
  }

  /**
   * Resets scheduler state for a new playback run.
   *
   * @param {number} sessionStartTimeMs - Timestamp of the first due step.
   */
  function resetSchedulerState(sessionStartTimeMs) {
    schedulerState = createEmptySchedulerState();
    schedulerState.sessionStartTimeMs = sessionStartTimeMs;
    schedulerState.nextStepDueTimeMs = sessionStartTimeMs;
  }

  /**
   * Records one executed sequencer step and updates timing metrics.
   *
   * The ideal schedule comes from schedulerState and sessionStartTimeMs,
   * not from the previous real tick. This makes drift measurement more faithful.
   *
   * @param {number} actualTimeMs - Real execution time.
   * @param {number} idealTimeMs - Ideal due time for this step.
   */
  function recordStepExecution(actualTimeMs, idealTimeMs) {
    timingStats.tickCount += 1;

    if (timingStats.tickCount === 1) {
      timingStats.lastTickTimeMs = actualTimeMs;
      timingStats.lastIntervalMs = 0;
      timingStats.driftMs = actualTimeMs - idealTimeMs;
      renderTimingStats();
      return;
    }

    const actualIntervalMs = actualTimeMs - timingStats.lastTickTimeMs;
    const errorMs = actualIntervalMs - timingStats.expectedIntervalMs;

    timingStats.lastTickTimeMs = actualTimeMs;
    timingStats.lastIntervalMs = actualIntervalMs;
    timingStats.errorSumMs += errorMs;
    timingStats.minErrorMs = Math.min(timingStats.minErrorMs, errorMs);
    timingStats.maxErrorMs = Math.max(timingStats.maxErrorMs, errorMs);
    timingStats.driftMs = actualTimeMs - idealTimeMs;

    renderTimingStats();
  }

  /**
   * Lazily creates the AudioContext only when needed.
   *
   * @returns {AudioContext}
   */
  function getAudioContext() {
    if (!audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error("Web Audio API is not supported in this browser.");
      }

      audioContext = new AudioContextClass();
    }

    return audioContext;
  }

  /**
   * Ensures the audio context is running before playback begins.
   *
   * @returns {Promise<void>}
   */
  async function ensureAudioReady() {
    const ctx = getAudioContext();

    if (ctx.state === "suspended") {
      await ctx.resume();
    }
  }

  /**
   * Plays one oscillator note with a short envelope.
   *
   * @param {number} frequency - Frequency in Hz.
   */
  function playFrequency(frequency) {
    const ctx = getAudioContext();
    const now = ctx.currentTime;

    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = waveformSelect.value;
    oscillator.frequency.setValueAtTime(frequency, now);

    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.exponentialRampToValueAtTime(0.25, now + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.start(now);
    oscillator.stop(now + 0.20);
  }

  /**
   * Renders the sequencer grid from the current pattern state.
   */
  function renderSequencer() {
    sequencerEl.innerHTML = "";

    const topLeftSpacer = document.createElement("div");
    sequencerEl.appendChild(topLeftSpacer);

    for (let step = 0; step < STEP_COUNT; step += 1) {
      const header = document.createElement("div");
      header.className = "note-label";
      header.textContent = String(step + 1);
      header.style.textAlign = "center";
      sequencerEl.appendChild(header);
    }

    NOTES.forEach((note, rowIndex) => {
      const label = document.createElement("div");
      label.className = "note-label";
      label.textContent = note.name;
      sequencerEl.appendChild(label);

      for (let step = 0; step < STEP_COUNT; step += 1) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "step-cell";
        cell.setAttribute("aria-label", `${note.name} step ${step + 1}`);

        if (pattern[rowIndex][step]) {
          cell.classList.add("active");
        }

        if (step === currentStep && isPlaying) {
          cell.classList.add("current-step");
        }

        cell.addEventListener("click", () => {
          pattern = toggleCell(pattern, rowIndex, step);
          savePatternToStorage();
          renderSequencer();
        });

        sequencerEl.appendChild(cell);
      }
    });
  }

  /**
   * Executes the current sequencer step and advances the playhead.
   *
   * @param {number} actualTimeMs - Real execution time.
   * @param {number} idealTimeMs - Ideal due time for this step.
   */
  function executeStep(actualTimeMs, idealTimeMs) {
    recordStepExecution(actualTimeMs, idealTimeMs);

    const activeRows = getActiveRowIndicesForStep(pattern, currentStep);

    for (const rowIndex of activeRows) {
      playFrequency(NOTES[rowIndex].freq);
    }

    renderSequencer();
    currentStep = getNextStep(currentStep, STEP_COUNT);
  }

  /**
   * Polling function used by setInterval.
   *
   * Instead of assuming "one poll = one step", this compares real time
   * against the ideal due time and executes any overdue steps.
   *
   * A safety cap avoids runaway loops if the tab stalls for too long.
   */
  function schedulerPoll() {
    if (!isPlaying) {
      return;
    }

    const nowMs = performance.now();
    const expectedIntervalMs = readStepDurationMs();
    timingStats.expectedIntervalMs = expectedIntervalMs;

    let executedSteps = 0;
    const maxCatchUpSteps = 8;

    while (
      nowMs >= schedulerState.nextStepDueTimeMs &&
      executedSteps < maxCatchUpSteps
    ) {
      const dueTimeMs = schedulerState.nextStepDueTimeMs;
      executeStep(nowMs, dueTimeMs);

      schedulerState.nextStepDueTimeMs += expectedIntervalMs;
      executedSteps += 1;
    }

    renderTimingStats();
  }

  /**
   * Stops the active interval timer if one exists.
   */
  function clearPlaybackInterval() {
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  }

  /**
   * Starts the polling scheduler.
   */
  function startPollingScheduler() {
    clearPlaybackInterval();

    intervalId = setInterval(() => {
      schedulerPoll();
    }, SCHEDULER_POLL_MS);
  }

  /**
   * Starts loop playback using an ideal time reference.
   *
   * @returns {Promise<void>}
   */
  async function startSequencer() {
    if (isPlaying) {
      return;
    }

    await ensureAudioReady();

    const startTimeMs = performance.now();

    isPlaying = true;
    currentStep = 0;

    resetSchedulerState(startTimeMs);
    resetTimingStats(startTimeMs);

    setStatus("Playing...");
    renderSequencer();

    startPollingScheduler();
    schedulerPoll();
  }

  /**
   * Stops playback and resets the playhead.
   */
  function stopSequencer() {
    isPlaying = false;
    currentStep = 0;
    clearPlaybackInterval();
    setStatus("Stopped.");
    renderSequencer();
  }

  /**
   * Clears the pattern, persists it, and resets the playhead.
   */
  function clearPattern() {
    pattern = createEmptyPattern(NOTES.length, STEP_COUNT);
    savePatternToStorage();

    currentStep = 0;
    setStatus("Pattern cleared.");
    renderSequencer();
  }

  /**
   * Rebuilds scheduling state after a BPM change while preserving playback.
   *
   * For measurement clarity, changing BPM during playback starts
   * a fresh timing session from the current moment.
   */
  function restartSchedulerWithCurrentTempo() {
    const restartTimeMs = performance.now();

    resetSchedulerState(restartTimeMs);
    resetTimingStats(restartTimeMs);
    startPollingScheduler();
  }

  playButton.addEventListener("click", () => {
    startSequencer().catch((error) => {
      console.error(error);
      setStatus("Failed to start sequencer.");
    });
  });

  stopButton.addEventListener("click", stopSequencer);
  clearButton.addEventListener("click", clearPattern);

  bpmInput.addEventListener("change", () => {
    if (isPlaying) {
      restartSchedulerWithCurrentTempo();
    } else {
      timingStats.expectedIntervalMs = readStepDurationMs();
      renderTimingStats();
    }

    setStatus(`BPM set to ${bpmInput.value}.`);
  });

  waveformSelect.addEventListener("change", () => {
    setStatus(`Waveform: ${waveformSelect.value}.`);
  });

  timingStats.expectedIntervalMs = readStepDurationMs();
  renderTimingStats();
  renderSequencer();
})();