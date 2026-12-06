import type { DatabaseAdapter, EntityRow, Patch } from "./types";

import { createStatements } from "./statements";
import { createQuery, type Call, type DbOptions, type Query, type Statements } from "./query";
import { Entity } from "./entity";

export class EntityNotFoundError extends Error {
	constructor(target: unknown) {
		super(`Entity not found: ${String(target)}`);
		this.name = "EntityNotFoundError";
	}
}

export class Db {
	private readonly statements: Statements;
	private readonly query: (call: Call) => Query;
	private readonly wrapped = new Map<string, Entity>();

	constructor(adapter: DatabaseAdapter, options: DbOptions = {}) {
		this.statements = createStatements(adapter);
		this.query = createQuery(this.statements, options);
	}

	async entity(target: string | number): Promise<Entity> {
		const entity = await this.find(target);

		if (!entity) throw new EntityNotFoundError(target);

		return entity;
	}

	async search(text: string, limit = 50, offset = 0): Promise<Entity[]> {
		const rows = await this.query({
			name: "search",
			params: { query: text, limit, offset },
		}).read();

		return this.map(rows);
	}

	/** The local copy, without asking anyone. */
	findEntity(target: string | number | Entity): Entity | null {
		if (target instanceof Entity) return target;

		const [row] = this.query({
			name: "getEntity",
			params: { target: String(target) },
		}).run();

		return row ? this.wrap(row) : null;
	}

	arguments(relation: Entity): Entity[] {
		return this.map(this.statements.arguments(relation.id).all());
	}

	relations(entity: Entity): Entity[] {
		return this.map(this.statements.relations(entity.id).all());
	}

	instances(relationType: Entity): Entity[] {
		return this.map(this.statements.instances(relationType.id).all());
	}

	patch(entity: Entity): Patch {
		return {
			entities: this.statements.entities(entity.id).all(),
			arguments: this.statements.edges(entity.id).all(),
		};
	}

	searchPatch(text: string, limit = 50, offset = 0): Patch {
		return {
			entities: this.query({ name: "search", params: { query: text, limit, offset } }).run(),
			arguments: [],
		};
	}

	private async find(target: string | number): Promise<Entity | null> {
		const [row] = await this.query({
			name: "getEntity",
			params: { target: String(target) },
		}).read();

		return row ? this.wrap(row) : null;
	}

	private wrap(row: EntityRow): Entity {
		const known = this.wrapped.get(row.id);

		if (known) return known;

		const entity = new Entity(row, this);

		this.wrapped.set(row.id, entity);

		return entity;
	}

	private map(rows: EntityRow[]): Entity[] {
		return rows.map(row => this.wrap(row));
	}
}

export function createDatabase(adapter: DatabaseAdapter, options: DbOptions = {}): Db {
	return new Db(adapter, options);
}

export { call, createQuery } from "./query";
export type { Api, Call, DbOptions, Query, Statements } from "./query";
export { schema } from "./statements";
export { Entity };
export * from "./types";
