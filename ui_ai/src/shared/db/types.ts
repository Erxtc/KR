export type SqlValue = string | number | null | Uint8Array;

/** A prepared statement on the adapter. */
export interface Statement<T> {
	get(...params: SqlValue[]): T | null;
	all(...params: SqlValue[]): T[];
	run(...params: SqlValue[]): {
		changes: number;
		lastInsertRowid: number | bigint;
	};
}

export interface DatabaseAdapter {
	query<T>(sql: string): Statement<T>;
	exec(sql: string): void;
	flush?(): Promise<void>;
}

/** A statement with its values already bound. */
export interface Sql<T> {
	all(): T[];
	run(): void;
}

/**
 * A thing, as it is kept.
 *
 * Either it has a name and that is all it is, or it stands over arguments and
 * has a head and a hash. Nothing says which of the two it is, because the head
 * already does.
 */
export interface EntityRow {
	id: string;
	name: string | null;

	/** What it stands under, when it stands under anything. */
	relation_type_id: string | null;

	/** What a statement is: its head over its arguments, in order. */
	hash: string | null;
}

export interface RelationArgumentRow {
	id: string;
	relation_id: string;
	entity_id: string;
	index: number;
}

export interface Patch {
	entities: EntityRow[];
	arguments: RelationArgumentRow[];
}
