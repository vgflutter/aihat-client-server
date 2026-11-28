const { spawn } = require("node:child_process");
const { startRuntime } = require("./runtime.cjs");
(async () => {
  const runtime = await startRuntime({ dev: process.argv.includes("--dev") });
  console.log(
    `Unmatt pronto su ${runtime.origin}. Archivio e credenziali restano su questo computer.`,
  );
  if (!process.argv.includes("--no-open")) {
    const command =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "explorer.exe"
          : "xdg-open";
    spawn(command, [runtime.launchUrl], { stdio: "ignore" }).on("error", () =>
      console.error("Apertura browser non riuscita. Usa npm run desktop."),
    );
  }
  process.on("SIGINT", async () => {
    await runtime.close();
    process.exit(0);
  });
  process.on("SIGTERM", async () => {
    await runtime.close();
    process.exit(0);
  });
  if (process.send)
    process.send({
      type: "ready",
      origin: runtime.origin,
      sessionToken: runtime.sessionToken,
    });
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
