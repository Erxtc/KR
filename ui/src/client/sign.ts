import type { Db, Entity } from "../shared/db";
import type { Written } from "../shared/db";

import { say } from "../shared/db";
import { account, sign } from "./account";

/** `said(key, statement, signature)` — the kind, which is itself a statement. */
const SAID: Written = {
	head: { name: "said" },
	args: [{ name: "key" }, { name: "statement" }, { name: "signature" }],
};

/** The entity with this name, made here and now if there is none. */
async function named(db: Db, name: string): Promise<Entity> {
	const [found] = await db.entities([name]);

	return found ?? (await db.create(name));
}

/**
 * Who said it.
 *
 * Nothing is written onto the statement itself: a statement is what it says,
 * and it says the same thing whoever says it. So saying it is a statement in
 * its own right — a key, the statement, and that key's signature over what
 * the statement is written as.
 *
 * Nobody connected is not a failure. It only means nobody is claiming it.
 */
export async function saidBy(db: Db, statement: Entity): Promise<Entity | null> {
	const here = account();

	if (here === null) return null;

	const signature = await sign(statement.form);

	const [kind, key, over] = await Promise.all([
		say(db, SAID),
		named(db, here.key),
		named(db, signature),
	]);

	return db.statement(kind.entity, [key, statement, over]);
}
