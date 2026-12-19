/**
 * What a number on a pool's axis means.
 *
 * The pool prices a density over a coordinate and nothing else: the prior is a
 * function of x, the tilt field is a function of x, a payoff is a function of
 * x, and the outcome never appears in any of it. So "any number at all" is not
 * a second engine. It is a reading of the same coordinate:
 *
 *     range  [a, b]    y = x                 a bounded quantity
 *     real   (c, s)    y = c + s·logit(x)    any quantity at all
 *
 * A bounded axis needs no translation — the pool simply lives in the units the
 * provider named, and `0 to 1` is then an outcome: the pool is the probability.
 * An open axis is the same pool on `(0, 1)` read through a logistic, which is
 * the one map that reaches every real number from a finite coordinate.
 *
 * The axis must be fixed for the life of the pool, since what has been bought
 * is denominated in it; that is why it is part of what the pool *is* rather
 * than something said about it afterwards.
 */

/** How close to the ends an open coordinate is allowed to go. */
const EDGE = 0.005;

export interface Axis {
	/** Whether the coordinate is the number, or stands for one. */
	readonly kind: "range" | "real";

	/** The stretch of the coordinate the pool is built over. */
	readonly from: number;
	readonly to: number;

	/** Where an open axis is centred, and how fast it spreads. */
	readonly centre: number;
	readonly spread: number;
}

/** An axis that is a stretch of numbers, read in its own units. */
export function spanning(from: number, to: number): Axis {
	const low = Math.min(from, to);
	const high = Math.max(from, to);
	const real = Number.isFinite(low) && Number.isFinite(high) && high > low;

	return {
		kind: "range",
		from: real ? low : 0,
		to: real ? high : 1,
		centre: 0,
		spread: 1,
	};
}

/**
 * An axis that is every number there is.
 *
 * `centre` is where it is pinned and `spread` is how many units a nat of
 * coordinate is worth, so the readable stretch is `centre ± s·logit(1 − ε)`:
 * about ±5.3 spreads. Widening it reaches further and thins the tails, which
 * is the whole trade, and it is the provider's to make.
 */
export function everything(centre: number, spread: number): Axis {
	return {
		kind: "real",
		from: EDGE,
		to: 1 - EDGE,
		centre: Number.isFinite(centre) ? centre : 0,
		spread: Number.isFinite(spread) && spread > 0 ? spread : 1,
	};
}

/** The number a coordinate stands for. */
export function outcome(axis: Axis, x: number): number {
	if (axis.kind === "range") return x;

	const held = Math.min(1 - 1e-12, Math.max(1e-12, x));

	return axis.centre + axis.spread * Math.log(held / (1 - held));
}

/** And the coordinate a number sits at, which is the way back. */
export function coordinate(axis: Axis, y: number): number {
	if (axis.kind === "range") return Math.min(axis.to, Math.max(axis.from, y));

	const at = 1 / (1 + Math.exp(-(y - axis.centre) / axis.spread));

	return Math.min(axis.to, Math.max(axis.from, at));
}

/** The furthest either way the axis can still say anything. */
export function reach(axis: Axis): { from: number; to: number } {
	return { from: outcome(axis, axis.from), to: outcome(axis, axis.to) };
}

/** Whether this axis is a probability, in which case it is read as one. */
export function chance(axis: Axis): boolean {
	return axis.kind === "range" && axis.from === 0 && axis.to === 1;
}

/** How a big number is said: the suffix, and what it stands for. */
const SIZES = [
	["T", 1e12],
	["B", 1e9],
	["M", 1e6],
] as const;

/** A number at the handful of digits anybody reads, and no more. */
export function figure(value: number): string {
	if (!Number.isFinite(value)) return value > 0 ? "∞" : "−∞";

	const size = Math.abs(value);

	// Nothing here measures a billionth of anything, so a number that small is
	// the arithmetic's rounding rather than a quantity, and it reads as zero.
	if (size < 1e-9) return "0";

	// Where the number can be said short and exactly, that is how it is said
	// — so a market's range reads the same here as in its own equation.
	const exact = short(value);

	if (exact !== null) return exact;

	for (const [suffix, each] of SIZES) {
		if (size >= each) return `${(value / each).toFixed(2)}${suffix}`;
	}

	// Grouping is for numbers too long to take in at a glance. Four digits are
	// not, and half of them are years: `2,020` is nobody's idea of one.
	if (size >= 1e4) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
	if (size >= 1e3) return String(Math.round(value));

	return String(Number(value.toPrecision(4)));
}

/** Whether some text is a number, which is a thing asked all over the place. */
export function numeric(text: string): boolean {
	return text !== "" && !Number.isNaN(Number(text));
}

/**
 * A figure read back out of what was written.
 *
 * Whatever writes a number short has to be able to read it again, or the
 * shortest way to say something would be a one-way door: a key that writes
 * `1.4B` is a key a reader can type over.
 */
export function amount(text: string): number | undefined {
	const said = /^\s*(-?[\d.,]+)\s*([kmbt]?)\s*$/i.exec(text);

	if (said === null) return undefined;

	const size = Number(said[1]!.replaceAll(",", ""));

	if (!Number.isFinite(size)) return undefined;

	return size * ({ k: 1e3, m: 1e6, b: 1e9, t: 1e12 }[said[2]!.toLowerCase()] ?? 1);
}

/**
 * The shortest way of writing a number that is still the same number, or
 * nothing where there is no such way.
 *
 * `5000000000000` and `5T` are one number, and in an equation the second is
 * the one anybody reads. It only answers where the short form reads back
 * exactly — `1234567` has none — so nothing is ever shown rounded as though it
 * were exact. Millions and up, since `2020` is a year and `2.02k` is nobody's
 * idea of one.
 */
export function short(value: number): string | null {
	if (!Number.isFinite(value) || Math.abs(value) < 1e6) return null;

	for (const [suffix, size] of SIZES) {
		if (Math.abs(value) < size) continue;

		const text = `${Number((value / size).toPrecision(4))}${suffix}`;

		return amount(text) === value ? text : null;
	}

	return null;
}

/**
 * The year alone, where a moment is a day. A yearly series is read by year;
 * the day it was counted on is still there, under the column.
 */
export function tick(text: string): string {
	const year = /^(-?\d{4})-\d{2}-\d{2}$/.exec(text);

	return year === null ? text : year[1]!;
}

/** How a coordinate is written where it is written out. */
export function reads(axis: Axis, x: number): string {
	if (chance(axis)) {
		const per = Math.min(100, Math.max(0, x * 100));

		return `${Number(per.toFixed(per >= 99.5 || per <= 0.5 ? 2 : 1))}%`;
	}

	return figure(outcome(axis, x));
}

/** Where the axis is labelled: evenly along the coordinate, since that is it. */
export function marks(axis: Axis, count = 7): { x: number; label: string }[] {
	const step = (axis.to - axis.from) / Math.max(1, count - 1);

	return Array.from({ length: count }, (_, index) => {
		const x = axis.from + index * step;

		return { x, label: reads(axis, x) };
	});
}
