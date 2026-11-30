const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
function verifyBundle(bundle) {
  execFileSync(
    "/usr/bin/codesign",
    [
      "--verify",
      "--deep",
      "--strict",
      "--all-architectures",
      "--verbose=2",
      bundle,
    ],
    { stdio: "pipe" },
  );
  const identifier = execFileSync(
    "/usr/libexec/PlistBuddy",
    [
      "-c",
      "Print :CFBundleIdentifier",
      path.join(bundle, "Contents/Info.plist"),
    ],
    { encoding: "utf8" },
  ).trim();
  assert.equal(identifier, "com.unmatt.local");
  assert.ok(
    fs.existsSync(path.join(bundle, "Contents/_CodeSignature/CodeResources")),
    "The complete app bundle must be sealed, not just its Mach-O executable.",
  );
  return {
    bundle: path.basename(bundle),
    validBundleSignature: true,
    identifier,
  };
}
function main() {
  if (process.platform !== "darwin") {
    console.log("macOS bundle verification is performed on macOS.");
    return;
  }
  const pkg = require("../package.json");
  const app =
    process.env.UNMATT_MAC_APP ||
    path.join(
      root,
      "release",
      process.arch === "arm64" ? "mac-arm64" : "mac",
      "Unmatt.app",
    );
  const result = verifyBundle(app);
  if (process.argv.includes("--dmg")) {
    const dmg = path.join(
      root,
      "release",
      `Unmatt-${pkg.version}${process.arch === "arm64" ? "-arm64" : ""}.dmg`,
    );
    execFileSync("/usr/bin/hdiutil", ["verify", dmg], { stdio: "pipe" });
    const mount = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-dmg-verify-"));
    let mounted = false;
    try {
      execFileSync(
        "/usr/bin/hdiutil",
        ["attach", "-readonly", "-nobrowse", "-mountpoint", mount, dmg],
        { stdio: "pipe" },
      );
      mounted = true;
      verifyBundle(path.join(mount, "Unmatt.app"));
      result.diskImageVerified = true;
    } finally {
      if (mounted)
        execFileSync("/usr/bin/hdiutil", ["detach", mount], { stdio: "pipe" });
      fs.rmSync(mount, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify(result));
}
if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    if (error.stderr) console.error(error.stderr.toString());
    process.exitCode = 1;
  }
}
module.exports = { verifyBundle };
