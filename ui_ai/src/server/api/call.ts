import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db/db";
import { call, type Call, type Patch } from "../../shared/db";

function answer(request: Call): Patch | null {
	switch (request.name) {
		// Reading: whatever the question selects, with everything needed to
		// read it. Nothing found is an empty answer, not an error.
		case "getEntities":
		case "search":
		case "findStatements":
			return db.answer(request);

		// Saying a name twice says the same thing twice, so the second time
		// answers with whatever the first one made rather than refusing: the
		// name is the key, not the id whoever asked happened to propose.
		case "createEntity": {
			db.apply(request);

			const entity =
				db.findEntity(request.params.name) ?? db.findEntity(request.params.id);

			return entity ? db.patch(entity) : null;
		}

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

			return patch ? c.json(patch) : c.json({ error: "Not written" }, 500);
		} catch (error) {
			return c.json({ error: (error as Error).message }, 400);
		}
	});
