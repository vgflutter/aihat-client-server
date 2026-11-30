const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { ObjectId } = require("mongodb");
const { LocalDatabase } = require("../packages/local/database.cjs");
const {
  validateUniverse,
  installUniverse,
  bundledUniverse,
} = require("../packages/local/universe.cjs");
const {
  SecretStore,
  encryptBackup,
  decryptBackup,
} = require("../packages/local/secrets.cjs");
let dir, db;
before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "unmatt-test-"));
  db = await LocalDatabase.open(path.join(dir, "local.sqlite"));
});
after(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
test("SQLite persists dates, identities, nested updates and joins across restart", async () => {
  const id = new ObjectId(),
    now = new Date();
  await db.collection("positions").insertOne({ _id: id, name: "test", now });
  await db
    .collection("positions")
    .updateOne({ _id: id }, { $set: { "calc.qty": 4 } });
  await db
    .collection("positions")
    .updateOne({ _id: id }, { $inc: { "calc.qty": 1 } });
  const doc = await db
    .collection("positions")
    .findOne({ _id: new ObjectId(String(id)) });
  assert.equal(doc.calc.qty, 5);
  assert(doc.now instanceof Date);
  db.close();
  db = await LocalDatabase.open(path.join(dir, "local.sqlite"));
  assert.equal(
    String((await db.collection("positions").findOne({ _id: id }))._id),
    String(id),
  );
  await db.collection("links").insertOne({ position: id });
  const rows = await db
    .collection("links")
    .aggregate([
      {
        $lookup: {
          from: "positions",
          localField: "position",
          foreignField: "_id",
          as: "asset",
        },
      },
      { $unwind: "$asset" },
      { $project: { name: "$asset.name" } },
    ])
    .toArray();
  assert.equal(rows[0].name, "test");
});
test("compound unique indexes protect concurrent portfolio creation locks", async () => {
  await db
    .collection("locks")
    .createIndex({ owner: 1, kind: 1 }, { unique: true });
  await db.collection("locks").insertOne({ owner: "a", kind: "create" });
  await assert.rejects(
    db.collection("locks").insertOne({ owner: "a", kind: "create" }),
    (e) => e.code === 11000,
  );
});
test("projects isolate universe taxonomy and assets under concurrent async contexts", async () => {
  const original = bundledUniverse();
  db.runInProject("a", () => installUniverse(db, original));
  const modified = structuredClone(original);
  modified.assets = modified.assets.slice(0, 3);
  modified.memberships = modified.memberships.filter((m) =>
    modified.assets.some((a) => a.isin === m.isin),
  );
  db.runInProject("b", () => installUniverse(db, modified));
  const [a, b] = await Promise.all(
    ["a", "b"].map((id) =>
      db.runInProject(id, async () => {
        await new Promise((r) => setTimeout(r, 5));
        return db.collection("universe_assets").countDocuments();
      }),
    ),
  );
  assert.equal(a, 168);
  assert.equal(b, 3);
});
test("universe import rejects duplicates, invalid ISINs and orphan memberships atomically", () => {
  const good = bundledUniverse();
  const broken = structuredClone(good);
  broken.memberships[0].isin = "INVALID";
  assert.throws(
    () => db.runInProject("a", () => installUniverse(db, broken)),
    /Assegnazione/,
  );
  const duplicate = structuredClone(good);
  duplicate.assets.push(duplicate.assets[0]);
  assert.throws(() => validateUniverse(duplicate), /duplicato/);
  const invalid = structuredClone(good);
  invalid.assets[0].isin = "IE0000000001";
  assert.throws(() => validateUniverse(invalid), /Strumento/);
});
test("backups authenticate ciphertext and passphrase, restore all projects and contain no API secrets", async () => {
  const secrets = new SecretStore(dir, crypto.randomBytes(32));
  secrets.save({
    openaiKey: "test-secret-not-real",
    eodhdKey: "test-token-not-real",
  });
  assert(
    !fs
      .readFileSync(path.join(dir, "credentials.enc"), "utf8")
      .includes("test-secret"),
  );
  const archive = db.exportArchive(),
    backup = encryptBackup(archive, "a long backup passphrase");
  assert(!JSON.stringify(backup).includes("test-secret"));
  assert.throws(() => decryptBackup(backup, "incorrect-password"));
  const restored = decryptBackup(backup, "a long backup passphrase");
  assert.deepEqual(restored, archive);
  await db.collection("positions").deleteMany({});
  db.restoreArchive(restored);
  assert.equal(await db.collection("positions").countDocuments(), 1);
  const corrupt = structuredClone(restored);
  corrupt.collections[0][1] = "wrong";
  assert.throws(() => db.restoreArchive(corrupt));
  assert.equal(await db.collection("positions").countDocuments(), 1);
});
test("legacy encrypted model preferences are ignored while both credentials survive reload and save", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "unmatt-legacy-settings-"),
  );
  const key = crypto.randomBytes(32);
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const old = {
      openaiKey: "legacy-test-key",
      eodhdKey: "legacy-test-token",
      model: "gpt-5-mini",
    };
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(old)),
      cipher.final(),
    ]);
    fs.writeFileSync(
      path.join(directory, "credentials.enc"),
      Buffer.concat([iv, cipher.getAuthTag(), encrypted]),
    );
    const store = new SecretStore(directory, key);
    assert.deepEqual(store.get(), {
      openaiKey: old.openaiKey,
      eodhdKey: old.eodhdKey,
    });
    assert.deepEqual(store.status(), {
      llmConfigured: true,
      eodhdConfigured: true,
    });
    store.save({ model: "another-obsolete-override" });
    const reopened = new SecretStore(directory, key);
    assert.deepEqual(reopened.get(), {
      openaiKey: old.openaiKey,
      eodhdKey: old.eodhdKey,
    });
    assert.equal(Object.hasOwn(reopened.values, "model"), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
test("portfolio edits preserve prior versions and the universe snapshot", async () => {
  const id = new ObjectId();
  await db.collection("portfolios").insertOne({
    _id: id,
    userEmail: "a@local",
    result: { holdings: [{ isin: "IE00B4L5Y983", weight: 100 }] },
    portfolioMeta: { universeVersion: "1" },
  });
  await db.collection("portfolios").updateOne(
    { _id: id },
    {
      $set: { result: { holdings: [{ isin: "IE00BK5BQT80", weight: 100 }] } },
    },
  );
  const revisions = await db
    .collection("portfolio_revisions")
    .find({ portfolioId: String(id) })
    .toArray();
  assert.equal(revisions.length, 1);
  assert.equal(revisions[0].result.holdings[0].isin, "IE00B4L5Y983");
  assert.equal(revisions[0].portfolioMeta.universeVersion, "1");
});
