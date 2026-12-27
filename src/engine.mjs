// Loads the shared browser engine scripts into Node so the CLI and GUI use identical code.
import "../web/rig-core.js";
import "../web/rig-mesh.js";
import "../web/repair.js";
import "../web/rig-auto.js";
import "../web/rig-ops.js";
export const RigCore = globalThis.RigCore;
export const RigMesh = globalThis.RigMesh;
export const RigAuto = globalThis.RigAuto;
export const RigOps = globalThis.RigOps;
import "../web/anatomy.js";
