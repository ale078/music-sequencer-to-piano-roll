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
 * Returns the note with the given id, or null if not found.
 *
 * @param {object[]} notes
 * @param {string} noteId
 * @returns {object | null}
 */
function getNoteById(notes, noteId) {
  return notes.find((note) => note.id === noteId) ?? null;
}

/**
 * Returns true if two notes overlap in time.
 *
 * Uses a half-open interval:
 * [startStep, startStep + length)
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
 * Returns true if the candidate overlaps any other note
 * on the same pitch.
 *
 * @param {object[]} notes
 * @param {object} candidate
 * @param {string | null} ignoredNoteId
 * @returns {boolean}
 */
function hasOverlappingNote(notes, candidate, ignoredNoteId = null) {
  for (const existing of notes) {
    if (ignoredNoteId !== null && existing.id === ignoredNoteId) {
      continue;
    }

    if (existing.pitch === candidate.pitch && notesOverlap(existing, candidate)) {
      return true;
    }
  }

  return false;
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

  if (hasOverlappingNote(notes, note)) {
    throw new Error("Cannot add overlapping note on the same pitch.");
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
 * Replaces an existing note after validation.
 *
 * @param {object[]} notes
 * @param {object} updatedNote
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 * @throws {Error}
 */
function updateNote(notes, updatedNote, stepCount, allowedPitches) {
  const existing = getNoteById(notes, updatedNote.id);

  if (!existing) {
    throw new Error(`Note not found: ${updatedNote.id}`);
  }

  if (!isValidNote(updatedNote, stepCount, allowedPitches)) {
    throw new Error("Invalid updated note.");
  }

  if (hasOverlappingNote(notes, updatedNote, updatedNote.id)) {
    throw new Error("Cannot update note into overlap on the same pitch.");
  }

  const next = notes.map((note) =>
    note.id === updatedNote.id ? updatedNote : note
  );

  return sortNotes(next);
}

/**
 * Resizes an existing note by changing only its length.
 *
 * @param {object[]} notes
 * @param {string} noteId
 * @param {number} newLength
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 * @throws {Error}
 */
function resizeNote(notes, noteId, newLength, stepCount, allowedPitches) {
  const target = getNoteById(notes, noteId);

  if (!target) {
    throw new Error(`Note not found: ${noteId}`);
  }

  return updateNote(
    notes,
    {
      ...target,
      length: newLength
    },
    stepCount,
    allowedPitches
  );
}

/**
 * Moves an existing note horizontally by changing only its start step.
 *
 * @param {object[]} notes
 * @param {string} noteId
 * @param {number} newStartStep
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 * @throws {Error}
 */
function moveNote(notes, noteId, newStartStep, stepCount, allowedPitches) {
  const target = getNoteById(notes, noteId);

  if (!target) {
    throw new Error(`Note not found: ${noteId}`);
  }

  return updateNote(
    notes,
    {
      ...target,
      startStep: newStartStep
    },
    stepCount,
    allowedPitches
  );
}

/**
 * Changes an existing note's pitch without changing time or length.
 *
 * @param {object[]} notes
 * @param {string} noteId
 * @param {string} newPitch
 * @param {number} stepCount
 * @param {string[]} allowedPitches
 * @returns {object[]}
 * @throws {Error}
 */
function changeNotePitch(notes, noteId, newPitch, stepCount, allowedPitches) {
  const target = getNoteById(notes, noteId);

  if (!target) {
    throw new Error(`Note not found: ${noteId}`);
  }

  return updateNote(
    notes,
    {
      ...target,
      pitch: newPitch
    },
    stepCount,
    allowedPitches
  );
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
  getNoteById,
  notesOverlap,
  sortNotes,
  hasOverlappingNote,
  addNote,
  removeNote,
  updateNote,
  resizeNote,
  moveNote,
  changeNotePitch,
  toggleNoteAtPosition
};

if (typeof window !== "undefined") {
  window.PianoRollCore = PianoRollCore;
}

if (typeof module !== "undefined") {
  module.exports = PianoRollCore;
}