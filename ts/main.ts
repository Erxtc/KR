import { db } from "../ui_ai/src/server/db/db";
import { Db, Entity, ROLES, say } from "../ui_ai/src/shared/db";

export async function entity(name: keyof typeof ROLES): Promise<{ entity: Entity; roles: string[] }> {
	const said = await say(db, { head: { name }, args: ROLES[name]?.map(role => ({ name: role })) })

	return { entity: await db.entity(name), roles: ROLES[name] ?? [] }
}


const given = await entity('|');

const eq = 'P(adult_sep(X) > 0.8 | birth_sep(X) < 0.2, X ~ Population(Spain))'
// P(adult_sep(X) > 0.8 | birth_sep(X) < 0.2, X ~ Population(Spain))

// variable(X)

function equation(equation: string) {

}

