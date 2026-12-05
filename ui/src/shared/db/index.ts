import type { DatabaseAdapter } from "./types";

import { createStatements } from "./statements";
import { createEntityRepository } from "./entity";
import { createValidation } from "./validation";

export type DatabaseOptions = {
	validation?: boolean;
};

export function createDatabase(
	db: DatabaseAdapter,
	options: DatabaseOptions = {},
) {
	const statements = createStatements(db);

	statements.cache.init.run();

	const validation = options.validation === false
		? null
		: createValidation();

	const entity = createEntityRepository(statements, validation);

	return {
		db,
		statements,
		...entity,
	};
}