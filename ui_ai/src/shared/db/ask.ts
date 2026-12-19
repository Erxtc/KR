import type { Entity } from "./entity";
import type { Db } from "./index";
import type { Written } from "./key";

import { write } from "./key";
import { maths } from "./maths";
import { KIND } from "./structure";
import { headName } from "./table";

/**
 * Asking.
 *
 * A question is a statement with holes in it. `Countries(X) where is(X, country)`
 * is the ordinary statement `is(X, country)` with one place left open, and the
 * answer is every way of filling it that the database already agrees with.
 *
 * Nothing here is a new kind of fact and nothing here is a new notation. The
 * conditions are statements, read by the same reader that reads them anywhere
 * else; the head says which names are holes rather than things; and matching
 * is comparing two trees. The whole of the query engine is: resolve what is
 * already known, ask for the statements that mention all of it, and keep the
 * ones that fit.
 */

/** A question: what to call the answer, which names are holes, and the conditions. */
export interface Question {
	label: string;
	holes: string[];
	when: Written[];
}

/** One condition, and how it narrowed things down. */
export interface Step {
	when: Written;
	looked: number;
	kept: number;
}

export interface Answer {
	holes: string[];

	/** What the head called each hole's place, where it called it anything. */
	roles: (string | null)[];

	rows: Entity[][];
	steps: Step[];

	/** Ground names nothing answers to, which is why an answer may be empty. */
	missing: string[];

	/** Whether the cap was reached, so the answer is a part and not the whole. */
	more: boolean;
}

/** Where a bracket stands open, so the top level can be told from inside one. */
function depths(text: string): number[] {
	const out: number[] = [];
	let depth = 0;

	for (const letter of text) {
		if (letter === ")") depth -= 1;

		out.push(depth);

		if (letter === "(") depth += 1;
	}

	return out;
}

const WORD = /[\p{L}\p{N}_.'’]/u;

/**
 * A gap between two arguments is a comma.
 *
 * People write `is(X Country)` as readily as `is(X, Country)`, and inside a
 * bracket there is nothing else a gap between two terms could mean. It is only
 * done inside brackets, and only where neither side of the gap is an operator
 * — `f(a > b)` has a gap on each side of the `>` and neither is a separation.
 */
function spaced(text: string): string {
	const depth = depths(text);
	let out = "";

	for (let at = 0; at < text.length; at += 1) {
		const letter = text[at]!;

		if (letter !== " " || depth[at]! === 0) {
			out += letter;
			continue;
		}

		let after = at;

		while (text[after] === " ") after += 1;

		const before = out[out.length - 1] ?? "";
		const next = text[after] ?? "";
		const ends = WORD.test(before) || before === ")";
		const starts = WORD.test(next) || next === "(";

		out += ends && starts ? "," : " ";
	}

	return out;
}

/** Split on something at the top level, which is where a question is jointed. */
function parts(text: string, on: string): string[] {
	const depth = depths(text);
	const out: string[] = [];
	let from = 0;

	for (let at = 0; at < text.length; at += 1) {
		if (depth[at] === 0 && text[at] === on) {
			out.push(text.slice(from, at));
			from = at + 1;
		}
	}

	out.push(text.slice(from));

	return out.map(part => part.trim()).filter(part => part !== "");
}

/** Conditions written with `∧` are the same as conditions written apart. */
function spread(one: Written, into: Written[]): void {
	if (!("name" in one) && "name" in one.head && one.head.name === "∧") {
		for (const part of one.args) spread(part, into);
	} else {
		into.push(one);
	}
}

/** Every name a condition mentions. */
function mentioned(one: Written, into: Set<string>): Set<string> {
	if ("name" in one) into.add(one.name);
	else for (const part of [one.head, ...one.args]) mentioned(part, into);

	return into;
}

/**
 * Read a question.
 *
 * `Countries(X) where is(X, country)` — the head is a name for the answer and
 * a list of the holes, and everything after `where` is what has to be true of
 * them. A name in the head is a hole wherever it appears below; every other
 * name is a thing.
 */
export function ask(text: string): Question {
	// A question may be written over several lines; a gap is a gap.
	const said = text.trim().replace(/\s+/gu, " ");

	if (said === "") throw new Error("Nothing asked");

	const halves = parts(said.replace(/\bwhere\b/gi, "\u0000"), "\u0000");

	if (halves.length < 2) {
		throw new Error("A question is a name for the answer, then `where`, then what has to be true");
	}

	if (halves.length > 2) throw new Error("One `where` is enough");

	const head = maths(spaced(halves[0]!));

	if ("name" in head) {
		throw new Error(`${write(head)} names no holes: write ${write(head)}(X) and ask about X`);
	}

	const holes: string[] = [];

	for (const one of head.args) {
		if (!("name" in one)) {
			throw new Error(`The head names the holes, so ${write(one)} has to be a plain name`);
		}

		if (holes.includes(one.name)) throw new Error(`${one.name} is named twice`);

		holes.push(one.name);
	}

	const when: Written[] = [];

	for (const part of parts(halves[1]!, ",")) spread(maths(spaced(part)), when);

	if (when.length === 0) throw new Error("Nothing has to be true, so everything is an answer");

	const asked = new Set<string>();

	for (const one of when) mentioned(one, asked);

	for (const hole of holes) {
		if (!asked.has(hole)) throw new Error(`${hole} is named but never asked about`);
	}

	return { label: "name" in head.head ? head.head.name : write(head.head), holes, when };
}

/**
 * The ways a name in a question could be spelt in the database.
 *
 * A question is prose and what is kept is not: the database is lower case, and
 * a moment is kept as the number of milliseconds it is. Nothing else answers
 * to `Country` or to `2020-07-01`, so asking either way is one question.
 */
function spellings(name: string): string[] {
	const out = [name, name.toLowerCase()];

	if (/^-?\d{4}-\d{2}-\d{2}([T ].*)?$/.test(name)) out.push(KIND.unix_ms!.typed(name));

	return [...new Set(out)];
}

/** What a part of a condition turned out to be. */
type Found = Entity | null | "open";

/** Something known inside a condition, how far inside it, and whether it leads. */
interface Mention {
	of: Entity;
	deep: number;
	head: boolean;
}

/**
 * What to search by, out of everything the condition already knows.
 *
 * Asking about all of them is correct and ruinous: `=` is above a third of
 * the database, so intersecting on it walks nearly the whole thing to rule
 * almost nothing out. The deepest part of a condition is its most particular
 * — a country, a moment — so that is what is searched by, and the rest is
 * left to the match, which is free. A head is the least particular thing
 * there is, so it is searched by only when it is all there is. Keeping three
 * is enough to be specific and few enough to stay cheap.
 */
function narrowest(mentions: Mention[], keep = 3): Entity[] {
	const seen = new Set<string>();
	const out: Entity[] = [];
	const under = mentions.filter(one => !one.head);
	const worth = under.length > 0 ? under : mentions;

	for (const mention of [...worth].sort((one, other) => other.deep - one.deep)) {
		if (seen.has(mention.of.id)) continue;

		seen.add(mention.of.id);
		out.push(mention.of);

		if (out.length === keep) break;
	}

	return out;
}

/**
 * Does the condition fit this statement?
 *
 * Two trees, walked together. A hole takes whatever stands in its place, and
 * takes it only once — the second time it has to be the same thing, which is
 * the whole of what joining two conditions on a shared name means.
 */
function fits(
	entity: Entity,
	pattern: Written,
	holes: Set<string>,
	binding: Map<string, Entity>,
	roles: Map<string, string>,
	role: string | null = null,
): boolean {
	if ("name" in pattern) {
		if (holes.has(pattern.name)) {
			const bound = binding.get(pattern.name);

			if (bound !== undefined) return bound.id === entity.id;

			binding.set(pattern.name, entity);

			// What a hole stands in for is said by the head it stands under:
			// the second place of `input(region, unix_ms)` is a moment, so a
			// hole there holds a moment and can be read back as one.
			if (role !== null) roles.set(pattern.name, role);

			return true;
		}

		return entity.name !== null && spellings(pattern.name).includes(entity.name);
	}

	const head = entity.relationType;

	if (head === null) return false;

	/*
	 * A head written as a bare name is a head of that name, however it was
	 * labelled. What is stored is `instance_of(entity, class)(finland,
	 * country)` — the head carries the names of the roles — and `entity` and
	 * `class` say nothing the two positions do not already say. So asking
	 * `instance_of(X, country)` asks about that statement, as it reads.
	 */
	const named = "name" in pattern.head && !holes.has(pattern.head.name);

	if (named) {
		if (!spellings((pattern.head as { name: string }).name).includes(headName(head))) {
			return false;
		}
	} else if (!fits(head, pattern.head, holes, binding, roles)) {
		return false;
	}

	const args = entity.arguments;

	if (args.length !== pattern.args.length) return false;

	const labels = head.arguments;

	return pattern.args.every((one, at) =>
		fits(args[at]!, one, holes, binding, roles, labels[at]?.name ?? null),
	);
}

/**
 * Everything already known inside a condition, as the things it is known as.
 *
 * What is left open is left open; what is closed is looked up, bottom up, so
 * that `instance_of(entity, class)` is one thing to ask about and not three.
 * Asking for the statements that mention all of them at once is the search,
 * and the database already does that in one walk.
 */
async function about(
	db: Db,
	pattern: Written,
	holes: Set<string>,
	missing: Set<string>,
	deep = 0,
	head = false,
): Promise<{ known: Found; mentions: Mention[] }> {
	if ("name" in pattern) {
		if (holes.has(pattern.name)) return { known: "open", mentions: [] };

		const found = (await db.entities(spellings(pattern.name))).find(one => one !== null) ?? null;

		if (found === null) missing.add(pattern.name);

		return { known: found, mentions: found === null ? [] : [{ of: found, deep, head }] };
	}

	const parts = [pattern.head, ...pattern.args];
	const under: { known: Found; mentions: Mention[] }[] = [];

	for (const [at, part] of parts.entries()) {
		under.push(await about(db, part, holes, missing, deep + 1, head || at === 0));
	}

	// A part that is not there at all makes the whole condition unanswerable;
	// a part still open means this statement cannot be named, only searched for.
	if (under.some(one => one.known === null)) {
		return { known: null, mentions: under.flatMap(one => one.mentions) };
	}

	if (under.some(one => one.known === "open")) {
		return { known: "open", mentions: under.flatMap(one => one.mentions) };
	}

	const [over, ...args] = under.map(one => one.known as Entity);
	const whole = await db.lookup(over!, args);

	// What cannot be named can still be searched for. A head written as a bare
	// name does not spell the statement that is stored — `function(…)` is kept
	// under `function(name, input(region, unix_ms))` — so there is nothing to
	// look up by name, and the parts of it are what there is to go on.
	if (whole === null) {
		return { known: "open", mentions: under.flatMap(one => one.mentions) };
	}

	return { known: whole, mentions: [{ of: whole, deep, head }] };
}

type Binding = Map<string, Entity>;

/** Two ways of filling holes, agreeing wherever they name the same hole. */
function agree(left: Binding, right: Binding): Binding | null {
	const out = new Map(left);

	for (const [hole, entity] of right) {
		const already = out.get(hole);

		if (already !== undefined && already.id !== entity.id) return null;

		out.set(hole, entity);
	}

	return out;
}

/** Each filling once, by what it fills the question's holes with. */
function once(bindings: Binding[], holes: string[]): Binding[] {
	const seen = new Set<string>();

	return bindings.filter(one => {
		const key = holes.map(hole => one.get(hole)?.id ?? "·").join("\u0000");

		if (seen.has(key)) return false;

		seen.add(key);

		return true;
	});
}

/**
 * Answer a question.
 *
 * Every condition is answered once, on its own, and then the answers are put
 * together: two fillings join where they agree about every hole they share.
 * Answering each condition against every filling of the ones before it would
 * be one search per row — thirty seconds for a hundred and seventy countries,
 * nearly all of it asking the same question again with one word changed.
 *
 * The cost of answering a condition alone is that a very broad one is broad:
 * it meets the cap on its own and says so, where narrowed by its neighbours it
 * might not have. That is a thing to be told, not a thing to be hidden.
 */
export async function answers(db: Db, question: Question, most = 400): Promise<Answer> {
	const holes = new Set(question.holes);
	const missing = new Set<string>();
	const steps: Step[] = [];
	const roles = new Map<string, string>();

	let bindings: Binding[] = [new Map()];
	let more = false;

	for (const when of question.when) {
		const { known, mentions } = await about(db, when, holes, missing);
		const found: Binding[] = [];
		let looked = 0;

		if (known === null) {
			// Something in it is not in the database at all, so nothing fits.
			steps.push({ when, looked: 0, kept: 0 });
			bindings = [];

			break;
		}

		if (known === "open") {
			const by = narrowest(mentions);

			if (by.length === 0) {
				throw new Error(`${write(when)} has nothing known in it to look up`);
			}

			for (const candidate of await db.find(by)) {
				looked += 1;

				const filling: Binding = new Map();

				if (fits(candidate, when, holes, filling, roles)) found.push(filling);
			}
		} else {
			// It is already a whole statement and it is there, so it stands,
			// and it fills nothing in.
			looked = 1;
			found.push(new Map());
		}

		const joined: Binding[] = [];

		for (const binding of bindings) {
			for (const filling of found) {
				const both = agree(binding, filling);

				if (both !== null) joined.push(both);
			}
		}

		bindings = once(joined, question.holes);

		steps.push({ when, looked, kept: bindings.length });

		if (bindings.length > most) {
			more = true;
			bindings = bindings.slice(0, most);
		}

		if (bindings.length === 0) break;
	}

	const rows = bindings
		.filter(one => question.holes.every(hole => one.has(hole)))
		.map(one => question.holes.map(hole => one.get(hole)!));

	rows.sort((left, right) => (left[0]!.form < right[0]!.form ? -1 : 1));

	return {
		holes: question.holes,
		roles: question.holes.map(hole => roles.get(hole) ?? null),
		rows,
		steps,
		missing: [...missing],
		more,
	};
}
