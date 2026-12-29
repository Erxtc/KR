/*
 * The shape of a belief, as the market takes it.
 *
 * A market stands on a hundred and twenty-eight knots and asks for a run of
 * them with a weight each: `buy(from, part, size)` and `backCurve(from, part,
 * size)` are the same three things, so what a trader draws over a range and
 * what a provider is willing to stand behind over a range are one shape and
 * two buttons.
 */

export const KNOTS = 128;
export const WAD = 10n ** 18n;

/** Where a market's knots are: the first one, and how far apart they stand. */
export interface Axis {
	lo: number;
	step: number;
}

/** The axis that puts `from` on the first knot and `to` on the last. */
export function axis(from: number, to: number): Axis {
	return { lo: from, step: (to - from) / (KNOTS - 1) };
}

export function valueAt({ lo, step }: Axis, knot: number): number {
	return lo + knot * step;
}

/** The knot nearest a value, which is the one the market would answer at. */
export function knotAt({ lo, step }: Axis, value: number): number {
	return Math.min(KNOTS - 1, Math.max(0, Math.round((value - lo) / step)));
}

/**
 * A shape over the axis.
 *
 * Three knots say the whole of it: where it starts, where it is tallest, and
 * where it ends. A peak off the middle is a shape leaning that way, so there
 * is no skew to set — the peak is the skew. A tent with its peak at an end is
 * a straight line, so there is no line to choose either.
 */
export interface Shape {
	kind: "bell" | "tent" | "flat";
	from: number;
	peak: number;
	to: number;
}

/** Everything below a thousandth of the peak is tail, and tail is not bought. */
const TAIL = 0.001;

/** How tall the shape stands at a knot, as a fraction of its peak. */
function height(shape: Shape, knot: number): number {
	if (shape.kind === "flat") return 1;

	const side = knot < shape.peak ? shape.peak - shape.from : shape.to - shape.peak;
	const away = Math.abs(knot - shape.peak);

	// A side with nowhere to fall over falls at once: the shape stops there.
	if (side <= 0) return away === 0 ? 1 : 0;

	if (shape.kind === "tent") return Math.max(0, 1 - away / side);

	// Two knots of spread to each side, so the ends of a bell are its tails
	// and not a cliff.
	return Math.exp(-0.5 * (away / (side / 2)) ** 2);
}

/**
 * The run of weights a market is asked for, and the knot it starts at.
 *
 * Nothing in a run may weigh nothing — a knot that would be bought for free is
 * refused by the market — so the tails are cut off rather than rounded down,
 * and the shape is the run that is left.
 */
export function parts(shape: Shape): { from: number; part: bigint[] } {
	const first = Math.max(0, Math.min(shape.from, shape.peak));
	const last = Math.min(KNOTS - 1, Math.max(shape.to, shape.peak));

	const all: number[] = [];

	for (let knot = first; knot <= last; knot += 1) all.push(height(shape, knot));

	const tall = Math.max(...all);

	if (!(tall > 0)) return { from: first, part: [] };

	// The run is the stretch that carries weight, which is one stretch: a
	// shape falls away from its peak and does not come back.
	let opens = 0;
	let shuts = all.length - 1;

	while (opens < all.length && all[opens]! / tall < TAIL) opens += 1;
	while (shuts > opens && all[shuts]! / tall < TAIL) shuts -= 1;

	return {
		from: first + opens,
		part: all.slice(opens, shuts + 1).map(one => {
			const weight = BigInt(Math.round((one / tall) * Number(WAD)));

			return weight < 1n ? 1n : weight > WAD ? WAD : weight;
		}),
	};
}

/** What the shape pays if the answer lands on this knot, for a size of one. */
export function payoff(shape: Shape, knot: number): number {
	const { from, part } = parts(shape);
	const at = part[knot - from];

	return at === undefined ? 0 : Number(at) / Number(WAD);
}
