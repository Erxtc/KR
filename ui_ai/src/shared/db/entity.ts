import type { Db } from "./index";
import type { EntityRow } from "./types";

import { dense, write } from "./key";
import type { Written } from "./key";

export class Entity {
	/**
	 * What it stands over, read once.
	 *
	 * A different set of arguments is a different statement, so a statement's
	 * arguments are a fact about it and cannot change under it. They arrive
	 * together, too: a statement is never shipped without its closure. So the
	 * second reading would be the first reading again, and the tables ask for
	 * it once per column and once per row.
	 */
	private kept?: Entity[];

	constructor(
		private readonly row: EntityRow,
		private readonly db: Db,
	) { }

	get id(): string {
		return this.row.id;
	}

	get name(): string | null {
		return this.row.name;
	}

	get relationTypeId(): string | null {
		return this.row.relation_type_id;
	}

	/** What this is, as one short name for it. Statements only. */
	get hash(): string | null {
		return this.row.hash;
	}

	/**
	 * What this is, as a tree: a name, or its relation type standing over its
	 * arguments, each of them the same way.
	 */
	get written(): Written {
		if (!this.isRelation) return { name: this.name ?? "" };

		const relationType = this.relationType;

		return {
			head: relationType === null ? { name: "" } : relationType.written,
			args: this.arguments.map(argument => argument.written),
		};
	}

	/**
	 * What this is, written out: `region(Sweden)`, `∈(element, set)`, and
	 * `function(name, input)(population, input(spain))` — the one spelling,
	 * with nothing the relation already says said again.
	 */
	get form(): string {
		return write(dense(this.written));
	}

	/** Whether it stands over anything, which is whether it has a head. */
	get isRelation(): boolean {
		return this.row.relation_type_id !== null;
	}

	get arguments(): Entity[] {
		return (this.kept ??= this.isRelation ? this.db.arguments(this) : []);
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
