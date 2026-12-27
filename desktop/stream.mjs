import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  app,
  BrowserWindow,
  ipcMain,
  clipboard,
  globalShortcut,
} from "electron";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
// The OBS / output page draws the avatar itself with the editor's WebGL
// renderer (web/renderer.js + web/output.js). Rig Studio sends the mesh and
// textures once, then only deformed vertex positions per frame, so no frame is
// ever read back from the GPU or encoded as an image.
const PAGE = (token) => `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent;-webkit-app-region:drag}canvas{position:absolute;inset:0;width:100vw;height:100vh;object-fit:contain;display:block}</style><canvas id="bg"></canvas><canvas id="gl"></canvas><script src="${token}/renderer.js"></script><script src="${token}/output.js"></script>`;
// Wire format: [u8 type, 3 zero bytes][u32 LE length][payload].
const TYPES = { setup: 1, tex: 2, bg: 3, frame: 4 };
function packet(type, payload) {
  const body = typeof payload === "string" ? Buffer.from(payload, "utf8") : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  const h = Buffer.alloc(8);
  h[0] = TYPES[type];
  h.writeUInt32LE(body.length, 4);
  return [h, body];
}
export function stream(assertSender) {
  let server,
    url,
    out,
    last,
    setup = null,
    ticker = null,
    textures = new Map(),
    bg = null,
    clients = new Set();
  function write(res, pk) {
    res.write(pk[0]);
    res.write(pk[1]);
  }
  // Frames are dropped for a client that is behind, so latency never builds up;
  // setup, textures and background are always delivered.
  function pushFrame(res, pk) {
    if (res.writableLength > 4 * pk[1].length + 65536) return;
    write(res, pk);
  }
  function greet(res) {
    if (!setup) return;
    write(res, setup);
    for (const t of textures.values()) write(res, t);
    if (bg) write(res, bg);
    if (last) write(res, last);
  }
  function stop(clearKeys = true) {
    out?.destroy();
    out = null;
    clearInterval(ticker);
    ticker = null;
    for (const res of clients) res.end();
    clients.clear();
    server?.close();
    server?.closeAllConnections();
    server = null;
    last = null;
    setup = null;
    textures.clear();
    bg = null;
    url = null;
    if (clearKeys) globalShortcut.unregisterAll();
  }
  ipcMain.handle("studio:output", async (e, action, opts) => {
    assertSender(e);
    if (action === "stop") return stop(false);
    if (action === "rotate") stop(false);
    if (!["keys", "rotate", "window", "copy"].includes(action))
      throw Error("Unknown output action");
    if (
      action === "window" &&
      ![opts.width, opts.height].every(
        (x) => Number.isInteger(x) && x >= 64 && x <= 4096,
      )
    )
      throw Error("Invalid output size");
    if (action === "keys") {
      globalShortcut.unregisterAll();
      return opts.filter((key) => {
        if (!/^[a-z0-9]$/i.test(key)) return true;
        return !globalShortcut.register("Control+Alt+" + key, () => {
          if (!e.sender.isDestroyed()) e.sender.send("studio:key", key);
        });
      });
    }
    if (!server) {
      const file = path.join(app.getPath("userData"), "obs-link.json");
      let link = {};
      if (action !== "rotate")
        try {
          link = JSON.parse(readFileSync(file, "utf8"));
        } catch {}
      const token =
        "/" + (/^[a-f0-9-]{36}$/.test(link.token) ? link.token : randomUUID());
      server = createServer((req, res) => {
        res.setHeader("Cache-Control", "no-store");
        if (!url || req.headers.host !== new URL(url).host) {
          res.writeHead(403);
          return res.end();
        }
        if (req.url === token) {
          res.setHeader("Content-Type", "text/html");
          res.end(PAGE(token));
        } else if (req.url === token + "/renderer.js" || req.url === token + "/output.js") {
          res.setHeader("Content-Type", "text/javascript");
          res.end(readFileSync(path.join(app.getAppPath(), "web", req.url.slice(token.length + 1))));
        } else if (req.url === token + "/stream") {
          res.writeHead(200, { "Content-Type": "application/octet-stream" });
          res.socket?.setNoDelay(true);
          clients.add(res);
          res.on("close", () => clients.delete(res));
          greet(res);
        } else {
          res.writeHead(404);
          res.end();
        }
      });
      await new Promise((resolve, reject) =>
        server
          .once("error", (err) => {
            if (err.code === "EADDRINUSE")
              server.once("error", reject).listen(0, "127.0.0.1", resolve);
            else reject(err);
          })
          .listen(
            Number.isInteger(link.port) &&
              link.port > 1024 &&
              link.port <= 65535
              ? link.port
              : 0,
            "127.0.0.1",
            resolve,
          ),
      );
      url = "http://127.0.0.1:" + server.address().port + token;
      writeFileSync(
        file,
        JSON.stringify({ token: token.slice(1), port: server.address().port }),
      );
    }
    // While output is on, drive the editor from here: Chromium limits a hidden
    // or minimised window's timers to 1 per second, which froze OBS at 1 FPS.
    if (!ticker)
      ticker = setInterval(() => {
        if (!e.sender.isDestroyed()) e.sender.send("studio:tick");
      }, 1000 / 120);
    if (action === "copy" || action === "rotate") clipboard.writeText(url);
    if (action === "window") {
      if (!out) {
        out = new BrowserWindow({
          width: opts.width,
          height: opts.height,
          frame: false,
          transparent: true,
          resizable: true,
          autoHideMenuBar: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        });
        out.on("closed", () => (out = null));
        out.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        out.webContents.on("will-navigate", (e) => e.preventDefault());
        await out.loadURL(url);
      }
      out.setAlwaysOnTop(!!opts.top);
      out.setContentSize(opts.width, opts.height);
    }
    return url;
  });
  ipcMain.on("studio:out", (e, type, data) => {
    assertSender(e);
    if (!server || !Object.hasOwn(TYPES, type)) return;
    if (type === "frame" ? !(data instanceof Uint8Array) || data.length > 64e6 : typeof data !== "string" || data.length > 256e6) return;
    const pk = packet(type, data);
    if (type === "setup") {
      setup = pk;
      textures.clear();
      bg = last = null;
    } else if (type === "tex") textures.set(/^{"id":("(?:[^"\\]|\\.)*")/.exec(data)?.[1], pk);
    else if (type === "bg") bg = pk;
    else last = pk;
    for (const res of clients) type === "frame" ? pushFrame(res, pk) : write(res, pk);
  });
  return stop;
}
