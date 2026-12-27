globalThis.createDevices = function (video, status, meter, config) {
  const media = navigator.mediaDevices,
    streams = {},
    wanted = {},
    serial = { video: 0, audio: 0 };
  let captureId,
    nextFrame = 0,
    worker,
    busyFrame = false,
    count = 0,
    since = 0,
    lastVideo = -1;
  const metrics = { seen: 0, fps: 0, cost: 0 };
  function accept(r, time, cost) {
    const now = performance.now();
    metrics.cost = cost;
    if (!since) since = now;
    count++;
    if (now - since >= 1000) {
      metrics.fps = Math.round((count * 1000) / (now - since));
      since = now;
      count = 0;
    }
    metrics.points = r.faceLandmarks[0];
    if (metrics.points) {
      face = Motion.signals(r, video.videoWidth / video.videoHeight);
      if (r.body) Object.assign(face, r.body);
      metrics.seen = seen = time;
    }
    const msg = metrics.points
      ? r.body
        ? "Face + shoulders"
        : config().tracking.shoulders
          ? "Face detected · shoulder fallback"
          : "Face detected"
      : "Searching for face";
    if (status.textContent !== msg) status.textContent = msg;
  }
  async function startTracker(id) {
    const fallback = async () => {
      if (id !== serial.video) return;
      worker?.terminate();
      worker = null;
      metrics.thread = "main";
      busyFrame = false;
      try {
        const detector = await tracker();
        if (id !== serial.video) detector.close();
        else task = detector;
      } catch (e) {
        if (id === serial.video) {
          stop("video");
          status.textContent = e.message;
        }
      }
    };
    try {
      const w = (worker = new Worker("./tracker-worker.js"));
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error("Worker timeout")),
          12000,
        );
        w.onerror = (e) => {
          e.preventDefault();
          clearTimeout(timeout);
          reject(Error(e.message));
        };
        w.onmessage = ({ data }) => {
          clearTimeout(timeout);
          if (data.ready) resolve();
          else reject(Error(data.error));
        };
        w.postMessage({
          body: config().tracking.shoulders,
          threshold: config().tracking.threshold,
        });
      });
      if (worker !== w) return;
      w.onerror = (e) => {
        e.preventDefault();
        if (worker === w) fallback();
      };
      w.onmessage = ({ data }) => {
        if (worker !== w) return;
        busyFrame = false;
        if (data.error) return fallback();
        accept(data.result, data.time, data.cost);
      };
      metrics.thread = "worker";
      busyFrame = false;
    } catch {
      await fallback();
    }
  }
  let task,
    context,
    analyser,
    wave,
    spectrum,
    last = 0,
    seen = 0,
    face,
    level = 0;
  async function tracker() {
    const { FaceLandmarker, FilesetResolver } =
      await import("./vision_bundle.mjs");
    const files = await FilesetResolver.forVisionTasks(
      new URL("./wasm", location.href).href,
    );
    const threshold = config().tracking.threshold;
    return FaceLandmarker.createFromOptions(files, {
      baseOptions: {
        modelAssetPath: new URL("./face.task", location.href).href,
      },
      runningMode: "VIDEO",
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: threshold,
      minTrackingConfidence: threshold,
      minFacePresenceConfidence: threshold,
    });
  }
  function stop(kind) {
    serial[kind]++;
    wanted[kind] = false;
    streams[kind]?.getTracks().forEach((t) => t.stop());
    delete streams[kind];
    if (kind === "video") {
      if (captureId) video.cancelVideoFrameCallback(captureId);
      captureId = undefined;
      nextFrame = 0;
      worker?.terminate();
      worker = null;
      busyFrame = false;
      lastVideo = -1;
      metrics.points = null;
      metrics.fps = 0;
      count = 0;
      since = 0;
      metrics.thread = "main";
      task?.close();
      task = null;
      face = null;
      video.srcObject = null;
      status.textContent = "Camera off";
    } else {
      context?.close();
      context = analyser = null;
      level = meter.value = 0;
    }
  }
  async function start(kind) {
    stop(kind);
    wanted[kind] = "pending";
    const id = serial[kind],
      deviceId = localStorage[kind],
      camera = kind === "video";
    if (camera) status.textContent = "Loading camera and model...";
    try {
      const stream = await media.getUserMedia({
        [kind]: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          ...(camera
            ? { width: 640, height: 480 }
            : { autoGainControl: config().audio.auto }),
        },
      });
      if (serial[kind] !== id) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      wanted[kind] = true;
      streams[kind] = stream;
      stream.getTracks()[0].onended = () => {
        if (id === serial[kind]) {
          stop(kind);
          wanted[kind] = true;
          status.textContent = kind + " disconnected";
        }
      };
      if (camera) {
        video.srcObject = stream;
        await video.play();
        if (serial[kind] === id) await startTracker(id);
        if (serial[kind] === id && video.requestVideoFrameCallback) {
          const pump = (t) => {
            if (serial[kind] !== id) return;
            capture(t);
            if (serial[kind] === id)
              captureId = video.requestVideoFrameCallback(pump);
          };
          captureId = video.requestVideoFrameCallback(pump);
        }
      } else {
        context = new AudioContext();
        analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        context.createMediaStreamSource(stream).connect(analyser);
        wave = new Float32Array(2048);
        spectrum = new Uint8Array(1024);
        await context.resume();
      }
    } catch (e) {
      if (serial[kind] === id) {
        stop(kind);
        status.textContent = kind + " • " + e.message;
        console.error(e);
      }
    }
  }
  async function reconnect() {
    if (!Object.values(wanted).some(Boolean)) return;
    const list = await media.enumerateDevices();
    for (const k in wanted)
      if (
        wanted[k] === true &&
        !streams[k] &&
        list.some(
          (d) =>
            d.kind === k + "input" &&
            (!localStorage[k] || d.deviceId === localStorage[k]),
        )
      )
        start(k);
  }
  media?.addEventListener("devicechange", reconnect);
  setInterval(() => {
    if (Object.keys(wanted).some((k) => wanted[k] && !streams[k]))
      reconnect().catch(() => {});
  }, 3000);
  function capture(now) {
    const c = config();
    if (
      (task || (worker && metrics.thread === "worker")) &&
      !busyFrame &&
      video.readyState >= 2 &&
      video.currentTime !== lastVideo &&
      now >= nextFrame - 1
    ) {
      const period = 1000 / c.tracking.rate;
      nextFrame = Math.max(nextFrame + period, now + period * 0.45);
      lastVideo = video.currentTime;
      last = now;
      if (worker) {
        const w = worker;
        busyFrame = true;
        createImageBitmap(video)
          .then((frame) => {
            if (worker === w) w.postMessage({ frame, time: now }, [frame]);
            else frame.close();
          })
          .catch(() => {
            if (w === worker) busyFrame = false;
          });
      } else
        try {
          const t = performance.now();
          const r = task.detectForVideo(video, now);
          accept(r, now, performance.now() - t);
        } catch (e) {
          stop("video");
          status.textContent = e.message;
        }
    }
  }
  function read(now, dt) {
    const c = config();
    if (!captureId) capture(now);
    if (now - seen > 250) {
      face = null;
      metrics.points = null;
    }
    if (now - last > 1200) metrics.fps = 0;
    let audio;
    if (analyser) {
      const a = c.audio;
      analyser.smoothingTimeConstant = a.smoothing;
      analyser.getFloatTimeDomainData(wave);
      analyser.getByteFrequencyData(spectrum);
      const rms = Math.sqrt(
        wave.reduce((sum, x) => sum + x * x, 0) / wave.length,
      );
      const target = Motion.clamp((rms - a.gate) * a.gain, 0, 1);
      level +=
        (target - level) *
        (1 - Math.exp(-dt / (target > level ? a.attack : a.release)));
      meter.value = level;
      audio = { mouth: level };
      const peak = (lo, hi) => {
        const step = context.sampleRate / 2048;
        let best = Math.ceil(lo / step);
        for (let i = best; i * step < hi; i++)
          if (spectrum[i] > spectrum[best]) best = i;
        return best * step;
      };
      const f1 = peak(250, 950),
        f2 = peak(950, 2800);
      const scores = [
        [800, 1250],
        [300, 2400],
        [350, 950],
        [500, 1900],
        [550, 1050],
      ].map(([x, y]) =>
        Math.exp(-(((f1 - x) / 240) ** 2 + ((f2 - y) / 460) ** 2)),
      );
      scores.forEach(
        (score, i) =>
          (audio["vowel" + "AIUEO"[i]] =
            (level * score) / (scores.reduce((a, b) => a + b) + 1e-9)),
      );
    }
    return { audio, face };
  }
  return {
    read,
    metrics,
    tracker,
    start,
    stop,
    streams,
    get face() {
      return face;
    },
  };
};
