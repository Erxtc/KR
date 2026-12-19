/**
 * What a statement is, written out: `∈(element, set)`.
 *
 * A str or a number is its own name. A relationship has no name of its own, so
 * it is its relation type over its arguments, each written out the same way.
 *
 * The arguments keep the order the relation puts them in. The order belongs to
 * the relation, not to the instance: `function(name, input)` says that the
 * first argument is the name and the second is the input, so an instance of it
 * needs no labels of its own. It also keeps a relation that is not symmetric
 * honest — `>(a, b)` and `>(b, a)` say different things.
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
	return `${relation}(${[...args].join(", ")})`;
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

/** The name a thing reads under, however deep its head goes. */
export function nameOf(written: Written): string {
	return "name" in written ? written.name : nameOf(written.head);
}

/**
 * The one spelling of a statement: whatever the relation already says is not
 * said again.
 *
 * A relation says what it stands over — `function(name, input)` — so the
 * argument in the first place *is* the name and needs no label of its own.
 * Labelling it anyway says nothing extra, so the label comes off:
 *
 *     function(name, input)(name(population), input(spain))
 *     function(name, input)(population, input(spain))
 *
 * Only a label over a single thing comes off. `input(region(spain), time(…))`
 * stands over two things, so it is not a label but a statement in its own
 * right, and it stays.
 */
export function dense(written: Written): Written {
	if ("name" in written) return written;

	const head = dense(written.head);
	const roles = "head" in head ? head.args.map(nameOf) : [];

	return {
		head,
		args: written.args.map((argument, at) => {
			const inner = dense(argument);

			return "head" in inner && inner.args.length === 1 && nameOf(inner.head) === roles[at]
				? inner.args[0]!
				: inner;
		}),
	};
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
