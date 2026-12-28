// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * A market on a number.
 *
 * The axis is cut into N places. Place 0 is everything below `lo` and place
 * N-1 is everything above the top, so an unbounded question needs no special
 * case: the ends are open because nothing is written beyond them. A bounded
 * question is the same market with the ends unreachable.
 *
 * The maker is the logarithmic scoring rule,
 *
 *     C(q) = b · ln Σ e^(qᵢ/b)
 *
 * held as the unnormalised belief wᵢ = e^(qᵢ/b) rather than as q, because then
 * a trade touches only the places it mentions: Z moves by the difference at
 * those places and nowhere else. Cost is a potential, so a round trip is free.
 *
 * What a trader buys is a shape — a list of places and a weight at each. A
 * gaussian, a step, a band: the chain never learns which, it only adds the
 * weights. The shape is the whole of the user interface and none of the
 * contract.
 *
 * Solvency is one line per place: what is owed there can never exceed what
 * stands behind it. Backing only ever grows and selling only lowers what is
 * owed, so a place that is answered for stays answered for no matter what
 * happens anywhere else — which is why there is no reserve to track, no
 * running total to keep true, and nothing to repair.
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
	uint8 internal constant N = 64;

	/**
	 * How far apart the places may ever be held, in nats.
	 *
	 * This is a cap on what is owed at a place and not on any one trade, and
	 * that is the whole of why it is here. `owed` is the tilt, so capping it
	 * bounds the ratio of any two weights at e^35 — which means no place ever
	 * rounds down to a weight of nothing, and a place believed to be worth
	 * nothing is a place given away, since its price would be zero and its
	 * payoff would not. Bounding the spread closes that for free.
	 *
	 * It says the honest thing too. No market is certain, and one that has
	 * been pushed to certainty is the one to doubt; at e^35 the long odds are
	 * a part in 1e15, which is further than anyone can mean.
	 *
	 * It also keeps `wᵢ · e^lift` inside a word with twenty orders of
	 * magnitude to spare, which is the arithmetic reason the same cap serves.
	 */
	uint256 internal constant LIFT = 35e18;

	/**
	 * When the weights are brought back down, and to what.
	 *
	 * Only their ratios mean anything, so the absolute size is free. It is not
	 * chosen to be small but to be roomy in both directions: the spread cap
	 * holds the ratio of any two weights under e^35, so a sum of 1e24 leaves
	 * the smallest weight around 1e7 — seven figures to price the longest odds
	 * with — while the largest `wᵢ · e^lift` stays twenty orders of magnitude
	 * inside a word.
	 */
	uint256 internal constant BIG = 1e30;
	uint256 internal constant TARGET = 1e24;

	/// Where the places begin, and how wide each one is.
	int256 public immutable lo;
	int256 public immutable step;

	/// `b`: cash per nat. Larger means a trade moves the belief less.
	uint256 public immutable depth;

	/// Taken on every trade, in hundredths of a per cent, for the providers.
	uint16 public immutable fee;

	address public immutable teller;
	IERC20 public immutable cash;

	/// `wᵢ = e^(qᵢ/b)`, and their sum. Only ratios mean anything.
	uint256[N] public weight;
	uint256 public sum;

	/// What is owed at each place, and what answers for it.
	uint256[N] public owed;
	uint256[N] public backed;

	/// Cash paid in by traders and not yet taken back out.
	uint256 public held;

	mapping(address => uint256[N]) public holding;

	struct Put {
		address who;
		uint8 from;
		uint8 to;
		uint256 size;
		uint256 mark;
		bool gone;
	}

	Put[] public puts;
	uint256 public staked;
	uint256 public perPut;

	bool public settled;
	uint8 public answer;

	error Closed();
	error Open();
	error Range();
	error Worse();
	error Short();
	error Theirs();

	event Traded(address indexed who, int256 size, uint256 paid);
	event Backed(uint256 indexed put, address indexed who, uint8 from, uint8 to, uint256 size);
	event Settled(int256 value, uint8 place);

	constructor(int256 lo_, int256 step_, uint256 depth_, uint16 fee_, address teller_, IERC20 cash_) {
		require(step_ > 0 && depth_ > 0 && fee_ < 1000, "bad market");

		lo = lo_;
		step = step_;
		depth = depth_;
		fee = fee_;
		teller = teller_;
		cash = cash_;

		// Knowing nothing is every place alike.
		for (uint8 i = 0; i < N; i++) weight[i] = WAD;
		sum = uint256(N) * WAD;
	}

	/* ------------------------------------------------------------------ *
	 * reading
	 * ------------------------------------------------------------------ */

	/// Which place a number falls in. Below `lo` is the first, above is the last.
	function place(int256 value) public view returns (uint8) {
		if (value < lo) return 0;

		uint256 i = uint256(value - lo) / uint256(step) + 1;

		return i >= N - 1 ? N - 1 : uint8(i);
	}

	/// What the market believes of a place, as a fraction of one.
	function belief(uint8 at) public view returns (uint256) {
		return (weight[at] * WAD) / sum;
	}

	/// The most that can still be bought at a place before nothing answers for it.
	function room(uint8 at) public view returns (uint256) {
		uint256 answers = held + backed[at];

		return answers > owed[at] ? answers - owed[at] : 0;
	}

	/* ------------------------------------------------------------------ *
	 * liquidity
	 * ------------------------------------------------------------------ */

	/**
	 * Stand behind a stretch of the axis.
	 *
	 * This is the whole of what a provider chooses: where, and how much. It
	 * buys no belief and moves no price — the pricing state is untouched —
	 * so arriving is never itself a trade.
	 */
	function back(uint8 from, uint8 to, uint256 size) external returns (uint256 id) {
		if (settled) revert Closed();
		if (from > to || to >= N || size == 0) revert Range();

		cash.transferFrom(msg.sender, address(this), size);

		for (uint8 i = from; i <= to; i++) backed[i] += size;

		id = puts.length;
		puts.push(Put({ who: msg.sender, from: from, to: to, size: size, mark: perPut, gone: false }));
		staked += size;

		emit Backed(id, msg.sender, from, to, size);
	}

	/* ------------------------------------------------------------------ *
	 * trading
	 * ------------------------------------------------------------------ */

	/**
	 * Buy `size` of a shape: at place `at[k]`, a payoff of `size · part[k]`.
	 *
	 * The size is given rather than the spend, because the spend is what a
	 * size turns out to cost and that is for the caller to work out before
	 * asking. `most` is the promise the caller will not pay more than.
	 */
	function buy(
		uint8[] calldata at,
		uint256[] calldata part,
		uint256 size,
		uint256 most
	) external returns (uint256 paid) {
		if (settled) revert Closed();
		if (at.length != part.length || at.length == 0 || size == 0) revert Range();

		// Brought down before the lifting, not after, because it is the
		// lifting that has to fit.
		if (sum > BIG) _rescale();

		uint256 was = sum;
		uint256 now_ = was;

		for (uint256 k = 0; k < at.length; k++) {
			uint8 i = at[k];

			if (i >= N || part[k] == 0 ||0 part[k] > WAD) revert Range();
			if (k > 0 && at[k - 1] >= i) revert Range();

			uint256 pays = (size * part[k]) / WAD;
			uint256 after_ = owed[i] + pays;

			// What is owed at a place is the tilt there, so this is the cap on
			// how far the market may be stretched, however many trades it took.
			if ((after_ * WAD) / depth > LIFT) revert Range();

			// A place can pay out at most what stands behind it. Nothing else
			// is needed for the pool to be good for every answer, and because
			// backing only ever grows, a place that is answered for stays
			// answered for whatever happens anywhere else.
			if (after_ > backed[i]) revert Short();

			uint256 lifted = (weight[i] * uint256(Wad.exp(int256((pays * WAD) / depth)))) / WAD;

			now_ += lifted - weight[i];
			weight[i] = lifted;
			owed[i] = after_;
			holding[msg.sender][i] += pays;
		}

		sum = now_;
		paid = (depth * uint256(Wad.ln(int256((now_ * WAD) / was)))) / WAD;

		// A trade too small to have a price is a payoff given away, so it is
		// refused rather than rounded down to nothing.
		if (paid == 0) revert Range();

		uint256 cut = (paid * fee) / 10_000;

		if (paid + cut > most) revert Worse();

		cash.transferFrom(msg.sender, address(this), paid + cut);
		held += paid;

		if (staked > 0) perPut += (cut * WAD) / staked;
		else held += cut;

		emit Traded(msg.sender, int256(size), paid + cut);
	}

	/**
	 * Give back part of a holding at the price it now fetches.
	 *
	 * Only what is held can be given back, so nobody is ever short and nobody
	 * is ever asked for more than they have already paid. Selling only lowers
	 * what is owed, so no place can become unanswered for by it and there is
	 * no wall to re-test.
	 */
	function sell(
		uint8[] calldata at,
		uint256[] calldata part,
		uint256 size,
		uint256 least
	) external returns (uint256 got) {
		if (settled) revert Closed();
		if (at.length != part.length || at.length == 0 || size == 0) revert Range();

		uint256 was = sum;
		uint256 now_ = was;

		for (uint256 k = 0; k < at.length; k++) {
			uint8 i = at[k];

			if (i >= N || part[k] == 0 || part[k] > WAD) revert Range();
			if (k > 0 && at[k - 1] >= i) revert Range();

			uint256 pays = (size * part[k]) / WAD;

			if (holding[msg.sender][i] < pays) revert Short();

			uint256 dropped = (weight[i] * WAD) / uint256(Wad.exp(int256((pays * WAD) / depth)));

			if (dropped == 0) dropped = 1;

			now_ -= weight[i] - dropped;
			weight[i] = dropped;

			owed[i] -= pays;
			holding[msg.sender][i] -= pays;
		}

		sum = now_;
		got = (depth * uint256(Wad.ln(int256((was * WAD) / now_)))) / WAD;

		uint256 cut = (got * fee) / 10_000;

		got = got - cut;

		if (got < least) revert Worse();
		if (got + cut > held) revert Short();

		held -= got + cut;

		if (staked > 0) perPut += (cut * WAD) / staked;
		else held += cut;

		cash.transfer(msg.sender, got);

		emit Traded(msg.sender, -int256(size), got);
	}

	/* ------------------------------------------------------------------ *
	 * settling
	 * ------------------------------------------------------------------ */

	function settle(int256 value) external {
		if (msg.sender != teller) revert Theirs();
		if (settled) revert Closed();

		answer = place(value);
		settled = true;

		emit Settled(value, answer);
	}

	/// What a holding was worth: one for one at the place it turned out to be.
	function claim() external returns (uint256 got) {
		if (!settled) revert Open();

		got = holding[msg.sender][answer];
		holding[msg.sender][answer] = 0;

		if (got > 0) cash.transfer(msg.sender, got);
	}

	/**
	 * What a provider gets back.
	 *
	 * One that did not answer for the answer gets exactly what it put up: it
	 * bore no risk there. The ones that did answer for it are the market maker
	 * in the state that happened, so they take its whole result — the premium
	 * collected less what is owed — and the wall is what makes that a number
	 * and not a hope. In expectation a provider earns the premium over the
	 * part of the axis it covers and pays claims over the same part, which is
	 * the only split that does not pay someone for a risk they did not take.
	 *
	 * Fees are separate and go by size alone, because depth was provided all
	 * along whatever the answer turned out to be.
	 */
	function unback(uint256 id) external returns (uint256 got) {
		if (!settled) revert Open();

		Put storage p = puts[id];

		if (p.who != msg.sender) revert Theirs();
		if (p.gone) revert Closed();

		p.gone = true;
		got = ((perPut - p.mark) * p.size) / WAD;

		if (answer >= p.from && answer <= p.to) {
			uint256 pot = held + backed[answer] - owed[answer];

			got += (pot * p.size) / backed[answer];
		} else {
			got += p.size;
		}

		cash.transfer(msg.sender, got);
	}

	/* ------------------------------------------------------------------ *
	 * keeping
	 * ------------------------------------------------------------------ */

	/// Only ratios of the weights mean anything, so bring them back down.
	function _rescale() internal {
		uint256 by = sum / TARGET;
		uint256 total = 0;

		for (uint8 i = 0; i < N; i++) {
			uint256 small = weight[i] / by;

			weight[i] = small == 0 ? 1 : small;
			total += weight[i];
		}

		sum = total;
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
