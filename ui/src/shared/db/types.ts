import { z } from "zod";
import { createStatements } from "./statements";

export const uuidSchema = z.uuidv7();

export const numberEntitySchema = z.object({
	type: z.literal("number"),
	value: z.number(),
});

export const stringEntitySchema = z.object({
	type: z.literal("string"),
	name: z.string().trim().min(1).max(255),
	definition: z.string().min(1),
});

export const relationEntitySchema = z.object({
	type: z.literal("relation"),
	relationTypeId: uuidSchema,
	args: z.array(uuidSchema).min(1).max(100),
});

export const createEntitySchema = z.discriminatedUnion("type", [
	numberEntitySchema,
	stringEntitySchema,
	relationEntitySchema,
]);

export type CreateEntity = z.infer<typeof createEntitySchema>;

export type StringEntity = {
	id: string;
	type: 0;
	name: string;
	definition: string;
};

export type NumberEntity = {
	id: string;
	type: 1;
	value: number;
};

export type RelationEntity = {
	id: string;
	type: 2;
	relationTypeId: string;
	args: string[];
};

export type Entity =
	| StringEntity
	| NumberEntity
	| RelationEntity;


export interface RelationInstance {
	entity: RelationEntity;
	relationType: Entity;
	matchedArgumentIndex: number | null;
}

export interface RelationArgument {
	index: number;
	entity: Entity;
}

export interface EntityRow {
	id: string;
	type: 0 | 1 | 2;
	value: number | null;
	name: string | null;
	definition: string | null;
	relation_type_id: string | null;
	arguments_hash: string | null;
	signature: string | null;
	public_key: string | null;
}

export interface RelationArgumentRow {
	id: string;
	relation_id: string;
	entity_id: string;
	index: number;
}

export interface EdgeRow {
	relation_id: string;
	index: number;
	entity: EntityRow;
}

export interface RelationRow {
	relation: EntityRow;
	relation_type: EntityRow;
	matched_index: number | null;
}


export type SqlValue =
	| string
	| number
	| bigint
	| boolean
	| null
	| Uint8Array;

export interface Statement<T = unknown> {
	get(...params: SqlValue[]): T | null;
	all(...params: SqlValue[]): T[];
	run(...params: SqlValue[]): {
		changes: number;
		lastInsertRowid: number | bigint;
	};
}

export interface DatabaseAdapter {
	query<T = unknown>(sql: string): Statement<T>;
	flush?(): Promise<void>;
}

export type ReturnTypeOfStatements =
	ReturnType<typeof createStatements>;