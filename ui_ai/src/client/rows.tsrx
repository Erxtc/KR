import { createMemo, createSignal } from 'solid-js'

import { Compose } from './Compose.tsrx'
import { db } from './db'

import { box, compare, depth, group, key, numeric, parse, paths, pick, row, say, shapeFrom, shapeOf, shown, toMathml, typed, valueOf } from '../shared/db'
import type { Entity, Group, Of } from '../shared/db'

/** One property of a kind of statement, and so one column of its table. */
interface Column {
	id: string
	path: string[]
	label: string
}

/** One statement in the table: what it says, under each property. */
interface Line {
	of: Of
	cells: Record<string, string>
	values: Record<string, string>
	math: string
}

/** Paths are joined on something no name can hold. */
const SEPARATOR = '\u0000'

/** The column that is the statement itself, which every kind has. */
const STATEMENT = '\u0000written'

const examples = [
	[
		'the first country under 0.2',
		'=(left(c*), right(argmin(∈(element(c), set(countries)), value(inf(set(∈(element(t), set(ℕ)), ∧(≥(subject(t), object(2020)), <(subject(function(input, name)(input(region(c), unix_ms(t)), name(gini_index))), object(0.2)))))))))',
	],
] as const

/**
 * Finding things by what they are. A name is picked, the kinds of statement
 * made of it are read off whatever is there, and one kind is a table: a column
 * for every property, a row for everything that has them.
 */
export function RowsPage() @{
	const [query, setQuery] = createSignal('')
	const [results, setResults] = createSignal<Entity[]>([])
	const [picked, setPicked] = createSignal<Entity | null>(null)
	const [found, setFound] = createSignal<Of[]>([])
	const [open, setOpen] = createSignal<string[]>([])
	const [chosen, setChosen] = createSignal('')
	const [filters, setFilters] = createSignal<Record<string, string>>({})
	const [anywhere, setAnywhere] = createSignal('')
	const [by, setBy] = createSignal<{ id: string; up: boolean } | null>(null)
	const [draft, setDraft] = createSignal<Record<string, string>>({})
	const [writing, setWriting] = createSignal('')
	const [busy, setBusy] = createSignal(false)
	const [error, setError] = createSignal('')

	/** Which names there are to look at. */
	async function look(text: string) {
		setQuery(text)

		if (text.trim() === '') {
			setResults([])

			return
		}

		try {
			setResults(await db.search(text.trim(), 12, 0, 'name'))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to search')
		}
	}

	/** Everything said of this name, and the shape each of them turned out to have. */
	async function load(entity: Entity) {
		setBusy(true)
		setError('')

		try {
			const above = await db.find([entity])

			// What is said of it, not the parts it is said with: `input(region(
			// spain), unix_ms(…))` is only there to be half of a statement, and
			// the statement standing over it is the thing to look at.
			const parts = new Set(
				above.flatMap(one => one.arguments.map(argument => argument.id)),
			)

			const mine = above
				.filter(one => !parts.has(one.id))
				.map(one => ({ entity: one, shape: shapeOf(one) }))

			setFound(mine)

			const kinds = group(mine, 1)

			// Keep looking at the same kind if it is still there; otherwise at
			// whichever kind has the most to say.
			if (pick(kinds, chosen()) === null) {
				const best = kinds.slice().sort((left, right) => right.of.length - left.of.length)[0]

				if (best) {
					setChosen(key(best.shape))
					setOpen(ids => [...ids, key(best.shape)])
				}
			}
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to read')
		} finally {
			setBusy(false)
		}
	}

	async function choose(entity: Entity) {
		setPicked(entity)
		setResults([])
		setQuery(entity.name ?? '')
		setChosen('')
		setFilters({})
		setBy(null)

		await load(entity)
	}

	const kinds = createMemo(() => group(found(), 1))
	const node = createMemo(() => pick(kinds(), chosen()))

	/** The tree, flattened to what is actually on screen. */
	const listed = createMemo(() => {
		const out: { node: Group; level: number; id: string }[] = []

		const walk = (nodes: Group[], level: number) => {
			for (const one of nodes) {
				const id = key(one.shape)

				out.push({ node: one, level, id })

				if (open().includes(id)) walk(one.children, level + 1)
			}
		}

		walk(kinds(), 0)

		return out
	})

	function toggle(id: string) {
		setOpen(ids => (ids.includes(id) ? ids.filter(other => other !== id) : [...ids, id]))
	}

	/**
	 * The columns: every property the shape has, and every property the rows
	 * under it turned out to have. A table of objects is the union of what they
	 * say, since nothing declared it in the first place.
	 */
	const columns = createMemo((): Column[] => {
		const one = node()

		if (!one) return []

		const seen = new Map<string, string[]>()

		// The rows first, since each of them is in the order its own relation
		// puts it in, and a column has to stand where the relation says.
		for (const under of one.of) {
			for (const path of paths(under.shape)) seen.set(path.join(SEPARATOR), path)
		}

		for (const path of paths(one.shape)) seen.set(path.join(SEPARATOR), path)

		return [...seen.values()]
			// A property that is divided into others says nothing of its own,
			// and a column nobody fills in is not a column.
			.filter(path => one.of.some(under => valueOf(under.entity, path) !== null))
			// In the order the relation puts them in, not in any order of ours.
			.map(path => ({ id: path.join(SEPARATOR), path, label: path.join(' ▸ ') }))
	})

	/** What the rows say, read by role and never by position. */
	const lines = createMemo((): Line[] => {
		const of = columns()
		const under = node()?.of ?? []
		const set = under.length <= 200

		return under.map(one => {
			const cells: Record<string, string> = {}
			const values: Record<string, string> = {}

			for (const column of of) {
				const value = valueOf(one.entity, column.path)

				values[column.id] = value ?? ''
				cells[column.id] = shown(column.path, value)
			}

			// What it says, as one more thing to search and sort by. A kind
			// that says nothing about what stands where has only this.
			cells[STATEMENT] = one.entity.form
			values[STATEMENT] = one.entity.form

			let math = ''

			if (set) {
				try {
					math = toMathml(parse(one.entity.form), 'inline')
				} catch {
					math = ''
				}
			}

			return { of: one, cells, values, math }
		})
	})

	const shownLines = createMemo(() => {
		const of = [...columns().map(column => column.id), STATEMENT]
		const where = filters()
		const text = anywhere().trim().toLowerCase()

		let out = lines().filter(line =>
			of.every(id => {
				const want = (where[id] ?? '').trim().toLowerCase()

				return want === '' || (line.cells[id] ?? '').toLowerCase().includes(want)
			}),
		)

		if (text !== '') {
			out = out.filter(line => of.some(id => (line.cells[id] ?? '').toLowerCase().includes(text)))
		}

		const order = by()

		if (order) {
			out = out
				.slice()
				.sort(
					(left, right) =>
						(order.up ? 1 : -1) *
						compare(left.values[order.id] ?? '', right.values[order.id] ?? ''),
				)
		}

		return out
	})

	/**
	 * A column of nothing but figures lines up on the right.
	 *
	 * Named apart from the `numeric` it asks, because a memo called from
	 * inside itself is not a mistake the reader can see: it type-checks, it
	 * reads as an answer, and it never returns.
	 */
	const figures = createMemo(() => {
		const out: Record<string, boolean> = {}

		for (const column of columns()) {
			const said = lines()
				.map(line => line.cells[column.id] ?? '')
				.filter(value => value !== '')

			out[column.id] = said.length > 0 && said.every(value => numeric(value))
		}

		return out
	})

	function sort(id: string) {
		const order = by()

		setBy(order && order.id === id ? (order.up ? { id, up: false } : null) : { id, up: true })
	}

	/** What a new row of this kind would be a row of. */
	const adding = createMemo(() => {
		const one = node()

		return one === null ? null : shapeFrom(one.shape.role, columns().map(column => column.path))
	})

	/** Say a new one: the shape stands as the relation type, the values hang off it. */
	async function add() {
		const shape = adding()

		if (!shape) return

		setBusy(true)
		setError('')

		try {
			const values = draft()
			const written = row(shape, path => {
				const text = values[path.join(SEPARATOR)] ?? ''

				return text.trim() === '' ? null : typed(path, text)
			})

			if (written.args.length === 0) throw new Error('Nothing filled in')

			await say(db, written)
			setDraft({})

			const entity = picked()

			if (entity) await load(entity)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to add')
		} finally {
			setBusy(false)
		}
	}

	/** What the writing box starts from: whatever is being looked at. */
	const written = () => writing() || (node() ? key(node()!.shape) : '')

	<>
		<main>
			<header>
				<a href='/'>← Home</a>

				<h1>Rows</h1>

				<p class='note'>Pick a name. What it is said of comes back as kinds — a kind is a shape, and opening one says what more some of them say. A kind is a table: one column for every property, one row for everything that has them.</p>
			</header>

			<div class='find'>
				<input
					class='search'
					placeholder='function, market, gdp...'
					value={query()}
					onInput={event => void look(event.currentTarget.value)}
				/>

				@if (results().length > 0) {
					<div class='results'>
						@for (const result of results()) {
							<button onClick={() => void choose(result)}>
								{result.name}
							</button>
						}
					</div>
				}
			</div>

			@if (error() !== '') {
				<p class='complaint'>{error()}</p>
			}

			@if (picked() !== null) {
				<div class='picked'>
				<div class='board'>
					<aside>
						<h2>Kinds of {picked()!.name}</h2>

						@if (listed().length === 0) {
							<p class='empty'>{busy() ? 'Reading...' : 'Nothing is said of it yet.'}</p>
						}

						@for (const entry of listed()) {
							<div class={entry.id === chosen() ? 'kindrow chosen' : 'kindrow'} style={`padding-left: ${8 + entry.level * 14}px`}>
								<button
									class='caret'
									disabled={entry.node.children.length === 0}
									onClick={() => toggle(entry.id)}
								>
									{entry.node.children.length === 0 ? '·' : open().includes(entry.id) ? '▾' : '▸'}
								</button>

								<button class='shape' onClick={() => { setChosen(entry.id); setBy(null); setFilters({}) }}>
									{depth(entry.node.shape) === 0 ? `${entry.node.shape.role} (nothing more)` : entry.id}
								</button>

								<span class='count'>{entry.node.of.length}</span>
							</div>
						}
					</aside>

					<section class='rows'>
						@if (node() !== null) {
							<div class='sheet'>
							<div class='bar'>
								<h2>{key(node()!.shape)}</h2>

								<input
									class='anywhere'
									placeholder='anywhere...'
									value={anywhere()}
									onInput={event => setAnywhere(event.currentTarget.value)}
								/>

								<span class='count'>{shownLines().length} of {node()!.of.length}</span>
							</div>

							<div class='scroll'>
								<table class='table'>
									<thead>
										<tr>
											@for (const column of columns()) {
												<th class={figures()[column.id] ? 'number' : ''} onClick={() => sort(column.id)}>
													{column.label}

													<span class='arrow'>{by()?.id === column.id ? (by()!.up ? '▲' : '▼') : ''}</span>
												</th>
											}

											<th class='statement' onClick={() => sort(STATEMENT)}>
												as it is written

												<span class='arrow'>{by()?.id === STATEMENT ? (by()!.up ? '▲' : '▼') : ''}</span>
											</th>
										</tr>

										<tr class='filters'>
											@for (const column of columns()) {
												<th>
													<input
														value={filters()[column.id] ?? ''}
														placeholder='filter'
														onInput={event => setFilters(where => ({ ...where, [column.id]: event.currentTarget.value }))}
													/>
												</th>
											}

											<th>
												<input
													value={filters()[STATEMENT] ?? ''}
													placeholder='filter'
													onInput={event => setFilters(where => ({ ...where, [STATEMENT]: event.currentTarget.value }))}
												/>
											</th>
										</tr>
									</thead>

									<tbody>
										@for (const line of shownLines()) {
											<tr onClick={() => setWriting(line.of.entity.form)}>
												@for (const column of columns()) {
													<td class={figures()[column.id] ? 'number' : ''} title={line.values[column.id] ?? ''}>{line.cells[column.id] ?? ''}</td>
												}

												<td class='statement' innerHTML={line.math} />
											</tr>
										}

										@if (shownLines().length === 0) {
											<tr>
												<td class='empty' colSpan={columns().length + 1}>Nothing here says that.</td>
											</tr>
										}
									</tbody>

									@if (columns().length > 0) {
										<tfoot>
											<tr>
												@for (const column of columns()) {
													<td>
														<input
															type={box(column.path)}
															value={draft()[column.id] ?? ''}
															placeholder={column.path[column.path.length - 1]}
															onInput={event => setDraft(values => ({ ...values, [column.id]: event.currentTarget.value }))}
														/>
													</td>
												}

												<td class='statement'>
													<button class='add' disabled={busy()} onClick={() => void add()}>
														Add row
													</button>
												</td>
											</tr>
										</tfoot>
									}
								</table>
							</div>
							</div>
						} @else {
							<p class='empty'>Pick a kind on the left.</p>
						}
					</section>
				</div>

				<details class='write' open>
					<summary>Write a statement</summary>

					<p class='note'>A row is a kind with values hung off it. Anything that is not a row — a definition, a claim, an argmin over all of them — is written out here instead. Clicking a row above starts from what it says.</p>

					<Compose text={written()} examples={examples} onStated={() => { const entity = picked(); if (entity) void load(entity) }} />
				</details>
				</div>
			}
		</main>

		<style>
			main {
				max-width: 1400px;
				margin: 32px auto;
				padding: 24px;
				font-family: system-ui, sans-serif;
				color: #222;
			}

			h1 {
				margin: 16px 0 6px;
			}

			h2 {
				margin: 0 0 10px;
				font-size: 13px;
				font-weight: 600;
				color: #555;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
			}

			.note {
				color: #888;
				margin: 0 0 20px;
				max-width: 78ch;
				line-height: 1.5;
			}

			.find {
				position: relative;
				max-width: 420px;
			}

			.search {
				width: 100%;
				box-sizing: border-box;
				padding: 11px 14px;
				border: 1px solid #ddd;
				border-radius: 12px;
				outline: none;
				font: inherit;
			}

			.search:focus {
				border-color: #646cff;
			}

			.results {
				position: absolute;
				z-index: 5;
				left: 0;
				right: 0;
				margin-top: 4px;
				background: white;
				border: 1px solid #eee;
				border-radius: 12px;
				box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
				overflow: hidden;
			}

			.results button {
				display: flex;
				justify-content: space-between;
				gap: 12px;
				width: 100%;
				padding: 8px 14px;
				border: 0;
				background: white;
				cursor: pointer;
				font: inherit;
				text-align: left;
			}

			.results button:hover {
				background: #f0f1ff;
			}

			.kind {
				color: #aaa;
				font-size: 12px;
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
				max-width: 50%;
			}

			.board {
				display: grid;
				grid-template-columns: minmax(240px, 340px) minmax(0, 1fr);
				gap: 20px;
				margin-top: 24px;
				align-items: start;
			}

			aside {
				border: 1px solid #eee;
				border-radius: 12px;
				padding: 14px 10px;
			}

			.kindrow {
				display: flex;
				align-items: center;
				gap: 4px;
				border-radius: 8px;
			}

			.kindrow.chosen {
				background: #f0f1ff;
			}

			.caret {
				border: 0;
				background: none;
				cursor: pointer;
				color: #888;
				width: 18px;
				padding: 0;
			}

			.caret:disabled {
				color: #ddd;
				cursor: default;
			}

			.shape {
				flex: 1;
				border: 0;
				background: none;
				cursor: pointer;
				text-align: left;
				padding: 5px 2px;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
				color: #333;
				overflow-wrap: anywhere;
			}

			.kindrow.chosen .shape {
				color: #646cff;
			}

			.count {
				color: #aaa;
				font-size: 11px;
				padding: 0 6px;
				font-variant-numeric: tabular-nums;
			}

			.rows {
				border: 1px solid #eee;
				border-radius: 12px;
				padding: 14px;
				min-width: 0;
			}

			.bar {
				display: flex;
				align-items: center;
				gap: 12px;
			}

			.bar h2 {
				margin: 0;
				overflow-wrap: anywhere;
			}

			.anywhere {
				margin-left: auto;
				padding: 6px 10px;
				border: 1px solid #ddd;
				border-radius: 8px;
				outline: none;
				font: inherit;
				font-size: 13px;
			}

			.anywhere:focus {
				border-color: #646cff;
			}

			.scroll {
				overflow-x: auto;
				margin-top: 12px;
			}

			.table {
				border-collapse: collapse;
				width: 100%;
				font-size: 13px;
			}

			.table th {
				text-align: left;
				padding: 6px 10px;
				border-bottom: 1px solid #eee;
				color: #666;
				font-weight: 600;
				white-space: nowrap;
				cursor: pointer;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
			}

			.table th:hover {
				color: #646cff;
			}

			.arrow {
				color: #646cff;
				font-size: 9px;
				padding-left: 4px;
			}

			.filters th {
				padding: 4px 6px;
				cursor: default;
			}

			.filters input {
				width: 100%;
				box-sizing: border-box;
				padding: 4px 6px;
				border: 1px solid #eee;
				border-radius: 6px;
				outline: none;
				font: inherit;
				font-size: 12px;
			}

			.filters input:focus {
				border-color: #646cff;
			}

			.table td {
				padding: 5px 10px;
				border-bottom: 1px solid #f4f4f4;
				white-space: nowrap;
				font-variant-numeric: tabular-nums;
			}

			.table tbody tr:hover {
				background: #fafaff;
				cursor: pointer;
			}

			.table .statement {
				width: 40%;
				white-space: normal;
				text-align: left;
				color: #444;
				font-size: 15px;
			}

			.table .number {
				text-align: right;
			}

			.table tfoot td {
				padding: 6px;
				border-bottom: 0;
				background: #fcfcff;
			}

			.table tfoot input {
				width: 100%;
				box-sizing: border-box;
				padding: 6px 8px;
				border: 1px solid #ddd;
				border-radius: 8px;
				outline: none;
				font: inherit;
				font-size: 13px;
			}

			.table tfoot input:focus {
				border-color: #646cff;
			}

			.add {
				padding: 6px 14px;
				border: 1px solid #646cff;
				border-radius: 8px;
				background: #646cff;
				color: white;
				cursor: pointer;
				font: inherit;
				font-size: 13px;
			}

			.add:disabled {
				opacity: 0.4;
				cursor: not-allowed;
			}

			.empty {
				color: #aaa;
				font-size: 13px;
				padding: 10px 2px;
			}

			.complaint {
				color: #b33;
				font-size: 13px;
			}

			.write {
				margin-top: 28px;
				border: 1px solid #eee;
				border-radius: 12px;
				padding: 14px 18px;
			}

			.write summary {
				cursor: pointer;
				font-size: 13px;
				font-weight: 600;
				color: #555;
			}
		</style>
	</>
}
