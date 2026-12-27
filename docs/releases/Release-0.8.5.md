# Rig Studio 0.8.5: better three-quarter proportions

## Problems in 0.8.4
- At a full turn the far eye was squeezed to about 0.5× its width against the face outline, and the near eye grew to about 1.35×. The face was modelled as a ball, but anime faces are flat at the front with the eyes near the sides.
- The near jaw was pulled in with the head shape, which uncovered the back hair behind the jaw as dark stripes.

## Changes
- **Each row of the face is now a cross-section of a rounded box** (superellipse, power 4) instead of a circle. It is rotated, the part turned away is flattened against the far outline, and the result is rescaled so the drawn outline stays put. Measured on the Harlequin rig at ±30°: far eye 0.60–0.68×, near eye 1.06–1.20×. At ±15°: 0.81–0.85× and 1.05–1.12×.
- **The near cheek and jaw keep their drawn fullness** (half on the cheeks, fully along the jaw), so nothing behind the jaw shows.
- **Default turn strength** (`faceTurnStrength`) is now 0.8.
- **The Auto Rig version stamp is now 11.** Opening an older rig offers to update its generated keys; manual keys are kept.

## Tests
- `npm test`: 75 of 75 pass. The new test (eye proportions at ±30°, face width when looking up/down) fails on 0.8.4 (far eye 0.51).
- During development, one version squashed the face into a strip when looking straight up or down. It was caught in the renders before release, and the new test covers it.
- Real-app test on the source and the packaged build: errors 0.

Pictures in `comparisons/`: 10 head angles on 0.8.4 and on 0.8.5.
