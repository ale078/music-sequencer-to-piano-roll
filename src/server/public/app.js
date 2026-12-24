const noteInput = document.getElementById("noteInput");
const playButton = document.getElementById("playButton");
const statusEl = document.getElementById("status");

const AudioContextClass = window.AudioContext || window.webkitAudioContext;
const audioContext = new AudioContextClass();

const NOTE_FREQUENCIES = {
  C4: 261.63,
  "C#4": 277.18,
  D4: 293.66,
  "D#4": 311.13,
  E4: 329.63,
  F4: 349.23,
  "F#4": 369.99,
  G4: 392.0,
  "G#4": 415.3,
  A4: 440.0,
  "A#4": 466.16,
  B4: 493.88,
};

function setStatus(message, type = "") {
  statusEl.textContent = message;
  statusEl.className = "status";
  if (type) {
    statusEl.classList.add(type);
  }
}

function normalizeNote(raw) {
  return raw.trim().toUpperCase().replace("♯", "#");
}

function getFrequency(note) {
  return NOTE_FREQUENCIES[note];
}

async function ensureAudioReady() {
  if (audioContext.state === "suspended") {
    await audioContext.resume();
  }
}

async function playNote(noteName) {
  const frequency = getFrequency(noteName);

  if (!frequency) {
    setStatus(`Unsupported note: ${noteName}`, "error");
    return;
  }

  await ensureAudioReady();

  const now = audioContext.currentTime;
  const duration = 0.6;

  const oscillator = audioContext.createOscillator();
  const gainNode = audioContext.createGain();

  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, now);

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.exponentialRampToValueAtTime(0.5, now + 0.02);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  oscillator.connect(gainNode);
  gainNode.connect(audioContext.destination);

  oscillator.start(now);
  oscillator.stop(now + duration);

  setStatus(`Playing ${noteName} (${frequency.toFixed(2)} Hz)`, "success");
}

playButton.addEventListener("click", async () => {
  const normalized = normalizeNote(noteInput.value);

  if (!normalized) {
    setStatus("Please enter a note.", "error");
    return;
  }

  try {
    await playNote(normalized);
  } catch (error) {
    console.error(error);
    setStatus("Failed to play note.", "error");
  }
});

noteInput.addEventListener("keydown", async (event) => {
  if (event.key === "Enter") {
    playButton.click();
  }
});