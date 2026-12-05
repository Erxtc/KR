import { Hono } from "hono";
import { entitiesRoute } from "./api/entities";

const app = new Hono()
	.route("/api/entities", entitiesRoute);

export type AppType = typeof app;

export default app;