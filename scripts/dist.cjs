const path = require("node:path");
const { spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status || 1);
}
if (!process.env.npm_execpath)
  throw new Error("Run packaging through npm run dist or npm run dist:dir.");
const builderArgs = process.argv.slice(2);
run(process.env.npm_execpath, ["run", "build"]);
const manifest = require.resolve("electron-builder/package.json");
const cli = path.resolve(
  path.dirname(manifest),
  require(manifest).bin["electron-builder"],
);
run(cli, builderArgs);
run(
  path.join(__dirname, "verify-macos.cjs"),
  builderArgs.includes("--dir") ? [] : ["--dmg"],
);
