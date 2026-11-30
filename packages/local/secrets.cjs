const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { atomicWrite } = require("./database.cjs");
function seal(value, key) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}
function unseal(data, key) {
  if (data.length < 28) throw new Error("Archivio cifrato non valido");
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    data.subarray(0, 12),
  );
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}
class SecretStore {
  constructor(directory, key) {
    this.file = path.join(directory, "credentials.enc");
    this.key = key;
    this.values = fs.existsSync(this.file)
      ? JSON.parse(unseal(fs.readFileSync(this.file), key))
      : {};
  }
  get() {
    const values = { ...this.values };
    // Older previews stored one global model. Credentials remain usable, but
    // model selection now belongs exclusively to the financial engine.
    delete values.model;
    return values;
  }
  save(values) {
    this.values = { ...this.get(), ...values };
    delete this.values.model;
    atomicWrite(this.file, seal(JSON.stringify(this.values), this.key));
  }
  status() {
    return {
      llmConfigured: !!this.values.openaiKey,
      eodhdConfigured: !!this.values.eodhdKey,
    };
  }
}
function localMasterKey(directory) {
  const file = path.join(directory, "master.key");
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) atomicWrite(file, crypto.randomBytes(32));
  return fs.readFileSync(file);
}
function encryptBackup(archive, password) {
  if (typeof password !== "string" || password.length < 12)
    throw new Error("Usa una passphrase di almeno 12 caratteri.");
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 32);
  return {
    format: "unmatt-encrypted-backup",
    version: 1,
    salt: salt.toString("base64"),
    payload: seal(JSON.stringify(archive), key).toString("base64"),
  };
}
function decryptBackup(input, password) {
  if (
    input?.format !== "unmatt-encrypted-backup" ||
    input.version !== 1 ||
    typeof input.salt !== "string" ||
    typeof input.payload !== "string" ||
    input.payload.length > 80 * 1024 * 1024
  )
    throw new Error("Backup non riconosciuto.");
  const salt = Buffer.from(input.salt, "base64");
  if (salt.length !== 16) throw new Error("Backup non valido.");
  try {
    return JSON.parse(
      unseal(
        Buffer.from(input.payload, "base64"),
        crypto.scryptSync(String(password), salt, 32),
      ),
    );
  } catch {
    throw new Error("Passphrase errata o backup danneggiato.");
  }
}
module.exports = { SecretStore, localMasterKey, encryptBackup, decryptBackup };
