import { nameOf } from "./key";
import type { Written } from "./key";

import { ROLES } from "./structure";

function shape(name: string, roles: string[]): Written {
	return { head: { name }, args: roles.map(role => ({ name: role })) };
}

/**
 * A word the vocabulary knows, as the form it already is.
 *
 * Its places are words as well, so each of them opens the same way: a
 * prediction is an interval, and an interval is a start and an end. A word
 * that reaches itself stops there — a vocabulary saying a word is made of
 * itself says nothing, and saying it forever says less.
 */
export function opened(name: string, above: readonly string[] = []): Written {
	const roles = ROLES[name] ?? [];

	if (roles.length === 0 || above.includes(name)) return { name };

	const inside = [...above, name];

	return { head: shape(name, roles), args: roles.map(role => opened(role, inside)) };
}

/** How many things stand at the bottom of a place. */
export function room(place: Written, above: readonly string[] = []): number {
	if (!("name" in place)) return place.args.reduce((all, one) => all + room(one, above), 0);

	const roles = ROLES[place.name] ?? [];

	if (roles.length === 0 || above.includes(place.name)) return 1;

	const inside = [...above, place.name];

	return roles.reduce((all, role) => all + room({ name: role }, inside), 0);
}

/**
 * A flat list of values put into the places it is for.
 *
 * A place says how many things stand in it — `[)` is a start and an end — so
 * `real_gdp(region, [), currency)(sweden, 2020, 2030, usd)` says where each
 * value goes by where it is, and no bracket has to say it a second time.
 */
export function spread(head: Written, values: Written[]): Written[] {
	if ("name" in head) return values;

	const places = head.args;

	// One value a place is already one value a place; anything that is not
	// one for every bottom place says nothing about which goes where.
	if (values.length === places.length) return values;
	if (values.length !== places.reduce((all, place) => all + room(place), 0)) return values;

	let at = 0;

	return places.map(place => {
		const taken = values.slice(at, (at += room(place)));

		if (taken.length === 1) return taken[0]!;

		// A place that names its own places keeps them. A word the vocabulary
		// knows already has places of its own, so what is written inside it is
		// what may stand there — `[)(unix_ms, unix_ms)` is an interval of
		// times — and the values fill the start and the end it brings, not the
		// kinds, which the head has said once already.
		const word = nameOf(place);
		const brought = ROLES[word] ?? [];

		return { head: brought.length === 0 ? place : { name: word }, args: taken };
	});
}

export function declared(one: Written): Written {
	// A word the vocabulary knows brings its places with it, and theirs with
	// them: `[)` is a start and an end whether or not anything stands in them
	// yet. It opens into the form it already was, so saying the word and
	// saying that form reach the same statement.
	if ("name" in one) return opened(one.name);

	const args = spread(one.head, one.args).map(declared);

	// A head that is itself a statement has already said what it is, and is
	// taken as written. This is also what makes reading twice the same as
	// reading once: what comes out of here has shapes for heads, so putting
	// it back in leaves it alone.
	if (!("name" in one.head)) return { head: one.head, args };

	const head = one.head.name;
	const roles = ROLES[head];

	// Not a word the vocabulary knows, so it is a function of its input. The
	// input is one place holding all of them, which is why it is an object
	// and not the arguments of the function itself.
	if (roles === undefined) {
		return {
			head: shape("function", ["name", "input"]),
			args: [{ name: head }, { head: { name: "input" }, args }],
		};
	}

	// A word with one place for as many things as it likes is given them all,
	// and the place is written out like any other: `a = b` is an `elements`
	// holding both, not an `=` holding two unnamed things.
	if (roles.length === args.length || roles.length === 1) {
		return { head: shape(head, roles), args };
	}

	// Anything else is a word given more or fewer than it has places for,
	// which says nothing about which of them is which.
	return { head: { name: head }, args };
}
