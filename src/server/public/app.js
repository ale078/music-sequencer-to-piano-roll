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
    resizeNote,
    removeNote,
    addNote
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
  const LOOKAHEAD_MS = 100;

  let noteEvents = loadNoteEventsFromStorage() ?? [];
  let currentStep = 0;
  let isPlaying = false;
  let intervalId = null;
  let audioContext = null;
  let masterGainNode = null;
  let nextNoteId = computeNextNoteId(noteEvents);
  let selectedNoteId = null;
  let cellElements = [];
  let dragState = null;
  let suppressClickAfterDrag = false;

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
      scheduleLeadMs: 0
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
      timingStats.driftMs = idealTimeMs - actualTimeMs;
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
    timingStats.driftMs = idealTimeMs - actualTimeMs;

    renderTimingStats();
  }
  /**
   * Returns the master gain node used as the final output stage.
   *
   * @returns {GainNode}
   */
  function getMasterGainNode() {
    const ctx = getAudioContext();

    if (!masterGainNode) {
      masterGainNode = ctx.createGain();
      masterGainNode.gain.setValueAtTime(1, ctx.currentTime);
      masterGainNode.connect(ctx.destination);
    }

    return masterGainNode;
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
   * Quickly mutes the master output to suppress already scheduled audio.
   */
  function muteMasterOutput() {
    const ctx = getAudioContext();
    const master = getMasterGainNode();
    const now = ctx.currentTime;

    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.01);
  }

  /**
   * Restores the master output level after a short mute.
   */
  function unmuteMasterOutput() {
    const ctx = getAudioContext();
    const master = getMasterGainNode();
    const now = ctx.currentTime;

    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(1, now + 0.02);
  }
  /**
   * Plays one note frequency with a duration derived from the note length.
   *
   * @param {number} frequency
   * @param {number} noteLengthInSteps
   */
    /**
   * Plays one note frequency at a scheduled audio time.
   *
   * @param {number} frequency
   * @param {number} noteLengthInSteps
   * @param {number} startTimeSeconds
   */
  function playFrequencyAtTime(frequency, noteLengthInSteps, startTimeSeconds) {
    const ctx = getAudioContext();
    const durationSeconds = (readStepDurationMs() * noteLengthInSteps) / 1000;

    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = waveformSelect.value;
    oscillator.frequency.setValueAtTime(frequency, startTimeSeconds);

    gainNode.gain.setValueAtTime(0.0001, startTimeSeconds);
    gainNode.gain.exponentialRampToValueAtTime(0.25, startTimeSeconds + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(
      0.0001,
      startTimeSeconds + Math.max(0.03, durationSeconds)
    );

    oscillator.connect(gainNode);
    gainNode.connect(getMasterGainNode());

    oscillator.start(startTimeSeconds);
    oscillator.stop(startTimeSeconds + Math.max(0.04, durationSeconds));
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
   * Returns note occupancy information for a given cell.
   *
   * @param {string} pitch
   * @param {number} step
   * @returns {{note: object | null, state: "empty" | "start" | "body"}}
   */
  function getNoteCellState(pitch, step) {
    const note = findNoteAtPosition(noteEvents, pitch, step);

    if (!note) {
      return { note: null, state: "empty" };
    }

    return {
      note,
      state: note.startStep === step ? "start" : "body"
    };
  }

  /**
   * Starts a drag operation by creating a new note.
   *
   * @param {string} pitch
   * @param {number} step
   */
  function beginNoteDrag(pitch, step) {
    try {
      const newNote = createNote({
        id: `note-${nextNoteId}`,
        pitch,
        startStep: step,
        length: 1
      });

      nextNoteId += 1;

      noteEvents = addNote(
        noteEvents,
        newNote,
        STEP_COUNT,
        ALLOWED_PITCHES
      );

      selectedNoteId = newNote.id;
      dragState = {
        noteId: newNote.id,
        pitch,
        anchorStep: step
      };
      suppressClickAfterDrag = true;

      saveNoteEventsToStorage();
      updateSequencerGrid();
      setStatus("Dragging new note...");
    } catch (error) {
      console.warn(error);
      setStatus(error.message);
    }
  }

  /**
   * Updates the currently dragged note length.
   *
   * @param {number} step
   */
  function updateNoteDrag(step) {
    if (!dragState) {
      return;
    }

    const newLength = Math.max(1, step - dragState.anchorStep + 1);

    try {
      noteEvents = resizeNote(
        noteEvents,
        dragState.noteId,
        newLength,
        STEP_COUNT,
        ALLOWED_PITCHES
      );

      saveNoteEventsToStorage();
      updateSequencerGrid();
      setStatus(`Dragging note length: ${newLength}`);
    } catch (error) {
      console.warn(error);
      setStatus(error.message);
    }
  }

  /**
   * Ends the active drag operation.
   */
  function endNoteDrag() {
    if (!dragState) {
      return;
    }

    dragState = null;
    saveNoteEventsToStorage();
    updateSequencerGrid();
    setStatus("Note created.");
  }

  /**
   * Handles note editing interactions for a clicked cell.
   *
   * Behavior:
   * - click on empty cell: create note
   * - click on note: select note
   * - click on selected note: remove note
   * - Shift + click on note: extend note by 1 step
   * - Alt + click on note: shrink note by 1 step
   *
   * @param {MouseEvent} event
   * @param {string} pitch
   * @param {number} step
   */
  function handleCellClick(event, pitch, step) {
    const existingNote = findNoteAtPosition(noteEvents, pitch, step);

    try {
      if (existingNote && event.shiftKey) {
        const newLength = existingNote.length + 1;

        noteEvents = resizeNote(
          noteEvents,
          existingNote.id,
          newLength,
          STEP_COUNT,
          ALLOWED_PITCHES
        );
        selectedNoteId = existingNote.id;
        saveNoteEventsToStorage();
        updateSequencerGrid();
        setStatus(`Note length increased to ${newLength}.`);
        return;
      }

      if (existingNote && event.altKey) {
        const newLength = existingNote.length - 1;

        noteEvents = resizeNote(
          noteEvents,
          existingNote.id,
          newLength,
          STEP_COUNT,
          ALLOWED_PITCHES
        );
        selectedNoteId = existingNote.id;
        saveNoteEventsToStorage();
        updateSequencerGrid();
        setStatus(`Note length decreased to ${newLength}.`);
        return;
      }

      if (existingNote) {
        if (selectedNoteId === existingNote.id) {
          noteEvents = removeNote(noteEvents, existingNote.id);
          selectedNoteId = null;
          saveNoteEventsToStorage();
          updateSequencerGrid();
          setStatus("Note removed.");
        } else {
          selectedNoteId = existingNote.id;
          updateSequencerGrid();
          setStatus("Note selected.");
        }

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

      const createdNote = findNoteAtPosition(noteEvents, pitch, step);
      selectedNoteId = createdNote ? createdNote.id : null;

      saveNoteEventsToStorage();
      updateSequencerGrid();
      setStatus("Note created.");
    } catch (error) {
      console.warn(error);

      if (error.message.includes("overlap")) {
        setStatus("Cannot resize note: overlap on the same pitch.");
      } else if (error.message.includes("Invalid")) {
        setStatus("Cannot resize note: out of bounds.");
      } else {
        setStatus(error.message);
      }
    }
  }

  /**
   * Builds the static sequencer grid structure once.
   */
  function buildSequencerGrid() {
    sequencerEl.innerHTML = "";
    cellElements = [];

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

    NOTES.forEach((noteRow, rowIndex) => {
      const label = document.createElement("div");
      label.className = "note-label";
      label.textContent = noteRow.name;
      sequencerEl.appendChild(label);

      cellElements[rowIndex] = [];

      for (let step = 0; step < STEP_COUNT; step += 1) {
        const cell = document.createElement("button");
        cell.type = "button";
        cell.className = "step-cell";
        cell.setAttribute("aria-label", `${noteRow.name} step ${step + 1}`);

        cell.addEventListener("mousedown", (event) => {
          if (event.button !== 0) {
            return;
          }

          const existingNote = findNoteAtPosition(noteEvents, noteRow.name, step);

          if (!existingNote && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            beginNoteDrag(noteRow.name, step);
          }
        });

        cell.addEventListener("mouseenter", () => {
          if (!dragState) {
            return;
          }

          if (dragState.pitch !== noteRow.name) {
            return;
          }

          updateNoteDrag(step);
        });

        cell.addEventListener("click", (event) => {
          if (suppressClickAfterDrag) {
            suppressClickAfterDrag = false;
            return;
          }

          if (dragState) {
            return;
          }

          handleCellClick(event, noteRow.name, step);
        });

        cellElements[rowIndex][step] = cell;
        sequencerEl.appendChild(cell);
      }
    });
  }

  /**
   * Updates cell classes to reflect notes, selection and playhead.
   */
  function updateSequencerGrid() {
    for (let row = 0; row < NOTES.length; row += 1) {
      const pitch = NOTES[row].name;

      for (let step = 0; step < STEP_COUNT; step += 1) {
        const cell = cellElements[row]?.[step];

        if (!cell) {
          continue;
        }

        const { note, state } = getNoteCellState(pitch, step);

        cell.classList.remove(
          "active",
          "note-start",
          "note-continue",
          "current-step",
          "selected-note"
        );

        if (note) {
          cell.classList.add("active");
          cell.classList.add(state === "start" ? "note-start" : "note-continue");

          if (note.id === selectedNoteId) {
            cell.classList.add("selected-note");
          }
        }

        if (step === currentStep && isPlaying) {
          cell.classList.add("current-step");
        }
      }
    }
  }
  /**
   * Converts a target performance.now() timestamp into AudioContext time.
   *
   * @param {number} targetPerformanceTimeMs
   * @param {number} nowPerformanceTimeMs
   * @param {number} nowAudioTimeSeconds
   * @returns {number}
   */
  function toScheduledAudioTime(
    targetPerformanceTimeMs,
    nowPerformanceTimeMs,
    nowAudioTimeSeconds
  ) {
    return (
      nowAudioTimeSeconds +
      (targetPerformanceTimeMs - nowPerformanceTimeMs) / 1000
    );
  }
  /**
   * Executes the current sequencer step and advances the playhead.
   *
   * Playback uses note events:
   * - notes are queried by start step
   * - each note's pitch is converted to frequency
   * - note length affects audible duration
   *
   * @param {number} actualTimeMs
   * @param {number} idealTimeMs
   */
    /**
   * Schedules the current sequencer step at a precise audio time
   * and advances the playhead.
   *
   * @param {number} actualTimeMs
   * @param {number} idealTimeMs
   * @param {number} scheduledAudioTimeSeconds
   */
  function executeStep(actualTimeMs, idealTimeMs, scheduledAudioTimeSeconds) {
    recordStepExecution(actualTimeMs, idealTimeMs);

    const stepToPlay = currentStep;
    const notesStartingNow = getNotesStartingAtStep(noteEvents, stepToPlay);

    for (const noteEvent of notesStartingNow) {
      playFrequencyAtTime(
        getFrequencyForPitch(noteEvent.pitch),
        noteEvent.length,
        scheduledAudioTimeSeconds
      );
    }

    updateSequencerGrid();
    currentStep = getNextStep(currentStep, STEP_COUNT);
  }
    /**
   * Polling function used by setInterval.
   *
   * The scheduler looks ahead into the near future and schedules
   * upcoming steps using the AudioContext clock.
   */
  function schedulerPoll() {
    if (!isPlaying) {
      return;
    }

    const ctx = getAudioContext();
    const nowMs = performance.now();
    const nowAudioTimeSeconds = ctx.currentTime;
    const expectedIntervalMs = readStepDurationMs();

    timingStats.expectedIntervalMs = expectedIntervalMs;

    let scheduledSteps = 0;
    const maxScheduledStepsPerPoll = 8;

    while (
      schedulerState.nextStepDueTimeMs <= nowMs + LOOKAHEAD_MS &&
      scheduledSteps < maxScheduledStepsPerPoll
    ) {
      const dueTimeMs = schedulerState.nextStepDueTimeMs;
      const scheduledAudioTimeSeconds = toScheduledAudioTime(
        dueTimeMs,
        nowMs,
        nowAudioTimeSeconds
      );

      executeStep(nowMs, dueTimeMs, scheduledAudioTimeSeconds);

      schedulerState.nextStepDueTimeMs += expectedIntervalMs;
      scheduledSteps += 1;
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

    async function startSequencer() {
    if (isPlaying) {
      return;
    }

    await ensureAudioReady();
    unmuteMasterOutput();

    const startTimeMs = performance.now();

    isPlaying = true;
    currentStep = 0;

    resetSchedulerState(startTimeMs);
    resetTimingStats(startTimeMs);

    setStatus("Playing...");
    updateSequencerGrid();

    startPollingScheduler();
    schedulerPoll();
  }

  function stopSequencer() {
    isPlaying = false;
    currentStep = 0;
    clearPlaybackInterval();
    muteMasterOutput();
    setStatus("Stopped.");
    updateSequencerGrid();
  }

    function clearPattern() {
    noteEvents = [];
    selectedNoteId = null;
    dragState = null;
    suppressClickAfterDrag = false;
    muteMasterOutput();
    saveNoteEventsToStorage();

    currentStep = 0;
    setStatus("Pattern cleared.");
    updateSequencerGrid();
  }

    function restartSchedulerWithCurrentTempo() {
    muteMasterOutput();

    const restartTimeMs = performance.now() + 20;

    resetSchedulerState(restartTimeMs);
    resetTimingStats(restartTimeMs);
    startPollingScheduler();

    window.setTimeout(() => {
      if (isPlaying) {
        unmuteMasterOutput();
        schedulerPoll();
      }
    }, 20);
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
    setStatus(`Default note length set to ${noteLengthSelect.value} step(s).`);
  });

  window.addEventListener("mouseup", () => {
    if (dragState) {
      endNoteDrag();
    }
  });

  timingStats.expectedIntervalMs = readStepDurationMs();
  renderTimingStats();
  buildSequencerGrid();
  updateSequencerGrid();
  setStatus("Ready. Click to create/select. Drag on empty cells to draw notes.");
})();