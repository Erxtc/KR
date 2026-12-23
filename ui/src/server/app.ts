import { Hono } from "hono";
import { callRoute } from "./api/call";

const app = new Hono()
	.route("/api", callRoute);

export type AppType = typeof app;

export default app;
