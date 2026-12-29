const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createEmptyPattern,
  toggleCell,
  getActiveRowIndicesForStep,
  getNextStep,
  getStepDurationMs
} = require("../src/server/public/sequencer-core.js");

test("createEmptyPattern creates correct dimensions", () => {
  const pattern = createEmptyPattern(3, 4);
  assert.equal(pattern.length, 3);
  assert.equal(pattern[0].length, 4);
  assert.equal(pattern[2][3], false);
});

test("toggleCell flips a cell on", () => {
  const pattern = createEmptyPattern(2, 2);
  const next = toggleCell(pattern, 1, 0);
  assert.equal(next[1][0], true);
  assert.equal(pattern[1][0], false);
});

test("toggleCell flips a cell off", () => {
  const pattern = createEmptyPattern(2, 2);
  const once = toggleCell(pattern, 0, 1);
  const twice = toggleCell(once, 0, 1);
  assert.equal(twice[0][1], false);
});

test("getActiveRowIndicesForStep returns active rows", () => {
  let pattern = createEmptyPattern(3, 4);
  pattern = toggleCell(pattern, 0, 2);
  pattern = toggleCell(pattern, 2, 2);

  assert.deepEqual(getActiveRowIndicesForStep(pattern, 2), [0, 2]);
});

test("getNextStep wraps around", () => {
  assert.equal(getNextStep(0, 16), 1);
  assert.equal(getNextStep(15, 16), 0);
});

test("getStepDurationMs returns expected value for 120 bpm", () => {
  assert.equal(getStepDurationMs(120, 2), 250);
});