# Rig Studio 0.7.6: better rig for layered characters (Harlequin report)

The new rig was worked out and checked on a scratch copy of HARLEQUIN-BOE_TEST1. The project itself was not modified.

## Root causes found in the Harlequin rig
Auto Rig misread many layer names, so those parts got the wrong behaviour:

| Layer | Was read as | Effect |
|---|---|---|
| `hat` | not recognised, attached to the body | the hat stayed put when the head turned or tilted |
| `top_incisor`, `Top_Molar_L`, `top_molar_R` | torso | upper teeth floated outside the mouth on head turns |
| `throat`, `mouth_Back`, `bottom_incisor`, `bottom_back_molar_*` | upper lip | bottom teeth did not follow the jaw, and the throat was not part of the mouth interior |
| `bottom_fang_L` (×2) | upper teeth | lower fangs stayed with the upper jaw |
| `lower_eyelid_*`, `lower_eyelid_color_*` | upper eyelid | the lower lids moved down when blinking |
| `eyeShade_*` | iris | the eye-white shading moved with the gaze |
| `clown_makeup_lips_outer_circle_*` | upper lip | the makeup moved with the upper lip instead of the mouth corners |
| `Layer10` | not recognised | it stayed on the body |

Separately, the mouth was measured from layer bounding boxes. `mouth_Back` reaches up under the upper lip and `bottom_Lip_Base` reaches down to the chin. As a result:
- closing the mouth sent the lower lip *above* the upper lip;
- opening it slid a skin patch off the chin;
- all the vowels and the smile were scaled by the wrong size.

## Changes
- **Recognising layers:** new rules for each case above, written for any character rather than for this file. There are three new parts: *Hat / headwear*, *Eye white shading* and *Mouth-corner marking*. Unnamed small layers that sit on the face follow the face.
- **Hat:** its own rigid deformer under the head-turn warp, with the pivot where it meets the scalp. It follows head X/Y/Z and has no physics.
- **Mouth:** measured from the visible opening, meaning the upper lip's bottom edge and the lower lip's top edge.
  - **M/B/P** close the lips into a single line just below the upper lip.
  - **Wide open:** the lower lip and the interior's hidden lower part fade out towards the chin, so no patch or interior peeks out.
  - **Vowels:** A is a tall jaw drop, E wide, I a wide slit, O a rounded oval, U small and pursed.
  - **Teeth and interior:** lower teeth and fangs ride the lower jaw. The throat follows the jaw halfway and is clipped to the mouth.
- **New parameters:** mouth corner L/R, tongue out/left-right/up-down, pupil size, and per-group hair sway (front, sides, back, ahoge). Older projects receive these parameters when opened.
- **Hair:** shading layers bend with their lock in document space, so they never detach. The ahoge bends from its root at the bottom. Live has a separate spring per hair group, and older single-spring projects are upgraded without losing custom settings.
- **Neck:** bends with head tilt, fully at the top and fading to nothing inside the collar.
- **Rig Test:**
  - *Mouth shapes (hold)* buttons: A, E, I, O, U, M/B/P, F/V, S, TH, Rest.
  - New sequences: *Vowel cycle* and *Vowels + head turn*.

Before and after images (same poses): `comparisons/head-0.7.5-before.png` and `comparisons/head-0.7.6-after.png`. The `comparisons` folder also has the 3×3 head angles with tilt, the mouth shapes, the neck bend, and hair/eyes/stress poses.

## Tests
- `npm test`: 64 of 64 pass, including 6 new tests. All 6 fail on 0.7.5.
- Real-app test, on both the source and the packaged build: 0 errors.
  - It now also clicks the Mouth shapes buttons and checks that A and M/B/P look different (178k pixels changed).
  - OBS output measured 26.5–30 FPS.

## Limitations
- **Tongue sticking out past the lips** is not possible with this artwork. The tongue is drawn under the teeth and the lower-lip skin, and Rig Studio cannot yet change draw order with a parameter. *Tongue out* makes the tongue grow and rise inside the opening.
- **Closed mouth:** squeezing the lower-lip colour and line under the upper lip leaves a slightly soft, dark line.
- **Expressions:** happy curved eyes (^ ^), heart or sparkle eyes, and angry or sad eye *shapes* need extra artwork layers. The rig can squint, widen and change the brows, and the presets from earlier versions still apply.
- **Not separate deformers** with editable grids: jaw, face shape, nose and the per-eye regions. They are driven by the shared head-turn and mouth warps plus per-layer keyforms. The head-turn, mouth and hat deformers *are* editable in the Deformer tool.
- **Skin weights** are not generated automatically; each part follows one parent.
- **Shoulders and sleeves:** breathing scales the whole upper body slightly. There is no separate shoulder rig.
- **Not tested in Live** with your webcam and microphone on this character; tested with sliders, Rig Test and renders only.

Unsigned build. The 0.7.5 versions of the changed engine files are in `RigStudio-0.7.5-changed-files-backup.zip` (web/rig-auto.js, rig-core.js, motion.js, live.js, lab.js). `RigStudio-0.7.4-source-backup.zip` is the previous full backup.
