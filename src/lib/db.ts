import { z } from "zod";

export type Sql = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
};

const migrations: { id: string; sql: string }[] = [
  {
    id: "001_projects",
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
        source_kind TEXT NOT NULL CHECK (source_kind IN ('openapi', 'json-schema', 'zod')),
        source TEXT NOT NULL CHECK (char_length(source) BETWEEN 1 AND 200000),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: "002_readings",
    sql: `
      CREATE TABLE IF NOT EXISTS readings (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('lint', 'domain', 'chain', 'mock')),
        summary TEXT NOT NULL CHECK (char_length(summary) <= 500),
        payload TEXT NOT NULL CHECK (char_length(payload) <= 200000),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS readings_project_idx ON readings (project_id, created_at DESC);
    `,
  },
];

export async function migrate(db: Sql): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  const applied = await db.query<{ id: string }>("SELECT id FROM schema_migrations");
  const have = new Set(applied.rows.map((row) => row.id));
  const ran: string[] = [];
  for (const migration of migrations) {
    if (have.has(migration.id)) continue;
    await db.exec(migration.sql);
    await db.query("INSERT INTO schema_migrations (id) VALUES ($1)", [migration.id]);
    ran.push(migration.id);
  }
  return ran;
}

export const projectInput = z.strictObject({
  name: z.string().trim().min(1).max(120),
  sourceKind: z.enum(["openapi", "json-schema", "zod"]),
  source: z.string().min(1).max(200_000),
});

export type ProjectRow = {
  id: string;
  name: string;
  source_kind: "openapi" | "json-schema" | "zod";
  source: string;
  updated_at: string;
};

let database: Promise<Sql> | null = null;
let mode: "indexeddb" | "memory" = "memory";

export function persistenceMode(): "indexeddb" | "memory" {
  return mode;
}

export async function getDb(): Promise<Sql> {
  if (!database) database = openDb();
  return database;
}

async function openDb(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  try {
    const db = new PGlite("idb://devkit");
    await db.waitReady;
    await migrate(db);
    mode = "indexeddb";
    return db;
  } catch {
    const db = new PGlite("memory://devkit");
    await db.waitReady;
    await migrate(db);
    mode = "memory";
    return db;
  }
}

export async function insertProject(db: Sql, input: unknown): Promise<string> {
  const parsed = projectInput.safeParse(input);
  if (!parsed.success) throw new Error("Project details are not valid.");
  const id = crypto.randomUUID();
  await db.query("INSERT INTO projects (id, name, source_kind, source) VALUES ($1, $2, $3, $4)", [
    id,
    parsed.data.name,
    parsed.data.sourceKind,
    parsed.data.source,
  ]);
  return id;
}

export async function listProjects(db: Sql): Promise<ProjectRow[]> {
  const result = await db.query<ProjectRow>(
    "SELECT id, name, source_kind, source, updated_at::text FROM projects ORDER BY updated_at DESC LIMIT 20",
  );
  return result.rows;
}
