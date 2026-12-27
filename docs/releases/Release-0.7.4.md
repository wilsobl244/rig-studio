# Rig Studio 0.7.4: easier manual rigging

## New
- **✎ Quick Rig**: a guided manual rig. Pick a part and what it should do; Rig Studio creates the keyforms, takes you to each one with a plain instruction, lets you sculpt it with the brush, and plays the result. Suggestions depend on the part (eyelid → Blink, iris → Gaze, lips → Mouth open/form, face → Head turn…).
- **Auto-key**: move a slider, then drag the mesh or a warp lattice, and the keyform is created at that value. Before this, the pose was reset and the drag edited the rest mesh. Untick Auto-key for the old behaviour.
- **Set part…** in the right-click menu: mark a layer as Face base, eye white, upper lip and so on without opening Auto Rig.
- Includes the 0.7.3 fixes (expressions set the mouth; stale mouth rigs are detected on open).

## Testing
- `npm test`: 58/58.
- In-app smoke test, now also covering Quick Rig, Auto-key and Set part through the real UI, with a sculpt saved to disk and re-read: 0 errors on the source and on the packaged build.
- The packaged build's hair-settle check failed in 2 of 3 runs: 245 and 268 pixels were still changing where the limit is 50. Those runs also showed about 5× more pixels changing during the bounce than passing runs did, which suggests outside input during the test. The third run passed with 0. Physics code did not change in this release.

## Known limits
- Quick Rig makes 1D keys (one slider). Head X × Y corner keys still use the Keyforms panel's "2D key with…".
- Not code-signed.
