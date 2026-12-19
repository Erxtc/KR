import type { Of } from "./shape";

import { numeric } from "./axis";
import { paths, valueOf } from "./shape";
import { KIND } from "./structure";

/**
 * A function, laid out as a table of what it equals.
 *
 * A function of two things said one value at a time is a long list of
 * statements; the same list with one of the two running across the top is a
 * table, and a table is something you can read. Nothing here is a new kind of
 * fact — it is the same statements, stood up.
 *
 * And once a row is a row of one function over one axis, it is a distribution
 * waiting to be normalised: divide by the row's total and the level is gone,
 * leaving the shape, which is the part worth knowing and the part worth
 * trading.
 */

/** Numbers as numbers, everything else as text. */
export function compare(left: string, right: string): number {
	if (numeric(left) && numeric(right)) return Number(left) - Number(right);

	return left < right ? -1 : left > right ? 1 : 0;
}

/** Paths are joined on something no name can hold. */
const SEPARATOR = "\u0000";

export const pathKey = (path: string[]) => path.join(SEPARATOR);

/** Every property any of these has, each one once, in the order they came. */
export function properties(of: Of[]): string[][] {
	const seen = new Map<string, string[]>();

	for (const one of of) {
		for (const path of paths(one.shape)) seen.set(pathKey(path), path);
	}

	return [...seen.values()].filter(path =>
		of.some(one => valueOf(one.entity, path) !== null),
	);
}

/** What a property takes for its values, each one once. */
export function spoken(of: Of[], path: string[]): string[] {
	const seen = new Set<string>();

	for (const one of of) {
		const value = valueOf(one.entity, path);

		if (value !== null) seen.add(value);
	}

	return [...seen].sort(compare);
}

/** Which property goes where. */
export interface Axes {
	/** The properties saying which row this is. */
	down: string[][];

	/** The property running across the columns. */
	across: string[];

	/** The property holding what it comes to. */
	value: string[];
}

/** The places a thing's answer is kept in. */
const ANSWER = ["value", "output", "amount", "price"];

/**
 * How to lay these out, where nothing has said how.
 *
 * What it equals is whatever place is called a value. The axis is whatever
 * property is a time — a function of time is a series, and a series wants to
 * run left to right — or, failing that, whichever property takes the most
 * different values, since that is the one worth spreading out.
 */
export function axes(of: Of[]): Axes | null {
	const all = properties(of);
	const value = all.find(path => ANSWER.includes(path[path.length - 1] ?? ""));

	if (value === undefined) return null;

	const rest = all.filter(path => path !== value);

	if (rest.length === 0) return null;

	const timely = rest.filter(path => KIND[path[path.length - 1] ?? ""] !== undefined);
	const widest = rest
		.slice()
		.sort((left, right) => spoken(of, right).length - spoken(of, left).length);

	const across = timely[0] ?? widest[0]!;

	return { down: rest.filter(path => path !== across), across, value };
}

/** One place in the table: what stands there, if anything does. */
export interface Place {
	of: Of | null;
	value: number | null;
	text: string;
}

/** One row: what it is a row of, and what it says along the axis. */
export interface Line {
	keys: string[];
	cells: Place[];

	/** What the row's values come to — the level, which shares divide out. */
	total: number;
}

export interface Table {
	columns: string[];
	lines: Line[];
}

const empty: Place = { of: null, value: null, text: "" };

/** These statements, stood up: one row per thing, one column per step. */
export function spread(of: Of[], how: Axes): Table {
	const columns = spoken(of, how.across);
	const at = new Map(columns.map((column, index) => [column, index]));
	const lines = new Map<string, Line>();

	for (const one of of) {
		const keys = how.down.map(path => valueOf(one.entity, path) ?? "");
		const column = valueOf(one.entity, how.across);
		const text = valueOf(one.entity, how.value);
		const index = column === null ? undefined : at.get(column);

		if (index === undefined || text === null) continue;

		const id = keys.join(SEPARATOR);
		const line = lines.get(id) ?? {
			keys,
			cells: columns.map(() => empty),
			total: 0,
		};

		const value = numeric(text) ? Number(text) : null;

		line.cells[index] = { of: one, value, text };
		line.total += value ?? 0;
		lines.set(id, line);
	}

	return {
		columns,
		lines: [...lines.values()].sort((left, right) => {
			for (const [index, key] of left.keys.entries()) {
				const order = compare(key, right.keys[index] ?? "");

				if (order !== 0) return order;
			}

			return 0;
		}),
	};
}

/**
 * The row as a distribution: every value as its share of the row's total.
 *
 *     p(t) = N(t) / Σ N(τ)
 *
 * The shares add to one by construction, so what is left is the shape of the
 * row and nothing of its size. Two countries a thousandfold apart can be
 * compared here; a unit change does not touch it.
 */
export function shares(line: Line): (number | null)[] {
	return line.cells.map(cell =>
		cell.value === null || line.total === 0 ? null : cell.value / line.total,
	);
}

/**
 * The row in units where one place is a given amount — a fixed point.
 *
 * The shape already says what every value is relative to every other, so one
 * number anywhere fixes all of them: the total cancels out of the ratio,
 *
 *     N(t) = p(t) / p(at) · amount
 *
 * which is why "provided gdp(country, 2020) = 1000" is enough to see the rest.
 * Nothing new has been learnt here — the row has only been measured in another
 * unit, and that is the whole reason the shape is the thing worth keeping.
 */
export function anchored(line: Line, at: number, amount: number): (number | null)[] {
	return rebased(shares(line), at, amount);
}

/**
 * Any shape put into units where one of its steps is a given amount.
 *
 * It takes a shape and one number, and nothing else — which is the whole
 * content of a fixed point. Where the shape came from makes no difference: a
 * table of stated values and a market quoting what someone thinks are rebased
 * by the same arithmetic, which is what lets the two be drawn on one axis.
 */
export function rebased(
	shape: readonly (number | null)[],
	at: number,
	amount: number,
): (number | null)[] {
	const base = shape[at] ?? null;

	if (base === null || base === 0) return shape.map(() => null);

	return shape.map(share => (share === null ? null : (share / base) * amount));
}
