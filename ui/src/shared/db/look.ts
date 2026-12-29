import type { Db } from "./index";
import type { Entity } from "./entity";

/**
 * What a line of words is asking for.
 *
 * One word is a name to look under, and looking under a name reaches the
 * statements of that name too — `real_gdp` finds `real_gdp` and every
 * statement headed by it.
 *
 * More than one word is more than one thing a statement has to answer to, and
 * answering to one more thing can only narrow it: `real_gdp sweden` is
 * whatever mentions both, however deep either sits inside it. A word nothing
 * answers to narrows it to nothing, which is the honest answer to a typo.
 *
 * So there is nothing else to ask with: the markets about Sweden's real GDP
 * are `real_gdp sweden predict`, because a market is a statement that answers
 * to `predict` as well.
 */
export async function look(db: Db, text: string, limit = 20): Promise<Entity[]> {
	const words = text.trim().split(/\s+/).filter(word => word !== "");

	if (words.length === 0) return [];
	if (words.length === 1) return db.search(words[0]!, limit);

	const found = await db.entities(words);

	if (found.some(one => one === null)) return [];

	return (await db.find(found as Entity[])).slice(0, limit);
}
