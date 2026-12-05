import type { EntityRow, EdgeRow } from "./types";
import type { createStatements } from "./statements";

import { statementKey } from "./key";

type Statements = ReturnType<typeof createStatements>;

export interface EntityContext {
	getById(id: string): Entity | null;
	getArguments(id: string): EdgeRow[];
}

export class Entity {
	private argumentRows?: EdgeRow[];

	constructor(
		private readonly row: EntityRow,
		private readonly context: EntityContext,
	) { }

	get id() { return this.row.id; }
	get name() { return this.row.name; }
	get value() { return this.row.value; }
	get definition() { return this.row.definition; }
	get type() { return this.row.type; }
	get isRelation() { return this.type === 2; }

	get arguments(): Entity[] {
		return this.getArgumentRows()
			.map(arg => this.context.getById(arg.entity_id))
			.filter((entity): entity is Entity => entity !== null);
	}

	argument(index: number): Entity | null;
	argument(name: string): Entity | null;

	argument(indexOrName: number | string): Entity | null {
		if (!this.isRelation) {
			throw new Error("Entity is not a relationship");
		}

		const argument = this.getArgumentRows().find(arg =>
			typeof indexOrName === "number"
				? arg.index === indexOrName
				: arg.argument_name === indexOrName
		);

		return argument
			? this.context.getById(argument.entity_id)
			: null;
	}

	private getArgumentRows(): EdgeRow[] {
		return this.argumentRows ??= this.isRelation
			? this.context.getArguments(this.id)
			: [];
	}
}

export function createEntityRepository(statements: Statements) {
	const instances = new Map<string, Entity>();

	function wrap(row: EntityRow): Entity {
		const existing = instances.get(row.id);

		if (existing) return existing;

		const entity = new Entity(row, {
			getById,
			getArguments: id =>
				statements.argument.byRelation.all(id),
		});

		instances.set(row.id, entity);

		return entity;
	}

	function getById(id: string): Entity | null {
		const existing = instances.get(id);

		if (existing) return existing;

		const row = statements.entity.byId.get(id);

		return row ? wrap(row) : null;
	}

	function entity(target: string | number | Entity): Entity;
	function entity(target: string | number | Entity, check: false): Entity | null;

	function entity(
		target: string | number | Entity,
		check = true,
	): Entity | null {
		if (target instanceof Entity) return target;

		const row = typeof target === "string"
			? statements.entity.byName.get(target)
			: statements.entity.byValue.get(target);

		const result = row ? wrap(row) : null;

		if (!result && check) {
			throw new EntityNotFoundError(target);
		}

		return result;
	}

	function relation(
		relationType: Entity,
		arguments_: Entity[],
	): Entity;

	function relation(
		relationType: Entity,
		arguments_: Entity[],
		check: false,
	): Entity | null;

	function relation(
		relationType: Entity,
		arguments_: Entity[],
		check = true,
	): Entity | null {
		const hash = statementKey(
			relationType.id,
			arguments_.map(arg => arg.id),
		);

		const row = statements.entity.byArgumentsHash.get(
			relationType.id,
			hash,
		);

		const result = row ? wrap(row) : null;

		if (!result && check) {
			throw new EntityNotFoundError(hash);
		}

		return result;
	}

	return {
		entity,
		relation,
		getById,
	};
}
