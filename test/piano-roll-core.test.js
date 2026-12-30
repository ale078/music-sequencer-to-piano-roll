const test = require("node:test");
const assert = require("node:assert/strict");

const {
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
} = require("../src/server/public/piano-roll-core.js");

const STEP_COUNT = 16;
const ALLOWED_PITCHES = ["C5", "B4", "A4", "G4", "F4", "E4", "D4", "C4"];

test("createNote returns a normalized note object", () => {
  const note = createNote({
    id: "n1",
    pitch: "C4",
    startStep: 2,
    length: 3
  });

  assert.deepEqual(note, {
    id: "n1",
    pitch: "C4",
    startStep: 2,
    length: 3
  });
});

test("isValidNote accepts a valid note", () => {
  const note = createNote({
    id: "n1",
    pitch: "C4",
    startStep: 0,
    length: 2
  });

  assert.equal(isValidNote(note, STEP_COUNT, ALLOWED_PITCHES), true);
});

test("isValidNote rejects a note that exceeds the grid", () => {
  const note = createNote({
    id: "n1",
    pitch: "C4",
    startStep: 15,
    length: 2
  });

  assert.equal(isValidNote(note, STEP_COUNT, ALLOWED_PITCHES), false);
});

test("noteOccupiesStep returns true for covered steps", () => {
  const note = createNote({
    id: "n1",
    pitch: "E4",
    startStep: 4,
    length: 3
  });

  assert.equal(noteOccupiesStep(note, 4), true);
  assert.equal(noteOccupiesStep(note, 5), true);
  assert.equal(noteOccupiesStep(note, 6), true);
  assert.equal(noteOccupiesStep(note, 7), false);
});

test("findNoteAtPosition returns the occupying note", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 0, length: 2 }),
    createNote({ id: "n2", pitch: "E4", startStep: 4, length: 3 })
  ];

  assert.equal(findNoteAtPosition(notes, "E4", 5)?.id, "n2");
  assert.equal(findNoteAtPosition(notes, "E4", 7), null);
});

test("getNotesStartingAtStep returns notes starting at the exact step", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 1 }),
    createNote({ id: "n2", pitch: "E4", startStep: 2, length: 2 }),
    createNote({ id: "n3", pitch: "G4", startStep: 3, length: 1 })
  ];

  const result = getNotesStartingAtStep(notes, 2).map((note) => note.id);
  assert.deepEqual(result, ["n1", "n2"]);
});

test("getNoteById returns the matching note", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 0, length: 2 }),
    createNote({ id: "n2", pitch: "E4", startStep: 4, length: 3 })
  ];

  assert.equal(getNoteById(notes, "n2")?.id, "n2");
});

test("getNoteById returns null when note does not exist", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 0, length: 2 })
  ];

  assert.equal(getNoteById(notes, "missing"), null);
});

test("notesOverlap detects overlap correctly", () => {
  const a = createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 });
  const b = createNote({ id: "n2", pitch: "C4", startStep: 4, length: 2 });
  const c = createNote({ id: "n3", pitch: "C4", startStep: 5, length: 2 });

  assert.equal(notesOverlap(a, b), true);
  assert.equal(notesOverlap(a, c), false);
});

test("hasOverlappingNote returns true for overlap on same pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 })
  ];

  const candidate = createNote({
    id: "n2",
    pitch: "C4",
    startStep: 4,
    length: 2
  });

  assert.equal(hasOverlappingNote(notes, candidate), true);
});

test("hasOverlappingNote returns false for different pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 })
  ];

  const candidate = createNote({
    id: "n2",
    pitch: "E4",
    startStep: 4,
    length: 2
  });

  assert.equal(hasOverlappingNote(notes, candidate), false);
});

test("hasOverlappingNote ignores the provided note id", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 })
  ];

  const candidate = createNote({
    id: "n1",
    pitch: "C4",
    startStep: 2,
    length: 3
  });

  assert.equal(hasOverlappingNote(notes, candidate, "n1"), false);
});

test("sortNotes sorts by step, pitch and id", () => {
  const notes = [
    createNote({ id: "b", pitch: "G4", startStep: 4, length: 1 }),
    createNote({ id: "a", pitch: "C4", startStep: 2, length: 1 }),
    createNote({ id: "c", pitch: "E4", startStep: 4, length: 1 })
  ];

  const sortedIds = sortNotes(notes).map((note) => note.id);
  assert.deepEqual(sortedIds, ["a", "c", "b"]);
});

test("addNote adds a valid note", () => {
  const notes = [];
  const next = addNote(
    notes,
    createNote({ id: "n1", pitch: "C4", startStep: 0, length: 2 }),
    STEP_COUNT,
    ALLOWED_PITCHES
  );

  assert.equal(next.length, 1);
  assert.equal(next[0].id, "n1");
});

test("addNote rejects duplicate note ids", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 0, length: 2 })
  ];

  assert.throws(() => {
    addNote(
      notes,
      createNote({ id: "n1", pitch: "E4", startStep: 4, length: 1 }),
      STEP_COUNT,
      ALLOWED_PITCHES
    );
  });
});

test("addNote rejects overlap on the same pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 })
  ];

  assert.throws(() => {
    addNote(
      notes,
      createNote({ id: "n2", pitch: "C4", startStep: 4, length: 2 }),
      STEP_COUNT,
      ALLOWED_PITCHES
    );
  });
});

test("removeNote removes a note by id", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 0, length: 2 }),
    createNote({ id: "n2", pitch: "E4", startStep: 4, length: 1 })
  ];

  const next = removeNote(notes, "n1");
  assert.deepEqual(next.map((note) => note.id), ["n2"]);
});

test("updateNote replaces a note with a valid updated version", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 })
  ];

  const next = updateNote(
    notes,
    createNote({ id: "n1", pitch: "C4", startStep: 4, length: 3 }),
    STEP_COUNT,
    ALLOWED_PITCHES
  );

  assert.equal(next[0].startStep, 4);
  assert.equal(next[0].length, 3);
});

test("updateNote rejects update when note does not exist", () => {
  const notes = [];

  assert.throws(() => {
    updateNote(
      notes,
      createNote({ id: "missing", pitch: "C4", startStep: 1, length: 1 }),
      STEP_COUNT,
      ALLOWED_PITCHES
    );
  });
});

test("updateNote rejects overlap on the same pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 }),
    createNote({ id: "n2", pitch: "C4", startStep: 5, length: 2 })
  ];

  assert.throws(() => {
    updateNote(
      notes,
      createNote({ id: "n1", pitch: "C4", startStep: 4, length: 3 }),
      STEP_COUNT,
      ALLOWED_PITCHES
    );
  });
});

test("toggleNoteAtPosition adds a note on an empty cell", () => {
  const notes = [];

  const next = toggleNoteAtPosition(
    notes,
    "C4",
    3,
    (pitch, step) =>
      createNote({
        id: "n1",
        pitch,
        startStep: step,
        length: 1
      }),
    STEP_COUNT,
    ALLOWED_PITCHES
  );

  assert.equal(next.length, 1);
  assert.equal(next[0].pitch, "C4");
  assert.equal(next[0].startStep, 3);
});

test("toggleNoteAtPosition removes the occupying note", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 3, length: 2 })
  ];

  const next = toggleNoteAtPosition(
    notes,
    "C4",
    4,
    () => {
      throw new Error("Factory should not be called when removing.");
    },
    STEP_COUNT,
    ALLOWED_PITCHES
  );

  assert.deepEqual(next, []);
});

test("resizeNote increases note length", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 1 })
  ];

  const next = resizeNote(notes, "n1", 3, STEP_COUNT, ALLOWED_PITCHES);

  assert.equal(next[0].length, 3);
});

test("resizeNote decreases note length", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 4 })
  ];

  const next = resizeNote(notes, "n1", 2, STEP_COUNT, ALLOWED_PITCHES);

  assert.equal(next[0].length, 2);
});

test("resizeNote rejects length smaller than 1", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 })
  ];

  assert.throws(() => {
    resizeNote(notes, "n1", 0, STEP_COUNT, ALLOWED_PITCHES);
  });
});

test("resizeNote rejects resizing beyond grid", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 15, length: 1 })
  ];

  assert.throws(() => {
    resizeNote(notes, "n1", 2, STEP_COUNT, ALLOWED_PITCHES);
  });
});

test("resizeNote rejects overlap on the same pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 }),
    createNote({ id: "n2", pitch: "C4", startStep: 5, length: 2 })
  ];

  assert.throws(() => {
    resizeNote(notes, "n1", 4, STEP_COUNT, ALLOWED_PITCHES);
  });
});

test("moveNote changes startStep for a valid move", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 })
  ];

  const next = moveNote(notes, "n1", 6, STEP_COUNT, ALLOWED_PITCHES);

  assert.equal(next[0].startStep, 6);
  assert.equal(next[0].length, 2);
});

test("moveNote rejects move beyond grid", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 14, length: 2 })
  ];

  assert.throws(() => {
    moveNote(notes, "n1", 15, STEP_COUNT, ALLOWED_PITCHES);
  });
});

test("moveNote rejects overlap on the same pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 }),
    createNote({ id: "n2", pitch: "C4", startStep: 6, length: 2 })
  ];

  assert.throws(() => {
    moveNote(notes, "n1", 5, STEP_COUNT, ALLOWED_PITCHES);
  });
});

test("changeNotePitch changes pitch when target pitch is free", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 2 }),
    createNote({ id: "n2", pitch: "E4", startStep: 6, length: 2 })
  ];

  const next = changeNotePitch(
    notes,
    "n1",
    "G4",
    STEP_COUNT,
    ALLOWED_PITCHES
  );

  const updated = next.find((note) => note.id === "n1");
  assert.equal(updated.pitch, "G4");
});

test("changeNotePitch rejects overlap on the destination pitch", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 }),
    createNote({ id: "n2", pitch: "E4", startStep: 3, length: 2 })
  ];

  assert.throws(() => {
    changeNotePitch(notes, "n1", "E4", STEP_COUNT, ALLOWED_PITCHES);
  });
});
test("addNote allows overlap on different pitches", () => {
  const notes = [
    createNote({ id: "n1", pitch: "C4", startStep: 2, length: 3 })
  ];

  const next = addNote(
    notes,
    createNote({ id: "n2", pitch: "E4", startStep: 3, length: 2 }),
    STEP_COUNT,
    ALLOWED_PITCHES
  );

  assert.equal(next.length, 2);
});