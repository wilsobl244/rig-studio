const { spawnSync } = require("node:child_process");
delete process.env.ELECTRON_RUN_AS_NODE;
const r = spawnSync(require("electron"), [process.argv[2] || "."], {
  stdio: "inherit",
});
if (r.error) throw r.error;
process.exitCode = r.status ?? 1;
