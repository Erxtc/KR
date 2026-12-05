import { db } from "./db/db";
import type {
	Entity,
	RelationEntity,
	RelationInstance,
	RelationArgument,
} from "../shared/db/types";

// --------------------------------------------------
// Database types
// --------------------------------------------------

interface EntityRecord {
	id: string;
	type: number;
	value: number | null;
	name: string | null;
	definition: string | null;
	relation_type_id: string | null;
	arguments_hash: string | null;
}

interface RelationInstanceRecord extends EntityRecord {
	rt_id: string;
	rt_type: number;
	rt_value: number | null;
	rt_name: string | null;
	rt_definition: string | null;
	rt_relation_type_id: string | null;
	rt_arguments_hash: string | null;
	matched_argument_index: number | null;
}

interface ArgumentRecord extends EntityRecord {
	position: number;
}

// --------------------------------------------------
// UUID conversion
// --------------------------------------------------

function toDbId(id: string): string {
	return id.replaceAll("-", "").toLowerCase();
}

function fromDbId(id: string): string {
	if (id.length !== 32) return id;

	return [
		id.slice(0, 8),
		id.slice(8, 12),
		id.slice(12, 16),
		id.slice(16, 20),
		id.slice(20),
	].join("-");
}

// --------------------------------------------------
// Entity mapping
// --------------------------------------------------

function mapEntity(row: EntityRecord): Entity {
	const id = fromDbId(row.id);

	switch (row.type) {
		case 0:
			if (row.name === null || row.definition === null) {
				throw new Error(`Invalid string entity: ${id}`);
			}

			return {
				id,
				type: 0,
				name: row.name,
				definition: row.definition,
			};

		case 1:
			if (row.value === null) {
				throw new Error(`Invalid number entity: ${id}`);
			}

			return {
				id,
				type: 1,
				value: row.value,
			};

		case 2:
			if (
				row.relation_type_id === null ||
				row.arguments_hash === null
			) {
				throw new Error(`Invalid relationship entity: ${id}`);
			}

			return {
				id,
				type: 2,
				relation_type_id: fromDbId(row.relation_type_id),
				arguments_hash: row.arguments_hash,
			};

		default:
			throw new Error(`Unknown entity type: ${row.type}`);
	}
}

function mapRelationInstance(
	row: RelationInstanceRecord,
): RelationInstance {
	const entity = mapEntity(row);

	if (entity.type !== 2) {
		throw new Error("Expected relationship entity");
	}

	const relationType = mapEntity({
		id: row.rt_id,
		type: row.rt_type,
		value: row.rt_value,
		name: row.rt_name,
		definition: row.rt_definition,
		relation_type_id: row.rt_relation_type_id,
		arguments_hash: row.rt_arguments_hash,
	});

	return {
		entity,
		relationType,
		matchedArgumentIndex: row.matched_argument_index,
	};
}

// --------------------------------------------------
// SQL
// --------------------------------------------------

const entityColumns = `
  e.id,
  e.type,
  e.value,
  e.name,
  e.definition,
  e.relation_type_id,
  e.arguments_hash
`;

const relationColumns = `
  ${entityColumns},

  rt.id AS rt_id,
  rt.type AS rt_type,
  rt.value AS rt_value,
  rt.name AS rt_name,
  rt.definition AS rt_definition,
  rt.relation_type_id AS rt_relation_type_id,
  rt.arguments_hash AS rt_arguments_hash
`;

function escapeLike(value: string) {
	return value.replace(/[\\%_]/g, "\\$&");
}

// --------------------------------------------------
// Repository
// --------------------------------------------------

export const entityRepository = {

	getById(id: string): Entity | null {
		const row = db
			.query<EntityRecord>(`
        SELECT ${entityColumns}
        FROM entity e
        WHERE e.id = ?
      `)
			.get(toDbId(id));

		return row ? mapEntity(row) : null;
	},

	searchStr(
		query: string,
		limit: number,
		offset: number,
	): Entity[] {
		const pattern = `%${escapeLike(query)}%`;

		const rows = db
			.query<EntityRecord>(`
        SELECT ${entityColumns}
        FROM entity e

        LEFT JOIN entity rt
          ON rt.id = e.relation_type_id

        WHERE
          (
            e.type = 0
            AND (
              e.name LIKE ? ESCAPE '\\'
              OR e.definition LIKE ? ESCAPE '\\'
            )
          )

        LIMIT ? OFFSET ?
      `)
			.all(pattern, pattern, limit, offset);

		return rows.map(mapEntity);
	},

	// relationship instances containing this entity
	getRelations(
		id: string,
		limit: number,
		offset: number,
	): RelationInstance[] {
		const rows = db
			.query<RelationInstanceRecord,>(`
        SELECT
          ${relationColumns},
          ra."index" AS matched_argument_index

        FROM relation_argument ra

        JOIN entity e
          ON e.id = ra.relation_id

        JOIN entity rt
          ON rt.id = e.relation_type_id

        WHERE ra.entity_id = ?
          AND e.type = 2

        ORDER BY ra."index" ASC, e.id ASC

        LIMIT ? OFFSET ?
      `)
			.all(toDbId(id), limit, offset);

		return rows.map(mapRelationInstance);
	},

	// instances using this entity as relation type

	getInstances(
		id: string,
		limit: number,
		offset: number,
	): RelationInstance[] {
		const rows = db
			.query<RelationInstanceRecord>(`
        SELECT
          ${relationColumns},
          NULL AS matched_argument_index

        FROM entity e

        JOIN entity rt
          ON rt.id = e.relation_type_id

        WHERE e.type = 2
          AND e.relation_type_id = ?

        ORDER BY e.id ASC

        LIMIT ? OFFSET ?
      `)
			.all(toDbId(id), limit, offset);

		return rows.map(mapRelationInstance);
	},

	getArguments(id: string): RelationArgument[] {
		const rows = db
			.query<ArgumentRecord>(`
        SELECT
          e.id,
          e.type,
          e.value,
          e.name,
          e.definition,
          e.relation_type_id,
          e.arguments_hash,
          ra."index" AS position

        FROM relation_argument ra

        JOIN entity e
          ON e.id = ra.entity_id

        WHERE ra.relation_id = ?

        ORDER BY ra."index" ASC, ra.id ASC
      `)
			.all(toDbId(id));

		return rows.map((row) => ({
			index: row.position,
			entity: mapEntity(row),
		}));
	},
};
