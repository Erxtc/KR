import { createEffect, createMemo, createSignal } from 'solid-js'

import { db } from './db'

import { ROLES, declared, nameOf, numeric, statementKey, write } from '../shared/db'
import type { Written } from '../shared/db'

/** One row of the tree, which is one row of the database. */
interface Branch {
	/** Which levels above this one still have something below them. */
	lines: boolean[]
	/** Whether nothing follows this one under the same thing. */
	last: boolean
	depth: number
	/** The place it fills in the thing above it. */
	role: string
	/** What it reads as. */
	label: string
	/** The text its identity is taken over. */
	form: string
	/** A name is a row of its own; a statement is a row over other rows. */
	leaf: boolean
	/** Whether this very thing stood somewhere above already. */
	again: boolean
}

/**
 * A statement laid out as what the database holds.
 *
 * Every node is a row. A name is a row with a name; a statement is a row
 * pointing at the relation it is, and at its arguments in order. Something
 * that turns up twice is one row turned up twice, so the second time it is
 * marked rather than drawn again — the shape on the page is a tree, but what
 * is stored is the graph that tree folds out of.
 */
function branches(written: Written): Branch[] {
	const out: Branch[] = []
	const seen = new Set<string>()

	const walk = (node: Written, role: string, lines: boolean[], last: boolean, depth: number) => {
		const form = write(node)
		const again = seen.has(form)

		seen.add(form)
		out.push({ lines, last, depth, role, label: nameOf(node), form, leaf: 'name' in node, again })

		if ('name' in node || again) return

		const under: [string, Written][] = []

		// A relation that is itself a statement is a row like any other, and
		// this row points at it the way it points at its arguments.
		if ('head' in node.head) under.push(['relation', node.head])

		const places = declared(node)

		// One place for several things is one place each of them fills: every
		// argument of `∧` is an element of it.
		const place = (at: number) =>
			(places.length === 1 && node.args.length > 1 ? places[0] : places[at]) ?? ''

		node.args.forEach((argument, at) => under.push([place(at), argument]))

		const below = depth === 0 ? [] : [...lines, !last]

		under.forEach(([place, part], at) =>
			walk(part, place, below, at === under.length - 1, depth + 1),
		)
	}

	walk(written, '', [], true, 0)

	return out
}

/** Each distinct thing once, which is what a row is one of. */
function once(list: Branch[]): Branch[] {
	const kept = new Map<string, Branch>()

	for (const branch of list) if (!kept.has(branch.form)) kept.set(branch.form, branch)

	return [...kept.values()]
}

/** How a name reads: something said, a quantity, or a word for a thing. */
function sort(label: string): string {
	return ROLES[label] !== undefined ? 'symbol' : numeric(label) ? 'number' : 'word'
}

interface Props {
	/** What to lay out, or nothing while the text says nothing yet. */
	written: Written | null
}

export function Stored(props: Props) @{
	// What the database says about these rows: what each one's key is, and
	// which of them are already there. One answer is one change, so the page
	// never shows half of it. Rows are answered for by their own text, so an
	// answer about one statement says nothing about another's rows.
	const [answer, setAnswer] = createSignal({
		keys: new Map<string, string>(),
		here: new Set<string>(),
	})

	const tree = createMemo(() => (props.written === null ? [] : branches(props.written)))

	const distinct = createMemo(() => once(tree()))

	let asked = 0

	/**
	 * What each row's key is, and which of them are already rows. A name is
	 * asked for by name and a statement by its key, since that is what each of
	 * them is known by.
	 */
	async function look(written: Written | null) {
		const mine = (asked += 1)

		if (written === null) {
			setAnswer({ keys: new Map(), here: new Set() });

			return
		}

		// Worked out from what was handed in rather than from what is on the
		// page, so the answer is always about the question that was asked.
		const rows = once(branches(written))
		const found = new Map<string, string>()

		for (const row of rows) if (!row.leaf) found.set(row.form, await statementKey(row.form))

		const known = await db.entities(rows.map(row => found.get(row.form) ?? row.form))

		if (mine !== asked) return

		setAnswer({
			keys: found,
			here: new Set(rows.filter((_, at) => known[at] !== null).map(row => row.form)),
		})
	}

	createEffect(
		() => props.written,
		written => void look(written),
	)

	/**
	 * The tree with what is known about it already in it, as one list — so an
	 * answer changes the list, and the list is the whole of what is drawn.
	 */
	const rows = () => {
		const { keys, here } = answer()

		return tree().map(branch => ({
			...branch,
			key: keys.get(branch.form)?.slice(0, 6) ?? '',
			mark: branch.again ? 'again' : here.has(branch.form) ? 'dot here' : 'dot',
		}))
	}

	/**
	 * What the shape of it comes to, which is only ever about the text above:
	 * what each row's key is and whether it is already here is news that each
	 * row carries itself.
	 */
	const summary = () => {
		const kept = distinct()

		if (kept.length === 0) return 'Nothing readable yet.'

		const statements = kept.filter(branch => !branch.leaf).length

		return `${kept.length} rows · ${kept.length - statements} names · ${statements} statements`
	}

	<>
		<aside class='stored'>
			<h2>How it is stored</h2>

			<p class='count'>{summary()}</p>

			<div class='tree'>
				@for (const row of rows()) {
					<div class={row.again ? 'branch again' : 'branch'} title={row.form}>
						@for (const line of row.lines) {
							<span class={line ? 'guide on' : 'guide'} />
						}

						@if (row.depth > 0) {
							<span class={row.last ? 'elbow last' : 'elbow'} />
						}

						<span class='body'>
							@if (row.role !== '' && row.role !== row.label) {
								<span class='role'>{row.role}</span>
							}

							<span class={`chip ${row.leaf ? sort(row.label) : 'statement'}`}>{row.label}</span>

							@if (row.again) {
								<span class='note'>the same row</span>
							} @else {
								<span class={row.mark} />
							}

							<span class='key'>{row.key}</span>
						</span>
					</div>
				}
			</div>

			@if (rows().length > 0) {
				<p class='legend'>
					<span class='dot here' /> already a row · <span class='dot' /> made when you say it · a key is the
					start of what that row hashes to
				</p>
			}
		</aside>

		<style>
			.stored {
				position: sticky;
				top: 20px;
				padding: 16px 18px;
				border: 1px solid #eee;
				border-radius: 14px;
				background: #fcfcfd;
				font-family: system-ui, sans-serif;
			}

			h2 {
				margin: 0 0 10px;
				font-size: 13px;
				font-weight: 600;
				color: #555;
			}

			.quiet {
				margin: 0;
				color: #bbb;
				font-size: 12px;
			}

			.count {
				margin: 0 0 12px;
				color: #888;
				font-size: 12px;
			}

			.count b {
				color: #444;
				font-weight: 600;
			}

			.tree {
				overflow-x: auto;
				padding-bottom: 4px;
			}

			.branch {
				display: flex;
				align-items: stretch;
				min-height: 24px;
				white-space: nowrap;
			}

			.branch.again {
				opacity: 0.55;
			}

			/* The line that runs down past a thing with more below it. */
			.guide,
			.elbow {
				position: relative;
				flex: none;
				width: 13px;
			}

			.guide.on::before,
			.elbow::before {
				content: '';
				position: absolute;
				left: 0;
				top: 0;
				bottom: 0;
				border-left: 1px solid #e2e2ea;
			}

			/* The last thing under something turns the corner and stops. */
			.elbow.last::before {
				bottom: 50%;
			}

			.elbow::after {
				content: '';
				position: absolute;
				left: 0;
				top: 50%;
				width: 11px;
				border-top: 1px solid #e2e2ea;
			}

			.body {
				display: flex;
				align-items: center;
				gap: 7px;
				padding: 2px 0;
			}

			.role {
				color: #b4b4c0;
				font-size: 10px;
				letter-spacing: 0.04em;
				text-transform: uppercase;
			}

			.chip {
				padding: 1px 6px;
				border: 1px solid #ececf2;
				border-radius: 7px;
				background: white;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 11.5px;
				color: #333;
			}

			.chip.statement {
				border-color: #d8daff;
				background: #f3f4ff;
				color: #4b51c9;
				font-weight: 600;
			}

			.chip.symbol {
				border-color: #e2e2f6;
				color: #6a6ad0;
			}

			.chip.number {
				color: #1f7a63;
			}

			.dot {
				width: 5px;
				height: 5px;
				border: 1px solid #ccc;
				border-radius: 50%;
			}

			.dot.here {
				border-color: #2a8;
				background: #2a8;
			}

			.key {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 10px;
				color: #c0c0cc;
			}

			.note {
				color: #aaa;
				font-size: 10px;
			}

			.legend {
				display: flex;
				align-items: center;
				gap: 5px;
				flex-wrap: wrap;
				margin: 14px 0 0;
				color: #bbb;
				font-size: 10px;
				line-height: 1.6;
			}
		</style>
	</>
}
