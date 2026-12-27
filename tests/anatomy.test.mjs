import test from "node:test";
import assert from "node:assert/strict";
import { sample } from "./helpers/sample.mjs";
import { RigCore as C, RigAuto as A, RigMesh as M } from "../src/engine.mjs";
import "../web/motion.js";
test("Neutral geometry and authored bindings survive head playback", async () => {
  const { model: m } = await sample(),
    json = JSON.stringify(m);
  const neutral = C.evaluate(m),
    old = C.evaluate({ ...m, settings: { anatomy: { legacy: true } } });
  for (const l of m.layers)
    assert.deepEqual(neutral.get(l.id).positions, old.get(l.id).positions);
  C.evaluate(m, { headX: 30, headY: -20, mouth: 1 });
  assert.equal(JSON.stringify(m), json);
});
test("Head sweep keeps eye spacing and mouth alignment with finite oriented triangles", async () => {
  const { model: m } = await sample();
  Object.assign(
    m.parameters.find((p) => p.id === "headX"),
    { min: -45, max: 45 },
  );
  m.settings.anatomy = { limit: 45 };
  const p = Anatomy.landmarks(m);
  for (const headX of [-45, -30, -15, 0, 15, 30, 45])
    for (const headY of [-25, 0, 25])
      for (const mouth of [0, 0.5, 1]) {
        const ev = C.evaluate(m, {
          headX,
          headY,
          mouth,
          blinkL: mouth,
          blinkR: mouth,
        });
        const point = (id, key) => ev.get("auto-" + id).map(...p[key]);
        const gap = point("eye-L", "Eye L")[0] - point("eye-R", "Eye R")[0];
        assert(gap > 90 && gap < 170);
        const nose = point("nose", "Nose");
        assert(Math.abs(nose[0] - point("mouth", "Mouth")[0]) < 25);
        if (headX) assert((nose[0] - p.Nose[0]) * headX > 0);
        if (headY) assert((nose[1] - p.Nose[1]) * headY < 0);
        for (const l of m.layers) {
          const e = ev.get(l.id);
          assert(e.positions.every(Number.isFinite));
          assert.equal(M.invertedInEvaluation(l, e), 0, l.name);
        }
      }
});
test("Default rotation limit and optional profile crossfade", async () => {
  const { model: m } = await sample();
  const [a, b] = m.layers;
  m.settings.anatomy = { profile: { front: a.id, right: b.id } };
  const e = C.evaluate(m, { headX: 80 });
  assert.equal(e.get(a.id).opacity, 0);
  assert.equal(e.get(b.id).profileVisible, true);
  assert.deepEqual(
    e.get("auto-nose").matrix,
    C.evaluate(m, { headX: 30 }).get("auto-nose").matrix,
  );
});
test("Hair, charm and Japanese parts are distinguished", () => {
  for (const [name, part] of [
    ["Hair_ViewLeft_FaceFrame", "hairSide"],
    ["Waist_Paw_Charm", "accessory"],
    ["白目", "eyeWhite"],
    ["前髪", "hairFront"],
  ])
    assert.equal(A.classifyName(name), part);
});
test("Preserve speech leaves mouth available under expression and chained spring", async () => {
  const { model: m } = await sample(),
    c = Motion.defaults(),
    pose = c.poses[0];
  Object.assign(pose, { params: { mouth: 1 }, keepSpeech: true });
  c.groups[0].chain = 3;
  const state = {
    smooth: {},
    active: new Map([[pose, { weight: 1, until: 10 }]]),
    springs: new Map(),
  };
  for (let i = 0; i < 90; i++) {
    const out = Motion.evaluate(
      m,
      { mouth: 0.1 },
      c,
      state,
      i / 30,
      1 / 30,
      { headX: Math.sin(i / 15) },
      null,
    );
    assert(out.values.mouth < 0.2);
    assert(Object.values(out.values).every(Number.isFinite));
  }
});
