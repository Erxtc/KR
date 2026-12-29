import { createEffect, createSignal } from 'solid-js'
import type { Address } from 'viem'

import { declared, look, nameOf, read, say } from '../shared/db'
import type { Entity, Written } from '../shared/db'
import { KNOTS, WAD, knotAt, parts, valueAt } from '../shared/market/shape.ts'
import type { Shape } from '../shared/market/shape.ts'
import { Curve } from './Curve.tsrx'
import type { Layer } from './Curve.tsrx'
import { Outline } from './Outline.tsrx'
import { db } from './db/index.ts'
import { me } from './chain.ts'
import { account } from './account.ts'
import {
	axisOf,
	back,
	backCurve,
	backing,
	belief,
	buy,
	cash,
	chance,
	claim,
	create,
	holding,
	money,
	pounds,
	quote,
	sell,
	settle,
	shown,
	standing,
	unback,
} from './market.ts'
import type { Standing } from './market.ts'

/** Every word written under a form, in the order it is written. */
function words(form: Written): string[] {
	return 'name' in form ? [form.name] : [...words(form.head), ...form.args.flatMap(words)]
}

/** The prediction a statement makes, wherever inside it it is made. */
function prediction(form: Written): Written | null {
	if ('name' in form) return null
	if (nameOf(form) === 'predict') return form

	return [form.head, ...form.args].reduce<Written | null>(
		(found, one) => found ?? prediction(one),
		null,
	)
}

/*
 * A market for a statement.
 *
 * A market is a statement that says what a prediction comes to —
 * `real_gdp(…) = predict([])(100, 1000)` — so there is nothing to fill in
 * beside it: the prediction is written in the statement and the range is the
 * two numbers it predicts over. Say that, and the contract is a hundred and
 * twenty-eight knots across it. From there a trader draws what they believe
 * and buys it, and a provider draws where they are willing to answer and
 * stands behind it — the same shape, read two ways.
 */
export function Predict() @{
	const [search, setSearch] = createSignal('real_gdp')
	const [markets, setMarkets] = createSignal<Entity[]>([])

	const [text, setText] = createSignal(
		'real_gdp(region, time_range, currency) = predict([])(0, 1000)',
	)
	const [depth, setDepth] = createSignal('100')

	const [at, setAt] = createSignal<Address | null>(null)
	const [stands, setStands] = createSignal<Standing | null>(null)
	const [said, setSaid] = createSignal<bigint[]>([])
	const [stood, setStood] = createSignal<bigint[]>([])
	const [mine, setMine] = createSignal<bigint[]>([])
	const [purse, setPurse] = createSignal(0n)

	const [bet, setBet] = createSignal<Shape>({ kind: 'bell', from: 40, peak: 64, to: 88 })
	const [size, setSize] = createSignal('100')
	const [price, setPrice] = createSignal<bigint | null>(null)
	const [odds, setOdds] = createSignal(0n)

	const [cover, setCover] = createSignal<Shape>({ kind: 'flat', from: 0, peak: 64, to: 127 })
	const [stake, setStake] = createSignal('1000')

	const [busy, setBusy] = createSignal<string | null>(null)
	const [note, setNote] = createSignal<string | null>(null)
	const [trouble, setTrouble] = createSignal<string | null>(null)

	/**
	 * The range the statement predicts over.
	 *
	 * `predict` holds an interval, so the numbers under it are the start and
	 * the end wherever they are written — `predict([])(0, 1000)` and
	 * `predict([](0, 1000))` say the same thing and both land here.
	 */
	const span = (): [number, number] | null => {
		let said: Written | null = null

		try {
			said = prediction(read(text()))
		} catch {
			return null
		}

		if (said === null) return null

		const [lo, hi] = words(said)
			.filter(one => /^-?\d+(\.\d+)?$/.test(one))
			.map(Number)

		return lo === undefined || hi === undefined || hi <= lo ? null : [lo, hi]
	}

	const from = () => span()?.[0] ?? 0
	const to = () => span()?.[1] ?? 1000

	const axis = () => (stands() === null ? { lo: from(), step: (to() - from()) / (KNOTS - 1) } : axisOf(stands()!))

	/** Do a thing to the chain, and say what happened either way. */
	async function doing(what: string, deed: () => Promise<void>) {
		if (busy() !== null) return

		setBusy(what)
		setTrouble(null)
		setNote(null)

		try {
			await deed()
			setNote(`${what} — done`)
			await again()
		} catch (err) {
			const why = err instanceof Error ? err.message : String(err)

			setTrouble(why.split('\n')[0] ?? why)
		} finally {
			setBusy(null)
		}
	}

	/** Everything the market says about itself, read again. */
	async function again() {
		const market = at()

		if (market === null) return

		const who = me()

		const [now, density, stands, purseful] = await Promise.all([
			standing(market),
			belief(market),
			backing(market),
			who === null ? Promise.resolve(0n) : money(who),
		])

		setStands(now)
		setSaid(density)
		setStood(stands)
		setPurse(purseful)
		setMine(who === null ? [] : await holding(market, who))
	}

	/**
	 * What the words are asking for, and `predict` as well.
	 *
	 * A market is a prediction said about a statement, so a statement with no
	 * prediction about it is not a market and there is nothing here to show
	 * for it. Saying one is what the keys below are for.
	 */
	async function find(query: string) {
		try {
			const found = await look(db, `${query} predict`, 24)

			// A market says what a prediction comes to, so what is said about
			// one — where it stands, who said it — is not another market.
			setMarkets(found.filter(one => nameOf(one.written) === '=').slice(0, 12))
		} catch {
			setMarkets([])
		}
	}

	createEffect(
		() => search().trim(),
		query => void (query === '' ? setMarkets([]) : find(query)),
	)

	/** The statement, and where its market stands if it has been opened. */
	async function enter(market: Entity) {
		setText(market.form)
		setAt(await standsAt(market))

		if (at() !== null) void again()
	}

	/**
	 * Where a market stands, which is said about the market and not by it.
	 *
	 * What the statement says is what the market is for; the address is only
	 * where that market happens to be, so it is a further thing said about it.
	 */
	async function standsAt(market: Entity): Promise<Address | null> {
		for (const one of await db.find([market])) {
			if (one.argument(0)?.name !== 'at') continue

			const where = one.argument(1)?.argument(1)?.name

			if (where?.startsWith('0x')) return where as Address
		}

		return null
	}

	function open() {
		return doing('Opening the market', async () => {
			const range = span()

			if (range === null) throw new Error('The statement predicts over no range')

			const form = declared(read(text()))
			const market = (await say(db, form)).entity
			const here = await standsAt(market)

			if (here !== null) {
				setAt(here)

				return
			}

			const where = await create(range[0], range[1], pounds(depth()), 100)

			await say(db, declared({ head: { name: 'at' }, args: [form, { name: where }] }))

			setAt(where)
		})
	}

	/** What the shape would cost, asked of the market itself. */
	createEffect(
		() => [at(), bet(), size()] as const,
		() => {
			const market = at()

			if (market === null || stands() === null) return

			const want = pounds(size())

			void (async () => {
				try {
					setPrice(await quote(market, bet(), want))
					setOdds(await chance(market, bet().from, bet().to))
				} catch {
					setPrice(null)
				}
			})()
		},
	)

	/** What the market believes, as heights to draw it at. */
	const guess = (): Layer[] => {
		const density = said()
		const tall = density.reduce((most, one) => (one > most ? one : most), 0n)

		if (tall === 0n) return []

		return [{ heights: density.map(one => Number(one) / Number(tall)), tone: '#0f172a' }]
	}

	/** Whether the shape covers everything, evenly — which `back` does for far less. */
	const whole = () =>
		cover().kind === 'flat' && cover().from <= 0 && cover().to >= KNOTS - 1

	/**
	 * What stands behind each knot now, and what would stand behind it after.
	 *
	 * Cover is not a price: a knot can only ever owe what the floor and the
	 * cover at it allow, so adding cover moves no belief and there is nothing
	 * to arbitrage. What it moves is the ceiling — so the two lines are the
	 * ceiling now and the ceiling after, on one scale.
	 */
	const ceiling = (): Layer[] => {
		const now = stood()
		const here = stands()

		if (now.length === 0 || here === null) return []

		const more = parts(cover())
		const size = pounds(stake())

		const was = now.map(one => here.floor + one)
		const next = was.map((one, knot) => {
			if (whole()) return one + size

			const part = more.part[knot - more.from]

			return part === undefined ? one : one + (size * part) / WAD
		})

		const tall = next.reduce((most, one) => (one > most ? one : most), 1n)

		return [
			{ heights: was.map(one => Number(one) / Number(tall)), tone: '#0ea472' },
			{ heights: next.map(one => Number(one) / Number(tall)), tone: '#0ea472', dashed: true },
		]
	}

	const worth = () => {
		const got = mine()

		return got.length === 0 ? 0n : got.reduce((most, one) => (one > most ? one : most), 0n)
	}

	<main class='mx-auto my-16 max-w-[1100px] p-6 font-sans'>
		<h1 class='text-3xl font-bold text-[#646cff]'>Predict</h1>

		<div class='mt-8 grid grid-cols-[360px_1fr] gap-8'>
			<div>
				<input
					class='block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#646cff]'
					value={search()}
					onInput={event => setSearch(event.currentTarget.value)}
					placeholder='real_gdp sweden'
				/>

				<p class='mt-2 font-mono text-xs text-slate-400'>
					a word is a thing it has to answer to — {markets().length} market
					{markets().length === 1 ? '' : 's'}
				</p>

				<div class='mt-2 max-h-64 overflow-y-auto divide-y divide-slate-100'>
					@for (const found of markets()) {
						<button
							class='flex w-full items-center gap-2 py-2 text-left font-mono text-sm text-slate-600 hover:text-[#646cff]'
							onClick={() => void enter(found)}>
							<span class='h-1.5 w-1.5 shrink-0 rounded-full bg-[#0ea472]' />

							<span class='truncate'>{found.argument(0)?.form ?? found.form}</span>
						</button>
					}
				</div>

				<div class='mt-6'>
					<Outline text={text()} onText={setText} />
				</div>

				<div class='mt-6 flex items-end gap-3'>
					<label class='block'>
						<span class='block font-mono text-xs text-slate-400'>depth</span>

						<input
							class='mt-1 block w-24 rounded-lg border border-slate-200 px-2 py-1 font-mono text-sm outline-none focus:border-[#646cff]'
							value={depth()}
							onInput={event => setDepth(event.currentTarget.value)}
						/>
					</label>

					<p class='font-mono text-xs text-slate-400'>
						{span() === null
							? 'the statement predicts over no range'
							: `predicts over ${from()} … ${to()}`}
					</p>
				</div>

				<button
					class='mt-4 w-full rounded-lg bg-[#646cff] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#535bf2] disabled:bg-slate-200 disabled:text-slate-400'
					disabled={
						busy() !== null || account() === null || cash === null || span() === null
					}
					onClick={open}>
					{at() === null ? 'Open the market' : 'Find it again'}
				</button>

				@if (cash === null) {
					<p class='mt-2 font-mono text-xs text-amber-600'>No cash on this chain — run scripts/chain.ts</p>
				}

				@if (account() === null) {
					<p class='mt-2 font-mono text-xs text-slate-400'>Connect a wallet to open a market.</p>
				}

				@if (at()) {
					<p class='mt-3 break-all font-mono text-xs text-slate-400'>{at()}</p>
				}

				@if (note()) {
					<p class='mt-3 rounded-lg bg-emerald-50 p-2 font-mono text-xs text-emerald-700'>{note()}</p>
				}

				@if (trouble()) {
					<p class='mt-3 break-all rounded-lg bg-red-50 p-2 font-mono text-xs text-red-700'>{trouble()}</p>
				}
			</div>

			<div>
				@if (stands()) {
					<div class='flex gap-6 font-mono text-xs text-slate-500'>
						<span>depth {shown(stands()!.depth, 0)}</span>
						<span>cover {shown(stands()!.floor, 0)}</span>
						<span>held {shown(stands()!.held, 0)}</span>
						<span>staked {shown(stands()!.staked, 0)}</span>
						<span class='ml-auto'>yours {shown(purse(), 0)}</span>
					</div>
				}

				<section class='mt-4 rounded-xl border border-slate-200 p-4'>
					<h2 class='font-semibold text-slate-700'>Buy a belief</h2>

					<p class='mt-1 text-xs text-slate-400'>
						Drag the ends to set the range and the peak to lean it either way. What you are paid is
						the height where the answer lands.
					</p>

					<div class='mt-4'>
						<Curve shape={bet()} onShape={setBet} axis={axis()} behind={guess()} />
					</div>

					<div class='mt-4 flex items-end gap-3'>
						<label class='block'>
							<span class='block font-mono text-xs text-slate-400'>size at the peak</span>

							<input
								class='mt-1 w-32 rounded-lg border border-slate-200 px-2 py-1 font-mono text-sm outline-none focus:border-[#646cff]'
								value={size()}
								onInput={event => setSize(event.currentTarget.value)}
							/>
						</label>

						<div class='font-mono text-xs text-slate-500'>
							<div>costs {price() === null ? '—' : shown(price()!)}</div>
							<div class='text-slate-400'>market says {shown(odds() * 100n)}% in range</div>
						</div>

						<button
							class='ml-auto rounded-lg bg-[#646cff] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#535bf2] disabled:bg-slate-200 disabled:text-slate-400'
							disabled={at() === null || busy() !== null || price() === null}
							onClick={() =>
								doing('Buying', () =>
									buy(at()!, bet(), pounds(size()), ((price() ?? 0n) * 110n) / 100n),
								)
							}>
							Buy
						</button>

						<button
							class='rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:border-[#646cff] disabled:text-slate-300'
							disabled={at() === null || busy() !== null || worth() === 0n}
							onClick={() => doing('Selling', () => sell(at()!, bet(), pounds(size()), 0n))}>
							Sell
						</button>
					</div>

					@if (worth() > 0n) {
						<p class='mt-3 font-mono text-xs text-slate-400'>
							you hold up to {shown(worth())} at a knot
						</p>
					}
				</section>

				<section class='mt-6 rounded-xl border border-slate-200 p-4'>
					<h2 class='font-semibold text-slate-700'>Provide liquidity</h2>

					<p class='mt-1 text-xs text-slate-400'>
						A pound answers for a pound wherever the answer lands, because only one answer lands — so
						a pound flat is cover over the whole range, and that is the shape that does not care how
						it comes out. Cover sets no price and moves no belief, so there is nothing to arbitrage on
						the way in: the lines are what can be owed at each knot now, and after yours.
					</p>

					<div class='mt-4'>
						<Curve
							shape={cover()}
							onShape={setCover}
							axis={axis()}
							behind={[...guess(), ...ceiling()]}
							tone='#0ea472'
						/>
					</div>

					<div class='mt-4 flex items-end gap-3'>
						<label class='block'>
							<span class='block font-mono text-xs text-slate-400'>cover at the peak</span>

							<input
								class='mt-1 w-32 rounded-lg border border-slate-200 px-2 py-1 font-mono text-sm outline-none focus:border-[#646cff]'
								value={stake()}
								onInput={event => setStake(event.currentTarget.value)}
							/>
						</label>

						<p class='max-w-[280px] font-mono text-xs text-slate-400'>
							{whole()
								? 'flat over the whole range — four numbers however fine the axis'
								: 'shaped cover answers only where it stands, so it is a view as well as liquidity'}
						</p>

						<button
							class='ml-auto rounded-lg bg-[#0ea472] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#0c8c61] disabled:bg-slate-200 disabled:text-slate-400'
							disabled={at() === null || busy() !== null}
							onClick={() =>
								doing('Providing', () =>
									// Flat over everything is the same cover for far less work, so the
									// cheap way is taken whenever it is the same thing.
									whole()
										? back(at()!, pounds(stake()))
										: backCurve(at()!, cover(), pounds(stake())),
								)
							}>
							Provide
						</button>

						<button
							class='rounded-lg px-3 py-2 text-sm text-slate-400 transition hover:text-slate-700 disabled:text-slate-300'
							disabled={at() === null || busy() !== null}
							onClick={() => doing('Taking cover back', () => unback(at()!))}>
							Unback
						</button>
					</div>
				</section>

				@if (at()) {
					<section class='mt-6 rounded-xl border border-slate-200 p-4'>
						<h2 class='font-semibold text-slate-700'>Settle</h2>

						<p class='mt-1 text-xs text-slate-400'>
							Whoever opened the market says how it came out, once, and then everyone takes what
							they are owed.
						</p>

						<div class='mt-3 flex items-end gap-3'>
							<label class='block'>
								<span class='block font-mono text-xs text-slate-400'>the answer</span>

								<input
									class='mt-1 w-40 rounded-lg border border-slate-200 px-2 py-1 font-mono text-sm outline-none focus:border-[#646cff]'
									value={String(Math.round(valueAt(axis(), bet().peak)))}
									onInput={event =>
										setBet({ ...bet(), peak: knotAt(axis(), Number(event.currentTarget.value)) })
									}
								/>
							</label>

							<button
								class='rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:border-[#646cff] disabled:text-slate-300'
								disabled={busy() !== null || stands()?.settled === true}
								onClick={() =>
									doing('Settling', () =>
										settle(at()!, BigInt(Math.round(valueAt(axis(), bet().peak)))),
									)
								}>
								Settle at the peak
							</button>

							<button
								class='rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 transition hover:border-[#646cff] disabled:text-slate-300'
								disabled={busy() !== null || stands()?.settled !== true}
								onClick={() => doing('Claiming', () => claim(at()!))}>
								Claim
							</button>

							@if (stands()?.settled) {
								<span class='font-mono text-xs text-slate-500'>
									answered {String(stands()!.answer)}
								</span>
							}
						</div>
					</section>
				}

				@if (busy()) {
					<p class='mt-4 font-mono text-xs text-slate-400'>{busy()}…</p>
				}
			</div>
		</div>
	</main>
}
