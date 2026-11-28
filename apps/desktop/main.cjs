const {
  app,
  BrowserWindow,
  utilityProcess,
  shell,
  dialog,
  safeStorage,
  Menu,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
let worker, window;
app.setName("Unmatt Local");
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    window?.show();
    window?.focus();
  });
  app
    .whenReady()
    .then(async () => {
      const directory = process.env.UNMATT_DATA_DIR || app.getPath("userData");
      fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
      const keyFile = path.join(directory, "master.os-protected");
      // Electron 45 legacy OS protection also works for unsigned preview builds.
      // Migrate to the async key provider together with signed release identities.
      if (!safeStorage.isEncryptionAvailable())
        throw new Error(
          "La protezione delle credenziali del sistema operativo non è disponibile.",
        );
      let key;
      if (fs.existsSync(keyFile))
        key = safeStorage.decryptString(fs.readFileSync(keyFile));
      else {
        key = crypto.randomBytes(32).toString("hex");
        fs.writeFileSync(keyFile, safeStorage.encryptString(key), {
          mode: 0o600,
        });
      }
      worker = utilityProcess.fork(path.join(__dirname, "worker.cjs"), [], {
        cwd: app.getAppPath(),
        env: { ...process.env, UNMATT_DATA_DIR: directory },
        stdio: "pipe",
      });
      worker.on("spawn", () => worker.postMessage({ type: "start", key }));
      worker.stdout?.resume();
      worker.stderr?.resume();
      worker.on("message", async (message) => {
        if (message.type === "stopped") {
          worker = null;
          app.quit();
          return;
        }
        if (message.type === "failed") {
          console.error("Unmatt startup failed:", message.message);
          dialog.showErrorBox("Unmatt", message.message);
          app.quit();
          return;
        }
        if (message.type !== "ready") return;
        window = new BrowserWindow({
          width: 1440,
          height: 960,
          minWidth: 900,
          minHeight: 640,
          backgroundColor: "#0d0f14",
          title: "Unmatt",
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
          },
        });
        await window.webContents.session.cookies.set({
          url: message.origin,
          name: "unmatt_session",
          value: message.sessionToken,
          httpOnly: true,
          sameSite: "strict",
        });
        window.webContents.setWindowOpenHandler(({ url }) => {
          if (/^https:\/\//.test(url)) shell.openExternal(url);
          return { action: "deny" };
        });
        window.webContents.on("will-navigate", (event, url) => {
          if (!url.startsWith(`${message.origin}/`)) {
            event.preventDefault();
            if (/^https:\/\//.test(url)) shell.openExternal(url);
          }
        });
        window.webContents.session.setPermissionRequestHandler(
          (_webContents, _permission, callback) => callback(false),
        );
        await window.loadURL(message.origin);
        Menu.setApplicationMenu(
          Menu.buildFromTemplate([
            {
              label: "Unmatt",
              submenu: [
                {
                  label: "Cerca aggiornamenti",
                  click: () => {
                    const { autoUpdater } = require("electron-updater");
                    autoUpdater.autoDownload = false;
                    autoUpdater.on("update-available", async () => {
                      const answer = await dialog.showMessageBox(window, {
                        message: "È disponibile un aggiornamento di Unmatt.",
                        buttons: ["Scarica", "Più tardi"],
                      });
                      if (answer.response === 0) autoUpdater.downloadUpdate();
                    });
                    autoUpdater.on("update-downloaded", async () => {
                      const answer = await dialog.showMessageBox(window, {
                        message:
                          "Aggiornamento pronto. I tuoi dati vengono conservati. Riavviare?",
                        buttons: ["Riavvia", "Più tardi"],
                      });
                      if (answer.response === 0) autoUpdater.quitAndInstall();
                    });
                    autoUpdater.on("error", () =>
                      dialog.showMessageBox(window, {
                        message:
                          "Non è stato possibile verificare gli aggiornamenti. Riprova più tardi.",
                      }),
                    );
                    autoUpdater.checkForUpdatesAndNotify();
                  },
                },
                { role: "quit" },
              ],
            },
            { role: "editMenu" },
            { role: "viewMenu" },
          ]),
        );
      });
      worker.on("exit", (code) => {
        if (code && !app.isQuitting) {
          dialog.showErrorBox(
            "Unmatt",
            "Il servizio locale si è interrotto. Riapri l’applicazione.",
          );
          app.quit();
        }
      });
    })
    .catch((error) => {
      console.error("Unmatt startup failed:", error.message);
      dialog.showErrorBox("Avvio Unmatt", error.message);
      app.quit();
    });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (worker) {
      event.preventDefault();
      if (!app.isQuitting) {
        app.isQuitting = true;
        worker.postMessage({ type: "stop" });
        setTimeout(() => {
          worker?.kill();
          worker = null;
          app.quit();
        }, 5000).unref();
      }
    }
  });
}
