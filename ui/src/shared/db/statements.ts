import type { Statements } from "./query";
import type {
	DatabaseAdapter,
	EntityRow,
	RelationArgumentRow,
	Sql,
	SqlValue,
	Statement,
} from "./types";

const idPattern = /^[0-9a-f]{32}$/;

function isId(value: string): boolean {
	return idPattern.test(value);
}

function escapeLike(value: string): string {
	return value
		.replaceAll("\\", "\\\\")
		.replaceAll("%", "\\%")
		.replaceAll("_", "\\_");
}

const related = `
	WITH one(id) AS (SELECT ?),
	related(id) AS (
		SELECT id FROM one
		UNION
		SELECT relation_id FROM relation_argument, one WHERE entity_id = one.id
		UNION
		SELECT entity_id FROM relation_argument, one WHERE relation_id = one.id
		UNION
		SELECT entity.id FROM entity, one WHERE relation_type_id = one.id
		UNION
		SELECT entity.relation_type_id FROM entity, one
		WHERE entity.id IN (
			SELECT relation_id FROM relation_argument, one WHERE entity_id = one.id
		)
	)
`;

export const schema = `
	CREATE TABLE IF NOT EXISTS entity (
		id TEXT PRIMARY KEY,
		type INTEGER NOT NULL,
		name TEXT,
		definition TEXT,
		relation_type_id TEXT,
		arguments_hash TEXT,
		signature TEXT,
		public_key TEXT
	);

	CREATE TABLE IF NOT EXISTS relation_argument (
		relation_id TEXT NOT NULL,
		entity_id TEXT NOT NULL,
		"index" REAL NOT NULL,
		PRIMARY KEY (relation_id, entity_id)
	);

	CREATE TABLE IF NOT EXISTS cache (
		query TEXT PRIMARY KEY,
		cached_at INTEGER NOT NULL,
		results TEXT NOT NULL
	);
`;

export function createStatements(adapter: DatabaseAdapter): Statements {
	const compiled = new Map<string, Statement<unknown>>();

	const compile = <T>(text: string): Statement<T> => {
		const known = compiled.get(text) as Statement<T> | undefined;

		if (known) return known;

		const statement = adapter.query<T>(text);

		compiled.set(text, statement);

		return statement;
	};

	const sql = <T>(text: string, values: SqlValue[] = []): Sql<T> => ({
		all: () => compile<T>(text).all(...values),
		run: () => {
			compile<T>(text).run(...values);
		},
	});

	const byId = (id: string) =>
		sql<EntityRow>("SELECT * FROM entity WHERE id = ? LIMIT 1", [id]);

	const byName = (name: string) =>
		sql<EntityRow>("SELECT * FROM entity WHERE name = ? LIMIT 1", [name]);

	const insertEntity = (row: EntityRow): void => {
		sql(`
			INSERT OR REPLACE INTO entity (
				id, type, name, definition,
				relation_type_id, arguments_hash, signature, public_key
			)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`, [
			row.id,
			row.type,
			row.name ?? null,
			row.definition ?? null,
			row.relation_type_id ?? null,
			row.arguments_hash ?? null,
			row.signature ?? null,
			row.public_key ?? null,
		]).run();
	};

	const insertArgument = (row: RelationArgumentRow): void => {
		sql(`
			INSERT OR REPLACE INTO relation_argument (
				relation_id, entity_id, "index"
			)
			VALUES (?, ?, ?)
		`, [row.relation_id, row.entity_id, row.index]).run();
	};

	return {
		getEntity: ({ target }) => (isId(target) ? byId(target) : byName(target)),

		search: ({ query, limit, offset }) => {
			const match = `%${escapeLike(query)}%`;

			return sql<EntityRow>(`
				SELECT *
				FROM entity
				WHERE (
						name LIKE ? ESCAPE '\\'
						OR definition LIKE ? ESCAPE '\\'
					)
				ORDER BY name
				LIMIT ? OFFSET ?
			`, [match, match, limit, offset]);
		},

		arguments: id => sql<EntityRow>(`
			SELECT entity.*
			FROM relation_argument
			JOIN entity
				ON entity.id = relation_argument.entity_id
			WHERE relation_argument.relation_id = ?
			ORDER BY relation_argument."index", relation_argument.entity_id
		`, [id]),

		relations: id => sql<EntityRow>(`
			SELECT DISTINCT relation.*
			FROM relation_argument
			JOIN entity AS relation
				ON relation.id = relation_argument.relation_id
			WHERE relation_argument.entity_id = ?
				AND relation.type = 2
			ORDER BY relation.id
		`, [id]),

		instances: id => sql<EntityRow>(`
			SELECT *
			FROM entity
			WHERE type = 2
				AND relation_type_id = ?
			ORDER BY id
		`, [id]),

		entities: id => sql<EntityRow>(`
			${related}
			SELECT * FROM entity WHERE id IN (SELECT id FROM related)
		`, [id]),

		edges: id => sql<RelationArgumentRow>(`
			${related}
			SELECT relation_id, entity_id, "index"
			FROM relation_argument
			WHERE relation_id IN (SELECT id FROM related)
		`, [id]),

		write(patch) {
			for (const row of patch.entities) insertEntity(row);

			for (const row of patch.arguments) insertArgument(row);
		},

		cache: {
			read: key =>
				sql<{ cached_at: number }>(
					"SELECT cached_at FROM cache WHERE query = ? LIMIT 1",
					[key],
				).all()[0] ?? null,

			write: (key, at, patch) => sql(`
				INSERT INTO cache (query, cached_at, results)
				VALUES (?, ?, ?)
				ON CONFLICT(query) DO UPDATE SET
					cached_at = excluded.cached_at,
					results = excluded.results
			`, [key, at, JSON.stringify(patch)]).run(),
		},
	};
}
