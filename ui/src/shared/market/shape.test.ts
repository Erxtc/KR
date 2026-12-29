import { expect, test } from "bun:test";

import { KNOTS, WAD, axis, knotAt, parts, payoff, valueAt } from "./shape";
import type { Shape } from "./shape";

const BELL: Shape = { kind: "bell", from: 40, peak: 64, to: 88 };

test("an axis puts the ends of a range on the end knots", () => {
	const over = axis(1000, 1200);

	expect(valueAt(over, 0)).toBe(1000);
	expect(valueAt(over, KNOTS - 1)).toBe(1200);
	expect(knotAt(over, 1100)).toBe(63);

	// Nothing lands off the axis, because there is nowhere off it to land.
	expect(knotAt(over, -5000)).toBe(0);
	expect(knotAt(over, 5000)).toBe(KNOTS - 1);
});

test("a shape is tallest where its peak is", () => {
	const { from, part } = parts(BELL);

	expect(part[BELL.peak - from]).toBe(WAD);
	expect(Math.max(...part.map(Number))).toBe(Number(WAD));
});

test("nothing in a run weighs nothing", () => {
	for (const shape of [
		BELL,
		{ kind: "tent", from: 10, peak: 11, to: 90 } as const,
		{ kind: "flat", from: 0, peak: 0, to: KNOTS - 1 } as const,
	]) {
		const { part } = parts(shape);

		expect(part.length).toBeGreaterThan(0);

		for (const one of part) {
			expect(one).toBeGreaterThan(0n);
			expect(one).toBeLessThanOrEqual(WAD);
		}
	}
});

test("a peak off the middle is a shape leaning that way", () => {
	const { from, part } = parts({ kind: "bell", from: 40, peak: 50, to: 88 });

	const left = part[50 - from - 6]!;
	const right = part[50 - from + 6]!;

	// Six knots out on the short side is further down the shape than six on
	// the long side, which is the whole of what a lean is.
	expect(left).toBeLessThan(right);
});

test("a tent falls straight and a flat does not fall", () => {
	const tent = parts({ kind: "tent", from: 60, peak: 70, to: 80 });
	const flat = parts({ kind: "flat", from: 60, peak: 70, to: 80 });

	const step = tent.part[70 - tent.from]! - tent.part[70 - tent.from - 1]!;

	expect(tent.part[70 - tent.from - 2]! + 2n * step).toBe(tent.part[70 - tent.from]!);
	expect(new Set(flat.part.map(String)).size).toBe(1);
});

test("a shape stays on the axis however it is dragged", () => {
	for (const shape of [
		{ kind: "bell", from: -20, peak: 0, to: 10 } as const,
		{ kind: "bell", from: 120, peak: 127, to: 300 } as const,
	]) {
		const { from, part } = parts(shape);

		expect(from).toBeGreaterThanOrEqual(0);
		expect(from + part.length).toBeLessThanOrEqual(KNOTS);
	}
});

test("what a shape pays is what it stands at", () => {
	expect(payoff(BELL, BELL.peak)).toBe(1);
	expect(payoff(BELL, 0)).toBe(0);
	expect(payoff(BELL, KNOTS - 1)).toBe(0);
	expect(payoff(BELL, 60)).toBeGreaterThan(0);
	expect(payoff(BELL, 60)).toBeLessThan(1);
});
