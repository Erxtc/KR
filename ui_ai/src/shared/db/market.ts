/**
 * A pool, as something said rather than something configured.
 *
 * Opening a market is not an administrative act with a form behind it. It is a
 * statement, like every other statement here:
 *
 *     pool(wins(team-a), range(0, 1), 2500)
 *     pool(gdp(france, 2030), range(0, 5000000000000), 10000)
 *     pool(change(cpi, 2026), real(0, 2), 2500)
 *
 * — what it is about, what its axis is, and how deep it is. All three belong to
 * its identity, because all three are denominated in: what has been bought is
 * bought on that axis, and the depth is the capital standing behind it. Two
 * providers who disagree about either are not editing one market, they are
 * opening two, and that is the honest reading of a disagreement about terms.
 *
 * Nothing else is stored. The belief is the sum of the trades, and a trade is
 * a thing a person does with their own money, not a property of the pool.
 */

import type { Axis } from "./axis";
import type { Entity } from "./entity";
import type { Db } from "./index";
import type { Written } from "./key";
import type { Pool } from "./pool";

import { everything, spanning } from "./axis";
import { bought, furthest, moments, pool, price } from "./pool";

const leaf = (name: string): Written => ({ name });

const call = (head: string, ...args: Written[]): Written => ({ head: leaf(head), args });

/** The number, written the way a name is written. */
const said = (value: number): Written => leaf(String(Number(value.toPrecision(15))));

export interface Market {
	/** The statement that is this pool. */
	readonly entity: Entity;

	/** What it is about. */
	readonly subject: Entity;

	readonly axis: Axis;
	readonly depth: number;
}

/** What opening this pool would say. */
export function declaration(subject: Written, axis: Axis, depth: number): Written {
	return call(
		"pool",
		subject,
		axis.kind === "range"
			? call("range", said(axis.from), said(axis.to))
			: call("real", said(axis.centre), said(axis.spread)),
		said(depth),
	);
}

/**
 * And what declaring them mutually exclusive would say.
 *
 * Any number of them: three teams in a final are one statement about the
 * three, not three statements about pairs. The pairs fall out of it.
 */
export function exclusion(...of: Written[]): Written {
	return call("exclusive", ...of);
}

/** The head a statement stands under, by name. */
function under(entity: Entity): string {
	return entity.relationType?.name ?? "";
}

/** The axis a statement describes, if it describes one. */
function axisOf(entity: Entity | null): Axis | null {
	if (entity === null || !entity.isRelation) return null;

	const from = Number(entity.argument(0)?.name);
	const to = Number(entity.argument(1)?.name);

	if (!Number.isFinite(from) || !Number.isFinite(to)) return null;

	if (under(entity) === "range") return spanning(from, to);
	if (under(entity) === "real") return everything(from, to);

	return null;
}

/** A pool statement read back as a pool. Anything else reads as nothing. */
export function read(entity: Entity): Market | null {
	if (!entity.isRelation || under(entity) !== "pool") return null;

	const subject = entity.argument(0);
	const axis = axisOf(entity.argument(1));
	const depth = Number(entity.argument(2)?.name);

	if (subject === null || axis === null || !(depth > 0)) return null;

	return { entity, subject, axis, depth };
}

/**
 * Every pool there is.
 *
 * Searching by the head reaches the statements under it, so one question
 * brings back every pool and everything each of them is made of.
 */
export async function markets(db: Db, limit = 200): Promise<Market[]> {
	const found = await db.search("pool", limit, 0, "statement");

	return found.map(read).filter((one): one is Market => one !== null);
}

/**
 * Which pools have been *said* to be mutually exclusive, as pairs.
 *
 * A provider can say it, and saying it is useful — it is how a trader finds
 * the other side of a question without hunting for it. It binds nobody: the
 * pools go on pricing their own questions, and a trader who disagrees that
 * they exclude each other simply does not buy the pair.
 */
export async function exclusions(db: Db, limit = 400): Promise<[Market, Market][]> {
	const found = await db.search("exclusive", limit, 0, "statement");
	const pairs: [Market, Market][] = [];

	for (const statement of found) {
		if (under(statement) !== "exclusive") continue;

		const alternatives = statement.arguments
			.map(read)
			.filter((one): one is Market => one !== null);

		// Saying three things are alternatives says it of each two of them.
		for (const [at, one] of alternatives.entries()) {
			for (const other of alternatives.slice(at + 1)) pairs.push([one, other]);
		}
	}

	return pairs;
}

/** The pools said to be exclusive with this one. */
export function against(market: Market, pairs: [Market, Market][]): Market[] {
	const found = new Map<string, Market>();

	for (const [one, other] of pairs) {
		if (one.entity.id === market.entity.id) found.set(other.entity.id, other);
		if (other.entity.id === market.entity.id) found.set(one.entity.id, one);
	}

	return [...found.values()];
}

/**
 * The pool itself, believing nothing in particular.
 *
 * A provider puts up depth and an axis; it does not put up an opinion. So it
 * opens flat — every part of the axis as likely as every other — and whoever
 * has an opinion pays to put it in. On a 0 to 1 axis that flat start is a
 * market at fifty per cent, which is where a question with no answer yet
 * belongs.
 */
export function book(market: Market): Pool {
	return pool(market.axis.from, market.axis.to, market.depth, () => 1);
}

/**
 * What somebody believes, when all they have said is where they think it sits.
 *
 * A person who says "seventy per cent" has not named a density, and the
 * market's prices are integrals against a density, so something has to supply
 * the rest of it. The least that can be added is nothing: of all the beliefs
 * averaging seventy per cent, take the one that says the least beyond that,
 * which is the flat prior leant on until its mean is where they put it.
 *
 * That belief is reached the way every belief here is reached — by buying a
 * lean on the pool's own prior. So a person's view is not a second kind of
 * object with a second set of rules. It is a pool: the pool this one would be
 * if they were the only one who had ever traded it. Which is why the two can
 * be compared at all, and why agreeing with the market comes out as exactly no
 * edge rather than as some small residue of the way the comparison was set up.
 */
export function view(market: Market, believed: number): Pool {
	const flat = book(market);
	const { from, to } = market.axis;
	const span = Math.max(1e-12, to - from);
	const want = Math.min(to, Math.max(from, believed));
	const lean = flat.at.map(x => (x - from) / span);

	// The mean climbs with the lean, so the lean that reaches a mean is found
	// the same way the pool finds anything else.
	const under = (size: number) => moments(bought(flat, lean, size).pool).mean < want;
	const far = 400 * market.depth;

	if (!under(-far)) return bought(flat, lean, -far).pool;
	if (under(far)) return bought(flat, lean, far).pool;

	return bought(flat, lean, furthest(under, -far, far)).pool;
}

/**
 * What one unit of a payoff is worth to somebody, given what they believe.
 *
 * The same integral the market takes, against their belief instead of its own.
 * Both sides of that comparison are now densities of the same family on the
 * same axis, so the difference between the two numbers is a disagreement and
 * nothing else — not a difference between a point and a spread.
 */
export function worth(market: Market, payoff: readonly number[], believed: number): number {
	return price(view(market, believed), payoff);
}
