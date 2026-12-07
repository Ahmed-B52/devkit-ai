import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { insertProject, insertReading, listReadings, migrate, projectInput } from "../src/lib/db";
import { memoryStore, openSecret, sealSecret } from "../src/lib/keys";

describe("pglite", () => {
  it("applies migrations once and stores a project without a key column", async () => {
    const db = new PGlite();
    await db.waitReady;
    expect(await migrate(db)).toEqual(["001_projects", "002_readings"]);
    expect(await migrate(db)).toEqual([]);
    const id = await insertProject(db, { name: "Harbor", sourceKind: "openapi", source: "openapi: 3.0.3" });
    const rows = await db.query<{ name: string }>("SELECT name FROM projects WHERE id = $1", [id]);
    expect(rows.rows[0]?.name).toBe("Harbor");
    const columns = await db.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'projects'",
    );
    expect(columns.rows.map((row) => row.column_name)).not.toContain("api_key");
    expect(projectInput.safeParse({ name: "A", sourceKind: "openapi", source: "x", apiKey: "secret" }).success).toBe(false);
    await insertReading(db, { kind: "lint", summary: "1 error", payload: JSON.stringify([{ id: "https-only" }]) });
    await insertReading(db, { kind: "domain", summary: "github.com", payload: JSON.stringify({ host: "github.com" }) });
    await insertReading(db, { kind: "chain", summary: "ethereum address", payload: JSON.stringify({ chain: "ethereum" }) });
    const readings = await listReadings(db);
    expect(readings.map((row) => row.kind).sort()).toEqual(["chain", "domain", "lint"]);
    expect(readings.every((row) => !row.payload.includes("api_key"))).toBe(true);
    await db.close();
  });
});

describe("key vault", () => {
  it("round-trips a key without storing plaintext", async () => {
    const store = memoryStore();
    const secret = "sk-test-value-not-real";
    await sealSecret(store, "provider", secret);
    const record = await store.get("secret:provider");
    expect(JSON.stringify(record)).not.toContain(secret);
    expect(await openSecret(store, "provider")).toBe(secret);
    const master = await store.get("master");
    expect(master).toBeInstanceOf(CryptoKey);
    expect((master as CryptoKey).extractable).toBe(false);
  });
});
