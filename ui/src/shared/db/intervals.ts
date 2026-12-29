import { escaped, WrittenError } from "./key";

/**
 * Intervals, written the way intervals are written.
 *
 * `[a, b)` is the statement `[)(a, b)`: the brackets are the head's name, and
 * which bracket is at which end is the whole of what open and closed mean. So
 * there is nothing to add to the reader — the notation is turned round here
 * and the ordinary reader takes it from there.
 *
 * A bracket is an interval only where a term can begin. After a word, `(` is
 * the call it has always been: `real_gdp(…)` is a function, not an interval.
 */

/** The characters a term can follow. */
const BEFORE = new Set(["", "(", ",", "["]);

/** How many pieces splitting on top-level commas would give. */
function pieces(text: string): number {
	let depth = 0;
	let count = 1;

	for (const letter of text) {
		if (letter === "(" || letter === "[") depth += 1;
		else if (letter === ")" || letter === "]") depth -= 1;
		else if (letter === "," && depth === 0) count += 1;
	}

	return count;
}

/** Whether the character at `at` is spelled out rather than meant. */
function spelled(text: string, at: number): boolean {
	let from = at;

	while (from > 0 && text[from - 1] === "\\") from -= 1;

	// Every other backslash is itself escaped, so what is left over is what
	// escapes the character after it.
	return (at - from) % 2 === 1;
}

/** Where the bracket opened at `from` closes, or -1 if it never does. */
function closes(text: string, from: number): number {
	let depth = 0;

	for (let at = from; at < text.length; at += 1) {
		const letter = text[at]!;

		if (letter === "(" || letter === "[") depth += 1;
		else if (letter === ")" || letter === "]") {
			depth -= 1;

			if (depth === 0) return at;
		}
	}

	return -1;
}

/** `[a, b)` becomes `[\)(a, b)`, and everything else is left as it was. */
export function intervals(text: string): string {
	let out = "";
	let at = 0;

	while (at < text.length) {
		const letter = text[at]!;
		const before = text.slice(0, at).trimEnd().slice(-1);

		if ((letter !== "[" && letter !== "(") || !BEFORE.has(before)) {
			out += letter;
			at += 1;

			continue;
		}

		const end = closes(text, at);

		// A bracket spelled out is not a bracket, so there is nothing here
		// for this one to pair with: `[\)` is the name `[)`, not an interval.
		if (end !== -1 && spelled(text, end)) {
			out += letter;
			at += 1;

			continue;
		}

		const inner = end === -1 ? "" : text.slice(at + 1, end);

		// A pair with nothing between them is the word itself: `[)` is an
		// entity, and `[](a, b)` is that word standing over the start and the
		// end it brings, which is what an interval is anyway.
		if (end !== -1 && inner.trim() === "") {
			out += escaped(letter + text[end]!);
			at = end + 1;

			continue;
		}

		// An interval has two ends, and a bracket where a term begins is an
		// interval or it is a mistake. Letting it through unread is worse than
		// refusing it: a name may hold a bracket, so `[unix_ms, unix_ms` with
		// one bracket missing is a perfectly good name called `[unix_ms`, and
		// a typo would quietly become a word in the database.
		if (end === -1) throw new WrittenError(`${letter} never closes`, at);

		if (pieces(inner) !== 2) {
			throw new WrittenError(
				`An interval has a start and an end, so ${text.slice(at, end + 1)} is not one`,
				at,
			);
		}

		out += `${escaped(letter + text[end]!)}(${intervals(inner)})`;
		at = end + 1;
	}

	return out;
}
