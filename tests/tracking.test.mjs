import test from "node:test";
import assert from "node:assert/strict";
import "../web/motion.js";
import "../web/repair.js";
import { RigMesh as M } from "../src/engine.mjs";
import { sample } from "./helpers/sample.mjs";
function signal(x, y, b = {}) {
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const data = [1, 0, 0, 0, 0, 1, 0, 0, x, y, 1];
  const values = {
    jawOpen: 0,
    eyeBlinkLeft: 0,
    eyeBlinkRight: 0,
    eyeLookDownLeft: 0,
    eyeLookDownRight: 0,
    eyeLookUpLeft: 0,
    eyeLookUpRight: 0,
    ...b,
  };
  return Motion.signals({
    faceLandmarks: [p],
    facialTransformationMatrixes: [{ data }],
    faceBlendshapes: [
      {
        categories: Object.entries(values).map(([categoryName, score]) => ({
          categoryName,
          score,
        })),
      },
    ],
  });
}
const state = () => ({ active: new Map(), springs: new Map(), smooth: {} });
test("pitch and yaw directions, separate mirror, and deliberate inversion", async () => {
  const { model } = await sample(),
    c = Motion.defaults();
  const pose = (x, y) =>
    Motion.evaluate(model, {}, c, state(), 1, 0.033, signal(x, y), null).values;
  assert(pose(0.2, -0.1).headX > 0 && pose(0.2, -0.1).headY < 0);
  assert(pose(-0.2, 0.1).headX < 0 && pose(-0.2, 0.1).headY > 0);
  c.tracking.mirror = true;
  assert(pose(0.2, -0.1).headX < 0 && pose(0.2, -0.1).headY < 0);
  c.maps.headY = { invert: true };
  assert(pose(0.2, -0.1).headY > 0);
});
test("down gaze does not force eye closure, wink remains independent", () => {
  const f = signal(0, 0, {
    eyeLookDownRight: 0.6,
    eyeLookDownLeft: 0.6,
    eyeBlinkLeft: 0.9,
    eyeBlinkRight: 0.15,
  });
  assert(f.gazeY < 0 && f.blinkL === 1 && f.blinkR === 0);
});
test("progressive mouth, no early saturation across presets", () => {
  for (const boost of [0.5, 1, 1.45, 2, 2.5]) {
    const s = { ...Motion.speechDefaults(), boost };
    let last = 0;
    for (let i = 0; i <= 100; i++) {
      const y = Motion.response(i / 100, s);
      assert(y >= last && y - last < 0.018);
      if (i < 100) assert(y < 1);
      last = y;
    }
    assert.equal(last, 1);
  }
});
test("calibration rejects flat data and ignores isolated outliers", () => {
  const row = (mouth, smile = 0) =>
    Array.from({ length: 20 }, (_, i) => ({
      mouth: i ? mouth : 4,
      smile,
      mouthForm: smile,
      mouthWidth: smile,
    }));
  const rows = [
    row(0.02),
    row(0.08),
    row(0.23),
    row(0.68),
    row(0.1, 0.6),
    row(0.02),
  ];
  assert.equal(Motion.calibrate(rows).zero.mouth, 0.02);
  assert.throws(() => Motion.calibrate(Array(6).fill(row(0.01))));
});
test("hybrid respects sealed lips, then opens rapidly and closes after face loss", async () => {
  const { model } = await sample(),
    s = state(),
    c = Motion.defaults();
  const tick = (mouth, audio) =>
    Motion.evaluate(
      model,
      {},
      c,
      s,
      1,
      1 / 30,
      mouth == null ? null : { mouth, lipGap: mouth },
      audio,
    ).values.mouth;
  assert.equal(tick(0, { mouth: 1 }), 0);
  assert(tick(0.45) > 0.2);
  for (let i = 0; i < 10; i++) tick(null);
  assert(tick(null) < 0.001);
});
test("lip repair eliminates folded key while preserving original", () => {
  const l = {
    name: "Mouth_LowerLip",
    mesh: { vertices: [0, 0, 10, 0, 0, 10], indices: [0, 1, 2] },
    bindings: [
      {
        parameterId: "mouth",
        keys: [{ value: 1, pose: { vertices: { 2: [0, -15] } } }],
      },
    ],
  };
  const before = JSON.stringify(l),
    fixed = repairLips({ layers: [l] });
  assert.equal(fixed.changed, 1);
  assert.equal(JSON.stringify(l), before);
  assert.equal(
    M.meshIssues(fixed.layers[0]).filter((x) => x.text.includes("inverted"))
      .length,
    0,
  );
});
test("one-frame winks close fully and release independently at 30 and 60 FPS",async()=>{
 const {model}=await sample()
 for(const fps of [30,60]){
 const c=Motion.defaults(),s=state()
 c.zero={blinkL:.2,blinkR:.2,openingL:.3,openingR:.3}
 let i=0
 const tick=(gap=.3)=>Motion.evaluate(model,{},c,s,++i/fps,1/fps,{blinkL:.2,blinkR:.2,openingL:gap,openingR:.3},null).values
 tick()
 let peak=tick(.03).blinkL
 for(let j=0;j<fps/3;j++){const v=tick();peak=Math.max(peak,v.blinkL);assert.equal(v.blinkR,0)}
 assert.equal(peak,1);assert.equal(tick().blinkL,0)
 c.axes={sync:true}
 const wink=tick(.03);assert.equal(wink.blinkR,wink.blinkL)
 }
})
test("idle blink reaches the closed key",async()=>{
 const {model}=await sample(),c=Motion.defaults(),s=state()
 s.next=1
 let peak=0
 for(let i=0;i<48;i++)peak=Math.max(peak,Motion.evaluate(model,{},c,s,i/30,1/30,null,null).values.blinkL)
 assert.equal(peak,1)
})
