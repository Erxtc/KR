import { db } from "../server/db/db";

const sweden = await db.entity("Sweden");
const population = await db.entity("population");
const swedenById = await db.entity(sweden.id);

console.log(sweden === swedenById);

const args = sweden.getArguments();
console.log(args);

sweden.argument(0);

for (const relation of sweden.relations()) {
	console.log(relation.relationType?.name);
}

for (const instance of population.instances()) {
	console.log(instance.arguments.length);
}

for (const entity of await db.search("swe")) {
	console.log(entity.name);
}
