import type { Entity } from "./entity";
import type { Db } from "./index";
import type { Written } from "./key";

import { write } from "./key";

export function names(written: Written, into = new Set<string>()): Set<string> {
	if ("name" in written) into.add(written.name);
	else for (const part of [written.head, ...written.args]) names(part, into);

	return into;
}

export interface Said {
	entity: Entity;
	made: string[];
}

export async function say(db: Db, written: Written): Promise<Said> {
	const wanted = [...names(written)];
	const found = await db.entities(wanted);
	const known = new Map<string, Entity>();
	const made: string[] = [];

	for (const [at, name] of wanted.entries()) {
		const entity = found[at];

		known.set(name, entity ?? (await db.create(name)));

		if (!entity) made.push(name);
	}

	const state = async (part: Written): Promise<Entity> => {
		if ("name" in part) return known.get(part.name)!;

		if (part.args.length === 0) {
			throw new Error(`${write(part.head)}() needs an argument to say anything`);
		}

		const head = await state(part.head);
		const args: Entity[] = [];

		for (const argument of part.args) args.push(await state(argument));

		return db.statement(head, args);
	};

	return { entity: await state(written), made };
}
