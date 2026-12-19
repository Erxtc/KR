import { KIND, ROLES } from "./structure";
import { short } from "./axis";
import type { Written } from "./key";

const SYMBOL: Record<string, { typst: string; math: string }> = {
	"=": { typst: "=", math: "=" },
	"≠": { typst: "!=", math: "≠" },
	"≤": { typst: "<=", math: "≤" },
	"≥": { typst: ">=", math: "≥" },
	">=": { typst: ">=", math: "≥" },
	"<=": { typst: "<=", math: "≤" },
	">": { typst: ">", math: ">" },
	"<": { typst: "<", math: "<" },
	"∈": { typst: "in", math: "∈" },
	"∉": { typst: "in.not", math: "∉" },
	"⊆": { typst: "subset.eq", math: "⊆" },
	"∀": { typst: "forall", math: "∀" },
	"∃": { typst: "exists", math: "∃" },
	"∧": { typst: "and", math: "∧" },
	"∨": { typst: "or", math: "∨" },
	"¬": { typst: "not", math: "¬" },
	"→": { typst: "->", math: "→" },
	"⇒": { typst: "=>", math: "⇒" },
	"|": { typst: "|", math: "∣" },
	"||": { typst: "or", math: "∨" },
	"𝔼": { typst: "bb(E)", math: "𝔼" },
	P: { typst: "P", math: "P" },
	"~": { typst: "tilde.op", math: "∼" },
	/* What is mutually exclusive is written as the disjoint join it is. */
	exclusive: { typst: "union.sq", math: "⊔" },
	pool: { typst: '"pool"', math: "pool" },
	"-": { typst: "-", math: "−" },
	ℱ: { typst: "cal(F)", math: "ℱ" },
	"≈": { typst: "approx", math: "≈" },
	"×": { typst: "times", math: "×" },
	"·": { typst: "dot.op", math: "⋅" },
	"∑": { typst: "sum", math: "∑" },
	"∏": { typst: "product", math: "∏" },
	ℤ: { typst: "ZZ", math: "ℤ" },
	ℝ: { typst: "RR", math: "ℝ" },
	ℕ: { typst: "NN", math: "ℕ" },
	argmax: { typst: 'op("arg max", limits: #true)', math: "arg max" },
	argmin: { typst: 'op("arg min", limits: #true)', math: "arg min" },
	inf: { typst: 'op("inf", limits: #true)', math: "inf" },
	sup: { typst: 'op("sup", limits: #true)', math: "sup" },
};

/** The two sides an operator reads, where it names them. */
function sides(operator: string): [string, string] {
	const roles = ROLES[operator];

	return roles != null && roles.length === 2 ? [roles[0]!, roles[1]!] : ["left", "right"];
}

/** The name at the bottom of a head chain. */
function head(written: Written): string {
	return "name" in written ? written.name : head(written.head);
}

/**
 * What a relation says it stands over, where it says anything.
 * `function(name, input)` says it; a bare `∈` says nothing of itself, so the
 * vocabulary says it instead; anything else stands over unnamed places.
 */
export function declared(written: { head: Written; args: Written[] }): string[] {
	return "head" in written.head
		? written.head.args.map(head)
		: (ROLES[head(written.head)] ?? []);
}

/**
 * Whatever fills one of these roles.
 *
 * A relation that says what it stands over — `function(name, input)` — fills
 * its roles by position and labels nothing. One that says nothing about itself
 * has to be read from labels instead. Either way the role is asked for by
 * name, never by counting.
 */
function role(places: string[], args: Written[], ...names: string[]): Written[] | null {
	// What fills a role is what it stands for, not the label it came in.
	const filling = (standing: Written, name: string) =>
		"head" in standing && head(standing.head) === name ? standing.args : [standing];

	for (const name of names) {
		const at = places.indexOf(name);
		const standing = at < 0 ? undefined : args[at];

		if (standing !== undefined) return filling(standing, name);
	}

	const found = args.find(argument => "head" in argument && names.includes(head(argument)));

	return found && "head" in found ? found.args : null;
}

/** The arguments filling none of these roles. */
function rest(places: string[], args: Written[], names: string[]): Written[] {
	return args.filter(
		(argument, at) =>
			!names.includes(places[at] ?? "") &&
			!("head" in argument && names.includes(head(argument))),
	);
}

/** A trailing star is the mathematician's star: `Plan*` is `Plan` starred. */
function starred(name: string): [string, string] | null {
	const match = /^(.+?)(\*+)$/.exec(name);

	return match === null ? null : [match[1]!, match[2]!];
}

const isNumber = (name: string) => /^-?\d+(\.\d+)?$/.test(name);

/** What reads as a chain of itself, however many things it stands over. */
const CHAINS = ["∧", "∨", "+", "×", "·", "=", "exclusive"];

type Render = (written: Written) => string;
type Rule = (args: Written[], of: Render) => string | null;

/** One set of rules per notation, over the same shapes. */
interface Notation {
	/** A name standing on its own. */
	leaf(name: string): string;
	/** A name in the place of an operator. */
	symbol(name: string): string;
	/** `head(a, b)`. */
	call(head: string, args: string[]): string;
	/** `left ∘ right`. */
	infix(operator: string, left: string, right: string): string;
	/** `argmax_{domain} body`. */
	under(operator: string, domain: string | null, body: string): string;
	/** `∑_{τ = 2020}^{2050} body`. */
	limits(operator: string, from: string, to: string, body: string): string;
	/** `[a, b]`: everything from one end to the other. */
	interval(from: string, to: string): string;
	/** `a` over `b`, set as a fraction. */
	fraction(top: string, bottom: string): string;
	/** `a` raised to `b`. */
	power(base: string, exponent: string): string;
	/** `𝔼[body ∣ given]`, or `P(body ∣ given)`. */
	bracket(operator: string, body: string, given: string | null, fence: "[]" | "()"): string;
	/** `{a, b}`. */
	braces(args: string[]): string;
	/** `{t ∈ ℕ : p}`. */
	builder(bound: string, condition: string): string;
	/** `(a)`. */
	round(args: string[]): string;
	/** `¬(a)`. */
	negate(operator: string, value: string, simple: boolean): string;
	/** Several readings side by side. */
	join(parts: string[]): string;
}

function render(written: Written, notation: Notation): string {
	const of = (part: Written) => render(part, notation);
	const join = (parts: Written[]) => notation.join(parts.map(of));

	if ("name" in written) return notation.leaf(written.name);

	const name = head(written.head);
	const args = written.args;

	const places = declared(written);

	/** Whatever the domain of a binder is: `∈(τ, …)` under a `∑`. */
	const domainOf = (args: Written[]) =>
		args.find(argument => "head" in argument && ["∈", "in", "domain"].includes(head(argument)));

	/**
	 * The two ends of a sum, where its domain is a range: `∈(τ, range(2020,
	 * 2050))` is read as `τ = 2020` below and `2050` above, the way a sum is
	 * written. Any other domain stays a domain and goes underneath whole.
	 */
	const ends = (domain: Written): [string, string] | null => {
		if (!("head" in domain)) return null;

		const bound = role(declared(domain), domain.args, "element");
		const over = role(declared(domain), domain.args, "set");
		const span = over?.length === 1 ? over[0]! : null;

		if (bound === null || span === null || !("head" in span) || head(span.head) !== "range") {
			return null;
		}

		const from = role(declared(span), span.args, "from");
		const to = role(declared(span), span.args, "to");

		if (from === null || to === null) return null;

		return [
			notation.infix("=", notation.join(bound.map(of)), notation.join(from.map(of))),
			notation.join(to.map(of)),
		];
	};

	/**
	 * What it is named, over what it takes: `function(name, input)` over
	 * `population` and `spain` reads as `population(spain)`. What it comes
	 * to is said about it from outside — `=(…, 100)` — not folded in.
	 */
	const applied = (): string | null => {
		const named = role(places, args, "name");

		if (named === null) return null;

		const input = role(places, args, "input");

		return input === null ? join(named) : notation.call(join(named), input.map(of));
	};

	const rules: Record<string, Rule> = {
		function: () => applied(),

		/** `a` raised to `b`, set the way it is written. */
		"^": () => {
			const base = role(places, args, "base");
			const exponent = role(places, args, "exponent");

			return base !== null && exponent !== null
				? notation.power(join(base), join(exponent))
				: args.length === 2
					? notation.power(of(args[0]!), of(args[1]!))
					: null;
		},

		/** A set of things, or — where something is bound — of which things. */
		set: () => {
			const bound = args.find(
				argument => "head" in argument && ["∈", "in"].includes(head(argument)),
			);
			const condition = args.filter(argument => argument !== bound);

			return bound === undefined || condition.length === 0
				? notation.braces(args.map(of))
				: notation.builder(of(bound), join(condition));
		},

		expression: () => notation.round(args.map(of)),

		/** A stretch of numbers reads as the stretch it is. */
		range: () => {
			const from = role(places, args, "from");
			const to = role(places, args, "to");

			return from && to ? notation.interval(join(from), join(to)) : null;
		},

		/**
		 * A market is a distribution, so it is written as one: what the market
		 * is about is drawn from it, and what the provider put up — the stretch
		 * it is priced on, and the depth standing behind it — is the market.
		 */
		pool: () => {
			const on = role(places, args, "on");
			const axis = role(places, args, "axis");
			const depth = role(places, args, "depth");

			if (!on || !axis || !depth) return null;

			return notation.infix(
				"~",
				join(on),
				notation.call(notation.leaf("pool"), [join(axis), join(depth)]),
			);
		},

		/** One thing over another, set the way it is written: as a fraction. */
		"÷": () => {
			const top = role(places, args, "numerator");
			const bottom = role(places, args, "denominator");

			if (top !== null && bottom !== null) {
				return notation.fraction(join(top), join(bottom));
			}

			return args.length === 2 ? notation.fraction(of(args[0]!), of(args[1]!)) : null;
		},

		"¬": () => {
			const value = role(places, args, "value") ?? args;

			return notation.negate("¬", join(value), value.length === 1 && "name" in value[0]!);
		},

		value: () => join(args),
		name: () => join(args),
		variable: () => join(args),
	};

	// A role that knows how to read its value reads it: a timestamp is a date.
	for (const [role, kind] of Object.entries(KIND)) {
		rules[role] = () => {
			const value = args.length === 1 && "name" in args[0]! ? args[0].name : null;

			return value === null || !/^-?\d+$/.test(value)
				? null
				: notation.call(of(written.head), [notation.leaf(kind.shown(value))]);
		};
	}

	for (const operator of ["=", "≠", "≈", "≤", "≥", ">=", "<=", ">", "<", "∈", "∉", "⊆", "→", "⇒", "∧", "∨", "|", "×", "·", "+", "-", "~", "exclusive"]) {
		rules[operator] = () => {
			const [left, right] = sides(operator);
			const named = [role(places, args, left), role(places, args, right)];

			if (named[0] && named[1]) {
				return notation.infix(operator, join(named[0]), join(named[1]));
			}

			// An operator that does not care how it is bracketed stands over as
			// many things as it was given, and reads as a chain of itself:
			// `∧(a, b, c)` is `a ∧ b ∧ c`.
			if (args.length > 2 && CHAINS.includes(operator)) {
				return args.map(of).reduce((before, after) => notation.infix(operator, before, after));
			}

			if (args.length !== 2) return null;

			// Nothing says which side is which, but something that calls itself
			// a value is what the other side comes to, so it stands on the
			// right: `gdp(region(spain)) = 1.4e12`, never the other way round.
			const answer = args.findIndex(
				argument => "head" in argument && ["value", "output"].includes(head(argument)),
			);
			const [left_, right_] = answer === 0 ? [args[1]!, args[0]!] : [args[0]!, args[1]!];

			return notation.infix(operator, of(left_), of(right_));
		};
	}

	// What it comes to on average, and how likely it is, are written the same
	// way: a name over what it is about, and what that is given.
	for (const [operator, fence] of [["𝔼", "[]"], ["P", "()"]] as const) {
		rules[operator] = () => {
			const given = role(places, args, "given", "|");

			return notation.bracket(
				operator,
				join(rest(places, args, ["given", "|"])),
				given && join(given),
				fence,
			);
		};
	}

	for (const operator of ["argmax", "argmin", "inf", "sup", "∀", "∃"]) {
		rules[operator] = () => {
			const domain = domainOf(args);

			return notation.under(
				operator,
				domain === undefined ? null : of(domain),
				join(args.filter(argument => argument !== domain)),
			);
		};
	}

	// A sum runs from one end of its domain to the other, where the domain has
	// ends; over the whole of it, where it does not.
	for (const operator of ["∑", "∏"]) {
		rules[operator] = () => {
			const domain = domainOf(args);
			const body = join(args.filter(argument => argument !== domain));
			const over = domain === undefined ? null : ends(domain);

			return over === null
				? notation.under(operator, domain === undefined ? null : of(domain), body)
				: notation.limits(operator, over[0], over[1], body);
		};
	}

	const read = rules[name]?.(args, of);

	return read ?? notation.call(of(written.head), args.map(of));
}

/**
 * A number as it reads: `5T` where that is exactly the same number, and
 * otherwise exactly what was written.
 */
function reads(name: string): string {
	const value = Number(name);

	return (String(value) === name ? short(value) : null) ?? name;
}

/** What you copy out: Typst maths. */
const typst: Notation = {
	leaf(name) {
		const symbol = SYMBOL[name]?.typst;

		if (symbol !== undefined) return symbol;
		if (isNumber(name)) return reads(name);

		const star = starred(name);

		if (star !== null) return `${typst.leaf(star[0])}^${star[1].length === 1 ? "*" : `(${star[1]})`}`;

		return name.length === 1 ? name : `"${name.replaceAll('"', '\\"')}"`;
	},

	symbol(name) {
		return SYMBOL[name]?.typst ?? `op("${name}")`;
	},

	call: (head, args) => `${head}(${args.join(", ")})`,
	interval: (from, to) => `[${from}, ${to}]`,
	infix: (operator, left, right) => `${left} ${typst.symbol(operator)} ${right}`,
	under: (operator, domain, body) =>
		`${typst.symbol(operator)}${domain === null ? "" : `_(${domain})`} ${body}`,
	limits: (operator, from, to, body) =>
		`${typst.symbol(operator)}_(${from})^(${to}) ${body}`,
	fraction: (top, bottom) => `frac(${top}, ${bottom})`,
	// Only something written in more than one piece needs holding together.
	power: (base, exponent) => `${/\s/.test(base) ? `(${base})` : base}^(${exponent})`,
	bracket: (operator, body, given, fence) =>
		`${typst.leaf(operator)}${fence[0]}${given === null ? body : `${body} | ${given}`}${fence[1]}`,
	braces: args => `{${args.join(", ")}}`,
	builder: (bound, condition) => `{${bound} : ${condition}}`,
	round: args => `(${args.join(", ")})`,
	negate: (operator, value, simple) =>
		`${typst.symbol(operator)} ${simple ? value : `(${value})`}`,
	join: parts => parts.join(", "),
};

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };

const escape = (value: string) =>
	[...value].map(character => ENTITIES[character] ?? character).join("");

/** What the browser sets: MathML, which needs no renderer of ours. */
const mathml: Notation = {
	leaf(name) {
		const symbol = SYMBOL[name]?.math;

		if (symbol !== undefined) {
			return /^[a-z ]+$/i.test(symbol)
				? `<mi mathvariant="normal">${escape(symbol)}</mi>`
				: `<mi>${escape(symbol)}</mi>`;
		}

		if (isNumber(name)) return `<mn>${escape(reads(name))}</mn>`;

		const star = starred(name);

		if (star !== null) {
			return `<msup>${mathml.leaf(star[0])}<mo>${escape(star[1])}</mo></msup>`;
		}

		return name.length === 1
			? `<mi>${escape(name)}</mi>`
			: `<mi mathvariant="normal">${escape(name)}</mi>`;
	},

	symbol(name) {
		const symbol = SYMBOL[name]?.math ?? name;

		return `<mo>${escape(symbol)}</mo>`;
	},

	call: (head, args) =>
		`<mrow>${head}<mo stretchy="false">(</mo>${args.join("<mo>,</mo>")}<mo stretchy="false">)</mo></mrow>`,

	interval: (from, to) =>
		`<mrow><mo stretchy="false">[</mo>${from}<mo>,</mo>${to}<mo stretchy="false">]</mo></mrow>`,

	infix: (operator, left, right) => `<mrow>${left}${mathml.symbol(operator)}${right}</mrow>`,

	under: (operator, domain, body) =>
		`<mrow>${domain === null
			? mathml.symbol(operator)
			: `<munder>${mathml.symbol(operator)}<mrow>${domain}</mrow></munder>`
		}<mspace width="0.17em"/>${body}</mrow>`,

	limits: (operator, from, to, body) =>
		`<mrow><munderover><mo largeop="true" movablelimits="false">${SYMBOL[operator]?.math ?? escape(operator)}</mo><mrow>${from}</mrow><mrow>${to}</mrow></munderover><mspace width="0.17em"/>${body}</mrow>`,

	fraction: (top, bottom) => `<mfrac><mrow>${top}</mrow><mrow>${bottom}</mrow></mfrac>`,

	power: (base, exponent) => `<msup><mrow>${base}</mrow><mrow>${exponent}</mrow></msup>`,

	bracket: (operator, body, given, fence) =>
		`<mrow>${mathml.leaf(operator)}<mo stretchy="false">${fence[0]}</mo>${body}${given === null ? "" : `<mo>∣</mo>${given}`
		}<mo stretchy="false">${fence[1]}</mo></mrow>`,

	braces: args => `<mrow><mo>{</mo>${args.join("<mo>,</mo>")}<mo>}</mo></mrow>`,

	builder: (bound, condition) =>
		`<mrow><mo>{</mo>${bound}<mo lspace="0.17em" rspace="0.17em">:</mo>${condition}<mo>}</mo></mrow>`,

	round: args => `<mrow><mo>(</mo>${args.join("<mo>,</mo>")}<mo>)</mo></mrow>`,

	negate: (operator, value, simple) =>
		`<mrow>${mathml.symbol(operator)}${simple ? value : `<mo stretchy="false">(</mo>${value}<mo stretchy="false">)</mo>`
		}</mrow>`,

	join: parts => parts.join("<mo>,</mo>"),
};

/**
 * A value standing in a place that knows how to read it reads that way: the
 * relation says the second thing is a `unix_ms`, so the number is a date
 * wherever it turns up. Done once over the whole statement, so every notation
 * reads the same thing.
 */
function read(written: Written): Written {
	if ("name" in written) return written;

	const where = declared(written);

	return {
		head: read(written.head),
		args: written.args.map((argument, at) => {
			const kind = KIND[where[at] ?? ""];

			return kind !== undefined && "name" in argument && /^-?\d+$/.test(argument.name)
				? { name: kind.shown(argument.name) }
				: read(argument);
		}),
	};
}

/** A statement as Typst maths, to copy into a document. */
export function toTypst(written: Written): string {
	return render(read(written), typst);
}

/**
 * A statement as MathML, for the browser to set. On its own it is set as a
 * block, the way a formula stands on a page; in a line of text — a cell of a
 * table — it is set inline, so it sits where the words are.
 */
export function toMathml(written: Written, display: "block" | "inline" = "block"): string {
	return `<math display="${display}">${render(read(written), mathml)}</math>`;
}
