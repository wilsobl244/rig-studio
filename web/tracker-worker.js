// One transferred frame at a time. No frame or landmark persists on disk.
importScripts("./devices.js");
let task,
  pose,
  body,
  last = -Infinity;
async function shoulders(frame, time) {
  if (!pose || time - last < 110) return;
  last = time;
  body = null;
  const pts = pose.detectForVideo(frame, time).landmarks[0];
  if (!pts || [11, 12].some((i) => !(pts[i].visibility > 0.65))) return;
  const a = pts[11],
    b = pts[12],
    width = Math.abs(a.x - b.x);
  if (width < 0.1) return;
  body = {
    bodyX: Math.max(-1, Math.min(1, (4 * (a.y - b.y)) / width)),
    bodyY: Math.max(-1, Math.min(1, 3 * (0.72 - (a.y + b.y) / 2))),
  };
}
onmessage = async ({ data }) => {
  try {
    if (data.threshold !== undefined) {
      task = await createDevices(null, null, null, () => ({
        tracking: { threshold: data.threshold },
      })).tracker();
      postMessage({ ready: true });
      if (data.body)
        try {
          const { PoseLandmarker, FilesetResolver } =
            await import("./vision_bundle.mjs");
          pose = await PoseLandmarker.createFromOptions(
            await FilesetResolver.forVisionTasks(
              new URL("./wasm", location.href).href,
            ),
            {
              baseOptions: {
                modelAssetPath: new URL("./pose.task", location.href).href,
              },
              runningMode: "VIDEO",
            },
          );
        } catch (e) {
          console.warn("Shoulder fallback", e);
        }
    } else {
      const start = performance.now(),
        result = task.detectForVideo(data.frame, data.time);
      try {
        await shoulders(data.frame, data.time);
      } catch {
        body = null;
        pose = null;
      }
      if (body) result.body = body;
      postMessage({ result, time: data.time, cost: performance.now() - start });
    }
  } catch (e) {
    postMessage({ error: e.message });
  } finally {
    data.frame?.close();
  }
};
