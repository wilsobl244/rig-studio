# Rig Studio 0.6.0 • Windows x64

## Start here

Save your current work to a separate project folder. Exit Live and close the old app before starting the new portable executable. Use Natural and run Guided calibration with your face level. If you previously inverted Head up/down to compensate for the bug, clear that override in Parameter mapping. Existing mapping choices are preserved. Save the project to keep calibration and Live changes.

## Changes

- Corrected the sign of vertical pitch and gaze against the generated rig, which moves features upward for positive Y. Adjusted horizontal eye motion, tilt and body follow. The preview and tracking mirror controls now work independently. Direction, eyes & body contains axis gains and inversions, blink and brow tuning, follow delay and neck tilt.
- Replaced the earlier maximum of two amplified measurements with a weighted combination of jaw opening and aspect-corrected inner-lip separation. The default curve has a small noise threshold and nearly linear response. Mouth movement has its own gain, amplitude, smoothing and presets. Calibrated profiles use robust resting, slight, speaking, wide, smile and return-to-rest samples. Hybrid mode attenuates microphone opening when lips meet and scales vowel motion with visible opening. No audio or camera recordings are needed.
- Live previews a constrained repair of folded mouth keys on a copy. The editor can commit individual repairs with undo. Auto Rig applies correction to generated mouth bindings. Four existing teeth and tongue visibility choices and the two hidden skin covers were left as authored. The current rig's tongue and teeth use its interior clipping mask.
- Added face, bust, half, full and stream framing, fullscreen, centering, wheel zoom and drag. Preview framing stays separate unless Sync OBS is enabled. Added settings search, sliders, raw and final channel readings, parameter sweeps, freeze, camera sizing and camera-only landmarks.
- Six spring presets, bounded displacement, capped integration steps and a prompt for overlapping preset outputs. Clothing and accessories require matching rig channels.
- Face inference runs in a worker when supported. Capture uses video frame callbacks, a single in-flight frame and a fallback detector. The renderer reuses per-mesh geometry buffers. The app now remembers a private localhost URL in the local profile, with port fallback and an explicit link replacement action. Closing output leaves expression shortcuts active until Live exits.
- This release includes the 0.5.1 recovery fix. The code and binaries were built separately from older releases. No user projects were written by the tests.

## Measured mouth response

The following numbers are deterministic, uncalibrated Natural preset values from the two saved rigs. Input is the normalized tracking signal, not a physical measurement of the user's jaw. Separation is the absolute difference between the mean vertical positions of the two lip meshes in document pixels. It includes the artwork's lip thickness. It does not measure visible empty space.

| Input | Output | Raccoon lip separation | Hiyori lip separation |
|---:|---:|---:|---:|
| 0% | 0% | 3.44 | 7.44 |
| 2% | 1.41% | 4.00 | 8.30 |
| 5% | 4.43% | 5.20 | 10.13 |
| 10% | 9.46% | 7.20 | 13.20 |
| 15% | 14.49% | 9.20 | 16.26 |
| 25% | 24.55% | 13.20 | 22.39 |
| 40% | 39.64% | 19.22 | 31.58 |
| 50% | 49.70% | 23.26 | 37.71 |
| 75% | 74.85% | 31.45 | 49.79 |
| 90% | 89.94% | 36.36 | 57.02 |
| 100% | 100% | 39.63 | 61.84 |

The earlier Hiyori lower-lip key at 1 had one inverted triangle. The preview removed the warning. Neither rig had an inverted lip triangle at any of the 11 sampled values after repair. The current raccoon rig did not have that particular warning before repair. See rig-check.log for raw results.

## Verification

- npm test passed 43 of 43 tests. Tests cover synthetic direction matrices, mirroring, intentional inversion, blink versus gaze, speech transitions, calibration rejection, mouth curves, hybrid closure, spring limits, geometry repair, prior project formats, mesh editing, PSD and CLI behavior.
- Both npm run build and npm run dist completed. The packaged ASAR passed an isolated Electron test using generated audio and video. It exercised painting, undo and redo, Save As, face framing, freeze and resume, the worker, a hotkey, transparent and green corner pixels, the output window, stable URL after reopening, saved settings, PSD import, recent projects and forced renderer crash recovery with texture decoding.
- The initial synthetic video source intermittently disconnected. The repeatable test uses generated Y4M frames and a WAV tone. A packaged run measured 23 tracking FPS at a target of 24, with one inference sample of 4.6 ms. An earlier render-driven capture test reported 17 FPS. These are short runs, not a controlled latency comparison.
- CPU benchmark on the bundled sample, 150 frames per run. Warm runs of the previous build took 1.213, 1.283 and 1.215 ms per pose and mesh evaluation. Version 0.6 took 1.274, 1.205 and 1.290 ms. The median increased by 0.059 ms. The measurement excludes rendering, encoding and camera inference.
- Isolated OBS 31.0.4 loaded the browser source and received 20 frames in 54 polls. No stream or recording was started. See obs-test.log.
- In two default hardware checks the microphone exceeded its gate but the webcam returned no frames. Another Rig Studio session was running. The cause of the missing frames is unconfirmed. Physical tracking direction, accuracy and guided calibration remain unverified. The test saved only boolean results.
- No physical device hot-plug, multi-person identity continuity, low-light accuracy, human vowel scoring, prolonged 60 FPS or 4K load test, OBS Window Capture walkthrough or interactive 0.6 installer walkthrough was completed. Builds are unsigned. The detector tracks one face. It cannot guarantee identity during a handoff. Camera-derived lip closure is an approximation for M, B and P. The physics system has no collision solver. Individual rigs may still require manual clipping and keyform adjustments.

## Files and reproduction

Use Node 22 and npm install in the extracted source folder. Run npm start, npm test, npm run build or npm run dist. Releases go to dist/0.6.0. The smoke test uses a disposable profile and intentionally crashes its own renderer. Run npm run smoke for source or set STUDIO_TEST_ASAR=1 after a build. The optional hardware and OBS checks require a webcam, microphone or fresh portable OBS test copy respectively. Run node measure.mjs with a project folder argument to inspect mouth behavior without writing the rig. Run node benchmark.mjs for the CPU test.

Core changes are in web/motion.js, devices.js, tracker-worker.js, live.js, live-tools.js, repair.js, rig-core.js, rig-auto.js, renderer.js, app.js, style.css, index.html, desktop/stream.mjs and src/engine.mjs. The previous source snapshot is RigStudio-0.5.2-backup.zip beside the studio source. The previous executables remain in dist/0.5.2.
