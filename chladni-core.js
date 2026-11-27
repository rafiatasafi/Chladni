/**
 * chladni-core.js — pure, DOM-free logic shared by the app and the tests.
 *
 *   • note / cents math (with adjustable reference pitch)
 *   • chord naming
 *   • the plate model: note → (m, n) mode pair, and the displacement field
 *   • PitchTracker: smoothing + hysteresis so the display doesn't flicker
 *   • SessionStats: intonation statistics for practice feedback
 */

// ─── Notes ────────────────────────────────────────────────────────────────────

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Fractional MIDI number of a frequency (A4 = 69 at `refA` Hz). */
export function freqToMidi(freq, refA = 440) {
  return 12 * Math.log2(freq / refA) + 69;
}

export function midiToFreq(midi, refA = 440) {
  return refA * Math.pow(2, (midi - 69) / 12);
}

export function midiToName(midi) {
  return {
    name: NOTE_NAMES[((midi % 12) + 12) % 12],
    oct: Math.floor(midi / 12) - 1,
  };
}

/** Nearest equal-tempered note to `freq`, with signed cents error (float). */
export function nearestNote(freq, refA = 440) {
  const mf = freqToMidi(freq, refA);
  const midi = Math.round(mf);
  return { midi, ...midiToName(midi), cents: (mf - midi) * 100 };
}

/** Signed cents of `freq` relative to a specific target MIDI note. */
export function centsFrom(freq, targetMidi, refA = 440) {
  return (freqToMidi(freq, refA) - targetMidi) * 100;
}

// ─── Chords ───────────────────────────────────────────────────────────────────

const CHORD_PATTERNS = {
  '0,4,7': 'maj', '0,3,7': 'min', '0,3,6': 'dim', '0,4,8': 'aug',
  '0,5,7': 'sus4', '0,2,7': 'sus2',
  '0,4,7,11': 'maj7', '0,3,7,10': 'min7', '0,4,7,10': '7',
};

/**
 * Name a chord from its detected frequencies. Tries every note as the root,
 * so inversions and voicings where the lowest note isn't the root still work
 * (the old version always assumed the lowest pitch class was the root).
 */
export function identifyChord(freqs, refA = 440) {
  const classes = [...new Set(freqs.map(f => ((Math.round(freqToMidi(f, refA)) % 12) + 12) % 12))];
  if (classes.length < 3) return '';
  for (const root of classes) {
    const key = classes.map(c => (c - root + 12) % 12).sort((a, b) => a - b).join(',');
    if (CHORD_PATTERNS[key]) return NOTE_NAMES[root] + ' ' + CHORD_PATTERNS[key];
  }
  return '';
}

// ─── Instrument presets (frequency windows for the detectors) ────────────────

export const INSTRUMENTS = {
  general: { label: 'General',   min: 60,  max: 1400 },
  voice:   { label: 'Voice',     min: 80,  max: 1100 },
  guitar:  { label: 'Guitar',    min: 70,  max: 1400 },
  violin:  { label: 'Violin',    min: 190, max: 2100 },
  cello:   { label: 'Cello',     min: 60,  max: 700  },
  flute:   { label: 'Flute',     min: 250, max: 2200 },
};

// ─── Plate model ──────────────────────────────────────────────────────────────

/**
 * Chladni figures on a free square plate are well approximated by
 *
 *     Z(x, y) = cos(mπx)·cos(nπy) − cos(nπx)·cos(mπy)        x, y ∈ [0, 1]
 *
 * Sand is thrown off the moving regions and collects where Z = 0.
 * (The earlier sin·sin form is a clamped-edge membrane and only ever makes
 * rectangular grids; this form gives the familiar diagonal/curved figures.)
 *
 * m and n are real numbers here so the pattern can morph continuously.
 */
export function plateZ(x, y, m, n) {
  const PI = Math.PI;
  return Math.cos(m * PI * x) * Math.cos(n * PI * y)
       - Math.cos(n * PI * x) * Math.cos(m * PI * y);
}

/**
 * Ordered list of mode pairs (m < n), lowest f ∝ m²+n² first. Each semitone
 * from LOW_MIDI upward gets the next pair, so:
 *   • neighbouring notes look different,
 *   • higher notes are visibly denser,
 *   • the same note always gives the same figure.
 * It is an artistic, order-preserving mapping — not a literal plate simulation.
 */
const MAX_MODE = 11;
export const MODE_PAIRS = (() => {
  const pairs = [];
  for (let m = 0; m <= MAX_MODE; m++)
    for (let n = m + 1; n <= MAX_MODE; n++) pairs.push([m, n]);
  pairs.sort((a, b) => (a[0] ** 2 + a[1] ** 2) - (b[0] ** 2 + b[1] ** 2) || a[0] - b[0]);
  return pairs.filter(([m, n]) => !(m === 0 && n === 1)); // (0,1) is a trivial single line
})();

export const LOW_MIDI = 36; // C2

export function modeForMidi(midi) {
  const i = Math.max(0, Math.min(MODE_PAIRS.length - 1, midi - LOW_MIDI));
  return MODE_PAIRS[i];
}

/** Deterministic PRNG (mulberry32). */
export function makePRNG(seed) {
  let s = seed >>> 0;
  return () => {
    s += 0x6D2B79F5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How the plate figure responds to tuning error: sharp → every mode number
 * scales up (denser figure), flat → scales down (sparser). In tune → exactly
 * the target figure. `cents` is clamped to ±50 for display.
 */
export const DETUNE_GAIN = 0.12;
export function detuneScale(cents) {
  return 1 + DETUNE_GAIN * Math.max(-50, Math.min(50, cents)) / 50;
}

// ─── Pitch tracking ───────────────────────────────────────────────────────────

export const IN_TUNE_CENTS = 10;

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
}

/**
 * Turns the raw stream of YIN frequencies (noisy, sometimes null) into a
 * steady reading:
 *   • median filter over the last `window` frames kills single-frame octave
 *     jumps and glitches,
 *   • note hysteresis keeps the displayed note from flickering when you sit
 *     near a semitone boundary,
 *   • a short hold bridges brief dropouts, then the reading clears.
 *
 * `targetMidi` (optional) pins the target to a chosen note instead of the
 * nearest one, so you can practise a specific pitch.
 */
export class PitchTracker {
  constructor({ window = 5, holdMs = 450, refA = 440 } = {}) {
    this.window = window;
    this.holdMs = holdMs;
    this.refA = refA;
    this.targetMidi = null; // null = auto (nearest note)
    this.reset();
  }

  reset() {
    this.history = [];
    this.lastValid = -Infinity;
    this.current = null;
    this._note = null;
  }

  /** Feed one detector frame. Returns the current reading or null. */
  update(freq, now) {
    if (freq) {
      this.history.push(freqToMidi(freq, this.refA));
      if (this.history.length > this.window) this.history.shift();
      this.lastValid = now;
    } else if (now - this.lastValid > this.holdMs) {
      this.reset();
      return null;
    }
    if (this.history.length === 0) return null;

    const mf = median(this.history);
    if (this._note === null || Math.abs(mf - this._note) > 0.65) this._note = Math.round(mf);
    const target = this.targetMidi ?? this._note;
    const cents = (mf - target) * 100;
    const freqOut = midiToFreq(mf, this.refA);
    this.current = { freq: freqOut, midiFloat: mf, targetMidi: target, cents, ...midiToName(target) };
    return this.current;
  }
}

// ─── Session statistics ───────────────────────────────────────────────────────

export class SessionStats {
  constructor({ traceMs = 10000 } = {}) {
    this.traceMs = traceMs;
    this.reset();
  }

  reset() {
    this.activeMs = 0;
    this.inTuneMs = 0;
    this.absCentsMs = 0; // Σ |cents| · dt
    this.trace = [];     // {t, cents}
    this._last = null;
  }

  /** Record a reading (or null for silence) at time `now` (ms). */
  add(reading, now) {
    if (!reading) { this._last = null; return; }
    const dt = this._last === null ? 0 : Math.min(now - this._last, 100);
    this._last = now;
    const c = Math.abs(reading.cents);
    this.activeMs += dt;
    this.absCentsMs += c * dt;
    if (c <= IN_TUNE_CENTS) this.inTuneMs += dt;
    this.trace.push({ t: now, cents: reading.cents });
    while (this.trace.length && now - this.trace[0].t > this.traceMs) this.trace.shift();
  }

  summary() {
    return {
      activeSec: this.activeMs / 1000,
      inTunePct: this.activeMs ? (100 * this.inTuneMs) / this.activeMs : 0,
      avgAbsCents: this.activeMs ? this.absCentsMs / this.activeMs : 0,
    };
  }
}
