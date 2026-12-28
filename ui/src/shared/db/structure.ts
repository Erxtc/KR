export const ROLES: Record<string, string[]> = {
	function: ["name", "input"],
	/* What a function is given: one place holding as many entries as it has
	   inputs, which is why it is an object and not the function's own args. */
	input: [],
	predict: [],
	/* Who said something: a key, what it said, and that key's signature over
	   what it says. Saying is not part of a statement — it is said about it. */
	said: ["key", "statement", "signature"],
	"set": ["entities"],
	"list": ["entities"],
	"()": ["start", "end"],
	"(]": ["start", "end"],
	"[)": ["start", "end"],
	"[]": ["start", "end"],
	"unix_ms": [],
	"=": ["elements"],
	"≠": ["elements"],
	"≈": ["subject", "object"],
	"≤": ["subject", "object"],
	"≥": ["subject", "object"],
	">": ["subject", "object"],
	"<": ["subject", "object"],
	"∈": ["element", "set"],
	"∉": ["element", "set"],
	"⊆": ["subset", "superset"],
	"⇒": ["antecedent", "consequent"],
	"→": ["antecedent", "consequent"],
	"∧": ["elements"],
	"∨": ["elements"],
	"¬": ["value"],
	"𝔼": ["value", "given"],
	P: ["value", "given"],
	"~": ["variable", "distribution"],
	"^": ["base", "exponent"],
	argmax: ["over", "value"],
	argmin: ["over", "value"],
	"∀": ["over", "value"],
	"∃": ["over", "value"],
	"|": ["target", "condition"],
	inf: ["over", "value"],
	sup: ["over", "value"],
	"∑": ["over", "value"],
	exclusive: ["alternatives"],
	"∏": ["over", "value"],
	"×": ["set"],
	"+": ["set"],
	"-": ["list"],
	"÷": ["list"],
	ℤ: [],
	ℝ: [],
	ℕ: [],
};


export interface Reading {
	shown(value: string): string;

	typed(text: string): string;

	box: string;
}

function moment(value: string): string {
	const at = Number(value);

	if (!Number.isFinite(at) || Math.abs(at) < 1e9) return value;

	const iso = new Date(at).toISOString();

	return iso.endsWith("T00:00:00.000Z")
		? iso.slice(0, 10)
		: iso.slice(0, 16).replace("T", " ");
}

function instant(text: string): string {
	if (/^-?\d+$/.test(text)) return text;

	const zoned = /[zZ]|[+-]\d\d:?\d\d$/.test(text);
	const at = Date.parse(/[T ]/.test(text) && !zoned ? `${text}Z` : text);

	return Number.isNaN(at) ? text : String(at);
}

export const KIND: Record<string, Reading> = {
	unix_ms: { shown: moment, typed: instant, box: "datetime-local" },
};
