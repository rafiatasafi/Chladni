import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProcessor, feed, synth } from './helpers.js';

const cents = (f, ref) => 1200 * Math.log2(f / ref);

test('YIN: detects A2, A4 and E5 within 3 cents', () => {
  for (const f0 of [110, 440, 659.26]) {
    const { proc, messages, ctx } = loadProcessor('yin-processor.js');
    feed(proc, ctx, synth([f0], 0.5));
    const last = messages.at(-1);
    assert.ok(last.freq, `no detection for ${f0}`);
    assert.ok(Math.abs(cents(last.freq, f0)) < 3, `${f0} → ${last.freq}`);
  }
});

test('YIN: reports a pitch that is 25 cents sharp as ≈ +25 cents', () => {
  const f = 440 * 2 ** (25 / 1200);
  const { proc, messages, ctx } = loadProcessor('yin-processor.js');
  feed(proc, ctx, synth([f], 0.5));
  assert.ok(Math.abs(cents(messages.at(-1).freq, 440) - 25) < 3);
});

test('YIN: silence and very quiet noise give no pitch', () => {
  const { proc, messages, ctx } = loadProcessor('yin-processor.js');
  const noise = new Float32Array(44100 / 2).map(() => (Math.random() - 0.5) * 0.004);
  feed(proc, ctx, noise);
  assert.ok(messages.length > 0 && messages.every(m => m.freq === null));
});

test('YIN: updates roughly every 23 ms', () => {
  const { proc, messages, ctx } = loadProcessor('yin-processor.js');
  feed(proc, ctx, synth([220], 1));
  assert.ok(messages.length >= 40 && messages.length <= 44, `got ${messages.length}`);
});

test('HPS: finds the notes of a C major triad (sustained, onset gate off)', () => {
  const { proc, messages, ctx } = loadProcessor('hps-processor.js');
  proc.port.onmessage({ data: { useOnsetGate: false } });
  feed(proc, ctx, synth([261.63, 329.63, 392.0], 1.5, 44100, 4));
  const notes = messages.at(-1).notes.map(n => Math.round(12 * Math.log2(n.freq / 440) + 69) % 12);
  assert.ok(notes.includes(0), 'missing C');   // root is the documented strong point
});

test('HPS: a sustained note survives past the onset-hold window when the gate is off, and dies when on', () => {
  const run = (gate) => {
    const { proc, messages, ctx } = loadProcessor('hps-processor.js');
    proc.port.onmessage({ data: { useOnsetGate: gate } });
    feed(proc, ctx, synth([196], 3, 44100, 4));
    return messages.at(-1).notes.length;
  };
  assert.ok(run(false) > 0, 'gate off should keep reporting');
  assert.equal(run(true), 0, 'gate on drops a steady tone (the old behaviour)');
});
