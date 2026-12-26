/**
 * Music theory helpers for note parsing and frequency calculation.
 *
 * This module supports both:
 * - Node tests through module.exports
 * - browser usage through window.MusicTools
 */

/**
 * Converts a note name like "A4" or "C#5" to its MIDI note number.
 *
 * MIDI convention:
 * - A4 = 69
 * - C4 = 60
 *
 * @param {string} note - Note name in scientific pitch notation.
 * @returns {number} MIDI note number.
 * @throws {Error} If the note format is invalid.
 */
function noteNameToMidi(note) {
  const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(note.trim());

  if (!match) {
    throw new Error(`Invalid note: ${note}`);
  }

  const [, rawLetter, accidental, rawOctave] = match;
  const letter = rawLetter.toUpperCase();
  const octave = Number(rawOctave);

  const baseSemitones = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11
  };

  let semitone = baseSemitones[letter];

  if (accidental === "#") semitone += 1;
  if (accidental === "b") semitone -= 1;

  return (octave + 1) * 12 + semitone;
}

/**
 * Converts a MIDI note number to frequency in Hz using equal temperament.
 *
 * @param {number} midi - MIDI note number.
 * @returns {number} Frequency in Hz.
 */
function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Converts a note name directly to frequency in Hz.
 *
 * @param {string} note - Note name like "C4" or "A4".
 * @returns {number} Frequency in Hz.
 */
function noteNameToFrequency(note) {
  return midiToFrequency(noteNameToMidi(note));
}

const MusicTools = {
  noteNameToMidi,
  midiToFrequency,
  noteNameToFrequency
};

if (typeof window !== "undefined") {
  window.MusicTools = MusicTools;
}

if (typeof module !== "undefined") {
  module.exports = MusicTools;
}