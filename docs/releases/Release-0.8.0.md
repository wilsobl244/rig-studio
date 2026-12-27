# Rig Studio 0.8.0: shared Face warp

## Face layers turn as one face
- Layers classified as **face base** (for example `facebase_Color`, `facebase_shade` and `facebase_Lineart`) are treated as parts of one face. Auto Rig reports them together.
- A new **Face** warp (6×6 grid) sits under the Head turn warp. It carries the three face layers, the face markings and the Nose, Eye, Brow and Mouth deformers. Everything gets the same face deformation, so lineart can't drift off the skin or open gaps.
- The Face warp has 9 X/Y keyforms (−30/0/+30 on each axis) that add what the 3D head shape misses in a three-quarter view:
  - the far cheek and jaw pull in;
  - the near cheek keeps its volume;
  - the chin swings toward the turn;
  - looking down tucks the chin, and looking up lengthens the jaw slightly.
- Shared parents already existed for the eyelids and lashes (Eye deformers), the lip line, colour and shading (Mouth warp), and hair shading and highlights (each bends exactly like its own hair lock).

## Your own corrections for each angle
- With **Auto-key** on, move Head X and/or Head Y, select a layer (Mesh mode) or the Face warp (Deformer mode), and drag. This creates a keyform at that angle only. The neutral artwork is never changed.
- Edited keys count as manual: **Auto Rig → Regenerate** keeps them.

## Updating a project
Opening a project rigged by an older Auto Rig (version stamp below 6) offers to update its generated keys. Manual keys are kept, and Ctrl+Z undoes the update.

## Tests
- `npm test`: 72 of 72 pass. New tests cover the shared Face warp (identical movement of the three layers, chin swing, neutral unchanged) and a kept corrective key.
- Real-app test on the source and the packaged build: errors 0.
- Not tested by clicking in the app: dragging the Face warp's lattice points with Auto-key at a head angle. The same Auto-key path is tested on meshes.

Pictures in `comparisons/`: close-ups at −30°, +30° and two diagonals before (0.7.9) and after (0.8.0), plus a sheet of 10 head angles.
