# Rig Studio 0.7.8: sharp lower lip line when the mouth closes

## Cause
When the mouth closes, each lower-lip layer is pulled up by the full amount at the lip edge, fading out further down. Each layer faded out by **its own** bottom edge. On the Harlequin PSD:
- the thin `bottom_Lip_Line` ends about 14 px below the edge, so its whole thickness was crushed into a dark smear;
- `bottom_Lip_Base` and `bottom_lip_color` reach the chin, so they stretched differently and pulled apart from the line.

## Fix
All lower-lip layers now share one falloff that ends at the bottom of the lowest lip layer. Every layer moves by the same amount at the same point, so the lip line moves almost rigidly and stays a clean line.

Auto Rig's version stamp is now 4. Opening a project rigged by an older Auto Rig offers to update the generated keys. Manual keys are kept, and Ctrl+Z undoes the update.

Comparison of mouth open 0, 0.1, 0.2 and 0.35, smile closed, and F/V: `comparisons/lower-lip-0.7.7-before.png` and `comparisons/lower-lip-0.7.8-after.png`.

## Tests
- `npm test`: 68 of 68 pass. The new lip test fails on 0.7.7.
- Real-app test on the source and the packaged build: errors 0.
