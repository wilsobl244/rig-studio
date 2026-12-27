# Rig Studio 0.8.9

Rig Studio is a desktop app for rigging 2D VTuber characters from layered PSD files. It also has a live mode with webcam face tracking, microphone lip-sync, expressions, hair physics and OBS output. The Electron app and the command line use the same rigging engine and the same project format.

See [Guide.md](Guide.md) for live mode, calibration and OBS setup, and [docs/releases](docs/releases) for what changed in each version.

## Running

```
npm install        # installs Electron (dev dependency)
npm start          # opens the desktop app
npm test           # runs the regression suite (node:test, no extra packages)
npm run dev        # browser preview at http://localhost:5173 (read-only, no saving)
```

Node.js 20 or newer is required. If `npm start` reports that Electron failed to install, run `node node_modules/electron/install.js` once.

## Workflow in the app

1. **Import PSD**. Leave *Layer order* on auto-detect; Rig Studio works out whether the file stores layers bottom-first (Photoshop) or top-first. Anything the importer cannot reproduce exactly is listed in the import report rather than dropped silently: blend modes, layer effects, vector masks, adjustment layers and empty layers.
2. **✦ Auto Rig**. The dialog lists every layer with its recognised part (eye white, iris, upper lid, mouth interior, …) and its side, and you can correct any of them. There are three modes:
   - *Add missing rigging*: the default. It never touches existing bindings.
   - *Regenerate auto-generated bindings*: your manual edits are kept.
   - *Replace everything*: asks for confirmation if you have manual edits. Undo with Ctrl+Z.

   After the run, a report lists artwork problems, such as a missing eye white or a mouth with no interior, so you know what still needs manual work.
3. **Test** the result with the parameter sliders. Double-click a slider to reset it, or press `0` to reset every slider.
4. **Adjust by hand**:
   - **Mesh mode (M)**:
     - Drag vertices; drag empty space for box select (Alt for lasso).
     - Use the Brush (falloff) and Add tools; Delete, Subdivide, Flip edge and Pin act on the selected vertices.
     - Remesh rebuilds a layer at a new density.
     - At rest, moving a vertex slides the mesh over the artwork and does not change the picture.
   - **Deformer mode (D)**: drag pivots. In a warp keyform, drag lattice points.
   - **Keyforms panel**:
     - Add a key at the current slider value, or a 2D key (for example Head X × Head Y corners).
     - Click a key to edit it. The orange banner shows you are editing that keyform; press K or Esc to stop.
     - Copy/paste, mirror (onto the same layer or onto its left/right counterpart), reset, delete.
     - Choose linear, smooth or step interpolation.
   - **Inspector**: name, rig part, parent ("keep placement"), numeric pivot, rest transform, opacity, draw order, clipping masks, warp lattice size.
5. **Save**. Every save keeps `model.json.bak` and the last 10 copies in `backups/`. Unsaved work is autosaved every minute and offered back after a crash.

Press `?` in the app to list all keyboard shortcuts.

## Rig model

- **Deformers** form a tree:
  - *Rotation* deformers apply an affine transform about a pivot.
  - *Warp* deformers bend their children with a bilinear lattice.
  - Children are evaluated through every parent. Cycles are rejected.
- **Bindings** connect an object to one parameter (1D) or two (2D grid with corner keys). A keyform stores pose deltas (move, rotate, scale, opacity) and per-vertex or per-lattice-point offsets. Poses between keys are interpolated.
- **Clipping**: `layer.clip = [maskLayerIds]` multiplies in the mask's deformed alpha. Auto rig clips irises, pupils and highlights to the eye white, and teeth and tongue to the mouth interior.
- **Neutral, rest and pose**:
  - The rest mesh and rest transform are edited only at default parameter values.
  - A keyform at the default value is the neutral key, and the app marks it.
  - Other keyforms are animated poses.

### Automatic facial rig

Layers are recognised from their names, PSD groups, and geometry relative to the face. The generator creates:

| Parameter | What it does |
|---|---|
| Head angle X / Y (±30) | 6×6 head warp with 3×3 corner keys. Points on a fitted ellipsoid are rotated in 3D, so there is real perspective. The near side widens and the far side compresses. Eyes, brows, nose, mouth, hair and ears move with depth parallax. The neck follows, so no gap opens. |
| Head angle Z (±30) | Head tilt about the neck. |
| Blink L / R | Lids and lashes follow the eye contour down to a closing line. The eye white collapses into it. Iris, pupil and highlight are clipped to the white, so they disappear behind the lid instead of being squashed. |
| Eye ball X / Y | Iris, pupil and highlight move inside the clipped eye. Optional pupil/highlight layers stay hidden when the iris artwork already contains them. |
| Mouth open, form, width, vowels A I U E O | The interior opens and closes along its smoothed contour. The lower lip, lower teeth and tongue follow. A mouth warp handles smile/frown and width. Upper fangs stay attached to the upper lip. |
| Brow L/R height, angle, form | Separate brow deformers. |
| Hair sway, ear twitch L/R, arm swing L/R, tail, breathing | Secondary motion. |

To recognise other naming schemes, add a rule:

```
rigstudio op my-project addPartRule '{"pattern":"^Augen_Weiss","part":"eyeWhite"}' --write
rigstudio parts my-project
```

## Command line

```
rigstudio <command> ...      (or: node src/cli.mjs <command> ..., or npm run cli -- <command> ...)
```

On Windows, `CLI\rigstudio.cmd` in the packaged build works without npm.

`<project>` is a project folder or its model.json. Editing commands are **dry runs** unless you pass `--write`. Writes are atomic and keep a backup.

```
rigstudio inspect character.psd                       # layers, groups, clipping, unsupported features
rigstudio import character.psd --out my-rig           # PSD -> project (auto-rigged; --no-autorig to skip)
rigstudio info my-rig
rigstudio layers my-rig --json
rigstudio parts my-rig                                # what auto rig recognises
rigstudio validate my-rig                             # exit 2 when the rig is invalid
rigstudio autorig my-rig --mode refresh --write
rigstudio mesh my-rig --layer Face_Base --spacing 16 --write
rigstudio render my-rig --out pose.png --set headX=30,blinkL=1 --scale 0.5
rigstudio op my-rig setPivot '{"object":"group-head","x":660,"y":505}' --write
rigstudio edit my-rig edits.json --write
rigstudio ops                                         # list every operation
```

### Batch scripts

A script is a JSON array of operations. It runs atomically: if step N fails, nothing is written, and the error names step N. The **Script** button in the app runs the same operations.

```json
[
  { "op": "addParameter", "id": "wave", "name": "Wave", "min": 0, "max": 1, "defaultValue": 0 },
  { "op": "addDeformer", "id": "arm-wave", "name": "Arm wave", "type": "rotation", "parentId": "auto-arm-R",
    "pivot": { "x": 560, "y": 640 }, "children": ["Sleeve_ViewLeft"] },
  { "op": "setKey", "object": "arm-wave", "parameter": "wave", "value": 1, "pose": { "rotation": -35 } },
  { "op": "setInterpolation", "object": "arm-wave", "parameter": "wave", "interpolation": "smooth" },
  { "op": "setKey", "object": "group-head", "parameters": ["headX", "headY"], "values": [30, 30], "pose": { "rotation": 3 } },
  { "op": "moveVertex", "object": "Face_Base", "index": 12, "parameter": "mouth", "value": 1, "offset": [0, 4] },
  { "op": "setClip", "object": "Eye_ViewLeft_Iris", "masks": ["Eye_ViewLeft_White"] }
]
```

Objects can be referred to by id or by layer name. Run `rigstudio ops` to list every operation:

- Parameters: add, update, delete.
- Deformers and hierarchy: add/delete deformers, reparent, set pivot, transform and warp grid.
- Layers: rename, hidden, locked, opacity, clip, draw order, part and part rules.
- Keyforms: set, delete, reset, copy, mirror, interpolation, link 1D to 2D.
- Mesh: move vertex, split triangle or edge, flip edge, delete vertex, subdivide, pin, remesh.
- Auto rig.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Usage error, or a confirmation is required (for example `--yes`) |
| 2 | Invalid project or rig |
| 3 | File error: missing, unreadable or corrupt |
| 4 | An operation failed. Nothing was written. |

## Project files

Each project is a folder with `model.json` (format `rigstudio-project`, version 3) and a `textures/` folder of PNGs.

- **Migration**: version 1 and 2 projects upgrade automatically when opened. Old 0.3 starter keys are marked as replaceable. Manual keyforms are never removed.
- **Corruption**: a corrupt `model.json` is reported with the option to open `model.json.bak`.
- **Missing textures**: shown as checkerboards and listed under *Project checks*.
- **Sample**: the bundled raccoon in `output/` is saved as a copy, so it is never overwritten. `output/model.v0.3-original.json` is the unmodified 0.3 sample, kept for migration tests.

## Known limitations

- Blend modes other than normal, layer effects, vector masks and adjustment layers are not rendered. They are reported on import; rasterize them in Photoshop.
- With clipping on, a few anti-aliased edge pixels of the sample's upper fangs (about 14) fall outside the mouth interior and are trimmed. Auto rig reports this.
- PSB (large document) files, CMYK/Lab colour and 32-bit documents are not supported. Convert to an RGB 8- or 16-bit PSD.
