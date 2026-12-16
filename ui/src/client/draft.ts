import { createSignal } from "solid-js";

import { headName, tree } from "../shared/db";
import type { Db, Entity, Tree } from "../shared/db";

export interface Node {
	key: string;
	entity: Entity;
	children: Node[];
}

let count = 0;

export function node(entity: Entity, children: Node[] = []): Node {
	return { key: `node-${++count}`, entity, children };
}

/** An entity opened up for editing: a statement becomes its own draft. */
export function unfold(entity: Entity): Node {
	const relationType = entity.isRelation ? entity.relationType : null;

	return relationType
		? node(relationType, entity.arguments.map(unfold))
		: node(entity);
}

export function find(root: Node, key: string): Node | null {
	if (root.key === key) return root;

	for (const child of root.children) {
		const found = find(child, key);

		if (found) return found;
	}

	return null;
}

/** Put a node among children, before one of them, or last. */
function into(children: Node[], child: Node, before: string | null): Node[] {
	const at = before === null ? -1 : children.findIndex(node => node.key === before);

	return at < 0
		? [...children, child]
		: [...children.slice(0, at), child, ...children.slice(at)];
}

function change(root: Node, parent: string, edit: (children: Node[]) => Node[]): Node {
	return {
		...root,
		children: root.key === parent
			? edit(root.children)
			: root.children.map(child => change(child, parent, edit)),
	};
}

/** Take a node out of the tree, wherever it sits. */
export function detach(root: Node, key: string): Node {
	return {
		...root,
		children: root.children
			.filter(child => child.key !== key)
			.map(child => detach(child, key)),
	};
}

export function insert(root: Node, parent: string, child: Node, before: string | null): Node {
	return change(root, parent, children => into(children, child, before));
}

/** Move a node under a new parent. A node cannot be put inside itself. */
export function move(root: Node, key: string, parent: string, before: string | null): Node {
	const moving = find(root, key);

	if (!moving || key === parent || find(moving, parent)) return root;

	return insert(detach(root, key), parent, moving, before);
}

/** The draft as the table reads it, so it renders like any other statement. */
export function shape(draft: Node): Tree {
	return draft.children.length === 0
		? tree(draft.entity)
		: { text: headName(draft.entity), children: draft.children.map(shape) };
}

/** State the draft, arguments first — each one has to exist to be named. */
export async function commit(draft: Node, db: Db): Promise<Entity> {
	if (draft.children.length === 0) return draft.entity;

	const args: Entity[] = [];

	for (const child of draft.children) args.push(await commit(child, db));

	return db.statement(draft.entity, args);
}

/** Every entity named anywhere in a draft. */
export function entities(draft: Node): Entity[] {
	return [draft.entity, ...draft.children.flatMap(entities)];
}

/** The draft written out in one line: `function(name(population))`. */
export function phrase(draft: Node): string {
	const head = headName(draft.entity);

	return draft.children.length === 0
		? head
		: `${head}(${draft.children.map(phrase).join(", ")})`;
}

/**
 * The same tree read as a question instead of an assertion: what each argument
 * already is, if it is anything. Nothing is written. A `null` means nobody has
 * stated that part as one thing — then its names are asked for separately.
 */
export async function resolve(draft: Node, db: Db): Promise<Entity | null> {
	if (draft.children.length === 0) return draft.entity;

	const args: Entity[] = [];

	for (const child of draft.children) {
		const found = await resolve(child, db);

		if (!found) return null;

		args.push(found);
	}

	return db.lookup(draft.entity, args);
}

/** What is being dragged: an entity from the list, or a node already placed. */
export type Drag = { entity: Entity } | { key: string };

export const [dragging, setDragging] = createSignal<Drag | null>(null);
