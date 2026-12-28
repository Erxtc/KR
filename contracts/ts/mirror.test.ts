import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { chance, quote, type Market } from "./market";

/**
 * The mirror must say what the market said, to the wei.
 *
 * `vectors.txt` is written by the contract itself in `Vectors.t.sol` — it is
 * not a table anybody typed out, and that is the whole point. Regenerate it
 * with `forge test --match-path test/Vectors.t.sol` and these tests check the
 * copy against the original rather than against an opinion about the original.
 */

interface Asked {
	readonly state: string;
	readonly first: number;
	readonly last: number;
	readonly said: bigint;
}

interface Priced {
	readonly state: string;
	readonly from: number;
	readonly part: bigint[];
	readonly size: bigint;
	readonly said: bigint;
}

function read() {
	const lines = readFileSync(new URL("./vectors.txt", import.meta.url), "utf8")
		.split("\n")
		.map(line => line.trim())
		.filter(line => line.length > 0);

	let knots = 0;
	let lo = 0n;
	let step = 0n;
	let depth = 0n;
	let label = "";
	let whole = 0n;
	let owed: bigint[] = [];

	const states = new Map<string, Market>();
	const asked: Asked[] = [];
	const priced: Priced[] = [];

	const settle = () => {
		if (label !== "") states.set(label, { knots, lo, step, depth, owed: [...owed], whole });
	};

	for (let i = 0; i < lines.length; i++) {
		const bits = lines[i]!.split(" ");

		switch (bits[0]) {
			case "axis":
				knots = Number(bits[1]);
				lo = BigInt(bits[2]!);
				step = BigInt(bits[3]!);
				break;

			case "depth":
				depth = BigInt(bits[1]!);
				break;

			case "state":
				settle();
				label = bits[1]!;
				owed = Array.from({ length: knots }, () => 0n);
				break;

			case "whole":
				whole = BigInt(bits[1]!);
				break;

			case "owed":
				owed[Number(bits[1])] = BigInt(bits[2]!);
				break;

			case "chance":
				settle();
				asked.push({
					state: label,
					first: Number(bits[1]),
					last: Number(bits[2]),
					said: BigInt(bits[3]!),
				});
				break;

			case "quote": {
				settle();

				const length = Number(bits[2]);
				const part: bigint[] = [];

				for (let k = 1; k <= length; k++) {
					const next = lines[i + k]!.split(" ");

					if (next[0] !== "part") throw new Error("a quote is missing its weights");

					part.push(BigInt(next[1]!));
				}

				i += length;

				priced.push({
					state: label,
					from: Number(bits[1]),
					part,
					size: BigInt(bits[3]!),
					said: BigInt(bits[4]!),
				});
				break;
			}

			case "part":
				throw new Error("a weight outside a quote");

			default:
				throw new Error(`a line nobody knows how to read: ${lines[i]}`);
		}
	}

	settle();

	return { states, asked, priced };
}

const { states, asked, priced } = read();

describe("the mirror against the market", () => {
	test("there are vectors to check against at all", () => {
		expect(states.size).toBeGreaterThan(1);
		expect(asked.length).toBeGreaterThan(0);
		expect(priced.length).toBeGreaterThan(0);
	});

	test(`every chance, all ${asked.length} of them`, () => {
		for (const one of asked) {
			const of = states.get(one.state)!;

			expect(`${one.state} ${one.first}-${one.last}: ${chance(of, one.first, one.last)}`).toBe(
				`${one.state} ${one.first}-${one.last}: ${one.said}`,
			);
		}
	});

	test(`every price, all ${priced.length} of them`, () => {
		for (const one of priced) {
			const of = states.get(one.state)!;
			const got = quote(of, one.from, one.part, one.size);

			expect(`${one.state} from ${one.from} x${one.part.length}: ${got}`).toBe(
				`${one.state} from ${one.from} x${one.part.length}: ${one.said}`,
			);
		}
	});

	test("the states really differ, so this is not all one case", () => {
		const wholes = [...states.values()].map(one => one.whole);

		expect(new Set(wholes.map(String)).size).toBe(wholes.length);
	});
});
