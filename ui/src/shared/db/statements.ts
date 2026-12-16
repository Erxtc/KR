import type { Kind, Statements } from "./query";
import { Type } from "./types";
import type {
	DatabaseAdapter,
	EntityRow,
	RelationArgumentRow,
	Sql,
	SqlValue,
	Statement,
} from "./types";

/**
 * An optional kind of thing to answer with. Two halves of the same filter: the
 * clause, which stays out of the sql text when nothing was asked for, so the
 * statement keeps one fixed shape per question, and the value to bind.
 */
function only(type: Kind | undefined): string {
	return type === undefined ? "" : "AND type = ?";
}

function kind(type: Kind | undefined): number[] {
	return type === undefined ? [] : [Type[type]];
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
		hash TEXT,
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

	/* Type alone is three values and worth little; type with name is how a
	   filtered list is actually read, so the index carries both. */
	CREATE INDEX IF NOT EXISTS entity_type_name ON entity (type, name);
	CREATE INDEX IF NOT EXISTS entity_name ON entity (name);
	CREATE UNIQUE INDEX IF NOT EXISTS entity_hash ON entity (hash);
	CREATE INDEX IF NOT EXISTS entity_relation_type ON entity (relation_type_id);

	/* Reading a statement walks one relation's arguments in order, so the
	   order belongs in the index: otherwise every table render sorts. */
	CREATE INDEX IF NOT EXISTS relation_argument_relation ON relation_argument (relation_id, "index");
	CREATE INDEX IF NOT EXISTS relation_argument_entity ON relation_argument (entity_id, relation_id);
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

	const byHash = (hash: string) =>
		sql<EntityRow>("SELECT * FROM entity WHERE hash = ? LIMIT 1", [hash]);

	const insertEntity = (row: EntityRow): void => {
		sql(`
			INSERT OR REPLACE INTO entity (
				id, type, name, definition,
				relation_type_id, hash, signature, public_key
			)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`, [
			row.id,
			row.type,
			row.name ?? null,
			row.definition ?? null,
			row.relation_type_id ?? null,
			row.hash ?? null,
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
		/**
		 * Whatever answers to any of these. There is no need to say which
		 * kind of name each one is: an id, a name and a hash cannot collide,
		 * so all three columns are simply asked at once.
		 */
		getEntities: ({ targets, type }) => {
			const places = targets.map(() => "?").join(", ");

			return sql<EntityRow>(`
				SELECT * FROM entity
				WHERE (
						id IN (${places})
						OR name IN (${places})
						OR hash IN (${places})
					)
					${only(type)}
			`, [...targets, ...targets, ...targets, ...kind(type)]);
		},

		/**
		 * By the name a thing shows. A str has one of its own; a statement
		 * has none and shows its relation type's, so matching a name reaches
		 * the statements of that name too — `function` finds `function` and
		 * every function. The optional type then says which of them to keep.
		 */
		search: ({ query, limit, offset, type }) => {
			const match = `%${escapeLike(query)}%`;

			return sql<EntityRow>(`
				WITH RECURSIVE named(id) AS (
					SELECT id FROM entity
					WHERE name LIKE ? ESCAPE '\\'
						OR definition LIKE ? ESCAPE '\\'
					UNION
					SELECT entity.id
					FROM entity
					JOIN named ON entity.relation_type_id = named.id
				)
				SELECT entity.*
				FROM entity
				JOIN named ON named.id = entity.id
				WHERE 1 = 1 ${only(type)}
				ORDER BY entity.name IS NULL, entity.name
				LIMIT ? OFFSET ?
			`, [match, match, ...kind(type), limit, offset]);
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
					"SELECT id FROM entity WHERE hash = ? LIMIT 1",
					[hash],
				).all().length > 0) return;

				sql(`
					INSERT INTO entity (id, type, relation_type_id, hash)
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
