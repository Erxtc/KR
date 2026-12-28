import { WAD, exp, ln } from "./wad";

/**
 * The market's pricing, off the chain.
 *
 * A front end has to answer "what would this cost" and "what does it think the
 * chance is" while somebody drags a slider, which is a hundred answers a
 * second and no round trips. So the pricing lives here as well, and the whole
 * of the risk in that is the copy drifting from the original — which is what
 * `vectors.txt` is for: the contract writes down what it said, and these
 * functions have to say the same to the wei.
 *
 * Every line below is the same arithmetic in the same order on the same
 * integers. Where it looks like it could be written more neatly, it could,
 * and it would stop matching.
 */

export const TAIL = 4n;

export interface Market {
	/** How many knots the axis is read at. */
	readonly knots: number;

	/** Where the knots begin and how far apart they are. */
	readonly lo: bigint;
	readonly step: bigint;

	/** Cash per nat. */
	readonly depth: bigint;

	/** What is owed at each knot: the tilt. */
	readonly owed: bigint[];

	/** The integral of the tilt, as the contract keeps it. */
	readonly whole: bigint;
}

/** `E = e^(q/b)`, never stored because it is never anything else. */
export function weigh(of: Market, tilt: bigint): bigint {
	return exp((tilt * WAD) / of.depth);
}

/**
 * The logarithmic mean of two weights, taken from the two tilts that made them.
 *
 * No logarithm in it: `ln(E₁/E₀)` is `(q₁ − q₀)/b` exactly, by subtraction.
 */
export function mean(of: Market, qa: bigint, ea: bigint, qb: bigint, eb: bigint): bigint {
	if (qa === qb) return ea;

	const [low, high] = qa < qb ? [ea, eb] : [eb, ea];
	const apart = ((qa < qb ? qb - qa : qa - qb) * WAD) / of.depth;

	if (apart === 0n) return (ea + eb) / 2n;

	return ((high - low) * WAD) / apart;
}

/** The integral across a stretch, walked once, each knot exponentiated once. */
export function massOf(of: Market, tilt: bigint[], first: number, last: number): bigint {
	let here = weigh(of, tilt[0]!);
	let total = 0n;

	if (first === 0) total += TAIL * here;

	for (let i = 0; i + 1 < tilt.length; i++) {
		const next = weigh(of, tilt[i + 1]!);

		total += mean(of, tilt[i]!, here, tilt[i + 1]!, next);
		here = next;
	}

	if (last === of.knots - 1) total += TAIL * here;

	return total;
}

/** The knots a run has any say in: one cell beyond either end. */
export function reach(of: Market, from: number, to: number): [number, number] {
	return [from === 0 ? 0 : from - 1, to >= of.knots - 1 ? of.knots - 1 : to + 1];
}

/** What a trade would cost, without sending one. */
export function quote(of: Market, from: number, part: bigint[], size: bigint): bigint {
	if (part.length === 0 || size === 0n) throw new Error("quote: nothing to price");
	if (from + part.length > of.knots) throw new Error("quote: off the end of the axis");

	const [first, last] = reach(of, from, from + part.length - 1);
	const tilt = of.owed.slice(first, last + 1);
	const before = massOf(of, tilt, first, last);

	for (let k = 0; k < part.length; k++) {
		if (part[k]! <= 0n || part[k]! > WAD) throw new Error("quote: a weight is not a weight");

		tilt[from - first + k] += (size * part[k]!) / WAD;
	}

	const after = of.whole - before + massOf(of, tilt, first, last);

	return (of.depth * ln((after * WAD) / of.whole)) / WAD;
}

/**
 * The market a trade would leave behind.
 *
 * The same state change the contract makes, so a front end can show what a
 * belief would look like after it was said, and can hunt for the size that
 * says a particular thing, without asking anybody.
 */
export function after(of: Market, from: number, part: bigint[], size: bigint): Market {
	const [first, last] = reach(of, from, from + part.length - 1);
	const tilt = of.owed.slice(first, last + 1);
	const before = massOf(of, tilt, first, last);
	const owed = [...of.owed];

	for (let k = 0; k < part.length; k++) {
		const pays = (size * part[k]!) / WAD;

		tilt[from - first + k] += pays;
		owed[from + k] += pays;
	}

	return { ...of, owed, whole: of.whole - before + massOf(of, tilt, first, last) };
}

/** What the market thinks the chance is of landing in a stretch. */
export function chance(of: Market, first: number, last: number): bigint {
	if (first > last || last >= of.knots) throw new Error("chance: not a stretch of the axis");
	if (first === 0 && last === of.knots - 1) return WAD;

	return (massOf(of, of.owed.slice(first, last + 1), first, last) * WAD) / of.whole;
}

/** Which cell a number falls in, and how far across it. */
export function at(of: Market, value: bigint): { knot: number; part: bigint } {
	const top = of.lo + BigInt(of.knots - 1) * of.step;

	if (value <= of.lo) return { knot: 0, part: 0n };
	if (value >= top) return { knot: of.knots - 1, part: 0n };

	const along = value - of.lo;

	return { knot: Number(along / of.step), part: ((along % of.step) * WAD) / of.step };
}

/** The number a knot stands for. */
export function valueAt(of: Market, knot: number): bigint {
	return of.lo + BigInt(knot) * of.step;
}

/** What a curve kept at the knots says at an arbitrary number. */
export function reading(of: Market, kept: bigint[], value: bigint): bigint {
	const { knot, part } = at(of, value);

	if (knot === of.knots - 1) return kept[of.knots - 1]!;

	const a = kept[knot]!;
	const b = kept[knot + 1]!;

	return b >= a ? a + ((b - a) * part) / WAD : a - ((a - b) * part) / WAD;
}
