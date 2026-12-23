import type { Written } from "./key";

import { ROLES } from "./structure";

function shape(name: string, roles: string[]): Written {
	return { head: { name }, args: roles.map(role => ({ name: role })) };
}

export function declared(one: Written): Written {
	if ("name" in one) return one;

	const args = one.args.map(declared);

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

	// A head that takes as many arguments as it likes has no places to name:
	// `×` and `=` are given their arguments, not slots to fill.
	if (roles.length !== args.length) return { head: { name: head }, args };

	return { head: shape(head, roles), args };
}
