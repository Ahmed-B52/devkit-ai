import { PGlite } from "@electric-sql/pglite";
import { worker } from "@electric-sql/pglite/worker";

worker({
  async init() {
    const db = new PGlite("idb://devkit");
    await db.waitReady;
    return db;
  },
});
