import type { Entity } from "./entity";

/** One cell of a statement table: the text, and how many columns it covers. */
export interface Cell {
	text: string;
	span: number;
}

/**
 * The name to show for an entity. A relationship has none of its own, and its
 * relation type can again be an unnamed relationship, so this walks down the
 * chain to whatever is actually named.
 */
export function headName(entity: Entity, seen = new Set<string>()): string {
	if (entity.name !== null) return entity.name;

	const relationType = entity.relationType;

	if (relationType === null || seen.has(entity.id)) {
		return `Relationship ${entity.id.slice(0, 8)}`;
	}

	seen.add(entity.id);

	return headName(relationType, seen);
}

/**
 * What the table draws: a name, and the names under it. An entity is one of
 * these, and so is a statement being composed — so both render the same way.
 */
export interface Tree {
	text: string;
	children: Tree[];
}

/** An entity as a tree: what it is called, over its arguments. */
export function tree(entity: Entity): Tree {
	return {
		text: headName(entity),
		children: entity.isRelation ? entity.arguments.map(tree) : [],
	};
}

/** One column per leaf: the path from a child down to it. */
function columns(node: Tree): Tree[][] {
	const walk = (child: Tree, path: Tree[]): Tree[][] => {
		const here = [...path, child];

		return child.children.length === 0
			? [here]
			: child.children.flatMap(grandchild => walk(grandchild, here));
	};

	return node.children.flatMap(child => walk(child, []));
}

/**
 * A statement as a table: columns come from the leaves, rows from depth, and a
 * node spans the columns of the leaves below it.
 *
 *     function |( name | input         | output )
 *     function |( name | region | time | value  )
 *
 * A leaf has no table; it is just its name.
 */
export function rows(statement: Tree): Cell[][] {
	const paths = columns(statement);

	if (paths.length === 0) return [];

	const height = Math.max(...paths.map(path => path.length));
	const table: Cell[][] = [];

	for (let depth = 0; depth < height; depth++) {
		const row: Cell[] = [];
		let previous: Tree | null = null;

		for (const path of paths) {
			// A column with nothing this deep repeats its last node.
			const node = path[Math.min(depth, path.length - 1)]!;

			// The same node, carried across its columns, is one wide cell.
			if (previous === node) {
				row[row.length - 1]!.span += 1;
			} else {
				row.push({ text: node.text, span: 1 });
				previous = node;
			}
		}

		table.push(row);
	}

	return table;
}
