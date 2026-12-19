/**
 * Mathematics as it is ordinarily written, read into the one form.
 *
 *     P(wealth(X) > 0.8 | X ~ Population(spain), ℱ)
 *     P(>(wealth(X), 0.8), ∧(~(X, Population(spain)), ℱ))
 *
 * Those are the same statement. The second is the text its identity is taken
 * over — a relation standing in front of what it stands over — and the first is
 * how anybody actually writes it. Nothing is added here: an operator is moved
 * in front of its arguments, and that is the whole of it.
 *
 * So this is a reader, not a second notation. There is one writer, `write`,
 * and whatever you type comes back out of it spelt the one way, which is what
 * gets hashed. Reading is allowed to be generous because writing is not.
 *
 * `parse` stays the exact reader of that written form, since a stored name may
 * hold spaces and punctuation that mathematics would read as structure; what
 * is read back out of the database goes through that, and what a person types
 * goes through this.
 */

import { amount, numeric } from "./axis";
import { WrittenError, nameOf } from "./key";
import type { Written } from "./key";

/** The same operator, however it was typed. */
const SPELLING: Record<string, string> = {
	"<=": "≤",
	">=": "≥",
	"!=": "≠",
	"/=": "≠",
	"==": "=",
	"->": "→",
	"=>": "⇒",
	"&&": "∧",
	"||": "∨",
	"!": "¬",
	"*": "×",
	"/": "÷",
	"∼": "~",
	"⋅": "·",
	/* What a page sets has to be readable again: the minus and the bar it
	   shows are not the ones on a keyboard, and both have to come back in. */
	"−": "-",
	"∣": "|",
	/* Saying things are alternatives is saying it of them, so the symbol is
	   the word: `a ⊔ b` is `exclusive(a, b)`, written the way it reads. */
	"⊔": "exclusive",
};

/**
 * How tightly each operator holds what is beside it. Bigger binds first, so
 * `a ∧ b = c` is `a ∧ (b = c)` and `a + b × c` is `a + (b × c)`.
 */
const INFIX: Record<string, number> = {
	"|": 1,
	"⇒": 2,
	"→": 2,
	"∨": 3,
	exclusive: 3,
	"∧": 4,
	"=": 5,
	"≠": 5,
	"≈": 5,
	"<": 5,
	">": 5,
	"≤": 5,
	"≥": 5,
	"∈": 5,
	"∉": 5,
	"⊆": 5,
	"~": 5,
	"+": 6,
	"-": 6,
	"×": 7,
	"÷": 7,
	"·": 7,
	"^": 9,
};

/** What leans right: `a ⇒ b ⇒ c` is `a ⇒ (b ⇒ c)`. */
const RIGHT = new Set(["→", "⇒", "^"]);

/**
 * What does not care how it is bracketed, and so stands over as many things as
 * it was given rather than nesting in pairs: `a ∧ b ∧ c` is one `∧` of three.
 */
const FLAT = new Set(["∧", "∨", "+", "×", "exclusive"]);

/**
 * What runs over something, and how far its body reaches. A sum ends where a
 * sum ends — `∑_{…} a + b` is `(∑ a) + b` — while a quantifier takes the whole
 * claim, which is the way both are read on paper.
 */
const BIG: Record<string, number> = {
	"∑": 6,
	"∏": 6,
	argmax: 6,
	argmin: 6,
	inf: 6,
	sup: 6,
	"∀": 2,
	"∃": 2,
};

/** What starts or continues a name. `_` is one, so `birth_region` is a name. */
const WORD = /[\p{L}\p{N}_.'’]/u;

/** Two characters that mean one operator, tried before either alone. */
const DOUBLE = ["<=", ">=", "!=", "/=", "==", "->", "=>", "&&", "||"];

interface Token {
	text: string;
	at: number;
	/** Whether it is a name — a word is never an operator. */
	word: boolean;
}

/**
 * A number written out in full, or nothing if that is not a number.
 *
 * `1.4T`, `1.4e12` and `1400000000000` are one number, and the name it is
 * stored under is the number itself; otherwise the same quantity would be two
 * different things depending on how it was typed.
 */
function plain(text: string): string | null {
	const value = amount(text) ?? (numeric(text) ? Number(text) : undefined);

	if (value === undefined || !Number.isFinite(value)) return null;

	return Number.isInteger(value) ? BigInt(value).toString() : String(value);
}

/** The text as tokens: names, and everything else one piece at a time. */
function tokens(text: string): Token[] {
	const out: Token[] = [];
	let at = 0;

	const here = (from: number) =>
		from < text.length ? String.fromCodePoint(text.codePointAt(from)!) : "";

	while (at < text.length) {
		const character = here(at);

		if (/\s/.test(character)) {
			at += character.length;
			continue;
		}

		const two = text.slice(at, at + 2);

		if (DOUBLE.includes(two)) {
			out.push({ text: two, at, word: false });
			at += 2;
			continue;
		}

		if (!WORD.test(character)) {
			out.push({ text: character, at, word: false });
			at += character.length;
			continue;
		}

		const from = at;
		let word = "";

		while (at < text.length) {
			const next = here(at);
			const after = here(at + next.length);
			const last = [...word].at(-1) ?? "";

			if (WORD.test(next)) {
				word += next;
				at += next.length;
				continue;
			}

			// `euro-2028` is one name; `a - b` is a difference. A hyphen with a
			// word tight on both sides is spelling, anywhere else it is an
			// operator.
			if (next === "-" && WORD.test(last) && after !== "" && WORD.test(after)) {
				word += next;
				at += 1;
				continue;
			}

			// `Plan*` is Plan starred, where nothing follows the star; `a*b` is
			// a product.
			if (next === "*" && word !== "" && after !== "(" && !WORD.test(after)) {
				word += next;
				at += 1;
				continue;
			}

			break;
		}

		out.push({ text: word, at: from, word: true });
	}

	return out;
}

const leaf = (name: string): Written => ({ name });
const over = (name: string, args: Written[]): Written => ({ head: leaf(name), args });

/** Several things where one is wanted, taken together. */
const all = (args: Written[]): Written => (args.length === 1 ? args[0]! : over("∧", args));

/**
 * What the text says, as a statement.
 *
 * @throws {WrittenError} where it stops making sense, and at which character.
 */
export function maths(text: string): Written {
	const read = tokens(text);
	let at = 0;

	const peek = (ahead = 0): Token | undefined => read[at + ahead];
	const where = () => peek()?.at ?? text.length;

	/** The operator a token is, or nothing where it is a name. */
	const spelt = (token: Token | undefined): string | undefined =>
		token === undefined || token.word ? undefined : (SPELLING[token.text] ?? token.text);

	const expect = (character: string) => {
		if (peek()?.text !== character) {
			throw new WrittenError(`Expected ${character}`, where());
		}

		at += 1;
	};

	/** Comma-separated, up to the closing bracket. */
	const list = (close: string, hold: number): Written[] => {
		const out: Written[] = [];

		if (peek() === undefined || peek()!.text === close) return out;

		out.push(expression(hold));

		while (peek()?.text === ",") {
			at += 1;
			out.push(expression(hold));
		}

		return out;
	};

	/**
	 * What something stands over. A bar inside the brackets is what the rest of
	 * it is given: `P(a | b, c)` stands over `a`, and over `b ∧ c`.
	 */
	const args = (close: string): Written[] => {
		const before = list(close, 1);

		if (spelt(peek()) !== "|") return before;

		at += 1;

		const given = list(close, 1);

		if (given.length === 0) throw new WrittenError("Nothing after the bar", where());

		return [...before, all(given)];
	};

	/** What a `∑` runs over, which is written in brackets under it. */
	const bound = (name: string): Written => {
		const open = peek();

		if (open === undefined || (open.text !== "{" && open.text !== "(")) {
			throw new WrittenError(`Say what ${name} runs over, as ${name}_{x ∈ S}`, where());
		}

		at += 1;

		const close = open.text === "{" ? "}" : ")";
		const inside = list(close, 0);

		expect(close);

		if (inside.length === 0) throw new WrittenError(`Nothing under ${name}`, where());

		return all(inside);
	};

	/**
	 * `∑_{t = 2020}^{2050}` is a sum over a range, which is what it says: `t`
	 * in `2020` to `2050`. The two ends are how it is written, the membership
	 * is what it means.
	 */
	const spanned = (domain: Written, upper: Written, name: string): Written => {
		if ("head" in domain && "name" in domain.head && domain.head.name === "=" && domain.args.length === 2) {
			return over("∈", [domain.args[0]!, over("range", [domain.args[1]!, upper])]);
		}

		throw new WrittenError(`An upper end goes with a lower one, as ${name}_{t = 2020}^{2050}`, where());
	};

	/** `∑_{t ∈ ℕ} f(t)`: what it runs over, and what it says over it. */
	const big = (name: string): Written => {
		const domain = bound(name);
		const upper = peek()?.text === "^" ? ((at += 1), bound(name)) : null;

		return over(name, [
			upper === null ? domain : spanned(domain, upper, name),
			expression(BIG[name]!),
		]);
	};

	/** Whatever a head is put in front of, as many times as it is put there. */
	const applied = (head: Written): Written => {
		let out = head;

		for (;;) {
			const token = peek();

			if (token === undefined || token.word) return out;

			const close = token.text === "(" ? ")" : token.text === "[" ? "]" : null;

			if (close === null) return out;

			at += 1;

			const inside = args(close);

			expect(close);

			out = { head: out, args: inside };
		}
	};

	const operand = (): Written => {
		const token = peek();

		if (token === undefined) throw new WrittenError("Nothing to read", text.length);

		if (!token.word) {
			// Brackets on their own group what is in them; several things in
			// one bracket are several things.
			if (token.text === "(") {
				at += 1;

				const inside = list(")", 0);

				expect(")");

				if (inside.length === 0) throw new WrittenError("Nothing in the brackets", where());

				return inside.length === 1 ? inside[0]! : over("expression", inside);
			}

			// `{a, b}` is a set of them; `{t ∈ ℕ : p}` is the set of which of
			// them p holds for.
			if (token.text === "{") {
				at += 1;

				const inside = list("}", 0);
				const condition = peek()?.text === ":" ? ((at += 1), list("}", 0)) : [];

				expect("}");

				return over("set", [...inside, ...condition]);
			}

			// `[a, b]` is everything from one end to the other.
			if (token.text === "[") {
				at += 1;

				const ends = list("]", 0);

				expect("]");

				if (ends.length !== 2) {
					throw new WrittenError("A stretch is written [from, to]", token.at);
				}

				return over("range", ends);
			}

			const symbol = spelt(token)!;

			if (symbol === "¬") {
				at += 1;

				return over("¬", [expression(4)]);
			}

			if (symbol === "-") {
				at += 1;

				const value = expression(8);

				// Taking a number away from nothing is a negative number, not
				// an arithmetic.
				return "name" in value && numeric(value.name)
					? leaf(`-${value.name}`)
					: over("×", [leaf("-1"), value]);
			}

			if (BIG[symbol] !== undefined) {
				at += 1;

				// Written in front of brackets it simply stands over them, the
				// one way everything is written here.
				if (peek()?.text === "(") return applied(leaf(symbol));

				if (peek()?.text === "_") at += 1;

				return big(symbol);
			}

			// An operator put in front of what it stands over is the written
			// form itself: `=(a, b)` reads here as readily as `a = b`.
			if (peek(1)?.text === "(" && INFIX[symbol] !== undefined) {
				at += 1;

				return applied(leaf(symbol));
			}

			throw new WrittenError(`Nothing for ${token.text} to stand over`, token.at);
		}

		// `argmax_{…}` comes through as one word, since `_` is a letter here.
		const stem = token.text.endsWith("_") ? token.text.slice(0, -1) : "";

		if (BIG[stem] !== undefined) {
			at += 1;

			return big(stem);
		}

		at += 1;

		if (BIG[token.text] !== undefined && peek()?.text === "_") {
			at += 1;

			return big(token.text);
		}

		return applied(leaf(plain(token.text) ?? token.text));
	};

	/**
	 * Two things with an operator between them.
	 *
	 * A market reads as what it is about being drawn from it — `gdp(france,
	 * 2030) ~ pool([0, 5T], 10000)` — and that *is* the market: a pool over
	 * its subject, the stretch it is priced on and its depth. So writing it
	 * the way it reads reaches the same statement, rather than leaving a
	 * second spelling of the one market.
	 */
	const joined = (symbol: string, left: Written, right: Written): Written => {
		if (symbol === "~" && "head" in right && nameOf(right.head) === "pool" && right.args.length === 2) {
			return over("pool", [left, ...right.args]);
		}

		return FLAT.has(symbol) && "head" in left && "name" in left.head && left.head.name === symbol
			? { head: left.head, args: [...left.args, right] }
			: over(symbol, [left, right]);
	};

	/** Everything that binds more tightly than `hold`, as one thing. */
	const expression = (hold: number): Written => {
		let left = operand();

		for (;;) {
			const symbol = spelt(peek());

			if (symbol === undefined) return left;

			const power = INFIX[symbol];

			if (power === undefined || power <= hold) return left;

			at += 1;

			left = joined(symbol, left, expression(RIGHT.has(symbol) ? power - 1 : power));
		}
	};

	const written = expression(0);

	if (at < read.length) {
		throw new WrittenError(`Nothing to do with ${read[at]!.text}`, read[at]!.at);
	}

	return written;
}

/** What can be written, what it says, and what a button puts in. */
export interface Glyph {
	of: string;
	means: string;
	puts?: string;
}

export const GLYPHS: readonly { group: string; glyphs: readonly Glyph[] }[] = [
	{
		group: "says",
		glyphs: [
			{ of: "=", means: "comes to" },
			{ of: "≠", means: "is not" },
			{ of: "<", means: "is under" },
			{ of: ">", means: "is over" },
			{ of: "≤", means: "at most" },
			{ of: "≥", means: "at least" },
			{ of: "≈", means: "is about" },
		],
	},
	{
		group: "holds",
		glyphs: [
			{ of: "∧", means: "and" },
			{ of: "∨", means: "or" },
			{ of: "¬", means: "not" },
			{ of: "⇒", means: "then" },
			{ of: "|", means: "given" },
		],
	},
	{
		group: "markets",
		glyphs: [
			{ of: "~", means: "is drawn from" },
			{ of: "pool", means: "a market on it, over a stretch, at a depth", puts: " ~ pool([0, 1], 2500)" },
			{ of: "⊔", means: "either of these, never both" },
		],
	},
	{
		group: "among",
		glyphs: [
			{ of: "∈", means: "is in" },
			{ of: "∉", means: "is not in" },
			{ of: "⊆", means: "is within" },
			{ of: "{}", means: "the set of", puts: "{}" },
			{ of: "[a, b]", means: "from a to b", puts: "[]" },
			{ of: "ℕ", means: "counting numbers" },
			{ of: "ℤ", means: "whole numbers" },
			{ of: "ℝ", means: "any number" },
		],
	},
	{
		group: "over",
		glyphs: [
			{ of: "P", means: "the chance of", puts: "P( | )" },
			{ of: "𝔼", means: "what it comes to on average", puts: "𝔼[ | ]" },
			{ of: "∑", means: "the sum over", puts: "∑_{t ∈ ℕ} " },
			{ of: "∏", means: "the product over", puts: "∏_{t ∈ ℕ} " },
			{ of: "argmax", means: "where it is most", puts: "argmax_{x ∈ S} " },
			{ of: "argmin", means: "where it is least", puts: "argmin_{x ∈ S} " },
			{ of: "inf", means: "the least of", puts: "inf_{x ∈ S} " },
			{ of: "sup", means: "the greatest of", puts: "sup_{x ∈ S} " },
			{ of: "∀", means: "for every", puts: "∀_{x ∈ S} " },
			{ of: "∃", means: "there is one", puts: "∃_{x ∈ S} " },
			{ of: "ℱ", means: "everything known so far" },
		],
	},
	{
		group: "with",
		glyphs: [
			{ of: "+", means: "plus" },
			{ of: "−", means: "minus", puts: "-" },
			{ of: "×", means: "times" },
			{ of: "÷", means: "over" },
			{ of: "^", means: "to the power of" },
		],
	},
]
