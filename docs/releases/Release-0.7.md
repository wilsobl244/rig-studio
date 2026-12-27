# Rig Studio 0.7.0 • Windows x64

Unsigned build. No code-signing certificate is configured.

## Files

- `dist/0.7.0/Rig Studio Setup 0.7.0.exe` is the installer. It adds a Start menu shortcut, and a desktop shortcut is optional.
- `dist/0.7.0/Rig Studio Portable 0.7.0.exe` runs without installing.
- `dist/0.7.0/win-unpacked/` is the unpacked build.
- `dist/0.7.0/SHA256SUMS.txt` lists checksums.
- `dist/0.7.0/comparisons/` holds the before/after head turns and the facial pose contact sheets.
- `RigStudio-0.6.1-backup.zip` is the 0.6.1 source backup. The 0.6.1 executables remain in `dist/0.6.1`.
- `Guide.md` covers usage, calibration and rigging.

## What changed

### Head rotation (cause of the side-view distortion)
In 0.6.1, head X/Y was produced by per-feature keyform offsets on the head warp. Each feature moved by its own amount, so at larger angles the eyes, nose and mouth no longer shared one rotation. The result was a crooked centerline, stretched eyes and a detached mouth.

0.7.0 adds `web/anatomy.js`:
- Facial landmarks are estimated from the face layer, the head warp and the generated feature deformers. Landmarks you edit override the estimates.
- Every vertex under the generated head warp is projected through one shared ellipsoid cranial surface. Features with more depth, such as the nose and mouth, get more parallax.
- The far eye is compressed and the near eye keeps its proportions.
- A constraint pass keeps the eyes inside the face, the nose and mouth on the projected centerline, and the chin attached to the neck.
- Jaw opening moves the chin slightly during wide speech.
- Expression offsets are applied after the shared rotation, so they don't fight it.

Safeguards:
- The projection is applied only when the head warp carries *generated* X/Y bindings. Rigs with hand-authored head bindings keep their own mapping.
- "Use legacy head rig" restores the 0.6.1 behaviour.
- The default limit is ±30°. "Extended turns" allows ±45°.
- Optional artist-supplied left/right profile art crossfades in from 18°.

### Face Setup / Rig Test / Rig Doctor panel (`web/lab.js`)
- **Landmarks:** draggable landmark handles on the neutral pose, with mirror editing, reset, and fit face.
- **Sliders:** turn depth, eye travel, far-eye compression and jaw follow.
- **Rig Test:** looping test sequences with play, scrub, step and speed, plus a "compare original head" toggle on the same frame.
- **Mesh heatmap:** red for inverted triangles, amber for large area change.
- **Rig Doctor:** scans 18 poses for inverted, missing or unused parts, and previews lip repairs before applying them. Repairs can be undone.

### Tracking and classification
- Optional shoulder tracking uses the local MediaPipe Pose model (`web/pose.task`), with face-only fallback. It is off by default.
- The tracking worker and motion filtering have been reworked (see `devices.js`, `motion.js`, `tracker-worker.js`).
- Auto Rig distinguishes hair from charms and recognises Japanese layer names.
- The "Preserve speech" expression option keeps lip-sync active under an expression.

## Testing (run 2026-12-21)

**Automated tests:** `npm test` passed 50 of 50. The new `tests/anatomy.test.mjs` covers:
- neutral preservation and survival of authored bindings;
- eye spacing and mouth alignment across the head sweep;
- finite, correctly oriented triangles;
- the default rotation limit and the profile crossfade;
- the hair, charm and Japanese classification;
- Preserve speech with a chained spring.

**In-app smoke test:** `npm run smoke` launched the real Electron app with a disposable profile. It covered:
- Rig Test playback and the scan (18 poses, 0 layers with flipped triangles; the 0.6.1-era run had 2);
- weight painting, undo/redo and Save As;
- MediaPipe with synthetic camera and microphone (22 tracking FPS, 4.2 ms inference);
- a hotkey;
- the transparent and green output and the stream output window;
- PSD import and recent projects;
- autosave recovery after a deliberate renderer crash, with textures decoded and no checkerboard.

The test reported 0 errors.

**Packaged-app smoke test:** the same test against the packaged `app.asar` (`STUDIO_TEST_ASAR=1`) passed with 0 errors.

**Visual inspection:**
- Rendered head X at −45, −30, −15, 0, 15, 30 and 45, together with head Y ±25, head Z ±15/20, blink, open mouth, smile and gaze.
- The renders used the bundled raccoon and a disposable copy of your avatar (`.review`).
- Across the sweep:
  - Eyes stay on the face.
  - The far eye narrows.
  - The nose and mouth stay on the centerline.
  - The chin stays connected to the neck.
  - The ears stay on the skull.
- Remaining visual issue: at +30° to +45°, a far-side hair lock overlaps the far cheek.

## Performance

These figures are CPU pose and mesh evaluation only, for the bundled sample over 150 frames (`node benchmark.mjs`):
- 0.6.0: about 1.2–1.3 ms per frame.
- 0.7.0: 1.49–1.73 ms per frame across four runs.

The anatomical projection adds about 0.3–0.4 ms per frame, which is well within a 16.7 ms (60 FPS) frame. GPU rendering, sustained 60 FPS and 4K, and long streaming sessions were not measured.

## Not implemented or not verified

**Not implemented:**
- Elbow and wrist body tracking. Only shoulders are tracked.
- Physics collision. Springs are bounded but there is no collision solver.
- A general-purpose deformation constraint editor (distance and angle limits per object). Constraints exist only inside the head projection and the lip repair.
- Separate workspace tabs (Artwork, Rigging, Mesh, …). The editor still uses one layout with collapsible panels.
- Some expression presets from the request: smug, confused, squint, sparkling eyes, embarrassed.
- Per-expression thumbnails.
- One-click diagnostic export from Rig Doctor. The report text can be copied.

**Not verified:**
- Physical webcam tracking accuracy, glasses, low light, and camera reconnect on real hardware.
- The interactive installer walkthrough. The installer was built but not clicked through this round.
- Code signing. The installer and executables are unsigned.

**Unchanged by this build:** `Rig Studio\Rig Studio.exe` in the parent folder still runs the original 0.4 build. Use the 0.7.0 installer or portable executable above.
