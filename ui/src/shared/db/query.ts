import { z } from "zod";

import type { EntityRow, Patch, RelationArgumentRow, Sql } from "./types";

const name = z.string().trim().min(1);
const count = z.int().min(0);
const id = z.string().regex(/^[0-9a-f]{32}$/);

const kind = z.enum(["name", "statement"]).optional();

export const call = z.discriminatedUnion("name", [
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

	z.object({
		name: z.literal("createEntity"),
		params: z.object({ id, name }),
	}),

	z.object({
		name: z.literal("deleteEntity"),
		params: z.object({ target: id }),
	}),

	z.object({
		name: z.literal("findStatements"),
		params: z.object({ mentions: z.array(id).min(1) }),
	}),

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

	entities(ids: string[]): Sql<EntityRow>;
	edges(ids: string[]): Sql<RelationArgumentRow>;

	byHash(hash: string): Sql<EntityRow>;

	write(patch: Patch): void;

	cache: {
		read(key: string): { cached_at: number } | null;
		write(key: string, at: number): void;
		clear(): void;
	};
};

export interface Query {
	run(): EntityRow[];

	api(): Promise<EntityRow[]>;

	read(): EntityRow[] | Promise<EntityRow[]>;
}

export function createQuery(statements: Statements, options: DbOptions = {}) {
	const { api, sync = false, expiry = 60_000 } = options;

	return (input: Call): Query => {
		const request = call.parse(input);
		const key = JSON.stringify(request);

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
