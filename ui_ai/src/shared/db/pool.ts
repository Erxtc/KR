/**
 * A liquidity pool over a distribution, with no bins in it.
 *
 * The bucketed market maker is
 *
 *     C(q) = b · ln Σᵢ exp(qᵢ/b)
 *
 * and that sum is a Riemann sum over a partition. The partition is not a
 * drawing choice: `b · ln(N)` is the subsidy a provider underwrites, so N is
 * in the economics, and changing how finely you chop the axis changes the
 * market. Replace the sum with the integral it was approximating,
 *
 *     C[q] = b · ln ∫ p₀(x) · exp(q(x)/b) dx
 *
 * and the partition is gone. The state is a field on the axis rather than a
 * list of weights, the belief is a density
 *
 *     p(x) = p₀(x) · exp(q(x)/b) / Z,     Z = ∫ p₀ exp(q/b)
 *
 * and everything the bucketed one did survives word for word: the whole
 * surface still costs its notional, cost is still a potential so a round trip
 * is still free, and the provider still pays exactly `b · KL(p ‖ p₀)`.
 *
 * The one thing the continuum will not give for free is a bound: KL is
 * unbounded as a belief concentrates. So the provider states a divergence
 * budget κ in nats and puts up `L = b · κ`, and that — not a bin count — is
 * the most it can lose. κ = ln 60 is the old sixty-bin market at equal depth.
 *
 * Carried over from the KnowledgeRouter simulator (`sim/continuous.js`). The
 * quadrature here is the same composite eight-point Gauss–Legendre, and it is
 * a numerical choice with nothing economic resting on it: refine it and the
 * prices do not move.
 */

/** Eight-point Gauss–Legendre on [-1, 1]. */
const GX = [
	-0.9602898564975363, -0.7966664774136267, -0.5255324099163290, -0.1834346424956498,
	0.1834346424956498, 0.5255324099163290, 0.7966664774136267, 0.9602898564975363,
];

const GW = [
	0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.3626837833783620,
	0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763,
];

/** How many cells the integral is taken over. Purely numerical. */
const CELLS = 96;

/** The divergence a provider underwrites by default: the old sixty bins. */
export const KAPPA = Math.log(60);

export interface Pool {
	/** The stretch of the axis the belief lives on. */
	readonly from: number;
	readonly to: number;

	/** `b`: dollars per nat. The deeper the pool, the less a trade moves it. */
	readonly depth: number;

	/** `κ`: the divergence the pool underwrites, in nats. */
	readonly budget: number;

	/** Where the integral is taken, and with what weight. */
	readonly at: readonly number[];
	readonly weight: readonly number[];

	/** What it believed before anyone traded, as a density integrating to one. */
	readonly prior: readonly number[];

	/** `q(x)`: the field that has been bought, in dollars. */
	readonly tilt: readonly number[];
}

/** A pool over this stretch, believing what the prior says and nothing more. */
export function pool(
	from: number,
	to: number,
	depth: number,
	prior: (x: number) => number,
	budget = KAPPA,
): Pool {
	const at: number[] = [];
	const weight: number[] = [];
	const step = (to - from) / CELLS;

	for (let cell = 0; cell < CELLS; cell += 1) {
		const middle = from + (cell + 0.5) * step;

		for (const [index, node] of GX.entries()) {
			at.push(middle + (step / 2) * node);
			weight.push((step / 2) * GW[index]!);
		}
	}

	const raw = at.map(x => Math.max(1e-12, prior(x)));
	const whole = raw.reduce((sum, value, index) => sum + value * weight[index]!, 0);

	return {
		from,
		to,
		depth,
		budget,
		at,
		weight,
		prior: raw.map(value => value / (whole || 1)),
		tilt: at.map(() => 0),
	};
}

/** The belief, and what normalises it. Shifted so nothing overflows. */
function belief(of: Pool): { density: number[]; logZ: number } {
	const scaled = of.tilt.map(value => value / of.depth);
	const top = Math.max(...scaled);
	const raised = scaled.map(value => Math.exp(value - top));
	const total = of.prior.reduce(
		(sum, value, index) => sum + value * raised[index]! * of.weight[index]!,
		0,
	);

	return {
		density: of.prior.map((value, index) => (value * raised[index]!) / (total || 1)),
		logZ: top + Math.log(total || 1),
	};
}

/** What the market believes, at every point the integral touches. */
export function density(of: Pool): number[] {
	return belief(of).density;
}

/** `C[q] = b · ln Z`: a potential, so cost never depends on the route. */
export function cost(of: Pool): number {
	return of.depth * belief(of).logZ;
}

/** Whatever a list of values at the nodes says at an arbitrary point. */
function between(at: readonly number[], values: readonly number[], x: number): number {
	if (x <= at[0]!) return values[0]!;
	if (x >= at[at.length - 1]!) return values[values.length - 1]!;

	let low = 0;
	let high = at.length - 1;

	while (high - low > 1) {
		const middle = (low + high) >> 1;

		if (at[middle]! <= x) low = middle;
		else high = middle;
	}

	const span = at[high]! - at[low]!;
	const part = span === 0 ? 0 : (x - at[low]!) / span;

	return values[low]! + part * (values[high]! - values[low]!);
}

/** What the market believes at one point of the axis. */
export function densityAt(of: Pool, x: number): number {
	return between(of.at, density(of), x);
}

/** The density sampled evenly, for drawing: what it believes, and what it did. */
export function curve(of: Pool, count = 240): { x: number; now: number; was: number }[] {
	const now = density(of);
	const step = (of.to - of.from) / Math.max(1, count - 1);

	return Array.from({ length: count }, (_, index) => {
		const x = of.from + index * step;

		return { x, now: between(of.at, now, x), was: between(of.at, of.prior, x) };
	});
}

/**
 * A payoff shaped like a hill around one point — the thing a trader actually
 * buys when they say "more weight about here".
 *
 * It is smooth and it is finite, so buying it tilts a neighbourhood rather
 * than a bucket: there is no edge anywhere in it to be the boundary of a bin.
 */
export function hill(of: Pool, centre: number, width: number): number[] {
	const spread = Math.max(1e-9, width);

	return of.at.map(x => Math.exp(-0.5 * ((x - centre) / spread) ** 2));
}

/**
 * A payoff that pays one inside a stretch of the axis and nothing outside it.
 *
 * This is the sub-distribution in its plainest form: name a part of the belief
 * and buy it. Its price is exactly the mass the belief puts there, so a band
 * priced at 0.3 is the market saying "thirty per cent of the time, in here".
 *
 * Its edges are one cell wide rather than infinitely sharp, and that is not a
 * cosmetic choice. A step the integral cannot see is a step it prices wrongly:
 * a cut that falls in the middle of a cell is worth whatever the quadrature
 * happens to make of it, and refining the quadrature then moves the price,
 * which is the exact disease this market was built to avoid. An edge the width
 * of a cell is resolvable, so the price converges and stays put — and in a
 * continuum, a boundary with no width was never the honest object anyway.
 */
export function band(of: Pool, lo: number, hi: number): number[] {
	const low = Math.min(lo, hi);
	const high = Math.max(lo, hi);
	const edge = Math.max(1e-12, (of.to - of.from) / CELLS);

	// A smooth rise across one cell at each end, flat between them. An end of
	// the axis is not an edge of the band — there is nothing beyond it to be
	// shouldered against — so a band that reaches the end stays square there,
	// and the band that is the whole axis still prices at exactly one.
	const ramp = (x: number) => {
		const t = Math.min(1, Math.max(0, x));

		return t * t * (3 - 2 * t);
	};

	return of.at.map(x => {
		const rises = low <= of.from ? 1 : ramp((x - low) / edge + 0.5);
		const falls = high >= of.to ? 1 : ramp((high - x) / edge + 0.5);

		return rises * falls;
	});
}

/**
 * The default a person means by YES, and by NO when it points the other way.
 *
 * Nothing below the middle, rising smoothly to one at the end it points at: a
 * gaussian shoulder, lifted so it starts at zero where it starts. It is not a
 * digital — a digital is indifferent between 51% and 99% — and that is the
 * point. Buying YES says the truth is *up there*, and pays more the further up
 * it turns out to be. The middle is only where a default has to start.
 */
export function side(of: Pool, middle: number, end: number): number[] {
	const reach = Math.abs(end - middle);
	const spread = Math.max(1e-9, reach / 2);
	const bell = (x: number) => Math.exp(-0.5 * ((x - end) / spread) ** 2);
	const foot = bell(middle);

	return of.at.map(x => {
		const beyond = end > middle ? x >= middle : x <= middle;

		return beyond ? Math.max(0, (bell(x) - foot) / (1 - foot)) : 0;
	});
}

/**
 * What one unit of a payoff costs: the belief's own expectation of it.
 *
 * One unit pays `f(x)` dollars if the number turns out to be x, so its price
 * is `∫ p(x) f(x) dx` and nothing else. Every price in here is that integral —
 * a band's price is a probability because its payoff happens to be one inside
 * and nothing outside, not because bands are special.
 */
export function price(of: Pool, payoff: readonly number[]): number {
	const now = density(of);

	return now.reduce(
		(sum, value, index) => sum + value * (payoff[index] ?? 0) * of.weight[index]!,
		0,
	);
}

/** What a payoff pays if the number turns out to be exactly this. */
export function pays(of: Pool, payoff: readonly number[], x: number): number {
	return between(of.at, payoff, x);
}

/** The pool after buying `size` dollars of that payoff, and what it cost. */
export function bought(
	of: Pool,
	payoff: readonly number[],
	size: number,
): { pool: Pool; paid: number } {
	const after: Pool = {
		...of,
		tilt: of.tilt.map((value, index) => value + size * (payoff[index] ?? 0)),
	};

	return { pool: after, paid: cost(after) - cost(of) };
}

/**
 * The pool believing `to` at one point, reached by buying a hill there.
 *
 * Nobody can name a price here: what is named is a belief about one spot, and
 * the market solves for the trade that gets there. Because the density is
 * normalised, holding that spot up pushes everything else down — which is
 * what makes it a distribution and not a row of independent opinions.
 */
export function raised(of: Pool, x: number, to: number, width?: number): Pool {
	const want = Math.max(1e-9, to);
	const payoff = hill(of, x, width ?? (of.to - of.from) / 12);

	// The density at the centre climbs with the size of the trade, so the size
	// that reaches a belief is simply the size this stops being true at.
	const under = (size: number) => densityAt(bought(of, payoff, size).pool, x) < want;
	const far = 40 * of.depth;

	if (!under(-far)) return bought(of, payoff, -far).pool;
	if (under(far)) return bought(of, payoff, far).pool;

	return bought(of, payoff, furthest(under, -far, far, 60)).pool;
}

/**
 * What the move is worth: `b · KL(p ‖ p₀)`.
 *
 * Whoever moved the belief takes exactly this much from whoever put up the
 * depth, and the provider knew the figure before it committed anything. It is
 * the subsidy an LP underwrites on purpose, bounded by `b · κ`, which is the
 * capital it put up. Zero when nothing has moved.
 */
export function divergence(of: Pool): number {
	const now = density(of);
	const apart = now.reduce((sum, value, index) => {
		const was = Math.max(1e-300, of.prior[index]!);

		return value <= 0 ? sum : sum + of.weight[index]! * value * Math.log(value / was);
	}, 0);

	// A divergence is never negative; one that comes out at -2e-13 has not
	// moved at all, said in floating point.
	return Math.max(0, of.depth * apart);
}

/** `L = b · κ`: the capital behind the pool, and the most it can ever lose. */
export function whole(of: Pool): number {
	return of.depth * of.budget;
}

/** How much of the belief lies before a point. Monotone, being an integral. */
export function below(of: Pool, x: number): number {
	const now = density(of);

	return now.reduce(
		(sum, value, index) => (of.at[index]! <= x ? sum + value * of.weight[index]! : sum),
		0,
	);
}

/** Where the belief sits, in whatever the axis is measured in. */
export function moments(of: Pool): { mean: number; median: number; sd: number } {
	const now = density(of);
	const mean = now.reduce(
		(sum, value, index) => sum + value * of.at[index]! * of.weight[index]!,
		0,
	);
	const sd = Math.sqrt(
		now.reduce(
			(sum, value, index) =>
				sum + value * (of.at[index]! - mean) ** 2 * of.weight[index]!,
			0,
		),
	);

	let running = 0;
	let median = of.to;

	for (const [index, value] of now.entries()) {
		running += value * of.weight[index]!;

		if (running >= 0.5) {
			median = of.at[index]!;
			break;
		}
	}

	return { mean, median, sd };
}

/**
 * How much more one point is than another — the only thing a shape says.
 *
 * A point the belief holds twice as high as another is a claim that there will
 * be twice as much there, and it says that whatever the units are and whatever
 * the total turns out to be. Nothing else in a distribution carries meaning on
 * its own: the level is a separate fact, and one number anywhere supplies it.
 */
export function ratio(of: Pool, from: number, to: number): number {
	const base = densityAt(of, from);

	return base === 0 ? Number.NaN : densityAt(of, to) / base;
}

/**
 * A continuous shape through points that were only said at a few places.
 *
 * Stated values are a handful of samples; a belief is defined everywhere. The
 * line between two samples is the least that can be assumed while still
 * passing through both, and outside them it stays where it was last seen.
 */
export function through(xs: readonly number[], ys: readonly number[]): (x: number) => number {
	return (x: number) => Math.max(1e-12, between(xs, ys, x));
}

/** As far as a hunt for a trade size will go before it admits the axis wins. */
const REACH = 1e15;

/**
 * How far a trade can go while something is still true of it.
 *
 * Every hunt in here is this hunt. How much to buy to reach a belief, to spend
 * an amount, to leave a dollar buying a given edge, to stay inside what the
 * provider put up — four questions, one shape: it holds at one end, gives out
 * at the other, and the answer is where it gives out. What is returned is the
 * side it still holds on, because these are limits and overshooting one is
 * exactly the thing the limit was for.
 */
export function furthest(
	holds: (size: number) => boolean,
	from: number,
	to: number,
	steps = 48,
): number {
	let low = from;
	let high = to;

	for (let step = 0; step < steps; step += 1) {
		const middle = (low + high) / 2;

		if (holds(middle)) low = middle;
		else high = middle;
	}

	return low;
}

/** Out along a ray until it stops holding, so the hunt has an end to aim at. */
function beyond(holds: (size: number) => boolean, step: number): number {
	let out = step;

	while (Math.abs(out) < REACH && holds(out)) out *= 2;

	return out;
}

/**
 * The most of a payoff that can be bought before the provider's capital is
 * gone — which is the one thing the continuum does not give away free.
 *
 * `b · κ` is what the provider put up, and KL has no upper bound, so without
 * this the sentence "that is the most it can lose" would be a hope rather than
 * a fact: a belief pushed hard enough into a corner takes arbitrarily much.
 * The budget is therefore a wall and not an estimate. Along the line from
 * where the pool is to where a trade would put it, the divergence is convex,
 * so the trades that stay inside the wall are a stretch starting from here,
 * and the wall is found by halving.
 *
 * A trade that hits it is not refused outright — it is filled as far as the
 * capital reaches, because half a trade at an honest price is better than a
 * refusal with no price in it.
 */
export function limited(of: Pool, payoff: readonly number[], units: number): number {
	const capital = whole(of);
	const inside = (size: number) => divergence(bought(of, payoff, size).pool) <= capital;

	return inside(units) ? units : furthest(inside, 0, units, 40);
}

/**
 * Buying a payoff until it has cost what was meant to be spent.
 *
 * A person arrives with an amount, not with a number of units: the units are
 * what the amount turns out to buy, and what it buys gets dearer as it goes,
 * because the belief moves under the buying. So the size is hunted rather than
 * computed — cost rises with size, which is all a hunt needs.
 *
 * A negative amount is a sale, and a sale has a natural end: there is only so
 * much belief to take out of one place, so the proceeds stop growing. What is
 * returned is then what the market will actually pay, which is less than was
 * asked for, and saying so is better than pretending. The provider's capital
 * is the other natural end, and it stops a trade the same way.
 */
export function staked(
	of: Pool,
	payoff: readonly number[],
	spend: number,
): { pool: Pool; units: number; paid: number; capped: boolean } {
	if (!Number.isFinite(spend) || spend === 0) {
		return { pool: of, units: 0, paid: 0, capped: false };
	}

	const short = (units: number) => {
		const paid = bought(of, payoff, units).paid;

		return spend > 0 ? paid < spend : paid > spend;
	};

	const wanted = furthest(short, 0, beyond(short, spend > 0 ? 1 : -1));
	const units = limited(of, payoff, wanted);
	const after = bought(of, payoff, units);

	return { pool: after.pool, units, paid: after.paid, capped: units !== wanted };
}

/** One side of a position: a payoff on a pool, and what it pays if you are right. */
export interface Leg {
	readonly pool: Pool;
	readonly payoff: readonly number[];

	/** What one unit pays, under the belief of whoever is buying it. */
	readonly worth: number;
}

/** What was taken on one leg. */
export interface Taken {
	readonly units: number;
	readonly paid: number;
	readonly price: number;
	readonly value: number;
}

/** One leg left alone: what it costs to start with, and nothing bought. */
function resting(leg: Leg): Taken {
	return { units: 0, paid: 0, price: price(leg.pool, leg.payoff), value: 0 };
}

/** Units bought on one leg until a dollar there buys exactly this much edge. */
function toward(leg: Leg, edge: number): Taken {
	const want = leg.worth / Math.max(1e-12, edge);
	const under = (units: number) =>
		price(bought(leg.pool, leg.payoff, units).pool, leg.payoff) < want;
	const taken = (units: number): Taken => {
		const after = bought(leg.pool, leg.payoff, units);

		return {
			units,
			paid: after.paid,
			price: price(after.pool, leg.payoff),
			value: units * leg.worth,
		};
	};

	if (!under(0)) return taken(0);

	return taken(
		limited(leg.pool, leg.payoff, furthest(under, 0, beyond(under, 1), 32)),
	);
}

/**
 * How to spend a budget across several legs at once, and where to stop.
 *
 * Mutual exclusivity is not a thing a pool can be told. Each pool prices its
 * own question, and a person who thinks two of those questions cannot both
 * come out yes expresses it by buying YES on one and NO on the other — their
 * exclusivity, bought with their money, at their prices.
 *
 * What is left is only *how much* of each, and that has one answer. Every
 * dollar should buy the same edge, because if one leg paid better than another
 * the next dollar belongs there instead; buying into a leg lifts its price, so
 * the legs level off against each other. The common edge is what is solved
 * for, and the budget decides what it comes out at. A leg whose price already
 * beats the believer's own value of it simply receives nothing: at an edge of
 * one the market is telling them they are not right about it.
 */
export function split(
	legs: readonly Leg[],
	budget: number,
): { edge: number; taken: Taken[]; paid: number; value: number } {
	// Buying nothing is an answer, and it is the answer whenever the market
	// already prices every leg above what the believer thinks it is worth. It
	// still quotes the prices: that is the market saying why.
	const idle = {
		edge: 1,
		taken: legs.map(resting),
		paid: 0,
		value: 0,
	};

	if (legs.length === 0 || !(budget > 0)) return idle;

	const at = (edge: number) => {
		const taken = legs.map(leg => toward(leg, edge));

		return {
			edge,
			taken,
			paid: taken.reduce((sum, one) => sum + one.paid, 0),
			value: taken.reduce((sum, one) => sum + one.value, 0),
		};
	};

	// Above the best edge on offer nothing is worth buying, and at an edge of
	// one everything that is worth buying has been bought.
	const best = Math.max(
		...legs.map(leg => leg.worth / Math.max(1e-12, price(leg.pool, leg.payoff))),
	);

	if (!(best > 1)) return idle;

	const most = at(1);

	if (most.paid <= budget) return most;

	// Hunting down from the best edge rather than up from one, so that what is
	// returned is an edge the budget actually covers.
	return at(furthest(edge => at(edge).paid <= budget, best, 1, 24));
}
