import type { EntityRow, EdgeRow } from "./types";
import type { ReturnTypeOfStatements } from "./types";

import { Entity } from "./entity";
import { statementKey } from "./key";

export class EntityNotFoundError extends Error {
	constructor(target: unknown) {
		super(`Entity not found: ${String(target)}`);
		this.name = "EntityNotFoundError";
	}
}

export function createEntityRepository({
	statements,
}: {
	statements: ReturnTypeOfStatements;
}) {
	const instances = new Map<string, Entity>();

	function wrap(row: EntityRow): Entity {
		const existing = instances.get(row.id);

		if (existing) return existing;

		const entity = new Entity(row, {
			getById,
			getArguments(id) {
				return statements.argument.byRelation.all(id);
			},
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
		check = true,
	): Entity | null {
		const hash = statementKey(
			relationType.id,
			arguments_.map(argument => argument.id),
		);

		const row = statements.entity.byArgumentsHash.get(
			relationType.id,
			hash,
		);

		if (!row && check) {
			throw new EntityNotFoundError(hash);
		}

		return row ? wrap(row) : null;
	}

	return {
		entity,
		relation,
		getById,
	};
}