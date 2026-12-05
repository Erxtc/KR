import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";

import { entityRepository } from "../entity";

export const entitiesRoute = new Hono()
	.post(
		"/search",
		zValidator("json", entitySearchSchema),
		(c) => {
			const input = c.req.valid("json");

			return c.json({
				entities: entityRepository.searchStr(
					input.query,
					input.limit,
					input.offset,
				),
			});
		},
	)

	.get(
		"/:id",
		zValidator("param", entityIdSchema),
		(c) => {
			const { id } = c.req.valid("param");
			const entity = entityRepository.getById(id);

			if (!entity) {
				return c.json({ error: "Entity not found" }, 404);
			}

			return c.json({ entity });
		},
	)

	.get(
		"/:id/relations",
		zValidator("param", entityIdSchema),
		zValidator("query", entityRelationsSchema),
		(c) => {
			const { id } = c.req.valid("param");
			const { limit, offset } = c.req.valid("query");

			if (!entityRepository.getById(id)) {
				return c.json({ error: "Entity not found" }, 404);
			}

			return c.json({
				instances: entityRepository.getRelations(id, limit, offset),
			});
		},
	)

	.get(
		"/:id/instances",
		zValidator("param", entityIdSchema),
		zValidator("query", entityInstancesSchema),
		(c) => {
			const { id } = c.req.valid("param");
			const { limit, offset } = c.req.valid("query");

			if (!entityRepository.getById(id)) {
				return c.json({ error: "Entity not found" }, 404);
			}

			return c.json({
				instances: entityRepository.getInstances(id, limit, offset),
			});
		},
	);