import { api } from "../api";
import { EntityNotFoundError, createDatabase } from "../../shared/db";
import type { Api } from "../../shared/db";
import { createBrowserDatabase } from "./sqlite";

const call: Api = {
	call: async (request) => {
		const response = await api.api.index.$post({ json: request });

		if (!response.ok) {
			throw new EntityNotFoundError(
				request.name === "getEntity" ? request.params.target : request.name,
			);
		}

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
