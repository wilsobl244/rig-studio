# Rig Studio 0.7.9: closed mouth at rest, bouncier hair

## Mouth
- **A mouth drawn open now rests closed.** Auto Rig used to make the artwork as drawn (half open, teeth showing) the resting mouth. "Mouth open" now rests at 0. The drawn mouth is at 0.5 and wide open at 1. If you already have manual mouth keys, your own default is kept.
- **A shut mouth is one clean line.** Teeth, tongue, throat and the lower lip outline fade out over the last quarter of closing. Before, a white sliver of teeth and a doubled lower lip line showed through.
- Opening a project rigged by an older Auto Rig (version stamp below 5) offers to update its generated keys. Manual keys are kept, and Ctrl+Z undoes the update.

## Hair
- The hair springs have less damping (damping ratio about 0.38, down from 0.5) and more inertia. Hair overshoots and bounces a few times, then settles within about 2 seconds. The ahoge is the springiest.
- Projects with the untouched 0.7.6 hair settings get the new feel automatically. Settings you changed are kept.

## Tests
- `npm test`: 70 of 70 pass. The 2 new tests fail on 0.7.8.
- Real-app test on the source and the packaged build: errors 0. OBS output runs at 30 FPS, and the hair stops moving within 2.5 s.

Pictures in `comparisons/`: your rig on 0.7.8 at mouth 0, 0.1, 0.25, 0.5, 0.75 and 1; your rig on 0.7.9 at rest, smiling, as drawn, then A, E, I, O and U.
