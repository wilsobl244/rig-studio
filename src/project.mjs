// Project folder I/O shared by the CLI and the desktop app.
// A project is a folder with model.json and textures/NNN.png.
import fs from "node:fs/promises";
import path from "node:path";
import { RigCore as C } from "./engine.mjs";
import { decodePNG } from "./png.mjs";

export const TEXTURE_RE = /^textures\/[0-9]+\.png$/;
export const MAX_BACKUPS = 10;

export class ProjectError extends Error {
  constructor(message, code = "PROJECT", details = {}) { super(message); this.code = code; this.details = details; }
}

/** Resolve a CLI/GUI path that may point at a folder or at its model.json. */
export function modelPath(p) { return path.basename(p).toLowerCase().endsWith(".json") ? path.resolve(p) : path.resolve(p, "model.json"); }

/** Read, parse, migrate and validate a project. Never throws for missing textures; reports them. */
export async function readProject(file) {
  file = modelPath(file);
  let text;
  try { text = await fs.readFile(file, "utf8"); }
  catch (e) { throw new ProjectError(e.code === "ENOENT" ? "Project file not found: " + file : "Cannot read " + file + ": " + e.message, "IO"); }
  let raw;
  try { raw = JSON.parse(text); }
  catch (e) {
    const hasBak = await exists(file + ".bak");
    throw new ProjectError("The project file is corrupted (invalid JSON: " + e.message + ")." + (hasBak ? " A backup exists at " + file + ".bak." : ""), "CORRUPT", { backup: hasBak ? file + ".bak" : null });
  }
  let model;
  try { model = C.upgrade(raw); }
  catch (e) { throw new ProjectError("The project could not be read: " + e.message, "CORRUPT"); }
  const notes = model.migrationNotes || [];
  const report = C.validate(model);
  if (report.errors.length) throw new ProjectError("The project is invalid: " + report.errors.slice(0, 8).join("; ") + (report.errors.length > 8 ? " …" : ""), "INVALID", { errors: report.errors });
  const dir = path.dirname(file), missing = [];
  for (const l of model.layers) {
    if (!TEXTURE_RE.test(l.texture || "")) throw new ProjectError("Invalid texture path on layer " + l.id + ": " + l.texture, "INVALID");
    if (!(await exists(path.join(dir, l.texture)))) missing.push(l.texture);
  }
  return { model, dir, file, migrationNotes: notes, missingTextures: missing, report };
}

/** Decode all textures into {w,h,rgba}. Missing/broken textures are skipped and listed. */
export async function loadTextures(dir, model) {
  const textures = new Map(), problems = [];
  for (const l of model.layers) {
    try {
      const t = decodePNG(await fs.readFile(path.join(dir, l.texture)));
      if (t.width !== l.w || t.height !== l.h) problems.push(l.texture + " is " + t.width + "x" + t.height + " but layer " + l.name + " expects " + l.w + "x" + l.h);
      textures.set(l.id, { w: t.width, h: t.height, rgba: t.rgba });
    } catch (e) { problems.push(l.texture + ": " + (e.code === "ENOENT" ? "missing" : e.message)); }
  }
  return { textures, problems };
}

/** Write model.json atomically, keeping model.json.bak and timestamped copies in backups/. */
export async function writeProject(file, model, { backup = true } = {}) {
  const clean = JSON.parse(JSON.stringify(model, (k, v) => k === "previewURL" ? undefined : v));
  const report = C.validate(C.upgrade(C.clone(clean)));
  if (report.errors.length) throw new ProjectError("Refusing to save an invalid project: " + report.errors.slice(0, 5).join("; "), "INVALID");
  const tmp = file + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(clean, null, 1));
  if (backup && await exists(file)) {
    await fs.copyFile(file, file + ".bak");
    const dir = path.join(path.dirname(file), "backups");
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await fs.copyFile(file, path.join(dir, "model-" + stamp + ".json"));
    const old = (await fs.readdir(dir)).filter(f => /^model-.*\.json$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - MAX_BACKUPS))) await fs.rm(path.join(dir, f), { force: true });
  }
  await fs.rename(tmp, file);
  return report;
}

export async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }

/** alphaOf() provider for auto rig / remesh from decoded textures. */
export function alphaProvider(textures) { return l => { const t = textures.get(l.id); return t ? { w: t.w, h: t.h, rgba: t.rgba } : null; }; }
