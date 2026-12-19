import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { createDatabase } from "../../shared/db";
import type { SqlValue } from "../../shared/db";

const path = resolve(import.meta.dir, "../../../../kr.sqlite");

if (!existsSync(path)) {
	throw new Error(`Database not found: ${path}`);
}

const sqlite = new Database(path);

sqlite.exec("PRAGMA foreign_keys = ON");
sqlite.exec("PRAGMA journal_mode = WAL");
sqlite.exec("PRAGMA busy_timeout = 5000");

export const db = createDatabase({
	query: <T>(sql: string) => sqlite.query<T, SqlValue[]>(sql),
	exec: (sql: string) => sqlite.exec(sql),
});
