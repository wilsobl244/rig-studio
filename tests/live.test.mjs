import test from "node:test";
import assert from "node:assert/strict";
import "../web/motion.js";
import { RigCore as C } from "../src/engine.mjs";
import { sample } from "./helpers/sample.mjs";
const state = () => ({ springs: new Map(), active: new Map(), smooth: {} });
test("springs settle and tolerate a frame drop", () => {
  const g = Motion.defaults().groups[0],
    s = { y: 0, v: 0, last: 0 };
  assert(Motion.spring(s, 1, g, 0.033, 1) < 0);
  for (let i = 0; i < 300; i++)
    assert(Math.abs(Motion.spring(s, 1, g, i === 3 ? 0.3 : 0.016, 2)) <= 1);
  assert(Math.abs(s.y) < 0.001);
});
test("expressions override tracking, clamps hold and neutral stays intact", async () => {
  const { model } = await sample(),
    s = state(),
    c = Motion.defaults(),
    base = { headX: 12 };
  c.poses[0].params.headX = 99;
  c.speech = { ...Motion.speechDefaults(), boost: 1, gate: 0 };
  s.active.set(c.poses[0], { weight: 1, until: Infinity });
  const pose = Motion.evaluate(
    model,
    base,
    c,
    s,
    1,
    0.05,
    { headX: -1, mouth: 0.5 },
    { mouth: 1 },
  );
  assert.equal(pose.values.headX, 30);
  assert.equal(pose.values.mouth, 0.64);
  assert.equal(base.headX, 12);
  for (const p of model.parameters)
    assert(pose.values[p.id] >= p.min && pose.values[p.id] <= p.max);
});
test("speech boost opens promptly, closes at rest and resists quiet hybrid audio", async () => {
  const { model } = await sample(),
    c = Motion.defaults(),
    s = state();
  c.speech = { ...Motion.speechDefaults(), boost: 2.5, gate: 0.015 };
  const frame = (mouth) =>
    Motion.evaluate(
      model,
      {},
      c,
      s,
      1,
      1 / 30,
      { mouth, headX: 0.1 },
      { mouth: 0 },
    ).values;
  assert.equal(frame(0.01).mouth, 0);
  const first = frame(0.35);
  assert(first.mouth > 0.2 && first.mouth < 0.33);
  for (let i = 0; i < 8; i++) frame(0.35);
  assert(Math.abs(frame(0.35).mouth - 0.428) < 0.01);
  for (let i = 0; i < 6; i++) frame(0);
  assert(frame(0).mouth < 0.001);
});
test("partial influence uses parent remainder and normalizes overweight rows", () => {
  const obj = (id, tx) => ({ id, transform: { tx }, bindings: [] });
  const l = {
    ...obj("l", 5),
    parentId: "a",
    x: 0,
    y: 0,
    mesh: {
      vertices: [0, 0, 0, 0, 0, 0],
      weights: [{ b: 0.5 }, { b: 2, c: 2 }, null],
    },
  };
  const m = {
    layers: [l],
    parameters: [],
    deformers: [obj("a", 10), obj("b", 20), obj("c", 40)],
  };
  assert.deepEqual(
    [...C.evaluate(m).get("l").positions],
    [20, 0, 35, 0, 15, 0],
  );
});
test("face loss returns to manual pose with idle disabled", async () => {
  const { model } = await sample(),
    c = Motion.defaults(),
    s = state();
  c.idle.enabled = false;
  c.maps.headX = { invert: true, gain: 0.5 };
  assert.equal(
    Motion.evaluate(model, {}, c, s, 0, 0.02, { headX: 1 }).values.headX,
    -15,
  );
  for (let i = 0; i < 60; i++) Motion.evaluate(model, {}, c, s, i, 0.02, null);
  assert(Math.abs(s.smooth.headX) < 0.001);
});
