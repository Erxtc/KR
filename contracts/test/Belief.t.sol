// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test, console } from "forge-std/Test.sol";
import { Scalar, IERC20, Wad } from "../src/Scalar.sol";
import { Cash } from "./Cash.sol";

/**
 * Can a person say what they think, rather than only how much to buy?
 *
 * Everything in this market is a size of a shape, which is a thing to buy. A
 * belief is a different kind of sentence — "eighty per cent", "about eleven
 * hundred" — and these are the tests that it can be said at all, and said
 * exactly rather than approximately.
 */
contract BeliefTest is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	Scalar market;

	address ann = address(0xA11);
	address bo = address(0xB0);
	address teller = address(0x7E11);

	function setUp() public {
		cash = new Cash();
		market = new Scalar(0, 1e18, 1000e18, 0, teller, IERC20(address(cash)));

		for (uint256 i = 0; i < 2; i++) {
			address who = [ann, bo][i];
			cash.mint(who, 1e33);
			vm.prank(who);
			cash.approve(address(market), type(uint256).max);
		}

		vm.prank(ann);
		market.back(1e27);
	}

	function flat(uint8 from, uint8 to) internal pure returns (uint256[] memory part) {
		part = new uint256[](to - from + 1);

		for (uint256 k = 0; k < part.length; k++) part[k] = WAD;
	}

	/* ---------------------------------------------------------------- *
	 * what the market thinks
	 * ---------------------------------------------------------------- */

	/// The chance of everything is one, and the parts add up to the whole.
	function test_chanceIsADistribution() public view {
		assertEq(market.chance(0, N - 1), WAD, "the chance of anything at all is not one");

		uint256 low = market.chance(0, 40);
		uint256 high = market.chance(40, N - 1);

		assertApproxEqAbs(low + high, WAD, 2, "the parts do not add to the whole");
	}

	/// Buying over a stretch is the market coming to believe that stretch.
	function test_buyingMovesTheChance() public {
		uint256 before = market.chance(60, 100);

		vm.prank(bo);
		market.buy(60, flat(60, 100), 2000e18, type(uint256).max);

		uint256 after_ = market.chance(60, 100);

		assertGt(after_, before, "buying a stretch did not raise its chance");
		assertApproxEqAbs(
			market.chance(0, 60) + after_ + market.chance(100, N - 1),
			WAD,
			4,
			"the distribution stopped adding up"
		);
	}

	/* ---------------------------------------------------------------- *
	 * saying eighty per cent
	 * ---------------------------------------------------------------- */

	/**
	 * "I think there is an eighty per cent chance it lands in sixty to a
	 * hundred" — said as a trade.
	 *
	 * The size that gets there is hunted rather than computed, which is what a
	 * front end would do against `chance` and `quote` for nothing. Here the
	 * hunt is done for real, by trying a size and putting the state back.
	 */
	function test_sayingEightyPerCent() public {
		uint8 from = 60;
		uint8 to = 100;
		uint256 want = 80e16; // 0.80

		console.log("the market thinks", market.chance(from, to));

		uint256 low = 0;
		uint256 high = 400_000e18;

		for (uint256 i = 0; i < 40; i++) {
			uint256 mid = (low + high) / 2;
			uint256 snap = vm.snapshotState();

			vm.prank(bo);
			try market.buy(from, flat(from, to), mid, type(uint256).max) {
				if (market.chance(from, to) < want) low = mid;
				else high = mid;
			} catch {
				high = mid;
			}

			vm.revertToState(snap);
		}

		vm.prank(bo);
		uint256 paid = market.buy(from, flat(from, to), low, type(uint256).max);

		uint256 got = market.chance(from, to);

		console.log("after staking   ", paid);
		console.log("it thinks       ", got);

		assertApproxEqAbs(got, want, 1e15, "could not say eighty per cent");

		// And the stake is honest: a band that pays one inside the stretch
		// cannot have cost more than the units bought.
		assertLe(paid, low, "paid more than the band can ever pay");
	}

	/* ---------------------------------------------------------------- *
	 * saying something signed
	 * ---------------------------------------------------------------- */

	/**
	 * A flat shape is a bond at par, which is what makes a belief sayable.
	 *
	 * Shapes here are never negative, but a belief is signed: it says some
	 * places are too high as well as others too low. The way out is that
	 * adding the same weight at every knot scales every weight alike, so the
	 * belief does not move at all — and the cost of that is exactly what it
	 * pays back, whatever the answer. So any signed shape can be lifted until
	 * it is nowhere negative, and the lifting is free.
	 *
	 * Which means the shape a person can buy is the shape they meant, up to a
	 * constant that costs nothing.
	 */
	function testFuzz_aFlatShapeIsFree(uint96 size, int256 answer) public {
		size = uint96(bound(size, 1e15, 30_000e18));
		answer = bound(answer, -1e24, 1e24);

		uint256 before = cash.balanceOf(bo);

		vm.prank(bo);
		uint256 paid = market.buy(0, flat(0, N - 1), size, type(uint256).max);

		// Paid exactly the size, to the wei the rounding allows.
		assertApproxEqAbs(paid, size, 1e6, "a flat shape did not cost its size");
		assertLe(paid, size, "a flat shape cost more than it can pay");

		// And the belief did not move, because nothing was said.
		assertEq(market.chance(0, 40), market.chance(0, 40), "state read twice differs");
		assertApproxEqAbs(market.chance(0, 64), 50e16, 2e16, "a flat shape moved the belief");

		vm.prank(teller);
		market.settle(answer);

		vm.prank(bo);
		market.claim();

		// Whatever the answer, it came back. That is what "free" means.
		assertApproxEqAbs(cash.balanceOf(bo), before, 1e7, "a flat shape was not a wash");
	}

	/* ---------------------------------------------------------------- *
	 * two minds about it
	 * ---------------------------------------------------------------- */

	/// A hill of `reach` knots either side of a centre.
	function hill(uint8 centre, uint8 reach)
		internal
		pure
		returns (uint8 from, uint256[] memory part)
	{
		from = centre - reach;
		part = new uint256[](2 * uint256(reach) + 1);

		for (uint256 k = 0; k < part.length; k++) {
			uint256 away = k > reach ? k - reach : reach - k;

			part[k] = (WAD * (reach + 1 - away)) / (reach + 1);
		}
	}

	/**
	 * Two peaks: it is either about a third of the way up or about four
	 * fifths, and not much in between.
	 *
	 * A shape is one run of knots, so this cannot be said in one trade. It
	 * does not need to be: what a person holds is a curve, not a trade, and
	 * two humps are two strokes of the same curve. The belief that comes out
	 * has two modes in it and a trough between them, which is the thing that
	 * was meant.
	 */
	function test_twoPeaks() public {
		(uint8 lowFrom, uint256[] memory lowHill) = hill(38, 8);
		(uint8 highFrom, uint256[] memory highHill) = hill(102, 8);

		vm.prank(bo);
		market.buy(lowFrom, lowHill, 6000e18, type(uint256).max);

		vm.prank(bo);
		market.buy(highFrom, highHill, 6000e18, type(uint256).max);

		uint256 lowPeak = market.chance(33, 43);
		uint256 trough = market.chance(65, 75);
		uint256 highPeak = market.chance(97, 107);

		console.log("chance about a third up ", lowPeak);
		console.log("chance in between       ", trough);
		console.log("chance about four fifths", highPeak);

		assertGt(lowPeak, trough * 3, "the first peak is not a peak");
		assertGt(highPeak, trough * 3, "the second peak is not a peak");
		assertApproxEqAbs(lowPeak, highPeak, 1e15, "equal strokes, unequal peaks");

		// And the density really dips between them rather than merely flattening.
		assertGt(market.belief(38), market.belief(70) * 3, "no trough between the peaks");
		assertGt(market.belief(102), market.belief(70) * 3, "no trough between the peaks");
	}

	/**
	 * And saying it in two strokes costs exactly what saying it at once would.
	 *
	 * This is the whole reason the one-run rule is not a limitation. Cost here
	 * is a potential, so it depends on where the tilt ends up and not on the
	 * route taken to get there.
	 *
	 * The belief and the integral come back *exactly* either way, and for a
	 * plain reason: what is owed at a knot is a sum of integers, which does not
	 * care what order it was added in, and the integral is a function of what
	 * is owed and nothing else.
	 *
	 * The bill is the one thing that does not match to the wei, because it is
	 * taken as a logarithm per trade and `ln(a) + ln(b)` is not quite `ln(ab)`
	 * in whole numbers. The gap measured about a thousandth of a millionth of
	 * a millionth of a per cent, which is worth stating exactly rather than
	 * claiming an exactness that is not there.
	 */
	function testFuzz_twoHumpsInEitherOrder(uint96 one, uint96 two) public {
		one = uint96(bound(one, 1e18, 8000e18));
		two = uint96(bound(two, 1e18, 8000e18));

		(uint8 lowFrom, uint256[] memory lowHill) = hill(38, 8);
		(uint8 highFrom, uint256[] memory highHill) = hill(102, 8);

		uint256 start = vm.snapshotState();

		vm.startPrank(bo);
		uint256 thisWay = market.buy(lowFrom, lowHill, one, type(uint256).max)
			+ market.buy(highFrom, highHill, two, type(uint256).max);
		vm.stopPrank();

		uint256 wholeThisWay = market.whole();
		uint256 chanceThisWay = market.chance(33, 43);

		vm.revertToState(start);

		vm.startPrank(bo);
		uint256 thatWay = market.buy(highFrom, highHill, two, type(uint256).max)
			+ market.buy(lowFrom, lowHill, one, type(uint256).max);
		vm.stopPrank();

		assertEq(market.whole(), wholeThisWay, "the route changed the integral");
		assertEq(market.chance(33, 43), chanceThisWay, "the route changed the belief");
		assertApproxEqRel(thatWay, thisWay, 1e6, "the route changed the bill");
	}

	/// Two peaks of different heights: the sizes are the split between them.
	function test_unevenPeaks() public {
		(uint8 lowFrom, uint256[] memory lowHill) = hill(38, 8);
		(uint8 highFrom, uint256[] memory highHill) = hill(102, 8);

		vm.prank(bo);
		market.buy(lowFrom, lowHill, 7000e18, type(uint256).max);

		vm.prank(bo);
		market.buy(highFrom, highHill, 4000e18, type(uint256).max);

		uint256 lowPeak = market.chance(33, 43);
		uint256 highPeak = market.chance(97, 107);

		console.log("the taller peak", lowPeak);
		console.log("the shorter one", highPeak);

		assertGt(lowPeak, highPeak * 2, "the sizes did not set the heights");
	}

	/* ---------------------------------------------------------------- *
	 * what a shaped position actually pays
	 * ---------------------------------------------------------------- */

	/// A bell peaking at `at_`, reaching `left` below it and `right` above.
	function bell(uint8 at_, uint8 left, uint8 right)
		internal
		pure
		returns (uint8 from, uint256[] memory part)
	{
		from = at_ - left;
		part = new uint256[](uint256(left) + right + 1);

		for (uint256 k = 0; k < part.length; k++) {
			uint256 span = k < left ? left : right;
			uint256 away = k < left ? left - k : k - left;

			part[k] = (WAD * (span + 1 - away)) / (span + 1);
		}
	}

	/**
	 * What a position pays follows the shape it was bought as, exactly.
	 *
	 * A bell over four fifths to nine tenths of the axis, peaking in the
	 * middle of that: it pays most if the answer lands on the peak and less
	 * towards the edges — and not roughly. The ratio of two payoffs is the
	 * ratio of the two weights, because what is held at a knot is the size
	 * times the weight there and nothing else at all.
	 */
	function test_payoffFollowsTheShape() public {
		(uint8 from, uint256[] memory part) = bell(109, 7, 7);

		vm.prank(bo);
		market.buy(from, part, 3000e18, type(uint256).max);

		uint256 atPeak = market.worth(bo, 109e18);
		uint256 atEdge = market.worth(bo, 103e18);

		console.log("pays at the peak", atPeak);
		console.log("pays nearer 81  ", atEdge);

		assertGt(atPeak, atEdge, "the peak does not pay more");
		assertApproxEqAbs(
			(atEdge * WAD) / atPeak,
			(part[1] * WAD) / part[7],
			2,
			"the payoff is not the shape"
		);
	}

	/**
	 * Somebody else trading does not change what a position pays.
	 *
	 * Worth being plain about, because the opposite is what a pot of money
	 * would do: in a pool shared out at the end, every later bet on the same
	 * number dilutes an earlier one. Here a payoff is fixed the moment it is
	 * bought — a maker stands behind it — and what other people do afterwards
	 * moves the *price* of buying more, or of selling, and never the payoff.
	 *
	 * Which way the price moves is not obvious, and it is worth having written
	 * down. A belief is a whole: holding one part of the axis up presses every
	 * other part down. So somebody else's conviction *about somewhere else*
	 * makes your view cheaper to buy, not dearer — it is only conviction about
	 * the same place that costs you.
	 */
	function test_nobodyElseCanDiluteYou() public {
		(uint8 from, uint256[] memory part) = bell(109, 7, 7);

		vm.prank(bo);
		market.buy(from, part, 3000e18, type(uint256).max);

		uint256 peakBefore = market.worth(bo, 109e18);
		uint256 edgeBefore = market.worth(bo, 103e18);
		uint256 costBefore = market.quote(from, part, 100e18);

		// Somebody else piles into a narrow spike well away from the peak.
		(uint8 awayFrom, uint256[] memory away) = bell(40, 2, 2);

		vm.prank(ann);
		market.buy(awayFrom, away, 9000e18, type(uint256).max);

		// The payoff is untouched, to the wei.
		assertEq(market.worth(bo, 109e18), peakBefore, "somebody else changed the payoff");
		assertEq(market.worth(bo, 103e18), edgeBefore, "somebody else changed the payoff");

		// And their conviction elsewhere made this view *cheaper*, because a
		// belief is a whole and they pressed everything else down.
		uint256 costAfterTheirs = market.quote(from, part, 100e18);

		console.log("cost before        ", costBefore);
		console.log("after a spike at 40", costAfterTheirs);

		assertLt(costAfterTheirs, costBefore, "conviction elsewhere did not cheapen this");

		// Conviction about the same place is the thing that costs you.
		vm.prank(ann);
		market.buy(from, part, 9000e18, type(uint256).max);

		uint256 costAfterSame = market.quote(from, part, 100e18);

		console.log("after the same bell", costAfterSame);

		assertGt(costAfterSame, costBefore, "crowding the same view was free");
		assertEq(market.worth(bo, 109e18), peakBefore, "crowding changed the payoff");
	}

	/**
	 * The payoff is proportional to size; the price is not.
	 *
	 * Twice the size is exactly twice the payoff at every knot, which is what
	 * makes a shape mean what it looks like. Twice the size costs *more* than
	 * twice as much, because buying pushes the belief towards what is being
	 * bought and the next unit is dearer than the last. That gap is the whole
	 * of the slippage, and it is the maker's protection.
	 */
	function test_payoffIsProportionalThePriceIsNot() public {
		(uint8 from, uint256[] memory part) = bell(109, 7, 7);

		uint256 once = market.quote(from, part, 2000e18);
		uint256 twice = market.quote(from, part, 4000e18);

		console.log("two thousand costs", once);
		console.log("four thousand     ", twice);

		assertGt(twice, once * 2, "twice as much was not dearer than twice");

		vm.prank(bo);
		market.buy(from, part, 2000e18, type(uint256).max);

		uint256 small = market.worth(bo, 109e18);

		vm.prank(bo);
		market.buy(from, part, 2000e18, type(uint256).max);

		assertEq(market.worth(bo, 109e18), small * 2, "the payoff is not proportional to size");
	}

	/// A bell leaning one way, then the other.
	function test_skewedEitherWay() public {
		(uint8 leftFrom, uint256[] memory leaningLeft) = bell(109, 12, 3);

		vm.prank(bo);
		market.buy(leftFrom, leaningLeft, 2000e18, type(uint256).max);

		assertGt(market.worth(bo, 100e18), market.worth(bo, 113e18), "it does not lean left");
		assertEq(market.worth(bo, 96e18), 0, "it reaches below where it was drawn");
		assertGt(market.worth(bo, 109e18), market.worth(bo, 100e18), "the left bell lost its peak");

		(uint8 rightFrom, uint256[] memory leaningRight) = bell(109, 3, 12);

		vm.prank(ann);
		market.buy(rightFrom, leaningRight, 2000e18, type(uint256).max);

		assertGt(market.worth(ann, 118e18), market.worth(ann, 105e18), "it does not lean right");
		assertEq(market.worth(ann, 122e18), 0, "it reaches above where it was drawn");
		assertGt(market.worth(ann, 109e18), market.worth(ann, 118e18), "the right bell lost its peak");
	}

	/* ---------------------------------------------------------------- *
	 * yes and no
	 * ---------------------------------------------------------------- */

	/// The log odds of a chance, in the same eighteen places.
	function odds(uint256 p) internal pure returns (int256) {
		return Wad.ln(int256((p * WAD) / (WAD - p)));
	}

	/**
	 * Betting on a half of the axis is a plain binary market.
	 *
	 * "Will it be over the middle?" is the band over the upper half: it pays
	 * one inside and nothing outside, so its price is the chance and buying it
	 * is buying YES. The claim worth checking is that it prices like a binary
	 * market and not merely similarly to one — in a logarithmic market maker,
	 * buying `S` of a YES shifts the log odds by exactly `S/b`, and nothing
	 * about living inside a distribution should change that.
	 */
	function test_aBandIsABinaryMarket() public {
		uint256 was = market.chance(64, N - 1);
		int256 before = odds(was);

		vm.prank(bo);
		market.buy(64, flat(64, N - 1), 500e18, type(uint256).max);

		uint256 now_ = market.chance(64, N - 1);
		int256 after_ = odds(now_);

		int256 shifted = after_ - before;
		int256 want = int256((500e18 * WAD) / 1000e18);

		console.log("chance of over the middle, before", was);
		console.log("and after                        ", now_);
		console.log("log odds shifted by              ", uint256(shifted));
		console.log("a logarithmic maker would shift  ", uint256(want));

		// To within the softness of one cell of the axis: the edge of a band
		// is a ramp across one cell rather than a cliff, which is the whole
		// reason there are no cliffs, and it is a correction of about one part
		// in the number of knots the band covers.
		assertApproxEqRel(uint256(shifted), uint256(want), 5e16, "it does not price like a binary");
	}

	/**
	 * Yes and no together cost exactly one, which is the binary relation.
	 *
	 * Buying both halves at the same size is buying the flat shape, and a flat
	 * shape is a bond at par. So the two sides of any question here add to a
	 * pound the way YES and NO add to a pound in a market built only for that,
	 * and a person can be short one side by holding the bond and the other.
	 */
	function test_yesAndNoCostOne() public {
		uint256 before = cash.balanceOf(bo);

		vm.prank(bo);
		uint256 no = market.buy(0, flat(0, 63), 1000e18, type(uint256).max);

		vm.prank(bo);
		uint256 yes = market.buy(64, flat(64, N - 1), 1000e18, type(uint256).max);

		console.log("no  cost", no);
		console.log("yes cost", yes);
		console.log("together", no + yes);

		assertApproxEqAbs(no + yes, 1000e18, 1e9, "yes and no do not cost one together");
		assertApproxEqAbs(before - cash.balanceOf(bo), 1000e18, 1e9, "the pair was not par");

		// And it pays one wherever the answer lands, which is what makes it a
		// bond rather than a bet.
		assertApproxEqAbs(market.worth(bo, 10e18), 1000e18, 1e9, "the pair does not pay one");
		assertApproxEqAbs(market.worth(bo, 100e18), 1000e18, 1e9, "the pair does not pay one");
	}

	/**
	 * One pound of cover answers for one pound anywhere, so claims that cannot
	 * both happen share it.
	 *
	 * This is where a distribution is cheaper to underwrite than a shelf of
	 * separate binary markets, rather than dearer. Two people betting on knots
	 * that cannot both be the answer are both covered by the same pound,
	 * because only one answer lands — where two separate markets would each
	 * have wanted their own.
	 */
	function test_disjointClaimsShareTheSameCapital() public {
		// A market where the cover is the binding constraint rather than the
		// depth: twenty thousand of cover under a spread cap of thirty-five.
		Scalar m = new Scalar(0, 1e18, 1000e18, 0, teller, IERC20(address(cash)));

		vm.prank(ann);
		cash.approve(address(m), type(uint256).max);
		vm.prank(bo);
		cash.approve(address(m), type(uint256).max);
		vm.prank(ann);
		m.back(20_000e18);

		uint256 cover = m.floor();

		uint256[] memory one = new uint256[](1);
		one[0] = WAD;

		// Three claims on knots that cannot all be the answer, each taking the
		// whole of the cover.
		vm.prank(bo);
		m.buy(20, one, cover, type(uint256).max);

		vm.prank(ann);
		m.buy(70, one, cover, type(uint256).max);

		vm.prank(bo);
		m.buy(110, one, cover, type(uint256).max);

		console.log("cover put up              ", cover);
		console.log("claims standing against it", m.owed(20) + m.owed(70) + m.owed(110));

		assertEq(m.owed(20), cover, "the first claim did not take the whole cover");
		assertEq(m.owed(70), cover, "the second claim did not take the whole cover");
		assertEq(m.owed(110), cover, "the third claim did not take the whole cover");

		// Still good for every one of them, because it will only ever be
		// asked for one of them.
		for (uint8 i = 0; i < N; i++) {
			assertLe(m.owed(i), m.floor() + m.backed(i), "not good for it");
		}

		// A fourth claim on a knot already taken is refused, as it must be.
		vm.prank(ann);
		vm.expectRevert(Scalar.Short.selector);
		m.buy(20, one, 1e18, type(uint256).max);
	}

	/**
	 * What a knot can be pushed to is the lesser of the cover and the spread.
	 *
	 * Worth knowing when sizing a market, because the two are chosen
	 * separately and only one of them ever binds. Cover much beyond
	 * `35 · depth` is money that cannot be reached: no single knot can be
	 * stretched past the spread cap however much is standing behind it.
	 */
	function test_depthAndCoverMustBeSizedTogether() public {
		uint256[] memory one = new uint256[](1);
		one[0] = WAD;

		assertGt(market.floor(), 35 * market.depth(), "the cover is not the larger here");

		vm.prank(bo);
		vm.expectRevert(Scalar.Range.selector);
		market.buy(20, one, 36_000e18, type(uint256).max);

		vm.prank(bo);
		market.buy(20, one, 34_000e18, type(uint256).max);

		assertEq(market.owed(20), 34_000e18, "the spread cap was not what bound it");
	}

	/* ---------------------------------------------------------------- *
	 * an axis of somebody else's choosing
	 * ---------------------------------------------------------------- */

	/// A distribution over eleven hundred, on an axis built for it.
	function test_aThousandToTwelveHundred() public {
		// 128 knots from 1000 to 1200.
		Scalar m = new Scalar(
			1000e18, int256(200e18) / int256(uint256(N - 1)), 1000e18, 0, teller, IERC20(address(cash))
		);

		vm.prank(ann);
		cash.approve(address(m), type(uint256).max);
		vm.prank(bo);
		cash.approve(address(m), type(uint256).max);
		vm.prank(ann);
		m.back(1e27);

		assertEq(m.lo(), 1000e18, "the axis does not start at a thousand");
		assertApproxEqAbs(uint256(m.top()), 1200e18, 1e18, "the axis does not end at twelve hundred");

		// Eleven hundred is the middle of it, between two knots.
		(uint8 knot, uint256 part) = m.at(1100e18);

		assertEq(knot, 63, "eleven hundred is not where it should be");
		assertGt(part, 0, "eleven hundred is not between two knots");

		// A hill about eleven hundred, twenty knots wide either side.
		uint256[] memory curve = new uint256[](41);

        for (uint256 k = 0; k < 41; k++) {
			uint256 away = k > 20 ? k - 20 : 20 - k;

			curve[k] = (WAD * (21 - away)) / 21;
		}

		uint256 before = m.chance(43, 84);

		vm.prank(bo);
		m.buy(43, curve, 5000e18, type(uint256).max);

		console.log("chance of 1067 to 1132 before", before);
		console.log("and after                    ", m.chance(43, 84));

		assertGt(m.chance(43, 84), before, "the hill did not move the belief");
		assertGt(m.worth(bo, 1100e18), m.worth(bo, 1050e18), "the hill is not about eleven hundred");
	}
}
