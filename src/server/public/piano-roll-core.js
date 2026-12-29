/**
 * Core logic for piano-roll style note events.
 *
 * This module is intentionally UI-agnostic:
 * - no DOM
 * - no audio
 * - no localStorage
 *
 * It only defines how note events are represented and manipulated.
 *
 * Supported environments:
 * - browser through window.PianoRollCore
 * - Node tests through module.exports
 */

/**
 * Creates a normalized note event object.
 *
 * @param {object} input
 * @param {string} input.id - Unique note identifier.
 * @param {string} input.pitch - Note pitch, e.g. "C4".
 * @param {number} input.startStep - Step index where the note begins.
 * @param {number} input.length - Duration in steps.
 * @returns {{id: string, pitch: string, startStep: number, length: number}}
 */
function createNote({ id, pitch, startStep, length }) {
  return {
    id,
    pitch,
    startStep,
    length
  };
}

/**
 * Returns true if a value is a non-empty string.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Returns true if the provided note event is structurally valid
 * for the current grid.
 *
 * @param {object} note
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {boolean}
 */
function isValidNote(note, stepCount, allowedPitches) {
  if (!note || typeof note !== "object") {
    return false;
  }

  if (!isNonEmptyString(note.id)) {
    return false;
  }

  if (!isNonEmptyString(note.pitch)) {
    return false;
  }

  if (!Array.isArray(allowedPitches) || !allowedPitches.includes(note.pitch)) {
    return false;
  }

  if (!Number.isInteger(note.startStep) || note.startStep < 0) {
    return false;
  }

  if (!Number.isInteger(note.length) || note.length < 1) {
    return false;
  }

  if (note.startStep + note.length > stepCount) {
    return false;
  }

  return true;
}

/**
 * Returns true if a note occupies the given step.
 *
 * @param {{startStep: number, length: number}} note
 * @param {number} step
 * @returns {boolean}
 */
function noteOccupiesStep(note, step) {
  return step >= note.startStep && step < note.startStep + note.length;
}

/**
 * Finds the note occupying a given pitch/step position.
 *
 * @param {Array<{id: string, pitch: string, startStep: number, length: number}>} notes
 * @param {string} pitch
 * @param {number} step
 * @returns {object | null}
 */
function findNoteAtPosition(notes, pitch, step) {
  for (const note of notes) {
    if (note.pitch === pitch && noteOccupiesStep(note, step)) {
      return note;
    }
  }

  return null;
}

/**
 * Returns all notes that start exactly at the given step.
 *
 * @param {Array<{id: string, pitch: string, startStep: number, length: number}>} notes
 * @param {number} step
 * @returns {object[]}
 */
function getNotesStartingAtStep(notes, step) {
  return notes.filter((note) => note.startStep === step);
}

/**
 * Returns true if two notes overlap in time.
 *
 * @param {{startStep: number, length: number}} a
 * @param {{startStep: number, length: number}} b
 * @returns {boolean}
 */
function notesOverlap(a, b) {
  const aEnd = a.startStep + a.length;
  const bEnd = b.startStep + b.length;

  return a.startStep < bEnd && b.startStep < aEnd;
}

/**
 * Returns a stable sorted copy of the notes array.
 *
 * @param {Array<{id: string, pitch: string, startStep: number, length: number}>} notes
 * @returns {object[]}
 */
function sortNotes(notes) {
  return [...notes].sort((a, b) => {
    if (a.startStep !== b.startStep) {
      return a.startStep - b.startStep;
    }

    if (a.pitch !== b.pitch) {
      return a.pitch.localeCompare(b.pitch);
    }

    return a.id.localeCompare(b.id);
  });
}

/**
 * Adds a note to the collection after validation.
 *
 * @param {object[]} notes
 * @param {object} note
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 * @throws {Error}
 */
function addNote(notes, note, stepCount, allowedPitches) {
  if (!isValidNote(note, stepCount, allowedPitches)) {
    throw new Error("Invalid note.");
  }

  if (notes.some((existing) => existing.id === note.id)) {
    throw new Error(`Duplicate note id: ${note.id}`);
  }

  for (const existing of notes) {
    if (existing.pitch === note.pitch && notesOverlap(existing, note)) {
      throw new Error("Cannot add overlapping note on the same pitch.");
    }
  }

  return sortNotes([...notes, note]);
}

/**
 * Removes a note by id.
 *
 * @param {object[]} notes
 * @param {string} noteId
 * @returns {object[]}
 */
function removeNote(notes, noteId) {
  return notes.filter((note) => note.id !== noteId);
}

/**
 * Resizes an existing note by changing only its length.
 *
 * Rules:
 * - the note must remain inside the grid
 * - the note must still be valid
 * - the resized note may not overlap another note of the same pitch
 *
 * Returns a new notes array and never mutates the input.
 *
 * @param {object[]} notes
 * @param {string} noteId
 * @param {number} newLength
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 * @throws {Error} If the note is not found or the new size is invalid.
 */
function resizeNote(notes, noteId, newLength, stepCount, allowedPitches) {
  const target = notes.find((note) => note.id === noteId);

  if (!target) {
    throw new Error(`Note not found: ${noteId}`);
  }

  const resized = {
    ...target,
    length: newLength
  };

  if (!isValidNote(resized, stepCount, allowedPitches)) {
    throw new Error("Invalid resized note.");
  }

  for (const existing of notes) {
    if (existing.id === noteId) {
      continue;
    }

    if (existing.pitch === resized.pitch && notesOverlap(existing, resized)) {
      throw new Error("Cannot resize note into overlap on the same pitch.");
    }
  }

  const next = notes.map((note) => (note.id === noteId ? resized : note));
  return sortNotes(next);
}

/**
 * Toggles a note at the given pitch/step position.
 *
 * @param {object[]} notes
 * @param {string} pitch
 * @param {number} step
 * @param {(pitch: string, step: number) => object} makeNote
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 */
function toggleNoteAtPosition(
  notes,
  pitch,
  step,
  makeNote,
  stepCount,
  allowedPitches
) {
  const existing = findNoteAtPosition(notes, pitch, step);

  if (existing) {
    return removeNote(notes, existing.id);
  }

  const note = makeNote(pitch, step);
  return addNote(notes, note, stepCount, allowedPitches);
}

const PianoRollCore = {
  createNote,
  isValidNote,
  noteOccupiesStep,
  findNoteAtPosition,
  getNotesStartingAtStep,
  notesOverlap,
  sortNotes,
  addNote,
  removeNote,
  resizeNote,
  toggleNoteAtPosition
};

if (typeof window !== "undefined") {
  window.PianoRollCore = PianoRollCore;
}

if (typeof module !== "undefined") {
  module.exports = PianoRollCore;
}