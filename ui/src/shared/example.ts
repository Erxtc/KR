import { createDatabase } from "./db";

const database = createDatabase(db);

// Get entities
const sweden = database.entity("Sweden");
const population = database.entity("population");

// Get a relationship
const relation = database.relation(
	relationType,
	[sweden, population],
);

// Access arguments
const country = relation.argument(0);
const property = relation.argument("property");

// Access entity data
console.log(country?.name);
console.log(country?.definition);
console.log(property?.name);

// Access all arguments
for (const argument of relation.arguments) {
	console.log(argument.name);
}

