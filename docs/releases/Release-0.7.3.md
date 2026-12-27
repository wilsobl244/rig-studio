# Rig Studio 0.7.3

## Fixes
- **Expressions looked broken on characters drawn with an open mouth (Hiyori).** Their mouth rests at 0.5, and no preset set the mouth, so Angry/Sad sat on a half-open "o" and Surprised stretched into a tall tube. Every preset now sets its own mouth shape (Angry/Sad/Sleepy/Smug closed, Happy a small smile, Surprised a round "o"). Talking from the microphone or camera still opens the mouth during an expression.
- Angry: full frown and a slight downward glare. Smug: visible closed smile.
- Unedited presets from 0.7.0–0.7.2 in your project upgrade automatically when you open Live (Save to keep). Presets you edited are left alone.
- **Old broken mouth rigs are detected on open.** Rigs made before 0.7.1 can have generated mouth keys on hair strands ("FlippedStrand" read as a lip), which distort vowels and expressions. Opening such a project asks to fix it. The fix regenerates auto-generated keys only and keeps manual edits; Ctrl+Z undoes it.

## Testing
- `npm test`: 58/58 pass (3 new).
- In-app smoke test: 0 errors on the source and on the packaged build.
- `hiyori-expressions-0.7.3.png`: all 12 presets rendered on a scratch copy of the Hiyori project after the fix.

## Known limits
- Hiyori's eyebrows are drawn under her bangs, so brow movement stays partly hidden.
- Happy has no closed ^ ^ eyes without separate artwork.
- The build is not code-signed.
