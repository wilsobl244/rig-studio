globalThis.createLive = function (api) {
  const { button, el, toast, dirty, draw } = api,
    $ = (id) => document.getElementById(id);
  const panel = el("div", null, "studioTools"),
    video = el("video"),
    status = el("p", "Camera off"),
    meter = el("meter"),
    opening = el("progress"),
    stats = el("p"),
    picture = new Image();
  video.muted = true;
  video.playsInline = true;
  $("right").prepend(panel);
  let tools;
  const pButtons = new Map();
  let on = false,
    c,
    state,
    prev = 0,
    frames = 0,
    stamp = 0,
    streaming = false,
    epoch = 0;
  const devices = createDevices(video, status, meter, () => c);
  // Mouse follow: without a tracked face the head and eyes look at the pointer.
  let mouse = null,
    map = null;
  const follow = { headX: 0, headY: 0, headZ: 0, gazeX: 0, gazeY: 0 };
  const onMove = (e) => {
    const r = target.getBoundingClientRect();
    mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onLeave = () => (mouse = null);
  function mouseFollow(base, dt) {
    const m = api.model(),
      head =
        m.groups?.head ||
        m.layers.find((l) => /face.?base/i.test(l.name)) || {
          x: 0,
          y: 0,
          w: m.width,
          h: m.height * 0.3,
        };
    let nx = 0,
      ny = 0;
    if (mouse && map) {
      const hx = map.ox + map.s * (head.x + head.w / 2),
        hy = map.oy + map.s * (head.y + head.h * 0.45),
        r = Math.max(40, map.s * head.h * 1.3);
      nx = Motion.clamp((mouse.x - hx) / r);
      ny = Motion.clamp((mouse.y - hy) / r);
    }
    const span = (id) => {
      const p = m.parameters.find((p) => p.id === id);
      return p ? Math.min(Math.abs(p.max), Math.abs(p.min)) : 0;
    };
    const goal = {
      headX: 0.85 * nx * span("headX"),
      headY: -0.7 * ny * span("headY"),
      headZ: -0.25 * nx * ny * span("headZ"),
      gazeX: Motion.clamp(nx * 1.6) * span("gazeX"),
      gazeY: Motion.clamp(-ny * 1.6) * span("gazeY"),
    };
    for (const id in follow) {
      // Eyes lead, the head follows a little later.
      const rate = id.startsWith("gaze") ? 14 : 5;
      follow[id] += (goal[id] - follow[id]) * (1 - Math.exp(-dt * rate));
      if (span(id)) base[id] = follow[id];
    }
  }
  const reset = () =>
    (state = { springs: new Map(), active: new Map(), smooth: {} });
  const now = () => performance.now() / 1000;
  function field(box, obj, key, limits, label = key, after = () => {}) {
    const v = obj[key],
      row = el(
        "label",
        {
          top: "Always on top",
          keepSpeech: "Preserve speech",
          chain: "Spring stages",
          auto: "Auto gain",
          x: "Horizontal (px)",
          y: "Vertical (px)",
          smooth: "Smoothing (s)",
          gain: "Sensitivity",
          dead: "Dead zone",
          rate: "Tracking FPS",
          shoulders: "Track shoulders (restart camera)",
          interval: "Blink interval (s)",
          duration: "Blink time (s)",
          speed: "Breath speed",
          tempo: "Sway speed",
          travel: "Max travel",
          returnSpeed: "Return speed",
          rotation: obj === c.output ? "Rotation (°)" : "Max rotation (°)",
        }[key] || label,
      ),
      n = el(limits instanceof Array ? "select" : "input");
    if (Array.isArray(limits))
      for (const opt of limits) n.add(new Option(opt, opt));
    else if (typeof v === "boolean") {
      n.type = "checkbox";
      n.checked = v;
    } else if (typeof v === "number") {
      n.type = "number";
      [n.min, n.max, n.step] = limits.split(" ");
    } else if (key === "color") n.type = "color";
    n.value = v;
    n.onchange = () => {
      let x =
        typeof v === "number"
          ? Motion.clamp(+n.value, +n.min, +n.max)
          : typeof v === "boolean"
            ? n.checked
            : n.value;
      if (n.step === "1") x = Math.round(x);
      obj[key] = x;
      n.value = x;
      dirty();
      after(x);
    };
    n.title =
      {
        smooth: "Seconds to smooth movement",
        threshold: "Minimum face detection, presence and tracking confidence",
        dead: "Ignore normalized changes below this value",
        gate: "Minimum microphone level",
        rate: "Tracking updates per second",
        auto: "Microphone automatic gain on next start",
        top: "Apply with Open / resize window",
        travel: "Maximum normalized spring travel",
        outputs: "Comma-separated parameter IDs",
        rotation:
          obj === c.output
            ? "Degrees"
            : "Spring limit in degrees at 30 degrees per unit",
      }[key] || label;
    if (obj === c.output) n.dataset.output = key;
    if (
      (n.type === "number" &&
        obj !== c.output &&
        key !== "priority" &&
        !obj.params &&
        label !== key) ||
      (n.type === "number" &&
        [
          "smooth",
          "gain",
          "threshold",
          "speed",
          "sway",
          "wind",
          "inertia",
          "stiffness",
          "damping",
        ].includes(key))
    ) {
      const range = el("input");
      range.type = "range";
      range.min = n.min;
      range.max = n.max;
      range.step = n.step;
      range.value = n.value;
      range.title = n.title;
      range.oninput = () => {
        n.value = range.value;
        n.dispatchEvent(new Event("change", { bubbles: true }));
      };
      n.addEventListener("change", () => (range.value = n.value));
      n.addEventListener("refresh", () => (range.value = n.value));
      row.append(range);
    }
    row.append(n);
    box.append(row);
    return n;
  }
  function fields(box, obj, spec) {
    for (const key in spec) field(box, obj, key, spec[key]);
  }
  function section(box, title, open = false) {
    const d = el("details", null, "section");
    d.open = open;
    d.append(el("summary", title));
    box.append(d);
    return d;
  }
  function activate(p, release = false) {
    const a = state.active.get(p);
    if (release && p.mode !== "Hold") return;
    state.active.set(p, {
      until:
        release || (p.mode === "Toggle" && a?.until > now())
          ? 0
          : p.mode === "Timed"
            ? now() + p.seconds
            : Infinity,
      weight: a?.weight || 0,
    });
  }
  function hot(key, up) {
    const p = c.poses.find(
      (p) => p.key && p.key.toLowerCase() === key.toLowerCase(),
    );
    if (p) activate(p, up);
    return !!p;
  }
  for (const name of ["keydown", "keyup"])
    window.addEventListener(
      name,
      (e) => {
        if (
          !on ||
          e.ctrlKey ||
          e.altKey ||
          /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)
        )
          return;
        if (e.key === "Escape") state.active.clear();
        else if (e.repeat || !hot(e.key, name === "keyup")) return;
        e.stopImmediatePropagation();
        e.preventDefault();
      },
      true,
    );
  window.addEventListener("blur", () => {
    if (on) for (const p of c.poses) if (p.mode === "Hold") activate(p, true);
  });
  window.rigStudio?.onKey((key) => on && hot(key, false));
  function controls() {
    panel.replaceChildren(stats);
    const ids = api.model().parameters.map((p) => p.id),
      sources = [
        ...new Set([
          "headX,headZ",
          "headX,headY,headZ",
          ...ids,
          "positionX",
          "positionY",
          "depth",
          "bodyX",
          "bodyY",
          "jaw",
          "cheekPuff",
          "smile",
          "frown",
        ]),
      ];
    const cam = section(panel, "Face tracking", true);
    function device(box, k) {
      const n = el("select");
      async function fill() {
        n.replaceChildren(new Option("Default " + k, ""));
        for (const dev of await navigator.mediaDevices.enumerateDevices())
          if (dev.kind === k + "input")
            n.add(new Option(dev.label || k + " " + n.length, dev.deviceId));
        if (
          localStorage[k] &&
          ![...n.options].some((x) => x.value === localStorage[k])
        )
          n.add(new Option("Disconnected • choose device", localStorage[k]));
        n.value = localStorage[k] || "";
      }
      fill().catch(() => {});
      n.onchange = () => {
        localStorage[k] = n.value;
        if (devices.streams[k]) devices.start(k);
        else devices.stop(k);
      };
      box.append(
        n,
        button("Start", async () => {
          await devices.start(k);
          fill();
        }),
        button("Stop", () => devices.stop(k)),
      );
    }
    device(cam, "video");
    cam.append(
      video,
      status,
      button("Preview", () => (video.hidden = !video.hidden)),
      button("Calibrate", () => {
        if (!devices.face)
          return toast("Start the camera and face forward", "warning");
        c.zero = { ...devices.face };
        dirty();
      }),
      button("Reset pose", () => {
        reset();
        api.neutral();
      }),
    );
    c.tracking.shoulders ??= false;
    fields(cam, c.tracking, {
      gain: "0 5 .1",
      smooth: ".001 1 .01",
      threshold: ".1 .99 .01",
      rate: "1 60 1",
      shoulders: null,
      mirror: null,
    });
    cam.append(
      el(
        "p",
        "Mirror changes horizontal tracking. Mirror preview only changes the camera image. Restart after threshold changes.",
      ),
    );
    if (!c.speechV2) {
      const old = c.speech;
      c.speech = Motion.speechDefaults();
      if (old) {
        c.previousSpeech = old;
        if (old.boost !== 2.3)
          c.speech.boost = Motion.clamp(old.boost, 0.5, 2.5);
        if (old.shape !== 1.35) c.speech.shape = old.shape;
        if (old.response !== 0.033) c.speech.response = old.response;
        if (old.gate !== 0.025) c.speech.gate = old.gate;
      }
      if (c.zero?.headY != null)
        for (const k of ["headY", "bodyY", "headZ", "gazeY"])
          if (Number.isFinite(c.zero[k])) c.zero[k] *= -1;
      delete c.zero.mouth;
      c.speechV2 = true;
    }
    const speech = c.speech;
    const mouth = section(panel, "Mouth movement", true);
    opening.max = 1;
    opening.setAttribute("aria-label", "Mouth opening");
    mouth.append(opening);
    const knobs = [
      field(mouth, speech, "boost", ".5 2.5 .05", "Small movement gain"),
      field(mouth, speech, "shape", "0 3 .05", "Smile & width"),
      field(mouth, speech, "gate", "0 .25 .005", "Closed lip threshold"),
      field(mouth, speech, "response", ".005 .2 .001", "Smoothing (s)"),
    ];
    mouth.append(
      button("Reset mouth settings", () => {
        Object.assign(speech, Motion.speechDefaults());
        knobs.forEach(
          (n, i) => (
            (n.value =
              speech[["boost", "shape", "gate", "response", "amplitude"][i]]),
            n.dispatchEvent(new Event("refresh"))
          ),
        );
        dirty();
      }),
      el(
        "p",
        "Calibrate with lips gently closed. Raise the threshold if the mouth moves at rest. Individual mapping smoothing overrides this setting.",
      ),
    );
    tools = liveTools({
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
    });
    const mapping = section(panel, "Parameter mapping");
    for (const p of api.model().parameters) {
      const box = section(mapping, p.name);
      box.ontoggle = () => {
        if (!box.open || box.childElementCount > 1) return;
        const m = c.maps[p.id] ?? {
          source: p.id,
          min: p.min,
          max: p.max,
          gain: 1,
          smooth: /^blink[LR]$/.test(p.id)
            ? 0.018
            : p.group === "Mouth"
              ? speech.response
              : c.tracking.smooth,
          dead: p.id === "mouth" ? 0 : 0.02,
          invert: false,
        };
        box.onchange = () => (c.maps[p.id] = m);
        fields(box, m, {
          source: [...sources, "Disabled"],
          min: "-999 999 .01",
          max: "-999 999 .01",
          gain: "0 10 .1",
          smooth: ".001 1 .01",
          dead: "0 1 .01",
          invert: null,
        });
      };
    }
    const mic = section(panel, "Microphone & lip-sync");
    device(mic, "audio");
    mic.append(meter);
    fields(mic, c.audio, {
      mode: ["Camera", "Microphone", "Hybrid"],
      gain: "0 100 .5",
      gate: "0 1 .001",
      attack: ".001 1 .01",
      release: ".001 1 .01",
      smoothing: "0 1 .01",
      auto: null,
    });
    const idle = section(panel, "Idle motion");
    fields(idle, c.idle, {
      enabled: null,
      speed: "0 5 .1",
      breathing: "0 1 .05",
      interval: ".5 30 .1",
      duration: ".05 1 .01",
      sway: "0 1 .01",
      tempo: "0 5 .1",
      randomness: "0 1 .1",
      intensity: "0 2 .1",
    });
    const physics = section(panel, "Spring physics");
    physics.append(button("Reset springs", () => state.springs.clear()));
    function group(g) {
      const box = section(physics, g.name);
      g.chain ??= 0;
      fields(box, g, {
        name: null,
        enabled: null,
        input: sources,
        outputs: null,
        stiffness: "1 200 1",
        damping: "0 30 .1",
        mass: ".2 10 .1",
        gravity: "-1 1 .01",
        inertia: "0 5 .1",
        travel: "0 3 .1",
        rotation: "0 90 1",
        gain: "0 5 .1",
        wind: "0 1 .01",
        chain: "0 4 1",
        returnSpeed: ".1 3 .1",
        intensity: "0 3 .1",
      });
      box.append(
        button("Delete group", () => {
          c.groups.splice(c.groups.indexOf(g), 1);
          box.remove();
          dirty();
        }),
      );
    }
    physics.append(
      el("p", "Outputs use comma-separated parameter IDs. Add from a preset."),
    );
    const named = (n) => Motion.defaults().groups.find((g) => g.name === n);
    const [hair, ear, tail] = [named("Hair sides"), named("Ears"), named("Tail")];
    for (const preset of [
      { ...hair, name: "Soft hair", stiffness: 43, damping: 7 },
      { ...hair, name: "Heavy hair", mass: 1.8, damping: 15 },
      { ...ear, name: "Cat ears" },
      { ...tail, name: "Fluffy tail", mass: 1.4, damping: 11 },
      {
        ...hair,
        name: "Clothing",
        input: "bodyX",
        outputs: "clothSway",
        damping: 14,
      },
      {
        ...hair,
        name: "Accessories",
        outputs: "accessorySway",
        stiffness: 105,
      },
    ])
      physics.append(
        button("+ " + preset.name, () => {
          const g = structuredClone(preset);
          const overlaps = c.groups.filter(
            (old) => old.enabled && old.outputs === g.outputs,
          );
          if (
            overlaps.length &&
            !confirm(
              "Disable the existing spring for " +
                g.outputs +
                " before adding this preset?",
            )
          )
            return;
          for (const old of overlaps) old.enabled = false;
          if (overlaps.length)
            for (const box of physics.querySelectorAll("details")) {
              const check = box.querySelector("input[type=checkbox]");
              if (check)
                check.checked =
                  c.groups[
                    [...physics.querySelectorAll("details")].indexOf(box)
                  ]?.enabled ?? false;
            }
          if (!g.outputs.split(",").some((id) => ids.includes(id)))
            toast(
              "Set Outputs to a parameter ID from your rig.",
              "warning",
              6000,
            );
          c.groups.push(g);
          group(g);
          dirty();
        }),
      );
    c.groups.forEach(group);
    pButtons.clear();
    const poses = section(panel, "Expressions • Esc clears");
    function pose(p) {
      const b = button(p.name, () => {
        if (p.mode !== "Hold") activate(p);
      });
      b.onpointerdown = (e) => {
        if (p.mode === "Hold") {
          b.setPointerCapture(e.pointerId);
          activate(p);
        }
      };
      b.onlostpointercapture = () => activate(p, true);
      pButtons.set(p, b);
      poses.append(b);
      p.keepSpeech ??= false;
      const box = section(poses, "Edit " + p.name);
      field(box, p, "name", null, "Name", (x) => {
        b.textContent = x;
        box.firstChild.textContent = "Edit " + x;
      });
      field(box, p, "key", null, "Key", (x) => {
        if (
          x &&
          (x.length !== 1 ||
            c.poses.some(
              (q) => q !== p && q.key.toLowerCase() === x.toLowerCase(),
            ))
        ) {
          p.key = "";
          key.value = "";
          toast("Choose a unique single key", "warning");
        }
      });
      const key = box.lastChild.lastChild;
      fields(box, p, {
        mode: ["Toggle", "Hold", "Timed"],
        seconds: ".1 120 .1",
        priority: "0 100 1",
        fade: ".01 5 .01",
        offset: null,
        keepSpeech: null,
      });
      function targets(dict, options, lo, hi) {
        const pick = el("select");
        for (const [id, name] of options) pick.add(new Option(name, id));
        function row(id) {
          const input = field(
            box,
            dict,
            id,
            lo + " " + hi + " .01",
            options.find((x) => x[0] === id)?.[1] || id,
          );
          const r = input.parentNode;
          r.append(
            button("×", () => {
              delete dict[id];
              r.remove();
              dirty();
            }),
          );
        }
        box.append(
          el(
            "p",
            dict === p.layers
              ? "Layer opacity • 0 hides, 1 reveals"
              : "Parameter values",
          ),
          pick,
          button("Add", () => {
            if (pick.value && !Object.hasOwn(dict, pick.value)) {
              dict[pick.value] = 0;
              row(pick.value);
              dirty();
            }
          }),
        );
        Object.keys(dict).forEach(row);
      }
      targets(
        p.params,
        ids.map((id) => [id, id]),
        -999,
        999,
      );
      targets(
        p.layers,
        api.model().layers.map((l) => [l.id, l.name]),
        0,
        1,
      );
      box.append(
        button("Duplicate", () =>
          add({ ...structuredClone(p), key: "", name: p.name + " copy" }),
        ),
        button("Delete", () => {
          state.active.delete(p);
          pButtons.delete(p);
          c.poses.splice(c.poses.indexOf(p), 1);
          b.remove();
          box.remove();
          dirty();
        }),
      );
    }
    function add(p) {
      c.poses.push(p);
      pose(p);
      dirty();
    }
    poses.append(
      button("New", () =>
        add({
          ...Motion.defaults().poses[0],
          key: "",
          name: "Custom",
          params: {},
        }),
      ),
      button("Clear", () => state.active.clear()),
      button("Register Ctrl+Alt keys", async () => {
        const failed = await rigStudio.output(
          "keys",
          c.poses.filter((p) => p.key && p.mode !== "Hold").map((p) => p.key),
        );
        toast(
          failed.length
            ? "Unavailable: " + failed.join(", ")
            : "Global shortcuts enabled",
        );
      }),
      button("Unregister", () => rigStudio.output("keys", [])),
    );
    c.poses.forEach(pose);
    const out = section(panel, "Stream output"),
      o = c.output;
    for (const w of [1280, 1920, 2560, 3840])
      out.append(
        button(w + "×" + (w * 9) / 16, () => {
          o.width = w;
          o.height = (w * 9) / 16;
          out.querySelectorAll("input")[0].value = w;
          out.querySelectorAll("input")[1].value = o.height;
          dirty();
        }),
      );
    fields(out, o, {
      width: "64 4096 1",
      height: "64 4096 1",
      fps: "1 60 1",
      x: "-4096 4096 1",
      y: "-4096 4096 1",
      scale: ".05 10 .05",
      rotation: "-180 180 1",
      mirror: null,
      top: null,
      background: ["Transparent", "Green", "Blue", "Solid", "Image"],
      color: null,
    });
    out.append(
      el(
        "p",
        "In OBS add a Browser Source, paste the copied URL and match these dimensions. Restart output each session. Replace OBS URL revokes the old link and copies a new one.",
      ),
    );
    const file = el("input");
    file.type = "file";
    file.accept = "image/png,image/jpeg,image/webp";
    file.onchange = () => {
      const f = file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        picture.src = o.image = reader.result;
        o.background = "Image";
        out.querySelector("select").value = "Image";
        dirty();
      };
      reader.readAsDataURL(f);
    };
    if (/^data:image\/(png|jpeg|webp);base64,/.test(o.image))
      picture.src = o.image;
    out.append(file);
    for (const [action, label] of [
      ["window", "Open / resize window"],
      ["copy", "Copy OBS URL"],
      ["rotate", "Replace OBS URL"],
      ["stop", "Stop output"],
    ])
      out.append(
        button(label, async () => {
          try {
            await rigStudio.output(action, {
              width: o.width,
              height: o.height,
              top: o.top,
            });
            streaming = action !== "stop";
            sent = null;
            toast(action === "copy" ? "OBS URL copied" : label);
          } catch (e) {
            toast(e.message, "error");
          }
        }),
      );
  }
  const target = document.createElement("canvas"),
    ctx = target.getContext("2d");
  function frame(t) {
    const o = c.output,
      dt = (t - prev) / 1000;
    prev = t;
    const { audio, face } = devices.read(t, dt);
    const base = { ...api.values() };
    if (c.idle.followMouse !== false && !face)
      mouseFollow(base, Motion.clamp(dt, 0.001, 0.1));

    const result = Motion.evaluate(
      api.model(),
      base,
      c,
      state,
      t / 1000,
      dt,
      face,
      audio,
    );
    const shown = tools.run(t, face, audio, result);
    opening.value = shown.values.mouth ?? 0;
    for (const [p, b] of pButtons)
      b.classList.toggle("primary", state.active.has(p));
    frames++;
    if (t - stamp > 1000) {
      stats.textContent =
        Math.round((frames * 1000) / (t - stamp)) +
        " FPS • " +
        Math.round(dt * 1000) +
        " ms";
      frames = 0;
      stamp = t;
    }
    return shown;
  }
  function background(g, w, h) {
    const o = c.output,
      bg = { Green: "#00ff00", Blue: "#0000ff", Solid: o.color }[o.background];
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    if (o.background === "Image" && picture.naturalWidth)
      g.drawImage(picture, 0, 0, w, h);
  }
  // Preview: src was rendered unrotated at screen resolution around pivot (px, py).
  function paintPreview(src, { dpr, cx, cy, k, px, py }) {
    const o = c.output,
      w = o.width,
      h = o.height;
    if (target.width !== src.width || target.height !== src.height) {
      target.width = src.width;
      target.height = src.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, target.width, target.height);
    const fx = dpr * (cx - (k * w) / 2),
      fy = dpr * (cy - (k * h) / 2);
    target.dataset.frame = Math.round(fx) + "," + Math.round(fy);
    ctx.save();
    ctx.setTransform(dpr * k, 0, 0, dpr * k, fx, fy);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    background(ctx, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(px, py);
    ctx.rotate((o.rotation * Math.PI) / 180);
    if (o.mirror) ctx.scale(-1, 1);
    ctx.translate(-px, -py);
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  }
  // OBS output: send the deformed meshes, not pictures. The output page
  // (web/output.js) draws them with the same renderer; mesh and textures go
  // once per session, then only vertex positions (no GPU read-back, no image
  // encoding — 0.7.4 managed ~5 FPS that way).
  let sent = null;
  const enc = new TextEncoder();
  function textureURL(img) {
    if (img?.src && /^data:image\//.test(img.src)) return img.src;
    try { return img?.toDataURL ? img.toDataURL("image/png") : null; } catch { return null; }
  }
  function sendFrame(scene, ev, view, opts, imageOf) {
    if (!streaming || !on || !window.rigStudio?.out) return;
    const o = c.output, w = o.width, h = o.height, m = api.model();
    const layers = scene.layers.filter((l) => l.mesh?.uvs && l.mesh?.indices);
    const sig = layers.map((l) => l.id + ":" + l.mesh.uvs.length + ":" + l.mesh.indices.length + ":" + (l.clip || []).join("+")).sort().join("|");
    if (!sent || sent.model !== m || sent.sig !== sig) {
      const list = [...layers].sort((x, y) => (x.id < y.id ? -1 : 1));
      sent = { model: m, sig, list, index: new Map(list.map((l, i) => [l.id, i])), verts: list.reduce((n, l) => n + l.mesh.uvs.length, 0), bg: null };
      rigStudio.out("setup", JSON.stringify({ layers: list.map((l) => ({ id: l.id, clip: l.clip || [], uvs: Array.from(l.mesh.uvs), indices: Array.from(l.mesh.indices) })) }));
      for (const l of list) {
        const url = textureURL(imageOf(l.id));
        if (url) rigStudio.out("tex", JSON.stringify({ id: l.id, url }));
      }
    }
    const bgKey = [o.background, o.color, o.background === "Image" ? o.image : ""];
    if (!sent.bg || sent.bg.some((x, i) => x !== bgKey[i])) {
      sent.bg = bgKey;
      rigStudio.out("bg", JSON.stringify({ background: o.background, color: o.color, image: o.background === "Image" ? o.image || null : null }));
    }
    // Same placement as the old composite: view, then output offset, rotation,
    // scale and mirror about the frame centre.
    const r = ((o.rotation || 0) * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
    const sy = o.scale, sx = o.mirror ? -sy : sy, z = view.scale;
    const ax = cs * sx * z, bx = -sn * sy * z, ay = sn * sx * z, by = cs * sy * z;
    const qx = view.dx - w / 2, qy = view.dy - h / 2;
    const tx = w / 2 + o.x + cs * sx * qx - sn * sy * qy, ty = h / 2 + o.y + sn * sx * qx + cs * sy * qy;
    const L = sent.list.map(() => [0, 1, -1, 0]);
    const meta = { w, h, order: [], L, fade: opts.maskFade || null };
    for (const l of layers) {
      const i = sent.index.get(l.id), e = ev.get(l.id);
      meta.order.push(i);
      L[i] = [l.opacity ?? 1, l.hidden ? 1 : 0, e ? e.opacity : -1, e?.profileVisible ? 1 : 0];
    }
    const json = enc.encode(JSON.stringify(meta)), head = (4 + json.length + 3) & ~3;
    const bytes = new Uint8Array(head + sent.verts * 4);
    new DataView(bytes.buffer).setUint32(0, json.length, true);
    bytes.set(json, 4);
    const out = new Float32Array(bytes.buffer, head, sent.verts);
    let k = 0;
    for (const l of sent.list) {
      const p = ev.get(l.id)?.positions, n = l.mesh.uvs.length;
      if (p) for (let j = 0; j < n; j += 2) { const X = p[j], Y = p[j + 1]; out[k + j] = tx + ax * X + bx * Y; out[k + j + 1] = ty + ay * X + by * Y; }
      k += n;
    }
    rigStudio.out("frame", bytes);
  }
  function tick(id) {
    if (!on || id !== epoch) return;
    lastRaf = performance.now();
    if (performance.now() - prev >= 1000 / c.output.fps - 1) draw();
    requestAnimationFrame(() => tick(id));
  }
  // requestAnimationFrame pauses while the window is hidden or minimised; the
  // main process then keeps OBS output going (see desktop/stream.mjs).
  window.rigStudio?.onTick?.(() => {
    // Only when requestAnimationFrame has stalled. Windows timers tick in
    // ~15.6 ms steps, so keep a running schedule (not "time since the last
    // frame") or 30 FPS comes out as ~20.
    const now = performance.now(), p = 1000 / c.output.fps;
    if (!on || !streaming || now - lastRaf < 100 || now < due) return;
    due = Math.max(due + p, now - p / 2);
    draw();
  });
  let lastRaf = 0,
    due = 0;
  function toggle() {
    if (!api.model()) return;
    if (
      !on &&
      api.model().live?.version !== undefined &&
      api.model().live.version !== 1
    )
      return toast("This project uses a different Live Mode version", "error");
    on = !on;
    epoch++;
    document.querySelector(".workspace").classList.toggle("playing", on);
    $("live").textContent = on ? "Exit Live" : "Live";
    $("right").classList.toggle("broadcast", on);
    for (const id of ["left", "auto-rig", "run-script", "undo", "redo"])
      $(id).inert = on;
    api.overlay.hidden = on;
    api.canvas.hidden = on;
    if (on) {
      c = api.model().live || Motion.defaults();
      if (!api.model().live) {
        const heart = c.poses.find((p) => p.name === "Heart eyes");
        const art = api
          .model()
          .layers.filter((l) => /heart.*eye|eye.*heart/i.test(l.name));
        if (!art.length) c.poses.splice(c.poses.indexOf(heart), 1);
        else for (const l of art) heart.layers[l.id] = 1;
        api.model().live = c;
      }
      reset();
      const upgraded = Motion.upgradePoses(c);
      if (upgraded) {
        dirty();
        toast("Updated " + upgraded + " expression presets (Save to keep)");
      }
      window.addEventListener("pointermove", onMove);
      document.documentElement.addEventListener("pointerleave", onLeave);
      try {
        controls();
      } catch (e) {
        toggle();
        toast("Unable to load Live settings: " + e.message, "error");
        return;
      }
      $("right").scrollTop = 0;
      api.canvas.after(target);
      target.className = "liveCanvas";
      tick(epoch);
    } else {
      tools?.close();
      tools = null;
      picture.removeAttribute("src");
      target.remove();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      mouse = null;
      devices.stop("video");
      devices.stop("audio");
      streaming = false;
      window.rigStudio?.output("stop");
      window.rigStudio?.output("keys", []);
      draw();
    }
  }
  $("live").onclick = toggle;
  window.addEventListener("beforeunload", () => {
    if (on) {
      devices.stop("video");
      devices.stop("audio");
    }
  });
  return {
    get on() {
      return on;
    },
    get output() {
      return c.output;
    },
    get streaming() {
      return streaming;
    },
    target,
    set map(v) {
      map = v;
    },
    view: () => tools?.view() ?? { zoom: 1, x: 0, y: 0 },
    frame,
    sendFrame,
    paintPreview,
    toggle,
  };
};
