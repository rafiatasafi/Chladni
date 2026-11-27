# Chladni

**Play or sing into your microphone and watch a Chladni plate respond. As you come into tune, the figure sharpens and locks onto the note.**

Chladni is a free, in-browser intonation trainer for musicians. It is built for anyone who wants *visual* feedback on pitch, including people who find it hard to hear whether they're flat or sharp, and deaf or hard-of-hearing musicians. There is no backend, no account and no external audio library. Audio is analysed locally and never recorded or uploaded.

## Using it

```bash
npm start          # or: python3 -m http.server 8000
# open http://localhost:8000/
```

The microphone needs a secure context (`http://localhost` or `https://`); `file://` won't work.

| Control | What it does |
|---|---|
| **Single note** | Tuner mode (YIN). The plate shows your pitch against the nearest note. |
| **Chord** *(experimental)* | Polyphonic mode (HPS). Superimposes the plates of up to three detected notes. |
| **Instrument** | Narrows the detector's frequency window (voice, guitar, violin, cello, flute). |
| **A4 =** | Reference pitch, 410–480 Hz (baroque 415, orchestral 442, …). |
| **Target note** | Practise a specific pitch instead of the nearest one. |
| **This session** | % of time in tune (±10 ¢), average error, and a 10-second pitch trace. |

### How to read the plate

- **Faint grey figure**: where the sand *should* be for your target note.
- **Coloured figure**: where it is for the pitch you're producing. **Blue** is flat, **orange** is sharp, **green** is in tune. The verdict text says the same in words, so colour is never the only cue.
- **Sharp** → the figure gets denser. **Flat** → it gets sparser. **In tune** → the two figures coincide.
- Changing notes morphs the plate smoothly. With `prefers-reduced-motion` the morph is disabled.
- Space starts and stops listening.

## The plate model (honest version)

Chladni figures on a free square plate are approximated by

```
Z(x, y) = cos(mπx)·cos(nπy) − cos(nπx)·cos(mπy)
```

Sand collects where `Z = 0`. Each semitone from C2 upward is assigned the next mode pair `(m, n)`, ordered by `m² + n²`, so every note has its own figure, higher notes are denser, and the same note always draws the same figure. **This is an artistic, order-preserving mapping, not a physical simulation.** A real plate's resonances are not evenly spaced in semitones. When you're off pitch, `m` and `n` are scaled continuously by up to ±12% at ±50 ¢, which is what makes the figure respond to tuning error.

## Architecture

```
Microphone  (echoCancellation / noiseSuppression / autoGainControl OFF)
    │
    ├─► yin-processor.js  (AudioWorklet)   2048-sample window, 1024 hop (~23 ms)
    │      RMS gate → YIN → parabolic interpolation → {freq}
    │
    └─► hps-processor.js  (AudioWorklet)   4096-sample FFT, 50% overlap
           RMS gate → FFT → Harmonic Product Spectrum → peak persistence → {notes}
                    │
                    ▼
           main thread: chladni-core.js (PitchTracker, SessionStats, plate model)
                    → index.html (canvas, UI)
```

Both processors run on the audio thread, so canvas work can't glitch the audio.

| File | Purpose |
|---|---|
| `index.html` | The app |
| `chladni-core.js` | Pure logic: note and cents math, plate model, smoothing, stats |
| `yin-processor.js` | YIN pitch detection (worklet) |
| `hps-processor.js` | FFT + HPS chord detection (worklet) |
| `pitch-detector.js` | Main-thread YIN reference implementation (used by `demo.html`) |
| `benchmark.html` | Offline accuracy harness for chord detection (has its own copy of the HPS code) |
| `demo*.html` | Earlier development prototypes, kept for reference |
| `test/` | Unit tests that run the real worklet code on synthetic audio |

```bash
npm test
```

### Smoothing

Raw YIN output jumps around. `PitchTracker` applies a 5-frame median filter (removes one-frame octave errors), note hysteresis (the displayed note doesn't flicker near a semitone boundary), and a 450 ms hold across brief dropouts.

## Known limitations

- **Chord detection is experimental.** HPS at a 4096-sample FFT has about 10.8 Hz resolution, which is coarser than a semitone below roughly 180 Hz. On a 15-clip guitar benchmark it found the root every time but the full chord only 55% of the time. That is a small sample from one instrument, not a general accuracy claim. Latency from that benchmark excludes the ~140 ms peak-persistence delay.
- **Single-note mode assumes one voice.** Accompaniment or a second instrument will confuse it.
- **Chord mode no longer uses the onset gate.** The gate (spectral flux) suited plucked guitar but dropped sustained sources such as voice, strings and winds about 370 ms after the attack. It is now off in the app (still on by default in the worklet, because `benchmark.html` is calibrated against it), and only the RMS silence gate remains.
- Not yet tested across browsers or devices. Needs a microphone and a browser with AudioWorklet support.

## Roadmap

- [x] YIN single-note tuner (AudioWorklet)
- [x] HPS chord detection (AudioWorklet)
- [x] Plate responds to tuning error, with a target ghost figure and animated transitions
- [x] Reference pitch, instrument presets, target note, session stats
- [x] Unit tests on synthetic audio
- [ ] Better polyphonic separation (zero-padded FFT, chroma / template matching, or NMF)
- [ ] Benchmark on voice, violin, piano and flute
- [ ] Scale / interval exercises ("sing the next note of a major scale")
- [ ] Hosted page (GitHub Pages)
