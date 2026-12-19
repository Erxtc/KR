import initSqlJs, { type Database } from "sql.js";
import wasm from "sql.js/dist/sql-wasm.wasm?url";

import type {
	DatabaseAdapter,
	SqlValue,
	Statement,
} from "../../shared/db/types";
import { schema } from "../../shared/db/statements";

/**
 * Bumped whenever the schema changes. The local database is only a copy of
 * the server's, so an old one is left where it is and a new one filled from
 * scratch, rather than migrated.
 */
const VERSION = 7;

const STORAGE_KEY = `kr.sqlite.${VERSION}`;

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
	let waiting: Promise<void> | null = null;

	/**
	 * Keeping the copy means writing the whole of it out, so it is written
	 * once after a burst rather than once per row. Saying one thing is a
	 * dozen rows and the patch that comes back is a hundred more; saving
	 * between each of them serialises the entire database a hundred times
	 * over, which is what it used to do.
	 *
	 * What is lost if the page goes in between is nothing that matters: this
	 * copy is only a copy, and the server has already been told.
	 */
	const flush = (): Promise<void> => {
		if (waiting !== null) return waiting;

		waiting = new Promise<void>(resolve => {
			setTimeout(() => {
				waiting = null;

				const snapshot = database.export();

				saveQueue = saveQueue.then(() => saveDatabase(snapshot));

				resolve(saveQueue);
			}, 50);
		});

		return waiting;
	};

	return {
		flush,

		exec(sql: string) {
			database.run(sql);

			void flush();
		},

		/**
		 * A question, compiled once and asked many times.
		 *
		 * Preparing is parsing and planning, and it used to happen on every
		 * single call — which no page noticed until one of them read a few
		 * hundred thousand rows and spent its entire time compiling the same
		 * dozen questions over and over.
		 */
		query<T = unknown>(sql: string): Statement<T> {
			let compiled: ReturnType<Database["prepare"]> | null = null;

			const ready = (params: SqlValue[]) => {
				compiled ??= database.prepare(sql);

				compiled.reset();
				compiled.bind(params);

				return compiled;
			};

			return {
				get(...params: SqlValue[]) {
					const statement = ready(params);

					return (statement.step() ? statement.getAsObject() : null) as T | null;
				},

				all(...params: SqlValue[]) {
					const statement = ready(params);
					const rows: T[] = [];

					while (statement.step()) rows.push(statement.getAsObject() as T);

					return rows;
				},

				run(...params: SqlValue[]) {
					const statement = ready(params);

					statement.step();

					const changes = database.getRowsModified();

					void flush();

					return { changes, lastInsertRowid: 0 };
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
	database.run(schema);

	const adapter = createAdapter(database);

	return adapter;
}
