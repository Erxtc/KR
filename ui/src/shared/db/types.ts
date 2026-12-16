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

export const Type = {
	str: 0,
	number: 1,
	relationship: 2,
} as const;

export type EntityType = (typeof Type)[keyof typeof Type];

export interface EntityRow {
	id: string;
	type: number;
	name: string | null;
	definition: string | null;
	relation_type_id: string | null;

	/** What a statement is: its relation type over its set of arguments. */
	hash: string | null;

	signature: string | null;
	public_key: string | null;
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
