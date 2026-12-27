import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import { readFile, writeFile, mkdir, access, copyFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readPSD } from "../src/psd.mjs";
import { rigPSD, validate } from "../src/rig.mjs";
import { readProject, writeProject, TEXTURE_RE, ProjectError } from "../src/project.mjs";
import { encodePNG } from "../src/png.mjs";
import { RigCore as C } from "../src/engine.mjs";

import {stream} from './stream.mjs'
import {rename} from 'node:fs/promises'
const stopOutput=stream(assertSender)
const root = app.getAppPath();
const sampleDir = path.join(root, "output");
let win = null, projectDir = sampleDir, busy = false, dirty = false;
const userFile = name => path.join(app.getPath("userData"), name);
const statePath = () => userFile("last-project.json");
const autosavePath = () => userFile("autosave.json");
app.setAppUserModelId("com.rigstudio.desktop");
// Keep rendering for OBS when another window (OBS itself) covers Rig Studio.
// (disable-renderer-backgrounding / disable-background-timer-throttling were
// tried too: with them the editor fell to ~1 FPS, so they are not used.)
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

function assertSender(event) { if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error("Invalid request origin"); }
const isSample = dir => path.resolve(dir) === path.resolve(sampleDir);
async function exists(p) { try { await access(p); return true; } catch { return false; } }

// Load a project for the renderer. Textures become data URLs; missing ones are reported, not fatal.
async function loadProject(dir, { fromBackup = false } = {}) {
  const file = path.join(dir, fromBackup ? "model.json.bak" : "model.json");
  const p = await readProject(file);
  await attachTextures(dir, p.model);
  return { model: p.model, dir, missingTextures: p.missingTextures, migrationNotes: p.migrationNotes, fromBackup, isSample: isSample(dir) };
}

async function attachTextures(dir, model) {
  if (model.layers.length > 1000) throw Error("Project contains too many layers");
  for (const l of model.layers) {
    if (!TEXTURE_RE.test(l.texture)) throw Error("Invalid project texture path");
    try { l.previewURL = "data:image/png;base64," + (await readFile(path.join(dir, l.texture))).toString("base64"); }
    catch { l.previewURL = null; }
  }
}
async function recent(){
 try{return JSON.parse(await readFile(userFile('recent.json'),'utf8'))}catch{return []}
}
ipcMain.handle('studio:projects',async(e,index)=>{
 assertSender(e)
 const list=await recent()
 if(index===undefined)return list
 if(busy)return {cancelled:true}
 busy=true
 try{
 if(index==='textures'){
 if(isSample(projectDir))throw Error('Save a copy first')
 const pick=await dialog.showOpenDialog(win,{title:'Choose source textures folder',properties:['openDirectory']})
 if(pick.canceled)return {cancelled:true}
 const {model}=await readProject(path.join(projectDir,'model.json'))
 let count=0
 for(const l of model.layers){
 const dst=path.join(projectDir,l.texture),src=path.join(pick.filePaths[0],path.basename(l.texture))
 if(TEXTURE_RE.test(l.texture)&&!await exists(dst)&&await exists(src)){
 await copyFile(src,dst,1);count++
 }
 }
 if(!count)throw Error('No matching missing PNG files found')
 }else{
 if(!Number.isInteger(index)||!list[index])throw Error('Invalid recent project')
 await readProject(path.join(list[index],'model.json'))
 await selectProject(list[index])
 }
 return {cancelled:false}
 }finally{busy=false}
})
async function selectProject(dir) { projectDir = dir; await mkdir(app.getPath("userData"), { recursive: true }); await writeFile(statePath(), JSON.stringify({ dir }));
 if(!isSample(dir))await writeFile(userFile('recent.json'),JSON.stringify([dir,...(await recent()).filter(x=>x!==dir)].slice(0,10))); }
async function restoreProject() { try { const { dir } = JSON.parse(await readFile(statePath(), "utf8")); if (typeof dir === "string" && await exists(path.join(dir, "model.json"))) projectDir = dir; } catch { /* first run */ } }

async function recoveryInfo(dir) {
  try {
    const a = JSON.parse(await readFile(autosavePath(), "utf8"));
    if (path.resolve(a.dir) !== path.resolve(dir)) return null;
    const saved = isSample(dir) ? 0 : (await stat(path.join(dir, "model.json"))).mtimeMs;
    return a.time > saved ? { time: a.time } : null;
  } catch { return null; }
}

async function importPSD(order) {
  if (busy) return { cancelled: true };
  busy = true;
  try {
    if (!["auto", "top-first", "bottom-first"].includes(order)) throw Error("Invalid layer order");
    const pick = await dialog.showOpenDialog(win, { title: "Import layered character artwork", properties: ["openFile"], filters: [{ name: "Photoshop PSD", extensions: ["psd"] }] });
    if (pick.canceled || !pick.filePaths[0]) return { cancelled: true };
    const file = pick.filePaths[0], psd = readPSD(await readFile(file));
    const { model, records, orderInfo, rigReport } = rigPSD(psd, order);
    const report = validate(model); if (report.errors.length) throw Error(report.errors.join("; "));
    const folder = await dialog.showOpenDialog(win, { title: "Choose where to save the new rig project", properties: ["openDirectory", "createDirectory"] });
    if (folder.canceled || !folder.filePaths[0]) return { cancelled: true };
    const base = path.basename(file, path.extname(file)).replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 60) || "character";
    const dir = path.join(folder.filePaths[0], base + "-rig-" + Date.now());
    await mkdir(path.join(dir, "textures"), { recursive: true });
    for (let i = 0; i < records.length; i++) { const l = records[i]; await writeFile(path.join(dir, model.layers[i].texture), encodePNG(l.rgba, l.w, l.h)); }
    await writeProject(path.join(dir, "model.json"), model, { backup: false });
    await selectProject(dir);
    return { cancelled: false, dir, layers: report.layers, triangles: report.triangles, order: orderInfo, skipped: psd.skipped, unsupported: psd.unsupported, rigSummary: rigReport?.summary, warnings: model.warnings };
  } finally { busy = false; }
}
async function chooseExisting() {
  if (busy) return { cancelled: true };
  busy = true;
  try {
    const pick = await dialog.showOpenDialog(win, { title: "Open a Rig Studio model.json", properties: ["openFile"], filters: [{ name: "Rig Studio model", extensions: ["json"] }] });
    if (pick.canceled || !pick.filePaths[0]) return { cancelled: true };
    if (path.basename(pick.filePaths[0]) !== "model.json") throw Error("Choose the model.json file produced by Rig Studio");
    const dir = path.dirname(pick.filePaths[0]);
    try { await readProject(path.join(dir, "model.json")); }
    catch (e) {
      if (e instanceof ProjectError && (e.code === "CORRUPT" || e.code === "INVALID") && await exists(path.join(dir, "model.json.bak"))) {
        const r = await dialog.showMessageBox(win, { type: "error", buttons: ["Open backup", "Cancel"], defaultId: 0, cancelId: 1, message: "This project could not be opened.", detail: e.message + "\n\nOpen the automatic backup (model.json.bak) instead? The damaged file is not changed until you save." });
        if (r.response !== 0) return { cancelled: true };
        await selectProject(dir); return { cancelled: false, dir, fromBackup: true };
      }
      throw e;
    }
    await selectProject(dir); return { cancelled: false, dir };
  } finally { busy = false; }
}

let openFromBackup = false;
ipcMain.handle("rig:load", async e => {
  assertSender(e);
  try {
    const result = await loadProject(projectDir, { fromBackup: openFromBackup }); openFromBackup = false;
    result.recovery = await recoveryInfo(projectDir);
    return result;
  } catch (err) { throw new Error("Could not load project: " + err.message); }
});
ipcMain.handle("rig:import", async (e, order) => { assertSender(e); return importPSD(order); });
ipcMain.handle("rig:open", async e => { assertSender(e); const r = await chooseExisting(); if (r.fromBackup) openFromBackup = true; return r; });
ipcMain.handle("rig:sample", async e => { assertSender(e); if (busy) return { cancelled: true }; await selectProject(sampleDir); return { cancelled: false }; });
ipcMain.handle("rig:recover", async e => {
  assertSender(e);
  const a = JSON.parse(await readFile(autosavePath(), "utf8"));
  if (path.resolve(a.dir) !== path.resolve(projectDir)) throw Error("The autosave belongs to a different project");
  const model = C.upgrade(a.model);
  await attachTextures(projectDir, model);
  return { model, time: a.time };
});
ipcMain.handle("rig:discard-autosave", async e => { assertSender(e); await rm(autosavePath(), { force: true }); });
ipcMain.handle("rig:autosave", async (e, model) => {
  assertSender(e);
  const clean = JSON.parse(JSON.stringify(model, (k, v) => k === "previewURL" ? undefined : v));
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(autosavePath() + ".tmp", JSON.stringify({ dir: projectDir, time: Date.now(), model: clean }));
  for(let i=2;i>=0;i--)await copyFile(autosavePath()+(i?'.'+i:''),autosavePath()+'.'+(i+1)).catch(()=>{})
  await rename(autosavePath()+'.tmp',autosavePath());
  return { time: Date.now() };
});
ipcMain.handle("rig:reveal", async e => { assertSender(e); shell.openPath(projectDir); });
ipcMain.on("rig:dirty", (e, value) => { assertSender(e); dirty = value === true; });

// Save without embedding texture data; never modify the installed sample.
ipcMain.handle("rig:save", async (e, model, saveAs) => {
  assertSender(e); if (busy) return { cancelled: true }; busy = true;
  try {
    const report = validate(model); if (report.errors.length) throw Error(report.errors.join("; "));
    for (const l of model.layers) { if (!TEXTURE_RE.test(l.texture)) throw Error("Invalid texture mapping on " + l.id); delete l.previewURL; }
    let dir = projectDir;
    if (saveAs || isSample(dir)) {
      const pick = await dialog.showOpenDialog(win, { title: "Choose a parent folder for your saved rig", properties: ["openDirectory", "createDirectory"] });
      if (pick.canceled || !pick.filePaths[0]) return { cancelled: true };
      dir = path.join(pick.filePaths[0], "RigStudio-project-" + Date.now());
      await mkdir(path.join(dir, "textures"), { recursive: true });
      const missing = [];
      for (const l of model.layers) { try { await copyFile(path.join(projectDir, l.texture), path.join(dir, l.texture)); } catch { missing.push(l.texture); } }
      if (missing.length) await writeFile(path.join(dir, "MISSING-TEXTURES.txt"), "These textures were missing in the source project and could not be copied:\n" + missing.join("\n"));
    }
    await writeProject(path.join(dir, "model.json"), model, { backup: true });
    await selectProject(dir); dirty = false;
    await rm(autosavePath(), { force: true });
    return { cancelled: false, dir };
  } finally { busy = false; }
});

async function createWindow() {
  await restoreProject();
  win = new BrowserWindow({ width: 1500, height: 920, minWidth: 980, minHeight: 620, show: false, title: "Rig Studio", backgroundColor: "#181720", webPreferences: { backgroundThrottling:false, preload: path.join(root, "desktop", "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.webContents.on('render-process-gone',()=>stopOutput())
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event, url) => { if (url !== pathToFileURL(path.join(root, "web", "index.html")).href) event.preventDefault(); });
  win.webContents.on('did-start-loading',stopOutput)
  win.once("ready-to-show", () => win.show());
  win.on("close", event => { if (dirty && dialog.showMessageBoxSync(win, { type: "warning", buttons: ["Keep editing", "Discard changes"], defaultId: 0, cancelId: 0, message: "Your rig contains unsaved changes.", detail: "An autosave is kept and will be offered the next time you open this project." }) === 0) event.preventDefault(); });
  win.on("closed", () => { stopOutput(); win = null; dirty = false; });
  Menu.setApplicationMenu(null);
  await win.loadFile(path.join(root, "web", "index.html"));
}
app.whenReady().then(createWindow).catch(e => { dialog.showErrorBox("Rig Studio startup error", e.message); app.quit(); });
app.on("activate", () => { if (!win) createWindow(); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
