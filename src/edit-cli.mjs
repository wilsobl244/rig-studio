// Back-compatible entry point: `npm run edit -- model.json edits.json [--write]`
// forwards to `rigstudio edit`.
process.argv.splice(2, 0, "edit");
await import("./cli.mjs");
