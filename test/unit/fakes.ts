// In-memory stand-ins for D1 (node:sqlite, with the real migrations), R2
// and Analytics Engine, enough for the unit tests.

import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Env } from "../../src/env.ts";

class Stmt {
  args: unknown[] = [];
  private db: DatabaseSync;
  private sql: string;
  constructor(db: DatabaseSync, sql: string) {
    this.db = db;
    this.sql = sql;
  }
  bind(...args: unknown[]) {
    this.args = args;
    return this;
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...(this.args as never[]));
    return { meta: { changes: Number(r.changes) } };
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...(this.args as never[])) ?? null) as T | null;
  }
  async all<T>() {
    return { results: this.db.prepare(this.sql).all(...(this.args as never[])) as T[] };
  }
}

export function fakeEnv(vars: Partial<Env> = {}) {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  const files = new Map<string, Uint8Array>();
  const points: AnalyticsEngineDataPoint[] = [];
  const env = {
    DB: {
      prepare: (sql: string) => new Stmt(db, sql),
      batch: async (stmts: Stmt[]) => Promise.all(stmts.map((s) => s.run())),
    },
    FILES: {
      put: async (k: string, v: Uint8Array) => void files.set(k, v),
      get: async (k: string) => (files.has(k) ? { body: files.get(k) } : null),
      delete: async (k: string | string[]) => {
        for (const x of Array.isArray(k) ? k : [k]) files.delete(x);
      },
    },
    PINGS: { writeDataPoint: (p: AnalyticsEngineDataPoint) => void points.push(p) },
    POW_KEY: Buffer.from("unit-test-key-unit-test-key-0000").toString("base64"),
    POW_BITS: "4",
    ...vars,
  } as unknown as Env;
  return { env, db, files, points };
}
