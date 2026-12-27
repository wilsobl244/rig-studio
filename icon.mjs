import { encodePNG } from "./src/png.mjs";
import fs from "node:fs";
fs.mkdirSync("build", { recursive: true });
const b = Buffer.alloc(256 * 256 * 4);
for (let y = 0; y < 256; y++)
  for (let x = 0; x < 256; x++) {
    const edge = Math.hypot(
      Math.max(0, Math.abs(x - 128) - 75),
      Math.max(0, Math.abs(y - 128) - 75),
    );
    if (edge > 50) continue;
    const r = Math.hypot(x - 130, y - 101);
    const white =
      (x > 62 && x < 94 && y > 46 && y < 210) ||
      (x >= 94 && x <= 130 && ((y > 46 && y < 76) || (y > 126 && y < 156))) ||
      (x > 130 && r > 25 && r < 55) ||
      (y > 142 && y < 210 && Math.abs(x - 126 - (y - 142) * 0.77) < 20);
    const star =
      Math.sqrt(Math.abs(x - 202)) + Math.sqrt(Math.abs(y - 54)) < 5.6;
    b.set(
      star
        ? [255, 198, 123, 255]
        : white
          ? [255, 255, 255, 255]
          : [121 - y * 0.25, 84 - y * 0.22, 230 - y * 0.34, 255],
      (256 * y + x) * 4,
    );
  }
const png = encodePNG(b, 256, 256),
  h = Buffer.alloc(22);
h[2] = h[4] = h[10] = 1;
h[12] = 32;
h.writeUInt32LE(png.length, 14);
h[18] = 22;
fs.writeFileSync("build/icon.ico", Buffer.concat([h, png]));
