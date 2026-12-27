# Rig Studio 0.8.9

## Head turns
- **Fixed: the whole head slid sideways in a turn.** On Harlequin a full turn moved the face, hair, hat and ears 50–100 px sideways while the neck and body stayed still, so the head looked pasted on and sliding. The rig sized the skull to the whole hair outline (very wide and lopsided toward the hat), so nearly all the hair moved like the front of the face. The skull is now sized from the face (1.3 × its width), and the head's outer outline keeps its place instead of shrinking inward. The side-hair edges now move about 4 px, while the face and nose still turn (eye proportions unchanged: far eye 0.74×, near eye 1.15× at a full turn).
- **New: the upper body follows a head turn.** The shoulders, sleeves and base of the neck shift a little toward the turn, easing to nothing at the hips. In Live mode the existing body lean still applies on top.
- Settings: `skullWidth` (1.3), `bodyFollow` (0.035, 0 = off).

## Testing
- 86 automated tests pass. 3 are new (`tests/head-turn-0.8.9.test.mjs`); 2 of them fail on 0.8.8. The third (outline on the bundled raccoon) also passes on 0.8.8 and guards against regressions.
- The real-app test passed with 0 errors on the source and the built program; OBS output 30 fps. The first source run failed the hair-settle check with about four times the usual screen change, which points to outside screen activity; the rerun passed.
- Checked on a copy of the user's current Harlequin rig. The few folded triangles are unchanged from 0.8.7/0.8.8 and not visible.

## Limits
- He is drawn facing front, so a turn is still the front artwork reshaped: no side of the nose, no far cheek contour, no more of the back of the head. Those need extra drawn layers.

Unsigned build: Windows may warn the first time ("More info → Run anyway").
