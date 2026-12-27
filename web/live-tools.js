globalThis.liveTools = function ({
  api,
  c,
  panel,
  video,
  devices,
  target,
  field,
  section,
  button,
  el,
  toast,
  dirty,
  knobs,
  mouth,
  cam,
}) {
  const model = api.model(),
    a = (c.axes ??= {}),
    s = c.speech,
    o = c.output;
  const fix = repairLips(model);
  const eyeDetails = model.layers.flatMap((l) => {
    const binding = l.bindings.find(
      (b) => b.generated && /^blink[LR]$/.test(b.parameterId),
    );
    if (!binding) return [];
    if (l.role === "sclera" || /eye.*white/i.test(l.name))
      return [{ l, id: binding.parameterId, white: true }];
    if (/lower.?lash/i.test(l.name))
      return [{ l, id: binding.parameterId, white: false }];
    return [];
  });
  const bar = el("div", null, "frameBar"),
    stage = api.canvas.parentNode;
  stage.append(bar);
  let zoom = 1,
    x = 0,
    y = 0,
    drag,
    sync = false,
    frozen,
    test,
    record,
    rows = [],
    lastStamp = 0,
    lastUpdate = 0,
    points = false;
  function update() {
    if (sync) {
      const fit = Math.min(
        target.clientWidth / o.width,
        target.clientHeight / o.height,
      );
      if (fit > 0) {
        o.x = Math.round(o.x * zoom + x / fit);
        o.y = Math.round(o.y * zoom + y / fit);
        o.scale = Motion.clamp(o.scale * zoom, 0.05, 10);
        zoom = 1;
        x = y = 0;
        target.style.transform = "";
        for (const id of ["x", "y", "scale"])
          panel.querySelector('[data-output="' + id + '"]').value = o[id];
        dirty();
      }
    }
  }
  function preset(fraction) {
    const fit = Math.min(
      target.clientWidth / o.width,
      target.clientHeight / o.height,
    );
    const scale = Math.min(o.width / model.width, o.height / model.height);
    const face = model.layers.find((l) =>
      /face.*base|base.*face/i.test(l.name),
    );
    const center = face ? face.y + face.h * 0.5 : model.height * 0.17;
    const height =
      fraction === 0
        ? (face?.h || model.height * 0.2) * 1.75
        : model.height * fraction;
    const cy = fraction === 0 ? center : height / 2;
    const cx = fraction === 0 && face ? face.x + face.w * 0.5 : model.width / 2;
    const z = Motion.clamp(
      (0.95 * target.clientHeight) / (fit * scale * height),
      0.05,
      10,
    );
    const dx = (model.width / 2 - cx) * scale * z,
      dy = (model.height / 2 - cy) * scale * z;
    zoom = z / o.scale;
    x = (dx - o.x * zoom) * fit;
    y = (dy - o.y * zoom) * fit;
    update();
  }
  for (const [label, n] of [
    ["Face", 0],
    ["Bust", 0.37],
    ["Half", 0.56],
    ["Full", 1],
    ["Stream", 0.45],
  ])
    bar.append(button(label, () => preset(n)));
  bar.append(
    button("Center", () => {
      x =
        -o.x *
        zoom *
        Math.min(target.clientWidth / o.width, target.clientHeight / o.height);
      y =
        -o.y *
        zoom *
        Math.min(target.clientWidth / o.width, target.clientHeight / o.height);
      update();
    }),
    button("Reset view", () => {
      zoom = 1;
      x = y = 0;
      update();
    }),
    button("Fullscreen", () =>
      document.fullscreenElement
        ? document.exitFullscreen()
        : stage.requestFullscreen(),
    ),
  );
  const followLabel = () =>
    c.idle.followMouse === false ? "Follow mouse off" : "Follow mouse on";
  const followButton = button(followLabel(), () => {
    c.idle.followMouse = c.idle.followMouse === false;
    followButton.textContent = followLabel();
    dirty();
  });
  followButton.title =
    "Without a camera, the head and eyes follow your mouse pointer";
  bar.append(followButton);
  const link = button("Sync OBS off", () => {
    sync = !sync;
    link.textContent = sync ? "Sync OBS on" : "Sync OBS off";
    update();
  });
  bar.append(link);
  target.onwheel = (e) => {
    e.preventDefault();
    const z = Motion.clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.1, 16);
    x *= z / zoom;
    y *= z / zoom;
    zoom = z;
    update();
  };
  target.onpointerdown = (e) => {
    target.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY];
  };
  target.onpointermove = (e) => {
    if (!drag) return;
    x += e.clientX - drag[0];
    y += e.clientY - drag[1];
    drag = [e.clientX, e.clientY];
    update();
  };
  target.onlostpointercapture = () => (drag = null);
  const search = el("input");
  search.placeholder = "Search live settings";
  search.type = "search";
  panel.prepend(search);
  search.oninput = () => {
    for (const d of panel.querySelectorAll(":scope > details"))
      d.hidden = !d.textContent
        .toLowerCase()
        .includes(search.value.toLowerCase());
  };
  const axes = section(panel, "Direction, eyes & body");
  axes.append(
    button("Restore values at Live start", () => {
      for (const n of axes.querySelectorAll(
        "input[type=checkbox],input[type=number]",
      )) {
        if (n.type === "checkbox") n.checked = n.defaultChecked;
        else n.value = n.defaultValue;
        n.dispatchEvent(new Event("change"));
      }
    }),
  );
  const slider = (box, key, label, v, min = 0, max = 2, step = 0.05) => {
    a[key] ??= v;
    field(box, a, key, [min, max, step].join(" "), label);
  };
  for (const [id, label] of Object.entries({
    headX: "Head turn",
    headY: "Head pitch",
    headZ: "Head tilt",
    gazeX: "Gaze horizontal",
    gazeY: "Gaze vertical",
    bodyX: "Body horizontal",
    bodyY: "Body vertical",
    positionX: "Position X",
    positionY: "Position Y",
    depth: "Depth",
    blinkL: "Left blink",
    blinkR: "Right blink",
  })) {
    slider(axes, id, label, 1);
    if (!id.startsWith("blink")) {
      a["invert" + id] ??= false;
      field(axes, a, "invert" + id, null, "Invert " + id);
    }
  }
  slider(axes, "delay", "Body delay (s)", 0.16, 0.01, 1, 0.01);
  slider(axes, "neck", "Neck tilt", 1, 0, 1.5);
  slider(axes, "brow", "Eyebrows", 0.8);
  slider(axes, "blinkGate", "Blink threshold", 0.045, 0, 0.5, 0.005);
  slider(axes, "blinkFull", "Full closure threshold", 0.78, 0.55, 1, 0.01);
  let previewStart = -1;
  const blinkReadout = el("span");
  cam.append(
    button("Test blink", () => {
      previewStart = performance.now();
    }),
    blinkReadout,
  );
  a.sync ??= false;
  field(axes, a, "sync", null, "Sync blinks");
  a.previewMirror ??= false;
  field(cam, a, "previewMirror", null, "Mirror preview");
  slider(cam, "preview", "Preview width (%)", 100, 25, 100, 5);
  cam.append(
    button("Landmarks", () => {
      points = !points;
      dots.hidden = !points;
    }),
  );
  for (const n of axes.querySelectorAll("input")) {
    n.defaultChecked = n.checked;
    n.defaultValue = n.value;
  }
  const wrap = el("div", null, "cameraBox"),
    dots = el("canvas");
  video.before(wrap);
  wrap.append(video, dots);
  dots.hidden = true;
  dots.width = 640;
  dots.height = 480;
  const presetBox = el("div");
  mouth.prepend(presetBox);
  const controls = ["boost", "shape", "gate", "response", "amplitude"];
  knobs.push(field(mouth, s, "amplitude", ".25 1.5 .05", "Maximum movement"));
  function refresh() {
    knobs.forEach((n, i) => {
      n.value = s[controls[i]];
      n.dispatchEvent(new Event("refresh"));
    });
  }
  for (const [name, vals] of Object.entries({
    Natural: [1, 1, 0.006, 0.04, 1],
    Subtle: [0.85, 0.8, 0.008, 0.055, 0.82],
    Expressive: [1.45, 1.15, 0.005, 0.033, 1],
    Anime: [2, 1.35, 0.005, 0.028, 1.1],
  })) {
    presetBox.append(
      button(name, () => {
        controls.forEach((k, i) => (s[k] = vals[i]));
        refresh();
        dirty();
      }),
    );
  }
  presetBox.append(button("Custom", () => knobs[0].focus()));
  const readout = el("pre"),
    hint = el("p", "Start camera and capture each pose when ready.");
  const steps = [
    "Relax and close lips",
    "Open slightly",
    "Speak normally",
    "Open comfortably wide",
    "Smile",
    "Relax again",
  ];
  const next = button("1 • " + steps[0], () => {
    if (!devices.face)
      return toast("Start tracking and face the camera", "warning");
    record = { start: performance.now(), samples: [] };
    next.disabled = true;
  });
  function resetWizard() {
    record = null;
    rows = [];
    next.disabled = false;
    next.textContent = "1 • " + steps[0];
  }
  const wizard = section(mouth, "Guided calibration");
  wizard.append(
    hint,
    next,
    button("Cancel", () => {
      resetWizard();
      hint.textContent = "Ready";
    }),
    button("Clear range", () => {
      delete c.profile;
      dirty();
      hint.textContent = "Using default range";
    }),
  );
  mouth.append(readout);
  const profileName = el("input");
  profileName.placeholder = "Profile name";
  const profiles = el("select");
  const loadList = () =>
    JSON.parse(localStorage.getItem("calibration-v6") || "[]");
  function list() {
    profiles.replaceChildren(
      ...loadList().map((p) => new Option(p.name, p.name)),
    );
  }
  list();
  wizard.append(
    profileName,
    button("Save local profile", () => {
      const name = profileName.value.trim();
      if (!name || !c.profile)
        return toast("Finish all steps and enter a name", "warning");
      const old = loadList();
      if (old.some((p) => p.name === name) && !confirm("Replace this profile?"))
        return;
      localStorage.setItem(
        "calibration-v6",
        JSON.stringify([
          { name, zero: c.zero, profile: c.profile },
          ...old.filter((p) => p.name !== name),
        ]),
      );
      list();
    }),
    profiles,
    button("Load profile", () => {
      const saved = loadList().find((p) => p.name === profiles.value);
      if (!saved) return toast("No saved calibration", "warning");
      c.zero = saved.zero;
      c.profile = saved.profile;
      dirty();
      resetWizard();
      hint.textContent = "Loaded " + saved.name;
    }),
    button("Delete profile", () => {
      if (profiles.value && confirm("Delete this local calibration?")) {
        localStorage.setItem(
          "calibration-v6",
          JSON.stringify(loadList().filter((p) => p.name !== profiles.value)),
        );
        list();
      }
    }),
  );

  a.protect ??= true;
  if (fix.changed)
    field(
      mouth,
      a,
      "protect",
      null,
      "Preview lip repair (" + fix.changed + " keys)",
    );
  const diag = section(panel, "Tracking diagnostics"),
    table = el("pre");
  const freeze = button("Freeze pose", () => {
    frozen = frozen ? null : lastPose;
    freeze.textContent = frozen ? "Resume" : "Freeze pose";
  });
  const select = el("select");
  for (const p of model.parameters) select.add(new Option(p.name, p.id));
  diag.append(
    freeze,
    select,
    button("Sweep 3 seconds", () => {
      test = {
        p: model.parameters.find((p) => p.id === select.value),
        start: performance.now(),
      };
    }),
    table,
  );
  let lastPose;
  function run(t, face, audio, result) {
    const info = devices.metrics;
    wrap.style.width = a.preview + "%";
    wrap.classList.toggle("flipped", a.previewMirror);
    if (points && info.points && !video.hidden) {
      const g = dots.getContext("2d");
      g.clearRect(0, 0, 640, 480);
      g.fillStyle = "#50ffba";
      for (const p of info.points) g.fillRect(p.x * 640, p.y * 480, 2, 2);
    } else if (points) dots.getContext("2d").clearRect(0, 0, 640, 480);
    if (record) {
      if (!face) {
        record = null;
        next.disabled = false;
        hint.textContent = "Face lost. Repeat this step.";
      } else {
        const duration = rows.length === 2 ? 3500 : 1400;
        if (info.seen !== lastStamp) {
          record.samples.push(face);
          lastStamp = info.seen;
        }
        hint.textContent =
          "Hold • " +
          Math.round(100 * Math.min(1, (t - record.start) / duration)) +
          "%";
        if (t - record.start >= duration) {
          if (record.samples.length < 10) {
            hint.textContent =
              "Too few samples. Increase tracking FPS and retry.";
          } else {
            rows.push(record.samples);
            hint.textContent = "Ready for next pose";
          }
          record = null;
          next.disabled = false;
          if (rows.length === 6) {
            try {
              Object.assign(c, Motion.calibrate(rows));
              dirty();
              hint.textContent =
                "Calibrated. Save your project to keep this range.";
            } catch (e) {
              hint.textContent = e.message;
            }
            resetWizard();
          } else
            next.textContent = rows.length + 1 + " • " + steps[rows.length];
        }
      }
    }
    const pose = frozen ? { ...frozen, values: { ...frozen.values } } : result;
    pose.layers = { ...pose.layers };
    pose.maskFade = {};
    if (test) {
      const u = (t - test.start) / 3000;
      if (u >= 1) test = null;
      else
        pose.values[test.p.id] =
          test.p.min +
          (test.p.max - test.p.min) * (0.5 - 0.5 * Math.cos(u * Math.PI * 2));
    }
    lastPose = pose;
    if (t - lastUpdate > 120) {
      lastUpdate = t;
      const fmt = (x) => (Number.isFinite(x) ? x.toFixed(3) : "—");
      readout.textContent =
        "Raw " +
        fmt(face?.mouth) +
        "   Cal " +
        fmt(result.calibrated) +
        "   Out " +
        fmt(pose.values.mouth) +
        "\nMic share " +
        fmt(result.micShare) +
        "   Level " +
        fmt(audio?.mouth) +
        "\n" +
        [..."AIUEO"]
          .map((k) => k + " " + fmt(pose.values["vowel" + k]))
          .join(" ");
      if (diag.open)
        table.textContent =
          "Tracking " +
          info.fps +
          " FPS " +
          (info.thread || "") +
          " • inference " +
          fmt(info.cost) +
          " ms\n" +
          (face ? "Face detected" : "No face") +
          " • sample age " +
          (face ? Math.round(t - info.seen) + " ms" : "—") +
          "\nChannel         Raw      Output\n" +
          [
            ...new Set([
              ...Object.keys(face || {}),
              ...Object.keys(pose.values),
            ]),
          ]
            .map(
              (k) =>
                k.padEnd(15) +
                fmt(face?.[k]).padEnd(9) +
                fmt(pose.values[k] ?? pose.follow[k]),
            )
            .join("\n");
    }
    if (previewStart >= 0) {
      const phase = (t - previewStart) / 270;
      if (phase >= 1) previewStart = -1;
      else pose.values.blinkL = pose.values.blinkR = Motion.blinkCycle(phase);
    }
    blinkReadout.textContent =
      " L " +
      Math.round(100 * (pose.values.blinkL || 0)) +
      "% · R " +
      Math.round(100 * (pose.values.blinkR || 0)) +
      "%";
    // Let the upper lash form the closed line. Fade the mask before it degenerates.
    for (const { l, id, white } of eyeDetails) {
      const amount = pose.values[id] || 0;
      if (amount <= 0.76 || l.hidden || Object.hasOwn(pose.layers, l.id))
        continue;
      const fade = Motion.clamp((amount - 0.76) / 0.19, 0, 1);
      if (white) pose.maskFade[l.id] = 1 - fade;
      pose.layers[l.id] = l.opacity * (1 - fade * (white ? 1 : 0.72));
    }
    pose.layersForDraw = a.protect ? fix.layers : model.layers;
    pose.neck = a.neck;
    return pose;
  }
  return {
    run,
    view: () => ({ zoom, x, y }),
    close() {
      bar.remove();
      target.style.transform = "";
      if (document.fullscreenElement === stage) document.exitFullscreen();
    },
  };
};
