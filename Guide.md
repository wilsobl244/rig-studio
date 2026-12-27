# Rig Studio 0.8.9 for Windows x64

## Turning and rigging

Save a copy before editing a rig. Existing generated head warps use the new projection automatically. Start with ±30°. Open Face Setup above Hierarchy and choose Fit face. Turn on Edit landmarks, drag the points on the neutral face and enable Mirror for paired edits. Undo reverses a change. Reset points restores inferred anchors. Turn depth controls parallax, Eye travel moves both eyes and Far eye compression adjusts foreshortening. Jaw follow adds chin motion during wide speech. Use legacy head rig restores the old mapping. Custom rigs without a generated head warp keep their authored mapping.

Extended turns changes the Head turn parameter range to ±45°. Inspect extremes before streaming. Optional profile artwork crossfades a single front layer with aligned left and right alternatives starting at 18°. Provide your own registered layers with matching pivots and opacity. Leave these selectors empty for the standard projected rig.

Choose Rig Test to play, scrub or step through a loop. The first frame of the blink sequence begins with open eyes. Switch Compare original head on and off on the same frame. Red marks inverted faces and amber shows large area changes, including intentional eyelid closure. Stop playback and turn off landmark editing before editing meshes. Rig Doctor scans 18 poses, reports missing or unused parts and previews lip repairs. Inspect the preview before applying. Undo is available.

## Live calibration

Face the camera with relaxed open eyes and closed lips and select Calibrate. Check small and wide mouth openings with the speech calibration controls. Start near 1 for opening boost. Check pitch and mirror independently. With both shoulders in frame, enable Track shoulders and restart the camera. The local worker samples shoulders up to nine times per second. Face-only fallback works when the model or shoulders are unavailable. Recalibrate after the status shows Face + shoulders. The setting is optional and off by default. Spring stages add delayed movement to a group. Start at one and reduce gain if parts overshoot. Enable Preserve speech on expressions that should leave mouth and vowel inputs active.


## Your first avatar

1. Launch Rig Studio. Use Sample to explore the raccoon or choose Import PSD to create a project from layered artwork. Use separate layers for moving parts, including eyes, lips, bangs and alternate art.
2. Choose Auto Rig and review the proposed parts. Test each slider. A parameter only changes artwork if the rig has a corresponding binding.
3. Click Save as and choose a parent folder. Keep model.json and textures together. For older projects, save a copy before upgrading the rig.
4. Click Live in the top bar. Idle motion starts immediately. Exit Live returns to the pose you were editing, releases media devices and closes stream output. Save to keep your Live settings.

## Camera and microphone

Choose the camera under Face tracking and click Start. Face forward with open eyes and relaxed lips, then click Calibrate. Preview toggles camera visibility. Adjust sensitivity and smoothing. Restart tracking after changing the detection threshold. The status reports whether the face passed the configured threshold. If tracking drops out, the avatar eases into idle.

Under Parameter mapping, expand a rig parameter to choose its source. Head, eye, brow and mouth IDs map automatically. Map jaw, smile, cheekPuff or custom channels to appropriate keyed parameters. A dead zone filters small signals. Invert changes direction. Disable an unwanted source with Disabled.

For sound, open Microphone & lip-sync, choose a device and click Start. Select Microphone for audio alone, Camera for visual mouth movement, or Hybrid for mixed mouth opening and audio vowels. Set the gate just above room noise and raise sensitivity until speech moves the meter. Automatic gain changes on restart. Vowels are approximate spectral estimates. Camera and microphone processing stays on this PC.

## OBS

1. In Stream output choose dimensions and frame rate. Start with 1280 × 720 at 30 FPS. Use Transparent or a solid color. If using a background image, remember it becomes part of the saved project.
2. Click Copy OBS URL. In OBS add a Browser source and paste the URL. Match its dimensions to the output. Only the composited avatar frame is served. Add microphone audio separately in OBS.
3. Keep Live open. Use Open / resize window or Copy OBS URL to start serving each session. The local URL persists when its port is available. If another application occupies it, copy the new URL. Replace OBS URL revokes the old link. Keep the URL private because local programs with the URL can view the stream.
4. Alternatively choose Open / resize window and use Window Capture. Drag the borderless output to position it. Use green with a Chroma Key filter if capture transparency fails. Apply window size or Always on top changes by clicking Open / resize window again. Close with Alt+F4 while the output is focused.

## Motion, expressions and weights

Adjust breathing, blink interval, sway and randomness under Idle motion. In Spring physics, add a preset and edit its name, input and comma-separated output IDs. Example outputs include hairSway and earL,earR. Start with low inertia and increase damping to reduce bounce. Use Reset springs to settle everything.

Expand Expressions and choose a pose. Edit its values and layer opacity to reveal alternate art. Higher priority applies later. Choose Toggle, Timed or Hold. Escape clears poses. Single keys work inside the app. Register Ctrl+Alt keys enables global letter or number combinations for toggle and timed poses. Re-register after editing keys. Global registrations last for this session. Exit Live clears registrations.

Select a layer and enter Mesh. Open Skin weights and select a secondary deformer. Paint over vertices to increase influence, erase to restore the parent share or smooth over connected triangles. Red indicates strong influence. Use Auto blend for a distance-based starting point. Mirror reflects around the layer center. Lock preserves an influence. Close the panel to select vertices, reopen and use Set selected to apply the numeric value. Paste only onto matching topology. Ctrl+Z and Ctrl+Y undo and redo edits. Remeshing replaces the mesh and its weights.

## Files and recovery

Project & recovery lists recent projects and controls autosave frequency. Restore missing PNGs copies absent numbered files from a textures folder. Save other changes first. After a crash, reopen the same project and accept recovery, then save. The latest autosave is offered automatically. Three older snapshots use autosave.json.1 through .3 in the app data folder. Normal project saves retain model.json.bak and up to ten files in backups.

## Development

Use Node.js 22 and npm in the studio directory. Run npm install, then npm start. npm test runs the engine tests. npm run smoke launches a disposable project with simulated camera and microphone input and deliberately crashes its test renderer. npm run build creates dist/0.8.9/win-unpacked. npm run dist creates the unsigned setup and portable executables. The installer includes a Start menu shortcut and optional desktop shortcut. Code signing requires a separate certificate.

The bundled MediaPipe Tasks Vision runtime has license and notice files in web. The tracking model is the Google MediaPipe Face Landmarker float16 version 1. The CLI usage in README.md still applies.

## 0.6 tracking setup

1. Start the camera. Face forward, close your lips gently and click Calibrate. Tilt down and up. Positive pitch and gaze values point upward. Direction, eyes & body has separate axis switches. If you previously enabled Invert in Parameter mapping as a workaround, clear that old override before adding another one. Mirror preview changes the camera image only.
2. Under Mouth movement choose Natural. In Guided calibration click each step when ready. Hold your resting face, open slightly, speak normally, open comfortably wide, smile and return to neutral. Use steady lighting and at least 12 tracking FPS. Retry if the measured range is unclear. Save your project or name and save a local profile. Profiles hold numbers only.
3. The default mouth curve is nearly linear. For softer speech lower Maximum movement. If tiny openings are missed, lower Closed lip threshold slightly. Small movement gain changes the middle of the curve. The Custom button focuses the first editable control. Raw, calibrated, final and microphone values appear below. A parameter-specific smoothing setting takes precedence.
4. Click Face, Bust, Half, Full or Stream above the preview. Wheel zooms and dragging pans. Sync OBS is off initially. Turn it on to transfer framing to stream settings. Fullscreen affects the preview. Press Esc to return.
5. Open Tracking diagnostics for input, output, worker speed, inference time and sample age. Freeze holds the avatar pose while tracking continues. Select one parameter and sweep it over three seconds. The Landmarks button draws on the camera preview only.
6. When the rig contains folded mouth keyframes, Live previews a repaired copy by default. Compare with Preview lip repair. To apply it to a saved layer, exit Live, select the affected lip and choose Repair folded mouth keys. Confirm and inspect the result before saving a copy. Undo restores the original keys.
7. Clothing and accessory presets require matching keyed parameters. Set Outputs to the IDs used by your rig. Check for intersections at extreme poses. The springs do not simulate physical collisions.

## Manual rigging (0.7.4)

You can rig any part by hand, without Auto Rig.

**Tell Rig Studio what a layer is.** Right-click the layer in the Hierarchy (or on the canvas) and choose **Set part…**, for example *Face base* for the main face shape. The Inspector's **Rig part** dropdown does the same thing. Auto Rig keeps your choice.

**Quick Rig (guided).**
1. Click a part on the character, then **✎ Quick Rig** in the top bar (or right-click → *Quick Rig this part…*).
2. Choose what it should do. ★ marks suggested sliders, for example Blink for an eyelid. You can also make a new slider.
3. The guide jumps to each key in turn (for example "Blink = 1") and tells you what to do: *"Close the eye: drag the upper eyelid down…"*. Drag on the character; the soft Brush is already selected.
4. Click **▶ Test** to watch the motion, **Next ▶** for the next key, and **✓ Finish** at the end. Between keys, motion is smooth automatically.

**Auto-key.** With **Auto-key** ticked (next to Symmetry), move one or two sliders (for example Head turn to 20), then drag the mesh or warp lattice. A keyform is created at that slider value. Untick it to edit the rest mesh instead.

Every step can be undone with Ctrl+Z. The rest pose is never changed while you edit keys.

## Mouth shapes, tongue and hair groups (0.7.6)

**Getting the new rig onto an existing project:** open it, click **✦ Auto Rig** and choose **"Regenerate auto-generated bindings (keeps your manual edits)"**, then **Save**. Manual keyforms, meshes you edited and part assignments you made are kept.

**Mouth shapes:** open **Face Setup · Rig Test · Rig Doctor**. Under *Mouth shapes (hold)*, click **A, E, I, O, U, M/B/P, F/V, S, TH** or **Rest** to hold that shape. It is held on top of the head angle set by the sliders, so you can check each shape while the head is turned. **Stop** releases it. In the sequence menu, **Vowel cycle** blends A → E → I → O → U → M/B/P, and **Vowels + head turn** does the same while turning and blinking.

**New sliders:**
- Mouth corner L/R: an independent smirk on each side.
- Tongue out, left/right and up/down. The tongue stays inside the mouth, because most PSDs draw it under the lower-lip skin.
- Pupil size.
- One sway slider per hair group: front, sides, back and ahoge.

**Live springs:** each hair group gets its own spring:
- **Hair front:** stiff.
- **Hair sides:** medium.
- **Hair back:** heavier and slower.
- **Ahoge:** bouncy.

Older projects are upgraded the first time Live opens. Click **Save** to keep the upgrade.

**Layer names Auto Rig now understands:**
- **Hats:** hat, top hat, beret, beanie, helmet, crown, tiara, halo, horns. A hat follows the head, with its pivot where it meets the scalp.
- **Teeth:** top_/bottom_ incisor, molar, fang and canine go with the upper or lower jaw.
- **Mouth interior:** throat, mouth_back.
- **Eyelids:** lower_eyelid…
- **Eye-white shading:** eyeShade, which is clipped to the eye white.
- **Mouth-corner makeup:** makeup, paint or dots combined with lip or mouth.
- **Hair shading:** a "…_shade" or "…_highlight" layer bends exactly like its hair lock.
- **Unnamed layers** that sit on the face follow the face.

## Head turns and mouth lines (0.8.6)

- **Whole-head turn.** Head X turns the face, hair, hat and ears together. The chin swings toward the turn and the far cheek flattens. To change the strength, set these in the project's `settings`, then run Auto Rig → Regenerate:
  - `headStrength`: whole head, default 0.6 (0.8 in 0.8.6);
  - `headStrengthY`: nodding, default 0.4 (0.55 in 0.8.6);
  - `faceTurnStrength`: how far the eyes, nose and mouth slide, default 0.48 (0.62 in 0.8.6).
- **Correcting one angle.** Tick **Auto-key**, move Head X/Y to the angle, then drag the **Face** warp's grid points in Deformer mode. Regenerate keeps these keys.
- **Two closed-mouth lines.** If your PSD has one line layer named with *Smile* and another named with *Neutral* (for example `top_lip_lineSmile` and `upperLipLineNeutral`), only the neutral line shows at rest. The smile line fades in as **Mouth form** goes to smile.
- **Stray pixels.** A few stray pixels far away on a layer no longer change how Auto Rig measures the face or head.

## Looking up and down, and three-quarter art (0.8.8)

Auto Rig follows the usual Live2D "Angle Y" approach:

- **Looking up:** the eyes, nose and mouth rise, and the chin rises with them, so the face is seen slightly from below. The jaw keeps its length and widens a little. The top of the neck stretches up with the chin, so no gap opens under it. Back hair can peek out beside the neck.
- **Looking down:** the features move down, the forehead shows more and the jaw tapers slightly.
- Ears and back hair move the opposite way to the face, and bangs move with it (depth parallax).

**Art drawn at a three-quarter angle:** if the nose sits well off the middle of the face, Auto Rig treats the drawing as already turned. That pose is the neutral key. The head turns fully toward profile but only 55% of the way back toward the front, where the art would only stretch. Settings in `model.json`:

- `settings.drawnFacing`: `"auto"` (default), `"front"`, `"left"` or `"right"`.
- `settings.frontTurnScale`: how much of the range is used toward the front (default `0.55`).

Don't mirror-copy head keys on three-quarter art; each side has to be shaped on its own.

Other settings: `settings.faceUpFollow` (default `1`; how far the lower face rises with the middle of the face when looking up) and `settings.faceUpChin` (default `0.02`; extra chin lift).

## Head turns: outline and body (0.8.9)

- In a turn, the outer outline of the head (hair edges, hat brim on the far side) now stays near its place while the face, nose and bangs turn inside it, like a real head. Before, the whole head slid sideways off the neck.
- The upper body follows a head turn a little: the shoulders, sleeves and base of the neck shift toward the turn (about 3.5% of the face width at a full turn), easing to nothing at the hips.
- Settings in `model.json`: `settings.skullWidth` (default `1.3`, the skull width relative to the face; larger makes more hair turn with the face) and `settings.bodyFollow` (default `0.035`; `0` turns the body follow off).
