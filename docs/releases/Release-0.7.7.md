# Rig Studio 0.7.7: fix for the torn-open mouth

## Cause
Auto Rig's dialog had **"Add missing rigging only"** selected by default. That mode keeps every existing auto-generated binding. On HARLEQUIN-BOE_TEST1 it therefore kept the old 0.7.5 lower-lip key, which drops the lower lip by 116 px when the mouth opens. The teeth and mouth interior got the new 0.7.6 keys, so with the mouth open (in Live, with lip-sync) the two no longer lined up.

It also kept old gaze keys on the eye-white shading layers, from when those layers were misread as irises.

## Fixes
- **Default option:** the dialog now defaults to **Regenerate auto-generated bindings (keeps your manual edits)**.
- **Version stamp:** generated keys now carry the Auto Rig version that made them. "Add missing rigging only" replaces generated keys from an older version and leaves your own keys alone. A key you edit stops counting as generated.
- **Check on opening a project:** a rig that mixes old and new generated keys is detected, and Rig Studio offers to fix it. The fix regenerates generated keys only, and Ctrl+Z undoes it. This covers rigs made by 0.7.6 before the stamp existed: a mouth part keyed only at 0 and 1, next to parts keyed "as drawn", is outdated.
- **Eye-white shading:** Regenerate removes leftover gaze keys from it.

On a copy of your saved project, the fix found exactly the five lower-lip layers. After regenerating, the mouth is clean at as drawn, wide open, A, O and closed: `comparisons/your-rig-after-fix.png`. The broken state is in `your-rig-before-fix-mouth-1-vowels.png`.

## Tests
- `npm test`: 67 of 67 pass, including 3 new tests.
- Real-app test on the source and the packaged build: errors 0.
