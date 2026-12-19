import { z } from "zod";

import type { EntityRow, Patch, RelationArgumentRow, Sql } from "./types";

const name = z.string().trim().min(1);
const count = z.int().min(0);
const id = z.string().regex(/^[0-9a-f]{32}$/);

/** Which of the two kinds of thing to answer with: a name, or something said. */
const kind = z.enum(["name", "statement"]).optional();

export const call = z.discriminatedUnion("name", [
	// An entity is addressed by its id, by its name, or by what it is; and
	// asking for one is asking for a list with one thing in it.
	z.object({
		name: z.literal("getEntities"),
		params: z.object({ targets: z.array(name).min(1), type: kind }),
	}),

	z.object({
		name: z.literal("search"),
		params: z.object({
			query: name,
			limit: count,
			offset: count,
			type: kind,
		}),
	}),

	// The caller picks the id, so both sides of the wire agree on it.
	z.object({
		name: z.literal("createEntity"),
		params: z.object({ id, name }),
	}),

	z.object({
		name: z.literal("deleteEntity"),
		params: z.object({ target: id }),
	}),

	// Exploring: everything that says something about all of these.
	z.object({
		name: z.literal("findStatements"),
		params: z.object({ mentions: z.array(id).min(1) }),
	}),

	// A statement is its relation type over a set of arguments, and the hash
	// says which statement that is. The caller works it out (sql cannot), and
	// both sides then write exactly the same thing.
	z.object({
		name: z.literal("createStatement"),
		params: z.object({
			id,
			relationType: id,
			hash: z.string().regex(/^[0-9a-f]{64}$/),
			arguments: z.array(z.object({ id, entity: id })).min(1),
		}),
	}),
]);

export type Call = z.infer<typeof call>;

/** A kind of thing, by name: `str`, `number` or `relationship`. */
export type Kind = NonNullable<z.infer<typeof kind>>;

export interface Api {
	call(call: Call): Promise<Patch>;
}

export interface DbOptions {
	sync?: boolean;
	expiry?: number;
	api?: Api;
}

export type Statements = {
	[K in Call["name"]]: (params: Extract<Call, { name: K }>["params"]) => Sql<EntityRow>;
} & {
	arguments(id: string): Sql<EntityRow>;
	relations(id: string): Sql<EntityRow>;
	instances(id: string): Sql<EntityRow>;

	/** The closure around a whole set of things, in one walk. */
	entities(ids: string[]): Sql<EntityRow>;
	edges(ids: string[]): Sql<RelationArgumentRow>;

	byHash(hash: string): Sql<EntityRow>;

	write(patch: Patch): void;

	/**
	 * When a question was last asked. Only the time is kept: the answer itself
	 * was already written into the tables, so keeping a second copy of it here
	 * doubled the size of the database to no purpose.
	 */
	cache: {
		read(key: string): { cached_at: number } | null;
		write(key: string, at: number): void;
		clear(): void;
	};
};

/** One validated question, and the ways to answer it. */
export interface Query {
	/** Answer from the local database. */
	run(): EntityRow[];

	/** Ask the api, keep the answer locally, and answer from there. */
	api(): Promise<EntityRow[]>;

	/** Answer the way this database is pointed. */
	read(): EntityRow[] | Promise<EntityRow[]>;
}

export function createQuery(statements: Statements, options: DbOptions = {}) {
	const { api, sync = false, expiry = 60_000 } = options;

	return (input: Call): Query => {
		const request = call.parse(input);
		const key = JSON.stringify(request);

		// The union is discriminated: name and params always agree, but the
		// compiler cannot see it through the mapped type.
		const answer = (statements[request.name] as (params: typeof request.params) => Sql<EntityRow>)(
			request.params,
		);

		const run = (): EntityRow[] => answer.all();

		const through = async (): Promise<EntityRow[]> => {
			const cached = statements.cache.read(key);

			if (!cached || Date.now() - cached.cached_at >= expiry) {
				if (!api) throw new Error(`No api for: ${request.name}`);

				const patch = await api.call(request);

				statements.write(patch);
				statements.cache.write(key, Date.now());
			}

			return run();
		};

		return { run, api: through, read: sync ? through : run };
	};
}
