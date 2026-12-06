import { z } from "zod";

import type { EntityRow, Patch, RelationArgumentRow, Sql } from "./types";

const name = z.string().trim().min(1);
const count = z.int().min(0);

export const call = z.discriminatedUnion("name", [
	z.object({
		name: z.literal("getEntity"),
		params: z.object({ target: name }),
	}),

	z.object({
		name: z.literal("search"),
		params: z.object({
			query: name,
			limit: count,
			offset: count,
		}),
	}),
]);

export type Call = z.infer<typeof call>;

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

	entities(id: string): Sql<EntityRow>;
	edges(id: string): Sql<RelationArgumentRow>;

	write(patch: Patch): void;

	cache: {
		read(key: string): { cached_at: number } | null;
		write(key: string, at: number, patch: Patch): void;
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
				statements.cache.write(key, Date.now(), patch);
			}

			return run();
		};

		return { run, api: through, read: sync ? through : run };
	};
}
