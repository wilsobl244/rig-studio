# Rig Studio 0.8.8

## Looking up and down
- **Fixed: looking up stretched the jaw.** The eyes and nose rose but the chin was held on the neck, so the nose-to-chin distance grew by about 32%. Now the lower face rises with the middle of the face (about 5% longer, from the nose sticking out), the chin rises and the jaw widens slightly, as in standard Live2D Angle Y rigging.
- **Neck stays attached when looking up.** The neck artwork stops at the jaw, so the part of the neck just under the chin now stretches up with the chin, easing off to nothing at the collar.
- Looking down: the jaw tapers slightly.

## Three-quarter artwork
- Auto Rig detects a face drawn at a three-quarter angle (nose well off the middle of the face) and lets it turn fully toward profile but only 55% back toward the front. It says so in the Auto Rig report. Front-facing art, such as Harlequin, is unchanged.
- Settings: `drawnFacing` (`auto` / `front` / `left` / `right`), `frontTurnScale` (0.55).

## Testing
- 83 automated tests pass. 2 are new (`tests/head-y-0.8.8.test.mjs`) and fail on 0.8.7.
- The real-app test passed with 0 errors on the source and on the built program; OBS output 29.5 fps. On the source, the first run failed the hair-settle check, which has failed now and then before; the rerun passed.
- Checked on a copy of the user's Harlequin rig: folded triangles are the same few as in 0.8.7 (eyelid corners when fully shut, lower-lip corners at extreme combined poses), not visible in renders.

## Limits
- The drawn art only shows the front of the neck under the jaw, so the neck stretches a little when looking up.
- Three-quarter detection uses the nose position; set `drawnFacing` by hand if it guesses wrong.

Unsigned build: Windows may warn the first time ("More info → Run anyway").
