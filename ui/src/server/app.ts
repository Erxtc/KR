import { Hono } from "hono";
import { callRoute } from "./api/call";

const app = new Hono()
	.route("/api/call", callRoute);

export type AppType = typeof app;

export default app;
