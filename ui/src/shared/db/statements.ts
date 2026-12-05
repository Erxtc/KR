import type {
  EntityRow,
  EdgeRow,
  RelationArgumentRow,
  DatabaseAdapter,
} from "./types";

export function createStatements(db: DatabaseAdapter) {
  const entity = {
    byId: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE id = ?
      LIMIT 1
    `),

    byIds: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE id IN (SELECT value FROM json_each(?))
    `),

    byName: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE name = ?
      LIMIT 1
    `),

    byValue: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE value = ?
      LIMIT 1
    `),

    byDefinition: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE definition = ?
      LIMIT 1
    `),

    byArgumentsHash: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE type = 2
        AND relation_type_id = ?
        AND arguments_hash = ?
      LIMIT 1
    `),

    insert: db.query(`
      INSERT INTO entity (
        id, type, relation_type_id, arguments_hash
      )
      VALUES (?, 2, ?, ?)
    `),
  };

  const argument = {
    insert: db.query(`
      INSERT INTO relation_argument (
        id, relation_id, entity_id, "index"
      )
      VALUES (?, ?, ?, ?)s
    `),

    byRelation: db.query<RelationArgumentRow>(`
      SELECT *
      FROM relation_argument
      WHERE relation_id = ?
      ORDER BY "index", id
    `),

    byRelations: db.query<EdgeRow>(`
      SELECT
        ra.relation_id,
        ra."index",
        e.*
      FROM relation_argument ra
      JOIN entity e ON e.id = ra.entity_id
      WHERE ra.relation_id IN (
        SELECT value FROM json_each(?)
      )
      ORDER BY ra.relation_id, ra."index", ra.id
    `),

    matchingArgument: db.query<EntityRow>(`
      SELECT e.*
      FROM relation_argument ra
      JOIN entity e ON e.id = ra.entity_id
      WHERE ra.relation_id = ?
        AND e.relation_type_id = ?
    `),
  };

  const relation = {
    containing: db.query<EntityRow>(`
      SELECT DISTINCT r.*
      FROM relation_argument ra
      JOIN entity r ON r.id = ra.relation_id
      WHERE ra.entity_id IN (
        SELECT value FROM json_each(?)
      )
        AND r.type = 2
      ORDER BY r.id
    `),

    instances: db.query<EntityRow>(`
      SELECT *
      FROM entity
      WHERE type = 2
        AND relation_type_id = ?
      ORDER BY id
    `),

    outputs: db.query<EntityRow>(`
      SELECT DISTINCT output.*
      FROM entity r
      JOIN relation_argument matching
        ON matching.relation_id = r.id
      JOIN relation_argument output_arg
        ON output_arg.relation_id = r.id
      JOIN entity output
        ON output.id = output_arg.entity_id
      WHERE r.relation_type_id = ?
        AND matching.entity_id IN (
          SELECT value FROM json_each(?)
        )
        AND output.relation_type_id IN (
          SELECT value FROM json_each(?)
        )
      ORDER BY output.id
    `),

    outputsGrouped: db.query<{
      input_id: string;
      entity_id: string;
    }>(`
      SELECT DISTINCT
        matching.entity_id AS input_id,
        output.id AS entity_id
      FROM entity r
      JOIN relation_argument matching
        ON matching.relation_id = r.id
      JOIN relation_argument output_arg
        ON output_arg.relation_id = r.id
      JOIN entity output
        ON output.id = output_arg.entity_id
      WHERE r.relation_type_id = ?
        AND matching.entity_id IN (
          SELECT value FROM json_each(?)
        )
        AND output.id NOT IN (
          SELECT value FROM json_each(?)
        )
      ORDER BY matching.entity_id, output.id
    `),
  };

  const cache = {
    init: db.query(`
      CREATE TABLE IF NOT EXISTS entity_cache (
        entity_id TEXT PRIMARY KEY REFERENCES entity(id) ON DELETE CASCADE,
      cached_at INTEGER NOT NULL
      );
  
      CREATE INDEX IF NOT EXISTS ix_entity_cache_cached_at
      ON entity_cache(cached_at);
  `),

    get: db.query<{ cached_at: number }>(`
        SELECT cached_at
        FROM entity_cache
        WHERE entity_id = ?
        LIMIT 1
    `),

    set: db.query(`
        INSERT INTO entity_cache (entity_id, cached_at)
        VALUES (?, ?)
        ON CONFLICT(entity_id)
        DO UPDATE SET cached_at = excluded.cached_at
    `),

    remove: db.query(`
        DELETE FROM entity_cache
        WHERE entity_id = ?
    `),
  };

  return {
    entity,
    argument,
    relation,
    cache,
  };
}