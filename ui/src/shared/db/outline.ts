import { nameOf, parse, write } from "./key";
import type { Written } from "./key";

import { between } from "./between";
import { spread } from "./declare";
import { intervals } from "./intervals";
import { ROLES } from "./structure";

/**
 * What a piece of text says.
 *
 * Notation first, then the reader: `[a, b)` and `a = b` are turned round into
 * the forms they are, and from there there is only one thing being read.
 */
export function read(text: string): Written {
	return parse(between(intervals(text)));
}

/**
 * A form as a list of keys.
 *
 * `real_gdp(region, time_range, currency)` is one key with three keys inside
 * it, so the whole of a form is a name and how deep it sits. There is no path
 * to keep: a key knows its own level, and what it hangs under is the nearest
 * key above it sitting one level higher.
 */
export interface Key {
	name: string;
	depth: number;
	/** What stands in this place, if anything stands in it yet. */
	value?: string;
}

/** The keys of a form, outermost first, with whatever stands in them. */
export function outline(written: Written, depth = 0, above: readonly string[] = []): Key[] | null {
	// A word the vocabulary knows brings its places with it, and theirs with
	// them, so `[)` is a start and an end here as well as in the database.
	if ("name" in written) {
		const roles = above.includes(written.name) ? [] : (ROLES[written.name] ?? []);
		const inside = [...above, written.name];

		return [
			{ name: written.name, depth },
			...roles.flatMap(role => outline({ name: role }, depth + 1, inside) ?? []),
		];
	}

	// A form standing over a form is the values for its keys: the head says
	// what the places are and the arguments say what stands at the bottom of
	// them, in order, so each value belongs to the key it lands on.
	if (!("name" in written.head)) {
		const places = outline(written.head, depth);

		return places === null ? null : filled(places, flat(written.head, written.args), depth);
	}

	const word = written.head.name;
	const roles = ROLES[word] ?? [];

	// A word the vocabulary knows says what its places are, so what is
	// written in it stands inside those places rather than instead of them —
	// except what is named after the place it stands in, which is the place.
	// One place for as many things as you like holds all of them.
	if (roles.length === written.args.length || roles.length === 1) {
		const keys: Key[] = [{ name: word, depth }];

		for (const [where, role] of roles.entries()) {
			const held = roles.length === 1 ? written.args : [written.args[where]!];
			const same = held.length === 1 && "name" in held[0]! && held[0]!.name === role;

			if (!same) keys.push({ name: role, depth: depth + 1 });

			for (const one of held) {
				const inner = outline(one, depth + (same ? 1 : 2));

				if (inner === null) return null;

				keys.push(...inner);
			}
		}

		return keys;
	}

	// Not a word the vocabulary knows, so it is a function of its input —
	// said here the way the database is told it, because it is the same
	// thing being said.
	const wrap = ROLES[word] === undefined && word !== "";
	const keys: Key[] = wrap
		? [
				{ name: "function", depth },
				{ name: "name", depth: depth + 1, value: word },
				{ name: "input", depth: depth + 1 },
			]
		: [{ name: word, depth }];

	for (const argument of written.args) {
		const inner = outline(argument, depth + (wrap ? 2 : 1));

		if (inner === null) return null;

		keys.push(...inner);
	}

	return keys;
}

/** Whether nothing stands under the key at `at`, which is where values land. */
function bottom(keys: Key[], at: number, depth: number): boolean {
	return at > 0 && (keys[at + 1]?.depth ?? depth) <= keys[at]!.depth;
}

/** The keys with these values standing at the bottom of their places. */
function filled(keys: Key[], values: Written[], depth: number): Key[] | null {
	// What a function is called stands in a place of its own, so the places
	// left to fill are the empty ones.
	const ends = keys
		.map((_, at) => at)
		.filter(at => bottom(keys, at, depth) && keys[at]!.value === undefined);

	// Values that do not line up with the places they are for say nothing
	// about which belongs where, and a place holding something already holds
	// it — `f(a, b)(x)` and `f(a)(x)(y)` are forms this cannot show.
	if (ends.length !== values.length) return null;

	return keys.map((key, at) => {
		const where = ends.indexOf(at);

		return where === -1 ? key : { ...key, value: write(values[where]!) };
	});
}

/** The keys again, as the one form they are. */
export function shaped(keys: Key[]): Written {
	if (keys.length === 0) return { name: "" };

	const [form, said] = at(keys, 0);

	return said ?? form;
}

/**
 * The values as one list, with nothing said twice.
 *
 * A value named after the place it fills has said which place it is for by
 * being there, so what stands in it is written straight into the list and the
 * places put it back where it goes.
 */
function flat(form: Written, values: Written[]): Written[] {
	if ("name" in form) return values;

	return values.flatMap((value, where) => {
		const place = form.args[where];

		return place !== undefined && "head" in value && nameOf(value) === nameOf(place)
			? value.args
			: [value];
	});
}

/** Where the keys under the one at `from` end. */
export function ends(keys: Key[], from: number): number {
	let to = from + 1;

	while (to < keys.length && keys[to]!.depth > keys[from]!.depth) to += 1;

	return to;
}

/**
 * Whether the vocabulary says this key is here, rather than anyone writing it.
 *
 * A word the vocabulary knows says what its places are — a function is a name
 * and an input, an interval is a start and an end — so those places are not
 * anyone's to name, move or take out. The top key is the word itself, which
 * the same applies to.
 */
export function given(keys: Key[], at: number): boolean {
	const held = holds(keys, at, keys[at]!.depth);

	return held === undefined
		? ROLES[keys[at]!.name] !== undefined
		: (ROLES[held.name] ?? []).includes(keys[at]!.name);
}

/** The key a key of this depth hangs under, looking back from `at`. */
function holds(keys: Key[], at: number, depth: number): Key | undefined {
	for (let back = at - 1; back >= 0; back -= 1) {
		if (keys[back]!.depth < depth) return keys[back];
	}

	return undefined;
}

/** Whether a word says what stands in it, so that nobody else may. */
function fixed(key: Key | undefined): boolean {
	return key !== undefined && (ROLES[key.name] ?? []).length > 0;
}

/**
 * The keys with an empty one below the one at `at`, and where it landed.
 *
 * Below means after everything that hangs under it, at its level — except
 * where there is no level to be at: under the top key, and under a place the
 * vocabulary put there, a key below it is a key inside it.
 */
export function added(keys: Key[], at: number): [Key[], number] {
	const inside = at === 0 || given(keys, at);
	const under = inside ? keys[at]! : holds(keys, at, keys[at]!.depth);

	// A word that says what stands in it is not ours to add to.
	if (fixed(under)) return [keys, at];

	const to = ends(keys, at);

	return [keys.toSpliced(to, 0, { name: "", depth: keys[at]!.depth + (inside ? 1 : 0) }), to];
}

/** The keys without this one, or anything under it. */
export function dropped(keys: Key[], at: number): [Key[], number] {
	// The top key is what everything else hangs under, so taking it out would
	// take the form out with it, and a place the vocabulary put there is not
	// ours to take out either.
	if (at === 0 || given(keys, at)) return [keys, at];

	return [keys.toSpliced(at, ends(keys, at) - at), at - 1];
}

/**
 * The keys with this one a level further in or out, carrying what is under it.
 *
 * A key moves to wherever there is already a key for it to hang under, and a
 * word that says what stands in it is not one of those — which is the whole
 * of it: there is nothing above the top key, nothing under the first key at a
 * level, and nothing to be added to a word the vocabulary has settled.
 */
export function shifted(keys: Key[], at: number, by = 1): [Key[], number] {
	if (at === 0 || given(keys, at)) return [keys, at];

	const was = keys[at]!.depth;
	const step = Math.sign(by);
	let depth = was;

	// A level the vocabulary put there is not a level to stand at, so the
	// move carries on past it until it finds one that is.
	for (let next = was + step; next > 0; next += step) {
		const under = holds(keys, at, next);

		if (under === undefined || under.depth < next - 1) break;
		if (!fixed(under)) {
			depth = next;
			break;
		}
	}

	if (depth === was) return [keys, at];

	const to = ends(keys, at);

	return [
		keys.map((key, where) =>
			where >= at && where < to ? { name: key.name, depth: key.depth + (depth - was) } : key,
		),
		at,
	];
}

/** A form with things standing in its places, which is what a statement is. */
interface Said {
	head: Written;
	args: Written[];
}

/**
 * The key here: the form it is, what it says with things standing in it, and
 * where the next key begins.
 *
 * The form and the saying are two answers because the key above needs both:
 * its places are the forms, and what stands at the bottom of them is one list.
 */
function at(keys: Key[], from: number): [Written, Said | null, number] {
	const { name, depth } = keys[from]!;
	const under: { form: Written; said: Said | null; value: Written }[] = [];
	let standing = false;
	let next = from + 1;

	// Everything deeper hangs under this key, and whatever is deeper again
	// hangs under those — which the same reading settles, one level down.
	while (next < keys.length && keys[next]!.depth > depth) {
		const value = keys[next]!.value;
		const [form, said, after] = at(keys, next);

		under.push({ form, said, value: value ? read(value) : { name: "" } });

		standing ||= Boolean(value);
		next = after;
	}

	if (under.length === 0) return [{ name }, null, next];

	// A function is its name standing over its input, which is what it was
	// before the vocabulary took it apart, and what it is written as again.
	if (name === "function" && under.length === 2 && nameOf(under[0]!.value) !== "") {
		const called = nameOf(under[0]!.value);
		const said = under[1]!.said;

		// The places are the input's own, which is its head where something
		// stands in them and the input itself where nothing does.
		const over = said === null ? under[1]!.form : said.head;
		const places = "name" in over ? [] : over.args;
		const form: Written =
			places.length === 0 ? { name: called } : { head: { name: called }, args: places };

		return [form, said === null ? null : { head: form, args: said.args }, next];
	}

	const roles = ROLES[name] ?? [];

	// A word says what its places are, so a key standing over exactly those
	// places is the word, and what is written is what stands inside them.
	if (roles.length === under.length && under.every((one, at) => nameOf(one.form) === roles[at])) {
		// What stands in a place is what the word stands over, however many
		// of them one place holds.
		const inside = under.flatMap(one => ("name" in one.form ? [one.form] : one.form.args));
		const over: Written = { head: { name }, args: inside };

		// The places are not written where nothing stands in them, and are
		// written out where something does, so the values have somewhere to
		// land — and what stands at the bottom of a place rises to this one.
		const bare = under.some(one => !("name" in one.form)) ? over : { name };
		const values = under.flatMap(one => (one.said === null ? [one.value] : one.said.args));

		if (!standing && under.every(one => one.said === null)) return [bare, null, next];

		return [bare, { head: over, args: values }, next];
	}

	// What this key is where it stands, for the key above to write in its
	// places: whatever stands further down stands where it is.
	const bare: Written = { head: { name }, args: under.map(one => one.said ?? one.form) };

	if (!standing) return [bare, null, next];

	// The places are written out for the values to have somewhere to land,
	// and then it all stands together, with the places putting each value
	// back where it goes.
	const places: Written = { head: { name }, args: under.map(one => one.form) };

	return [
		bare,
		{ head: places, args: flat(places, under.map(one => one.said ?? one.value)) },
		next,
	];
}
