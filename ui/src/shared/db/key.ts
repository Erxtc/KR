import { createHash } from "node:crypto";


export function statementKey(
	relationTypeId: string,
	argumentIds: string[],
): string {
	const ids = argumentIds.map(id => id);
	console.log('argumentIds', argumentIds);

	const canonical = `${relationTypeId}:${ids.join(",")}`;

	return createHash("sha256")
		.update(canonical)
		.digest("hex");
}
