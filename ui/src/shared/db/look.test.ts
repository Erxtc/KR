import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";

import { createDatabase, declared, dense, look, nameOf, read, say, schema, write } from "./index";
import type { Db, SqlValue } from "./index";

/** A database of its own, with nothing in it but what a test says. */
function fresh(): Db {
	const sqlite = new Database(":memory:");

	sqlite.exec(schema);

	return createDatabase({
		query: <T>(sql: string) => sqlite.query<T, SqlValue[]>(sql),
		exec: (sql: string) => sqlite.exec(sql),
	});
}

const GDP = String.raw`real_gdp(region, \[\), currency)`;
const WHERE = "0xabc0000000000000000";

async function world(): Promise<Db> {
	const db = fresh();

	await say(db, declared(read(`${GDP}(sweden, 2030, 2031, usd)`)));
	await say(db, declared(read(`${GDP}(norway, 2030, 2031, usd)`)));

	// A market is a statement that says what a prediction comes to, and where
	// it stands is a further thing said about that statement.
	const market = declared(read(`${GDP}(sweden, 2030, 2031, usd) = predict([])(0, 1000)`));

	await say(db, market);
	await say(db, declared({ head: { name: "at" }, args: [market, { name: WHERE }] }));

	return db;
}

test("what a statement is written as is what it is stored as", async () => {
	// A signature is over the form, and the form is read back out of the
	// rows, so what is signed is the whole structure and nothing else.
	const said = String.raw`${GDP}(sweden, 2030, 2031, usd) = predict(\[\))(100, 1000)`;
	const { entity } = await say(fresh(), declared(read(said)));

	expect(entity.form).toBe(write(dense(declared(read(said)))));
	expect(entity.form).toBe(
		String.raw`=(elements)(real_gdp(region, \[\), currency)(sweden, \[\)(start, end)(2030, 2031), usd), predict(\[\))(\[\)(start, end)(100, 1000)))`,
	);
});

test("one word reaches the name and the statements of that name", async () => {
	const found = await look(await world(), "real_gdp");

	expect(found.some(one => one.name === "real_gdp")).toBe(true);
	expect(found.some(one => one.name === null)).toBe(true);
});

test("another word is another thing it has to answer to", async () => {
	const found = await look(await world(), "real_gdp sweden");
	const forms = found.map(one => one.form);

	expect(forms.some(form => form.includes("sweden"))).toBe(true);
	expect(forms.some(form => form.includes("norway"))).toBe(false);
});

test("the markets are the ones that answer to predict as well", async () => {
	const db = await world();

	const all = await look(db, "real_gdp sweden");
	const found = await look(db, "real_gdp sweden predict");

	// Both the market and what is said about it mention every word, so a
	// market is the one that says what a prediction comes to.
	const markets = found.filter(one => nameOf(one.written) === "=");

	expect(markets.length).toBe(1);
	expect(found.length).toBeLessThan(all.length);

	// What the market is about, and the range it predicts over.
	expect(markets[0]!.argument(0)?.form).toContain("sweden");
	expect(markets[0]!.argument(1)?.form).toContain("0, 1000");
});

test("where a market stands is said about the market", async () => {
	const db = await world();

	const [market] = (await look(db, "real_gdp sweden predict")).filter(
		one => nameOf(one.written) === "=",
	);

	const said = (await db.find([market!])).filter(one => one.argument(0)?.name === "at");

	expect(said.length).toBe(1);
	expect(said[0]!.argument(1)?.argument(1)?.name).toBe(WHERE);
});

test("a word nothing answers to is nothing", async () => {
	expect(await look(await world(), "real_gdp nowhere_at_all")).toEqual([]);
	expect(await look(await world(), "   ")).toEqual([]);
});
