import { escaped, form } from "./key";

import { ROLES } from "./structure";

/**
 * Words written between the things they stand over.
 *
 * `a = b` is the statement `=(a, b)`: standing between is only where the word
 * is written, not what it says, so the notation is turned round here and the
 * ordinary reader takes it from there.
 *
 * A word counts as standing between things only with a space on either side,
 * which is what keeps `real-gdp` a name and `-5` a number. The leftmost word
 * is the outermost one, and what lies either side of it is read the same way
 * again, so `a = b ∧ c` is `=(a, ∧(b, c))`.
 */

/** The words the vocabulary knows, longest first so `≤` beats `<`. */
const WORDS = Object.keys(ROLES).sort((one, two) => two.length - one.length);

/** Where this word stands between things, at the top level. */
function standing(text: string, word: string): number[] {
	const found: number[] = [];
	let depth = 0;

	for (let at = 0; at < text.length; at += 1) {
		const letter = text[at]!;

		// A bracket spelled out is a letter, and so is whatever follows it.
		if (letter === "\\") at += 1;
		else if (letter === "(") depth += 1;
		else if (letter === ")") depth -= 1;
		else if (depth === 0 && text.startsWith(` ${word} `, at)) found.push(at);
	}

	return found;
}

export function between(text: string): string {
	let word = "";
	let first = text.length;

	// The word standing furthest to the left is the one the rest are inside.
	for (const one of WORDS) {
		const [at] = standing(text, one);

		if (at !== undefined && at < first) {
			word = one;
			first = at;
		}
	}

	if (word === "") return text;

	const parts: string[] = [];
	let from = 0;

	for (const at of standing(text, word)) {
		parts.push(text.slice(from, at));
		from = at + word.length + 2;
	}

	parts.push(text.slice(from));

	return form(escaped(word), parts.map(between));
}
