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
import { dense, statementKey, write } from "./key";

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

	/**
	 * The entity of this name, made here if it was not here already.
	 *
	 * The id offered is only an offer: the name is the key, so if something
	 * already answers to it then that is the answer, whoever made it and
	 * whichever copy made it first. Insisting on our own id instead is how a
	 * copy ends up holding a thing the other side has never heard of.
	 */
	async create(name: string): Promise<Entity> {
		const id = newId();

		await this.send({ name: "createEntity", params: { id, name } });

		const entity = this.findEntity(name) ?? this.findEntity(id);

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

	/**
	 * What a statement over these arguments would say, written the one way it
	 * is written — so saying it with the labels on reaches the same statement
	 * as saying it without them.
	 */
	private written(relationType: Entity, args: Entity[]): string {
		return write(
			dense({
				head: relationType.written,
				args: args.map(argument => argument.written),
			}),
		);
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

	/** Remove an entity and every argument row it takes part in. */
	async remove(entity: Entity): Promise<void> {
		await this.send({ name: "deleteEntity", params: { target: entity.id } });

		// Removing one thing takes an argument out from under every statement
		// that held it, so nothing read before this can be trusted after it.
		this.wrapped.clear();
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

	async search(text: string, limit = 50, offset = 0, type?: Kind): Promise<Entity[]> {
		const rows = await this.query({
			name: "search",
			params: { query: text, limit, offset, type },
		}).read();

		return this.map(rows);
	}

	/** The local copy, without asking anyone. */
	findEntity(target: string | number | Entity): Entity | null {
		if (target instanceof Entity) return target;

		// Anything already wrapped is already the answer, and a relation type
		// is asked for by id once per statement that has one.
		const known = this.wrapped.get(String(target));

		if (known) return known;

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
		const ids = of.map(entity => entity.id);

		if (ids.length === 0) return { entities: [], arguments: [] };

		return {
			entities: this.statements.entities(ids).all(),
			arguments: this.statements.edges(ids).all(),
		};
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

/*
 * One door into the whole of it.
 *
 * A hand-written list of everything each module offers is a second copy of
 * what the modules already say, and a copy has to be remembered: every
 * addition was two edits, and the one that got forgotten was invisible until
 * something failed to import. So the door is simply opened — what a module
 * exports is what is exported, and a name that would mean two things is a
 * build error rather than a quiet rename nobody reads.
 */
export * from "./ask";
export * from "./axis";
export * from "./key";
export * from "./market";
export * from "./maths";
export * from "./pivot";
export * from "./pool";
export * from "./query";
export * from "./say";
export * from "./shape";
export * from "./statements";
export * from "./structure";
export * from "./table";
export * from "./types";
export * from "./typst";
export { Entity };
