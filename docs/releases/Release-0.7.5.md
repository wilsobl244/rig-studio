# Rig Studio 0.7.5: smooth OBS output

## Fixed: OBS Browser Source was laggy (about 5 FPS)
Cause, measured on this PC:
- Every output frame was read back from the graphics card (about 110 ms per frame) and then compressed as a WebP image (about 170 ms at 1280×720).
- The OBS page then polled for frames one at a time.
- The result was 4–6 FPS in OBS, whatever frame rate was set.
- When OBS or another window covered Rig Studio, Windows "occlusion" throttling slowed it further, down to 0–1 FPS.

Changes:
- **The OBS page now draws the avatar itself** with Rig Studio's own WebGL renderer.
  - Rig Studio sends the meshes and textures once, then only the deformed vertex positions each frame (about 50 KB for the sample).
  - Nothing is read back from the GPU or encoded as an image. Sending a frame costs about 0.35 ms.
  - Frames arrive over a single local connection. If OBS falls behind, old frames are skipped instead of queued, so the delay never builds up.
- **Covered windows keep rendering.** Windows' native occlusion throttling is turned off for Rig Studio.
- **Hidden or minimised windows keep rendering.** While output is on, the main process keeps the editor drawing, because Chromium otherwise limits a hidden window to 1 frame per second.
- The editor no longer renders a second, output-sized copy of each frame, so Live uses less GPU time.

Measured (sample character, 1280×720, output set to 30 FPS):

| | 0.7.4 | 0.7.5 |
|---|---|---|
| OBS frames per second | 4.3–5.7 | 28–30 |
| OBS frames per second, Rig Studio covered | 0–1 | 28–30 |
| Cost per output frame in the editor | ~110 ms | ~0.35 ms |

Two other switches were tried and rejected, because they dropped the editor to about 1 FPS: `disable-renderer-backgrounding` and `disable-background-timer-throttling`.

**Upgrading OBS:** the OBS URL is unchanged. If OBS still shows the old page, right-click the Browser source → **Refresh**.

## Tests
- `npm test`: 58 of 58 pass.
- Real-app test on the packaged build: errors 0. It now also checks that the OBS output reaches at least 20 FPS (it measured 29.5).
- `node launch.cjs obs-bench.mjs` measures output speed. It writes `obs-bench.log`.
- Test harness changes:
  - The test window now ignores the real mouse.
  - Quick Rig and Auto-key steps wait for the UI to update instead of using fixed pauses.
  - The hair-settle check accepts a residual under 1% of the initial motion. The window now animates in real time even when covered, so the spring's faint tail is visible.

## Known issue (test harness only)
When the test window appears on a high-DPI screen, the Auto-key test step sometimes fails. "Fit sel." leaves the view at 4000%, so the simulated drag misses the mesh. This was seen only in automated runs, and a screenshot is saved as `autokey-fail.png`. Not yet investigated in normal use.

The build is unsigned. A backup of the 0.7.4 source is in `RigStudio-0.7.4-source-backup.zip`.
