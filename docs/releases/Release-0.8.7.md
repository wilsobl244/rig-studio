# Rig Studio 0.8.7

To update a project, open it in 0.8.7 and click **OK** when it says the rig has keys from an older Auto Rig. Then click **Save**. Ctrl+Z undoes the update. Your manual keyforms are not changed.

## Changed

- **Gentler, more natural head angles.** Every turn and nod is about 25% smaller, so the three-quarter view stays within what front-drawn artwork can show.
  - Head X (turn) for the whole head: strength 0.8 → 0.6.
  - Head Y (nod): 0.55 → 0.4.
  - Face slide: 0.62 → 0.48.
  - Chin swing: 11% → 8% of the face width.
  - Far-cheek pull-in: 4.5% → 3.5%.
  - Chin tuck when nodding: 2.5% → 1.8% of the face height.
  - Eye widths at a full turn on your rig: far eye 0.73× (was 0.64×), near eye 1.11×.
- **Clown makeup lines up with the closed mouth.** At rest the corner circles now sit at the ends of `upperLipLineNeutral` exactly as drawn in your PSD, and keep their round shape. Before, they followed the mouth warp and ended up above and outside the line ends. When the mouth opens they go back to the drawing.

## Face colour and lineart

`facebase_Color`, `facebase_shade` and `facebase_Lineart` stay separate layers. All three ride the same **Face** warp, so the lineart bends exactly like the skin under it and cannot slide off or leave gaps. To give one layer its own correction at a given angle, tick Auto-key, set the angle, select that layer in Mesh mode and drag its points.

## Tests

- **Automated tests:** 81 of 81 pass. The new makeup test fails on 0.8.6.
- **Real-app test:** passed with 0 errors on the source and on the built program, with OBS output at 30 fps.

## Known limitations

These are the same as in 0.8.6:
- the closed upper eyelids fold slightly at the corners;
- the lower-lip corners fold slightly at Head X 30 with Head Y 30;
- the build is unsigned.

If you want the stronger 0.8.6 turn back, set these in the project settings and run Auto Rig again: `headStrength` 0.8, `headStrengthY` 0.55, `faceTurnStrength` 0.62.
