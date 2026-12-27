// Project only offending vertical displacements onto positive-area constraints.
// Work on copies so a preview never mutates the saved keyforms.
globalThis.repairLips = function (model) {
  let changed = 0;
  const layers = model.layers.map((l) => {
    if (!l.mesh || !/upperlip|lowerlip|tongue|teeth|mouth|\blip/i.test(l.name))
      return l;
    const m = l.mesh,
      v = m.vertices,
      ix = m.indices;
    let altered = false;
    const bindings = l.bindings.map((b) => {
      if (b.parameterId !== "mouth") return b;
      const keys = b.keys.map((k) => {
        const vs = k.pose.vertices;
        if (!vs || !Object.keys(vs).length || k.pose.opacity === -1) return k;
        const dy = Array.from(
          { length: v.length / 2 },
          (_, i) => vs[i]?.[1] || 0,
        );
        const x = (i) => v[2 * i] + (vs[i]?.[0] || 0);
        let edits = 0;
        for (let pass = 0; pass < 32; pass++) {
          let fixes = 0;
          for (let j = 0; j < ix.length; j += 3) {
            const a = ix[j],
              b = ix[j + 1],
              c = ix[j + 2];
            const rest =
              (v[b * 2] - v[a * 2]) * (v[c * 2 + 1] - v[a * 2 + 1]) -
              (v[c * 2] - v[a * 2]) * (v[b * 2 + 1] - v[a * 2 + 1]);
            const A = x(c) - x(b),
              B = x(a) - x(c),
              C = x(b) - x(a),
              den = A * A + B * B + C * C;
            const area =
              A * (v[2 * a + 1] + dy[a]) +
              B * (v[2 * b + 1] + dy[b]) +
              C * (v[2 * c + 1] + dy[c]);
            if (den < 1e-8 || Math.sign(rest) * area >= Math.abs(rest) * 0.012)
              continue;
            const h = (rest * 0.025 - area) / den;
            dy[a] += A * h;
            dy[b] += B * h;
            dy[c] += C * h;
            fixes++;
          }
          edits += fixes;
          if (!fixes) break;
        }
        if (!edits) return k;
        const vertices = { ...vs };
        dy.forEach((y, i) => {
          if (y !== (vs[i]?.[1] || 0)) vertices[i] = [vs[i]?.[0] || 0, y];
        });
        changed++;
        altered = true;
        return { ...k, pose: { ...k.pose, vertices } };
      });
      return { ...b, keys };
    });
    return altered ? { ...l, bindings } : l;
  });
  return { layers, changed };
};
