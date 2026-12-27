import { app, BrowserWindow, dialog } from "electron";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const dir = fs.mkdtempSync(path.resolve("smoke-"));
const audioPath = path.join(dir, "tone.wav");
const wav = Buffer.alloc(44 + 96000);
wav.write("RIFF");
wav.writeUInt32LE(wav.length - 8, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(48000, 24);
wav.writeUInt32LE(96000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(96000, 40);
for (let i = 0; i < 48000; i++)
  wav.writeInt16LE(
    Math.round(9500 * Math.sin((i * Math.PI * 880) / 48000)),
    44 + 2 * i,
  );
fs.writeFileSync(audioPath, wav);
const clip = path.join(dir, "test.y4m");
fs.writeFileSync(clip, "YUV4MPEG2 W320 H240 F30:1 Ip A1:1 C420jpeg\n");
for (let i = 0; i < 30; i++) {
  fs.appendFileSync(clip, "FRAME\n");
  fs.appendFileSync(clip, Buffer.alloc(320 * 240, 65 + i));
  fs.appendFileSync(clip, Buffer.alloc(320 * 120, 128));
}
app.commandLine.appendSwitch("use-file-for-fake-video-capture", clip);
app.commandLine.appendSwitch("use-file-for-fake-audio-capture", audioPath);
app.commandLine.appendSwitch("use-fake-device-for-media-stream");
app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
app.setPath("userData", dir);
const root = process.env.STUDIO_TEST_ASAR
  ? path.resolve("dist/0.8.9/win-unpacked/resources/app.asar")
  : process.cwd();
app.getAppPath = () => root;
const log = (...x) => fs.appendFileSync("smoke.log", x.join(" ") + "\n");
fs.writeFileSync("smoke.log", "");
let errors = 0;
app.on("browser-window-created", (_, w) => {
  w.webContents.on("console-message", (_, d) => {
    if (d.level === "error") {
      log(d.message);
      errors++;
    }
  });
});
setTimeout(() => {
  log("timeout");
  app.exit(1);
}, 65000);
async function run() {
  try {
    const { pathToFileURL } = await import("node:url");
    await import(pathToFileURL(path.join(root, "desktop/main.mjs")).href);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // Poll instead of a fixed pause: the test shares the desktop with whatever
    // else is running, so UI updates can take longer than a fixed wait.
    const until = async (expr, ms = 3000) => { const end = Date.now() + ms; for (;;) { if (await w.webContents.executeJavaScript(expr)) return true; if (Date.now() > end) return false; await wait(50); } };
    await wait(3500);
    const w = BrowserWindow.getAllWindows()[0],
      js = (s) => w.webContents.executeJavaScript(s);
    // The real mouse must not reach the test window (it shares the desktop);
    // sendInputEvent below goes straight to the page and still works.
    w.setIgnoreMouseEvents(true);
    log("editor loaded", process.pid);
    await js(
      `const labPanel=[...document.querySelectorAll("details")].find(d=>d.querySelector("summary")?.textContent.includes("Rig Test"));labPanel.open=true;const labClick=name=>[...labPanel.querySelectorAll('button')].find(b=>b.textContent===name).click();labClick("Scan");labClick("Play / pause")`,
    );
    await wait(450);
    log(await js('labPanel.querySelector("pre").textContent.slice(0,110)'));
    assert(await js('labPanel.textContent.includes("Frame ")'));
    await js('labClick("Stop");labPanel.open=false');
    log("Rig Test playback and scan passed");
    // Mouth shapes (0.7.6): hold a vowel, then cycle vowels.
    await js('labPanel.open=true;[...labPanel.querySelectorAll("button")].find(b=>b.textContent==="A").click()');
    assert(await until('labPanel.textContent.includes("Holding mouth shape A")'), "mouth shape A is held");
    const shotA = (await w.webContents.capturePage()).toBitmap();
    await js('[...labPanel.querySelectorAll("button")].find(b=>b.textContent==="M/B/P").click()');
    await wait(300);
    const shotM = (await w.webContents.capturePage()).toBitmap();
    let mouthDiff = 0; for (let i = 0; i < shotA.length; i += 4) if (Math.abs(shotA[i] - shotM[i]) + Math.abs(shotA[i + 1] - shotM[i + 1]) > 24) mouthDiff++;
    log("mouth shapes A vs M/B/P: pixels changed", mouthDiff);
    assert(mouthDiff > 300, "A and M/B/P look different");
    assert(await js('[...labPanel.querySelectorAll("select option")].some(o=>o.textContent==="Vowel cycle")'), "vowel cycle sequence listed");
    await js('labClick("Stop");labPanel.open=false');
    log("mouth shapes passed");
    // Physics preview: after the head slider stops, the hair keeps moving, then settles.
    assert(await js(`document.getElementById("physics").checked && !!document.querySelector('input[aria-label="Head turn"]')`), "physics toggle and Head turn slider present");
    const swing = (v) => js(`(()=>{const s=document.querySelector('input[aria-label="Head turn"]');s.value=${v};s.dispatchEvent(new Event("input",{bubbles:true}))})()`);
    for (let i = 0; i <= 6; i++) { await swing(i * 5); await wait(16); }
    const shot = async () => (await w.webContents.capturePage()).toBitmap();
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 24) n++; return n; };
    const s1 = await shot(); await wait(120); const s2 = await shot();
    await wait(2500); const s3 = await shot(); await wait(300); const s4 = await shot();
    const bounce = diff(s1, s2), rest = diff(s3, s4);
    log("physics preview: pixels changing after release", bounce, "after settling", rest);
    // Settled = under 1% of the initial motion. The window now animates in real
    // time even when covered (CalculateNativeWinOcclusion is off), so the spring
    // tail is still faintly visible after 2.5 s.
    assert(bounce > 200 && rest < Math.max(50, bounce / 100), "hair should bounce, then settle");
    await swing(0); await wait(2500);
    const layers = await js(
      "rigStudio.load().then(r=>r.model.layers.map(l=>l.id))",
    );
    const layer = await js(
      'Array.from(document.querySelectorAll(".node")).find(n=>' +
        JSON.stringify(layers) +
        ".includes(n.dataset.id)).dataset.id",
    );
    await js(
      'document.querySelector(".node[data-id=\\"' +
        layer +
        '\\"]").click();document.querySelector("[data-mode=mesh]").click();document.querySelector(".weightTools").open=true',
    );
    await wait(250);
    const coords = await js(
      'document.querySelector(".weightTools input").value=500; document.querySelector(".weightTools input").dispatchEvent(new Event("change")); const ov=document.querySelector("#overlay"),rect=ov.getBoundingClientRect(); ({x:Math.round(rect.left+rect.width/2),y:Math.round(rect.top+rect.height/2)})',
    );
    for (const type of ["mouseMove", "mouseDown", "mouseUp"])
      w.webContents.sendInputEvent({
        ...coords,
        type,
        button: "left",
        clickCount: 1,
      });
    await wait(300);
    assert(await js('!document.getElementById("undo").disabled'));
    await js(
      'document.getElementById("undo").click();document.getElementById("redo").click()',
    );
    if (process.env.STUDIO_DIALOG_TEST) {
      const result = await js("rigStudio.openProject()");
      assert(result.cancelled);

      log("native Open dialog cancellation passed");
    }
    dialog.showOpenDialog = async () => ({ filePaths: [dir] });
    await js('document.getElementById("save-as").click()');
    await wait(1000);
    const project = await js("rigStudio.load().then(r=>r.dir)");
    assert(project.startsWith(dir));
    const saved = JSON.parse(fs.readFileSync(path.join(project, "model.json")));
    assert(
      saved.layers.some((l) =>
        l.mesh.weights?.some((w) => w && Object.keys(w).length),
      ),
    );
    log("weight painting, undo/redo and save as passed");
    // Manual rigging: Quick Rig wizard, Auto-key and Set part, through the real UI.
    {
      const nodeOf = (name) => `[...document.querySelectorAll(".node")].find(n=>n.querySelector(".name")?.textContent===${JSON.stringify(name)})`;
      const center = () => js('(()=>{const r=document.querySelector("#overlay").getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()');
      const dragDown = async (dy) => {
        const c = await center();
        w.webContents.sendInputEvent({ ...c, type: "mouseMove" });
        w.webContents.sendInputEvent({ ...c, type: "mouseDown", button: "left", clickCount: 1 });
        for (let i = 1; i <= 6; i++) { w.webContents.sendInputEvent({ x: c.x, y: c.y + Math.round((dy * i) / 6), type: "mouseMove", button: "left" }); await wait(30); }
        w.webContents.sendInputEvent({ x: c.x, y: c.y + dy, type: "mouseUp", button: "left", clickCount: 1 });
        await wait(250);
      };
      await js('document.querySelector(".weightTools").open=false;document.getElementById("autokey").checked=true');
      await js(nodeOf("Eye_ViewLeft_UpperLid") + ".click()");
      await js('document.getElementById("quick-rig").click()');
      await wait(300);
      const choice = await js('document.querySelector("#form-dialog select").value');
      log("quick rig suggestion for the upper lid:", choice);
      assert(/^blink/.test(choice), "Quick Rig suggests a blink parameter for an eyelid");
      await js('document.getElementById("form-ok").click()');
      await wait(400);
      assert(await until('!document.getElementById("wizard").hidden && document.getElementById("wizard").textContent.includes("Step 1 of 1")'), "wizard shows its step");
      assert(await js('document.getElementById("mode-banner").textContent.includes("KEYFORM")'), "wizard puts the editor in keyform editing");
      await js('document.getElementById("fit-selected").click();document.getElementById("brush-radius").value=400');
      await wait(250);
      await dragDown(40);
      fs.writeFileSync(path.join(dir, "quick-rig.png"), (await w.webContents.capturePage()).toPNG());
      await js('[...document.querySelectorAll("#wizard button")].find(b=>b.textContent.includes("Finish")).click()');
      await wait(3200);
      assert(await until('document.getElementById("wizard").hidden'), "wizard closes after Finish");
      // Auto-key: move Head turn, then drag the mouth: a headX keyform is created there.
      await js('document.querySelector("[data-mode=preview]").click()');
      await js(nodeOf("Mouth_LowerLip") + ".click()");
      await js(`(()=>{const s=document.querySelector('input[aria-label="Head turn"]');s.value=20;s.dispatchEvent(new Event("input",{bubbles:true}))})()`);
      await js('document.querySelector("[data-mode=mesh]").click();document.querySelector("[data-tool=brush]").click();document.getElementById("fit-selected").click()');
      await wait(250);
      await dragDown(25);
      if (!(await until('document.getElementById("mode-banner").textContent.includes("KEYFORM")'))) {
        fs.writeFileSync(path.join(dir, "autokey-fail.png"), (await w.webContents.capturePage()).toPNG());
        log("DEBUG", await js('JSON.stringify({mode:document.querySelector("[data-mode].active,[data-mode][aria-pressed=true]")?.dataset.mode, tool:document.querySelector("[data-tool].active,[data-tool][aria-pressed=true]")?.dataset.tool, head:document.querySelector(\'input[aria-label="Head turn"]\').value, banner:document.getElementById("mode-banner").textContent.slice(0,60), size:[innerWidth,innerHeight,devicePixelRatio], ov:(()=>{const r=document.querySelector("#overlay").getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()})'), dir);
      }
      assert(await js('document.getElementById("mode-banner").textContent.includes("KEYFORM")'), "auto-key switched to keyform editing");
      // Set part through the context menu.
      await js(nodeOf("Blush_ViewLeft") + '.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,clientX:200,clientY:200}))');
      await wait(150);
      await js('[...document.querySelectorAll("#menu button")].find(b=>b.textContent.startsWith("Set part")).click()');
      await wait(300);
      await js('const ps=document.querySelectorAll("#form-dialog select");ps[0].value="faceDetail";ps[1].value="viewLeft";document.getElementById("form-ok").click()');
      await wait(300);
      await js('document.getElementById("save").click()');
      await wait(1000);
      const m = JSON.parse(fs.readFileSync(path.join(project, "model.json")));
      const L = (n) => m.layers.find((l) => l.name === n);
      const moved = (b) => b && b.keys.some((k) => Object.values(k.pose.vertices || {}).some(([a, c]) => Math.hypot(a, c) > 1));
      const lid = L("Eye_ViewLeft_UpperLid"), lip = L("Mouth_LowerLip");
      assert(moved(lid.bindings.find((b) => b.parameterId === choice && !b.generated)), "Quick Rig keyform was sculpted and saved");
      assert(moved(lip.bindings.find((b) => b.parameterId === "headX" && b.keys.some((k) => Math.abs(k.value - 20) < 0.5 && moved({ keys: [k] })))), "Auto-key keyform at Head turn = 20 was sculpted and saved");
      assert.equal(m.settings.layerMapping[L("Blush_ViewLeft").id].part, "faceDetail", "Set part saved");
      log("Quick Rig, Auto-key and Set part passed");
    }

    await js('document.querySelector("#live").click()');
    await wait(1300);
    assert(await js('!!document.querySelector(".liveCanvas")'));
    await js(
      'createDevices(document.createElement("video"),{}, {},()=>Motion.defaults()).tracker().then(t=>{t.close();return true})',
    );
    log("tracker loaded");
    await js(`const choose=(name)=>[...document.querySelectorAll('button')].find(b=>b.textContent===name).click()
choose('Face')
choose('Test blink')
const blinkLabel=[...document.querySelectorAll('button')].find(b=>b.textContent==='Test blink').nextSibling
let closedBoth=false
const observer=new MutationObserver(()=>{if(blinkLabel.textContent.includes('L 100% · R 100%'))closedBoth=true})
observer.observe(blinkLabel,{childList:true})
document.querySelectorAll('.studioTools pre')[1].parentNode.open=true
true`);
    assert(
      await js(
        '(c=>!c.style.transform.includes("scale(")&&c.width>=c.clientWidth)(document.querySelector(".liveCanvas"))',
      ),
    );
    await wait(450);
    assert(await js("observer.disconnect();closedBoth"));
    log("Test blink reached both closed keys");
    await js('choose("Reset view");choose("Natural");true');

    await js(
      '(async()=>{for(const b of document.querySelectorAll(".studioTools button"))if(b.textContent==="Start")await b.onclick();return true})()',
    );
    await wait(1200);
    for (let i = 0; i < 24; i++) {
      if (
        await js(
          'document.querySelector(".studioTools video").readyState>=2&&document.querySelector(".studioTools meter").value>0',
        )
      )
        break;
      await wait(250);
    }
    log(
      await js(
        'document.querySelector(".studioTools video").parentNode.nextSibling.textContent',
      ),
    );
    assert(
      await js('document.querySelector(".studioTools video").readyState>=2'),
    );
    assert(await js('document.querySelector(".studioTools meter").value>0'));
    await js('window.dispatchEvent(new KeyboardEvent("keydown",{key:"1"}))');
    await wait(200);
    assert(
      await js(
        '[...document.querySelectorAll(".studioTools button.primary")].some(b=>b.textContent==="Happy")',
      ),
    );
    log("synthetic media and Happy hotkey passed");
    log(
      await js(
        'document.querySelectorAll(".studioTools pre")[1].textContent.split("\\n")[0]',
      ),
    );
    await js('choose("Freeze pose");choose("Resume");true');

    await js(
      'const bg=[...document.querySelectorAll(".studioTools select")].find(n=>n.value==="Transparent");bg.value="Green";bg.onchange()',
    );
    await wait(300);
    assert(
      await js(
        'document.querySelector(".liveCanvas").getContext("2d").getImageData(...document.querySelector(".liveCanvas").dataset.frame.split(",").map(n=>+n+2),1,1).data[1]===255',
      ),
    );
    await js('bg.value="Transparent";bg.onchange()');
    await wait(300);
    assert(
      await js(
        'document.querySelector(".liveCanvas").getContext("2d").getImageData(...document.querySelector(".liveCanvas").dataset.frame.split(",").map(n=>+n+2),1,1).data[3]===0',
      ),
    );
    log("green and transparent corners passed");
    // Sharp zoomed preview and mouse follow (no face in the synthetic video).
    await js(`[...document.querySelectorAll(".frameBar button")].find(b=>b.textContent==="Face").click()`);
    await wait(500);
    fs.writeFileSync(path.join(dir, "live-face.png"), (await w.webContents.capturePage()).toPNG());
    assert(await js(`document.querySelector(".liveCanvas").width >= document.querySelector(".liveCanvas").clientWidth`), "preview renders at screen resolution");
    const box = await js(`(()=>{const r=document.querySelector(".liveCanvas").getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()`);
    const move = (fx) => w.webContents.sendInputEvent({ type: "mouseMove", x: Math.round(box[0] + box[2] * fx), y: Math.round(box[1] + box[3] * 0.4) });
    const grab = async () => (await w.webContents.capturePage()).toBitmap();
    await move(0.05); await wait(1500); const left = await grab();
    fs.writeFileSync(path.join(dir, "follow-left.png"), (await w.webContents.capturePage()).toPNG());
    await move(0.95); await wait(1500); const right = await grab();
    fs.writeFileSync(path.join(dir, "follow-right.png"), (await w.webContents.capturePage()).toPNG());
    let changed = 0; for (let i = 0; i < left.length; i += 4) if (Math.abs(left[i] - right[i]) + Math.abs(left[i + 1] - right[i + 1]) > 24) changed++;
    log("mouse follow: pixels changed between left and right pointer", changed, "shots in", dir);
    assert(changed > 2000, "head should follow the mouse");
    await js(`[...document.querySelectorAll(".frameBar button")].find(b=>b.textContent==="Reset view").click()`);
    await js(
      '[...document.querySelectorAll("button")].find(b=>b.textContent==="Open / resize window").click()',
    );
    await wait(1500);
    const out = BrowserWindow.getAllWindows().find((x) => x !== w);
    assert(out);
    assert(
      await out.webContents.executeJavaScript(
        "new Promise(r=>setTimeout(()=>r(document.querySelector('canvas').width===1280),800))",
      ),
    );
    {
      // OBS output frame rate (0.7.4 encoded WebP per frame and managed ~6 FPS).
      const n0 = await out.webContents.executeJavaScript("shown");
      await wait(2000);
      const fps = ((await out.webContents.executeJavaScript("shown")) - n0) / 2;
      log("OBS output fps", fps);
      assert(fps >= 20, "OBS output should reach at least 20 FPS, got " + fps);
    }
    const oldURL = out.webContents.getURL();
    log("output ok");
    await js('document.querySelector("#live").click()');
    await wait(200);
    await js('document.querySelector("#live").click()');
    await js(
      '[...document.querySelectorAll("button")].find(b=>b.textContent==="Open / resize window").click()',
    );
    await wait(900);
    assert.equal(BrowserWindow.getAllWindows().length, 2);
    assert.equal(
      BrowserWindow.getAllWindows()
        .find((x) => x !== w)
        .webContents.getURL(),
      oldURL,
    );
    log("output reopened with stable URL");
    BrowserWindow.getAllWindows()
      .find((x) => x !== w)
      .close();
    await js('document.querySelector("#live").click()');
    assert(!w.isDestroyed());
    await js('document.getElementById("save").click()');
    await wait(800);
    dialog.showOpenDialog = async () => ({
      filePaths: [path.join(project, "model.json")],
    });
    await js("rigStudio.openProject()");
    assert(await js("rigStudio.load().then(r=>r.model.live.version===1)"));
    log("live settings round trip passed");
    const { writePSD } = await import("./tests/helpers/psd-writer.mjs");
    const psd = path.join(dir, "test.psd");
    fs.writeFileSync(
      psd,
      writePSD({
        width: 100,
        height: 100,
        order: "top-first",
        layers: [
          {
            name: "Face_Base",
            x: 0,
            y: 0,
            w: 90,
            h: 90,
            color: [80, 140, 170, 255],
          },
        ],
      }),
    );
    dialog.showOpenDialog = async (_, opts) => ({
      filePaths: [opts.properties.includes("openFile") ? psd : dir],
    });
    assert.equal((await js('rigStudio.importPSD("auto")')).layers, 1);
    const recent = await js("rigStudio.projects()");
    assert(recent.includes(project));
    await js("rigStudio.projects(" + recent.indexOf(project) + ")");
    log("PSD import and recent projects passed");
    dialog.showOpenDialog = async () => ({ canceled: true });
    assert((await js("rigStudio.openProject()")).cancelled);
    assert((await js('rigStudio.importPSD("auto")')).cancelled);
    await js("rigStudio.load().then(({model})=>rigStudio.autosave(model))");
    w.webContents.on("dom-ready", () => js("window.confirm=()=>true;true"));
    await new Promise((resolve) => {
      w.webContents.once("render-process-gone", resolve);
      w.webContents.forcefullyCrashRenderer();
    });

    await w.loadFile(path.join(root, "web/index.html"), {
      query: { test: "1" },
    });
    await wait(900);
    assert(await js("rigStudio.load().then(r=>!!r.recovery)"));
    log("autosave recovery detected");
    assert(
      await js(`rigStudio.recover().then(async ({model})=>{
      for(const layer of model.layers){
        if(!layer.previewURL)return false;
        const img=new Image();img.src=layer.previewURL;await img.decode()
      }
      return model.layers.length>0
    })`),
    );
    assert(
      await js(
        '!document.getElementById("warnings").textContent.includes("Missing texture")',
      ),
    );
    log("Recovered textures decoded without missing layer warnings");
    await js("rigStudio.recover().then(r=>rigStudio.discardAutosave())");
    log("errors", errors);
    app.exit(errors ? 1 : 0);
  } catch (e) {
    log(e.stack);
    app.exit(1);
  }
}
run();
