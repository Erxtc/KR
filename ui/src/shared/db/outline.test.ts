import { expect, test } from "bun:test";

import {
	added,
	declared,
	dense,
	dropped,
	intervals,
	outline,
	parse,
	read,
	shaped,
	shifted,
	write,
} from "./index";
import type { Key } from "./index";

/** The keys of this text, which every test here starts from. */
function keys(text: string): Key[] {
	const found = outline(parse(text));

	expect(found).not.toBeNull();

	return found!;
}

/** What these keys say, as text again. */
function text(found: Key[]): string {
	return write(shaped(found));
}

/** The keys of a function called `name`, with these in its input. */
function of(name: string, ...inside: Key[]): Key[] {
	return [
		{ name: "function", depth: 0 },
		{ name: "name", depth: 1, value: name },
		{ name: "input", depth: 1 },
		...inside.map(key => ({ ...key, depth: key.depth + 2 })),
	];
}

const STRUCT = "real_gdp(region, time_range, currency)";

/** Where the places of `STRUCT` start, under the function and its input. */
const PLACES = 3;

test("a form is its keys, and its keys are the form", () => {
	// A head the vocabulary does not know is a function of its input, here
	// as well as in the database, so that is what the keys say.
	expect(keys(STRUCT)).toEqual([
		{ name: "function", depth: 0 },
		{ name: "name", depth: 1, value: "real_gdp" },
		{ name: "input", depth: 1 },
		{ name: "region", depth: 2 },
		{ name: "time_range", depth: 2 },
		{ name: "currency", depth: 2 },
	]);

	expect(text(keys(STRUCT))).toBe(STRUCT);
});

test("a key inside a key is a key one level deeper", () => {
	const nested = "real_gdp(region, time_range(start, end), currency)";

	// A place that stands over places is a function of them as well, which is
	// what the database is told, so the keys say that too.
	expect(keys(nested).map(key => key.name)).toEqual([
		"function",
		"name",
		"input",
		"region",
		"function",
		"name",
		"input",
		"start",
		"end",
		"currency",
	]);

	expect(keys(nested).map(key => key.depth)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 2]);
	expect(text(keys(nested))).toBe(nested);
});

test("a key with no name is still a key", () => {
	expect(text(keys("real_gdp(region, , currency)"))).toBe("real_gdp(region, , currency)");
});

test("a form over a form is the values for its keys", () => {
	const said = String.raw`real_gdp(region, \[\), currency)(sweden, [\)(2030, 2031), usd)`;

	// `[)` brings a start and an end, and a value stands at the bottom of a
	// place, so the two numbers stand in them rather than over them.
	expect(outline(parse(intervals(said)))).toEqual(
		of(
			"real_gdp",
			{ name: "region", depth: 0, value: "sweden" },
			{ name: "[)", depth: 0 },
			{ name: "start", depth: 1, value: "2030" },
			{ name: "end", depth: 1, value: "2031" },
			{ name: "currency", depth: 0, value: "usd" },
		),
	);

	// The same thing again, spelled the one way it is spelled: the places
	// say which values are the interval's, so no bracket says it twice.
	expect(text(outline(parse(intervals(said)))!)).toBe(
		String.raw`real_gdp(region, \[\), currency)(sweden, 2030, 2031, usd)`,
	);
});

test("a value stands in the place of the key it is under", () => {
	const found = keys(STRUCT);

	found[PLACES]!.value = "sweden";
	found[PLACES + 1]!.value = "[2030, 2031)";

	// A place nobody has filled is a place with nothing in it, so the places
	// still line up with the keys they are for.
	expect(text(found)).toBe(
		String.raw`real_gdp(region, time_range, currency)(sweden, \[\)(2030, 2031), )`,
	);

	expect(outline(parse(intervals(text(found))))).toEqual(
		of(
			"real_gdp",
			{ name: "region", depth: 0, value: "sweden" },
			{ name: "time_range", depth: 0, value: String.raw`\[\)(2030, 2031)` },
			{ name: "currency", depth: 0, value: "" },
		),
	);
});

test("a known word's places are keys here as well as in the database", () => {
	expect(keys(String.raw`real_gdp(region, \[\), currency)`)).toEqual(
		of(
			"real_gdp",
			{ name: "region", depth: 0 },
			{ name: "[)", depth: 0 },
			{ name: "start", depth: 1 },
			{ name: "end", depth: 1 },
			{ name: "currency", depth: 0 },
		),
	);

	// Written back, a word brings those places with it, so they are not
	// written again — `[)` and `[)(start, end)` are the one statement.
	expect(text(keys(String.raw`real_gdp(region, \[\)(start, end), currency)`))).toBe(
		String.raw`real_gdp(region, \[\), currency)`,
	);
});

test("a flat list of values goes where the places say", () => {
	const said = String.raw`real_gdp(region, \[\), currency)(sweden, 2020, 2030, usd)`;

	// `[)` is a start and an end, so the two values after `sweden` are its.
	expect(outline(parse(intervals(said)))).toEqual(
		of(
			"real_gdp",
			{ name: "region", depth: 0, value: "sweden" },
			{ name: "[)", depth: 0 },
			{ name: "start", depth: 1, value: "2020" },
			{ name: "end", depth: 1, value: "2030" },
			{ name: "currency", depth: 0, value: "usd" },
		),
	);

	// And the database holds them in the places they stand in.
	expect(write(dense(declared(parse(intervals(said)))))).toBe(
		String.raw`real_gdp(region, \[\), currency)(sweden, \[\)(start, end)(2020, 2030), usd)`,
	);

	expect(text(outline(parse(intervals(said)))!)).toBe(said);
});

test("a value bracketed for its place is written flat again", () => {
	const nested = String.raw`real_gdp(region, \[\), currency)(sweden, \[\)(2020, 2030), usd)`;
	const flat = String.raw`real_gdp(region, \[\), currency)(sweden, 2020, 2030, usd)`;

	// Both say the same thing, so both read the same and are said the one way.
	expect(outline(parse(intervals(nested)))).toEqual(outline(parse(intervals(flat))));
	expect(text(outline(parse(intervals(nested)))!)).toBe(flat);
});

test("what may stand in a place is not what the place is called", () => {
	const said = String.raw`real_gdp(region, \[\)(unix_ms, unix_ms), currency)(sweden, 2030, 2031, usd)`;

	// `[)` says its places are a start and an end, so the times written in it
	// stand inside those places, and the values stand inside the times.
	expect(outline(read(said))).toEqual(
		of(
			"real_gdp",
			{ name: "region", depth: 0, value: "sweden" },
			{ name: "[)", depth: 0 },
			{ name: "start", depth: 1 },
			{ name: "unix_ms", depth: 2, value: "2030" },
			{ name: "end", depth: 1 },
			{ name: "unix_ms", depth: 2, value: "2031" },
			{ name: "currency", depth: 0, value: "usd" },
		),
	);

	// The kind is still said, once, by the head that says it.
	expect(write(dense(declared(read(said))))).toBe(
		String.raw`real_gdp(region, \[\)(unix_ms, unix_ms), currency)(sweden, \[\)(start, end)(2030, 2031), usd)`,
	);

	expect(write(shaped(outline(read(said))!))).toBe(said);
});

test("a place that names its own places is filled the same way", () => {
	const said = "real_gdp(region, time_range(start, end), currency)(sweden, 2020, 2030, usd)";

	expect(write(dense(declared(parse(said))))).toBe(
		"real_gdp(region, time_range(start, end), currency)(sweden, time_range(start, end)(2020, 2030), usd)",
	);

	expect(text(outline(parse(said))!)).toBe(said);
});

test("a word written between things stands over them", () => {
	const said = String.raw`real_gdp(region, \[\), currency)(sweden, 2030, 2031, usd) = 1000000000`;

	// One place for as many things as you like is still a place, and it is
	// written out like any other — what is signed is the whole of it.
	expect(write(dense(declared(read(said))))).toBe(
		String.raw`=(elements)(real_gdp(region, \[\), currency)(sweden, \[\)(start, end)(2030, 2031), usd), 1000000000)`,
	);

	// Values stand wherever they stand, however deep that is — the ones in
	// here are two levels down, inside what the word stands over.
	expect(write(shaped(outline(read(said))!))).toBe(
		String.raw`=(real_gdp(region, \[\), currency)(sweden, 2030, 2031, usd), 1000000000)`,
	);
});

test("the same word between more things is one list of them", () => {
	expect(write(read("a = b = c"))).toBe("=(a, b, c)");

	// A word is written between things only with a space on either side, so
	// a name keeps its dashes and a number keeps its sign.
	expect(write(read("real-gdp(a, -5)"))).toBe("real-gdp(a, -5)");
});

test("a value goes out with the key it stood in", () => {
	const found = keys(STRUCT);

	found[PLACES]!.value = "sweden";
	found[PLACES + 2]!.value = "usd";

	expect(text(dropped(found, PLACES)[0])).toBe("real_gdp(time_range, currency)(, usd)");
});

test("a word the vocabulary knows brings its places with it", () => {
	const said = declared(parse(String.raw`real_gdp(region, \[\), currency)`));

	// A bare `[)` is stored standing over the start and the end it brings.
	expect(write(dense(said))).toBe(
		String.raw`function(name, input)(real_gdp, input(region, \[\)(start, end)(start, end), currency))`,
	);

	// Reading it again reads the same thing, so what is stored is what was
	// read however many times it passes through.
	expect(write(dense(declared(said)))).toBe(write(dense(said)));
});

test("a place that is filled says what fills it", () => {
	const said = declared(parse(String.raw`real_gdp(region, \[\)(unix_ms, unix_ms), currency)`));

	expect(write(dense(said))).toBe(
		String.raw`function(name, input)(real_gdp, input(region, \[\)(start, end)(unix_ms, unix_ms), currency))`,
	);
});

test("a place that is a word is that word's structure", () => {
	// `predict` is an interval, and an interval is a start and an end, so a
	// prediction has two things at the bottom of it however it is written.
	expect(keys("predict")).toEqual([
		{ name: "predict", depth: 0 },
		{ name: "[]", depth: 1 },
		{ name: "start", depth: 2 },
		{ name: "end", depth: 2 },
	]);

	const said = "predict([])(10000000, 1000000000)";

	expect(keys(said)).toEqual([
		{ name: "predict", depth: 0 },
		{ name: "[]", depth: 1 },
		{ name: "start", depth: 2, value: "10000000" },
		{ name: "end", depth: 2, value: "1000000000" },
	]);

	// The places are written out for the values to have somewhere to land,
	// and nothing is written that the word would have brought anyway.
	expect(text(keys(said))).toBe(String.raw`predict(\[\])(10000000, 1000000000)`);
	expect(text(keys("predict"))).toBe("predict");

	expect(write(dense(declared(read(said))))).toBe(
		String.raw`predict(\[\])(\[\](start, end)(10000000, 1000000000))`,
	);
});

test("a form said over a form twice has no outline", () => {
	// Two sets of values and no saying which place either of them is for.
	expect(outline(parse("P(x, y)(z)"))).toBeNull();
	expect(outline(parse("real_gdp(region)(sweden)(twice)"))).toBeNull();
});

test("a key below the input goes inside it, at the end", () => {
	// The input is where the places of a function are, so a key below it is
	// a key inside it — there is no level beside a place the vocabulary put
	// there to be at.
	const [next, on] = added(keys(STRUCT), PLACES - 1);

	expect(on).toBe(PLACES + 3);
	expect(text(next)).toBe("real_gdp(region, time_range, currency, )");
});

test("a key below another goes beside it", () => {
	const [next, on] = added(keys(STRUCT), PLACES);

	expect(on).toBe(PLACES + 1);
	expect(text(next)).toBe("real_gdp(region, , time_range, currency)");
});

test("a key below one holding keys goes after the keys it holds", () => {
	// The second place is a function of a start and an end, so a key below it
	// goes after the whole of that, not inside it.
	const [next, on] = added(keys("real_gdp(region, time_range(start, end))"), PLACES + 1);

	expect(on).toBe(PLACES + 6);
	expect(text(next)).toBe("real_gdp(region, time_range(start, end), )");
});

test("taking a key out takes out what hangs under it", () => {
	const [next] = dropped(
		keys("real_gdp(region, time_range(start, end), currency)"),
		PLACES + 1,
	);

	expect(text(next)).toBe("real_gdp(region, currency)");
});

test("what the vocabulary put there cannot be taken out", () => {
	const found = keys(STRUCT);

	// The top key, the name of the function, and its input: none of them are
	// anyone's to take out.
	for (const at of [0, 1, 2]) expect(dropped(found, at)[0]).toBe(found);
});

test("a key moved in hangs under the key above it", () => {
	const [next, on] = shifted(keys(STRUCT), PLACES + 1);

	expect(on).toBe(PLACES + 1);
	expect(text(next)).toBe("real_gdp(region(time_range), currency)");
});

test("a key moved out comes out past what the vocabulary put there", () => {
	const found = keys("real_gdp(region, time_range(start, end))");

	// `end` sits inside the input of the function that `time_range` is, so
	// coming out one level means coming out two: a function and its input
	// are not levels anyone stands at.
	const [next] = shifted(found, found.length - 1, -1);

	expect(text(next)).toBe("real_gdp(region, time_range(start), end)");
});

test("nothing moves under a word that says what stands in it", () => {
	const found = keys(STRUCT);

	// The first place has nothing above it but the input, and out of the
	// input is into the function, which says what stands in it.
	expect(shifted(found, PLACES)[0]).toBe(found);
	expect(shifted(found, PLACES, -1)[0]).toBe(found);

	// And what the vocabulary put there does not move at all.
	for (const at of [0, 1, 2]) expect(shifted(found, at)[0]).toBe(found);
});

test("interval notation is a key like any other", () => {
	const found = outline(parse(intervals("real_gdp(region, [1990, 2020), currency)")))!;

	expect(found.map(key => key.name)).toEqual([
		"function",
		"name",
		"input",
		"region",
		"[)",
		"start",
		"1990",
		"end",
		"2020",
		"currency",
	]);

	// Written out it says the same thing, and reading it says it again — a
	// key named `[)` is a name, so it must not read back as the notation it
	// was written from.
	expect(text(found)).toBe(String.raw`real_gdp(region, \[\)(1990, 2020), currency)`);
	expect(outline(parse(intervals(text(found))))).toEqual(found);
});

test("a bracket spelled out is not a bracket", () => {
	// Nothing here for the `[` to pair with, so `[)` is just an entity — one
	// the vocabulary knows, so it brings a start and an end with it.
	expect(outline(parse(intervals(String.raw`real_gdp(region, [\), currency)`)))).toEqual(
		of(
			"real_gdp",
			{ name: "region", depth: 0 },
			{ name: "[)", depth: 0 },
			{ name: "start", depth: 1 },
			{ name: "end", depth: 1 },
			{ name: "currency", depth: 0 },
		),
	);

	// Every other backslash escapes the one before it, so this `)` is meant.
	expect(() => intervals(String.raw`real_gdp(region, [\\), currency)`)).toThrow();
});

test("a name that means something else is still only a name", () => {
	for (const name of ["[)", "(]", "[]", "a, b", "f(x)", "\\"]) {
		const found: Key[] = [{ name: "f", depth: 0 }, { name, depth: 1 }];

		// The text says the name, whatever else the characters in it mean. A
		// word the vocabulary knows comes back with its places, which the same
		// text says again, so the round trip is the text and not the keys.
		expect(text(outline(parse(intervals(text(found))))!)).toBe(text(found));
	}
});

test("every change is a form again", () => {
	let found = keys(STRUCT);

	for (const [at, by] of [
		[PLACES - 1, 0],
		[PLACES + 1, 1],
		[PLACES, 0],
		[PLACES + 3, 0],
	] as const) {
		found = by === 0 ? added(found, at)[0] : shifted(found, at, by)[0];

		// Reading the text back says the same thing. It need not say it with
		// the same keys: a place put inside another is a function of it, and
		// the keys only learn that when the text is read again.
		expect(text(outline(parse(text(found)))!)).toBe(text(found));
	}
});
