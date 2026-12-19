import { createMemo, createSignal } from 'solid-js'

import { db } from './db'
import { Distribution } from './Distribution.tsrx'

import {
	against,
	amount,
	band,
	below,
	book,
	bought,
	chance,
	coordinate,
	curve,
	declaration,
	dense,
	divergence,
	everything,
	exclusion,
	exclusions,
	figure,
	hill,
	KAPPA,
	marks,
	markets,
	moments,
	outcome,
	parse,
	pool,
	price,
	reads,
	say,
	side,
	spanning,
	split,
	staked,
	toMathml,
	whole,
	worth,
	write,
} from '../shared/db'
import type { Axis, Leg, Market, Pool } from '../shared/db'

/** Which part of a distribution is being bought. */
type Part = 'yes' | 'no' | 'band' | 'point'

/** How a pool's axis was asked for. */
type Kind = 'outcome' | 'range' | 'real'

const PARTS: [Part, string][] = [
	['yes', 'yes'],
	['no', 'no'],
	['band', 'band'],
	['point', 'point'],
]

/** A statement as the mathematics it is, set in a line of a page. */
function equation(form: string): string {
	return toMathml(parse(form), 'inline')
}

/** How an axis reads in a list, in as few characters as it can be said. */
function told(axis: Axis): string {
	if (chance(axis)) return '0 – 100%'
	if (axis.kind === 'real') return `ℝ, centred ${figure(axis.centre)} by ${figure(axis.spread)}`

	return `${figure(axis.from)} – ${figure(axis.to)}`
}

/**
 * Opening markets, and buying parts of them.
 *
 * There is one kind of market here, because there only needs to be one: a pool
 * holding a density over an axis. A question with a yes and a no is that pool
 * on `0 to 1` — the axis *is* the probability, and a flat pool is a market at
 * fifty per cent. A question about a quantity is the same pool over whatever
 * stretch the provider named, or over every number there is. Nothing in the
 * pricing can tell the two apart, which is the point: one mechanism, read two
 * ways.
 *
 * Mutual exclusivity is not among the things a provider can impose. A pool
 * prices its own question and knows nothing of any other. Somebody who thinks
 * two questions cannot both come out yes says so by buying yes on one and no
 * on the other, and the only real question left is how much of each — answered
 * here by the one rule that survives thinking about it: spend so that every
 * dollar buys the same edge. A provider may still *say* which pools it means
 * to be exclusive, and that saying is worth something, because it is how the
 * other side of a question gets found. It binds no one.
 */
export function MarketsPage() @{
	const [all, setAll] = createSignal<Market[]>([])
	const [pairs, setPairs] = createSignal<[Market, Market][]>([])
	const [opened, setOpened] = createSignal<string | null>(null)
	const [busy, setBusy] = createSignal(false)
	const [error, setError] = createSignal('')

	/** What has been bought on each pool, which is the whole of its state. */
	const [tilts, setTilts] = createSignal<Record<string, number[]>>({})

	/* Opening one. */
	const [subject, setSubject] = createSignal('wins(team-a)')
	const [kind, setKind] = createSignal<Kind>('outcome')
	const [from, setFrom] = createSignal(0)
	const [to, setTo] = createSignal(1e9)
	const [centre, setCentre] = createSignal(0)
	const [width, setWidth] = createSignal(1)
	const [depth, setDepth] = createSignal(2500)

	/* Buying part of one. */
	const [part, setPart] = createSignal<Part>('yes')
	const [lo, setLo] = createSignal(0)
	const [hi, setHi] = createSignal(1)
	const [spot, setSpot] = createSignal(0.5)
	const [stake, setStake] = createSignal(100)
	const [selling, setSelling] = createSignal(false)

	/*
	 * Saying a number, across whichever pools can hear it. Kept as what was
	 * typed rather than as a number, so `2.8T` is a thing a person can write
	 * and the key's own shorthand reads back in.
	 */
	const [said, setSaid] = createSignal('')
	const [give, setGive] = createSignal('')
	const [spend, setSpend] = createSignal(500)

	const value = () => amount(said()) ?? 0
	const sureness = () => amount(give()) ?? 0

	/* Holding it against another. */
	const [sides, setSides] = createSignal<Record<string, Part>>({})
	const [mine, setMine] = createSignal<Record<string, number>>({})
	const [budget, setBudget] = createSignal(500)
	const [facing, setFacing] = createSignal<Record<string, boolean>>({})

	/** Everything said so far. */
	async function load() {
		setBusy(true)
		setError('')

		try {
			setAll(await markets(db))
			setPairs(await exclusions(db))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to read the pools')
		} finally {
			setBusy(false)
		}
	}

	// Nothing may be written while the page is being put together, so the
	// first read is asked for the moment after it exists.
	queueMicrotask(() => void load())

	/** The axis the form is describing. */
	const asked = createMemo<Axis>(() =>
		kind() === 'outcome'
			? spanning(0, 1)
			: kind() === 'range'
				? spanning(from(), to())
				: everything(centre(), width()),
	)

	/** What opening it would say, if what was typed says anything. */
	const saying = createMemo(() => {
		try {
			return declaration(dense(parse(subject())), asked(), depth())
		} catch {
			return null
		}
	})

	async function open() {
		const written = saying()

		if (written === null) return

		setBusy(true)
		setError('')

		try {
			const said = await say(db, written)

			await load()
			show(said.entity.id)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to open it')
		} finally {
			setBusy(false)
		}
	}

	/** The pool as it stands: what it was opened as, plus what has been bought. */
	function held(market: Market): Pool {
		const base = book(market)
		const tilt = tilts()[market.entity.id]

		return tilt !== undefined && tilt.length === base.tilt.length ? { ...base, tilt } : base
	}

	const here = createMemo(() => all().find(one => one.entity.id === opened()) ?? null)

	const live = createMemo(() => {
		const market = here()

		return market === null ? null : held(market)
	})

	/**
	 * Every pool on the same question, which together are one market.
	 *
	 * A provider puts up its own depth over its own range, so a question with
	 * two providers has two pools and no third thing above them holding a
	 * price. The market *is* the pools: what it costs to say something is what
	 * it costs across all of them, and the only question is which to buy from.
	 */
	const family = createMemo(() => {
		const market = here()

		return market === null
			? []
			: all().filter(one => one.subject.form === market.subject.form)
	})

	/**
	 * The pools in reading order: every pool on one question together.
	 *
	 * They are separate pools and the list says so, but they are one market,
	 * and a list that scatters them is a list that hides it.
	 */
	const ordered = createMemo(() =>
		[...all()].sort((left, right) =>
			left.subject.form === right.subject.form
				? left.axis.from - right.axis.from
				: left.subject.form < right.subject.form
					? -1
					: 1,
		),
	)

	/** Whether a pool's axis reaches a number at all. */
	const holds = (market: Market, at: number) =>
		market.axis.kind === "real" || (at >= market.axis.from && at <= market.axis.to)

	/**
	 * What somebody who says "about this much" believes, on a pool's own axis.
	 *
	 * The same bump read through each pool's coordinate, so two providers who
	 * chose different ranges are being asked the same question and their
	 * prices can be compared without anybody converting anything by hand.
	 */
	function believing(market: Market, at: number, width: number): Pool {
		return pool(market.axis.from, market.axis.to, market.depth, x =>
			Math.exp(-0.5 * ((x - at) / Math.max(1e-9, width)) ** 2),
		)
	}

	/**
	 * Saying one number across every pool that can hear it.
	 *
	 * This is the same plan the exclusivity panel makes, over different legs:
	 * spend so that every dollar buys the same edge. Which means the cheap
	 * pool is bought first and only until it is no longer the cheap one — the
	 * routing falls out of the rule rather than being a rule of its own.
	 */
	const route = createMemo(() => {
		const over = family().filter(one => holds(one, value()))

		const legs: Leg[] = over.map(market => {
			const of = held(market)
			const at = coordinate(market.axis, value())
			const wide = Math.max(
				(market.axis.to - market.axis.from) / 200,
				Math.abs(coordinate(market.axis, value() + sureness()) - at),
			)
			const payoff = hill(of, at, wide)

			return { pool: of, payoff, worth: price(believing(market, at, wide), payoff) }
		})

		const result = split(legs, spend())

		return {
			over,
			legs,
			result,
			rows: over.map((market, index) => ({
				market,
				worth: legs[index]?.worth ?? 0,
				taken: result.taken[index] ?? { units: 0, paid: 0, price: 0, value: 0 },
			})),
		}
	})

	function along() {
		const made = route()
		const tilt: Record<string, number[]> = { ...tilts() }

		for (const [index, market] of made.over.entries()) {
			const leg = made.legs[index]!
			const units = made.result.taken[index]?.units ?? 0

			if (units === 0) continue

			tilt[market.entity.id] = [...bought(leg.pool, leg.payoff, units).pool.tilt]
		}

		setTilts(tilt)
	}

	/** The pools this one has been said to be exclusive with. */
	const opposed = createMemo(() => {
		const market = here()

		return market === null ? [] : against(market, pairs())
	})

	/** Opening one up: the axis decides where the handles start. */
	function show(id: string) {
		const market = all().find(one => one.entity.id === id)

		if (market === undefined) return

		const { from: low, to: high } = market.axis
		const span = high - low

		setOpened(id)
		setLo(low + span / 3)
		setHi(low + (span * 2) / 3)
		setSpot(low + span / 2)
		setPart('yes')
		setSaid(figure(outcome(market.axis, moments(held(market)).mean)))
		setGive(
			figure(
				Math.abs(
					outcome(market.axis, low + span * 0.56) - outcome(market.axis, low + span / 2),
				),
			),
		)

		const believed: Record<string, number> = { ...mine() }
		const taken: Record<string, Part> = { ...sides() }

		believed[id] ??= moments(held(market)).mean
		taken[id] ??= 'yes'

		// Somebody holding one question against another is betting they come
		// out differently, so the other side is where the other leg starts.
		for (const other of against(market, pairs())) {
			believed[other.entity.id] ??= moments(held(other)).mean
			taken[other.entity.id] ??= taken[id] === 'yes' ? 'no' : 'yes'
		}

		setMine(believed)
		setSides(taken)
	}

	/** The payoff a choice of part comes to, on a given pool. */
	function shaped(of: Pool, axis: Axis, which: Part): number[] {
		const middle = (axis.from + axis.to) / 2

		if (which === 'yes') return side(of, middle, axis.to)
		if (which === 'no') return side(of, middle, axis.from)
		if (which === 'band') return band(of, lo(), hi())

		return hill(of, spot(), (axis.to - axis.from) / 14)
	}

	const payoff = createMemo(() => {
		const of = live()
		const market = here()

		return of === null || market === null ? null : shaped(of, market.axis, part())
	})

	/** What the stake would buy, before it has been spent. */
	const quote = createMemo(() => {
		const of = live()
		const shape = payoff()

		if (of === null || shape === null || !(stake() > 0)) return null

		return staked(of, shape, selling() ? -stake() : stake())
	})

	/** The belief, what it opened as, and where this trade would leave it. */
	const drawn = createMemo(() => {
		const of = live()

		if (of === null) return []

		const now = curve(of)
		const pending = quote()

		if (pending === null) return now

		const after = curve(pending.pool)

		return now.map((point, index) => ({ ...point, next: after[index]?.now }))
	})

	function trade() {
		const pending = quote()
		const market = here()

		if (pending === null || market === null) return

		setTilts(was => ({ ...was, [market.entity.id]: [...pending.pool.tilt] }))
	}

	/** Back to what it was opened as. */
	function forget(id: string) {
		setTilts(was => {
			const next = { ...was }

			delete next[id]

			return next
		})
	}

	async function declare(other: Market) {
		const market = here()

		if (market === null) return

		setBusy(true)
		setError('')

		try {
			await say(db, exclusion(market.entity.written, other.entity.written))
			setPairs(await exclusions(db))

			setSides(was => ({
				...was,
				[other.entity.id]: was[market.entity.id] === 'yes' ? 'no' : 'yes',
			}))
			setMine(was => ({
				...was,
				[other.entity.id]: was[other.entity.id] ?? moments(held(other)).mean,
			}))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to say it')
		} finally {
			setBusy(false)
		}
	}

	/** The pools that could still be said to exclude this one. */
	const candidates = createMemo(() => {
		const taken = new Set(opposed().map(one => one.entity.id))

		return all().filter(one => one.entity.id !== opened() && !taken.has(one.entity.id))
	})

	/** Which pools the plan is over: this one, and whichever are turned on. */
	const standing = createMemo(() => {
		const market = here()

		if (market === null) return []

		return [market, ...opposed().filter(one => facing()[one.entity.id] !== false)]
	})

	/**
	 * The plan: a payoff on each pool, what it pays if the believer is right,
	 * and the amount of each that spends the budget at one common edge.
	 */
	const plan = createMemo(() => {
		const over = standing()

		if (over.length === 0) return null

		const legs: Leg[] = over.map(market => {
			const of = held(market)
			const shape = shaped(of, market.axis, sides()[market.entity.id] ?? 'no')

			return {
				pool: of,
				payoff: shape,
				worth: worth(market, shape, mine()[market.entity.id] ?? moments(of).mean),
			}
		})

		return { over, legs, result: split(legs, budget()) }
	})

	/** The plan, a row at a time — an array, because that is what a list is. */
	const rows = createMemo(() => {
		const made = plan()

		if (made === null) return []

		return made.over.map((market, index) => ({
			market,
			worth: made.legs[index]?.worth ?? 0,
			taken: made.result.taken[index] ?? { units: 0, paid: 0, price: 0, value: 0 },
		}))
	})

	function take() {
		const made = plan()

		if (made === null) return

		const tilt: Record<string, number[]> = { ...tilts() }

		for (const [index, market] of made.over.entries()) {
			const leg = made.legs[index]!
			const units = made.result.taken[index]?.units ?? 0

			if (units === 0) continue

			tilt[market.entity.id] = [...bought(leg.pool, leg.payoff, units).pool.tilt]
		}

		setTilts(tilt)
	}

	/** How a place on an axis is written, as a reader of this page wants it. */
	const label = (axis: Axis) => (x: number) => reads(axis, x)

	<>
		<section class='markets'>
			<h1>markets</h1>

			<p class='note'>
				A market is a pool holding a density over an axis. Give it something to be
				about, say what its axis is, and put up the depth: a question with a yes and
				a no is the axis <code>0 to 1</code>, a quantity is whatever stretch you name,
				and a number that could be anything is every number there is. The pool opens
				flat, believing nothing — an opinion is something you buy.
			</p>

			@if (error() !== '') {
				<p class='bad'>{error()}</p>
			}

			<div class='opening'>
				<label class='field wide'>
					<span>about</span>

					<input
						value={subject()}
						placeholder='wins(team-a)'
						onInput={event => setSubject(event.currentTarget.value)}
					/>
				</label>

				<div class='field'>
					<span>axis</span>

					<div class='choices'>
						@for (const [name, text] of [
							['outcome', 'yes or no'],
							['range', 'a range'],
							['real', 'any number'],
						] as [Kind, string][]) {
							<button
								class={kind() === name ? 'choice on' : 'choice'}
								onClick={() => setKind(name)}
							>
								{text}
							</button>
						}
					</div>
				</div>

				@if (kind() === 'range') {
					<div class='pair'>
						<label class='field'>
							<span>from</span>

							<input
								type='number'
								value={from()}
								onInput={event => setFrom(Number(event.currentTarget.value))}
							/>
						</label>

						<label class='field'>
							<span>to</span>

							<input
								type='number'
								value={to()}
								onInput={event => setTo(Number(event.currentTarget.value))}
							/>
						</label>
					</div>
				}

				@if (kind() === 'real') {
					<div class='pair'>
						<label class='field'>
							<span>centred on</span>

							<input
								type='number'
								value={centre()}
								onInput={event => setCentre(Number(event.currentTarget.value))}
							/>
						</label>

						<label class='field'>
							<span>spread</span>

							<input
								type='number'
								value={width()}
								onInput={event => setWidth(Number(event.currentTarget.value))}
							/>
						</label>
					</div>
				}

				<label class='field'>
					<span>depth b</span>

					<input
						type='number'
						value={depth()}
						onInput={event => setDepth(Number(event.currentTarget.value))}
					/>
				</label>

				<button class='open' disabled={saying() === null || busy()} onClick={() => void open()}>
					open it
				</button>
			</div>

			@if (saying() !== null) {
				<p class='said'>
					<span class='maths' innerHTML={toMathml(saying()!, 'inline')} />

					<span class='aside'>
						{' '}— with {figure(depth() * KAPPA)} of capital behind it, which is
						the most it can lose.
					</span>

					<code class='form'>{write(saying()!)}</code>
				</p>
			}

			<div class='list'>
				@for (const market of ordered()) {
					<button
						class={market.entity.id === opened() ? 'row on' : 'row'}
						onClick={() => show(market.entity.id)}
					>
						<span class='about maths' innerHTML={equation(market.subject.form)} />

						<span class='axis'>{told(market.axis)}</span>

						<span class='at'>
							{reads(market.axis, moments(held(market)).mean)}
						</span>

						<span class='deep'>b {figure(market.depth)}</span>
					</button>
				}
			</div>

			@if (all().length === 0 && !busy()) {
				<p class='aside'>No pools yet. The one above is waiting to be opened.</p>
			}
		</section>

		@if (here() !== null) {
			<section class='pool'>
				<div class='head'>
					{/* The market as what it is: a quantity drawn from a pool
					    over the stretch its provider priced, at their depth. */}
					<span class='about maths' innerHTML={equation(here()!.entity.form)} />

					<button class='plain' onClick={() => forget(here()!.entity.id)}>
						forget the trades
					</button>
				</div>

				<Distribution
					from={here()!.axis.from}
					to={here()!.axis.to}
					curve={drawn()}
					marks={[]}
					at={moments(live()!).mean}
					spot={spot()}
					ticks={marks(here()!.axis)}
					below={below(live()!, spot())}
					label={label(here()!.axis)}
					onRaise={() => undefined}
					onPick={x => setSpot(x)}
				/>

				<div class='figures'>
					<span>
						<b>{reads(here()!.axis, moments(live()!).mean)}</b> expected
					</span>

					<span>
						<b>{reads(here()!.axis, moments(live()!).median)}</b> median
					</span>

					<span>
						<b>{figure(divergence(live()!))}</b> of {figure(whole(live()!))} taken
						from the provider
					</span>
				</div>

				<div class='buying'>
					<div class='choices'>
						@for (const [name, text] of PARTS) {
							<button
								class={part() === name ? 'choice on' : 'choice'}
								onClick={() => setPart(name)}
							>
								{text}
							</button>
						}
					</div>

					@if (part() === 'band') {
						<div class='pair'>
							<label class='field'>
								<span>from {reads(here()!.axis, lo())}</span>

								<input
									type='range'
									min={here()!.axis.from}
									max={here()!.axis.to}
									step={(here()!.axis.to - here()!.axis.from) / 200}
									value={lo()}
									onInput={event => setLo(Number(event.currentTarget.value))}
								/>
							</label>

							<label class='field'>
								<span>to {reads(here()!.axis, hi())}</span>

								<input
									type='range'
									min={here()!.axis.from}
									max={here()!.axis.to}
									step={(here()!.axis.to - here()!.axis.from) / 200}
									value={hi()}
									onInput={event => setHi(Number(event.currentTarget.value))}
								/>
							</label>
						</div>
					}

					<div class='pair'>
						<label class='field'>
							<span>{selling() ? 'take out' : 'put in'}</span>

							<input
								type='number'
								value={stake()}
								onInput={event => setStake(Number(event.currentTarget.value))}
							/>
						</label>

						<div class='field'>
							<span>side</span>

							<div class='choices'>
								<button
									class={selling() ? 'choice' : 'choice on'}
									onClick={() => setSelling(false)}
								>
									buy
								</button>

								<button
									class={selling() ? 'choice on' : 'choice'}
									onClick={() => setSelling(true)}
								>
									sell
								</button>
							</div>
						</div>
					</div>

					@if (quote() !== null) {
						<div class='quote'>
							<span>
								<b>{price(live()!, payoff()!).toFixed(4)}</b> a unit now
							</span>

							<span>
								<b>{figure(Math.abs(quote()!.units))}</b> units
							</span>

							<span>
								<b>{figure(Math.abs(quote()!.paid))}</b>{' '}
								{quote()!.paid < 0 ? 'back' : 'paid'}
							</span>

							<span>
								leaves it at <b>{reads(here()!.axis, moments(quote()!.pool).mean)}</b>
							</span>

							@if (quote()!.capped) {
								<span class='wall'>
									as far as the provider's capital reaches
								</span>
							}

							<button class='do' onClick={trade}>
								{selling() ? 'sell it' : 'buy it'}
							</button>
						</div>
					}

					<div class='across'>
						<div class='bar'>
							<span class='big'>across the pools on this question</span>

							<span class='aside'>
								{family().length} open · {route().over.length} can hear{' '}
								{reads(here()!.axis, coordinate(here()!.axis, value()))}
							</span>
						</div>

						<div class='pair'>
							<label class='field'>
								<span>say it will be</span>

								<input
									value={said()}
									onInput={event => setSaid(event.currentTarget.value)}
								/>
							</label>

							<label class='field'>
								<span>give or take</span>

								<input
									value={give()}
									onInput={event => setGive(event.currentTarget.value)}
								/>
							</label>

							<label class='field'>
								<span>to spend</span>

								<input
									type='number'
									value={spend()}
									onInput={event => setSpend(Number(event.currentTarget.value))}
								/>
							</label>

						</div>

						@if (route().over.length > 0) {
							<table class='legs'>
								<thead>
									<tr>
										<th>pool</th>
										<th>range</th>
										<th>depth</th>
										<th>worth</th>
										<th>price</th>
										<th>stake</th>
										<th>units</th>
									</tr>
								</thead>

								<tbody>
									@for (const line of route().rows) {
										<tr class={line.market.entity.id === opened() ? 'on' : ''}>
											<td>
												<span class='about maths' innerHTML={equation(line.market.subject.form)} />
											</td>

											<td class='num'>{told(line.market.axis)}</td>

											<td class='num'>{figure(line.market.depth)}</td>

											<td class='num'>{line.worth.toFixed(4)}</td>

											<td class='num'>{line.taken.price.toFixed(4)}</td>

											<td class='num'>{figure(line.taken.paid)}</td>

											<td class='num'>{figure(line.taken.units)}</td>
										</tr>
									}
								</tbody>
							</table>
						}

						<div class='quote'>
							<span>
								<b>{figure(route().result.paid)}</b> spent
							</span>

							<span>
								<b>{figure(route().result.value)}</b> worth, by your own numbers
							</span>

							<span>
								every dollar buys <b>{route().result.edge.toFixed(3)}×</b>
							</span>

							<button class='do' onClick={along}>
								buy it across them
							</button>
						</div>

						<p class='why'>
							A market is however many pools people have opened on the question, each
							over the range its provider chose. Saying a number does not pick one of
							them: it buys from all of them at once, cheapest first, and stops in each
							as soon as it is no longer the cheapest — which is the same rule the
							exclusivity plan uses, over different legs.
						</p>
					</div>

					<p class='why'>
						Every one of these is a part of the same distribution, and buying one is
						the same act: a payoff over the axis, priced at what the belief expects
						of it. <b>yes</b> is nothing below the middle rising to one at the top,
						which is what a person means by yes — not a coin that pays the same at
						51% as at 99%. <b>no</b> is that turned around. A <b>band</b> is priced
						at exactly the mass inside it, and a <b>point</b> is a hill where you
						think it lands. Selling is the same with the sign changed, and there is
						only so much belief to take out of one place, so a sale reports what the
						market will actually pay rather than what was asked.
					</p>
				</div>
			</section>
		}

		@if (here() !== null) {
			<section class='exclusive'>
				<h2>held against another</h2>

				<p class='note'>
					Nothing here knows that two questions cannot both come out yes. If you think
					they cannot, buy <b>yes</b> on one and <b>no</b> on the other: that is your
					exclusivity, bought at your prices with your money. How much of each has one
					answer — spend so that every dollar buys the same edge, because a dollar that
					would buy more edge elsewhere belongs elsewhere, and buying into a leg lifts
					its price until the legs level off.
				</p>

				@if (opposed().length > 0) {
					<div class='plan'>
						<div class='pair'>
							<label class='field'>
								<span>to spend</span>

								<input
									type='number'
									value={budget()}
									onInput={event => setBudget(Number(event.currentTarget.value))}
								/>
							</label>

							<div class='field'>
								<span>every dollar buys</span>

								<b class='edge'>
									{plan() === null ? '—' : `${plan()!.result.edge.toFixed(3)}×`}
								</b>
							</div>
						</div>

						<table class='legs'>
							<thead>
								<tr>
									<th>pool</th>
									<th>side</th>
									<th>you say</th>
									<th>worth</th>
									<th>price</th>
									<th>stake</th>
									<th>units</th>
								</tr>
							</thead>

							<tbody>
								@for (const line of rows()) {
									<tr>
										<td>
											<span class='about maths' innerHTML={equation(line.market.subject.form)} />
										</td>

										<td>
											<div class='choices'>
												@for (const [name, text] of PARTS.slice(0, 2)) {
													<button
														class={
															(sides()[line.market.entity.id] ?? 'no') ===
															name
																? 'choice on'
																: 'choice'
														}
														onClick={() =>
															setSides(was => ({
																...was,
																[line.market.entity.id]: name,
															}))
														}
													>
														{text}
													</button>
												}
											</div>
										</td>

										<td>
											<input
												class='small'
												type='number'
												step='any'
												value={outcome(
													line.market.axis,
													mine()[line.market.entity.id] ?? 0,
												)}
												onInput={event =>
													setMine(was => ({
														...was,
														[line.market.entity.id]: coordinate(
															line.market.axis,
															Number(event.currentTarget.value),
														),
													}))
												}
											/>
										</td>

										<td class='num'>{line.worth.toFixed(3)}</td>

										<td class='num'>{line.taken.price.toFixed(4)}</td>

										<td class='num'>{figure(line.taken.paid)}</td>

										<td class='num'>{figure(line.taken.units)}</td>
									</tr>
								}
							</tbody>
						</table>

						@if (plan() !== null) {
							<div class='quote'>
								<span>
									<b>{figure(plan()!.result.paid)}</b> spent
								</span>

								<span>
									<b>{figure(plan()!.result.value)}</b> worth, by your own numbers
								</span>

								<span>
									<b>
										{plan()!.result.paid > 1e-6
											? `${(plan()!.result.value / plan()!.result.paid).toFixed(2)}×`
											: '—'}
									</b>{' '}
									for the money
								</span>

								<button class='do' onClick={take}>
									buy the pair
								</button>
							</div>
						}

						<div class='others'>
							<p class='aside'>Said to be exclusive with this one:</p>

							<div class='list'>
								@for (const other of opposed()) {
									<button
										class={facing()[other.entity.id] === false ? 'row' : 'row on'}
										onClick={() =>
											setFacing(was => ({
												...was,
												[other.entity.id]: was[other.entity.id] === false,
											}))
										}
									>
										<span class='about maths' innerHTML={equation(other.subject.form)} />

										<span class='aside'>
											{facing()[other.entity.id] === false
												? 'left out'
												: 'in the plan'}
										</span>
									</button>
								}
							</div>
						</div>
					</div>
				}

				@if (candidates().length > 0) {
					<div class='others'>
						<p class='aside'>
							{opposed().length === 0
								? 'Nothing has been said to be exclusive with this one. Saying so is how the other side of a question gets found — it decides nothing for anybody:'
								: 'Say that another one excludes this too:'}
						</p>

						<div class='list'>
							@for (const other of candidates()) {
								<button class='row' onClick={() => void declare(other)}>
									<span class='about maths' innerHTML={equation(other.subject.form)} />

									<span class='aside'>say they exclude each other</span>
								</button>
							}
						</div>
					</div>
				}
			</section>
		}

		<style>
			.markets, .pool, .exclusive {
				max-width: 1100px;
				margin: 0 auto 28px;
				padding: 0 16px;
			}

			h1, h2 {
				font-weight: 600;
				letter-spacing: -0.01em;
				margin: 18px 0 6px;
			}

			h1 { font-size: 26px; }
			h2 { font-size: 18px; }

			.note, .why {
				color: #666;
				font-size: 13px;
				line-height: 1.6;
				max-width: 70ch;
			}

			.why { color: #888; margin-top: 14px; }

			.aside { color: #999; font-size: 12px; }

			.bad {
				color: #b4232a;
				font-size: 13px;
				background: #fff5f5;
				border: 1px solid #ffdddd;
				border-radius: 8px;
				padding: 8px 10px;
			}

			.opening {
				display: flex;
				flex-wrap: wrap;
				align-items: flex-end;
				gap: 10px 14px;
				margin: 14px 0 8px;
			}

			.field {
				display: flex;
				flex-direction: column;
				gap: 4px;
				font-size: 11px;
				color: #999;
			}

			.field.wide { flex: 1 1 280px; }

			.pair { display: flex; gap: 14px; align-items: flex-end; }

			input {
				border: 1px solid #e4e4ec;
				border-radius: 8px;
				padding: 7px 9px;
				font: inherit;
				font-size: 13px;
				color: #222;
				background: white;
				min-width: 7ch;
			}

			input[type='range'] { padding: 0; min-width: 180px; }

			input.small { width: 8ch; }

			input:focus { outline: 2px solid #c9ccff; border-color: #c9ccff; }

			.choices { display: flex; gap: 0; }

			.choice {
				border: 1px solid #e4e4ec;
				background: white;
				color: #666;
				font: inherit;
				font-size: 12px;
				padding: 7px 11px;
				cursor: pointer;
			}

			.choice:first-child { border-radius: 8px 0 0 8px; }
			.choice:last-child { border-radius: 0 8px 8px 0; }
			.choice + .choice { border-left: 0; }

			.choice.on {
				background: #646cff;
				border-color: #646cff;
				color: white;
			}

			.open, .do {
				border: 0;
				border-radius: 8px;
				background: #646cff;
				color: white;
				font: inherit;
				font-size: 13px;
				font-weight: 600;
				padding: 8px 16px;
				cursor: pointer;
			}

			.open:disabled { background: #d8d8e4; cursor: default; }

			.plain {
				border: 0;
				background: none;
				color: #999;
				font: inherit;
				font-size: 12px;
				cursor: pointer;
				text-decoration: underline;
			}

			.said { font-size: 12px; color: #777; margin: 2px 0 10px; }

			code, .form {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
			}

			.form { color: #4249d8; }

			/* A market reads as the equation it is, wherever it is named. */
			.maths {
				font-size: 15px;
				color: #222;
			}

			.said .maths { font-size: 14px; }

			.said .form { display: block; margin-top: 4px; color: #a9acd8; }

			.list { display: flex; flex-direction: column; gap: 4px; margin: 12px 0; }

			.row {
				display: flex;
				align-items: baseline;
				gap: 14px;
				border: 1px solid #eee;
				border-radius: 10px;
				background: white;
				padding: 9px 12px;
				font: inherit;
				text-align: left;
				cursor: pointer;
			}

			.row:hover { border-color: #c9ccff; }

			.row.on { border-color: #646cff; background: #f7f7ff; }

			.about { color: #222; }

			.row .axis { color: #999; font-size: 12px; }

			.row .at {
				margin-left: auto;
				font-weight: 600;
				color: #4249d8;
				font-size: 13px;
			}

			.row .deep { color: #bbb; font-size: 11px; }

			.head {
				display: flex;
				align-items: baseline;
				gap: 12px;
				margin: 18px 0 10px;
			}

			.head .plain { margin-left: auto; }

			.figures, .quote {
				display: flex;
				flex-wrap: wrap;
				align-items: center;
				gap: 18px;
				font-size: 12px;
				color: #777;
				margin: 10px 0;
			}

			.figures b, .quote b { color: #222; font-size: 13px; }

			.quote {
				border: 1px solid #eee;
				border-radius: 10px;
				background: #fcfcff;
				padding: 10px 12px;
			}

			.quote .do { margin-left: auto; }

			.wall {
				color: #b4232a;
				background: #fff5f5;
				border-radius: 6px;
				padding: 3px 8px;
			}

			.buying { margin-top: 14px; display: flex; flex-direction: column; gap: 10px; }

			.legs { border-collapse: collapse; width: 100%; font-size: 12px; margin: 10px 0; }

			.legs th {
				text-align: left;
				font-weight: 500;
				color: #aaa;
				font-size: 11px;
				border-bottom: 1px solid #eee;
				padding: 6px 8px;
			}

			.legs td { padding: 6px 8px; border-bottom: 1px solid #f6f6f9; }

			.legs td.num {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				color: #333;
			}

			.edge { color: #4249d8; font-size: 15px; }

			.bar {
				display: flex;
				align-items: baseline;
				gap: 12px;
			}

			.bar .big {
				font-weight: 600;
				font-size: 15px;
			}

			.across {
				margin-top: 16px;
				border-top: 1px solid #f0f0f3;
				padding-top: 14px;
				display: flex;
				flex-direction: column;
				gap: 10px;
			}

			.legs tr.on td { background: #f7f7ff; }

			.others { margin-top: 12px; }
		</style>
	</>
}
