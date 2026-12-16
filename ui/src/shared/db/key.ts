/**
 * What a statement is, written out: `∈(element, set)`.
 *
 * A str or a number is its own name. A relationship has no name of its own, so
 * it is its relation type over its arguments, each written out the same way.
 * The arguments are sorted, because a statement is the *set* of its arguments
 * and not a sequence of them — `∈(set, element)` and `∈(element, set)` are the
 * same thing said twice, and both come out as `∈(element, set)`.
 *
 * The hash of that text is its identity, so nothing about which rows a
 * database happens to hold enters into it: two copies that have never met
 * still agree on which statement this is. Byte for byte the text python
 * writes, in `kr.db.key`.
 */

/**
 * Whatever structures the form has to be escaped where it occurs inside a
 * name, or a name could imitate the structure around it — there is an entity
 * called `region, sweden`. The backslash goes first, so its own escape is not
 * escaped again.
 */
const structure = ["\\", ",", "(", ")"];

export function escaped(name: string): string {
	return structure.reduce(
		(text, character) => text.replaceAll(character, `\\${character}`),
		name,
	);
}

export function form(relation: string, args: Iterable<string>): string {
	return `${relation}(${[...args].sort().join(", ")})`;
}

function hex(buffer: ArrayBuffer): string {
	return [...new Uint8Array(buffer)]
		.map(byte => byte.toString(16).padStart(2, "0"))
		.join("");
}

/**
 * A statement read back out of its own notation. A leaf is a name; anything
 * else is a head standing over arguments, and the head can itself be an
 * application — `function(name, input)(name(population))` is a statement whose
 * relation type is a statement.
 */
export type Written = { name: string } | { head: Written; args: Written[] };

export class WrittenError extends Error {
	constructor(message: string, readonly at: number) {
		super(`${message} (at ${at + 1})`);
		this.name = "WrittenError";
	}
}

/** The inverse of `form`: what the text says, as a tree. */
export function parse(text: string): Written {
	let at = 0;

	const space = () => {
		while (text[at] === " ") at += 1;
	};

	/** Up to the next unescaped bracket or comma. */
	const name = (): string => {
		let out = "";

		while (at < text.length) {
			const character = text[at]!;

			if (character === "\\") {
				if (at + 1 >= text.length) throw new WrittenError("Nothing to escape", at);

				out += text[at + 1];
				at += 2;
				continue;
			}

			if (character === "(" || character === ")" || character === ",") break;

			out += character;
			at += 1;
		}

		return out.trim();
	};

	const one = (): Written => {
		space();

		let written: Written = { name: name() };

		// `f(a)(b)`: each bracket puts what came before it over its arguments.
		while (text[at] === "(") {
			at += 1;

			const args: Written[] = [];

			space();

			if (text[at] !== ")") {
				args.push(one());

				while (text[at] === ",") {
					at += 1;
					args.push(one());
				}
			}

			space();

			if (text[at] !== ")") throw new WrittenError("Expected a closing bracket", at);

			at += 1;
			written = { head: written, args };
		}

		space();

		return written;
	};

	const written = one();

	if (at < text.length) throw new WrittenError(`Unexpected ${text[at]}`, at);
	if ("name" in written && written.name === "") throw new WrittenError("Nothing to read", 0);

	return written;
}

/** The text again, written the one way it is written. */
export function write(written: Written): string {
	return "name" in written
		? escaped(written.name)
		: form(write(written.head), written.args.map(write));
}

/** What a statement is, as one short name for it. */
export async function statementKey(written: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(written),
	);

	return hex(digest);
}
