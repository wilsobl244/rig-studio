# Rig Studio 0.7.2

## Fixed
- **Blurry, blocky Live preview when zoomed (Face, Bust, mouse wheel).** The preview drew a 1280×720 picture and enlarged it with a CSS `scale()`, about 5× for Face. The character is now drawn at your screen's real resolution for the current zoom. The OBS stream is still rendered separately at its configured size, and only while output is active.
- **Expressions barely changed the face.** Angry only nudged the eyebrow shape. The presets now combine eyebrow height, slant and shape with eye narrowing and mouth shape:
  - Angry: lowered, slanted brows; narrowed eyes; frown; narrower mouth.
  - Sad: raised inner brows; downcast eyes; frown; head slightly down.
  - Happy, Surprised, Sleepy, Embarrassed, Crying and Heart eyes are stronger too.
  - New presets: Smug and Confused.
  - Presets in existing projects are upgraded when Live opens, **only if you never edited them**. Save to keep the upgrade.
- **Expressions froze blinking and head tracking.** A pose's eye narrowing is now a minimum, so you can still blink fully. A pose's head angle now adds to tracking instead of replacing it.
- **Editor physics read the wrong settings location**, so it ignored your Live spring settings. Fixed.

## New
- **Follow mouse** (Live, on by default; toggle it in the bar above the preview). With no camera running or no face found, her eyes and head follow your mouse pointer. The eyes lead and the head follows.
- **Stronger eyebrows.** Eyebrow ranges are larger, so expressions read more clearly. Run Auto Rig → "Regenerate auto-generated bindings" to apply them.

## Testing
- `npm test`: 55 of 55 passed.
- The smoke test ran in the real app on both the source and the packaged build, with 0 errors.
  - It checks that the Face view renders at full screen resolution.
  - It moves the mouse to each side of the head and confirms that she turns (about 700,000 pixels change).
  - It confirms that the hair bounces after a slider release and then settles.
- Hiyori's expressions were rendered from a disposable copy of your project. See `comparisons/`.

## Limits
- Hiyori's eyebrows are drawn under her bangs, so brow-based expressions are partly hidden by the artwork.
- "Happy" uses the normal eyelids. There is no separate smiling-eye (^ ^) artwork, so it's a gentle squint rather than closed happy eyes.
