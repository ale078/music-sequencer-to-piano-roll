const test = require("node:test");
const assert = require("node:assert/strict");

const {
  noteNameToMidi,
  midiToFrequency,
  noteNameToFrequency
} = require("../src/server/public/music.js");

test("A4 maps to MIDI 69", () => {
  assert.equal(noteNameToMidi("A4"), 69);
});

test("A4 is 440 Hz", () => {
  assert.ok(Math.abs(noteNameToFrequency("A4") - 440) < 0.0001);
});

test("A5 is 880 Hz", () => {
  assert.ok(Math.abs(noteNameToFrequency("A5") - 880) < 0.0001);
});

test("A3 is 220 Hz", () => {
  assert.ok(Math.abs(noteNameToFrequency("A3") - 220) < 0.0001);
});

test("C4 is approximately 261.63 Hz", () => {
  assert.ok(Math.abs(noteNameToFrequency("C4") - 261.625565) < 0.01);
});

test("MIDI 69 is 440 Hz", () => {
  assert.ok(Math.abs(midiToFrequency(69) - 440) < 0.0001);
});

test("invalid note throws", () => {
  assert.throws(() => noteNameToMidi("H2"));
});