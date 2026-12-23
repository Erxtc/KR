export type SqlValue = string | number | null | Uint8Array;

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

export interface Sql<T> {
	all(): T[];
	run(): void;
}

export interface EntityRow {
	id: string;
	name: string | null;

	relation_type_id: string | null;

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
