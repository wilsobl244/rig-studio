globalThis.rigLab = function ({
  model,
  button,
  el,
  change,
  fitObjects,
  screen,
  docPoint,
  evt,
  overlay,
  ctx,
  requestDraw,
  missing,
  live,
}) {
  const panel = el("details"),
    title = el("summary", "Face Setup · Rig Test · Rig Doctor");
  panel.append(title);
  panel.style.cssText = "max-height:48vh;overflow:auto;flex:none;padding:8px";
  document.getElementById("left").prepend(panel);
  let owner,
    handles = false,
    heat = false,
    drag,
    play = false,
    time = 0,
    last,
    preview = false,
    legacy = false,
    repair = false,
    hold = null;
  // Mouth shapes for speech. M/B/P close the lips; F/V and S keep a narrow,
  // teeth-showing slit; TH pushes the tongue forward.
  const PHONEMES = {
    A: { mouth: 0.75, vowelA: 1 },
    E: { mouth: 0.55, vowelE: 1 },
    I: { mouth: 0.4, vowelI: 1 },
    O: { mouth: 0.7, vowelO: 1 },
    U: { mouth: 0.35, vowelU: 1 },
    "M/B/P": { mouth: 0 },
    "F/V": { mouth: 0.12, vowelI: 0.6 },
    S: { mouth: 0.25, vowelI: 1, mouthWidth: 0.3 },
    TH: { mouth: 0.35, vowelE: 0.5, tongueOut: 0.6, tongueY: 0.5 },
    Rest: {},
  };
  globalThis.RigPhonemes = PHONEMES;
  const CYCLE = ["A", "E", "I", "O", "U", "M/B/P"];
  function blendPhonemes(a, b, t) {
    const out = {}, k = t * t * (3 - 2 * t);
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const p = model().parameters.find((p) => p.id === id), d = p ? p.defaultValue : 0;
      out[id] = (a[id] ?? d) + ((b[id] ?? d) - (a[id] ?? d)) * k;
    }
    return out;
  }
  const info = el("div"),
    timeline = el("input"),
    speed = el("select"),
    sequence = el("select"),
    report = el("pre");
  report.style.cssText = "white-space:pre-wrap;font-size:12px";
  const config = () => model().settings?.anatomy || {};
  function save(patch) {
    change("Updated anatomy", () => {
      const m = model();
      m.settings ??= {};
      m.settings.anatomy = { ...config(), ...patch };
    });
  }
  function check(name, callback) {
    const l = el("label"),
      c = el("input");
    c.type = "checkbox";
    c.onchange = () => {
      callback(c.checked);
      requestDraw();
    };
    l.append(c, " " + name);
    l.style.display = "block";
    panel.append(l);
    return c;
  }
  function init() {
    owner = model();
    drag = null;
    play = preview = handles = repair = heat = legacy = false;
    time = 0;
    for (const box of panel.querySelectorAll("input[type=checkbox]"))
      box.checked = false;
    sync();
    report.textContent = "";
  }
  function focus() {
    fitObjects(
      model()
        .layers.filter((l) => l.role === "face" || /face.?base/i.test(l.name))
        .map((l) => l.id),
    );
  }
  panel.append(
    button("Fit face", focus),
    button("Reset points", () => save({ points: {} })),
  );
  const points = check("Edit landmarks · neutral pose", (v) => {
    handles = v;
    if (v) {
      play = preview = false;
      focus();
    }
  });
  const mirror = check("Mirror landmark edits", () => {});
  const inputs = {};
  for (const [key, name] of Object.entries({
    depth: "Turn depth",
    eyeDepth: "Eye travel",
    perspective: "Far eye compression",
    jaw: "Jaw follow",
  })) {
    const l = el("label", name),
      input = (inputs[key] = el("input"));
    input.type = "range";
    input.min = 0;
    input.max = 1.3;
    input.step = 0.05;
    input.onchange = () => save({ [key]: +input.value });
    l.append(input);
    l.style.display = "block";
    panel.append(l);
  }
  const wide = check("Extended turns ±45°", (on) =>
    change("Turn range updated", () => {
      const m = model(),
        p = m.parameters.find((p) => p.id === "headX");
      if (!p) throw Error("Run Auto Rig first");
      const limit = on ? 45 : 30;
      m.settings ??= {};
      m.settings.anatomy = { ...config(), limit };
      p.min = -limit;
      p.max = limit;
    }),
  );
  const profiles = el("details");
  profiles.append(el("summary", "Optional profile artwork"));
  const menus = {};
  for (const [key, label] of [
    ["front", "Front layer"],
    ["left", "Turn left"],
    ["right", "Turn right"],
  ]) {
    const select = (menus[key] = el("select"));
    select.style.maxWidth = "100%";
    select.onchange = () =>
      save({ profile: { ...config().profile, [key]: select.value } });
    profiles.append(el("div", label), select);
  }
  panel.append(profiles);
  const old = check("Use legacy head rig", (legacy) => save({ legacy }));
  function sync() {
    for (const [key, select] of Object.entries(menus)) {
      if (
        select.dataset.count != model().layers.length ||
        select._owner !== model()
      ) {
        select._owner = model();
        select.dataset.count = model().layers.length;
        select.replaceChildren(new Option("None", ""));
        for (const l of model().layers) select.add(new Option(l.name, l.id));
      }
      select.value = config().profile?.[key] || "";
    }
    for (const [key, i] of Object.entries(inputs)) i.value = config()[key] ?? 1;
    wide.checked = config().limit === 45;
    old.checked = !!config().legacy;
  }
  panel.append(el("h3", "Rig Test"));
  for (const n of [
    "Head sweep",
    "Nod + tilt",
    "Blink + wink",
    "Speech",
    "Smile + turn",
    "Stress test",
    "Vowel cycle",
    "Vowels + head turn",
  ])
    sequence.add(new Option(n, n));
  for (const n of [0.25, 0.5, 1, 2]) speed.add(new Option(n + "×", n));
  speed.value = 1;
  timeline.type = "range";
  timeline.min = 0;
  timeline.max = 240;
  timeline.style.width = "100%";
  function seek(t) {
    time = Math.max(0, Math.min(240, t));
    preview = true;
    handles = points.checked = false;
    requestDraw();
  }
  timeline.oninput = () => {
    play = false;
    seek(+timeline.value);
  };
  sequence.onchange = () => {
    hold = null;
    seek(0);
  };
  panel.append(
    sequence,
    speed,
    timeline,
    button("Play / pause", () => {
      play = !play;
      last = performance.now();
      seek(time);
    }),
    button("−1", () => {
      play = false;
      seek(Math.round(time) - 1);
    }),
    button("+1", () => {
      play = false;
      seek(Math.round(time) + 1);
    }),
    button("Stop", () => {
      play = preview = false;
      hold = null;
      requestDraw();
    }),
    info,
  );
  // Hold one mouth shape on the rig (works with any head angle set in the editor).
  const shapes = el("div");
  shapes.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin:6px 0";
  shapes.append(el("div", "Mouth shapes (hold):"));
  for (const name of Object.keys(PHONEMES))
    shapes.append(
      button(name, () => {
        hold = name;
        play = false;
        seek(time);
      }),
    );
  panel.append(shapes);
  check("Compare original head (preview)", (v) => (legacy = v));
  check("Strain · red flips / amber stretch", (v) => (heat = v));
  function scan() {
    const m = model(),
      r = RigCore.validate(m),
      lines = [
        ...r.errors,
        ...r.warnings,
        ...missing().map((x) => "Missing " + x),
      ];
    const used = new Set(
      [...m.layers, ...m.deformers].flatMap((o) =>
        o.bindings.flatMap(RigCore.bindingParams),
      ),
    );
    for (const p of m.parameters)
      if (!used.has(p.id)) lines.push("Unused " + p.id);
    for (const l of m.layers)
      if (!l.parentId) lines.push("Unparented " + l.name);
    const issues = new Map();
    for (const headX of [-45, 0, 45])
      for (const headY of [-25, 0, 25])
        for (const mouth of [0, 1]) {
          const e = RigCore.evaluate(m, {
            headX,
            headY,
            mouth,
            blinkL: mouth,
            blinkR: mouth,
          });
          for (const l of m.layers)
            if (l.mesh) {
              const n = RigMesh.invertedInEvaluation(l, e.get(l.id));
              if (n) issues.set(l.name, Math.max(n, issues.get(l.name) || 0));
            }
        }
    for (const [key, n] of issues)
      lines.push(key + " · up to " + n + " inverted triangles");
    lines.unshift(
      "18 poses · " + issues.size + " layers with flips",
      repairLips(m).changed + " lip corrections available",
    );
    report.textContent = lines.join("\n");
  }
  panel.append(
    el("h3", "Rig Doctor"),
    button("Scan", scan),
    button("Export report", () => {
      scan();
      const a = el("a");
      a.href = URL.createObjectURL(
        new Blob([report.textContent], { type: "text/plain" }),
      );
      a.download = "rig-report.txt";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }),
  );
  const fix = check("Preview lip repairs", (v) => (repair = v));
  panel.append(
    button("Apply lip repairs", () => {
      change("Lip repairs applied", () => {
        model().layers = repairLips(model()).layers;
      });
      repair = fix.checked = false;
      scan();
    }),
    report,
  );
  panel.ontoggle = () => {
    play = false;
    requestDraw();
  };
  function active() {
    return panel.open && !live.on && !!model();
  }
  function scene(m, v) {
    if (owner !== m) init();
    if (!active()) return [m, v];
    sync();
    if (repair) m = { ...m, layers: repairLips(m).layers };
    if (legacy)
      m = { ...m, settings: { ...m.settings, anatomy: { legacy: true } } };
    if (handles) return [m, {}];
    if (!preview) {
      info.textContent = "";
      return [m, v];
    }
    if (hold) {
      info.textContent = "Holding mouth shape " + hold + " · Stop to release";
      return [m, { ...v, mouth: m.parameters.find((p) => p.id === "mouth")?.defaultValue ?? 0, ...PHONEMES[hold] }];
    }
    if (play) {
      let now = performance.now();
      time = (time + Math.min(100, now - last) * 0.03 * +speed.value) % 240;
      last = now;
      requestDraw();
    }
    timeline.value = time;
    const t = (time / 240) * Math.PI * 2,
      s = Math.sin(t),
      b = Motion.blinkCycle((time % 60) / 8),
      x = (config().limit || 30) * s;
    const poses = [
      { headX: x },
      { headY: 25 * s, headZ: 18 * Math.sin(t * 2) },
      { blinkL: b, blinkR: time < 120 ? b : 0 },
      {
        mouth: Math.abs(Math.sin(t * 4)),
        mouthForm: s,
        mouthWidth: Math.cos(t * 3),
      },
      { headX: x, mouthForm: 1, mouth: 0.35 },
      {
        headX: x,
        headY: 25 * Math.cos(t * 2),
        headZ: 16 * s,
        blinkL: b,
        blinkR: b,
        mouth: Math.abs(Math.sin(t * 4)),
        gazeX: -s,
      },
    ];
    // Vowel cycle: each shape held briefly, then blended into the next.
    const seg = 240 / CYCLE.length, i = Math.floor(time / seg) % CYCLE.length, f = (time % seg) / seg;
    const vowelPose = blendPhonemes(PHONEMES[CYCLE[i]], PHONEMES[CYCLE[(i + 1) % CYCLE.length]], Math.max(0, (f - 0.45) / 0.55));
    poses.push(vowelPose, { ...vowelPose, headX: x * 0.8, headY: 10 * Math.cos(t), blinkL: b, blinkR: b });
    info.textContent = "Frame " + Math.round(time) + " / 240" + (sequence.selectedIndex >= 6 ? " · " + CYCLE[i] : "");
    return [m, { mouth: 0, ...poses[sequence.selectedIndex] }];
  }
  function paint(e) {
    if (!active()) return;
    ctx.save();
    if (heat)
      for (const l of model().layers)
        if (l.mesh && !l.hidden) {
          const v = l.mesh.vertices,
            p = e.get(l.id).positions;
          for (const [a, b, c] of RigMesh.triangles(l.mesh)) {
            const area = (q) =>
              RigMesh.area2(
                ...[a, b, c].flatMap((i) => [q[2 * i], q[2 * i + 1]]),
              );
            const ratio = area(p) / area(v);
            if (ratio > 0.45 && ratio < 1.7) continue;
            ctx.fillStyle = ratio <= 0 ? "#ff164ccc" : "#ffac2166";
            ctx.beginPath();
            for (const i of [a, b, c])
              ctx.lineTo(...screen(p[i * 2], p[i * 2 + 1]));
            ctx.fill();
          }
        }
    if (handles)
      for (const [id, pt] of Object.entries(Anatomy.landmarks(model()))) {
        const [x, y] = screen(...(drag?.id === id ? drag.pt : pt));
        ctx.fillStyle = "#63ffde";
        ctx.strokeStyle = "#171528";
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = "11px sans-serif";
        ctx.lineWidth = 3;
        ctx.strokeText(id, x + 6, y - 4);
        ctx.fillText(id, x + 6, y - 4);
      }
    ctx.restore();
    return handles || preview;
  }
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
  ])
    overlay.addEventListener(
      type,
      (e) => {
        if (!active() || !handles) return;
        const [x, y] = evt(e);
        if (type === "pointerdown" && e.button === 0) {
          let best = 10;
          for (const [id, pt] of Object.entries(Anatomy.landmarks(model()))) {
            const [a, b] = screen(...pt),
              d = Math.hypot(a - x, b - y);
            if (d < best) {
              best = d;
              drag = { id, pt };
            }
          }
          if (drag) overlay.setPointerCapture(e.pointerId);
        }
        if (!drag) return;
        e.stopImmediatePropagation();
        drag.pt = docPoint(x, y);
        if (type === "pointerup") {
          const { id, pt } = drag,
            points = { ...config().points, [id]: pt };
          if (mirror.checked && / [LR]$/.test(id))
            points[id.slice(0, -1) + (id.endsWith("L") ? "R" : "L")] = [
              2 * Anatomy.landmarks(model()).Center[0] - pt[0],
              pt[1],
            ];
          save({ points });
          drag = null;
        }
        if (type === "pointercancel") drag = null;
        requestDraw();
      },
      true,
    );
  return { scene, paint };
};
