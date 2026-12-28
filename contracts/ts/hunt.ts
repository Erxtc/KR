import { WAD } from "./wad";
import { after, chance, quote, type Market } from "./market";
import type { Shape } from "./shapes";

/**
 * Turning a belief into a size.
 *
 * The market takes a size and tells you the spend. A person arrives with
 * neither: they arrive with "eighty per cent" or "about eleven hundred", and
 * the size that says that has to be found. Cost rises with size and so does
 * the chance, which is all a hunt needs — it holds at one end, gives out at
 * the other, and the answer is where it gives out.
 *
 * It belongs here rather than in the contract because it is twenty passes of
 * the integral, which is nothing off the chain and unaffordable on it.
 */

const PASSES = 48;

/** How far a hunt will go before it admits the market will not get there. */
function ceiling(of: Market, shape: Shape, holds: (size: bigint) => boolean): bigint {
	let out = WAD;

	while (out < 2n ** 128n && holds(out)) out *= 2n;

	return out;
}

/** The largest size for which something is still true, by halving. */
function furthest(from: bigint, to: bigint, holds: (size: bigint) => boolean): bigint {
	let low = from;
	let high = to;

	for (let pass = 0; pass < PASSES; pass++) {
		const middle = (low + high) / 2n;

		if (middle === low || middle === high) break;

		if (holds(middle)) low = middle;
		else high = middle;
	}

	return low;
}

/**
 * The size of a band that moves the market's chance of it to `want`.
 *
 * Buying a band only ever raises the chance of the stretch it covers, so a
 * target below where the market already is cannot be reached by buying — it is
 * the other side of the question that has to be bought, and saying so is more
 * use than returning nothing.
 */
export function sizeForChance(
	of: Market,
	shape: Shape,
	first: number,
	last: number,
	want: bigint,
): { size: bigint; reached: bigint } {
	if (want <= 0n || want >= WAD) throw new Error("a chance is between nothing and one");

	const now = chance(of, first, last);

	if (want <= now) {
		throw new Error(
			`the market already says ${now}; to say less than that, buy the other side`,
		);
	}

	const short = (size: bigint) => chance(after(of, shape.from, shape.part, size), first, last) < want;
	const size = furthest(0n, ceiling(of, shape, short), short);

	return { size, reached: chance(after(of, shape.from, shape.part, size), first, last) };
}

/** The size of a shape that costs about this much to buy. */
export function sizeForSpend(of: Market, shape: Shape, spend: bigint): { size: bigint; paid: bigint } {
	if (spend <= 0n) throw new Error("nothing to spend");

	const under = (size: bigint) => quote(of, shape.from, shape.part, size) <= spend;
	const size = furthest(0n, ceiling(of, shape, under), under);

	return { size, paid: size === 0n ? 0n : quote(of, shape.from, shape.part, size) };
}
