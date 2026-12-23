import type { Db } from "./index";
import type { EntityRow } from "./types";

import { dense, write } from "./key";
import type { Written } from "./key";

export class Entity {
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

	get hash(): string | null {
		return this.row.hash;
	}

	get written(): Written {
		if (!this.isRelation) return { name: this.name ?? "" };

		const relationType = this.relationType;

		return {
			head: relationType === null ? { name: "" } : relationType.written,
			args: this.arguments.map(argument => argument.written),
		};
	}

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
