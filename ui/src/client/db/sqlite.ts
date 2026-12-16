import initSqlJs, { type Database } from "sql.js";
import wasm from "sql.js/dist/sql-wasm.wasm?url";

import type {
	DatabaseAdapter,
	SqlValue,
	Statement,
} from "../../shared/db/types";
import { schema } from "../../shared/db/statements";

const STORAGE_KEY = "kr.sqlite";

/**
 * Bumped whenever the schema changes. The local database is only a copy of
 * the server's, so an old one is thrown away and filled again rather than
 * migrated.
 */
const VERSION = 1;

function loadDatabase(): Promise<Uint8Array | null> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open("kr-storage", 1);

		request.onupgradeneeded = () => {
			request.result.createObjectStore("databases");
		};

		request.onerror = () => reject(request.error);

		request.onsuccess = () => {
			const transaction = request.result.transaction(
				"databases",
				"readonly",
			);

			const get = transaction.objectStore("databases").get(STORAGE_KEY);

			get.onsuccess = () => resolve(get.result ?? null);
			get.onerror = () => reject(get.error);
		};
	});
}

function saveDatabase(data: Uint8Array): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open("kr-storage", 1);

		request.onsuccess = () => {
			const transaction = request.result.transaction(
				"databases",
				"readwrite",
			);

			transaction.objectStore("databases").put(data, STORAGE_KEY);

			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		};

		request.onerror = () => reject(request.error);
	});
}

function createAdapter(database: Database): DatabaseAdapter {
	let saveQueue = Promise.resolve();

	const flush = () => {
		const snapshot = database.export();

		saveQueue = saveQueue.then(() => saveDatabase(snapshot));

		return saveQueue;
	};

	return {
		flush,

		exec(sql: string) {
			database.run(sql);

			void flush();
		},

		query<T = unknown>(sql: string): Statement<T> {
			return {
				get(...params: SqlValue[]) {
					const stmt = database.prepare(sql);
					try {
						stmt.bind(params);
						return (stmt.step() ? stmt.getAsObject() : null) as T | null;
					} finally {
						stmt.free();
					}
				},

				all(...params: SqlValue[]) {
					const stmt = database.prepare(sql);
					try {
						stmt.bind(params);

						const rows: T[] = [];
						while (stmt.step()) {
							rows.push(stmt.getAsObject() as T);
						}
						return rows;
					} finally {
						stmt.free();
					}
				},

				run(...params: SqlValue[]) {
					database.run(sql, params);

					const changes = database.getRowsModified();

					void flush();

					return {
						changes,
						lastInsertRowid: 0,
					};
				},
			};
		},
	};
}

export async function createBrowserDatabase(): Promise<DatabaseAdapter> {
	const SQL = await initSqlJs({
		locateFile: () => wasm,
	});

	const saved = await loadDatabase();

	const database = saved
		? new SQL.Database(saved)
		: new SQL.Database();

	database.run("PRAGMA foreign_keys = ON");

	if (database.exec("PRAGMA user_version")[0]?.values[0]?.[0] !== VERSION) {
		for (const [name] of database.exec(
			"SELECT name FROM sqlite_master WHERE type = 'table'",
		)[0]?.values ?? []) {
			database.run(`DROP TABLE IF EXISTS "${String(name)}"`);
		}

		database.run(`PRAGMA user_version = ${VERSION}`);
	}

	database.run(schema);

	const adapter = createAdapter(database);

	return adapter;
}
