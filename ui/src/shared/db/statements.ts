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
const hashPattern = /^[0-9a-f]{64}$/;

function isId(value: string): boolean {
	return idPattern.test(value);
}

/** A statement can be asked for by what it is, not only by id or name. */
function isHash(value: string): boolean {
	return hashPattern.test(value);
}

function escapeLike(value: string): string {
	return value
		.replaceAll("\\", "\\\\")
		.replaceAll("%", "\\%")
		.replaceAll("_", "\\_");
}

/**
 * What a call ships: one hop outwards, and everything downwards.
 *
 * Outwards is the neighbourhood — the statements that mention this entity and
 * the ones it is the relation type of. Downwards is the closure: a statement is
 * only readable together with its arguments, and their arguments, so the whole
 * tree comes along. The argument graph is acyclic, so this terminates.
 */
const related = `
	WITH RECURSIVE
	one(id) AS (SELECT ?),
	seed(id) AS (
		SELECT id FROM one
		UNION
		SELECT relation_argument.relation_id
		FROM relation_argument, one
		WHERE relation_argument.entity_id = one.id
		UNION
		SELECT entity.id FROM entity, one WHERE entity.relation_type_id = one.id
	),
	related(id) AS (
		SELECT id FROM seed
		UNION
		SELECT relation_argument.entity_id
		FROM relation_argument
		JOIN related ON relation_argument.relation_id = related.id
		UNION
		SELECT entity.relation_type_id
		FROM entity
		JOIN related ON entity.id = related.id
		WHERE entity.relation_type_id IS NOT NULL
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
		id TEXT PRIMARY KEY,
		relation_id TEXT NOT NULL,
		entity_id TEXT NOT NULL,
		"index" REAL NOT NULL,
		UNIQUE (relation_id, entity_id)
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

	const byHash = (hash: string) =>
		sql<EntityRow>("SELECT * FROM entity WHERE arguments_hash = ? LIMIT 1", [hash]);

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
				id, relation_id, entity_id, "index"
			)
			VALUES (?, ?, ?, ?)
		`, [row.id, row.relation_id, row.entity_id, row.index]).run();
	};

	return {
		getEntity: ({ target }) =>
			isId(target) ? byId(target) : isHash(target) ? byHash(target) : byName(target),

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
			SELECT id, relation_id, entity_id, "index"
			FROM relation_argument
			WHERE relation_id IN (SELECT id FROM related)
		`, [id]),

		byHash,

		/**
		 * Exploring: everything that says something about all of these.
		 *
		 * There is one walk, and it goes upwards from a thing to the
		 * statements standing over it — along both edges, because both are
		 * ways of being mentioned:
		 *
		 *   - as an argument: `Sweden` is inside `region(Sweden)`
		 *   - as the relation type: `name` is what `name(population)` is
		 *
		 * So `function` reaches every function, `population` reaches
		 * `name(population)` and everything above it, and asking for several
		 * at once is the intersection: statements that answer to all of them.
		 */
		findStatements: ({ mentions }) => {
			const above = (mention: string): Set<string> => new Set<string>(
				sql<{ id: string }>(`
					WITH RECURSIVE above(id) AS (
						SELECT ?
						UNION
						SELECT relation_argument.relation_id
						FROM relation_argument
						JOIN above ON relation_argument.entity_id = above.id
						UNION
						SELECT entity.id
						FROM entity
						JOIN above ON entity.relation_type_id = above.id
					)
					SELECT id FROM above WHERE id != ?
				`, [mention, mention]).all().map(row => row.id),
			);

			return {
				run: () => { },

				all: () => {
					let found: Set<string> | null = null;

					for (const mention of mentions) {
						const reached = above(mention);

						if (found === null) {
							found = reached;
							continue;
						}

						// Answering to one more thing can only narrow it.
						for (const id of found) {
							if (!reached.has(id)) found.delete(id);
						}
					}

					const matches = found === null ? [] : [...found];

					if (matches.length === 0) return [];

					// One placeholder per match: the shape stays fixed.
					return sql<EntityRow>(`
						SELECT * FROM entity
						WHERE type = 2 AND id IN (${matches.map(() => "?").join(", ")})
						ORDER BY id
					`, matches).all();
				},
			};
		},

		write(patch) {
			for (const row of patch.entities) insertEntity(row);

			for (const row of patch.arguments) insertArgument(row);
		},

		createEntity: ({ id, name }) =>
			sql<EntityRow>(
				`INSERT OR IGNORE INTO entity (id, type, name, definition) VALUES (?, 0, ?, ?)`,
				[id, name, name],
			),

		/**
		 * State a statement: this relation type over these arguments, in this
		 * reading order. The hash says which statement it is, so stating one
		 * that already exists changes nothing — whoever says it.
		 */
		createStatement: ({ id, relationType, hash, arguments: args }) => ({
			all: () => [],

			run: () => {
				if (sql<EntityRow>(
					"SELECT id FROM entity WHERE arguments_hash = ? LIMIT 1",
					[hash],
				).all().length > 0) return;

				sql(`
					INSERT INTO entity (id, type, relation_type_id, arguments_hash)
					VALUES (?, 2, ?, ?)
				`, [id, relationType, hash]).run();

				args.forEach((argument, index) => {
					sql(`
						INSERT INTO relation_argument (
							id, relation_id, entity_id, "index"
						)
						VALUES (?, ?, ?, ?)
					`, [argument.id, id, argument.entity, index]).run();
				});
			},
		}),

		/**
		 * Remove an entity, and every argument row it takes part in — both the
		 * ones it holds and the ones holding it. Statements that mentioned it
		 * stay, one argument shorter.
		 */
		deleteEntity: ({ target }) => ({
			all: () => [],

			run: () => {
				sql(
					`DELETE FROM relation_argument WHERE relation_id = ? OR entity_id = ?`,
					[target, target],
				).run();

				sql(`DELETE FROM entity WHERE id = ?`, [target]).run();
			},
		}),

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

			/** After a write, every cached answer is suspect. */
			clear: () => sql(`DELETE FROM cache`).run(),
		},
	};
}
