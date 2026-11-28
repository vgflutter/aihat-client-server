"use strict";
// Local document repository backed by SQLite. The compatibility surface is kept
// deliberately small and tested against the queries used by the Unmatt engine.
const fs = require("node:fs");
const path = require("node:path");
const { AsyncLocalStorage } = require("node:async_hooks");
const { ObjectId } = require("mongodb");
const { Query, Aggregator } = require("mingo");
const { update } = require("mingo/updater");
const initSql = require("sql.js");
const context = new AsyncLocalStorage();
const scoped = new Set([
  "universe_assets",
  "universe_memberships",
  "universe_sets",
]);

function encode(value) {
  if (value instanceof Date) return { $localDate: value.toISOString() };
  if (value && typeof value.toHexString === "function")
    return { $localId: value.toHexString() };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, encode(v)]),
    );
  return value;
}
function decode(value) {
  if (value && typeof value === "object") {
    if (Object.keys(value).length === 1 && value.$localDate)
      return new Date(value.$localDate);
    if (Object.keys(value).length === 1 && value.$localId)
      return new ObjectId(value.$localId);
    if (Array.isArray(value)) return value.map(decode);
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, decode(v)]),
    );
  }
  return value;
}
function atomicWrite(filename, bytes) {
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const temporary = `${filename}.${process.pid}.tmp`;
  const fd = fs.openSync(temporary, "w", 0o600);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporary, filename);
  if (process.platform !== "win32") {
    const dir = fs.openSync(path.dirname(filename), "r");
    try {
      fs.fsyncSync(dir);
    } finally {
      fs.closeSync(dir);
    }
  }
}
class LocalDatabase {
  static async open(filename) {
    const SQL = await initSql();
    const engine = new SQL.Database(
      fs.existsSync(filename) ? fs.readFileSync(filename) : undefined,
    );
    engine.run(
      "CREATE TABLE IF NOT EXISTS documents (collection TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(collection,id)); CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    );
    engine.run("INSERT OR IGNORE INTO meta VALUES ('schemaVersion','1')");
    const row = engine.exec("SELECT value FROM meta WHERE key='schemaVersion'");
    if (row[0]?.values[0][0] !== "1")
      throw new Error("Archivio creato da una versione più recente di Unmatt.");
    return new LocalDatabase(engine, filename);
  }
  constructor(sql, filename) {
    this.sql = sql;
    this.filename = filename;
    this.depth = 0;
    this.indexes = new Map();
  }
  runInProject(projectId, callback) {
    return context.run({ projectId }, callback);
  }
  projectId() {
    return context.getStore()?.projectId || "personal";
  }
  name(name) {
    return scoped.has(name) ? `${this.projectId()}:${name}` : name;
  }
  rows(name) {
    const statement = this.sql.prepare(
      "SELECT payload FROM documents WHERE collection=?",
    );
    try {
      statement.bind([name]);
      const rows = [];
      while (statement.step())
        rows.push(decode(JSON.parse(statement.get()[0])));
      return rows.filter((row) =>
        name === "portfolio_creation_locks"
          ? !(
              row.createdAt instanceof Date &&
              Date.now() - row.createdAt.getTime() > 60000
            )
          : true,
      );
    } finally {
      statement.free();
    }
  }
  persist() {
    if (!this.depth) atomicWrite(this.filename, this.sql.export());
  }
  transaction(callback) {
    if (this.depth) return callback();
    this.sql.run("BEGIN IMMEDIATE");
    this.depth++;
    let result;
    try {
      result = callback();
      if (result?.then)
        throw new Error("Local transactions must be synchronous");
      this.sql.run("COMMIT");
    } catch (error) {
      this.sql.run("ROLLBACK");
      throw error;
    } finally {
      this.depth--;
    }
    this.persist();
    return result;
  }
  put(name, document) {
    if (name === "portfolios") {
      const old = this.rows(name).find(
        (row) => String(row._id) === String(document._id),
      );
      if (
        old &&
        JSON.stringify(encode(old.result)) !==
          JSON.stringify(encode(document.result))
      ) {
        const revision = {
          _id: new ObjectId(),
          portfolioId: String(old._id),
          userEmail: old.userEmail,
          createdAt: new Date(),
          portfolioInput: old.portfolioInput,
          result: old.result,
          portfolioMeta: old.portfolioMeta,
        };
        this.sql.run("INSERT INTO documents VALUES (?,?,?)", [
          "portfolio_revisions",
          String(revision._id),
          JSON.stringify(encode(revision)),
        ]);
      }
    }
    this.sql.run(
      "INSERT OR REPLACE INTO documents(collection,id,payload) VALUES (?,?,?)",
      [name, String(document._id), JSON.stringify(encode(document))],
    );
    this.persist();
  }
  collection(rawName) {
    const db = this,
      name = this.name(rawName);
    const options = { collectionResolver: (n) => db.rows(db.name(n)) };
    function match(filter, rows = db.rows(name)) {
      return new Query(filter || {}, options).find(rows).all();
    }
    function project(rows, projection) {
      return projection
        ? new Aggregator([{ $project: projection }], options).run(rows)
        : rows;
    }
    function duplicate(doc, except) {
      if (
        db
          .rows(name)
          .some(
            (row) =>
              String(row._id) !== String(except) &&
              String(row._id) === String(doc._id),
          )
      )
        return true;
      return (db.indexes.get(name) || []).some(
        (index) =>
          index.unique &&
          (!index.partialFilterExpression ||
            new Query(index.partialFilterExpression).test(doc)) &&
          db.rows(name).some(
            (row) =>
              String(row._id) !== String(except) &&
              Object.keys(index.keys).every((key) =>
                new Query({
                  [key]: key.split(".").reduce((v, k) => v?.[k], doc),
                }).test(row),
              ),
          ),
      );
    }
    function save(doc, except) {
      if (duplicate(doc, except)) {
        const e = new Error("Duplicate key");
        e.code = 11000;
        throw e;
      }
      db.put(name, doc);
    }
    function cursor(rows) {
      let result = rows;
      const c = {
        sort(spec) {
          result = new Aggregator([{ $sort: spec }], options).run(result);
          return c;
        },
        limit(n) {
          result = result.slice(0, n);
          return c;
        },
        skip(n) {
          result = result.slice(n);
          return c;
        },
        project(spec) {
          result = project(result, spec);
          return c;
        },
        async toArray() {
          return result;
        },
        async next() {
          return result[0] || null;
        },
        async count() {
          return result.length;
        },
      };
      return c;
    }
    const collection = {
      find(filter = {}, opts = {}) {
        return cursor(project(match(filter), opts.projection));
      },
      async findOne(filter = {}, opts = {}) {
        let rows = match(filter);
        if (opts.sort)
          rows = new Aggregator([{ $sort: opts.sort }], options).run(rows);
        return project(rows.slice(0, 1), opts.projection)[0] || null;
      },
      aggregate(pipeline) {
        return cursor(new Aggregator(pipeline, options).run(db.rows(name)));
      },
      async countDocuments(filter = {}) {
        return match(filter).length;
      },
      async insertOne(input) {
        const doc = decode(encode(input));
        doc._id ??= new ObjectId();
        save(doc);
        return { acknowledged: true, insertedId: doc._id };
      },
      async insertMany(inputs) {
        const ids = {};
        db.transaction(() =>
          inputs.forEach((input, i) => {
            const doc = decode(encode(input));
            doc._id ??= new ObjectId();
            save(doc);
            ids[i] = doc._id;
          }),
        );
        return { insertedIds: ids, insertedCount: inputs.length };
      },
      async updateOne(filter, changes, opts = {}) {
        return collection._update(filter, changes, opts, false);
      },
      async updateMany(filter, changes, opts = {}) {
        return collection._update(filter, changes, opts, true);
      },
      _update(filter, changes, opts, many) {
        let rows = match(filter);
        if (!many) rows = rows.slice(0, 1);
        let upsertedId = null;
        db.transaction(() => {
          if (!rows.length && opts.upsert) {
            const doc = {};
            for (const [key, value] of Object.entries(filter))
              if (
                !key.startsWith("$") &&
                (value === null ||
                  typeof value !== "object" ||
                  value instanceof Date ||
                  value instanceof ObjectId)
              )
                update(doc, { $set: { [key]: value } });
            if (changes.$setOnInsert)
              update(doc, { $set: changes.$setOnInsert });
            const rest = { ...changes };
            delete rest.$setOnInsert;
            update(doc, rest);
            doc._id ??= new ObjectId();
            save(doc);
            upsertedId = doc._id;
          } else
            rows.forEach((doc) => {
              const changesCopy = { ...changes };
              delete changesCopy.$setOnInsert;
              update(doc, changesCopy);
              save(doc, doc._id);
            });
        });
        return {
          acknowledged: true,
          matchedCount: rows.length,
          modifiedCount: rows.length,
          upsertedCount: upsertedId ? 1 : 0,
          upsertedId,
        };
      },
      async replaceOne(filter, replacement, opts = {}) {
        const old = match(filter)[0];
        if (!old && !opts.upsert) return { matchedCount: 0, modifiedCount: 0 };
        const doc = {
          ...replacement,
          _id: old?._id || replacement._id || new ObjectId(),
        };
        save(doc, old?._id);
        return {
          matchedCount: old ? 1 : 0,
          modifiedCount: old ? 1 : 0,
          upsertedId: old ? null : doc._id,
        };
      },
      async deleteOne(filter) {
        return collection._delete(match(filter).slice(0, 1));
      },
      async deleteMany(filter = {}) {
        return collection._delete(match(filter));
      },
      _delete(rows) {
        db.transaction(() =>
          rows.forEach((row) =>
            db.sql.run("DELETE FROM documents WHERE collection=? AND id=?", [
              name,
              String(row._id),
            ]),
          ),
        );
        return { deletedCount: rows.length };
      },
      async createIndex(keys, opts = {}) {
        const indexes = db.indexes.get(name) || [];
        indexes.push({ keys, ...opts });
        db.indexes.set(name, indexes);
        return Object.keys(keys).join("_");
      },
    };
    return collection;
  }
  exportArchive() {
    return {
      format: "unmatt-archive",
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      collections:
        this.sql.exec("SELECT collection,id,payload FROM documents")[0]
          ?.values || [],
    };
  }
  restoreArchive(archive) {
    if (
      archive?.format !== "unmatt-archive" ||
      archive.schemaVersion !== 1 ||
      !Array.isArray(archive.collections) ||
      archive.collections.length > 100000
    )
      throw new Error("Backup non compatibile");
    const seen = new Set();
    for (const row of archive.collections) {
      if (
        !Array.isArray(row) ||
        row.length !== 3 ||
        row.some((v) => typeof v !== "string") ||
        seen.has(`${row[0]}\0${row[1]}`)
      )
        throw new Error("Backup non valido");
      seen.add(`${row[0]}\0${row[1]}`);
      const doc = decode(JSON.parse(row[2]));
      if (String(doc._id) !== row[1])
        throw new Error("Identità documento non valida");
    }
    this.transaction(() => {
      this.sql.run("DELETE FROM documents");
      for (const row of archive.collections)
        this.sql.run("INSERT INTO documents VALUES (?,?,?)", row);
    });
  }
  close() {
    this.persist();
    this.sql.close();
  }
}
module.exports = { LocalDatabase, encode, decode, atomicWrite };
