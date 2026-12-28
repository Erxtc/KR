import { WAD } from "./wad";
import { at, type Market } from "./market";

/**
 * The shapes, which is all of the thing the chain never learns.
 *
 * A trade is a run of knots and a weight at each. Whether that run was a bell,
 * a step, a band or a straight line is a question about what somebody meant,
 * and meaning does not belong in storage. So it lives here, and this is the
 * whole of the difference between "buy twelve knots of weights" and "I think
 * it is about eleven hundred, give or take twenty".
 *
 * Every shape comes out the same way: a first knot and the weights from there,
 * with the peak at one and nothing anywhere outside. Nothing here knows how to
 * price anything.
 */
export interface Shape {
	readonly from: number;
	readonly part: bigint[];
}

/** Weights are a fraction of the size, so the tallest of them is the whole of it. */
function peaked(from: number, raw: bigint[]): Shape {
	const top = raw.reduce((most, one) => (one > most ? one : most), 0n);

	if (top <= 0n) throw new Error("a shape with no weight in it is not a shape");

	// Scaled so the peak is exactly one, and anything that rounds to nothing is
	// dropped from the ends rather than sent as a zero the market will refuse.
	const part = raw.map(one => (one * WAD) / top);

	let head = 0;
	let tail = part.length;

	while (head < tail && part[head] === 0n) head++;
	while (tail > head && part[tail - 1] === 0n) tail--;

	const kept = part.slice(head, tail);

	if (kept.some(one => one === 0n)) throw new Error("a shape may not have a hole in it");

	return { from: from + head, part: kept };
}

/** How far a shape may reach before it is off the end of the axis. */
function fits(of: Market, shape: Shape): Shape {
	const from = Math.max(0, shape.from);
	const cut = from - shape.from;
	const room = of.knots - from;
	const part = shape.part.slice(cut, cut + room);

	if (part.length === 0) throw new Error("a shape entirely off the axis");

	return { from, part };
}

/**
 * A bell about a knot: the gaussian everybody means when they say gaussian.
 *
 * `spread` is in knots, and the tails are cut where they stop being worth a
 * thousandth of the peak, because a weight too small to price is a knot of
 * storage paid for nothing.
 */
export function gaussian(of: Market, centre: number, spread: number): Shape {
	if (spread <= 0) throw new Error("a bell with no width is a spike; ask for a spike");

	const reach = Math.max(1, Math.ceil(spread * 3.8));
	const raw: bigint[] = [];

	for (let k = -reach; k <= reach; k++) {
		const weight = Math.exp(-0.5 * (k / spread) ** 2);

		raw.push(BigInt(Math.round(weight * 1e18)));
	}

	return fits(of, peaked(centre - reach, raw));
}

/**
 * A bell that leans: a different width either side of the peak.
 *
 * The honest way to say "about eleven hundred, but if I am wrong it is more
 * likely to be higher than lower".
 */
export function skewed(of: Market, centre: number, below: number, above: number): Shape {
	if (below <= 0 || above <= 0) throw new Error("both sides of a lean need a width");

	const left = Math.max(1, Math.ceil(below * 3.8));
	const right = Math.max(1, Math.ceil(above * 3.8));
	const raw: bigint[] = [];

	for (let k = -left; k <= right; k++) {
		const spread = k < 0 ? below : above;
		const weight = Math.exp(-0.5 * (k / spread) ** 2);

		raw.push(BigInt(Math.round(weight * 1e18)));
	}

	return fits(of, peaked(centre - left, raw));
}

/** A straight-sided hill: the tent, which is what the market stores anyway. */
export function tent(of: Market, centre: number, below: number, above: number): Shape {
	const raw: bigint[] = [];

	for (let k = -below; k <= above; k++) {
		const span = k < 0 ? below : above;

		raw.push((WAD * BigInt(span + 1 - Math.abs(k))) / BigInt(span + 1));
	}

	return fits(of, peaked(centre - below, raw));
}

/**
 * One inside a stretch and nothing outside: the yes/no of this market.
 *
 * Its payoff is one if the answer lands inside, so its price is the chance of
 * that, and buying it is buying YES on "will it be in here".
 */
export function band(of: Market, first: number, last: number): Shape {
	if (first > last) throw new Error("a band with its ends the wrong way round");

	return fits(of, { from: first, part: Array.from({ length: last - first + 1 }, () => WAD) });
}

/** Everything above a number, which is YES on "will it be over this". */
export function above(of: Market, knot: number): Shape {
	return band(of, knot, of.knots - 1);
}

/** Everything below, which is the other side of the same question. */
export function below(of: Market, knot: number): Shape {
	return band(of, 0, knot);
}

/**
 * Nothing at the bottom of the axis, everything at the top, straight between.
 *
 * Its worth at the answer is the answer itself on a nought-to-one scale, so one
 * of these is one unit of "the number", and its price is the market's mean.
 */
export function ramp(of: Market): Shape {
	const part: bigint[] = [];

	for (let k = 1; k < of.knots; k++) part.push((WAD * BigInt(k)) / BigInt(of.knots - 1));

	return { from: 1, part };
}

/** The narrowest thing there is: all of the size at one knot. */
export function spike(of: Market, knot: number): Shape {
	return fits(of, { from: knot, part: [WAD] });
}

/** The knot a number lands nearest, for turning a person's units into knots. */
export function knotOf(of: Market, value: bigint): number {
	const { knot, part } = at(of, value);

	return part >= WAD / 2n && knot < of.knots - 1 ? knot + 1 : knot;
}

/** What a shape would pay if the answer turned out to be this. */
export function worth(of: Market, shape: Shape, size: bigint, value: bigint): bigint {
	const kept: bigint[] = Array.from({ length: of.knots }, () => 0n);

	for (let k = 0; k < shape.part.length; k++) {
		kept[shape.from + k] = (size * shape.part[k]!) / WAD;
	}

	const { knot, part } = at(of, value);

	if (knot === of.knots - 1) return kept[of.knots - 1]!;

	const a = kept[knot]!;
	const b = kept[knot + 1]!;

	return b >= a ? a + ((b - a) * part) / WAD : a - ((a - b) * part) / WAD;
}
