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
  const { PGliteWorker } = await import("@electric-sql/pglite/worker");
  const thread = new Worker(new URL("../workers/pglite.ts", import.meta.url), { type: "module" });
  const db = new PGliteWorker(thread);
  await db.waitReady;
  await migrate(db);
  mode = "indexeddb";
  return db;
}

export const readingInput = z.strictObject({
  projectId: z.string().uuid().nullable().optional(),
  kind: z.enum(["lint", "domain", "chain", "mock"]),
  summary: z.string().trim().min(1).max(500),
  payload: z.string().min(2).max(200_000),
});

export type ReadingRow = {
  id: string;
  kind: "lint" | "domain" | "chain" | "mock";
  summary: string;
  payload: string;
  created_at: string;
};

export async function insertReading(db: Sql, input: unknown): Promise<string> {
  const parsed = readingInput.safeParse(input);
  if (!parsed.success) throw new Error("Reading details are not valid.");
  JSON.parse(parsed.data.payload);
  const id = crypto.randomUUID();
  await db.query(
    "INSERT INTO readings (id, project_id, kind, summary, payload) VALUES ($1, $2, $3, $4, $5)",
    [id, parsed.data.projectId ?? null, parsed.data.kind, parsed.data.summary, parsed.data.payload],
  );
  await syncDb(db);
  return id;
}

async function syncDb(db: Sql): Promise<void> {
  const candidate = db as Sql & { syncToFs?: () => Promise<void> };
  if (typeof candidate.syncToFs === "function") await candidate.syncToFs();
}

export async function listReadings(db: Sql): Promise<ReadingRow[]> {
  const result = await db.query<ReadingRow>(
    "SELECT id, kind, summary, payload, created_at::text FROM readings ORDER BY created_at DESC LIMIT 30",
  );
  return result.rows;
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
  await syncDb(db);
  return id;
}

export async function listProjects(db: Sql): Promise<ProjectRow[]> {
  const result = await db.query<ProjectRow>(
    "SELECT id, name, source_kind, source, updated_at::text FROM projects ORDER BY updated_at DESC LIMIT 20",
  );
  return result.rows;
}
