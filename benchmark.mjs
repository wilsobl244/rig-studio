import "./web/motion.js";
import { RigCore as C } from "./src/engine.mjs";
import { sample } from "./tests/helpers/sample.mjs";
const { model } = await sample(),
  c = Motion.defaults(),
  s = { active: new Map(), springs: new Map(), smooth: {} };
for (let j = 0; j < 4; j++) {
  const start = performance.now();
  for (let i = 0; i < 150; i++) {
    const pose = Motion.evaluate(
      model,
      {},
      c,
      s,
      i / 30,
      1 / 30,
      { headY: Math.sin(i / 30), mouth: 0.25 },
      null,
    );
    C.evaluate(model, pose.values);
  }
  console.log(
    ((performance.now() - start) / 150).toFixed(3),
    "ms/frame CPU pose + mesh",
  );
}
