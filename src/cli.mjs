#!/usr/bin/env node
// Rig Studio command-line interface. Uses the same engine and project format as the GUI.
import fs from "node:fs/promises";
import path from "node:path";
import { readPSD } from "./psd.mjs";
import { rigPSD, validate as validateModel } from "./rig.mjs";
import { RigCore as C, RigMesh as M, RigAuto as A, RigOps as O } from "./engine.mjs";
import { readProject, loadTextures, writeProject, modelPath, alphaProvider, exists, ProjectError } from "./project.mjs";
import { encodePNG } from "./png.mjs";

export const EXIT = { OK: 0, USAGE: 1, INVALID: 2, IO: 3, OPERATION: 4 };
const VERSION = "0.4.0";

const HELP = `Rig Studio ${VERSION} command line

Usage: rigstudio <command> [arguments] [options]

Artwork
  inspect <file.psd> [--json]                 List PSD layers, groups, clipping and unsupported features
  import  <file.psd> --out <folder>           Create a project from a layered PSD (alias: rig)
          [--order auto|top-first|bottom-first] [--spacing 32] [--no-autorig] [--replace]

Projects (<project> = a folder or its model.json)
  info     <project> [--json]                 Summary: layers, deformers, parameters, bindings
  layers   <project> [--json]                 Layers with id, rig part, parent, clipping, mesh size
  params   <project> [--json]                 Parameters and how many objects each one drives
  parts    <project> [--json]                 Automatic part recognition (what auto rig will use)
  validate <project> [--json]                 Structure, meshes, keyforms and textures
  render   <project> --out <file.png>         Render a pose with the reference CPU renderer
          [--set headX=30,blinkL=1] [--scale 0.5] [--crop x,y,w,h] [--background #303040]

Editing (dry run unless --write; --write keeps model.json.bak and backups/)
  autorig  <project> [--mode fill|refresh|replace-all] [--no-remesh] [--write]
  mesh     <project> --layer <id|name|all> [--spacing 16] [--force] [--write]
  edit     <project> <ops.json> [--write]     Apply a JSON array of operations atomically
  op       <project> <operation> '<json>' [--write]   Apply one operation
  ops                                         List available batch operations

Exit codes: 0 ok, 1 usage error, 2 invalid project/rig, 3 file error, 4 operation failed.
Examples are in README.md.`;

class UsageError extends Error {}
const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith("--") && !a.includes("=")));
function option(name, fallback) { const i = args.indexOf(name); if (i < 0) return fallback; const v = args[i + 1]; if (v === undefined || v.startsWith("--")) throw new UsageError(name + " needs a value"); return v; }
const positional = (() => { const out = [], valued = new Set(["--out", "--order", "--spacing", "--mode", "--layer", "--set", "--scale", "--crop", "--background"]); for (let i = 1; i < args.length; i++) { if (valued.has(args[i])) { i++; continue; } if (!args[i].startsWith("--")) out.push(args[i]); } return out; })();
const json = flags.has("--json");
const print = x => console.log(typeof x === "string" ? x : JSON.stringify(x, null, 2));

async function load(target) {
  if (!target) throw new UsageError("Pass a project folder or model.json");
  const file = modelPath(target), p = await readProject(file);
  for (const n of p.migrationNotes) if (!json) console.error("migrated: " + n);
  return p;
}
async function save(p, model, label) {
  if (!flags.has("--write")) { if (!json) console.log("Dry run: no files changed. Add --write to save " + p.file + " (a backup is kept)."); return false; }
  await writeProject(p.file, model, { backup: true });
  if (!json) console.log((label || "Saved") + ": " + p.file + " (previous version in model.json.bak and backups/)");
  return true;
}
function parseValues(s) {
  const out = {};
  if (!s) return out;
  for (const part of s.split(",")) { const [k, v] = part.split("="); if (!k || !Number.isFinite(+v)) throw new UsageError("--set expects name=value pairs, e.g. headX=30,blinkL=1"); out[k.trim()] = +v; }
  return out;
}

const commands = {
  async inspect() {
    const file = positional[0]; if (!file) throw new UsageError("Pass a PSD path");
    const psd = readPSD(await fs.readFile(file)), order = (await import("./rig.mjs")).detectOrder(psd);
    if (json) return print({ width: psd.width, height: psd.height, depth: psd.depth, mode: psd.mode, order, layers: psd.layers.map(({ rgba, ...l }) => ({ ...l, part: A.classifyName(l.name, l.sourceGroups) })), skipped: psd.skipped, warnings: psd.warnings, unsupported: psd.unsupported });
    console.log(psd.width + " x " + psd.height + " · " + psd.mode + " " + psd.depth + "-bit · " + psd.layers.length + " raster layers · record order: " + order.order + " (" + order.reason + ")");
    for (const l of psd.layers) console.log("  " + l.name.padEnd(36) + (l.w + "x" + l.h).padStart(10) + (" @ " + l.x + "," + l.y).padEnd(14) + A.classifyName(l.name, l.sourceGroups).padEnd(14) + (l.hidden ? " hidden" : "") + (l.opacity < 1 ? " opacity " + l.opacity.toFixed(2) : "") + (l.clipping ? " clipped" : "") + (l.sourceGroups.length ? "  [" + l.sourceGroups.join("/") + "]" : ""));
    for (const s of psd.skipped) console.log("  skipped: " + s.name + " — " + s.reason);
    for (const u of psd.unsupported) console.warn("unsupported: " + u);
    for (const w of psd.warnings.filter(w => !w.startsWith("Skipped"))) console.warn("note: " + w);
  },
  async import() {
    const file = positional[0]; if (!file || file.startsWith("--")) throw new UsageError("Pass a layered PSD path");
    const out = path.resolve(option("--out", "output")), order = option("--order", "auto"), spacing = +option("--spacing", "32");
    if (!(spacing >= 3 && spacing <= 256)) throw new UsageError("--spacing must be 3..256");
    if (await exists(path.join(out, "model.json")) && !flags.has("--replace")) throw new ProjectError("Output already contains a project: " + out + ". Choose a new --out folder or pass --replace (a backup is kept).", "EXISTS");
    const psd = readPSD(await fs.readFile(file));
    const { model, records, orderInfo, rigReport } = rigPSD(psd, order, { spacing, autoRig: !flags.has("--no-autorig") });
    const report = validateModel(model); if (report.errors.length) throw new ProjectError(report.errors.join("\n"), "INVALID");
    await fs.mkdir(path.join(out, "textures"), { recursive: true });
    for (let i = 0; i < records.length; i++) { const l = records[i]; await fs.writeFile(path.join(out, model.layers[i].texture), encodePNG(l.rgba, l.w, l.h)); }
    await writeProject(path.join(out, "model.json"), model, { backup: true });
    if (json) return print({ out, layers: report.layers, triangles: report.triangles, order: orderInfo, rig: rigReport, warnings: model.warnings });
    console.log("Imported " + report.layers + " layers (" + report.triangles + " triangles) into " + out);
    console.log("Layer order: " + orderInfo.order + " (" + orderInfo.reason + ")");
    if (rigReport) console.log(rigReport.summary);
    for (const w of model.warnings) console.warn("note: " + w);
  },
  async info() {
    const { model, dir, missingTextures } = await load(positional[0]);
    const bindings = [...model.deformers, ...model.layers].reduce((s, o) => s + o.bindings.length, 0), generated = [...model.deformers, ...model.layers].reduce((s, o) => s + o.bindings.filter(b => b.generated).length, 0);
    const info = { dir, version: model.version, size: [model.width, model.height], layers: model.layers.length, hiddenLayers: model.layers.filter(l => l.hidden).length, deformers: model.deformers.length, warps: model.deformers.filter(d => d.type === "warp").length, parameters: model.parameters.length, bindings, generatedBindings: generated, clippedLayers: model.layers.filter(l => l.clip.length).length, triangles: model.layers.reduce((s, l) => s + l.mesh.indices.length / 3, 0), missingTextures };
    if (json) return print(info);
    for (const [k, v] of Object.entries(info)) console.log(k.padEnd(18) + (Array.isArray(v) ? v.join(v.length && typeof v[0] === "number" ? " x " : ", ") || "none" : v));
  },
  async layers() {
    const { model } = await load(positional[0]);
    const rows = model.layers.map((l, i) => ({ draw: i, id: l.id, name: l.name, part: A.classifyLayer(model, l).part, parent: l.parentId, hidden: !!l.hidden, opacity: l.opacity, clip: l.clip, vertices: l.mesh.vertices.length / 2, bindings: l.bindings.map(b => C.bindingParams(b).join("×")) }));
    if (json) return print(rows);
    for (const r of rows) console.log(String(r.draw).padStart(3) + " " + r.id.padEnd(11) + r.name.padEnd(34) + r.part.padEnd(14) + r.parent.padEnd(18) + String(r.vertices).padStart(5) + "v" + (r.hidden ? " hidden" : "") + (r.clip.length ? " clip→" + r.clip.join(",") : "") + (r.bindings.length ? "  " + r.bindings.join(" ") : ""));
  },
  async params() {
    const { model } = await load(positional[0]);
    const rows = model.parameters.map(p => ({ ...p, objects: [...model.deformers, ...model.layers].filter(o => o.bindings.some(b => C.bindingParams(b).includes(p.id))).length }));
    if (json) return print(rows);
    for (const p of rows) console.log(p.id.padEnd(12) + p.name.padEnd(44) + ("[" + p.min + ", " + p.max + "] default " + p.defaultValue).padEnd(26) + p.objects + " object(s)");
  },
  async parts() {
    const p = await load(positional[0]), { textures } = await loadTextures(p.dir, p.model), a = A.analyze(p.model, alphaProvider(textures));
    const rows = p.model.layers.map(l => ({ id: l.id, name: l.name, ...a.parts.get(l.id) }));
    if (json) return print({ parts: rows, issues: a.issues, info: a.info });
    for (const r of rows) console.log(r.id.padEnd(11) + r.name.padEnd(36) + (r.part + (r.manual ? "*" : "")).padEnd(16) + r.screenSide);
    for (const i of a.issues) console.warn(i.level + ": " + i.text);
    console.log("(* = manual assignment; change with: rigstudio op <project> setPart '{\"object\":\"<id>\",\"part\":\"iris\"}' --write)");
  },
  async validate() {
    const target = positional[0] || "output";
    let p;
    try { p = await load(target); }
    catch (e) { if (e instanceof ProjectError) { const r = { errors: [e.message], warnings: [] }; if (json) print(r); else console.error("INVALID: " + e.message); process.exitCode = EXIT.INVALID; return; } throw e; }
    const r = validateModel(p.model), { problems } = await loadTextures(p.dir, p.model);
    r.errors.push(...problems.map(x => "Texture problem: " + x));
    r.meshIssues = M.validateMeshes(p.model).map(i => i.level + ": " + i.text);
    if (json) print(r);
    else {
      console.log((r.errors.length ? "INVALID" : "OK") + " · " + r.layers + " layers · " + r.triangles + " triangles · " + p.model.deformers.length + " deformers · " + p.model.parameters.length + " parameters");
      for (const e of r.errors) console.error("error: " + e);
      for (const m of r.meshIssues) console.warn("mesh " + m);
      for (const w of r.warnings) console.warn("note: " + w);
    }
    if (r.errors.length) process.exitCode = EXIT.INVALID;
  },
  async render() {
    const p = await load(positional[0]), out = option("--out"); if (!out) throw new UsageError("--out <file.png> is required");
    const { renderModel } = await import("./raster.mjs"), { textures, problems } = await loadTextures(p.dir, p.model);
    for (const x of problems) console.warn("texture: " + x);
    const values = parseValues(option("--set", "")); for (const k of Object.keys(values)) if (!p.model.parameters.some(q => q.id === k)) throw new UsageError("Unknown parameter " + k);
    const crop = option("--crop") ? (() => { const [x, y, w, h] = option("--crop").split(",").map(Number); if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) throw new UsageError("--crop expects x,y,w,h"); return { x, y, w, h }; })() : undefined;
    const bgOpt = option("--background"), background = bgOpt ? [1, 3, 5].map(i => parseInt(bgOpt.replace("#", "").padEnd(6, "0").slice(i - 1, i + 1), 16)) : null;
    const img = renderModel(p.model, textures, { values, scale: +option("--scale", "0.5"), crop, background });
    await fs.writeFile(out, encodePNG(img.rgba, img.width, img.height));
    if (!json) console.log("Rendered " + img.width + "x" + img.height + " → " + path.resolve(out)); else print({ out: path.resolve(out), width: img.width, height: img.height, values });
  },
  async autorig() {
    const p = await load(positional[0]), mode = option("--mode", "fill");
    if (!["fill", "refresh", "replace-all"].includes(mode)) throw new UsageError("--mode must be fill, refresh or replace-all");
    const manual = A.manualBindingCount(p.model);
    if (mode === "replace-all" && manual && !flags.has("--yes")) throw new UsageError("replace-all would overwrite " + manual + " manual binding(s). Add --yes to confirm.");
    const { textures } = await loadTextures(p.dir, p.model);
    const { model, results } = O.apply(p.model, [{ op: "autoRig", mode, remesh: !flags.has("--no-remesh"), allowIncomplete: true }], { alphaOf: alphaProvider(textures) });
    const r = results[0].report;
    if (json) print(r); else { console.log(r.summary); for (const i of r.issues) console.warn(i.level + ": " + i.text); for (const i of r.info) console.log("info: " + i); for (const s of r.skipped.slice(0, 30)) console.log("kept: " + s); }
    if (r.ok === false) { process.exitCode = EXIT.INVALID; return; }
    await save(p, model, "Auto rig saved");
  },
  async mesh() {
    const p = await load(positional[0]), which = option("--layer"); if (!which) throw new UsageError("--layer <id|name|all> is required");
    const { textures } = await loadTextures(p.dir, p.model), spacing = +option("--spacing", "32");
    const targets = which === "all" ? p.model.layers.map(l => l.id) : [which];
    const ops = targets.map(object => ({ op: "remesh", object, spacing, force: flags.has("--force") }));
    const { model, results } = O.apply(p.model, ops, { alphaOf: alphaProvider(textures) });
    if (json) print(results); else for (const r of results) console.log(r.object + ": " + r.vertices + " vertices, " + r.triangles + " triangles");
    await save(p, model, "Meshes saved");
  },
  async edit() {
    const p = await load(positional[0]), opsFile = positional[1]; if (!opsFile) throw new UsageError("Pass an operations JSON file");
    let ops; try { ops = JSON.parse(await fs.readFile(opsFile, "utf8")); } catch (e) { throw new ProjectError("Cannot read operations file " + opsFile + ": " + e.message, "IO"); }
    const { textures } = ops.some?.(o => o?.op === "remesh" || o?.op === "autoRig") ? await loadTextures(p.dir, p.model) : { textures: new Map() };
    const { model, results, report } = O.apply(p.model, ops, { alphaOf: alphaProvider(textures) });
    const saved = await save(p, model);
    const summary = { operations: ops.length, errors: report.errors, layers: report.layers, triangles: report.triangles, saved, results: results.map(({ report: _r, ...x }) => x) };
    if (json || !flags.has("--quiet")) print(summary);
  },
  async op() {
    const p = await load(positional[0]), name = positional[1]; if (!name) throw new UsageError("Pass an operation name (see: rigstudio ops)");
    let body = {}; if (positional[2]) { try { body = JSON.parse(positional[2]); } catch (e) { throw new UsageError("Operation arguments must be JSON: " + e.message); } }
    const { textures } = name === "remesh" || name === "autoRig" ? await loadTextures(p.dir, p.model) : { textures: new Map() };
    const { model, results } = O.apply(p.model, [{ op: name, ...body }], { alphaOf: alphaProvider(textures) });
    const { report: _r, ...result } = results[0]; print(result);
    await save(p, model);
  },
  async ops() { print(O.names().join("\n")); },
};
commands.rig = commands.import;

async function main() {
  const command = args[0];
  if (!command || command === "help" || command === "--help" || command === "-h") { console.log(HELP); return; }
  if (command === "--version") { console.log(VERSION); return; }
  const fn = commands[command]; if (!fn) throw new UsageError("Unknown command \"" + command + "\". Run rigstudio help.");
  await fn();
}
main().catch(e => {
  const code = e instanceof UsageError ? EXIT.USAGE : e instanceof O.OpError || /^Operation \d+/.test(e.message) ? EXIT.OPERATION : e instanceof ProjectError ? (e.code === "IO" ? EXIT.IO : EXIT.INVALID) : e.code === "ENOENT" || e.code === "EACCES" || e.code === "EPERM" ? EXIT.IO : e.validation ? EXIT.INVALID : EXIT.OPERATION;
  if (json) console.log(JSON.stringify({ error: e.message, exitCode: code }));
  else console.error("Error: " + e.message + (code === EXIT.USAGE ? "\nRun rigstudio help for usage." : ""));
  process.exitCode = code;
});
