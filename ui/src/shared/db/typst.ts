import { ROLES } from "./structure";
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
	ℤ: { typst: "ZZ", math: "ℤ" },
	ℝ: { typst: "RR", math: "ℝ" },
	ℕ: { typst: "NN", math: "ℕ" },
	argmax: { typst: 'op("arg max", limits: #true)', math: "arg max" },
	argmin: { typst: 'op("arg min", limits: #true)', math: "arg min" },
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

/** The arguments of whichever argument fills one of these roles. */
function role(args: Written[], ...names: string[]): Written[] | null {
	const found = args.find(argument => "head" in argument && names.includes(head(argument)));

	return found && "head" in found ? found.args : null;
}

/** The arguments filling none of these roles. */
function rest(args: Written[], names: string[]): Written[] {
	return args.filter(argument => !("head" in argument && names.includes(head(argument))));
}

/** A trailing star is the mathematician's star: `Plan*` is `Plan` starred. */
function starred(name: string): [string, string] | null {
	const match = /^(.+?)(\*+)$/.exec(name);

	return match === null ? null : [match[1]!, match[2]!];
}

const isNumber = (name: string) => /^-?\d+(\.\d+)?$/.test(name);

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
	/** `𝔼[body ∣ given]`. */
	bracket(operator: string, body: string, given: string | null): string;
	/** `{a, b}`. */
	braces(args: string[]): string;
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

	const rules: Record<string, Rule> = {
		/**
		 * What it is named, over what it takes, giving what it gives:
		 * `function(name(population), input(spain), output(100))` reads as
		 * `population(spain) = 100`.
		 */
		function: () => {
			const named = role(args, "name");

			if (named === null) return null;

			const input = role(args, "input");
			const output = role(args, "output", "value");
			const applied = input === null ? join(named) : notation.call(join(named), input.map(of));

			return output === null
				? applied
				: notation.infix("=", applied, join(output));
		},

		"𝔼": () => {
			const given = role(args, "given", "|");

			return notation.bracket("𝔼", join(rest(args, ["given", "|"])), given && join(given));
		},

		set: () => notation.braces(args.map(of)),
		expression: () => notation.round(args.map(of)),

		"¬": () => {
			const value = role(args, "value") ?? args;

			return notation.negate("¬", join(value), value.length === 1 && "name" in value[0]!);
		},

		value: () => join(args),
		name: () => join(args),
		variable: () => join(args),
	};

	for (const operator of ["=", "≠", "≤", "≥", ">=", "<=", ">", "<", "∈", "∉", "⊆", "→", "⇒", "∧", "∨", "|"]) {
		rules[operator] = () => {
			const [left, right] = sides(operator);
			const named = [role(args, left), role(args, right)];

			if (named[0] && named[1]) {
				return notation.infix(operator, join(named[0]), join(named[1]));
			}

			return args.length === 2 ? notation.infix(operator, of(args[0]!), of(args[1]!)) : null;
		};
	}

	for (const operator of ["argmax", "argmin", "∀", "∃"]) {
		rules[operator] = () => {
			const domain = args.find(
				argument => "head" in argument && ["∈", "in", "domain"].includes(head(argument)),
			);

			return notation.under(
				operator,
				domain === undefined ? null : of(domain),
				join(args.filter(argument => argument !== domain)),
			);
		};
	}

	const read = rules[name]?.(args, of);

	return read ?? notation.call(of(written.head), args.map(of));
}

/** What you copy out: Typst maths. */
const typst: Notation = {
	leaf(name) {
		const symbol = SYMBOL[name]?.typst;

		if (symbol !== undefined) return symbol;
		if (isNumber(name)) return name;

		const star = starred(name);

		if (star !== null) return `${typst.leaf(star[0])}^${star[1].length === 1 ? "*" : `(${star[1]})`}`;

		return name.length === 1 ? name : `"${name.replaceAll('"', '\\"')}"`;
	},

	symbol(name) {
		return SYMBOL[name]?.typst ?? `op("${name}")`;
	},

	call: (head, args) => `${head}(${args.join(", ")})`,
	infix: (operator, left, right) => `${left} ${typst.symbol(operator)} ${right}`,
	under: (operator, domain, body) =>
		`${typst.symbol(operator)}${domain === null ? "" : `_(${domain})`} ${body}`,
	bracket: (operator, body, given) =>
		`${typst.symbol(operator)}[${given === null ? body : `${body} | ${given}`}]`,
	braces: args => `{${args.join(", ")}}`,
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

		if (isNumber(name)) return `<mn>${escape(name)}</mn>`;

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

	infix: (operator, left, right) => `<mrow>${left}${mathml.symbol(operator)}${right}</mrow>`,

	under: (operator, domain, body) =>
		`<mrow>${domain === null
			? mathml.symbol(operator)
			: `<munder>${mathml.symbol(operator)}<mrow>${domain}</mrow></munder>`
		}<mspace width="0.17em"/>${body}</mrow>`,

	bracket: (operator, body, given) =>
		`<mrow>${mathml.symbol(operator)}<mo stretchy="false">[</mo>${body}${given === null ? "" : `<mo>∣</mo>${given}`
		}<mo stretchy="false">]</mo></mrow>`,

	braces: args => `<mrow><mo>{</mo>${args.join("<mo>,</mo>")}<mo>}</mo></mrow>`,
	round: args => `<mrow><mo>(</mo>${args.join("<mo>,</mo>")}<mo>)</mo></mrow>`,

	negate: (operator, value, simple) =>
		`<mrow>${mathml.symbol(operator)}${simple ? value : `<mo stretchy="false">(</mo>${value}<mo stretchy="false">)</mo>`
		}</mrow>`,

	join: parts => parts.join("<mo>,</mo>"),
};

/** A statement as Typst maths, to copy into a document. */
export function toTypst(written: Written): string {
	return render(written, typst);
}

/** A statement as MathML, for the browser to set. */
export function toMathml(written: Written): string {
	return `<math display="block">${render(written, mathml)}</math>`;
}
