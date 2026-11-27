import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nearestNote, midiToFreq, identifyChord, MODE_PAIRS, modeForMidi, plateZ,
  detuneScale, PitchTracker, SessionStats,
} from '../chladni-core.js';

test('A4 is 440 Hz, 0 cents, and respects a different reference', () => {
  const a = nearestNote(440);
  assert.equal(a.name, 'A'); assert.equal(a.oct, 4); assert.ok(Math.abs(a.cents) < 1e-9);
  const b = nearestNote(415, 415);
  assert.equal(b.name, 'A'); assert.ok(Math.abs(b.cents) < 1e-9);
  assert.ok(Math.abs(midiToFreq(60) - 261.6256) < 1e-3);
});

test('cents are signed: sharp positive, flat negative', () => {
  assert.ok(nearestNote(440 * 2 ** (20 / 1200)).cents > 19);
  assert.ok(nearestNote(440 * 2 ** (-20 / 1200)).cents < -19);
});

test('chord naming handles root position and inversions', () => {
  const f = (m) => midiToFreq(m);
  assert.equal(identifyChord([f(60), f(64), f(67)]), 'C maj');
  assert.equal(identifyChord([f(64), f(67), f(72)]), 'C maj');   // first inversion
  assert.equal(identifyChord([f(57), f(60), f(64)]), 'A min');
  assert.equal(identifyChord([f(60), f(67)]), '');               // power chord: too few classes
});

test('every semitone in range gets a distinct mode pair, getting denser upward', () => {
  const seen = new Set(); let prev = -1;
  for (let midi = 36; midi < 36 + MODE_PAIRS.length; midi++) {
    const [m, n] = modeForMidi(midi);
    assert.ok(!seen.has(m + ',' + n)); seen.add(m + ',' + n);
    const e = m * m + n * n; assert.ok(e >= prev); prev = e;
  }
});

test('plate field is symmetric under swapping x/y (anti-symmetric) and non-trivial', () => {
  const z1 = plateZ(0.3, 0.7, 2, 5), z2 = plateZ(0.7, 0.3, 2, 5);
  assert.ok(Math.abs(z1 + z2) < 1e-12);
  assert.ok(Math.abs(plateZ(0.1, 0.2, 2, 5)) > 1e-3);
});

test('detune scale: 1 in tune, >1 sharp, <1 flat, clamped', () => {
  assert.equal(detuneScale(0), 1);
  assert.ok(detuneScale(30) > 1 && detuneScale(-30) < 1);
  assert.equal(detuneScale(500), detuneScale(50));
});

test('tracker: median kills a one-frame octave glitch', () => {
  const t = new PitchTracker();
  let r;
  [440, 440, 880, 440, 440].forEach((f, i) => { r = t.update(f, i * 20); });
  assert.equal(r.name, 'A'); assert.equal(r.oct, 4);
});

test('tracker: hysteresis near a semitone boundary, then clears after hold', () => {
  const t = new PitchTracker({ window: 1 });
  t.update(440, 0);
  const f = (c) => 440 * 2 ** (c / 1200);
  assert.equal(t.update(f(55), 20).name, 'A');   // 55 cents sharp: still A
  assert.equal(t.update(f(80), 40).name, 'A#');  // past 65: switches
  assert.equal(t.update(null, 100) !== null, true);   // within hold
  assert.equal(t.update(null, 1000), null);           // expired
});

test('tracker: fixed target gives cents beyond ±50', () => {
  const t = new PitchTracker({ window: 1 });
  t.targetMidi = 69;
  assert.ok(Math.abs(t.update(440 * 2 ** (150 / 1200), 0).cents - 150) < 1e-6);
});

test('stats: in-tune percentage and average error', () => {
  const s = new SessionStats();
  for (let i = 0; i <= 10; i++) s.add({ cents: 0 }, i * 50);     // 500ms in tune
  for (let i = 11; i <= 20; i++) s.add({ cents: 30 }, i * 50);   // 500ms off by 30
  const r = s.summary();
  assert.ok(Math.abs(r.inTunePct - 50) < 1);
  assert.ok(Math.abs(r.avgAbsCents - 15) < 1);
});
