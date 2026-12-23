import { say } from "../../shared/db";
import type { Written } from "../../shared/db";
import { ROLES } from "../../shared/db/structure";
import { db } from "../db/db";

const STD: Written = { head: { name: "std" }, args: [{ name: "name" }] };

function shape(name: string, roles: string[]): Written {
	if (roles.length === 0) return { name };

	return { head: { name }, args: roles.map(role => ({ name: role })) };
}

const made: string[] = [];
let said = 0;

for (const [name, roles] of Object.entries(ROLES)) {
	const out = await say(db, { head: STD, args: [shape(name, roles)] });

	made.push(...out.made);
	said += 1;
}

console.log(`${said} heads said, ${made.length} new names: ${made.join(", ") || "none"}`);
