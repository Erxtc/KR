import { createStatements } from "../../shared/db/statements";
import { createBrowserDatabase } from "./sqlite";

export async function initializeClientDb() {
	const db = await createBrowserDatabase();

	const statements = createStatements(db);

	return {
		db,
		statements,
	};
}