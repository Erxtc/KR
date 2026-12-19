import { createMemo, createSignal } from 'solid-js'

import { db } from './db'
import { Distribution } from './Distribution.tsrx'

import {
	anchored,
	asWritten,
	axes,
	below,
	curve,
	densityAt,
	divergence,
	figure,
	group,
	KIND,
	moments,
	paths,
	pool,
	properties,
	raised,
	ratio,
	row as rowOf,
	say,
	shapeFrom,
	shapeOf,
	shares,
	shown,
	spoken,
	spread,
	through,
	tick,
	toMathml,
	toTypst,
	valueOf,
	whole,
	write,
} from '../shared/db'
import type { Axes, Entity, Of, Shape, Written } from '../shared/db'

/** A name standing on its own. */
const leaf = (name: string): Written => ({ name })

/** A name over these: `∈(τ, range(2020, 2050))`. */
const call = (head: string, ...args: Written[]): Written => ({ head: leaf(head), args })

const percent = (share: number) => `${(share * 100).toFixed(2)}%`

/** How the numbers are being read. */
type Unit = 'stated' | 'share' | 'given'

/**
 * What a function equals, laid out.
 *
 * A function said one value at a time is a long list of statements. Stand one
 * of its inputs across the top and the list is a table; divide each row by its
 * own total and the table is a distribution — the shape of the thing, with its
 * size divided out. Then one number anywhere puts the size back.
 */
export function FunctionPage() @{
	const [all, setAll] = createSignal<Of[]>([])
	const [name, setName] = createSignal('')
	const [unit, setUnit] = createSignal<Unit>('stated')
	const [at, setAt] = createSignal(0)
	const [amount, setAmount] = createSignal(1000)
	const [axis, setAxis] = createSignal('')
	const [tilts, setTilts] = createSignal<Record<string, number[]>>({})
	const [depth, setDepth] = createSignal(2000)
	const [book, setBook] = createSignal(0)
	const [spot, setSpot] = createSignal<number | null>(null)
	const [busy, setBusy] = createSignal(true)
	const [error, setError] = createSignal('')
	const [note, setNote] = createSignal('')

	/** The name a statement is a statement about, where it names one. */
	function named(one: Of): string | null {
		for (const path of paths(one.shape)) {
			if (path[path.length - 1] !== 'name') continue

			const value = valueOf(one.entity, path)

			if (value !== null) return value
		}

		return null
	}

	/**
	 * Everything standing on the word `function`, once. One walk reaches every
	 * function there is, every application of one, and every statement of what
	 * an application comes to — so picking a name after that costs nothing.
	 */
	async function begin() {
		setBusy(true)

		try {
			const above = await db.find([await db.entity('function')])

			// What is said of a thing, not the parts it is said with: the
			// application is only there to be half of an equality.
			const parts = new Set(above.flatMap(one => one.arguments.map(argument => argument.id)))

			setAll(
				above
					.filter(one => !parts.has(one.id))
					.map(one => ({ entity: one, shape: shapeOf(one) })),
			)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to read')
		} finally {
			setBusy(false)
		}
	}

	/** Which functions there are, and how much each has to say. */
	const functions = createMemo(() => {
		const counted = new Map<string, number>()

		for (const one of all()) {
			const of = named(one)

			if (of !== null) counted.set(of, (counted.get(of) ?? 0) + 1)
		}

		return [...counted.entries()]
			.map(([of, count]) => ({ name: of, count }))
			.sort((left, right) => right.count - left.count || (left.name < right.name ? -1 : 1))
	})

	/** Everything said about the one being looked at. */
	const mine = createMemo(() => all().filter(one => named(one) === name()))

	/**
	 * The kind of statement to show: the one that says what the function comes
	 * to. A kind with no place for an answer is not a function table, however
	 * much of it there is.
	 */
	const kind = createMemo(() => {
		const kinds = group(mine(), 1).filter(one => axes(one.of) !== null)

		return kinds.sort((left, right) => right.of.length - left.of.length)[0] ?? null
	})

	const of = createMemo(() => kind()?.of ?? [])

	/** Which property runs across, which say what row: read off, then chosen. */
	const how = createMemo((): Axes | null => {
		const found = axes(of())

		if (found === null) return null

		const wanted = [...found.down, found.across].find(path => path.join(' ') === axis())
		const across = wanted ?? found.across
		const down = [...found.down, found.across].filter(path => path !== across)

		// A property that never changes says nothing about which row this is.
		// It belongs to the heading instead, where it is said once.
		return { ...found, across, down: down.filter(path => spoken(of(), path).length > 1) }
	})

	/** The properties that take one value throughout, and that value. */
	const fixed = createMemo(() => {
		const found = axes(of())
		const out = new Map<string, string>()

		if (found === null) return out

		for (const path of found.down) {
			const values = spoken(of(), path)

			if (values.length === 1) out.set(path.join(' '), values[0]!)
		}

		return out
	})

	const table = createMemo(() => {
		const found = how()

		return found === null ? null : spread(of(), found)
	})

	/** The columns, each knowing where it stands. */
	const steps = createMemo(() =>
		(table()?.columns ?? []).map((column, index) => ({ column, index })),
	)

	/** Everything the formulas are written in terms of. */
	const parts = createMemo(() => {
		const one = kind()
		const found = how()
		const laid = table()

		if (one === null || found === null || laid === null) return null

		// A kind is grouped by its shape read one level down, so the group's
		// own shape stops there. The whole of it is whatever its rows say.
		const whole = shapeFrom(one.shape.role, properties(of()))

		// The function's own part of the statement: everything but the answer.
		const shape: Shape =
			whole.children.find(child => child.role !== found.value[0]) ?? whole

		const struct = asWritten(shape)
		const title = shape.children.find(child => child.children.length === 0) ?? null
		const taking = shape.children.find(child => child.children.length > 0) ?? null
		const across = found.across[found.across.length - 1] ?? ''

		/**
		 * That function over these: `gdp(region, t)`. The same struct read as
		 * a market instead says what it is priced at rather than measured at —
		 * one word different, and the same places under it.
		 */
		const applied = (as: Written, inputs: Written[], head = struct): Written => ({
			head,
			args: shape.children.map(child =>
				child === title ? as : { head: asWritten(child), args: inputs },
			),
		})

		const traded: Written = { head: leaf('market'), args: shape.children.map(asWritten) }

		/** Its inputs, with the axis filled in and the rest left as themselves. */
		const over = (step: Written) =>
			(taking?.children ?? []).map(child => (child.role === across ? step : leaf(child.role)))

		const me = leaf(name())
		const share = call('share', me)
		const ends = laid.columns.map(column => leaf(tick(shown(found.across, column))))
		const from = ends[0] ?? leaf('')
		const to = ends[ends.length - 1] ?? leaf('')

		// A sum runs from one end to the other only where the axis has ends.
		// Years do; countries do not, and a sum over those is a sum over all
		// of them — `τ ∈ region`, not `τ = brazil to sweden`.
		const ordered = ends.length > 0 && ends.every(end => /^-?\d+(\.\d+)?$/.test(end.name))
		const every = (bound: string) =>
			call('∈', leaf(bound), ordered ? call('range', from, to) : leaf(across))

		// The axis is what varies, so it is what stands as the variable.
		const free = leaf(KIND[across] === undefined ? 'x' : 't')

		return {
			shape,
			/** `gdp(region, unix_ms)` — what it is a function of. */
			signature: rowOf(shape, path => fixed().get([shape.role, ...path].join(' ')) ?? path[path.length - 1]!),

			/** `share(gdp)(region, t) = gdp(region, t) / Σ gdp(region, τ)` */
			definition: call(
				'=',
				applied(share, over(free)),
				call(
					'÷',
					applied(me, over(free)),
					call('∑', every('τ'), applied(me, over(leaf('τ')))),
				),
			),

			/** `Σ share(gdp)(region, t) = 1` — true by construction. */
			guarantee: call(
				'=',
				call('∑', every(free.name), applied(share, over(free))),
				leaf('1'),
			),

			/**
			 * `Σ market(share(gdp)(region, t)) = 1` — the same guarantee, said
			 * of what is priced rather than of what is measured. It is what
			 * makes the quote a distribution and not a row of opinions, and it
			 * is the one claim the pool has to keep.
			 */
			traded: call(
				'=',
				call('∑', every(free.name), applied(share, over(free), traded)),
				leaf('1'),
			),

			/** `gdp(region, 2020) = 1000` — supposed, not said. */
			given: call(
				'=',
				applied(me, over(ends[at()] ?? leaf(''))),
				leaf(String(amount())),
			),

			/** And then every other year follows from the shape alone. */
			then: call(
				'=',
				applied(me, over(free)),
				call(
					'×',
					call(
						'÷',
						applied(share, over(free)),
						applied(share, over(ends[at()] ?? leaf(''))),
					),
					leaf(String(amount())),
				),
			),
		}
	})

	/** The rows, read in whichever unit is being asked for. */
	const lines = createMemo(() => {
		const laid = table()
		const down = how()?.down ?? []

		if (laid === null) return []

		return laid.lines.map((line, where) => {
			const part = shares(line)

			// The bars stand against the row's own largest, from nothing: a
			// row of thirty-one years each holding a thirtieth would otherwise
			// be thirty-one slivers, which says far less than it looks like.
			const top = Math.max(...part.map(share => share ?? 0))
			const read =
				unit() === 'share'
					? part
					: unit() === 'given'
						? anchored(line, at(), amount())
						: line.cells.map(cell => cell.value)

			return {
				line,
				part,
				where,

				// What a row is, read the way its own role reads it.
				keys: line.keys.map((key, index) => tick(shown(down[index] ?? [], key))),
				cells: read.map((value, index) => ({
					index,
					text:
						value === null
							? line.cells[index]!.text
							: unit() === 'share'
								? percent(value)
								: figure(value),
					stated: line.cells[index]!.text,
					bar: top === 0 ? 0 : (part[index] ?? 0) / top,
					said: line.cells[index]!.of !== null,
				})),
				total:
					unit() === 'share'
						? '1.0000'
						: unit() === 'given'
							? figure((anchored(line, at(), amount()) ?? []).reduce<number>((sum, value) => sum + (value ?? 0), 0))
							: figure(line.total),
			}
		})
	})

	/** What the steps are called, which is what the market's bins are. */
	const labels = createMemo(() => {
		const found = how()

		return found === null ? [] : steps().map(step => tick(shown(found.across, step.column)))
	})

	/** The steps as numbers, where they are numbers at all. */
	const measured = createMemo(() => {
		const read = labels().map(Number)

		return read.every(Number.isFinite) ? read : null
	})

	/**
	 * A pool over one row of the table.
	 *
	 * The axis is the stretch the function is said over, not the places it
	 * happens to have been said at: the stated points are only samples, and
	 * the market holds a density everywhere between them. So there is nothing
	 * in the market that corresponds to a year, and asking it about 2037½ is
	 * as ordinary as asking it about 2037.
	 *
	 * It opens believing exactly what the stated numbers say, which is the
	 * only honest place to start — the market has heard nothing yet.
	 */
	const market = createMemo(() => {
		const read = lines()[Math.min(book(), Math.max(0, lines().length - 1))]
		const steps = measured()

		if (read === undefined || steps === null || steps.length < 2) return null

		const said = steps
			.map((x, index) => ({ x, y: read.part[index] ?? 0 }))
			.filter(point => point.y > 0)

		if (said.length < 2) return null

		const from = said[0]!.x
		const to = said[said.length - 1]!.x
		const id = `${name()}\u0000${from}\u0000${to}\u0000${read.line.keys.join('\u0000')}`
		const base = pool(from, to, depth(), through(said.map(p => p.x), said.map(p => p.y)))
		const kept = tilts()[id]
		const held = kept !== undefined && kept.length === base.tilt.length ? { ...base, tilt: kept } : base

		return {
			read,
			id,
			base,
			held,
			said,
			pin: steps[Math.min(at(), steps.length - 1)] ?? from,
		}
	})

	/** Which point of the axis is being read off. */
	const picked = () => {
		const of = market()

		if (of === null) return 0

		return spot() === null ? of.held.to : Math.min(of.held.to, Math.max(of.held.from, spot()!))
	}

	/**
	 * What the market says about one point against the pinned one. This is the
	 * whole reading: twice as high is twice as much of whatever the function
	 * measures, and the level only ever enters through the fixed point.
	 */
	const telling = createMemo(() => {
		const of = market()

		if (of === null) return null

		const to = picked()
		const level = (which: typeof of.held) => {
			const base = densityAt(which, of.pin)

			return base === 0 ? null : (densityAt(which, to) / base) * amount()
		}

		return {
			from: of.pin,
			to,
			pinned: densityAt(of.held, of.pin),
			quoted: densityAt(of.held, to),
			stated: densityAt(of.base, to),
			times: ratio(of.held, of.pin, to),
			level: level(of.held),
			said: level(of.base),
			// To the cent: a pool that has not been moved has not been moved,
			// and 1.3e-12 dollars is a way of writing nothing at all.
			moved: Math.round(divergence(of.held) * 100) / 100,
			most: whole(of.held),
			centre: moments(of.held),
		}
	})

	/** The drawing, and the places the axis is written out. */
	const drawn = createMemo(() => {
		const of = market()

		return of === null ? [] : curve(of.held)
	})

	const marks = createMemo(() => {
		const of = market()

		return of === null ? [] : of.said.map(point => ({ x: point.x, y: densityAt(of.base, point.x) }))
	})

	const ruled = createMemo(() => {
		const of = market()

		if (of === null) return []

		const span = of.held.to - of.held.from
		const step = Math.max(1, Math.round(span / 6))
		const out: { x: number; label: string }[] = []

		for (let x = of.held.from; x <= of.held.to + 1e-9; x += step) {
			out.push({ x, label: String(Math.round(x)) })
		}

		return out
	})

	function pull(x: number, to: number) {
		const of = market()

		if (of !== null) setTilts(all => ({ ...all, [of.id]: raised(of.held, x, to).tilt }))
	}

	/** Back to believing what is stated: the market forgets what it was told. */
	function listen() {
		const of = market()

		if (of !== null) setTilts(all => ({ ...all, [of.id]: of.base.tilt }))
	}

	/** Say these: each is true of any function, whatever it says. */
	async function state(...said: Written[]) {
		if (said.length === 0) return

		setBusy(true)
		setError('')

		try {
			for (const written of said) await say(db, written)

			setNote('Stated.')
			await begin()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to say it')
		} finally {
			setBusy(false)
		}
	}

	async function copy(written: Written) {
		await navigator.clipboard.writeText(toTypst(written))
		setNote('Copied as Typst.')
	}

	function choose(of: string) {
		setName(of)
		setAxis('')
		setAt(0)
		setBook(0)
		setSpot(null)
		setUnit('stated')
		setNote('')
	}

	// Out of the setup pass: nothing may be written while the component is
	// still being put together.
	queueMicrotask(() => void begin())

	<>
		<main>
			<header>
				<a href='/'>← Home</a>

				<h1>Functions</h1>

				<p class='note'>What a function equals, all of it at once. One input runs across the top, the rest say which row. Every row is then a distribution waiting to happen: divide by its own total and only the shape is left — which is the part that is worth knowing, and the part a market can price.</p>
			</header>

			@if (error() !== '') {
				<p class='complaint'>{error()}</p>
			}

			<div class='names'>
				@for (const one of functions()) {
					<button class={one.name === name() ? 'chip on' : 'chip'} onClick={() => choose(one.name)}>
						{one.name}

						<span class='count'>{one.count}</span>
					</button>
				}

				@if (functions().length === 0) {
					<p class='empty'>{busy() ? 'Reading...' : 'No functions yet.'}</p>
				}
			</div>

			@if (parts() !== null && table() !== null) {
				<div class='all'>
				<section class='sheet'>
					<div class='title'>
						<div class='math' innerHTML={toMathml(parts()!.signature)} />

						<span class='of'>{of().length} stated · {table()!.lines.length} × {table()!.columns.length}</span>
					</div>

					<div class='controls'>
						<span class='label'>across</span>

						@for (const path of [...how()!.down, how()!.across]) {
							<button
								class={path === how()!.across ? 'pill on' : 'pill'}
								onClick={() => setAxis(path.join(' '))}
							>
								{path[path.length - 1]}
							</button>
						}

						<span class='label gap'>read as</span>

						<button class={unit() === 'stated' ? 'pill on' : 'pill'} onClick={() => setUnit('stated')}>
							stated
						</button>

						<button class={unit() === 'share' ? 'pill on' : 'pill'} onClick={() => setUnit('share')}>
							share of the total
						</button>

						<button class={unit() === 'given' ? 'pill on' : 'pill'} onClick={() => setUnit('given')}>
							provided {tick(shown(how()!.across, table()!.columns[at()] ?? ''))} ={' '}
							<input
								class='amount'
								value={String(amount())}
								onClick={event => event.stopPropagation()}
								onInput={event => setAmount(Number(event.currentTarget.value) || 0)}
							/>
						</button>
					</div>

					<div class='scroll'>
						<table>
							<thead>
								<tr>
									@for (const path of how()!.down) {
										<th class='key'>{path[path.length - 1]}</th>
									}

									<th class='sum' title='What the row comes to: the total the shares divide by'>Σ</th>

									@for (const step of steps()) {
										<th
											class={step.index === at() ? 'step on' : 'step'}
											title={shown(how()!.across, step.column)}
											onClick={() => { setAt(step.index); setUnit('given') }}
										>
											{tick(shown(how()!.across, step.column))}
										</th>
									}
								</tr>
							</thead>

							<tbody>
								@for (const read of lines()) {
									<tr>
										@for (const key of read.keys) {
											<td class='key'>{key}</td>
										}

										<td class='sum'>{read.total}</td>

										@for (const cell of read.cells) {
											<td
												class={!cell.said ? 'cell gone' : unit() === 'given' && cell.index !== at() ? 'cell implied' : 'cell'}
												style={`background-image: linear-gradient(to top, #c3caf8 ${(1 + cell.bar * 11).toFixed(1)}px, transparent 0)`}
												title={cell.stated}
											>
												{cell.text}
											</td>
										}
									</tr>
								}
							</tbody>
						</table>
					</div>

					<p class='legend'>
						The bar in each cell is that year's share of its own row, so the shape stays visible in every unit.{' '}

						<span class='implied'>{unit() === 'given' ? 'Pale figures are implied, not stated.' : ''}</span>
					</p>
				</section>

				@if (market() !== null) {
					<section class='book'>
						<div class='controls'>
							<span class='label'>market on</span>

							@for (const one of lines()) {
								<button
									class={one.where === book() ? 'pill on' : 'pill'}
									onClick={() => { setBook(one.where); setSpot(null) }}
								>
									{one.keys.join(' · ')}
								</button>
							}

							<span class='label gap'>depth</span>

							<input
								class='amount wide'
								value={String(depth())}
								onInput={event => setDepth(Number(event.currentTarget.value) || 0)}
							/>

							<button class='pill' onClick={listen}>Match the data</button>
						</div>

						<Distribution
							from={market()!.held.from}
							to={market()!.held.to}
							curve={drawn()}
							marks={marks()}
							at={market()!.pin}
							spot={picked()}
							ticks={ruled()}
							below={below(market()!.held, picked())}
							onRaise={pull}
							onPick={x => setSpot(x)}
						/>

						<p class='reading'>
							At <b>{telling()!.to.toFixed(1)}</b> the market holds{' '}
							<b>{percent(telling()!.quoted)}</b> against <b>{telling()!.from.toFixed(0)}</b> at{' '}
							<b>{percent(telling()!.pinned)}</b>, so it says <b>{telling()!.times.toFixed(3)}×</b>{' '}
							as much — provided {name()} at {telling()!.from.toFixed(0)} is {figure(amount())},{' '}
							that is <b>{telling()!.level === null ? '—' : figure(telling()!.level!)}</b>,{' '}
							where the stated numbers say {telling()!.said === null ? '—' : figure(telling()!.said!)}.
						</p>

						<p class='legend'>
							Moving the belief off the stated shape has taken{' '}
							<b>{figure(telling()!.moved)}</b> out of the pool (b·KL), of the{' '}
							<b>{figure(telling()!.most)}</b> it underwrites (b·κ, κ = ln 60 nats).{' '}
							Its mean sits at {telling()!.centre.mean.toFixed(1)}, its median at{' '}
							{telling()!.centre.median.toFixed(1)}, spread {telling()!.centre.sd.toFixed(1)}.{' '}
							There are no bins: the density is held everywhere, and dragging buys a smooth hill where you pull.
						</p>
					</section>
				}

				<section class='saying'>
					<div class='claim'>
						<h2>the distribution</h2>

						<div class='math' innerHTML={toMathml(parts()!.definition)} />

						<p class='why'>Each value as its share of what the row comes to. Nothing is lost and nothing is added: the same numbers, measured in units of their own total.</p>
					</div>

					<div class='claim'>
						<h2>which guarantees</h2>

						<div class='math' innerHTML={toMathml(parts()!.guarantee)} />

						<p class='why'>True by construction, not by observation — which is what makes it a probability distribution over the years rather than a list of numbers.</p>
					</div>

					<div class='claim'>
						<h2>and makes it tradable</h2>

						<div class='math' innerHTML={toMathml(parts()!.traded)} />

						<p class='why'>The same guarantee said of what is priced rather than of what is measured. A pool quoting prices that add to one is quoting a distribution, so the market and the data are the same kind of thing and can be held against each other.</p>
					</div>

					<div class='claim given'>
						<h2>provided</h2>

						<div class='math' innerHTML={toMathml(parts()!.given)} />

						<div class='math' innerHTML={toMathml(parts()!.then)} />

						<p class='why'>A supposition, so it is not said here. The total cancels out of the ratio, which is why a shape and one number anywhere are the whole function — and why the shape is the thing worth storing.</p>
					</div>

					<div class='doing'>
						<button class='add' disabled={busy()} onClick={() => void state(parts()!.definition, parts()!.guarantee, parts()!.traded)}>
							State the three claims
						</button>

						<button class='flat' onClick={() => void copy(parts()!.definition)}>
							Copy as Typst
						</button>

						<code>{write(parts()!.definition)}</code>

						<span class='said'>{note()}</span>
					</div>
				</section>
				</div>
			} @else {
				<p class='empty'>{name() === '' ? 'Pick a function.' : `Nothing here says what ${name()} comes to.`}</p>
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
				margin: 0 0 8px;
				font-size: 11px;
				font-weight: 600;
				letter-spacing: 0.08em;
				text-transform: uppercase;
				color: #999;
			}

			.note {
				color: #888;
				margin: 0 0 20px;
				max-width: 82ch;
				line-height: 1.5;
			}

			.complaint {
				color: #b33;
				font-size: 13px;
			}

			.names {
				display: flex;
				flex-wrap: wrap;
				gap: 8px;
				margin-bottom: 22px;
			}

			.chip {
				display: flex;
				align-items: baseline;
				gap: 7px;
				padding: 7px 14px;
				border: 1px solid #e4e4e4;
				border-radius: 999px;
				background: white;
				cursor: pointer;
				font: inherit;
				font-size: 13px;
			}

			.chip:hover {
				border-color: #646cff;
			}

			.chip.on {
				border-color: #646cff;
				background: #646cff;
				color: white;
			}

			.chip .count {
				font-size: 11px;
				opacity: 0.55;
				font-variant-numeric: tabular-nums;
			}

			.sheet {
				border: 1px solid #eee;
				border-radius: 14px;
				padding: 18px 18px 12px;
			}

			.title {
				display: flex;
				align-items: baseline;
				gap: 16px;
				flex-wrap: wrap;
			}

			.title .math {
				font-size: 22px;
			}

			.of {
				color: #aaa;
				font-size: 12px;
				font-variant-numeric: tabular-nums;
			}

			.controls {
				display: flex;
				align-items: center;
				flex-wrap: wrap;
				gap: 6px;
				margin: 14px 0 4px;
			}

			.label {
				font-size: 11px;
				letter-spacing: 0.08em;
				text-transform: uppercase;
				color: #aaa;
				padding-right: 2px;
			}

			.gap {
				margin-left: 18px;
			}

			.pill {
				padding: 5px 11px;
				border: 1px solid #e8e8e8;
				border-radius: 8px;
				background: white;
				cursor: pointer;
				font: inherit;
				font-size: 12px;
				color: #555;
			}

			.pill:hover {
				border-color: #646cff;
				color: #646cff;
			}

			.pill.on {
				border-color: #646cff;
				background: #f0f1ff;
				color: #4249d8;
			}

			.book {
				border: 1px solid #e4e6ff;
				border-radius: 14px;
				padding: 16px 18px 12px;
				margin-top: 18px;
				background: #fcfcff;
			}

			.reading {
				font-size: 14px;
				color: #444;
				line-height: 1.6;
				margin: 12px 2px 0;
			}

			.reading b {
				color: #4249d8;
				font-variant-numeric: tabular-nums;
			}

			.legend b {
				color: #888;
				font-variant-numeric: tabular-nums;
			}

			.amount.wide {
				width: 86px;
				border-bottom-color: #ccc;
			}

			.amount {
				width: 72px;
				border: 0;
				border-bottom: 1px solid currentColor;
				background: transparent;
				font: inherit;
				font-size: 12px;
				color: inherit;
				outline: none;
				text-align: right;
			}

			.scroll {
				overflow-x: auto;
				margin-top: 12px;
			}

			table {
				border-collapse: collapse;
				width: 100%;
				font-size: 13px;
			}

			th {
				padding: 6px 10px;
				border-bottom: 1px solid #eee;
				color: #777;
				font-weight: 600;
				font-size: 11px;
				white-space: nowrap;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
			}

			/* Thirty-one years do not fit, so what a row is stays put. */
			th.key, td.key, th.sum, td.sum {
				position: sticky;
				background: white;
				z-index: 1;
			}

			th.key, td.key {
				left: 0;
			}

			th.sum, td.sum {
				left: 96px;
				box-shadow: 1px 0 0 #eee;
			}

			th.key {
				text-align: left;
			}

			th.step {
				text-align: right;
				cursor: pointer;
			}

			th.step:hover {
				color: #646cff;
			}

			th.step.on {
				color: #4249d8;
				border-bottom: 2px solid #646cff;
			}

			th.sum {
				text-align: right;
				color: #bbb;
			}

			td {
				padding: 5px 10px;
				border-bottom: 1px solid #f5f5f5;
				font-variant-numeric: tabular-nums;
				white-space: nowrap;
			}

			td.key {
				font-weight: 500;
				min-width: 96px;
			}

			td.cell {
				text-align: right;
				padding-bottom: 7px;

				/* One bar to a cell, standing clear of its neighbours. */
				background-repeat: no-repeat;
				background-size: calc(100% - 16px) 100%;
				background-position: center bottom;
			}

			td.cell.implied {
				color: #8e93b8;
				font-style: italic;
			}

			td.cell.gone {
				color: #ddd;
			}

			td.sum {
				text-align: right;
				color: #999;
			}

			.legend {
				color: #aaa;
				font-size: 12px;
				margin: 10px 2px 2px;
			}

			.legend .implied {
				color: #8e93b8;
				font-style: italic;
			}

			.saying {
				display: grid;
				gap: 14px;
				margin-top: 22px;
			}

			/* One claim to a line, so each formula has the width it needs and
			   the three of them read down the page as one argument. */
			.claim {
				display: grid;
				grid-template-columns: minmax(0, 1fr) 320px;
				align-items: center;
				column-gap: 28px;
				border: 1px solid #eee;
				border-radius: 14px;
				padding: 16px 22px;
			}

			.claim h2 {
				grid-column: 1 / -1;
			}

			.claim.given {
				background: #fcfcff;
				border-color: #e4e6ff;
			}

			.claim .math {
				font-size: 18px;
				overflow-x: auto;
				padding: 6px 0;
			}

			.claim.given .math {
				grid-column: 1;
			}

			.why {
				color: #999;
				font-size: 12px;
				line-height: 1.55;
				margin: 0;
				grid-row: span 1;
			}

			.claim.given .why {
				grid-row: 2 / span 2;
				grid-column: 2;
			}

			.doing {
				grid-column: 1 / -1;
				display: flex;
				align-items: center;
				gap: 12px;
				flex-wrap: wrap;
			}

			.doing code {
				color: #bbb;
				font-size: 11px;
				overflow: hidden;
				text-overflow: ellipsis;
				white-space: nowrap;
				flex: 1;
				min-width: 0;
			}

			.said {
				color: #646cff;
				font-size: 12px;
			}

			.add {
				padding: 7px 15px;
				border: 1px solid #646cff;
				border-radius: 9px;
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

			.flat {
				padding: 7px 15px;
				border: 1px solid #e4e4e4;
				border-radius: 9px;
				background: white;
				cursor: pointer;
				font: inherit;
				font-size: 13px;
				color: #666;
			}

			.flat:hover {
				border-color: #646cff;
				color: #646cff;
			}

			.empty {
				color: #aaa;
				font-size: 13px;
			}
		</style>
	</>
}
