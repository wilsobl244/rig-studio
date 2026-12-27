// Projection in document coordinates, before the neck's rigid roll.
(() => {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    xy = (b) => b.parameterIds?.join(",") === "headX,headY";
  function landmarks(m, baseOnly = false) {
    const d = new Map(m.deformers.map((o) => [o.id, o]));
    const face =
      m.layers.find(
        (l) =>
          l.parentId === "auto-head-warp" && l.role === "face" && !l.hidden,
      ) || m.layers.find((l) => /face.?base|顔ベース/i.test(l.name));
    const g = d.get("auto-head-warp")?.grid;
    const base = face ||
      g || { x: m.width * 0.3, y: 0, w: m.width * 0.4, h: m.height * 0.3 };
    const { x, y, w, h } = base;
    const p = {},
      put = (key, u, v) => (p[key] = [x + u * w, y + v * h]);
    const anchor = (key, id, u, v) => {
      const pt = d.get(id)?.pivot;
      if (pt) p[key] = [pt.x, pt.y];
      else put(key, u, v);
    };
    put("Center", 0.5, 0.52);
    put("Crown", 0.5, 0);
    put("Hairline", 0.5, 0.25);
    put("Forehead", 0.5, 0.36);
    put("Chin", 0.5, 1);
    anchor("Neck", "group-head", 0.5, 1);
    anchor("Nose", "auto-nose", 0.5, 0.71);
    anchor("Mouth", "auto-mouth", 0.5, 0.84);
    for (const [side, sign] of [
      ["R", -1],
      ["L", 1],
    ]) {
      const u = 0.5 + sign * 0.23;
      anchor("Eye " + side, "auto-eye-" + side, u, 0.56);
      anchor("Brow " + side, "auto-brow-" + side, u, 0.43);
      anchor("Ear " + side, "auto-ear-" + side, 0.5 + sign * 0.5, 0.47);
      put("Temple " + side, 0.5 + sign * 0.5, 0.46);
      put("Cheek " + side, 0.5 + sign * 0.46, 0.72);
      put("Jaw " + side, 0.5 + sign * 0.31, 0.87);
      const e = p["Eye " + side],
        eye = m.layers.find(
          (l) => l.parentId === "auto-eye-" + side && l.role === "sclera",
        );
      const iris = m.layers.find(
        (l) =>
          l.parentId === "auto-eye-" + side && l.role === "iris" && !l.hidden,
      );
      p["Iris " + side] = iris
        ? [iris.x + iris.w / 2, iris.y + iris.h / 2]
        : [...e];
      for (const k of [-1, 1])
        p[(k === 1 ? "Outer " : "Inner ") + side] = [
          e[0] + (sign * k * (eye?.w ?? w * 0.28)) / 2,
          e[1],
        ];
      const lips = d.get("auto-mouth")?.grid;
      p["Corner " + side] = [
        p.Mouth[0] + sign * (lips?.w || w * 0.36) * 0.31,
        p.Mouth[1],
      ];
    }
    p.Bridge = [p.Nose[0], (p["Eye L"][1] + p["Eye R"][1]) / 2];
    p.UpperLip = [p.Mouth[0], p.Mouth[1] - h * 0.03];
    p.LowerLip = [p.Mouth[0], p.Mouth[1] + h * 0.03];
    if (!baseOnly)
      for (const [key, pt] of Object.entries(m.settings?.anatomy?.points || {}))
        if (
          Object.hasOwn(p, key) &&
          Array.isArray(pt) &&
          pt.length === 2 &&
          pt.every(Number.isFinite)
        )
          p[key] = pt;
    return p;
  }
  function projection(model, v, objects) {
    const cfg = model.settings?.anatomy || {},
      warp = objects.get("auto-head-warp");
    if (
      cfg.legacy ||
      !warp?.bindings.some((b) => xy(b) && b.generated) ||
      // 0.8.4: rigs with the keyform face turn (a "Face" warp from Auto Rig 10+)
      // turn entirely through editable warp keyforms; this projection would
      // skip those keys and override them.
      objects.get("auto-face-warp")?.bindings.some((b) => xy(b) && b.generated && b.gen >= 10) ||
      objects
        .get("group-head")
        ?.bindings.some(
          (b) =>
            !b.generated &&
            RigCore.bindingParams(b).some(
              (k) => k === "headX" || k === "headY",
            ),
        )
    )
      return;
    const jaw = clamp((v.mouth ?? 0) - 0.5, 0, 0.5) * 2 * (cfg.jaw ?? 1);
    if (!v.headX && !v.headY && !jaw) return;
    const p = landmarks(model),
      [cx, cy] = p.Center,
      rx = Math.max(10, (p["Temple L"][0] - p["Temple R"][0]) * 0.5),
      ry = Math.max(10, (p.Chin[1] - p.Crown[1]) * 0.5);
    const angle =
        (clamp(v.headX || 0, -(cfg.limit || 30), cfg.limit || 30) * Math.PI) /
        180,
      pitch = (clamp(v.headY || 0, -30, 30) * Math.PI) / 180;
    const sx = Math.sin(angle),
      sy = Math.sin(pitch),
      k = clamp(cfg.depth ?? 1, 0, 1.3);
    const dx = rx * sx * k,
      dy = -ry * sy * k,
      bend = sx * sy * 0.17;
    // Rounded surface with a bounded derivative near the silhouette. The nose
    // and the mouth form the central plane while the jaw follows the neck.
    const base = cfg.points ? landmarks(model, true) : p;
    const edits = Object.keys(cfg.points || {}).filter(
      (id) => p[id] && id !== "Center",
    );
    function guide(x, y) {
      if (!edits.length) return [x, y];
      let ax = 0,
        ay = 0,
        total = 0;
      for (const id of edits) {
        const [u, w] = base[id],
          r = Math.max(0, 1 - Math.hypot(x - u, y - w) / (0.48 * rx)) ** 2;
        ax += clamp(p[id][0] - u, -rx * 0.1, rx * 0.1) * r;
        ay += clamp(p[id][1] - w, -rx * 0.1, rx * 0.1) * r;
        total += r;
      }
      const amount = Math.hypot(sx, sy) / Math.max(1, total);
      return [x + amount * ax, y + amount * ay];
    }
    function surface(x, y) {
      const u = (x - cx) / rx,
        w = (y - cy) / ry;
      const lower = clamp(
        (y - p.Nose[1]) / Math.max(1, p.Chin[1] - p.Nose[1]),
        0,
        1,
      );
      const depth = 0.24 + 0.46 / (1 + 1.75 * u * u + 0.5 * w * w);
      return [
        x + dx * (depth + 0.075 * lower) - 0.09 * sx * sx * (x - cx),
        y +
          dy * (0.14 + 0.28 / (1 + u * u + w * w) - 0.13 * lower) +
          bend * (x - cx) +
          jaw * ry * 0.036 * lower * lower,
      ];
    }
    function prepare(o) {
      if (o.mesh && o.parentId === "auto-hair-back" && /nape/i.test(o.name))
        return "nape";
      if (o === warp) return "surface";
      if (
        o.parentId === warp.id &&
        o.id.startsWith("auto-") &&
        o.bindings.some((b) => xy(b) && b.generated)
      )
        return o.id.slice(5);
      if (o.mesh && o.parentId === warp.id && /hair|髪/i.test(o.name))
        return "hair-side";
      if (
        o.mesh &&
        o.bindings.some((b) => xy(b) && b.generated) &&
        /neck|首/i.test(o.name)
      )
        return "neck";
    }
    function wrap(o, type, result, parent, local) {
      if (type === "nape") {
        const map = result.map;
        result.map = (x, y) => map(x + dx * 0.41, y + dy * 0.22);
        result.affine = false;
        return;
      }
      if (type === "neck") {
        const map = result.map;
        result.map = (x, y) => {
          const t = clamp(1 - (y - o.y) / Math.max(1, o.h * 0.85), 0, 1);
          return map(x + dx * 0.25 * t, y + Math.min(0, dy) * 0.18 * t);
        };
        result.affine = false;
        return;
      }
      if (type === "surface") {
        result.project = (x, y) => parent.map(...local(...guide(x, y)));
        result.map = (x, y) => result.project(...surface(x, y));
        result.affine = false;
        return;
      }
      if (!parent.project) return;
      let project;
      if (type.startsWith("hair") || type.startsWith("ear")) {
        const depth =
          type === "hair-front"
            ? 0.43
            : type === "hair-side"
              ? 0.35
              : type === "hair-top"
                ? 0.21
                : type === "hair-back"
                  ? -0.08
                  : -0.16;
        const pivot = type.startsWith("ear")
          ? p["Ear " + type.at(-1)]
          : p.Hairline;
        project = (x, y) => [
          x + dx * depth - sx * sx * 0.08 * (x - pivot[0]),
          y + dy * depth * 0.58 + bend * (x - cx) * 0.63,
        ];
      } else {
        const eye = /^(eye|brow)-/.test(type),
          side = type.at(-1);
        const a = eye ? p["Eye " + side] : type === "nose" ? p.Nose : p.Mouth;
        const sign = side === "R" ? -1 : 1,
          far = eye ? Math.max(0, sx * sign) : 0;
        const depth = eye
          ? 0.56 * (cfg.eyeDepth ?? 1)
          : type === "nose"
            ? 0.76
            : 0.68;
        const shrink = eye
          ? clamp(
              1 - 0.065 * Math.abs(sx) - 0.54 * far * (cfg.perspective ?? 1),
              0.61,
              1,
            )
          : 1 - 0.48 * sx * sx;
        const cx1 = a[0] + dx * depth - (a[0] - cx) * 0.4 * sx * sx;
        const cy1 =
          a[1] +
          dy * (eye ? 0.39 : type === "nose" ? 0.43 : 0.34) +
          bend * (a[0] - cx) +
          (type === "mouth" ? jaw * ry * 0.009 : 0);
        project = (x, y) => {
          const u = x - a[0],
            w = y - a[1];
          return [
            cx1 + u * shrink - (eye ? 0 : (sx * 0.21 * u * u) / rx),
            cy1 + w * (1 - 0.28 * sy * sy) + bend * u * 0.5,
          ];
        };
      }
      result.map = (x, y) => parent.project(...project(...local(x, y)));
      result.affine = false;
    }
    return { prepare, wrap, skip: (b) => xy(b) && b.generated };
  }
  // Keep closing eye and oral masks oriented without rewriting authored keys.
  function constrain(layer, pose, v) {
    if (
      !layer.mesh ||
      !layer.bindings.length ||
      layer.bindings.some((b) => !b.generated)
    )
      return;
    if (!(
      (layer.role === "mouth" && v.mouth < 0.12) ||
      (layer.role === "sclera" && Math.max(v.blinkL, v.blinkR) > 0.78)
    ))
      return;
    const { indices, vertices } = layer.mesh,
      d = pose.vertices;
    const X = (i) => vertices[i * 2] + (d[i]?.[0] || 0),
      Y = (i) => vertices[i * 2 + 1] + (d[i]?.[1] || 0);
    for (let pass = 0; pass < 12; pass++) {
      let corrections = 0;
      for (let j = 0; j < indices.length; j += 3) {
        const a = indices[j],
          b = indices[j + 1],
          c = indices[j + 2];
        const r =
          (vertices[2 * b] - vertices[2 * a]) *
            (vertices[2 * c + 1] - vertices[2 * a + 1]) -
          (vertices[2 * c] - vertices[2 * a]) *
            (vertices[2 * b + 1] - vertices[2 * a + 1]);
        const A = X(c) - X(b),
          B = X(a) - X(c),
          C = X(b) - X(a),
          area = A * Y(a) + B * Y(b) + C * Y(c);
        if (area * Math.sign(r) >= 0.012 * Math.abs(r)) continue;
        const k = (0.025 * r - area) / Math.max(1e-6, A * A + B * B + C * C);
        for (const [i, g] of [
          [a, A],
          [b, B],
          [c, C],
        ])
          (d[i] ??= [0, 0])[1] += k * g;
        corrections++;
      }
      if (!corrections) break;
    }
  }
  globalThis.Anatomy = { landmarks, projection, constrain };
})();
