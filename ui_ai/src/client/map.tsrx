import { createMemo, createSignal } from 'solid-js'

import { db } from './db'
import { Distribution } from './Distribution.tsrx'

import {
	amount,
	axes,
	below,
	bought,
	curve,
	densityAt,
	divergence,
	figure,
	hill,
	numeric,
	pathKey,
	pool,
	price,
	properties,
	raised,
	shapeOf,
	shown,
	split,
	through,
	tick,
	valueOf,
	whole,
	KIND,
} from '../shared/db'
import type { Entity, Leg, Of, Pool } from '../shared/db'
import { ISO, spoken } from '../shared/world/regions'
import { scale } from '../shared/world/colour'
import { VIEW, WORLD } from '../shared/world/world'

/**
 * A year, and what you think it will come to.
 *
 * `width` is how sure you are, in years: a narrow hill says the value lands on
 * that year and not beside it, a wide one says about then. It is the only
 * thing a confidence can be here, because the market holds a shape over the
 * axis and a belief about one year *is* a shape over the axis.
 */
interface Guess {
	at: number
	value: string
	width: number
}

/** What one region has to say, and the market that holds it. */
interface Series {
	region: string
	iso: number
	at: number[]
	values: number[]

	/** Nothing is held over a single moment: a trajectory needs room to go. */
	held: Pool | null
}

/** A region whose trajectory is there to be argued with. */
type Open = Series & { held: Pool }

/** How the numbers are being read. */
type Read = 'value' | 'growth' | 'change'

/** The three properties a map needs: who it is about, when, and how much. */
interface Where {
	region: string[]
	value: string[]
	when: string[] | null
}

/**
 * Which property is the globe, which is the bottom, and which is the answer.
 *
 * A function of a region and a moment draws a world that moves; a function of
 * a region alone draws a world that stands still. These are not two kinds of
 * thing needing two readers — one simply has a property the other lacks. So
 * the same three properties are looked for either way and the moment is
 * allowed to come back missing, which is the whole of the difference.
 */
function where(all: Of[]): Where | null {
	const how = axes(all)

	if (how === null) return null

	const rest = properties(all).filter(path => pathKey(path) !== pathKey(how.value))
	const region = rest.find(path =>
		all.some(one => ISO[valueOf(one.entity, path) ?? ''] !== undefined),
	)

	if (region === undefined) return null

	const when = rest.find(
		path =>
			pathKey(path) !== pathKey(region) && KIND[path[path.length - 1] ?? ''] !== undefined,
	)

	return { region, value: how.value, when: when ?? null }
}

/**
 * The world, coloured by what a function comes to.
 *
 * Every country is the same question asked of a different region, so the map
 * is a function with its first input spread over the globe and its second
 * running along the bottom. Underneath each one is a market holding a density
 * over time, opening at exactly what the stated numbers say: the colour is
 * that density read at the moment the slider is at, scaled by the one stated
 * value it is pinned to. Drag a country's curve and its colour follows,
 * which is the whole of what this page is for — saying what you think the
 * world will be, in the same units as what is already known.
 */
export function MapPage() @{
	const [query, setQuery] = createSignal('population')
	const [found, setFound] = createSignal<Entity[]>([])
	const [name, setName] = createSignal('')
	const [of, setOf] = createSignal<Of[]>([])
	const [when, setWhen] = createSignal(0)
	const [playing, setPlaying] = createSignal(false)
	const [seconds, setSeconds] = createSignal(10)
	const [read, setRead] = createSignal<Read>('value')
	const [straight, setStraight] = createSignal(false)
	const [numbers, setNumbers] = createSignal(true)

	/* Which stated years the shape is measured against. None means the first. */
	const [tied, setTied] = createSignal<number[]>([])
	const [here, setHere] = createSignal<string | null>(null)
	const [tilts, setTilts] = createSignal<Record<string, number[]>>({})
	const [depth, setDepth] = createSignal(2000)

	/* Where the colours end, when the numbers' own ends are not what is wanted. */
	const [floor, setFloor] = createSignal('')
	const [roof, setRoof] = createSignal('')

	/* What you think the years will come to, and what you will spend saying so. */
	const [guesses, setGuesses] = createSignal<Guess[]>([])
	const [relative, setRelative] = createSignal(false)
	const [budget, setBudget] = createSignal(500)
	const [busy, setBusy] = createSignal(false)
	const [error, setError] = createSignal('')

	/** Which names there are to ask about. */
	async function look(text: string) {
		setQuery(text)

		if (text.trim() === '') {
			setFound([])

			return
		}

		try {
			setFound(await db.search(text.trim(), 10, 0, 'name'))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to search')
		}
	}

	/** Everything said of one name, which for a function is all of its values. */
	async function choose(text: string) {
		setBusy(true)
		setError('')
		setFound([])
		setQuery(text)
		setName(text)
		setHere(null)

		try {
			const entity = await db.entity(text)
			const above = await db.find([entity])
			const parts = new Set(above.flatMap(one => one.arguments.map(argument => argument.id)))

			setOf(
				above
					.filter(one => !parts.has(one.id))
					.map(one => ({ entity: one, shape: shapeOf(one) })),
			)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Nothing is said of that')
			setOf([])
		} finally {
			setBusy(false)
		}
	}

	/** Where the function keeps its region, its moment and its answer. */
	const laid = createMemo(() => (of().length === 0 ? null : where(of())))

	/**
	 * One series per region, and under each a market opening at what is stated.
	 *
	 * The statements are read as they are: whatever is a region goes on the
	 * globe, whatever is a moment goes along the bottom, and the rest is the
	 * answer. A region said once has a value and no trajectory; a region said
	 * over years has both.
	 */
	const world = createMemo((): Series[] => {
		const place = laid()

		if (place === null) return []

		const found = new Map<string, Map<number, number>>()

		for (const one of of()) {
			const region = valueOf(one.entity, place.region)
			const text = valueOf(one.entity, place.value)

			if (region === null || ISO[region] === undefined) continue
			if (text === null || !numeric(text)) continue

			const at =
				place.when === null
					? 0
					: Number(tick(shown(place.when, valueOf(one.entity, place.when))))

			if (!Number.isFinite(at)) continue

			// The same region and moment said twice is one fact, not two.
			const points = found.get(region) ?? new Map<number, number>()

			points.set(at, Number(text))
			found.set(region, points)
		}

		const out: Series[] = []

		for (const [region, points] of found) {
			const said = [...points.entries()]
				.map(([at, value]) => ({ at, value }))
				.sort((one, other) => one.at - other.at)

			const total = said.reduce((sum, point) => sum + point.value, 0)

			if (said.length === 0) continue

			const common = { region, iso: ISO[region]!, at: said.map(point => point.at) }
			const values = said.map(point => point.value)

			if (said.length < 2 || total <= 0) {
				out.push({ ...common, values, held: null })

				continue
			}

			const base = pool(
				said[0]!.at,
				said[said.length - 1]!.at,
				depth(),
				through(said.map(point => point.at), values.map(value => value / total)),
			)
			const kept = tilts()[region]

			out.push({
				...common,
				values,
				held: kept !== undefined && kept.length === base.tilt.length ? { ...base, tilt: kept } : base,
			})
		}

		return out
	})

	/** Every moment anything is said at, which is what the slider runs along. */
	const years = createMemo(() =>
		[...new Set(world().flatMap(one => one.at))].sort((one, other) => one - other),
	)

	const from = () => years()[0] ?? 0
	const to = () => years()[years().length - 1] ?? 0

	/** Whether there is a trajectory at all, or only the one moment. */
	const moving = () => to() > from()

	/**
	 * How the numbers are actually being read.
	 *
	 * Growth and change are both readings of a trajectory, and a function said
	 * at one moment has none — so for such a function they simply do not
	 * apply, and the level is what is left. Remembering the choice rather than
	 * resetting it means going back to a function that does move puts the
	 * reading back the way it was.
	 */
	const reads = (): Read => (moving() ? read() : 'value')

	/** Where the slider is, held inside whatever the function covers. */
	const now = createMemo(() => {
		const one = world()

		if (one.length === 0) return 0

		return Math.min(to(), Math.max(from(), when() === 0 ? from() : when()))
	})

	/**
	 * What turns a shape back into people or dollars.
	 *
	 * A distribution says only how its places stand to one another, so the
	 * units have to be tied to something stated. One stated value is enough.
	 * Several ask for the single scale that comes closest to all of them,
	 *
	 *     k = Σ d·v / Σ d²
	 *
	 * which is the same arithmetic and gives back exactly the single tie when
	 * there is one. Tying it to the early years — the ones that were counted
	 * rather than projected — is the usual thing to want.
	 */
	const ties = createMemo(() => {
		const out = new Map<string, number>()

		for (const one of world()) {
			if (one.held === null) continue

			const all = one.at.map((at, index) => ({ at, value: one.values[index]! }))
			const some = all.filter(point => tied().includes(point.at))
			const anchors = some.length > 0 ? some : all.slice(0, 1)

			let top = 0
			let bottom = 0

			for (const anchor of anchors) {
				const density = densityAt(one.held, anchor.at)

				top += density * anchor.value
				bottom += density * density
			}

			out.set(one.region, bottom === 0 ? 0 : top / bottom)
		}

		return out
	})

	/** What a region comes to at a moment, in the function's own units. */
	function level(one: Series, at: number): number | null {
		if (one.held === null) return one.values[0] ?? null

		const k = ties().get(one.region) ?? 0

		return k <= 0 ? null : k * densityAt(one.held, at)
	}

	/**
	 * What one region comes to at a moment, read however it is being read.
	 *
	 * Change needs no tie at all — the scale cancels out of a ratio — which is
	 * why the rise and fall across the years is the part of this that is
	 * really being traded, and the level only the part that is stated.
	 */
	function says(one: Series, at: number): number | null {
		if (reads() !== 'change') {
			const value = level(one, at)

			if (value === null || reads() === 'value') return value

			const first = level(one, one.at[0]!)

			return first === null || first === 0 ? null : (value / first) * 100
		}

		if (one.held === null) return null

		const held = one.held
		const step = Math.min(0.5, (held.to - held.from) / 50)
		const low = Math.max(held.from, at - step)
		const high = Math.min(held.to, at + step)
		const here = densityAt(held, at)

		if (here <= 0 || high <= low) return null

		return ((densityAt(held, high) - densityAt(held, low)) / ((high - low) * here)) * 100
	}

	/** How a reading is written: a level is an amount, a change is a rate. */
	function reading(value: number): string {
		return reads() === 'change'
			? `${value > 0 ? '+' : ''}${value.toFixed(Math.abs(value) >= 10 ? 0 : 1)}%`
			: figure(value)
	}

	/** Where the open country stands at the moment the slider is at. */
	function standing(one: Open): string {
		const at = now().toFixed(1)
		const said = reading(says(one, now()) ?? 0)

		if (reads() === 'change') return `at ${at} it is moving ${said} a year`
		if (reads() === 'growth') return `at ${at} it stands at ${said}, against 100 in ${one.at[0]}`

		const anchors = tied().length > 0 ? tied() : [one.at[0]!]

		return `${name()} at ${at} is ${said}, measured against ${anchors.join(', ')}`
	}

	/** What is on the map now, and what the colours are stretched over. */
	const painted = createMemo(() => {
		const at = now()
		const values = new Map<number, { region: string; value: number }>()

		for (const one of world()) {
			const value = says(one, at)

			if (value !== null) values.set(one.iso, { region: one.region, value })
		}

		return values
	})

	/**
	 * The colours are stretched over the whole period, not over the moment, so
	 * that running the years through shows the world changing rather than the
	 * key changing underneath it.
	 */
	const every = createMemo(() => {
		const all: number[] = []

		for (const one of world()) {
			for (const at of one.at) {
				const value = says(one, at)

				if (value !== null) all.push(value)
			}
		}

		return all
	})

	/** The value a given way up the sorted list: where a tail gets cut. */
	function edge(values: number[], part: number): number | undefined {
		const sorted = values.filter(Number.isFinite).sort((one, other) => one - other)

		return sorted[Math.min(sorted.length - 1, Math.round(part * (sorted.length - 1)))]
	}

	/**
	 * A rate is nearly all outliers.
	 *
	 * Every country in a normal year moves by a percent or two, and the ends
	 * of the range are a handful of war and migration years that have nothing
	 * to do with the rest. Stretched to reach them the map goes blank. So a
	 * change opens cut at the ninety-fifth percentile — written in the key, so
	 * it can be seen and widened — while a level, whose ends mean something,
	 * opens at its own.
	 */
	const key = createMemo(() => {
		const all = every()
		const cut = reads() === 'change' ? edge(all.map(Math.abs), 0.95) : undefined

		return scale(all, straight() ? 'linear' : undefined, {
			low: amount(floor()) ?? (cut === undefined ? undefined : -cut),
			high: amount(roof()) ?? cut,

			/* A rise and a fall are not more and less of one thing, so a
			   reading of change is measured away from standing still. */
			about: reads() === 'change' ? 0 : undefined,
		})
	})

	/**
	 * The numbers that fit inside the countries they belong to.
	 *
	 * A colour says which country is bigger and a number says by how much, so
	 * both belong on the map — but only where there is room. The biggest
	 * piece of each country is measured, and anything that would have to be
	 * written smaller than it can be read, or that would land on a number
	 * already written, is left to the key and the tooltip. Big countries are
	 * served first, so what gets dropped in a crowded corner of Europe is the
	 * number nobody could have read there anyway.
	 */
	const labels = createMemo(() => {
		if (!numbers()) return []

		const out: { x: number; y: number; size: number; text: string }[] = []
		const taken: { x: number; y: number; wide: number; tall: number }[] = []

		const room = [...WORLD].sort(
			(one, other) => other.at.wide * other.at.tall - one.at.wide * one.at.tall,
		)

		for (const country of room) {
			const said = painted().get(country.iso)

			if (said === undefined) continue

			const text = reading(said.value)
			const size = Math.min(9, country.at.tall * 0.5, (country.at.wide * 1.5) / text.length)

			if (size < 4.2) continue

			const box = {
				x: country.at.x,
				y: country.at.y,
				wide: text.length * size * 0.62,
				tall: size * 1.25,
			}

			const over = taken.some(
				other =>
					Math.abs(other.x - box.x) < (other.wide + box.wide) / 2 &&
					Math.abs(other.y - box.y) < (other.tall + box.tall) / 2,
			)

			if (over) continue

			taken.push(box)
			out.push({ x: box.x, y: box.y, size, text })
		}

		return out
	})

	/** The ends a reader would get by cutting the tails off rather than typing. */
	function trim() {
		const low = edge(every(), 0.05)
		const high = edge(every(), 0.95)

		if (low === undefined || high === undefined) return

		setFloor(figure(low))
		setRoof(figure(high))
	}

	/** The region being looked at, said once or said over years. */
	const chosen = createMemo(() => {
		const which = here()

		return which === null ? null : world().find(one => one.region === which) ?? null
	})

	/** And the same region, when there is a trajectory to argue with. */
	const shape = createMemo((): Open | null => {
		const one = chosen()

		return one === null || one.held === null ? null : (one as Open)
	})

	/** Run the years through, in however long was asked for. */
	function play() {
		if (playing()) {
			setPlaying(false)

			return
		}

		setPlaying(true)

		const span = to() - from()
		const started = performance.now()
		const was = now() >= to() ? from() : now()

		const step = (at: number) => {
			if (!playing()) return

			const part = (at - started) / (seconds() * 1000)
			const reached = was + part * span

			if (reached >= to()) {
				setWhen(to())
				setPlaying(false)

				return
			}

			setWhen(reached)
			requestAnimationFrame(step)
		}

		requestAnimationFrame(step)
	}

	// Space runs it, the way space runs anything that moves.
	window.addEventListener('keydown', event => {
		if (event.key !== ' ' || event.target !== document.body) return

		event.preventDefault()
		play()
	})

	function pull(x: number, height: number) {
		const one = shape()

		if (one !== null) setTilts(all => ({ ...all, [one.region]: raised(one.held, x, height).tilt }))
	}

	function listen() {
		const one = shape()

		if (one !== null) setTilts(all => ({ ...all, [one.region]: one.held.tilt.map(() => 0) }))
	}

	/**
	 * What a guess asks the shape to be where it is made.
	 *
	 * A guess is said in the function's own units and the market holds a
	 * density, so it is divided by the same tie that turns one into the other.
	 */
	function want(one: Open, guess: Guess): number | null {
		const said = amount(guess.value)
		const k = ties().get(one.region) ?? 0

		if (said === undefined || k <= 0) return null

		const asked = relative() ? (level(one, one.at[0]!) ?? 0) * (1 + said / 100) : said

		return asked > 0 ? asked / k : null
	}

	/**
	 * The belief of somebody who holds every one of their guesses at once.
	 *
	 * Each guess is reached the way one guess is always reached — by raising
	 * the shape there — and raising one place pushes the others down, because
	 * this is a distribution. So the guesses are gone round twice: the second
	 * pass is each of them answering what the others did to it, which is what
	 * makes the result a single coherent view rather than a list of wishes.
	 */
	const wanted = createMemo(() => {
		const one = shape()

		if (one === null) return null

		let out = one.held

		for (let pass = 0; pass < 2; pass += 1) {
			for (const guess of guesses()) {
				const asked = want(one, guess)

				if (asked !== null) out = raised(out, guess.at, asked, guess.width)
			}
		}

		return out
	})

	/** One leg per year: the hill to buy there, and what it is worth to you. */
	const legs = createMemo((): Leg[] => {
		const one = shape()
		const view = wanted()

		if (one === null || view === null) return []

		return guesses()
			.filter(guess => want(one, guess) !== null)
			.map(guess => {
				const payoff = hill(one.held, guess.at, guess.width)

				return { pool: one.held, payoff, worth: price(view, payoff) }
			})
	})

	const plan = createMemo(() => split(legs(), budget()))

	/** The whole plan as one field, since a sum of trades is a trade. */
	function planned(one: Open): number[] {
		const taken = plan().taken

		return one.held.tilt.map((value, index) =>
			legs().reduce(
				(sum, leg, at) => sum + (taken[at]?.units ?? 0) * (leg.payoff[index] ?? 0),
				value,
			),
		)
	}

	/** Each year's part on its own, and the whole thing together. */
	const shades = createMemo(() => {
		const one = shape()

		if (one === null) return []

		return legs()
			.map((leg, at) => ({ leg, units: plan().taken[at]?.units ?? 0 }))
			.filter(part => part.units !== 0)
			.map(part =>
				curve(bought(one.held, part.leg.payoff, part.units).pool, 120).map(point => ({
					x: point.x,
					y: point.now,
				})),
			)
	})

	const drawn = createMemo(() => {
		const one = shape()

		if (one === null) return []

		const now = curve(one.held)

		if (legs().length === 0 || plan().paid <= 0) return now

		const next = curve({ ...one.held, tilt: planned(one) })

		return now.map((point, index) => ({ ...point, next: next[index]?.now }))
	})

	function guess() {
		const one = shape()

		if (one === null) return

		const at = Math.round(now())

		setGuesses(all => [
			...all.filter(old => old.at !== at),
			{
				at,
				value: String(
					Number(
						(relative()
							? (((level(one, at) ?? 0) / (level(one, one.at[0]!) || 1) - 1) * 100)
							: (level(one, at) ?? 0)
						).toPrecision(4),
					),
				),
				width: 1.5,
			},
		].sort((left, right) => left.at - right.at))
	}

	function take() {
		const one = shape()

		if (one === null || plan().paid <= 0) return

		setTilts(all => ({ ...all, [one.region]: planned(one) }))
		setGuesses([])
	}

	const ruled = createMemo(() => {
		const one = shape()

		if (one === null) return []

		const span = one.held.to - one.held.from
		const step = Math.max(1, Math.round(span / 6))
		const out: { x: number; label: string }[] = []

		for (let x = one.held.from; x <= one.held.to + 1e-9; x += step) {
			out.push({ x, label: String(Math.round(x)) })
		}

		return out
	})

	// Out of the setup pass: nothing may be written while the component is
	// still being put together.
	queueMicrotask(() => void choose('population'))

	<>
		<main>
			<header>
				<a href='/'>← Home</a>

				<h1>The world</h1>

				<p class='note'>A function with one input spread over the globe. If it has a moment as well, that runs along the bottom and under every country is a market holding a shape over time, opening at exactly what is already stated — so the colour is a belief, and dragging a country's curve is saying what you think will happen, in the same units as what is known. If it has no moment, the colour is simply the number.</p>
			</header>

			<div class='find'>
				<input
					class='search'
					placeholder='population, gdp, gini_index...'
					value={query()}
					onInput={event => void look(event.currentTarget.value)}
				/>

				@if (found().length > 0) {
					<div class='results'>
						@for (const one of found()) {
							<button onClick={() => void choose(one.name ?? '')}>{one.name}</button>
						}
					</div>
				}

				@if (error() !== '') {
					<span class='complaint'>{error()}</span>
				}

				@if (busy()) {
					<span class='quiet'>Reading...</span>
				}
			</div>

			@if (world().length > 0) {
				<div class='all'>
					<div class='bar'>
						<span class='big'>{name()}</span>

						<span class='quiet'>
							{world().length} regions · {moving() ? `${from()} to ${to()}` : from()}
						</span>

						<button class={reads() === 'value' ? 'pill on' : 'pill'} onClick={() => setRead('value')}>
							as it is
						</button>

						@if (moving()) {
							<button class={reads() === 'growth' ? 'pill on' : 'pill'} onClick={() => setRead('growth')}>
								growth, {from()} = 100
							</button>
						}

						@if (moving()) {
							<button class={reads() === 'change' ? 'pill on' : 'pill'} onClick={() => setRead('change')}>
								change, % a year
							</button>
						}

						@if (reads() !== 'change') {
							<button class={straight() ? 'pill' : 'pill on'} onClick={() => setStraight(!straight())}>
								{key().log ? 'ratios' : 'differences'}
							</button>
						}

						<button class={numbers() ? 'pill on' : 'pill'} onClick={() => setNumbers(!numbers())}>
							numbers
						</button>
					</div>

					@if (moving() && reads() === 'value') {
						<div class='bar tie'>
							<span class='quiet'>
								tied to what was stated in
							</span>

							@for (const year of years()) {
								<button
									class={tied().includes(year) || (tied().length === 0 && year === from())
										? 'chip on'
										: 'chip'}
									onClick={() => setTied(all =>
										all.includes(year)
											? all.filter(old => old !== year)
											: [...all, year].sort((one, other) => one - other),
									)}
								>
									{year}
								</button>
							}

							@if (tied().length > 0) {
								<button class='plain' onClick={() => setTied([])}>
									back to the first alone
								</button>
							}

							@if (tied().length === 0) {
								<button class='plain' onClick={() => setTied(years())}>
									tie to all of them
								</button>
							}
						</div>
					}

					<div class='plot'>
						<svg viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} preserveAspectRatio='xMidYMid meet'>
							@for (const country of WORLD) {
								<path
									class={painted().get(country.iso) === undefined
										? 'land'
										: painted().get(country.iso)!.region === here() ? 'land said here' : 'land said'}
									d={country.d}
									fill={painted().get(country.iso) === undefined
										? '#f0f0f3'
										: key().of(painted().get(country.iso)!.value)}
									onClick={() => setHere(painted().get(country.iso)?.region ?? null)}
								>
									<title>{painted().get(country.iso) === undefined
										? country.name
										: `${spoken(painted().get(country.iso)!.region)} — ${reading(painted().get(country.iso)!.value)}`}</title>
								</path>
							}

							@for (const label of labels()) {
								<text class='label' x={label.x} y={label.y} font-size={label.size}>
									{label.text}
								</text>
							}
						</svg>

						<div class='legend'>
							<div class='ends'>
								<input
									class='amount end'
									value={floor()}
									placeholder={reading(key().low)}
									title='Where the colours start. Anything below it is drawn as the first colour.'
									onInput={event => setFloor(event.currentTarget.value)}
								/>

								<div class='ramp' style={`background: linear-gradient(to right, ${key().ticks(9).map(value => key().of(value)).join(', ')})`} />

								<input
									class='amount end'
									value={roof()}
									placeholder={reading(key().high)}
									title='Where the colours stop. Anything above it is drawn as the last colour.'
									onInput={event => setRoof(event.currentTarget.value)}
								/>
							</div>

							<div class='marks'>
								@for (const value of key().ticks(5)) {
									<span>{reading(value)}</span>
								}
							</div>

							<div class='ends quiet'>
								<button class='plain' onClick={trim}>trim the tails</button>

								@if (floor() !== '' || roof() !== '') {
									<button
										class='plain'
										onClick={() => { setFloor(''); setRoof('') }}
									>
										back to the whole range
									</button>
								}
							</div>
						</div>
					</div>

					@if (!moving()) {
						<p class='quiet pad'>
							Said at one moment only, so there is nothing to run through: a
							trajectory needs somewhere to go. The colour is the stated number.
						</p>
					}

					@if (moving()) {
					<div class='time'>
						<button class='play' onClick={play}>{playing() ? '❚❚' : '▶'}</button>

						<span class='year'>{now().toFixed(1)}</span>

						<input
							class='slider'
							type='range'
							min={from()}
							max={to()}
							step={0.1}
							value={String(now())}
							onInput={event => { setPlaying(false); setWhen(Number(event.currentTarget.value)) }}
						/>

						<span class='quiet'>over</span>

						<input
							class='amount'
							value={String(seconds())}
							onInput={event => setSeconds(Number(event.currentTarget.value) || 1)}
						/>

						<span class='quiet'>s · space to run</span>
					</div>
					}

					@if (chosen() !== null && shape() === null) {
						<p class='quiet pad'>
							{spoken(chosen()!.region)} is said once, at {chosen()!.at[0]}, and{' '}
							{reading(chosen()!.values[0]!)}. One number is not a shape, so there is
							no market under it yet.
						</p>
					}

					@if (shape() !== null) {
						<section class='book'>
							<div class='bar'>
								<span class='big'>{spoken(shape()!.region)}</span>

								<span class='quiet'>{standing(shape()!)}</span>

								<button class='pill' onClick={listen}>Match the data</button>

								<button class='pill' onClick={() => setHere(null)}>Close</button>
							</div>

							<Distribution
								from={shape()!.held.from}
								to={shape()!.held.to}
								curve={drawn()}
								shades={shades()}
								marks={shape()!.at.map(at => ({ x: at, y: densityAt({ ...shape()!.held, tilt: shape()!.held.tilt.map(() => 0) }, at) }))}
								at={shape()!.at[0]!}
								spot={now()}
								ticks={ruled()}
								below={below(shape()!.held, now())}
								onRaise={pull}
								onPick={x => { setPlaying(false); setWhen(x) }}
							/>

							<p class='quiet pad'>
								The dashed curve is the shape the stated numbers have; the solid one is what this market believes. Moving it has taken {figure(Math.round(divergence(shape()!.held) * 100) / 100)} out of the pool, of the {figure(whole(shape()!.held))} it underwrites. Dragging here recolours the map.
							</p>

							<div class='years'>
								<div class='bar'>
									<span class='big'>a year at a time</span>

									<button class='pill' onClick={guess}>
										say {Math.round(now())}
									</button>

									<button
										class={relative() ? 'pill on' : 'pill'}
										onClick={() => setRelative(!relative())}
									>
										{relative() ? `% against ${shape()!.at[0]}` : 'in its own units'}
									</button>

									<span class='quiet'>spend</span>

									<input
										class='amount wide'
										value={String(budget())}
										onInput={event => setBudget(Number(event.currentTarget.value) || 0)}
									/>

									<span class='quiet'>
										every dollar buys {plan().edge.toFixed(3)}×
									</span>
								</div>

								<p class='quiet pad'>
									Say what you think a year comes to and how sure you are of it. Each
									year is a sub-distribution of the same curve, drawn faintly under
									it, and the money goes where it buys the most — so a year the
									market already agrees with costs you nothing, and the budget ends
									up on the years you actually disagree about.
								</p>

								@if (guesses().length > 0) {
									<table class='guesses'>
										<thead>
											<tr>
												<th>year</th>
												<th>you say</th>
												<th>sure to</th>
												<th>worth</th>
												<th>price</th>
												<th>stake</th>
												<th>units</th>
												<th />
											</tr>
										</thead>

										<tbody>
											@for (const line of guesses().map((one, at) => ({ one, at }))) {
												<tr>
													<td class='num'>{line.one.at}</td>

													<td>
														<input
															class='amount wide'
															value={line.one.value}
															onInput={event => setGuesses(all =>
																all.map((old, at) => at === line.at
																	? { ...old, value: event.currentTarget.value }
																	: old),
															)}
														/>

														{relative() ? '%' : ''}
													</td>

													<td>
														<input
															class='slider short'
															type='range'
															min={0.4}
															max={8}
															step={0.1}
															value={String(line.one.width)}
															onInput={event => setGuesses(all =>
																all.map((old, at) => at === line.at
																	? { ...old, width: Number(event.currentTarget.value) }
																	: old),
															)}
														/>

														<span class='quiet'>± {line.one.width.toFixed(1)}y</span>
													</td>

													<td class='num'>
														{(legs()[line.at]?.worth ?? 0).toFixed(4)}
													</td>

													<td class='num'>
														{(plan().taken[line.at]?.price ?? 0).toFixed(4)}
													</td>

													<td class='num'>
														{figure(plan().taken[line.at]?.paid ?? 0)}
													</td>

													<td class='num'>
														{figure(plan().taken[line.at]?.units ?? 0)}
													</td>

													<td>
														<button
															class='plain'
															onClick={() => setGuesses(all =>
																all.filter((_, at) => at !== line.at),
															)}
														>
															drop
														</button>
													</td>
												</tr>
											}
										</tbody>
									</table>
								}

								@if (plan().paid > 0) {
									<div class='bar'>
										<span class='quiet'>
											<b>{figure(plan().paid)}</b> spent ·{' '}
											<b>{figure(plan().value)}</b> worth, by your own numbers ·{' '}
											<b>{(plan().value / plan().paid).toFixed(2)}×</b> for the money
										</span>

										<button class='pill on' onClick={take}>
											buy the years
										</button>
									</div>
								}
							</div>
						</section>
					}
				</div>
			}
		</main>

		<style>
			main {
				max-width: 1500px;
				margin: 28px auto;
				padding: 24px;
				font-family: system-ui, sans-serif;
				color: #222;
			}

			h1 {
				margin: 16px 0 6px;
			}

			.note {
				color: #888;
				margin: 0 0 20px;
				max-width: 86ch;
				line-height: 1.5;
			}

			.find {
				position: relative;
				display: flex;
				align-items: center;
				gap: 12px;
				max-width: 520px;
			}

			.search {
				width: 320px;
				box-sizing: border-box;
				padding: 10px 14px;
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
				top: 46px;
				left: 0;
				width: 320px;
				background: white;
				border: 1px solid #eee;
				border-radius: 12px;
				box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
				overflow: hidden;
			}

			.results button {
				display: block;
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

			.complaint {
				color: #b33;
				font-size: 13px;
			}

			.quiet {
				color: #aaa;
				font-size: 12px;
			}

			.pad {
				padding: 10px 2px 2px;
				line-height: 1.6;
				max-width: 90ch;
			}

			.bar {
				display: flex;
				align-items: center;
				gap: 10px;
				flex-wrap: wrap;
				margin: 20px 0 10px;
			}

			.big {
				font-size: 17px;
				font-weight: 600;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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

			.plot {
				border: 1px solid #eee;
				border-radius: 14px;
				padding: 10px;
				background: #fcfcfe;
			}

			svg {
				display: block;
				width: 100%;
			}

			.land {
				stroke: #fff;
				stroke-width: 0.5;
				vector-effect: non-scaling-stroke;
			}

			.land.said {
				cursor: pointer;
			}

			.land.said:hover {
				stroke: #222;
				stroke-width: 1.5;
			}

			.land.here {
				stroke: #646cff;
				stroke-width: 2;
			}

			/* A number written on a country has to survive whatever colour is
			   under it, so it carries a little of the paper with it. */
			.label {
				fill: #14141a;
				stroke: rgba(255, 255, 255, 0.82);
				stroke-width: 0.9;
				paint-order: stroke;
				text-anchor: middle;
				dominant-baseline: central;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-weight: 600;
				pointer-events: none;
			}

			.tie {
				margin: 2px 0 0;
				gap: 4px;
			}

			.chip {
				padding: 2px 6px;
				border: 1px solid #ececf2;
				border-radius: 6px;
				background: white;
				cursor: pointer;
				font: inherit;
				font-size: 11px;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				color: #aaa;
			}

			.chip:hover {
				border-color: #646cff;
				color: #646cff;
			}

			.chip.on {
				border-color: #646cff;
				background: #f0f1ff;
				color: #4249d8;
			}

			.legend {
				display: flex;
				flex-direction: column;
				gap: 3px;
				width: 460px;
				margin: 6px 0 2px 10px;
			}

			.ends {
				display: flex;
				align-items: center;
				gap: 8px;
			}

			.ramp {
				height: 10px;
				border-radius: 3px;
				flex: 1;
			}

			.end {
				width: 72px;
				text-align: center;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 11px;
				color: #4249d8;
			}

			.end::placeholder {
				color: #bbb;
				font-weight: 400;
			}

			.marks {
				display: flex;
				justify-content: space-between;
				color: #aaa;
				font-size: 10px;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				margin: 0 80px;
			}

			.plain {
				border: 0;
				background: none;
				padding: 0;
				font: inherit;
				font-size: 10px;
				color: #aaa;
				cursor: pointer;
				text-decoration: underline;
			}

			.years {
				margin-top: 18px;
				border-top: 1px solid #f0f0f3;
				padding-top: 12px;
			}

			.amount.wide {
				width: 80px;
				text-align: left;
			}

			.slider.short {
				width: 90px;
				flex: none;
				vertical-align: middle;
			}

			.guesses {
				border-collapse: collapse;
				width: 100%;
				font-size: 12px;
				margin: 8px 0 12px;
			}

			.guesses th {
				text-align: left;
				font-weight: 500;
				color: #aaa;
				font-size: 11px;
				border-bottom: 1px solid #eee;
				padding: 6px 8px;
			}

			.guesses td {
				padding: 6px 8px;
				border-bottom: 1px solid #f6f6f9;
			}

			.guesses td.num {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				color: #333;
			}

			.plain:hover {
				color: #646cff;
			}

			.time {
				display: flex;
				align-items: center;
				gap: 12px;
				margin-top: 14px;
			}

			.play {
				width: 34px;
				height: 34px;
				border: 1px solid #646cff;
				border-radius: 50%;
				background: #646cff;
				color: white;
				cursor: pointer;
				font-size: 12px;
			}

			.year {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 14px;
				font-weight: 600;
				color: #4249d8;
				width: 64px;
			}

			.slider {
				flex: 1;
				accent-color: #646cff;
			}

			.amount {
				width: 40px;
				border: 0;
				border-bottom: 1px solid #ccc;
				background: transparent;
				font: inherit;
				font-size: 12px;
				outline: none;
				text-align: right;
			}

			.book {
				border: 1px solid #e4e6ff;
				border-radius: 14px;
				padding: 4px 18px 14px;
				margin-top: 18px;
				background: #fcfcff;
			}
		</style>
	</>
}
