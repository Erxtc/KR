import { describe, expect, test } from "bun:test";
import { WAD } from "./wad";
import { after, chance, quote, type Market } from "./market";
import { above, band, below, gaussian, knotOf, ramp, skewed, spike, tent, worth } from "./shapes";
import { sizeForChance, sizeForSpend } from "./hunt";

/**
 * The shapes, and the sentences people say with them.
 *
 * None of this is on the chain and none of it can be tested there: the market
 * is handed a run of weights and never learns whether it was a bell. So this is
 * where "I think it is about eleven hundred, give or take twenty" is checked
 * against the weights it turns into.
 */

const market: Market = {
	knots: 128,
	lo: 0n,
	step: WAD,
	depth: 1000n * WAD,
	owed: Array.from({ length: 128 }, () => 0n),
	whole: 135n * WAD,
};

/** Every shape must be something the market will accept. */
function legal(shape: { from: number; part: bigint[] }) {
	expect(shape.part.length).toBeGreaterThan(0);
	expect(shape.from).toBeGreaterThanOrEqual(0);
	expect(shape.from + shape.part.length).toBeLessThanOrEqual(market.knots);

	for (const weight of shape.part) {
		expect(weight > 0n).toBe(true);
		expect(weight <= WAD).toBe(true);
	}

	expect(shape.part.some(weight => weight === WAD)).toBe(true);
}

describe("a bell", () => {
	test("peaks at one, where it was asked to", () => {
		const shape = gaussian(market, 64, 6);

		legal(shape);
		expect(shape.part[64 - shape.from]).toBe(WAD);
	});

	test("is the same either side of its peak", () => {
		const shape = gaussian(market, 64, 6);
		const mid = 64 - shape.from;

		for (let k = 1; k <= 5; k++) {
			expect(shape.part[mid - k]).toBe(shape.part[mid + k]!);
		}
	});

	test("falls away from the peak the whole way out", () => {
		const shape = gaussian(market, 64, 6);
		const mid = 64 - shape.from;

		for (let k = mid; k + 1 < shape.part.length; k++) {
			expect(shape.part[k + 1]! < shape.part[k]!).toBe(true);
		}
	});

	test("is cut off before its weights round away to nothing", () => {
		const wide = gaussian(market, 64, 20);
		const narrow = gaussian(market, 64, 2);

		legal(wide);
		legal(narrow);
		expect(wide.part.length).toBeGreaterThan(narrow.part.length);
	});

	test("stays on the axis when asked for at the very edge", () => {
		legal(gaussian(market, 0, 8));
		legal(gaussian(market, 127, 8));
		expect(gaussian(market, 0, 8).from).toBe(0);
		expect(gaussian(market, 127, 8).from + gaussian(market, 127, 8).part.length).toBe(128);
	});

	test("refuses a width of nothing rather than making a spike quietly", () => {
		expect(() => gaussian(market, 64, 0)).toThrow();
	});
});

describe("a bell that leans", () => {
	test("reaches further on the side it leans towards", () => {
		const right = skewed(market, 64, 3, 12);
		const peak = 64 - right.from;

		expect(peak).toBeLessThan(right.part.length - 1 - peak);
	});

	test("still peaks where it was asked to, either way round", () => {
		const right = skewed(market, 64, 3, 12);
		const left = skewed(market, 64, 12, 3);

		expect(right.part[64 - right.from]).toBe(WAD);
		expect(left.part[64 - left.from]).toBe(WAD);
	});

	test("is a plain bell when both sides match", () => {
		expect(skewed(market, 64, 6, 6).part).toEqual(gaussian(market, 64, 6).part);
	});
});

describe("the plain shapes", () => {
	test("a band is one all the way across and nothing outside", () => {
		const shape = band(market, 60, 70);

		legal(shape);
		expect(shape.from).toBe(60);
		expect(shape.part.length).toBe(11);
		expect(shape.part.every(weight => weight === WAD)).toBe(true);
	});

	test("above and below are the two sides of one question", () => {
		const yes = above(market, 64);
		const no = below(market, 63);

		expect(no.from).toBe(0);
		expect(no.part.length + yes.part.length).toBe(market.knots);
		expect(yes.from).toBe(64);
	});

	test("a ramp climbs the whole way and tops out at one", () => {
		const shape = ramp(market);

		legal(shape);
		expect(shape.from).toBe(1);
		expect(shape.part[shape.part.length - 1]).toBe(WAD);

		for (let k = 0; k + 1 < shape.part.length; k++) {
			expect(shape.part[k + 1]! > shape.part[k]!).toBe(true);
		}
	});

	test("a spike is one knot", () => {
		expect(spike(market, 70)).toEqual({ from: 70, part: [WAD] });
	});

	test("a tent is straight-sided", () => {
		const shape = tent(market, 64, 4, 4);
		const mid = 64 - shape.from;
		const stepDown = shape.part[mid]! - shape.part[mid - 1]!;

		expect(shape.part[mid - 1]! - shape.part[mid - 2]!).toBe(stepDown);
	});
});

describe("what a shape pays", () => {
	const shape = gaussian(market, 64, 6);
	const size = 1000n * WAD;

	test("most at the peak, less at the edges", () => {
		expect(worth(market, shape, size, 64n * WAD)).toBe(size);
		expect(worth(market, shape, size, 58n * WAD) < size).toBe(true);
	});

	test("nothing at all outside where it was drawn", () => {
		expect(worth(market, shape, size, 10n * WAD)).toBe(0n);
		expect(worth(market, shape, size, 120n * WAD)).toBe(0n);
	});

	test("a straight line between two knots, so there is no cliff", () => {
		const low = worth(market, shape, size, 60n * WAD);
		const high = worth(market, shape, size, 61n * WAD);
		const half = worth(market, shape, size, 60n * WAD + WAD / 2n);

		expect(half).toBe((low + high) / 2n);
	});

	test("a wei further along is worth a wei, not everything", () => {
		const here = worth(market, shape, size, 60n * WAD);
		const next = worth(market, shape, size, 60n * WAD + 1n);

		expect(next - here < size / 1000000n).toBe(true);
	});
});

describe("saying a thing rather than buying a size", () => {
	test("finds the size that makes the market say eighty per cent", () => {
		const shape = band(market, 60, 100);
		const want = (80n * WAD) / 100n;
		const { size, reached } = sizeForChance(market, shape, 60, 100, want);

		expect(size > 0n).toBe(true);

		const off = reached > want ? reached - want : want - reached;

		expect(off < WAD / 1000n).toBe(true);
	});

	test("says plainly when the market is already past the target", () => {
		const shape = band(market, 0, 100);

		expect(() => sizeForChance(market, shape, 0, 100, WAD / 100n)).toThrow(/other side/);
	});

	test("finds the size that spends about what was meant to be spent", () => {
		const shape = gaussian(market, 64, 6);
		const { size, paid } = sizeForSpend(market, shape, 500n * WAD);

		expect(size > 0n).toBe(true);

		// Under what was meant to be spent, and not by much: the hunt stops on
		// the last size that still fits rather than the first that does not.
		expect(paid <= 500n * WAD).toBe(true);
		expect(paid > 499n * WAD).toBe(true);
	});

	test("never promises a spend it cannot hold to", () => {
		const shape = gaussian(market, 64, 6);
		const { size } = sizeForSpend(market, shape, 500n * WAD);

		expect(quote(market, shape.from, shape.part, size) <= 500n * WAD).toBe(true);
	});
});

describe("previewing the belief", () => {
	test("buying a stretch raises the market's chance of it", () => {
		const shape = band(market, 60, 100);
		const before = chance(market, 60, 100);
		const next = after(market, shape.from, shape.part, 3000n * WAD);

		expect(chance(next, 60, 100) > before).toBe(true);
	});

	test("conviction somewhere else presses this stretch down", () => {
		const elsewhere = gaussian(market, 20, 2);
		const before = chance(market, 60, 100);
		const next = after(market, elsewhere.from, elsewhere.part, 9000n * WAD);

		expect(chance(next, 60, 100) < before).toBe(true);
	});

	test("a knot is found for any number on the axis", () => {
		expect(knotOf(market, 0n)).toBe(0);
		expect(knotOf(market, 64n * WAD)).toBe(64);
		expect(knotOf(market, 64n * WAD + WAD / 2n)).toBe(65);
		expect(knotOf(market, 10n ** 30n)).toBe(127);
	});
});
