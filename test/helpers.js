// Loads an AudioWorklet processor file into a stubbed AudioWorkletGlobalScope
// so the real worklet code can be unit-tested under Node.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export function loadProcessor(file, sampleRate = 44100) {
  const messages = [];
  let Registered = null;
  const ctx = {
    sampleRate, currentTime: 0, Math, Float32Array, Map, Set, Infinity, parseFloat,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => messages.push(m), onmessage: null }; } },
    registerProcessor: (_name, cls) => { Registered = cls; },
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8'), ctx);
  return { proc: new Registered({}), messages, ctx };
}

/** Push `samples` through the processor in 128-sample render quanta. */
export function feed(proc, ctx, samples) {
  for (let i = 0; i + 128 <= samples.length; i += 128) {
    ctx.currentTime = i / ctx.sampleRate;
    proc.process([[samples.subarray(i, i + 128)]]);
  }
}

export function synth(freqs, seconds, sampleRate = 44100, harmonics = 5) {
  const n = Math.floor(seconds * sampleRate), out = new Float32Array(n);
  for (const f of freqs) for (let h = 1; h <= harmonics; h++)
    for (let i = 0; i < n; i++) out[i] += (0.2 / h) * Math.sin(2 * Math.PI * f * h * i / sampleRate);
  return out;
}
