import type { Address } from "viem";

import { CASH, CASH_AT, SCALAR, SCALAR_CODE } from "../shared/chain/built.ts";
import { KNOTS, WAD } from "../shared/market/shape.ts";
import type { Axis, Shape } from "../shared/market/shape.ts";
import { parts } from "../shared/market/shape.ts";
import { done, me, reader, writer } from "./chain.ts";

/*
 * One market, as the few things a page asks of it.
 *
 * Every call here is the contract's own call with the same name: there is no
 * second model of what a market is, because the market is what the market
 * says it is.
 */

export const cash = CASH_AT as Address | null;

/** What a market stands on, read back from the market itself. */
export interface Standing {
	lo: bigint;
	step: bigint;
	depth: bigint;
	fee: number;
	settled: boolean;
	answer: bigint;
	floor: bigint;
	held: bigint;
	staked: bigint;
}

/*
 * The market's own calls, by name. What a name takes is in the abi and not in
 * here, so the names and their arguments are passed straight through.
 */

async function one<T>(at: Address, name: string, args: unknown[] = []): Promise<T> {
	return (await reader.readContract({
		address: at,
		abi: SCALAR.abi,
		functionName: name as never,
		args: args as never,
	})) as T;
}

async function send(at: Address, name: string, args: unknown[]): Promise<void> {
	const hand = await writer();

	await done(
		await hand.writeContract({
			address: at,
			abi: SCALAR.abi,
			functionName: name as never,
			args: args as never,
			account: hand.account!,
			chain: hand.chain!,
		}),
	);
}

export async function standing(at: Address): Promise<Standing> {
	const [lo, step, depth, fee, settled, answer, floor, held, staked] = await Promise.all([
		one<bigint>(at, "lo"),
		one<bigint>(at, "step"),
		one<bigint>(at, "depth"),
		one<number>(at, "fee"),
		one<boolean>(at, "settled"),
		one<bigint>(at, "answer"),
		one<bigint>(at, "floor"),
		one<bigint>(at, "held"),
		one<bigint>(at, "staked"),
	]);

	return { lo, step, depth, fee, settled, answer, floor, held, staked };
}

/** What the market believes, knot by knot, as a density over the axis. */
export function belief(at: Address): Promise<bigint[]> {
	return Promise.all(
		Array.from({ length: KNOTS }, (_, knot) => one<bigint>(at, "belief", [knot])),
	);
}

/** What stands behind each knot, which is what can be won there. */
export function backing(at: Address): Promise<bigint[]> {
	return Promise.all(Array.from({ length: KNOTS }, (_, knot) => one<bigint>(at, "backed", [knot])));
}

/** What someone holds at each knot, which is what they would be paid there. */
export function holding(at: Address, who: Address): Promise<bigint[]> {
	return Promise.all(
		Array.from({ length: KNOTS }, (_, knot) => one<bigint>(at, "holding", [who, knot])),
	);
}

export function chance(at: Address, first: number, last: number): Promise<bigint> {
	return one<bigint>(at, "chance", [first, last]);
}

/** What a shape of this size would cost, without sending anything. */
export async function quote(at: Address, shape: Shape, size: bigint): Promise<bigint> {
	const { from, part } = parts(shape);

	if (part.length === 0 || size === 0n) return 0n;

	return one<bigint>(at, "quote", [from, part, size]);
}

/** A market for a statement, over a range, with this much depth. */
export async function create(
	from: number,
	to: number,
	depth: bigint,
	fee: number,
): Promise<Address> {
	if (cash === null) throw new Error("No cash on this chain — run scripts/chain.ts");

	const mine = me();

	if (mine === null) throw new Error("Connect a wallet first");

	const hand = await writer();

	// The knots are whole numbers apart, so a range narrower than the knots
	// it is cut into stands on every number in it and no finer.
	const step = Math.max(1, Math.round((to - from) / (KNOTS - 1)));

	const hash = await hand.deployContract({
		abi: SCALAR.abi,
		bytecode: SCALAR_CODE,
		// Whoever makes a market is the one who says how it came out.
		args: [BigInt(Math.round(from)), BigInt(step), depth, fee, mine, cash],
		account: hand.account!,
		chain: hand.chain!,
	});

	const { contractAddress } = await reader.waitForTransactionReceipt({ hash });

	if (!contractAddress) throw new Error("The market went nowhere");

	return contractAddress;
}

/** Let the market take what a trade or a stake costs. */
export async function allow(at: Address, size: bigint): Promise<void> {
	if (cash === null) throw new Error("No cash on this chain");

	const mine = me();

	if (mine === null) throw new Error("Connect a wallet first");

	const already = (await reader.readContract({
		address: cash,
		abi: CASH.abi,
		functionName: "allowance",
		args: [mine, at],
	})) as bigint;

	if (already >= size) return;

	const hand = await writer();

	await done(
		await hand.writeContract({
			address: cash,
			abi: CASH.abi,
			functionName: "approve",
			args: [at, 2n ** 255n],
			account: hand.account!,
			chain: hand.chain!,
		}),
	);
}

export async function money(who: Address): Promise<bigint> {
	if (cash === null) return 0n;

	return (await reader.readContract({
		address: cash,
		abi: CASH.abi,
		functionName: "balanceOf",
		args: [who],
	})) as bigint;
}

/** Cover standing behind the whole axis, which anyone can always add. */
export async function back(at: Address, size: bigint): Promise<void> {
	await allow(at, size);
	await send(at, "back", [size]);
}

/** Cover standing where a provider says it stands. */
export async function backCurve(at: Address, shape: Shape, size: bigint): Promise<void> {
	const { from, part } = parts(shape);

	if (part.length === 0) throw new Error("Nothing to stand behind");

	await allow(at, size);
	await send(at, "backCurve", [from, part, size]);
}

export async function buy(at: Address, shape: Shape, size: bigint, most: bigint): Promise<void> {
	const { from, part } = parts(shape);

	if (part.length === 0) throw new Error("Nothing to buy");

	await allow(at, most);
	await send(at, "buy", [from, part, size, most]);
}

export async function sell(at: Address, shape: Shape, size: bigint, least: bigint): Promise<void> {
	const { from, part } = parts(shape);

	if (part.length === 0) throw new Error("Nothing to sell");

	await send(at, "sell", [from, part, size, least]);
}

export async function unback(at: Address): Promise<void> {
	await send(at, "unback", []);
}

export async function settle(at: Address, value: bigint): Promise<void> {
	await send(at, "settle", [value]);
}

export async function claim(at: Address): Promise<void> {
	await send(at, "claim", []);
}

/** The axis a market stands on, in the numbers a page reads. */
export function axisOf(standing: Standing): Axis {
	return { lo: Number(standing.lo), step: Number(standing.step) };
}

/** A number of pounds, as the market counts them. */
export function pounds(text: string): bigint {
	const [whole = "0", bits = ""] = text.trim().split(".");

	return BigInt(whole || "0") * WAD + BigInt((bits + "000000000000000000").slice(0, 18));
}

/** The same the other way, short enough to read. */
export function shown(amount: bigint, places = 2): string {
	const whole = amount / WAD;
	const bits = (amount % WAD).toString().padStart(18, "0").slice(0, places);

	return places === 0 ? `${whole}` : `${whole}.${bits}`;
}
