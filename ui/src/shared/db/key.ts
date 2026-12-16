/**
 * What a statement *is*: its relation type, and the set of its arguments.
 *
 * Order is not part of it — arguments are properties, not a sequence — so
 * moving one around does not change which statement it is. The index only
 * decides how it is read out.
 *
 * This is the same key python writes (`kr.db.key.statement_key`), so both
 * sides recognise the same statement and neither can state it twice.
 */

/** Ids are stored as plain hex; the key is written over the dashed form. */
function dashed(id: string): string {
	return [
		id.slice(0, 8),
		id.slice(8, 12),
		id.slice(12, 16),
		id.slice(16, 20),
		id.slice(20, 32),
	].join("-");
}

function hex(buffer: ArrayBuffer): string {
	return [...new Uint8Array(buffer)]
		.map(byte => byte.toString(16).padStart(2, "0"))
		.join("");
}

export async function statementKey(
	relationType: string,
	argumentIds: Iterable<string>,
): Promise<string> {
	const ids = [...argumentIds].map(dashed).sort();
	const canonical = `${dashed(relationType)}:${ids.join(",")}`;
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(canonical),
	);

	return hex(digest);
}
