import type { Db } from "./index";
import type { EntityRow, EntityType } from "./types";

import { Type } from "./types";
import { escaped, form } from "./key";

export class Entity {
	constructor(
		private readonly row: EntityRow,
		private readonly db: Db,
	) { }

	get id(): string {
		return this.row.id;
	}

	get type(): EntityType {
		return this.row.type as EntityType;
	}

	get name(): string | null {
		return this.row.name;
	}

	get definition(): string | null {
		return this.row.definition;
	}

	get relationTypeId(): string | null {
		return this.row.relation_type_id;
	}

	/** What this is, as one short name for it. Statements only. */
	get hash(): string | null {
		return this.row.hash;
	}

	/**
	 * What this is, written out: `region(Sweden)`, `∈(element, set)`. A str or
	 * a number is its own name; a relationship is its relation type over its
	 * arguments, each written out the same way.
	 */
	get form(): string {
		if (!this.isRelation) return escaped(this.name ?? "");

		const relationType = this.relationType;

		return form(
			relationType === null ? "" : relationType.form,
			this.arguments.map(argument => argument.form),
		);
	}

	get isString(): boolean {
		return this.row.type === Type.str;
	}

	get isNumber(): boolean {
		return this.row.type === Type.number;
	}

	get isRelation(): boolean {
		return this.row.type === Type.relationship;
	}

	get arguments(): Entity[] {
		return this.isRelation ? this.db.arguments(this) : [];
	}

	getArguments(): Entity[] {
		return this.arguments;
	}

	argument(index: number): Entity | null {
		return this.arguments[index] ?? null;
	}

	f(...args: Entity[]): Promise<Entity> {
		return this.db.statement(this, args);
	}

	get relationType(): Entity | null {
		const id = this.relationTypeId;

		return id === null ? null : this.db.findEntity(id);
	}

	relations(): Entity[] {
		return this.db.relations(this);
	}

	instances(): Entity[] {
		return this.db.instances(this);
	}
}
