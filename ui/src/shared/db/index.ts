import type {
	DatabaseAdapter,
	EntityRow,
	Patch,
	RelationArgumentRow,
	Sql,
} from "./types";

import { createStatements } from "./statements";
import { createQuery, type Api, type Call, type DbOptions, type Kind, type Query, type Statements } from "./query";
import { Entity } from "./entity";
import { form, statementKey } from "./key";

function newId(): string {
	return crypto.randomUUID().replaceAll("-", "");
}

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
	private readonly sync: boolean;
	private readonly api?: Api;

	constructor(adapter: DatabaseAdapter, options: DbOptions = {}) {
		this.statements = createStatements(adapter);
		this.query = createQuery(this.statements, options);
		this.sync = options.sync ?? false;
		this.api = options.api;
	}

	async create(name: string): Promise<Entity> {
		const id = newId();

		await this.send({ name: "createEntity", params: { id, name } });

		const entity = this.findEntity(id);

		if (!entity) throw new EntityNotFoundError(name);

		return entity;
	}

	async statement(relationType: Entity, args: Entity[]): Promise<Entity> {
		if (args.length === 0) throw new Error("A statement needs an argument");

		const hash = await statementKey(this.written(relationType, args));

		await this.send({
			name: "createStatement",
			params: {
				id: newId(),
				relationType: relationType.id,
				hash,
				arguments: args.map(argument => ({ id: newId(), entity: argument.id })),
			},
		});

		const entity = this.byHash(hash);

		if (!entity) throw new EntityNotFoundError(hash);

		return entity;
	}

	async find(mentions: Entity[]): Promise<Entity[]> {
		const rows = await this.query({
			name: "findStatements",
			params: { mentions: mentions.map(({ id }) => id) },
		}).read();

		return this.map(rows);
	}

	/** What a statement over these arguments would say, written out. */
	private written(relationType: Entity, args: Entity[]): string {
		return form(relationType.form, args.map(argument => argument.form));
	}

	async lookup(relationType: Entity, args: Entity[]): Promise<Entity | null> {
		if (args.length === 0) return relationType;

		const [found] = await this.entities([
			await statementKey(this.written(relationType, args)),
		]);

		return found ?? null;
	}

	/** What a call answers with: the matches and everything they are made of. */
	answer(request: Call): Patch {
		return this.patch(...this.map(this.query(request).run()));
	}

	/** The statement with this argument set, if it is already known here. */
	byHash(hash: string): Entity | null {
		const [row] = this.statements.byHash(hash).all();

		return row ? this.wrap(row) : null;
	}

	/** The entity with this name, stated here and now if there is none. */
	async define(name: string): Promise<Entity> {
		const [found] = await this.entities([name]);

		return found ?? (await this.create(name));
	}

	/** Remove an entity and every argument row it takes part in. */
	async remove(entity: Entity): Promise<void> {
		await this.send({ name: "deleteEntity", params: { target: entity.id } });

		this.wrapped.delete(entity.id);
	}

	/**
	 * Run a write here and now, from an already validated call. The server
	 * answers an incoming write with this; the browser also runs it locally so
	 * its copy matches. Every cached answer is dropped, since any of them could
	 * have contained what just changed.
	 */
	apply(request: Call): void {
		const statement = this.statements[request.name] as (
			params: typeof request.params,
		) => Sql<EntityRow>;

		statement(request.params).run();

		this.statements.cache.clear();
	}

	private async send(request: Call): Promise<void> {
		if (this.sync) {
			if (!this.api) throw new Error(`No api for: ${request.name}`);

			this.statements.write(await this.api.call(request));
		}

		this.apply(request);
	}

	async entities(
		targets: (string | number)[],
		type?: Kind,
	): Promise<(Entity | null)[]> {
		const rows = await this.query({
			name: "getEntities",
			params: { targets: targets.map(String), type },
		}).read();

		return this.line(targets, this.map(rows));
	}

	async entity(target: string | number, type?: Kind): Promise<Entity> {
		const [entity] = await this.entities([target], type);

		if (!entity) throw new EntityNotFoundError(target);

		return entity;
	}

	/** The answers lined up with the things that were asked for. */
	private line(targets: (string | number)[], found: Entity[]): (Entity | null)[] {
		const answers = new Map<string, Entity>();

		for (const entity of found) {
			answers.set(entity.id, entity);

			if (entity.name !== null) answers.set(entity.name, entity);
			if (entity.hash !== null) answers.set(entity.hash, entity);
		}

		return targets.map(target => answers.get(String(target)) ?? null);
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
			name: "getEntities",
			params: { targets: [String(target)] },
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

	/**
	 * Everything needed to read these: one hop outwards for the
	 * neighbourhood, and the whole closure downwards, since a statement says
	 * nothing without its arguments. Asking for several merges their patches.
	 */
	patch(...of: Entity[]): Patch {
		const entities = new Map<string, EntityRow>();
		const args = new Map<string, RelationArgumentRow>();

		for (const entity of of) {
			for (const row of this.statements.entities(entity.id).all()) {
				entities.set(row.id, row);
			}

			for (const row of this.statements.edges(entity.id).all()) {
				args.set(row.id, row);
			}
		}

		return { entities: [...entities.values()], arguments: [...args.values()] };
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
export type { Api, Call, DbOptions, Kind, Query, Statements } from "./query";
export { schema } from "./statements";
export { escaped, form, parse, statementKey, write, WrittenError } from "./key";
export { toMathml, toTypst } from "./typst";
export type { Written } from "./key";
export { headName, rows, tree } from "./table";
export type { Cell, Tree } from "./table";
export { Entity };
export * from "./types";
