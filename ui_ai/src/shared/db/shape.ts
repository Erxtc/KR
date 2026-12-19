import type { Entity } from "./entity";
import type { Written } from "./key";

import { KIND, ROLES } from "./structure";
import { headName } from "./table";
import { write } from "./key";

/**
 * What a statement is a statement *of*, with nothing said yet.
 *
 * A role, and the roles under it. `function(input(region, unix_ms), name)` is
 * a shape; `function(input(region(spain), unix_ms(1767225200000)), name(gdp))`
 * is one thing of that shape. The shape is where the values stop: the
 * outermost names are what a row happens to say, and everything above them is
 * what every row of that kind says something about.
 *
 * So a shape is not a schema anyone declared. It is read back off whatever is
 * there, which is the only way a thing with no path and no order can be
 * grouped at all.
 */
export interface Shape {
	role: string;
	children: Shape[];
}

/** The shape itself, written the one way anything here is written. */
export function asWritten(shape: Shape): Written {
	return shape.children.length === 0
		? { name: shape.role }
		: { head: { name: shape.role }, args: shape.children.map(asWritten) };
}

/** Which shape this is. Arguments are a set, so the form sorts them. */
export function key(shape: Shape): string {
	return write(asWritten(shape));
}

/**
 * What a relation type says its arguments are, where it says anything.
 * `instance_of(entity, class)` says the first is the entity and the second is
 * the class, so an instance of it needs no labels of its own.
 */
export function places(entity: Entity): string[] {
	const type = entity.relationType;

	return type === null || !type.isRelation ? [] : type.arguments.map(one => headName(one));
}

/**
 * The shape of a statement: its head, and the role of each thing under it.
 *
 * The roles are the relation's own — `instance_of(entity, class)` has already
 * said that the first is the entity and the second is the class — so a row
 * carries nothing but values, and `instance_of(entity, class)(sweden, country)`
 * is read without anything being labelled twice.
 *
 * The shape stops at the values. Where an argument says something of its own,
 * what it says goes on under the role it stands in.
 */
export function shapeOf(entity: Entity): Shape {
	const args = entity.arguments;

	return {
		role: headName(entity),
		children: places(entity).flatMap((role, at) => {
			const argument = bare(args[at] ?? null, role);

			if (argument === null) return [];

			return [{ role, children: argument.isRelation ? shapeOf(argument).children : [] }];
		}),
	};
}

/**
 * What actually stands in a place, with any label taken off.
 *
 * A place the relation has already named needs no label of its own, but one
 * written anyway says nothing extra, so `name(population)` standing where the
 * name goes simply *is* `population` — the same rule identity goes by, so
 * what is read is what is hashed.
 *
 * Only a label over a single thing is a label. `input(region(spain), …)`
 * stands over two things and is a statement in its own right.
 */
function bare(entity: Entity | null, role: string): Entity | null {
	if (entity === null || !entity.isRelation) return entity;

	const args = entity.arguments;

	return args.length === 1 && headName(entity) === role ? args[0]! : entity;
}

/** How far down it goes: a bare head is 0, `function(input, name)` is 1. */
export function depth(shape: Shape): number {
	return shape.children.length === 0
		? 0
		: 1 + Math.max(...shape.children.map(depth));
}

/** The same shape read only this far down. */
export function truncate(shape: Shape, to: number): Shape {
	return {
		role: shape.role,
		children: to <= 0 ? [] : shape.children.map(child => truncate(child, to - 1)),
	};
}

/**
 * One path per leaf role — `['input', 'region']`. These are the properties the
 * shape has, and so the columns a table of it needs.
 */
export function paths(shape: Shape): string[][] {
	return shape.children.flatMap(child =>
		child.children.length === 0
			? [[child.role]]
			: paths(child).map(path => [child.role, ...path]),
	);
}

/**
 * A shape over these property paths — what a table of them would be a table of.
 * The inverse of `paths`, so what a column is is enough to say what adding one
 * would mean.
 */
export function shapeFrom(role: string, of: string[][]): Shape {
	const deeper = new Map<string, string[][]>();

	for (const path of of) {
		const [first, ...rest] = path;

		if (first === undefined) continue;

		const known = deeper.get(first) ?? [];

		if (rest.length > 0) known.push(rest);

		deeper.set(first, known);
	}

	// Where the vocabulary says what a name stands over, it says in which
	// order too: `function` takes a name and an input, in that order. Anything
	// it has never heard of keeps the order it came in.
	const known = ROLES[role] ?? [];
	const at = (child: Shape) => {
		const found = known.indexOf(child.role);

		return found < 0 ? known.length : found;
	};

	return {
		role,
		children: [...deeper.entries()]
			.map(([name, under]) => shapeFrom(name, under))
			.sort((left, right) => at(left) - at(right)),
	};
}

/** A statement together with the shape it turned out to have. */
export interface Of {
	entity: Entity;
	shape: Shape;
}

/** One kind of statement: a shape, what has it, and the shapes refining it. */
export interface Group {
	shape: Shape;
	of: Of[];
	children: Group[];
}

/**
 * These statements sorted into the shapes they have, read only `at` levels
 * down, with every shape that goes deeper grouped again underneath. So the
 * first level is the kinds of thing there are, and opening one says what more
 * some of them say.
 *
 * A group holds everything under it, deeper ones included: `function(input,
 * name)` is every function of an input and a name, and `function(input(region,
 * unix_ms), name)` is the ones that also say which region and when.
 */
export function group(of: Of[], at = 1): Group[] {
	const by = new Map<string, Group>();

	for (const one of of) {
		const shape = truncate(one.shape, at);
		const id = key(shape);
		const known = by.get(id) ?? { shape, of: [], children: [] };

		known.of.push(one);
		by.set(id, known);
	}

	for (const node of by.values()) {
		const deeper = node.of.filter(one => depth(one.shape) > at);

		node.children = deeper.length === 0 ? [] : group(deeper, at + 1);
	}

	return [...by.values()].sort((left, right) => (key(left.shape) < key(right.shape) ? -1 : 1));
}

/** The group with this shape, however deep it sits. */
export function pick(groups: Group[], id: string): Group | null {
	for (const node of groups) {
		if (key(node.shape) === id) return node;

		const found = pick(node.children, id);

		if (found !== null) return found;
	}

	return null;
}

/** Whatever stands in the place the relation keeps for that role. */
function under(entity: Entity, role: string): Entity | null {
	const at = places(entity).indexOf(role);

	return at < 0 ? null : bare(entity.arguments[at] ?? null, role);
}

/** Whatever fills this property, if the statement fills it at all. */
export function at(entity: Entity, path: string[]): Entity | null {
	let here: Entity | null = entity;

	for (const role of path) {
		if (here === null) return null;

		here = under(here, role);
	}

	return here;
}

/**
 * What it says for one of its properties: the value standing in that place. A
 * property that is itself divided says nothing here — its parts are properties
 * in their own right, and each of them is a column.
 */
export function valueOf(entity: Entity, path: string[]): string | null {
	const node = at(entity, path);

	return node === null || node.isRelation ? null : node.name;
}

/** The role a path ends in says how to read what is there. */
export function shown(path: string[], value: string | null): string {
	const kind = KIND[path[path.length - 1] ?? ""];

	return value === null ? "" : kind ? kind.shown(value) : value;
}

/** And how to read what someone typed back into it. */
export function typed(path: string[], text: string): string {
	const kind = KIND[path[path.length - 1] ?? ""];

	return kind ? kind.typed(text.trim()) : text.trim();
}

/** What kind of box to type it in. */
export function box(path: string[]): string {
	return KIND[path[path.length - 1] ?? ""]?.box ?? "text";
}

/**
 * A row of a shape: the shape standing as the relation, and under it nothing
 * but the values, each in the place the shape keeps for it —
 * `instance_of(entity, class)(sweden, country)`.
 *
 * A property left empty is not said at all, and since a place cannot be left
 * standing empty, the row is a row of the smaller shape instead: saying less
 * is saying something else, and it is a kind of its own.
 */
export function row(
	shape: Shape,
	value: (path: string[]) => string | null,
): { head: Written; args: Written[] } {
	const said = (path: string[]) => {
		const text = value(path);

		return text === null || text === "" ? null : text;
	};

	const only = shapeFrom(
		shape.role,
		paths(shape).filter(path => said(path) !== null),
	);

	const fill = (node: Shape, path: string[]): Written =>
		node.children.length === 0
			? { name: said(path)! }
			: {
					head: asWritten(node),
					args: node.children.map(child => fill(child, [...path, child.role])),
				};

	return {
		head: asWritten(only),
		args: only.children.map(child => fill(child, [child.role])),
	};
}
