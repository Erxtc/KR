import { z } from "zod";

const uuid = z.uuidv7();

const pagination = z.object({
	limit: z.coerce.number().int().min(1).max(100).default(50),
	offset: z.coerce.number().int().min(0).max(100000).default(0),
});

export function createValidation() {
	return {
		entity: {
			id: z.object({
				id: uuid,
			}),

			search: z.object({
				query: z.string().trim().min(1).max(255),
				limit: z.coerce.number().int().min(1).max(100).default(20),
				offset: z.coerce.number().int().min(0).max(100000).default(0),
			}).strict(),

			relations: pagination,
			instances: pagination,
		},
	};
}