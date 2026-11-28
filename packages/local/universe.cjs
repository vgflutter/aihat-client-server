const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  hasValidPortfolioIsinCheckDigit: hasValidIsinCheckDigit,
} = require("../../apps/server/src/utils/portfolioIsin");
const safeObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
function validateUniverse(input) {
  if (
    !safeObject(input) ||
    input.format !== "unmatt-universe" ||
    input.schemaVersion !== 1
  )
    throw new Error(
      "Formato universo non supportato (richiesto unmatt-universe, versione 1).",
    );
  if (
    !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(input.id || "") ||
    typeof input.name !== "string" ||
    !input.name.trim() ||
    typeof input.version !== "string"
  )
    throw new Error(
      "Nome, identificativo e versione dell’universo sono obbligatori.",
    );
  if (
    !Array.isArray(input.assets) ||
    !input.assets.length ||
    input.assets.length > 10000 ||
    !Array.isArray(input.memberships) ||
    input.memberships.length > 50000 ||
    !safeObject(input.taxonomy) ||
    !Array.isArray(input.taxonomy.categories)
  )
    throw new Error("Strumenti, categorie o assegnazioni non validi.");
  const serialized = JSON.stringify(input);
  if (
    serialized.length > 10 * 1024 * 1024 ||
    /"(?:__proto__|prototype|constructor|apiKey|api_key|apiToken|api_token|OPENAI_API_KEY|EODHD_API_TOKEN)"\s*:/.test(
      serialized,
    )
  )
    throw new Error("Il pacchetto contiene campi vietati o è troppo grande.");
  const categories = new Set();
  for (const category of input.taxonomy.categories) {
    if (typeof category.id !== "string" || categories.has(category.id))
      throw new Error("Identificativi categoria mancanti o duplicati.");
    categories.add(category.id);
  }
  const assets = new Set();
  const kinds = new Set([
    "ETF_EQ",
    "ETF_BD",
    "ETF_MM",
    "ETF_CM",
    "ETF_ALT",
    "ETC",
    "BOND",
    "STOCK",
    "CASH",
    "CRYPTO",
    "ETP",
    "ETF",
  ]);
  for (const asset of input.assets) {
    const isin = asset.isin || asset._id;
    if (
      typeof isin !== "string" ||
      !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin) ||
      !hasValidIsinCheckDigit(isin) ||
      assets.has(isin) ||
      !kinds.has(asset.k) ||
      typeof asset.l !== "string" ||
      !asset.l.trim()
    )
      throw new Error(
        `Strumento non valido o duplicato: ${String(isin).slice(0, 16)}`,
      );
    if (!Number.isFinite(asset.x) || asset.x < 0 || asset.x > 5)
      throw new Error(`Classificazione di rischio mancante per ${isin}`);
    assets.add(isin);
  }
  const assignments = new Set();
  for (const m of input.memberships) {
    const key = `${m.isin}:${m.categoryId}`;
    if (
      !assets.has(m.isin) ||
      !categories.has(m.categoryId) ||
      assignments.has(key) ||
      typeof m.enabled !== "boolean" ||
      !Number.isFinite(m.rank)
    )
      throw new Error(
        "Assegnazione non valida, duplicata o riferita a uno strumento/categoria assente.",
      );
    assignments.add(key);
  }
  if (!input.memberships.some((m) => m.enabled))
    throw new Error(
      "L’universo deve contenere almeno un’assegnazione abilitata.",
    );
  return JSON.parse(serialized);
}
function hashUniverse(pack) {
  return crypto.createHash("sha256").update(JSON.stringify(pack)).digest("hex");
}
function installUniverse(db, pack) {
  const valid = validateUniverse(pack),
    prefix = db.projectId();
  const taxonomyId = "universe_taxonomy_v2_1",
    setId = "universe_set_default_v1";
  // A single SQLite transaction keeps the previous universe intact on failure.
  db.transaction(() => {
    for (const name of [
      "universe_assets",
      "universe_memberships",
      "universe_sets",
    ])
      db.sql.run("DELETE FROM documents WHERE collection=?", [
        `${prefix}:${name}`,
      ]);
    db.put(`${prefix}:universe_sets`, { ...valid.taxonomy, _id: taxonomyId });
    for (const asset of valid.assets)
      db.put(`${prefix}:universe_assets`, {
        ...asset,
        _id: asset.isin || asset._id,
        isin: asset.isin || asset._id,
      });
    valid.memberships.forEach((m, i) =>
      db.put(`${prefix}:universe_memberships`, {
        ...m,
        _id: `${setId}:${i}`,
        taxonomyId,
        setId,
      }),
    );
    db.put("local_universes", {
      _id: prefix,
      package: valid,
      hash: hashUniverse(valid),
      installedAt: new Date(),
    });
  });
  return {
    id: valid.id,
    name: valid.name,
    version: valid.version,
    hash: hashUniverse(valid),
    count: valid.assets.length,
  };
}
function bundledUniverse() {
  return JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../../data/unmatt-global.unmatt-universe.json"),
      "utf8",
    ),
  );
}
async function currentUniverse(db) {
  return db.collection("local_universes").findOne({ _id: db.projectId() });
}
module.exports = {
  validateUniverse,
  installUniverse,
  bundledUniverse,
  currentUniverse,
  hashUniverse,
};
