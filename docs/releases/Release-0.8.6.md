# Rig Studio 0.8.6

To update a project, open it in 0.8.6 and click **OK** when it says the rig has keys from an older Auto Rig. Then click **Save**. Ctrl+Z undoes the update. Your manual keyforms are not changed.

## Fixed

- **Right eye blank (iris missing).** The `facebase_Lineart` layer in the newer PSD has a stray speck about 1,500 px to the right of the face. Auto Rig sized the face from that layer, so both eyes counted as one side, and the right iris, pupil, highlight and eye shading were clipped to the *left* eye white.
  - The face is now measured from the skin colour layer, and stray specks are ignored.
  - Clips that point at the other eye's white are removed.
- **Three-quarter turn looked flat.** Hair, hat and ears barely turned, because only the face had depth. A skull shape around the whole head now turns them with the face.
  - The chin swings toward the turn, about 11% of the face width.
  - The far cheek flattens toward the far eye.
  - The near cheek moves with the head and the hair beside it.
  - Side locks beside the cheeks stay at the sides of the head.
  - Eye widths at ±30° on your rig: far 0.64×, near 1.11× (0.8.5: 0.61× and 1.17×).
- **Lumpy jaw outline when turning.** The face grid cancelled the head turn with an exact formula, but the head grid only approximates it, and near the jaw they disagreed by many pixels.
  - The face grid now cancels the head grid's actual motion, with a small iterative solve.
  - Head and face grids are finer: 14×14 and 16×16.
  - The outline is smoothed over a few rows.
  - Points beside the face follow the head turn at their own position.
- **Lips went wavy when looking up.** The head shape lifted the middle of the face more than its sides, and a 6×6 grid turned that into a wave. Nodding now keeps the mouth and eyes level, and the chin tuck is a smooth curve.
- **Smile bent into a sharp V.** The mouth grid was 4×2; it is now 8×4.
- **Double line on the closed mouth.** `upperLipLineNeutral` and `top_lip_lineSmile` both showed at once. Now only one shows: the neutral line at rest, the smile line as Mouth form goes to smile.
- **Vowels.** I is a flatter, wider slit, O is a taller oval, and U is smaller and more pursed. A, E, I, O and U now all look different on your rig.

## Tests

- **Automated tests:** 80 of 80 pass. 5 are new (`tests/head-turn-0.8.6.test.mjs`), and all 5 fail on 0.8.5.
- **Real-app test:** passed with 0 errors on the source and on the built program, with OBS output at 29.5–30.5 fps.
- **Your rig:** I re-rigged and rendered a copy of `HARLEQUIN-BOE_TEST1-rig-1797992948398`; your own files were not touched. The pictures are in `comparisons/`.

## Known limitations

- Above about ±30°, the near side of the face is the front artwork stretched. Wider turns need extra drawn parts, such as a side-view nose and a far-cheek outline.
- Looking up with a full turn (Head X ±30 with Head Y +30) still makes the jaw look long.
- A few small triangles fold in these cases; none were visible in the renders:
  - at the outer corner of each upper eyelid when fully closed (5 triangles, also in 0.8.5);
  - at the corners of `bottom_Lip_Base` at Head X 30 with Head Y 30 (8 tiny triangles);
  - on the stray speck of `facebase_Lineart`, which is invisible. You can erase that speck in your PSD.
- Body follow while turning works in Live mode only, not with the editor sliders.
- Unsigned build: Windows shows an "unknown publisher" warning.
