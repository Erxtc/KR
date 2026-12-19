import { api } from "../api";
import { createDatabase } from "../../shared/db";
import type { Api } from "../../shared/db";
import { createBrowserDatabase } from "./sqlite";

const call: Api = {
	call: async (request) => {
		const response = await api.api.$post({ json: request });

		// Nothing found is an empty answer, so a bad status is a real fault —
		// and the server already says what went wrong.
		if (!response.ok) throw new Error(`${request.name}: ${await response.text()}`);

		return response.json();
	},
};

export async function createClientDatabase() {
	return createDatabase(await createBrowserDatabase(), {
		sync: true,
		api: call,
	});
}

export const db = await createClientDatabase();
