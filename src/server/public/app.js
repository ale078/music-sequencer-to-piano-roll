/**
 * Browser UI layer for the sequencer.
 *
 * This version keeps the grid-like UI, but internally stores music as
 * note events instead of a boolean matrix. That is the first real bridge
 * toward a piano-roll model.
 */

(() => {
  const sequencerEl = document.getElementById("sequencer");
  const playButton = document.getElementById("playButton");
  const stopButton = document.getElementById("stopButton");
  const clearButton = document.getElementById("clearButton");
  const bpmInput = document.getElementById("bpmInput");
  const waveformSelect = document.getElementById("waveformSelect");
  const noteLengthSelect = document.getElementById("noteLengthSelect");
  const statusEl = document.getElementById("status");

  const metricTickCountEl = document.getElementById("metricTickCount");
  const metricExpectedIntervalEl = document.getElementById("metricExpectedInterval");
  const metricLastIntervalEl = document.getElementById("metricLastInterval");
  const metricAvgErrorEl = document.getElementById("metricAvgError");
  const metricMinErrorEl = document.getElementById("metricMinError");
  const metricMaxErrorEl = document.getElementById("metricMaxError");
  const metricDriftEl = document.getElementById("metricDrift");

  const NOTE_EVENTS_STORAGE_KEY = "offline-step-sequencer-note-events-v1";

  if (
    !sequencerEl ||
    !playButton ||
    !stopButton ||
    !clearButton ||
    !bpmInput ||
    !waveformSelect ||
    !noteLengthSelect ||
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

  if (!window.PianoRollCore) {
    throw new Error("PianoRollCore is not available. Check that piano-roll-core.js is loading correctly.");
  }

  const { noteNameToFrequency } = window.MusicTools;
  const { getNextStep, getStepDurationMs } = window.SequencerCore;
  const {
    createNote,
    isValidNote,
    findNoteAtPosition,
    getNotesStartingAtStep,
    toggleNoteAtPosition,
    resizeNote
  } = window.PianoRollCore;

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

  const ALLOWED_PITCHES = NOTES.map((note) => note.name);

  const STEP_COUNT = 16;
  const STEPS_PER_BEAT = 4;
  const SCHEDULER_POLL_MS = 25;

  let noteEvents = loadNoteEventsFromStorage() ?? [];
  let currentStep = 0;
  let isPlaying = false;
  let intervalId = null;
  let audioContext = null;
  let nextNoteId = computeNextNoteId(noteEvents);

  let schedulerState = createEmptySchedulerState();
  let timingStats = createEmptyTimingStats();

  /**
   * Creates a fresh scheduler state object.
   *
   * @returns {{sessionStartTimeMs: number, nextStepDueTimeMs: number}}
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
   * Reads the note length selected in the UI.
   *
   * @returns {number}
   */
  function readSelectedNoteLength() {
    return Number(noteLengthSelect.value) || 1;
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
   * @param {string} message
   */
  function setStatus(message) {
    statusEl.textContent = message;
  }

  /**
   * Generates the next note id for newly created events.
   *
   * @param {Array<{id: string}>} notes
   * @returns {number}
   */
  function computeNextNoteId(notes) {
    let maxId = 0;

    for (const note of notes) {
      const match = /^note-(\d+)$/.exec(note.id);

      if (match) {
        maxId = Math.max(maxId, Number(match[1]));
      }
    }

    return maxId + 1;
  }

  /**
   * Creates a new note event at the given pitch and step.
   *
   * The created note uses the currently selected length from the UI.
   *
   * @param {string} pitch
   * @param {number} step
   * @returns {{id: string, pitch: string, startStep: number, length: number}}
   */
  function makeNewNote(pitch, step) {
    const note = createNote({
      id: `note-${nextNoteId}`,
      pitch,
      startStep: step,
      length: readSelectedNoteLength()
    });

    nextNoteId += 1;
    return note;
  }

  /**
   * Returns true when a parsed value is a valid note event collection
   * for the current editor configuration.
   *
   * @param {unknown} candidate
   * @returns {boolean}
   */
  function isValidStoredNoteEvents(candidate) {
    if (!Array.isArray(candidate)) {
      return false;
    }

    return candidate.every((note) => {
      return isValidNote(note, STEP_COUNT, ALLOWED_PITCHES);
    });
  }

  /**
   * Loads note events from localStorage.
   *
   * @returns {Array | null}
   */
  function loadNoteEventsFromStorage() {
    try {
      const raw = window.localStorage.getItem(NOTE_EVENTS_STORAGE_KEY);

      if (!raw) {
        return null;
      }

      const parsed = JSON.parse(raw);

      if (!isValidStoredNoteEvents(parsed)) {
        console.warn("Ignoring invalid stored note events.");
        return null;
      }

      return parsed;
    } catch (error) {
      console.warn("Failed to load note events from storage.", error);
      return null;
    }
  }

  /**
   * Saves the current note event collection to localStorage.
   */
  function saveNoteEventsToStorage() {
    try {
      window.localStorage.setItem(
        NOTE_EVENTS_STORAGE_KEY,
        JSON.stringify(noteEvents)
      );
    } catch (error) {
      console.warn("Failed to save note events to storage.", error);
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
   * Reads the current BPM value and converts it into step duration.
   *
   * @returns {number}
   */
  function readStepDurationMs() {
    const bpm = Number(bpmInput.value) || 120;
    return getStepDurationMs(bpm, STEPS_PER_BEAT);
  }

  /**
   * Resets timing measurement state for a new playback session.
   *
   * @param {number} sessionStartTimeMs
   */
  function resetTimingStats(sessionStartTimeMs) {
    timingStats = createEmptyTimingStats();
    timingStats.expectedIntervalMs = readStepDurationMs();
    timingStats.sessionStartTimeMs = sessionStartTimeMs;
    renderTimingStats();
  }

  /**
   * Resets scheduler state for a new playback session.
   *
   * @param {number} sessionStartTimeMs
   */
  function resetSchedulerState(sessionStartTimeMs) {
    schedulerState = createEmptySchedulerState();
    schedulerState.sessionStartTimeMs = sessionStartTimeMs;
    schedulerState.nextStepDueTimeMs = sessionStartTimeMs;
  }

  /**
   * Records one executed sequencer step and updates timing metrics.
   *
   * @param {number} actualTimeMs
   * @param {number} idealTimeMs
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
   * Plays one note frequency with a duration derived from the note length.
   *
   * @param {number} frequency
   * @param {number} noteLengthInSteps
   */
  function playFrequency(frequency, noteLengthInSteps) {
    const ctx = getAudioContext();
    const now = ctx.currentTime;
    const durationSeconds = (readStepDurationMs() * noteLengthInSteps) / 1000;

    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = waveformSelect.value;
    oscillator.frequency.setValueAtTime(frequency, now);

    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.exponentialRampToValueAtTime(0.25, now + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(
      0.0001,
      now + Math.max(0.03, durationSeconds)
    );

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.start(now);
    oscillator.stop(now + Math.max(0.04, durationSeconds));
  }

  /**
   * Returns the frequency in Hz for a pitch name.
   *
   * @param {string} pitch
   * @returns {number}
   */
  function getFrequencyForPitch(pitch) {
    const note = NOTES.find((item) => item.name === pitch);

    if (!note) {
      throw new Error(`Unknown pitch: ${pitch}`);
    }

    return note.freq;
  }

  /**
   * Handles note editing interactions for a clicked cell.
   *
   * Behavior:
   * - normal click on empty cell: create note
   * - normal click on occupied cell: remove note
   * - Shift + click on occupied cell: extend note by 1 step
   * - Alt + click on occupied cell: shrink note by 1 step
   *
   * @param {MouseEvent} event
   * @param {string} pitch
   * @param {number} step
   */
  function handleCellClick(event, pitch, step) {
    const existingNote = findNoteAtPosition(noteEvents, pitch, step);

    try {
      if (existingNote && event.shiftKey) {
        noteEvents = resizeNote(
          noteEvents,
          existingNote.id,
          existingNote.length + 1,
          STEP_COUNT,
          ALLOWED_PITCHES
        );
        saveNoteEventsToStorage();
        renderSequencer();
        setStatus("Note length increased.");
        return;
      }

      if (existingNote && event.altKey) {
        noteEvents = resizeNote(
          noteEvents,
          existingNote.id,
          existingNote.length - 1,
          STEP_COUNT,
          ALLOWED_PITCHES
        );
        saveNoteEventsToStorage();
        renderSequencer();
        setStatus("Note length decreased.");
        return;
      }

      noteEvents = toggleNoteAtPosition(
        noteEvents,
        pitch,
        step,
        makeNewNote,
        STEP_COUNT,
        ALLOWED_PITCHES
      );

      saveNoteEventsToStorage();
      renderSequencer();
    } catch (error) {
      console.warn(error);
      setStatus(error.message);
    }
  }

  /**
   * Renders the current event collection using the existing step grid UI.
   *
   * A cell is shown as active when any note occupies that pitch/step position.
   * Notes that start at the current cell receive "note-start", while cells
   * covered by the rest of the note receive "note-continue".
   */
  function renderSequencer() {
    sequencerEl.innerHTML = "";
    sequencerEl.style.gridTemplateColumns = `100px repeat(${STEP_COUNT}, 64px)`;

    const topLeftSpacer = document.createElement("div");
    sequencerEl.appendChild(topLeftSpacer);

    for (let step = 0; step < STEP_COUNT; step += 1) {
      const header = document.createElement("div");
      header.className = "note-label";
      header.textContent = String(step + 1);
      header.style.textAlign = "center";
      sequencerEl.appendChild(header);
    }

    NOTES.forEach((noteRow) => {
      const label = document.createElement("div");
      label.className = "note-label";
      label.textContent = noteRow.name;
      sequencerEl.appendChild(label);

      for (let step = 0; step < STEP_COUNT; step += 1) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "step-cell";
        cell.setAttribute("aria-label", `${noteRow.name} step ${step + 1}`);

        const occupyingNote = findNoteAtPosition(noteEvents, noteRow.name, step);

        if (occupyingNote) {
          cell.classList.add("active");

          if (occupyingNote.startStep === step) {
            cell.classList.add("note-start");
          } else {
            cell.classList.add("note-continue");
          }
        }

        if (step === currentStep && isPlaying) {
          cell.classList.add("current-step");
        }

        cell.addEventListener("click", (event) => {
          handleCellClick(event, noteRow.name, step);
        });

        sequencerEl.appendChild(cell);
      }
    });
  }

  /**
   * Executes the current sequencer step and advances the playhead.
   *
   * Playback now uses note events:
   * - notes are queried by start step
   * - each note's pitch is converted to frequency
   * - note length affects audible duration
   */
  function executeStep(actualTimeMs, idealTimeMs) {
    recordStepExecution(actualTimeMs, idealTimeMs);

    const notesStartingNow = getNotesStartingAtStep(noteEvents, currentStep);

    for (const noteEvent of notesStartingNow) {
      playFrequency(
        getFrequencyForPitch(noteEvent.pitch),
        noteEvent.length
      );
    }

    renderSequencer();
    currentStep = getNextStep(currentStep, STEP_COUNT);
  }

  /**
   * Polling function used by setInterval.
   *
   * The scheduler checks real time against the ideal due time
   * and executes overdue steps without chaining drift.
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
   * Starts loop playback using the ideal session clock.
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
   * Clears all note events, persists the empty collection,
   * and resets the playhead.
   */
  function clearPattern() {
    noteEvents = [];
    saveNoteEventsToStorage();

    currentStep = 0;
    setStatus("Pattern cleared.");
    renderSequencer();
  }

  /**
   * Restarts scheduling state after a BPM change.
   *
   * For measurement clarity, changing BPM during playback starts
   * a fresh timing session.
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

  noteLengthSelect.addEventListener("change", () => {
    setStatus(`Note length set to ${noteLengthSelect.value} step(s).`);
  });

  timingStats.expectedIntervalMs = readStepDurationMs();
  renderTimingStats();
  renderSequencer();
})();