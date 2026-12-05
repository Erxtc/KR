import { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { existsSync } from "node:fs";

import { createStatements } from "../../shared/db/statements";

const dbPath = resolve(import.meta.dir, "../../../kr.sqlite");

if (!existsSync(dbPath)) {
  throw new Error(`Database not found: ${dbPath}`);
}

const db = new Database(dbPath);

db.exec("PRAGMA foreign_keys = ON");
db.exec("PRAGMA journal_mode = WAL");
db.exec("PRAGMA busy_timeout = 5000");

export const statements = createStatements(db);
export { db };

