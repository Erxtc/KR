export const ROLES: Record<string, string[] | null> = {
	function: ["name", "input"],
	"=": ["elements"],
	"≠": ["elements"],
	"()": ["elements"],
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
	/* Being drawn from something: `X ~ Population(spain)`. */
	"~": ["variable", "distribution"],
	"-": ["subject", "object"],
	"^": ["base", "exponent"],
	argmax: ["over", "value"],
	argmin: ["over", "value"],
	"∀": ["over", "value"],
	"∃": ["over", "value"],
	"|": ["target", "condition"],
	inf: ["over", "value"],
	sup: ["over", "value"],
	"∑": ["over", "value"],
	/* The alternatives, said to be exclusive: `a ⊔ b ⊔ c`. */
	exclusive: ["alternatives"],
	"∏": ["over", "value"],
	"÷": ["numerator", "denominator"],
	"×": null,
	"+": null,
	range: ["from", "to"],
	/* A pool is what it is about, the axis it is priced on, and its depth. */
	pool: ["on", "axis", "depth"],
	real: ["centre", "spread"],
	set: ["value"],
	expression: ["value"],
	ℤ: null,
	ℝ: null,
	ℕ: null,
};

/** How a value of some role is read, written, and typed back in. */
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
