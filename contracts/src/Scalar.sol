// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/**
 * A market on a number, with no bins in it.
 *
 * The bucketed maker is
 *
 *     C(q) = b · ln Σⱼ e^(qⱼ/b)
 *
 * and that sum is a Riemann sum over a partition. The partition is not a
 * drawing choice: a payoff whose edge falls inside a bin is priced by whatever
 * the bin makes of it, and a trader one wei the wrong side of an edge loses
 * everything. A market on a number should not have cliffs in it.
 *
 * So the tilt is carried as a piecewise linear function of x — a value at each
 * knot, a straight line between — and then the integral it was approximating
 * is available exactly. Across one cell,
 *
 *     ∫ e^(q/b) dx  =  Δx · (E₁ − E₀) / ln(E₁/E₀),     E = e^(q/b)
 *
 * which is Δx times the *logarithmic* mean of the two ends. The whole change
 * from bins to a continuum is that one mean: the arithmetic mean of the ends
 * is a histogram, the logarithmic mean of the ends is a density. Δx is a
 * common factor of every term and of nothing else, so it cancels out of every
 * price and is not kept at all.
 *
 *     Z = T·(E₀ + E_last) + Σⱼ logmean(Eⱼ, Eⱼ₊₁)
 *     p(x) = e^(q(x)/b) / (Z · Δx)
 *
 * The two ends are open: beyond them the tilt falls away over `T` steps, so an
 * unbounded question needs no special case and the whole real line is priced.
 *
 * What a trader buys is a shape — a run of weights over consecutive knots. A
 * gaussian, a step, a band: the chain never learns which, it only adds the
 * weights. The shape is the whole of the user interface and none of this.
 * Between knots the payoff is a straight line, so what a holding pays is read
 * off at the answer itself and not at the nearest knot. Being a wei out costs
 * a wei.
 *
 * Solvency is one line per knot: what is owed there can never exceed what
 * stands behind it. What is owed and what stands behind it are both straight
 * lines between knots, so an inequality at the knots is an inequality at every
 * real number between them — which is the whole proof, and it is why there is
 * no reserve to track and nothing to repair.
 *
 * Liquidity providers name the stretch they answer for, so depth is shared and
 * risk is ranged: a provider who backs the middle is untouched by an answer in
 * the tail, and the capacity to trade in the tail is exactly the money
 * standing behind it.
 */

interface IERC20 {
	function transfer(address to, uint256 amount) external returns (bool);
	function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

contract Scalar {
	uint256 internal constant WAD = 1e18;

	/// How many knots the axis is read at.
	uint8 internal constant N = 128;

	/// How many steps the open ends fall away over.
	uint256 internal constant TAIL = 4;

	/**
	 * How far apart the knots may ever be held, in nats.
	 *
	 * This is a cap on what is owed at a knot and not on any one trade, and
	 * that is the whole of why it is here. `owed` is the tilt, so capping it
	 * bounds the ratio of any two weights at e^35 — which keeps the
	 * logarithmic mean well conditioned, keeps `wᵢ · e^lift` inside a word,
	 * and means no knot ever rounds down to a weight of nothing. A place
	 * believed to be worth nothing is a place given away, since its price
	 * would be zero and its payoff would not.
	 *
	 * It says the honest thing too. No market is certain, and one that has
	 * been pushed to certainty is the one to doubt; at e^35 the long odds are
	 * a part in 1e15, which is further than anyone can mean.
	 */
	uint256 internal constant LIFT = 35e18;

	/**
	 * Where the knots begin, how far apart they are, and where they end.
	 *
	 * `top` is kept rather than worked out, so that both ends of the axis can
	 * be answered before any arithmetic is done on a number from the middle of
	 * nowhere. Working it out in the constructor also settles the one thing
	 * that could go wrong with it: an axis that does not fit inside a number
	 * cannot be deployed at all.
	 */
	int256 public immutable lo;
	int256 public immutable step;
	int256 public immutable top;

	/// `b`: cash per nat. Larger means a trade moves the belief less.
	uint256 public immutable depth;

	/// Taken on every trade, in hundredths of a per cent, for the providers.
	uint16 public immutable fee;

	address public immutable teller;
	IERC20 public immutable cash;

	/**
	 * What is owed at each knot, and what answers for it.
	 *
	 * The tilt is what is owed, so there is nothing else to keep: the weights
	 * are worked out from these and never stored, which is both one slot per
	 * knot saved and one thing fewer that can disagree with another.
	 *
	 * Half a word each, so two knots share a slot. A shape is a run of
	 * consecutive knots, so this halves the slots a trade is the first to
	 * write — and the first write to a slot costs four times the second.
	 * Nothing can overflow it: what is owed is capped at `LIFT · b`, and the
	 * constructor refuses a depth that would let that past half a word.
	 */
	uint128[N] public owed;
	uint128[N] public backed;

	/// The integral of the tilt, kept as a running total.
	uint256 public whole;

	/// Cash paid in by traders and not yet taken back out.
	uint256 public held;

	/**
	 * What each side has standing at each knot: its own curve.
	 *
	 * A trader's curve is what it is owed and a provider's is what it answers
	 * for, and that is the whole of the difference between them. Both are kept
	 * the same way and read the same way, by the same straight lines.
	 */
	mapping(address => uint128[N]) public holding;
	mapping(address => uint128[N]) public cover;

	/**
	 * What a provider has put up: the peak of its own curve.
	 *
	 * The peak, because its claim at any number is what it had standing at
	 * that number, and nothing stands higher than the peak. So this is exactly
	 * the most it can lose and there is no idle collateral anywhere.
	 *
	 * It is the peak of everything it covers taken together, which is why a
	 * provider is not asked twice for two stretches it stands behind: only one
	 * answer ever happens, so covering two places costs what covering the
	 * dearer of them costs.
	 */
	mapping(address => uint256) public posted;

	/**
	 * Cover standing behind the whole axis, kept as one number.
	 *
	 * A pound answers for a pound wherever the answer lands, because only one
	 * answer ever lands — so a pound is cover of a pound at every knot at
	 * once. That is the plainest thing a provider can offer and it ought to be
	 * the cheapest; written out knot by knot it is the same number copied a
	 * hundred and twenty-eight times, and written as a number it is a number.
	 *
	 * So what stands at a point is the floor plus whatever is shaped on top of
	 * it, and the shares still add up exactly: every provider's flat part sums
	 * to the floor and every provider's shaped part sums to the rest.
	 */
	uint256 public floor;
	mapping(address => uint256) public flat;

	/// The mark a provider's fees were last reckoned at.
	mapping(address => uint256) public mark;

	/// Who has already been paid out, on either side.
	mapping(address => bool) public claimed;

	uint256 public staked;
	uint256 public perPut;

	bool public settled;
	int256 public answer;

	error Closed();
	error Open();
	error Range();
	error Worse();
	error Short();
	error Theirs();

	event Traded(address indexed who, uint8 from, int256 size, uint256 paid);
	event Backed(address indexed who, uint8 from, uint256 more, uint256 standing);
	event Settled(int256 value);

	constructor(
		int256 lo_,
		int256 step_,
		uint256 depth_,
		uint16 fee_,
		address teller_,
		IERC20 cash_
	) {
		require(step_ > 0 && depth_ > 0 && fee_ < 1000, "bad market");
		require((LIFT / WAD + 1) * depth_ < type(uint128).max, "too deep to fit");

		lo = lo_;
		step = step_;
		top = lo_ + int256(uint256(N - 1)) * step_;
		depth = depth_;
		fee = fee_;
		teller = teller_;
		cash = cash_;

		// Knowing nothing is every knot alike, which is every tilt at nothing,
		// which is nothing to write down.
		whole = _everything();
	}

	/* ------------------------------------------------------------------ *
	 * cash
	 * ------------------------------------------------------------------ */

	/**
	 * The only two places money moves, so that where it moves is a separate
	 * question from what it is paying for.
	 *
	 * On its own this market holds its own cash and moves it with a token.
	 * Behind something that keeps its own books — a pool manager that nets
	 * every movement in a transaction before settling any of it — these are
	 * the two lines that change, and nothing about the pricing or the
	 * solvency changes with them.
	 */
	function _pull(uint256 amount) internal {
		cash.transferFrom(msg.sender, address(this), amount);
	}

	function _push(uint256 amount) internal {
		cash.transfer(msg.sender, amount);
	}

	/* ------------------------------------------------------------------ *
	 * the integral
	 * ------------------------------------------------------------------ */

	/// `E = e^(q/b)`, which is never stored because it is never anything else.
	function _weigh(uint256 tilt) internal view returns (uint256) {
		return uint256(Wad.exp(int256((tilt * WAD) / depth)));
	}

	function weightAt(uint8 knot) public view returns (uint256) {
		return _weigh(owed[knot]);
	}

	/**
	 * The logarithmic mean of two weights: what one cell of the axis is worth.
	 *
	 * This is the only thing that separates a density from a histogram, and it
	 * is usually written `(E₁ − E₀) / ln(E₁/E₀)`. There is no logarithm in it
	 * here, because a logarithmic mean needs a logarithm only if the thing
	 * whose logarithm it is has been thrown away. It has not: the tilt is what
	 * is kept, and
	 *
	 *     ln(E₁/E₀) = (q₁ − q₀) / b
	 *
	 * exactly, by subtraction, for nothing. So the mean of two weights is
	 * taken from the two tilts that made them.
	 *
	 * The subtraction of the weights is exact as well, these being integers,
	 * so the form that would cancel catastrophically in floating point does
	 * not cancel at all here. The only care needed is for two ends that are
	 * equal, where the mean is the value itself.
	 */
	function _mean(uint256 qa, uint256 ea, uint256 qb, uint256 eb) internal view returns (uint256) {
		if (qa == qb) return ea;

		(uint256 low, uint256 high) = qa < qb ? (ea, eb) : (eb, ea);
		uint256 apart = ((qa < qb ? qb - qa : qa - qb) * WAD) / depth;

		if (apart == 0) return (ea + eb) / 2;

		return ((high - low) * WAD) / apart;
	}

	/// The whole integral, from one open end to the other.
	function _everything() internal view returns (uint256) {
		return _massOf(_tilts(0, N - 1), 0, N - 1);
	}

	/**
	 * What a trade would cost, without sending one.
	 *
	 * The same walk as the trade itself, over the tilt the trade would leave
	 * behind. A caller arrives with an amount to spend and needs a size, and
	 * the size is hunted off chain — so the one thing the chain owes them is
	 * an honest answer to "what would this cost", for nothing.
	 */
	function quote(
		uint8 from,
		uint256[] calldata part,
		uint256 size
	) public view returns (uint256 paid) {
		if (part.length == 0 || size == 0) revert Range();
		if (uint256(from) + part.length > N) revert Range();

		uint8 to = from + uint8(part.length) - 1;
		(uint8 first, uint8 last) = _reach(from, to);

		uint256[] memory tilt = _tilts(first, last);
		uint256 before = _massOf(tilt, first, last);

		for (uint256 k = 0; k < part.length; k++) {
			if (part[k] == 0 || part[k] > WAD) revert Range();

			tilt[from - first + k] += (size * part[k]) / WAD;
		}

		uint256 after_ = whole - before + _massOf(tilt, first, last);

		return (depth * uint256(Wad.ln(int256((after_ * WAD) / whole)))) / WAD;
	}

	/**
	 * Just the pieces that a run of knots has any say in.
	 *
	 * A knot is an end of at most two cells, so moving a run of them moves one
	 * cell beyond each end of the run and nothing else. This is why a trade
	 * costs what it touches rather than what the axis is divided into.
	 *
	 * Each weight is worked out once and carried to the next cell, because a
	 * knot is shared by the two cells either side of it and an exponential is
	 * the dearest thing here now that the logarithms have gone.
	 */
	/// The knots a run of knots has any say in: one cell beyond either end.
	function _reach(uint8 from, uint8 to) internal pure returns (uint8 first, uint8 last) {
		first = from == 0 ? 0 : from - 1;
		last = to >= N - 1 ? N - 1 : to + 1;
	}

	/// The tilt over a stretch, read out of storage once.
	function _tilts(uint8 first, uint8 last) internal view returns (uint256[] memory tilt) {
		tilt = new uint256[](last - first + 1);

		for (uint256 i = 0; i < tilt.length; i++) tilt[i] = owed[first + uint8(i)];
	}

	/**
	 * The integral across a stretch of knots, walked once.
	 *
	 * Each knot is exponentiated once and carried forward to the cell on its
	 * other side, because a knot belongs to the two cells either side of it
	 * and doing it the obvious way does everything twice — and now that the
	 * logarithms are gone, the exponential is the dearest thing left.
	 *
	 * It takes the tilt rather than reading it, so that the same walk prices
	 * what is there and what a trade would make of it. That is what lets a
	 * price be quoted without sending anything.
	 */
	function _massOf(
		uint256[] memory tilt,
		uint8 first,
		uint8 last
	) internal view returns (uint256 total) {
		uint256 here = _weigh(tilt[0]);

		if (first == 0) total += TAIL * here;

		for (uint256 i = 0; i + 1 < tilt.length; i++) {
			uint256 next = _weigh(tilt[i + 1]);

			total += _mean(tilt[i], here, tilt[i + 1], next);
			here = next;
		}

		if (last == N - 1) total += TAIL * here;
	}

	/* ------------------------------------------------------------------ *
	 * reading
	 * ------------------------------------------------------------------ */

	/**
	 * Which cell a number falls in, and how far across it.
	 *
	 * Past either end there is nothing further to interpolate towards, so the
	 * last knot stands for everything beyond it.
	 */
	function at(int256 value) public view returns (uint8 knot, uint256 part) {
		// Both ends are answered before anything is subtracted. Taking the
		// difference first is what breaks an axis that does not start at zero:
		// `value - lo` for a number far out in one tail and a `lo` far out in
		// the other is not a number, and the whole point of an open end is
		// that it answers for numbers that far out.
		if (value <= lo) return (0, 0);
		if (value >= top) return (N - 1, 0);

		uint256 along = uint256(value - lo);

		return (uint8(along / uint256(step)), ((along % uint256(step)) * WAD) / uint256(step));
	}

	/// A straight line between two numbers.
	function _between(uint256 a, uint256 b_, uint256 part) internal pure returns (uint256) {
		if (part == 0) return a;

		return b_ >= a ? a + ((b_ - a) * part) / WAD : a - ((a - b_) * part) / WAD;
	}

	/// What a list kept at the knots says at an arbitrary number.
	function _reading(uint128[N] storage kept, int256 value) internal view returns (uint256) {
		(uint8 knot, uint256 part) = at(value);

		if (knot == N - 1) return kept[N - 1];

		return _between(kept[knot], kept[knot + 1], part);
	}

	/**
	 * What the market thinks the chance is of landing in a stretch of the axis.
	 *
	 * The one question a prediction market has to be able to answer, and it is
	 * already sitting in the arithmetic: the chance of a stretch is the part of
	 * the integral that lies over it. Nothing new is computed and nothing is
	 * approximated — it is the same cells, divided by all of them.
	 *
	 * This is also what makes a belief sayable rather than only a size. A band
	 * over a stretch pays one inside it and nothing outside, so the price of a
	 * band *is* this number; somebody who thinks the chance is eighty per cent
	 * and sees sixty here can hunt the size that moves it, off chain and for
	 * nothing, against this and `quote`.
	 */
	function chance(uint8 first, uint8 last) public view returns (uint256) {
		if (first > last || last >= N) revert Range();

		// The chance of landing anywhere at all is one, and working that out
		// by integrating the whole axis to arrive back at the number it was
		// about to be divided by is a hundred and twenty-eight exponentials
		// of nothing.
		if (first == 0 && last == N - 1) return WAD;

		return (_massOf(_tilts(first, last), first, last) * WAD) / whole;
	}

	/// The density at a knot, as a fraction of one per step of the axis.
	function belief(uint8 knot) public view returns (uint256) {
		return (weightAt(knot) * WAD) / whole;
	}

	/// What is owed, and what answers for it, at an arbitrary number.
	function owes(int256 value) public view returns (uint256) {
		return _reading(owed, value);
	}

	function backing(int256 value) public view returns (uint256) {
		return floor + _reading(backed, value);
	}

	/// What a holding pays if the answer turns out to be exactly this.
	function worth(address who, int256 value) public view returns (uint256) {
		return _reading(holding[who], value);
	}

	/// The most that can still be owed at a knot before nothing answers for it.
	function room(uint8 knot) public view returns (uint256) {
		uint256 stands = floor + backed[knot];

		return stands > owed[knot] ? stands - owed[knot] : 0;
	}

	/* ------------------------------------------------------------------ *
	 * liquidity
	 * ------------------------------------------------------------------ */

	/**
	 * Stand behind a stretch of the axis, in whatever shape.
	 *
	 * A provider gives the same thing a trader gives: a run of knots and a
	 * weight at each. A flat weight is a plain range, a taper is deeper cover
	 * in the middle than at the edges, and a curve is a curve. There is no
	 * separate idea of a range here because a range is only the flat case.
	 *
	 * What is put up is the peak of that curve, because the peak is the most
	 * the provider can ever be asked for: its claim at any number is what it
	 * had standing at that number, and nothing stands higher than the peak.
	 * So a provider posts exactly what it can lose and not a penny of idle
	 * collateral.
	 *
	 * This buys no belief and moves no price — the pricing state is untouched
	 * — so arriving is never itself a trade.
	 *
	 * Nothing special happens at the ends of the stretch. The curve is read
	 * between knots by the same straight lines as everything else, so it
	 * fades out of its own accord, and the shares add up for the same reason:
	 * the backing at a number is by construction the sum of what each
	 * provider has standing there.
	 */
	/**
	 * Stand behind the whole of it. A pound of cover for a pound.
	 *
	 * The plain way to provide liquidity, and the one that can always be done:
	 * it needs nothing to be true of the market, moves no price, and touches
	 * four numbers however finely the axis is divided. Somebody who has a view
	 * about *where* the answer will be puts their cover there instead, with
	 * `backCurve`, and pays by the knot for the privilege.
	 */
	function back(uint256 size) external returns (uint256 more) {
		if (settled) revert Closed();
		if (size == 0) revert Range();

		uint256 due = _reckon();

		// Every knot rises by the same amount, so the peak rises by it too.
		floor += size;
		flat[msg.sender] += size;
		posted[msg.sender] += size;
		staked += size;
		more = size;

		_net(more, due);

		emit Backed(msg.sender, 0, more, posted[msg.sender]);
	}

	/// Fees owed since the stake last changed, and the mark brought up to date.
	function _reckon() internal returns (uint256 due) {
		due = ((perPut - mark[msg.sender]) * posted[msg.sender]) / WAD;
		mark[msg.sender] = perPut;
	}

	/// What comes in and what goes out, netted, so money moves once at most.
	function _net(uint256 inward, uint256 outward) internal {
		if (inward > outward) _pull(inward - outward);
		else if (outward > inward) _push(outward - inward);
	}

	function backCurve(
		uint8 from,
		uint256[] calldata part,
		uint256 size
	) external returns (uint256 more) {
		if (settled) revert Closed();
		if (part.length == 0 || size == 0) revert Range();
		if (uint256(from) + part.length > N) revert Range();

		// Fees owed are paid out before the stake changes under them, rather
		// than being put somewhere to be remembered. They are income already
		// taken off a trader, so there is nothing to wait for, and settling
		// them here is one piece of state that never has to exist.
		uint256 due = _reckon();

		uint256 peak = posted[msg.sender];

		for (uint256 k = 0; k < part.length; k++) {
			if (part[k] == 0 || part[k] > WAD) revert Range();

			uint8 i = from + uint8(k);
			uint256 stands = (size * part[k]) / WAD;
			uint256 mine = cover[msg.sender][i] + stands;

			backed[i] += uint128(stands);
			cover[msg.sender][i] = uint128(mine);

			if (mine > peak) peak = mine;
		}

		more = peak - posted[msg.sender];

		if (more == 0 && peak == 0) revert Range();

		posted[msg.sender] = peak;
		staked += more;

		_net(more, due);

		emit Backed(msg.sender, from, more, peak);
	}

	/* ------------------------------------------------------------------ *
	 * trading
	 * ------------------------------------------------------------------ */

	/**
	 * Buy `size` of a shape laid over the knots from `from` onwards.
	 *
	 * A shape is a run rather than a scattering, so it is one connected thing
	 * and the cells it moves are the cells next to it. Two humps are two
	 * trades, which is the honest way to say two humps.
	 *
	 * The size is given rather than the spend, because the spend is what a
	 * size turns out to cost and that is for the caller to work out before
	 * asking. `most` is the promise the caller will not pay more than.
	 */
	function buy(
		uint8 from,
		uint256[] calldata part,
		uint256 size,
		uint256 most
	) external returns (uint256 paid) {
		if (settled) revert Closed();
		if (part.length == 0 || size == 0) revert Range();
		if (uint256(from) + part.length > N) revert Range();

		(uint256 was, uint256 became) = _move(msg.sender, from, part, size, true);

		paid = (depth * uint256(Wad.ln(int256((became * WAD) / was)))) / WAD;

		// A trade too small to have a price is a payoff given away, so it is
		// refused rather than rounded down to nothing.
		if (paid == 0) revert Range();

		emit Traded(msg.sender, from, int256(size), _takeIn(paid, most));
	}

	/// The fee goes on, the providers are credited, and the whole lot comes in.
	function _takeIn(uint256 net, uint256 most) internal returns (uint256 total) {
		uint256 cut = (net * fee) / 10_000;

		total = net + cut;

		if (total > most) revert Worse();

		_pull(total);
		held += net;

		if (staked > 0) perPut += (cut * WAD) / staked;
		else held += cut;
	}

	/**
	 * Give back part of a holding at the price it now fetches.
	 *
	 * Only what is held can be given back, so nobody is ever short and nobody
	 * is ever asked for more than they have already paid. Selling only lowers
	 * what is owed, so no knot can become unanswered for by it and there is no
	 * wall to re-test.
	 */
	function sell(
		uint8 from,
		uint256[] calldata part,
		uint256 size,
		uint256 least
	) external returns (uint256 got) {
		if (settled) revert Closed();
		if (part.length == 0 || size == 0) revert Range();
		if (uint256(from) + part.length > N) revert Range();

		(uint256 was, uint256 became) = _move(msg.sender, from, part, size, false);

		got = _payOut((depth * uint256(Wad.ln(int256((was * WAD) / became)))) / WAD, least);

		emit Traded(msg.sender, from, -int256(size), got);
	}

	/**
	 * Move the tilt by a shape, and say what the integral was and became.
	 *
	 * The one place the tilt ever moves. Buying and selling differ in which
	 * way it goes and in what has to be true for it to be allowed, and in
	 * nothing else, so they are the same walk with those two things named.
	 */
	function _move(
		address holder,
		uint8 from,
		uint256[] memory part,
		uint256 size,
		bool rising
	) internal returns (uint256 was, uint256 became) {
		(uint8 first, uint8 last) = _reach(from, from + uint8(part.length) - 1);

		uint256[] memory tilt = _tilts(first, last);

		was = whole;
		became = _massOf(tilt, first, last);

		for (uint256 k = 0; k < part.length; k++) {
			if (part[k] == 0 || part[k] > WAD) revert Range();

			uint8 i = from + uint8(k);
			uint256 pays = (size * part[k]) / WAD;
			uint256 next;

			if (rising) {
				next = tilt[from - first + k] + pays;

				// What is owed at a knot is the tilt there, so this is the cap
				// on how far the market may be stretched, however many trades
				// it took.
				if ((next * WAD) / depth > LIFT) revert Range();

				// A knot can pay out at most what stands behind it. Nothing
				// else is needed for the pool to be good for every answer.
				if (next > floor + backed[i]) revert Short();

				// A holder of nobody is a caller keeping its own tally — the
				// ramp token does, being one position divided by a balance —
				// so there is nothing to write per knot on its behalf. What is
				// owed goes up either way, and that is all the wall reads.
				if (holder != address(0)) holding[holder][i] += uint128(pays);
			} else {
				// Checked before the tilt is touched, so that selling what is
				// not held is refused by name rather than by underflow.
				if (holder != address(0)) {
					if (holding[holder][i] < pays) revert Short();

					holding[holder][i] -= uint128(pays);
				}

				next = tilt[from - first + k] - pays;
			}

			tilt[from - first + k] = next;
			owed[i] = uint128(next);
		}

		became = was + _massOf(tilt, first, last) - became;
		whole = became;
	}

	/// The fee comes off, the providers are credited, and the rest goes back.
	function _payOut(uint256 gross, uint256 least) internal returns (uint256 got) {
		uint256 cut = (gross * fee) / 10_000;

		got = gross - cut;

		if (got < least) revert Worse();
		if (gross > held) revert Short();

		held -= gross;

		if (staked > 0) perPut += (cut * WAD) / staked;
		else held += cut;

		_push(got);
	}

	/* ------------------------------------------------------------------ *
	 * settling
	 * ------------------------------------------------------------------ */

	function settle(int256 value) external {
		if (msg.sender != teller) revert Theirs();
		if (settled) revert Closed();

		answer = value;
		settled = true;

		emit Settled(value);
	}

	/**
	 * What a holding was worth, read off at the answer itself.
	 *
	 * Not at the nearest knot — between them, along the straight line the
	 * shape was bought as. A number a wei above another is worth a wei more.
	 */
	function claim() external returns (uint256 got) {
		if (!settled) revert Open();
		if (claimed[msg.sender]) revert Closed();

		claimed[msg.sender] = true;
		got = worth(msg.sender, answer);

		// The curve is left where it is rather than wiped knot by knot. Once
		// the answer is in there is nothing further to do with it — selling is
		// closed and a second claim is refused — so clearing it would be
		// paying by the knot to forget something harmless. It is the same
		// reason a provider's cover stays put.
		if (got > 0) _push(got);
	}

	/**
	 * What a provider gets back.
	 *
	 *     size + (what it had standing there / what stood there) · (premium − claim)
	 *
	 * One formula, and the branch for a provider that was nowhere near the
	 * answer falls out of it: nothing standing there, so nothing but its size.
	 * The ones that did stand there are the market maker in the state that
	 * happened, and they take its whole result — the premium collected less
	 * what is owed — in proportion to how much of it they were.
	 *
	 * It closes exactly, because what stood at a number is by construction the
	 * sum of what each provider had standing there. And it can never come out
	 * negative, because the claim cannot exceed what stood behind it: that is
	 * the wall, and this is what the wall was for.
	 *
	 * In expectation a provider earns the premium over the part of the axis it
	 * covers and pays claims over the same part, which is the only split that
	 * does not pay somebody for a risk they did not take.
	 *
	 * Fees are separate and go by size alone, because depth was provided all
	 * along whatever the answer turned out to be.
	 */
	function unback() external returns (uint256 got) {
		if (!settled) revert Open();

		uint256 put = posted[msg.sender];

		if (put == 0) revert Closed();

		got = put + ((perPut - mark[msg.sender]) * put) / WAD;

		posted[msg.sender] = 0;

		uint256 stood = backing(answer);

		if (stood > 0) {
			uint256 mine = flat[msg.sender] + _reading(cover[msg.sender], answer);

			got += (held * mine) / stood;
			got -= (owes(answer) * mine) / stood;
		}

		// The curve itself is left where it is. What stood at the answer has
		// to keep standing there, or the shares of everyone still to come
		// would be reckoned against a smaller whole than they were promised.
		_push(got);
	}

}

/**
 * Exponential and logarithm in eighteen decimals.
 *
 * Transcribed from solmate's FixedPointMathLib (MIT), which is the usual
 * rational approximation after a power-of-two reduction.
 */
library Wad {
	error Overflow();

	function exp(int256 x) internal pure returns (int256 r) {
		unchecked {
			if (x <= -42139678854452767551) return 0;
			if (x >= 135305999368893231589) revert Overflow();

			x = (x << 78) / 5 ** 18;

			int256 k = ((x << 96) / 54916777467707473351141471128 + 2 ** 95) >> 96;

			x = x - k * 54916777467707473351141471128;

			int256 y = x + 1346386616545796478920950773328;

			y = ((y * x) >> 96) + 57155421227552351082224309758442;

			int256 p = y + x - 94201549194550492254356042504812;

			p = ((p * y) >> 96) + 28719021644029726153956944680412240;
			p = p * x + (4385272521454847904659076985693276 << 96);

			int256 q = x - 2855989394907223263936484059900;

			q = ((q * x) >> 96) + 50020603652535783019961831881945;
			q = ((q * x) >> 96) - 533845033583426703283633433725380;
			q = ((q * x) >> 96) + 3604857256930695427073651918091429;
			q = ((q * x) >> 96) - 14423608567350463180887372962807573;
			q = ((q * x) >> 96) + 26449188498355588339934803723976023;

			assembly {
				r := sdiv(p, q)
			}

			r = int256(
				(uint256(r) * 3822833074963236453042738258902158003155416615667) >> uint256(195 - k)
			);
		}
	}

	function ln(int256 x) internal pure returns (int256 r) {
		unchecked {
			if (x <= 0) revert Overflow();

			int256 k = int256(log2(uint256(x))) - 96;

			x <<= uint256(159 - k);
			x = int256(uint256(x) >> 159);

			int256 p = x + 3273285459638523848632254066296;

			p = ((p * x) >> 96) + 24828157081833163892658089445524;
			p = ((p * x) >> 96) + 43456485725739037958740375743393;
			p = ((p * x) >> 96) - 11111509109440967052023855526967;
			p = ((p * x) >> 96) - 45023709667254063763336534515857;
			p = ((p * x) >> 96) - 14706773417378608786704636184526;
			p = p * x - (795164235651350426258249787498 << 96);

			int256 q = x + 5573035233440673466300451813936;

			q = ((q * x) >> 96) + 71694874799317883764090561454958;
			q = ((q * x) >> 96) + 283447036172924575727196451306956;
			q = ((q * x) >> 96) + 401686690394027663651624208769553;
			q = ((q * x) >> 96) + 204048457590392012362485061816622;
			q = ((q * x) >> 96) + 31853899698501571402653359427138;
			q = ((q * x) >> 96) + 909429971244387300277376558375;

			assembly {
				r := sdiv(p, q)
			}

			r *= 1677202110996718588342820967067443963516166;
			r += 16597577552685614221487285958193947469193820559219878177908093499208371 * k;
			r += 600920179829731861736702779321621459595472258049074101567377883020018308;
			r >>= 174;
		}
	}

	function log2(uint256 x) internal pure returns (uint256 r) {
		assembly {
			r := shl(7, lt(0xffffffffffffffffffffffffffffffff, x))
			r := or(r, shl(6, lt(0xffffffffffffffff, shr(r, x))))
			r := or(r, shl(5, lt(0xffffffff, shr(r, x))))
			r := or(r, shl(4, lt(0xffff, shr(r, x))))
			r := or(r, shl(3, lt(0xff, shr(r, x))))
			r := or(r, shl(2, lt(0xf, shr(r, x))))
			r := or(r, shl(1, lt(0x3, shr(r, x))))
			r := or(r, lt(0x1, shr(r, x)))
		}
	}
}
