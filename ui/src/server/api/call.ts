import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db/db";
import { call, type Call, type Patch } from "../../shared/db";

function answer(request: Call): Patch | null {
	switch (request.name) {
		case "getEntity": {
			const entity = db.findEntity(request.params.target);

			return entity ? db.patch(entity) : null;
		}

		case "search": {
			const { query, limit, offset } = request.params;

			return db.searchPatch(query, limit, offset);
		}

		case "createEntity": {
			db.apply(request);

			const entity = db.findEntity(request.params.id);

			return entity ? db.patch(entity) : null;
		}

		case "findStatements":
			return db.findPatch(request.params);

		case "createStatement": {
			db.apply(request);

			const entity = db.byHash(request.params.hash);

			return entity ? db.patch(entity) : null;
		}

		case "deleteEntity": {
			db.apply(request);

			return { entities: [], arguments: [] };
		}
	}
}

export const callRoute = new Hono()
	.post("/", async (c) => {
		try {
			const body = call.safeParse(await c.req.json());

			if (!body.success) return c.json({ error: z.prettifyError(body.error) }, 400);

			const patch = answer(body.data);

			return patch ? c.json(patch) : c.json({ error: "Not found" }, 404);
		} catch (error) {
			return c.json({ error: (error as Error).message }, 400);
		}
	});
