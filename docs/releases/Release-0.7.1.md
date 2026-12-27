# Rig Studio 0.7.1 (fixes on top of 0.7.0)

## Fixed
- **Hair moved when the mouth or vowels moved.** The layer matcher looked for "lip" anywhere in a name, so "Hair_ViewLeft_FlippedStrand" was rigged as a lip. Matching is now word-aware. Similar mistakes such as "splash" (lash), "charm" (arm) and "hairpin" (hair) are fixed too.
- **Vowel A and the other vowels distorted the mouth.** Because of the bug above, the mouth warp was sized to include the hair strands: 1091×1357 px for lips about 90 px wide. Every vowel deformed that whole area.
  - Auto Rig now rejects "mouth" layers that sit outside the face or are far too big for a mouth, and reports them.
- **Vowel A and wide-open mouth pushed the lips below the chin.** Vowel shapes were not clamped, and the opening amount ignored the space above the chin. Both are now limited to that space.
- **Stale bindings.** "Regenerate auto-generated bindings" now removes outdated *auto-generated* mouth and eye bindings from layers that are no longer mouth or eye parts. Manual keyforms are never removed.

## New
- **Physics toggle** (editor toolbar, on by default). In Preview, moving the head sliders makes hair, ears and tail bounce and settle, using the same springs as Live. It turns off while you edit a keyform.
- **Tilt drives the springs.** Hair and ear springs now react to head tilt (Z) as well as turning (X). The spring Input menu in Live also offers "headX,headZ" and "headX,headY,headZ".

## Fixing an existing project (for example Hiyori)
1. Save your project in the app you have open.
2. Open it in 0.7.1.
3. Choose Auto Rig, then "Regenerate auto-generated bindings (keeps your manual edits)".
4. Check the sliders, then save.

## Testing
- `npm test`: 55 of 55 passed, including 5 new tests in `tests/mouth-hair.test.mjs`. Four of the new tests fail on the 0.7.0 code, which confirms they catch these bugs.
- The in-app smoke test passed on both the source and the packaged build, with 0 errors. A new step drags Head turn in the real window and checks that the hair keeps moving after release (about 9,000 changing pixels) and then settles (0).
- Hiyori was checked on a disposable copy of your autosave. The real project was not modified.

## Note on vowels
Vowel sliders reshape the mouth; they do not open it. On their own (with the mouth closed) they change very little. Combine them with "Mouth open", which lip-sync does automatically in Live.
