/**
 * Core sequencer logic kept separate from the UI so it can be tested easily.
 *
 * This module supports both:
 * - Node tests through module.exports
 * - browser usage through window.SequencerCore
 */

/**
 * Creates an empty pattern grid.
 *
 * @param {number} rows - Number of note rows.
 * @param {number} steps - Number of time steps.
 * @returns {boolean[][]} Pattern initialized with false values.
 */
function createEmptyPattern(rows, steps) {
  return Array.from({ length: rows }, () => Array(steps).fill(false));
}

/**
 * Returns a new pattern with the targeted cell toggled.
 * The original pattern is not mutated.
 *
 * @param {boolean[][]} pattern - Existing pattern.
 * @param {number} row - Row index.
 * @param {number} step - Step index.
 * @returns {boolean[][]} New pattern with the toggled cell.
 */
function toggleCell(pattern, row, step) {
  const next = pattern.map((line) => [...line]);
  next[row][step] = !next[row][step];
  return next;
}

/**
 * Returns the row indices that are active for a given step.
 *
 * @param {boolean[][]} pattern - Sequencer pattern.
 * @param {number} step - Step index.
 * @returns {number[]} Active row indices.
 */
function getActiveRowIndicesForStep(pattern, step) {
  const activeRows = [];

  for (let row = 0; row < pattern.length; row += 1) {
    if (pattern[row][step]) {
      activeRows.push(row);
    }
  }

  return activeRows;
}

/**
 * Advances to the next step, wrapping around to zero.
 *
 * @param {number} currentStep - Current step index.
 * @param {number} stepCount - Total number of steps.
 * @returns {number} Next step index.
 */
function getNextStep(currentStep, stepCount) {
  return (currentStep + 1) % stepCount;
}

/**
 * Computes the duration of one sequencer step in milliseconds.
 *
 * By default, stepsPerBeat = 2 means:
 * - 2 steps per beat
 * - 8 steps in a 4/4 bar gives eighth-note resolution
 *
 * @param {number} bpm - Beats per minute.
 * @param {number} [stepsPerBeat=2] - Sequencer resolution.
 * @returns {number} Step duration in milliseconds.
 */
function getStepDurationMs(bpm, stepsPerBeat = 2) {
  return ((60 / bpm) * 1000) / stepsPerBeat;
}

const SequencerCore = {
  createEmptyPattern,
  toggleCell,
  getActiveRowIndicesForStep,
  getNextStep,
  getStepDurationMs
};

if (typeof window !== "undefined") {
  window.SequencerCore = SequencerCore;
}

if (typeof module !== "undefined") {
  module.exports = SequencerCore;
}