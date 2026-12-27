(() => {
  const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x)),
    mix = (a, b, t) => a + (b - a) * t;
  function signals(r, aspect = 1) {
    const p = r.faceLandmarks[0],
      m = r.facialTransformationMatrixes[0].data;
    const b = Object.fromEntries(
      r.faceBlendshapes[0].categories.map((c) => [c.categoryName, c.score]),
    );
    const avg = (k) => (b[k + "Left"] + b[k + "Right"]) / 2;
    const headX = Math.atan2(m[8], m[10]) * 1.91,
      headY = Math.asin(clamp(m[9])) * 1.91;
    const smile = avg("mouthSmile"),
      frown = avg("mouthFrown");
    const distance = (i, j) =>
      Math.hypot((p[i].x - p[j].x) * aspect, p[i].y - p[j].y);
    const lips = distance(13, 14) / Math.max(0.001, distance(61, 291));
    const s = {
      headX,
      headY,
      headZ: Math.atan2(-m[1], m[5]) * 1.91,
      positionX: 4 * (p[1].x - 0.5),
      positionY: 4 * (p[1].y - 0.5),
      depth: Math.abs(p[454].x - p[234].x) * 3 - 1,
      bodyX: headX * 0.45,
      bodyY: headY * 0.45,
      gazeX:
        2 *
        (b.eyeLookOutLeft +
          b.eyeLookInRight -
          b.eyeLookInLeft -
          b.eyeLookOutRight),
      gazeY: 2.4 * (avg("eyeLookUp") - avg("eyeLookDown")),
      lipGap: lips,
      jawOpen: b.jawOpen,
      mouth: Math.max(0, (0.68 * lips) / 0.63 + (0.32 * b.jawOpen) / 0.68),
      round: Math.max(b.mouthPucker, b.mouthFunnel),
      jaw: b.jawRight - b.jawLeft,
      mouthForm: 2 * (smile - frown),
      mouthWidth:
        2 * avg("mouthStretch") + smile - b.mouthPucker - b.mouthFunnel,
      smile,
      frown,
      cheekPuff: b.cheekPuff,
    };
    for (const side of ["Left", "Right"]) {
      const k = side[0],
        d = b["browDown" + side],
        u = b["browOuterUp" + side];
      const [a, bottom, left, right] =
        k === "L" ? [386, 374, 362, 263] : [159, 145, 33, 133];
      const width = distance(left, right);
      if (width > 0.012) s["opening" + k] = distance(a, bottom) / width;
      s["blink" + k] = clamp(
        (b["eyeBlink" + side] -
          0.36 * b["eyeLookDown" + side] * (1 - b["eyeBlink" + side])) *
          1.38,
        0,
        1,
      );
      s["brow" + k + "Y"] = u + b.browInnerUp - 2 * d;
      s["brow" + k + "Angle"] = u - b.browInnerUp + d;
      s["brow" + k + "Form"] = 2 * d - b.browInnerUp;
    }
    return s;
  }
  function spring(state, input, g, dt, t) {
    dt = clamp(dt, 0.001, 0.08);
    const x = state,
      limit = Math.min(g.travel, g.rotation / 30);
    const target = clamp(
      (((input - (x.last ?? input)) * g.inertia) / Math.max(0.008, dt)) *
        -0.08 +
        g.wind * Math.sin(t * 3) +
        g.gravity,
      -limit,
      limit,
    );
    x.last = input;
    const n = Math.ceil(dt * 240) + 1,
      h = dt / n;
    for (let i = 0; i < n; i++) {
      x.v = clamp(
        x.v +
          (h *
            ((target - x.y) * g.stiffness * g.returnSpeed - x.v * g.damping)) /
            g.mass,
        -20,
        20,
      );
      x.y = clamp(x.y + x.v * h, -limit, limit);
    }
    return clamp(x.y * g.intensity, -limit, limit);
  }
  // Expression presets. Brow conventions from the auto rig: Y +1 raises, Angle +1 and
  // Form +1 pull the inner ends down (angry), -1 lifts them (sad / worried).
  // Every preset sets "mouth" explicitly: a character whose artwork has an open mouth
  // rests at mouth 0.5, and without this every expression sat on a half-open mouth
  // (Angry and Sad looked shocked). Speech still opens the mouth further (see evaluate).
  const POSES = {
    Happy: { mouth: 0.2, mouthForm: 1, blinkL: 0.15, blinkR: 0.15, browLY: 0.35, browRY: 0.35, browLForm: -0.3, browRForm: -0.3 },
    Angry: { mouth: 0, headY: -4, browLY: -0.7, browRY: -0.7, browLAngle: 1, browRAngle: 1, browLForm: 1, browRForm: 1, blinkL: 0.3, blinkR: 0.3, mouthForm: -1, mouthWidth: -0.25 },
    Sad: { mouth: 0, browLY: 0.25, browRY: 0.25, browLAngle: -1, browRAngle: -1, browLForm: -1, browRForm: -1, blinkL: 0.25, blinkR: 0.25, mouthForm: -1, gazeY: -0.35, headY: -6 },
    Surprised: { mouth: 0.75, vowelO: 0.3, browLY: 1, browRY: 1, browLForm: -0.4, browRForm: -0.4, mouthWidth: -0.3, blinkL: 0, blinkR: 0 },
    Sleepy: { mouth: 0, blinkL: 0.65, blinkR: 0.65, browLY: -0.3, browRY: -0.3, headZ: 6 },
    Closed: { blinkL: 1, blinkR: 1 },
    Embarrassed: { mouth: 0, gazeX: 0.7, gazeY: -0.3, headY: -8, browLForm: -0.6, browRForm: -0.6, mouthForm: -0.4, blinkL: 0.2, blinkR: 0.2 },
    Crying: { mouth: 0.15, blinkL: 0.9, blinkR: 0.9, mouthForm: -1, browLAngle: -1, browRAngle: -1, browLForm: -1, browRForm: -1 },
    "Heart eyes": { mouth: 0.3, mouthForm: 1, browLY: 0.4, browRY: 0.4 },
    Neutral: {},
    Smug: { mouth: 0.12, mouthForm: 0.7, blinkL: 0.35, blinkR: 0.5, browLY: 0.45, browRY: -0.25, headZ: -6, gazeX: 0.3 },
    Confused: { mouth: 0, browLY: 0.8, browRY: -0.5, browLForm: -0.5, browRForm: 0.5, mouthForm: -0.4, mouthWidth: -0.3, headZ: 8 },
  };
  // Earlier built-in presets (0.6/0.7.0, then 0.7.2). A saved preset still equal to one
  // of these was never edited by the user, so it is upgraded; edited presets are left alone.
  const OLD_POSES = {
    Happy: [{ mouthForm: 1 }, { mouthForm: 1, blinkL: 0.15, blinkR: 0.15, browLY: 0.35, browRY: 0.35, browLForm: -0.3, browRForm: -0.3 }],
    Angry: [{ browLForm: 1, browRForm: 1, mouthForm: -0.6 }, { browLY: -0.7, browRY: -0.7, browLAngle: 1, browRAngle: 1, browLForm: 1, browRForm: 1, blinkL: 0.3, blinkR: 0.3, mouthForm: -0.8, mouthWidth: -0.25 }],
    Sad: [{ browLForm: -1, browRForm: -1, mouthForm: -1 }, { browLY: 0.25, browRY: 0.25, browLAngle: -1, browRAngle: -1, browLForm: -1, browRForm: -1, blinkL: 0.25, blinkR: 0.25, mouthForm: -1, gazeY: -0.35, headY: -6 }],
    Surprised: [{ mouth: 1, browLY: 1, browRY: 1 }, { mouth: 1, vowelO: 0.5, browLY: 1, browRY: 1, browLForm: -0.4, browRForm: -0.4, mouthWidth: -0.3 }],
    Sleepy: [{ blinkL: 0.65, blinkR: 0.65 }, { blinkL: 0.65, blinkR: 0.65, browLY: -0.3, browRY: -0.3, headZ: 6 }],
    Embarrassed: [{ gazeX: 0.7, headY: -10 }, { gazeX: 0.7, gazeY: -0.3, headY: -8, browLForm: -0.6, browRForm: -0.6, mouthForm: -0.3, blinkL: 0.2, blinkR: 0.2 }],
    Crying: [{ blinkL: 0.9, blinkR: 0.9, mouthForm: -1 }, { blinkL: 0.9, blinkR: 0.9, mouthForm: -1, browLAngle: -1, browRAngle: -1, browLForm: -1, browRForm: -1 }],
    "Heart eyes": [{ mouthForm: 1 }, { mouthForm: 1, browLY: 0.4, browRY: 0.4 }],
    Smug: [{ mouthForm: 0.7, blinkL: 0.35, blinkR: 0.5, browLY: 0.45, browRY: -0.25, headZ: -6, gazeX: 0.3 }],
    Confused: [{ browLY: 0.8, browRY: -0.5, browLForm: -0.5, browRForm: 0.5, mouthForm: -0.35, mouthWidth: -0.3, headZ: 8 }],
  };
  // Per-group hair springs (0.7.6). Older projects had one "Hair" spring on hairSway.
  const spring0 = { enabled: true, input: "headX,headZ", gravity: 0, inertia: 1, travel: 1, rotation: 30, gain: 1, wind: 0, returnSpeed: 1, intensity: 1 };
  // 0.7.9: less damping than 0.7.6 (damping ratio ~0.38 instead of ~0.5)
  // and more inertia, so the hair overshoots and bounces a few times before it
  // settles. The ahoge is the springiest.
  const HAIR_GROUPS = [
    ["Hair front", "hairFrontSway", 80, 7, 1, 1.35],
    ["Hair sides", "hairSideSway,hairSway", 60, 6, 1, 1.4],
    ["Hair back", "hairBackSway", 38, 5.6, 1.4, 1.3],
    ["Ahoge", "ahogeSway", 110, 4, 0.8, 1.6],
  ].map(([name, outputs, stiffness, damping, mass, inertia]) => ({ ...spring0, name, outputs, stiffness, damping, mass, inertia }));
  // Untouched 0.7.6 hair groups (stiffness, damping, mass): upgraded to the bouncier ones.
  const HAIR_076 = { "Hair front": [80, 9, 1], "Hair sides": [60, 8, 1], "Hair back": [38, 8, 1.4], Ahoge: [110, 5, 0.8] };
  const OLD_HAIR = { ...spring0, name: "Hair", outputs: "hairSway", stiffness: 65, damping: 8, mass: 1 };
  const ALL_HAIR = "hairSway,hairFrontSway,hairSideSway,hairBackSway,ahogeSway";
  function upgradeGroups(groups) {
    let changed = 0;
    for (let i = 0; i < (groups || []).length; i++) {
      const g = groups[i];
      if (is076(g)) {
        const now = HAIR_GROUPS.find((h) => h.name === g.name);
        Object.assign(g, { damping: now.damping, inertia: now.inertia });
        changed++;
        continue;
      }
      if (String(g.outputs).replace(/\s/g, "") !== "hairSway") continue;
      if (Object.keys(OLD_HAIR).every((k) => g[k] === OLD_HAIR[k])) { groups.splice(i, 1, ...structuredClone(HAIR_GROUPS)); i += HAIR_GROUPS.length - 1; }
      else g.outputs = ALL_HAIR; // customised: keep its feel, drive every hair group
      changed++;
    }
    return changed;
  }
  function is076(g) {
    const old = HAIR_076[g.name], now = HAIR_GROUPS.find((h) => h.name === g.name);
    return !!(old && now && g.stiffness === old[0] && g.damping === old[1] && g.mass === old[2] && g.inertia === 1 && g.outputs === now.outputs);
  }
  const effective = new WeakMap();
  function effectiveGroups(groups) {
    if (!groups) return defaults().groups;
    if (!groups.some((g) => String(g.outputs).replace(/\s/g, "") === "hairSway" || is076(g))) return groups;
    if (!effective.has(groups)) { const copy = structuredClone(groups); upgradeGroups(copy); effective.set(groups, copy); }
    return effective.get(groups);
  }
  function upgradePoses(c) {
    let changed = upgradeGroups(c.groups);
    for (const p of c.poses || [])
      if ((OLD_POSES[p.name] || []).some((o) => JSON.stringify(p.params) === JSON.stringify(o))) {
        p.params = { ...POSES[p.name] };
        changed++;
      }
    for (const name of ["Smug", "Confused"])
      if (c.poses && !c.poses.some((p) => p.name === name)) {
        c.poses.push({ name, params: { ...POSES[name] }, layers: {}, key: "", mode: "Toggle", priority: c.poses.length, fade: 0.15, seconds: 2, offset: false });
        changed++;
      }
    return changed;
  }
  function defaults() {
    const poses = POSES;
    return {
      version: 1,
      tracking: {
        gain: 1,
        smooth: 0.08,
        threshold: 0.5,
        mirror: false,
        rate: 24,
      },
      zero: {},
      maps: {},
      idle: {
        enabled: true,
        speed: 1,
        breathing: 0.6,
        interval: 4,
        duration: 0.18,
        sway: 0.14,
        tempo: 1,
        randomness: 0.65,
        intensity: 1,
      },
      audio: {
        mode: "Hybrid",
        gate: 0.012,
        gain: 6,
        attack: 0.04,
        release: 0.13,
        smoothing: 0.65,
        auto: true,
      },
      output: {
        width: 1280,
        height: 720,
        fps: 30,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        mirror: false,
        top: false,
        background: "Transparent",
        color: "#00ff00",
      },
      groups: [...structuredClone(HAIR_GROUPS), ...["earL,earR", "tail"].map((outputs, i) => ({
        name: ["Ears", "Tail"][i],
        enabled: true,
        input: i === 1 ? "headX" : "headX,headZ",
        outputs,
        stiffness: [95, 30][i],
        damping: 8,
        mass: 1,
        gravity: 0,
        inertia: 1,
        travel: 1,
        rotation: 30,
        gain: 1,
        wind: 0,
        returnSpeed: 1,
        intensity: 1,
      }))],
      poses: Object.entries(poses).map(([name, params], i) => ({
        name,
        params,
        layers: {},
        key: i < 10 ? String((i + 1) % 10) : "",
        mode: "Toggle",
        priority: i,
        fade: 0.15,
        seconds: 2,
        offset: false,
      })),
    };
  }
  function blinkCycle(phase) {
    const u = clamp(Math.min(phase / 0.32, (1 - phase) / 0.48), 0, 1);
    return u * u * (3 - 2 * u);
  }
  function eyeClosure(face, zero, cfg, id) {
    const side = id.slice(-1),
      rest = clamp(zero[id] || 0, 0, 0.75);
    const score = ((face[id] || 0) - rest) / (1 - rest);
    const gap = face["opening" + side],
      open = zero["opening" + side];
    // Relative lid distance confirms a fast closure even when the blendshape peaks early.
    const lids =
      open > 0.09 && Number.isFinite(gap)
        ? clamp((0.78 - gap / open) / 0.6, 0, 1)
        : 0;
    const gate = cfg.blinkGate ?? 0.045;
    const u = clamp(
      (Math.max(score, lids) - gate) /
        Math.max(0.12, (cfg.blinkFull ?? 0.78) - gate),
      0,
      1,
    );
    return u * u * (3 - 2 * u);
  }
  function evaluate(model, base, c, state, t, dt, face, audio) {
    dt = clamp(dt, 0.001, 0.08);
    const v = { ...base },
      a = c.idle,
      k = a.enabled ? a.intensity : 0,
      s = t * a.tempo;
    if (!state.next || t > state.next + a.duration)
      state.next = t + a.interval * (1 + a.randomness * (Math.random() - 0.5));
    const blink = blinkCycle((t - state.next) / a.duration);
    const idle = {
      blinkL: blink,
      blinkR: blink,
      headX: a.sway * Math.sin(s),
      headY: a.sway * 0.5 * Math.sin(s * 0.7),
      headZ: a.sway * 0.4 * Math.cos(s),
      bodyX: a.sway * Math.sin(s * 0.6),
      gazeX: 0.13 * Math.sin(s * 1.75),
      gazeY: 0.06 * Math.cos(s * 2),
      tail: a.sway * Math.cos(s * 2),
      earL: a.sway * Math.sin(s * 3),
      earR: a.sway * Math.cos(s * 3),
      hairSway: a.sway * Math.sin(s),
      breath: (a.breathing * (1 + Math.sin(t * a.speed * 1.65))) / 2,
    };
    const speech = c.speech ?? speechDefaults();
    const cfg = c.axes || {},
      profile = c.profile;
    const gain = (id) => (cfg[id] ?? 1) * (cfg["invert" + id] ? -1 : 1);
    const delta = (id) => face[id] - (c.zero[id] || 0);
    const calibrated =
      face && Number.isFinite(face.mouth)
        ? response(delta("mouth"), speech, profile)
        : null;
    let micShare = 0;
    if (face) state.tracked = true;
    const trackedBlink = (id) => {
      const own = eyeClosure(face, c.zero, cfg, id);
      const far = (face.headX || 0) * (id === "blinkL" ? 1 : -1);
      if (far < 0.68) return own;
      const other = eyeClosure(
        face,
        c.zero,
        cfg,
        id === "blinkL" ? "blinkR" : "blinkL",
      );
      return mix(own, other, clamp((far - 0.68) * 2, 0, 0.85));
    };
    const synced =
      face && cfg.sync
        ? Math.max(trackedBlink("blinkL"), trackedBlink("blinkR"))
        : null;
    const layers = {},
      spans = {};
    for (const p of model.parameters) {
      const id = p.id,
        span = (spans[id] = Math.max(Math.abs(p.min), Math.abs(p.max))),
        m = c.maps[id] || {},
        src = m.source || id;
      let x = (base[id] ?? p.defaultValue) + k * (idle[id] || 0) * span;
      let f = face?.[src];
      if (Number.isFinite(f)) {
        f = delta(src);
        if (id === "mouth" && src === "mouth") f = calibrated;
        if (src === "blinkL" || src === "blinkR")
          f = synced ?? trackedBlink(src);
        if (src.startsWith("brow")) f *= cfg.brow ?? 0.8;
        if (id === "mouthWidth" || id === "mouthForm")
          f *=
            speech.shape *
            (profile && f > 0
              ? id === "mouthWidth"
                ? profile.widthGain
                : profile.smileGain
              : 1);
        f *= gain(src);
        if (c.tracking.mirror && /X$|headZ/.test(src)) f = -f;
        f =
          Math.abs(f) < (m.dead || 0)
            ? 0
            : f *
              (m.invert ? -1 : 1) *
              (id === "mouth" || /^blink[LR]$/.test(id) ? 1 : c.tracking.gain) *
              (m.gain ?? 1);
        const lo = m.min ?? p.min,
          hi = m.max ?? p.max;
        x = clamp(f >= 0 ? f * hi : -f * lo, lo, hi);
      }
      if (id === "mouth") {
        if (!face && state.tracked) x = 0;
        if (c.audio.mode === "Microphone") {
          x = audio?.mouth ?? 0;
          micShare = x;
        }
        if (audio && c.audio.mode === "Hybrid") {
          if (!face) {
            x = audio.mouth;
            micShare = x;
          } else {
            // Attenuate the audio envelope during bilabial closures.
            const gate = clamp((face.lipGap ?? 1) / 0.09, 0, 1);
            micShare = 0.28 * Math.max(0, audio.mouth - x) * gate;
            x += micShare;
          }
        }
        x = clamp(x, m.min ?? p.min, m.max ?? p.max);
      }
      if (/^vowel[AIUEO]$/.test(id) && audio && c.audio.mode !== "Camera") {
        const round = clamp(face?.round || 0, 0, 1);
        const amount =
          c.audio.mode === "Hybrid" && face
            ? clamp((calibrated ?? 0) * 5, 0, 1)
            : 1;
        x = amount * (audio[id] || 0) * (/A|O/.test(id) ? 0.45 : 0.8);
        if (c.audio.mode === "Hybrid" && face)
          x =
            amount *
            (x * (1 - round) +
              round * (id === "vowelU" ? 0.55 : id === "vowelO" ? 0.25 : 0));
      }
      const speaking =
        id === "mouth" ||
        id === "mouthWidth" ||
        id === "mouthForm" ||
        /^vowel[AIUEO]$/.test(id);
      if (id === "blinkL" || id === "blinkR") {
        const held = (state.hold ??= {});
        const limit = m.max ?? p.max;
        if (x >= limit * 0.94 && limit > 0) held[id] = t + 0.052;
        if (t < held[id]) x = limit;
        const prev = state.smooth[id] ?? x;
        const tau = m.smooth ?? (x > prev ? 0.012 : 0.034);
        let y = mix(prev, x, 1 - Math.exp(-dt / Math.max(0.001, tau)));
        if (y >= limit * 0.94 && x >= limit * 0.94) y = limit;
        if (x === 0 && y < 0.018) y = 0;
        v[id] = state.smooth[id] = y;
        continue;
      }
      const smoothing =
        m.smooth ?? (speaking ? speech.response : c.tracking.smooth);
      v[id] = state.smooth[id] = mix(
        state.smooth[id] ?? x,
        x,
        1 -
          Math.exp(
            -dt /
              Math.max(
                0.001,
                smoothing *
                  (speaking
                    ? 1
                    : 1 /
                      (1 +
                        Math.min(
                          1,
                          (Math.abs(x - (state.smooth[id] ?? x)) /
                            (span || 1)) *
                            2,
                        ))),
              ),
          ),
      );
      if (speaking && x === 0 && Math.abs(v[id]) < 0.002)
        v[id] = state.smooth[id] = 0;
    }
    const speakingId = (id) => /^mouth|^vowel/.test(id);
    for (const pose of [...c.poses].sort((a, b) => a.priority - b.priority)) {
      const e = state.active.get(pose);
      if (!e) continue;
      e.weight = clamp(
        e.weight + ((e.until > t ? 1 : -1) * dt) / pose.fade,
        0,
        1,
      );
      if (!e.weight) {
        state.active.delete(pose);
        continue;
      }
      for (const p of model.parameters) {
        const target =
          pose.params[p.id] ??
          (pose.name === "Neutral" ? p.defaultValue : null);
        if (target != null && !(pose.keepSpeech && speakingId(p.id))) {
          const additive = pose.offset || /^head[XYZ]$/.test(p.id);
          // Mouth: the expression sets the shape at rest; talking (camera or
          // microphone) still opens it further instead of being frozen.
          const talk =
            p.id === "mouth"
              ? Math.max(0, v[p.id] - (face || audio ? 0 : p.defaultValue))
              : 0;
          const goal = /^blink[LR]$/.test(p.id)
            ? Math.max(target, v[p.id])
            : p.id === "mouth" && !pose.offset
              ? clamp(Math.max(target, talk), p.min, p.max)
              : target + (additive ? v[p.id] : 0);
          v[p.id] = mix(v[p.id], goal, e.weight);
        }
      }
      for (const [id, value] of Object.entries(pose.layers)) {
        const l = model.layers.find((l) => l.id === id);
        if (l)
          layers[id] = mix(
            layers[id] ?? (l.hidden ? 0 : l.opacity),
            value,
            e.weight,
          );
      }
    }
    for (const g of c.groups)
      if (g.enabled) {
        if (!state.springs.has(g)) state.springs.set(g, { y: 0, v: 0 });
        const y = spring(
          state.springs.get(g),
          g.gain *
            String(g.input)
              .split(",")
              .map((s) => s.trim())
              .reduce(
                (sum, id) =>
                  sum +
                  (spans[id]
                    ? v[id] / spans[id]
                    : face
                      ? delta(id) * gain(id) || 0
                      : 0),
                0,
              ),
          g,
          dt,
          t,
        );
        let signal = y;
        if (g.chain) {
          const stages = (state.springs.get(g).links ??= []);
          for (let i = 0; i < Math.min(4, g.chain); i++)
            signal = spring(
              (stages[i] ??= { y: 0, v: 0 }),
              signal,
              { ...g, wind: 0 },
              dt,
              t,
            );
        }
        for (const id of g.outputs.split(",").map((x) => x.trim()))
          if (spans[id]) v[id] += signal * spans[id];
      }
    for (const p of model.parameters)
      v[p.id] = Number.isFinite(v[p.id])
        ? clamp(v[p.id], p.min, p.max)
        : p.defaultValue;
    // Give older rigs a gentle whole-body follow when they have no dedicated channels.
    const follow = {};
    for (const id of ["positionX", "positionY", "depth", "bodyX", "bodyY"]) {
      const raw = face?.[id];
      const target = Number.isFinite(raw)
        ? (raw - (c.zero[id] || 0)) *
          gain(id) *
          c.tracking.gain *
          (id.endsWith("X") && c.tracking.mirror ? -1 : 1)
        : k * (idle[id] || 0);
      follow[id] = spans[id]
        ? 0
        : (state.smooth[id] = mix(
            state.smooth[id] ?? 0,
            clamp(target),
            1 - Math.exp(-dt / (cfg.delay ?? 0.16)),
          ));
    }
    return { values: v, layers, follow, calibrated, micShare };
  }
  function speechDefaults() {
    return { boost: 1, shape: 1, gate: 0.006, response: 0.04, amplitude: 1 };
  }
  function response(raw, s, profile) {
    const threshold = Math.max(s.gate, profile?.noise || 0);
    const high = profile?.wide || 1;
    const u = clamp((raw - threshold) / Math.max(0.05, high - threshold), 0, 1);
    // A soft correction anchors small and conversational calibration samples.
    const normal = profile
      ? clamp(
          (profile.normal - threshold) / Math.max(0.05, high - threshold),
          0,
          1,
        )
      : 0.35;
    const slight = profile
      ? clamp(
          (profile.slight - threshold) / Math.max(0.05, high - threshold),
          0,
          1,
        )
      : 0.12;
    const adjust = profile
      ? clamp((0.35 - normal) * 1.1 + (0.12 - slight) * 1.2, -0.28, 0.28)
      : 0;
    const curved = u * (1 + (0.26 * (s.boost - 1) + adjust) * (1 - u));
    return clamp(curved * (s.amplitude ?? 1), 0, 1);
  }
  function calibrate(rows) {
    const percentile = (a, p) =>
      [...a].sort((a, b) => a - b)[Math.floor((a.length - 1) * p)];
    const median = (a, k) =>
      percentile(
        a.map((x) => x[k]),
        0.5,
      );
    if (
      rows.length !== 6 ||
      rows.some(
        (a) => a.length < 10 || a.some((x) => !Number.isFinite(x.mouth)),
      )
    )
      throw Error("Too few reliable samples");
    const [rest, small, talk, wide, smile, end] = rows;
    const neutral = median(rest, "mouth"),
      max = median(wide, "mouth") - neutral;
    const noise = percentile(
      rest.map((x) => Math.abs(x.mouth - neutral)),
      0.9,
    );
    const slight = median(small, "mouth") - neutral;
    if (
      max < 0.22 ||
      noise > 0.04 ||
      Math.abs(median(end, "mouth") - neutral) > 0.07 ||
      slight <= noise ||
      slight >= max ||
      percentile(
        talk.map((x) => x.mouth),
        0.85,
      ) <
        neutral + 0.025 ||
      median(smile, "smile") - median(rest, "smile") < 0.035
    )
      throw Error(
        "Unclear range. Repeat with steady lighting, a small opening, speech and a full smile.",
      );
    const zero = Object.fromEntries(
      Object.keys(rest[0])
        .filter((k) => Number.isFinite(rest[0][k]))
        .map((k) => [k, median(rest, k)]),
    );
    return {
      zero,
      profile: {
        wide: max,
        noise: Math.min(0.035, noise * 1.25),
        slight,
        normal: median(talk, "mouth") - neutral,
        smileGain: clamp(
          0.85 / Math.max(0.1, median(smile, "mouthForm") - zero.mouthForm),
          0.55,
          1.5,
        ),
        widthGain: clamp(
          0.65 / Math.max(0.1, median(smile, "mouthWidth") - zero.mouthWidth),
          0.6,
          1.4,
        ),
      },
    };
  }
  globalThis.Motion = {
    blinkCycle,
    response,
    calibrate,
    signals,
    spring,
    defaults,
    upgradePoses,
    upgradeGroups,
    effectiveGroups,
    evaluate,
    clamp,
    speechDefaults,
  };
})();
