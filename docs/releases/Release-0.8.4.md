# Rig Studio 0.8.4: real three-quarter head turns

## What was wrong
- An older head projection (the "Anatomy" system from 0.7.0) took over the head turn on face parts. It ignored the generated keys of the Face warp added in 0.8.0, so that warp barely did anything on real characters, and the turn could not be edited through keyforms.
- The 0.8.0 Face warp's cheek correction was also mirrored: it widened the far cheek and narrowed the near one.

## What changed
- **Rigs made by Auto Rig 10 or later turn entirely through editable warp keyforms.** Older rigs keep the old projection until you regenerate them.
- **New three-quarter model on the Face warp** (now 12×12 points, keys at all 9 X/Y combinations):
  - each row of the face keeps its outline where the skin layer ends, and that outline follows the head (so hair and ears stay attached);
  - inside it, features slide toward the far side and bunch up against it, so the far eye and cheek narrow and the near side opens up;
  - the chin swings toward the turn, and the near jawline stretches into a diagonal instead of uncovering what's behind it;
  - when looking up, the jaw stays seated on the neck.
- **Skin colour, shading and lineart share the one Face warp,** so the lineart cannot leave the skin.
- **Back hair that hangs below the jaw follows the jaw** instead of sliding the other way, which used to show as stripes under the chin.
- **Turn strength** can be changed with the project setting `faceTurnStrength` (default 0.85, degrees of face slide per degree of Head X).

## Editing an angle
With Auto-key on, move Head X/Y, select the **Face** warp in Deformer mode and drag its grid points. Or select a face layer in Mesh mode and drag its vertices. The change is saved for that angle only, and Regenerate keeps it.

## Tests
- `npm test`: 74 of 74 pass. The updated Face warp test (editing a key changes the result; the chin swings further than the outline) fails on 0.8.3.
- Real-app test on the source and the packaged build: errors 0.

## Known limits
- Face Setup landmarks steer only the old projection, so they don't change the new keyform turn. To adjust it, edit the warp keys.
- The extended ±45° setting has no effect on keyform rigs: their keys end at ±30°.
