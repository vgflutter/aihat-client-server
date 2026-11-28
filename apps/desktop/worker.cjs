const { startRuntime } = require("../../scripts/runtime.cjs");
let runtime;
process.parentPort.on("message", async ({ data }) => {
  if (data.type === "start") {
    try {
      runtime = await startRuntime({ masterKey: Buffer.from(data.key, "hex") });
      process.parentPort.postMessage({
        type: "ready",
        origin: runtime.origin,
        sessionToken: runtime.sessionToken,
      });
    } catch (error) {
      process.parentPort.postMessage({
        type: "failed",
        message: error.message,
      });
    }
  } else if (data.type === "stop") {
    await runtime?.close();
    process.parentPort.postMessage({ type: "stopped" });
    process.exit(0);
  }
});
