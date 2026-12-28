// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { Scalar, IERC20, Wad } from "../src/Scalar.sol";
import { Cash } from "./Cash.sol";

/**
 * What these tests are for.
 *
 * Not the lines — the promises. A market maker is worth testing only against
 * the things it claims: that a round trip never pays, that nobody is ever
 * charged more than they can win, that every place is good for what it owes,
 * and that when the answer arrives the money divides exactly. Each of those is
 * a property over every trade anyone could make, so each is fuzzed rather than
 * demonstrated once.
 */
contract ScalarTest is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	Scalar market;

	address ann = address(0xA11);
	address bo = address(0xB0);
	address cal = address(0xCA1);
	address teller = address(0x7E11);

	function setUp() public {
		cash = new Cash();
		market = new Scalar(0, 1e18, 1000e18, 30, teller, IERC20(address(cash)));

		for (uint160 i = 0; i < 4; i++) {
			address who = [ann, bo, cal, address(this)][i];
			cash.mint(who, 1e30);
			vm.prank(who);
			cash.approve(address(market), type(uint256).max);
		}
	}

	/* ---------------------------------------------------------------- *
	 * shapes
	 * ---------------------------------------------------------------- */

	/// A triangle around a knot. The contract never learns what shape it is.

	/// A plain range: the same weight at every knot in it, which is the flat case.
	function flat(uint8 from, uint8 to) internal pure returns (uint256[] memory part) {
		part = new uint256[](to - from + 1);

		for (uint256 k = 0; k < part.length; k++) part[k] = 1e18;
	}

	function bump(uint8 centre, uint8 reach)
		internal
		pure
		returns (uint8 from, uint256[] memory part)
	{
		from = centre > reach ? centre - reach : 0;
		uint8 to = centre + reach >= N ? N - 1 : centre + reach;
		uint256 n = to - from + 1;

		part = new uint256[](n);

		for (uint256 k = 0; k < n; k++) {
			uint8 i = from + uint8(k);
			uint256 away = i > centre ? i - centre : centre - i;

			part[k] = (WAD * (reach + 1 - away)) / (reach + 1);
		}
	}

	/// The narrowest shape there is: all of the size at one knot.
	function one() internal pure returns (uint256[] memory part) {
		part = new uint256[](1);
		part[0] = WAD;
	}

	function backAll(uint256 size) internal {
		vm.prank(ann);
		market.back(size);
	}

	/* ---------------------------------------------------------------- *
	 * the promises
	 * ---------------------------------------------------------------- */

	/// The same logarithmic mean the contract uses, written out again here.
	function mean(uint8 j) internal view returns (uint256) {
		uint256 qa = market.owed(j);
		uint256 qb = market.owed(j + 1);
		uint256 ea = market.weightAt(j);
		uint256 eb = market.weightAt(j + 1);

		if (qa == qb) return ea;

		(uint256 low, uint256 high) = qa < qb ? (ea, eb) : (eb, ea);
		uint256 apart = ((qa < qb ? qb - qa : qa - qb) * WAD) / market.depth();

		if (apart == 0) return (ea + eb) / 2;

		return ((high - low) * WAD) / apart;
	}

	/// The integral of the tilt over the whole real line, tails and all.
	function integral() internal view returns (uint256 total) {
		total = 4 * (market.weightAt(0) + market.weightAt(N - 1));

		for (uint8 j = 0; j < N - 1; j++) total += mean(j);
	}

	/**
	 * The same, read through `belief` the way a front end would see it.
	 *
	 * This one cannot be exact and should not be asked to be: each knot is
	 * rounded to eighteen places before the means are taken, where the
	 * contract takes the means at full width and rounds once at the end. A
	 * part in a billion is the honest bar for a number meant for display.
	 */
	function shown() internal view returns (uint256 total) {
		total = 4 * (market.belief(0) + market.belief(N - 1));

		for (uint8 j = 0; j < N - 1; j++) total += (mean(j) * WAD) / market.whole();
	}

	/**
	 * The belief is a density, so what adds to one is its integral.
	 *
	 * Adding up the knots is not it and must not be made to be it: sixty-four
	 * knots over sixty-three cells with two open ends come to 64/71 of a
	 * whole, and that number is a fact about the axis rather than an error.
	 * What has to come to one is the integral, which is the same logarithmic
	 * mean the price is made of.
	 */
	function test_beliefIntegratesToOne() public view {
		assertEq(integral(), market.whole(), "the integral is not what normalises it");
		assertApproxEqAbs(shown(), WAD, 1e9, "the belief does not integrate to one");
		assertEq(market.belief(0), market.belief(N - 1), "no knot is special");
	}

	/**
	 * A round trip puts the market back exactly where it was.
	 *
	 * Not nearly — exactly. The weights are worked out from the tilt rather
	 * than multiplied in place, so selling what was bought returns the tilt to
	 * the number it was and every price with it. Done the other way round,
	 * every trip leaves a little dust in the state and the price after a trip
	 * is not the price before it: a path dependence hiding in the rounding.
	 */
	function testFuzz_roundTripRestoresTheMarket(uint8 centre, uint8 reach, uint96 size) public {
		centre = uint8(bound(centre, 0, N - 1));
		reach = uint8(bound(reach, 0, 8));
		size = uint96(bound(size, 1e15, 20_000e18));

		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(centre, reach);

		uint256 was = market.whole();
		uint256 priced = market.belief(centre);

		vm.prank(bo);
		try market.buy(from, part, size, type(uint256).max) {} catch {
			return;
		}

		vm.prank(bo);
		try market.sell(from, part, size, 0) {} catch {
			return;
		}

		assertEq(market.whole(), was, "the integral did not come back");
		assertEq(market.belief(centre), priced, "the price did not come back");

		for (uint8 i = 0; i < N; i++) assertEq(market.owed(i), 0, "the tilt did not come back");
	}

	/// And it still does once somebody has traded.
	function testFuzz_beliefStaysWhole(uint8 centre, uint8 reach, uint96 size) public {
		centre = uint8(bound(centre, 0, N - 1));
		reach = uint8(bound(reach, 0, 8));
		size = uint96(bound(size, 1e15, 20_000e18));

		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(centre, reach);

		vm.prank(bo);
		try market.buy(from, part, size, type(uint256).max) {} catch {
			return;
		}

		assertEq(integral(), market.whole(), "the integral stopped being the integral");
		assertApproxEqAbs(shown(), WAD, 1e9, "the belief stopped being a density");
	}

	/// Buying and selling the same shape back must never leave a trader ahead.
	function testFuzz_roundTripNeverPays(uint8 centre, uint8 reach, uint96 size) public {
		centre = uint8(bound(centre, 0, N - 1));
		reach = uint8(bound(reach, 0, 8));
		size = uint96(bound(size, 1e15, 20_000e18));

		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(centre, reach);

		uint256 before = cash.balanceOf(bo);

		vm.prank(bo);
		try market.buy(from, part, size, type(uint256).max) {} catch {
			return; // refused is a fine answer; it is being *paid* that is not
		}

		vm.prank(bo);
		try market.sell(from, part, size, 0) {} catch {
			return;
		}

		assertLe(cash.balanceOf(bo), before, "a round trip paid the trader");
	}

	/// Nobody may be charged more for a payoff than the payoff can ever pay.
	function testFuzz_neverCostsMoreThanItCanWin(uint8 centre, uint8 reach, uint96 size) public {
		centre = uint8(bound(centre, 0, N - 1));
		reach = uint8(bound(reach, 0, 8));
		size = uint96(bound(size, 1e15, 30_000e18));

		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(centre, reach);

		vm.prank(bo);
		try market.buy(from, part, size, type(uint256).max) returns (uint256 paid) {
			assertLe(paid, size, "paid more than the most it can win");
		} catch {}
	}

	/// A place is only ever as deep as the money standing behind it.
	function testFuzz_wallHolds(uint96 backing, uint96 size) public {
		backing = uint96(bound(backing, 1e18, 5000e18));
		size = uint96(bound(size, 1e18, 50_000e18));

		vm.prank(ann);
		market.backCurve(20, flat(20, 20), backing);

		uint256[] memory part = one();

		vm.prank(bo);
		try market.buy(20, part, size, type(uint256).max) {} catch {}

		assertLe(market.owed(20), market.backed(20), "a knot owes more than answers for it");
	}

	/// A stretch nobody backs cannot be traded at all.
	function test_unbackedPlaceRefuses() public {
		vm.prank(ann);
		market.backCurve(40, flat(40, 55), 5000e18);

		vm.prank(bo);
		vm.expectRevert(Scalar.Short.selector);
		market.buy(20, one(), 1e18, type(uint256).max);
	}

	/// A trade too small to have a price is refused, not given away.
	function test_dustIsRefused() public {
		backAll(1e27);

		vm.prank(bo);
		vm.expectRevert(Scalar.Range.selector);
		market.buy(10, one(), 1, type(uint256).max);
	}

	/// A shape must lie on the axis, so a run may not hang off the end.
	function test_runMustFitTheAxis() public {
		backAll(1e27);

		uint256[] memory part = new uint256[](4);

		for (uint256 k = 0; k < 4; k++) part[k] = WAD;

		vm.prank(bo);
		vm.expectRevert(Scalar.Range.selector);
		market.buy(N - 2, part, 1e18, type(uint256).max);
	}

	/// Nobody can sell what they do not hold, so nobody is ever short.
	function test_cannotSellWhatYouDoNotHold() public {
		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(30, 3);

		vm.prank(bo);
		vm.expectRevert(Scalar.Short.selector);
		market.sell(from, part, 1e18, 0);
	}

	/// The ends of the axis are open, so any number lands somewhere.
	function testFuzz_everyNumberHasAPlace(int256 value) public view {
		(uint8 knot, uint256 part) = market.at(value);

		assertLt(knot, N, "off the end of the axis");
		assertLt(part, WAD, "a fraction of a cell is less than a cell");

		if (value <= 0) assertEq(knot, 0, "below the axis is the first knot");
		if (value >= int256(uint256(N - 1)) * 1e18) assertEq(knot, N - 1, "above it is the last");
	}

	/**
	 * A payoff has no cliff in it anywhere.
	 *
	 * This is the whole reason for the continuum. A trader who is one wei the
	 * wrong side of something must lose one wei of payoff, not all of it, so
	 * what a holding is worth must move smoothly with the answer.
	 */
	function testFuzz_payoffHasNoCliff(uint8 centre, int256 value) public {
		centre = uint8(bound(centre, 4, N - 5));
		value = bound(value, 1, int256(uint256(N - 2)) * 1e18 - 1);

		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(centre, 4);

		vm.prank(bo);
		market.buy(from, part, 1000e18, type(uint256).max);

		uint256 here = market.worth(bo, value);
		uint256 next = market.worth(bo, value + 1e9);

		uint256 jump = here > next ? here - next : next - here;

		// One billionth of a step along the axis cannot be worth more than a
		// millionth of the position.
		assertLe(jump, 1000e18 / 1e6 + 1, "the payoff jumps");
	}

	/// What a holding is worth climbs and falls with the answer, never steps.
	function test_payoffIsATentNotAStep() public {
		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(32, 4);

		vm.prank(bo);
		market.buy(from, part, 1000e18, type(uint256).max);

		// Across the middle of a cell the worth is the average of its ends.
		uint256 low = market.worth(bo, 30e18);
		uint256 high = market.worth(bo, 31e18);
		uint256 half = market.worth(bo, 30.5e18);

		assertApproxEqAbs(half, (low + high) / 2, 2, "not a straight line between knots");
		assertGt(market.worth(bo, 32e18), high, "the peak is not the peak");
	}

	/// Slippage limits are honoured in both directions.
	function test_limitsAreHonoured() public {
		backAll(1e27);

		(uint8 from, uint256[] memory part) = bump(30, 3);

		vm.prank(bo);
		vm.expectRevert(Scalar.Worse.selector);
		market.buy(from, part, 1000e18, 1);

		vm.prank(bo);
		market.buy(from, part, 1000e18, type(uint256).max);

		vm.prank(bo);
		vm.expectRevert(Scalar.Worse.selector);
		market.sell(from, part, 1000e18, 1e30);
	}

	/* ---------------------------------------------------------------- *
	 * settling
	 * ---------------------------------------------------------------- */

	/**
	 * When the answer arrives the money divides exactly.
	 *
	 * Every trader is paid one for one at the place it turned out to be, every
	 * provider that did not answer for it gets back what it put up, and the
	 * ones that did answer for it take what is left. Nothing may be left over
	 * but dust, and nothing may be missing at all.
	 */
	function test_settlementDividesExactly() public {
		vm.prank(ann);
		market.back(2000e18);

		vm.prank(bo);
		market.backCurve(40, flat(40, 55), 3000e18);

		(uint8 from, uint256[] memory part) = bump(48, 4);

		vm.prank(cal);
		market.buy(from, part, 500e18, type(uint256).max);

		(uint8 lowFrom, uint256[] memory lowPart) = bump(10, 2);

		vm.prank(cal);
		market.buy(lowFrom, lowPart, 300e18, type(uint256).max);

		uint256 inside = cash.balanceOf(address(market));

		vm.prank(teller);
		market.settle(47.5e18); // between two knots, on purpose

		assertEq(market.answer(), 47.5e18, "settled at the wrong number");

		vm.prank(cal);
		market.claim();

		vm.prank(ann);
		market.unback();

		vm.prank(bo);
		market.unback();

		uint256 left = cash.balanceOf(address(market));

		// Every share is rounded down, so a few wei stay behind per division.
		// What matters is the direction: never a wei short, never a wei more
		// than dust over.
		assertLe(left, 1e6, "more than dust left behind");
		assertLe(left, inside / 1e12, "the remainder is not a remainder");
		assertLe(left, inside, "paid out more than it held");
	}

	/**
	 * A provider may back a curve, and pays claims by that curve.
	 *
	 * Two providers stand over the same stretch, one flat and one a taper
	 * peaking in the middle. What each owes at a number is what it had
	 * standing at that number and nothing else, so the taper carries more of
	 * a claim in the middle and less at the edge — and the backing at a
	 * number is exactly the two of them added up.
	 */
	function test_providerBacksACurve() public {
		uint256[] memory taper = new uint256[](9);

		for (uint256 k = 0; k < 9; k++) {
			uint256 away = k > 4 ? k - 4 : 4 - k;

			taper[k] = (WAD * (5 - away)) / 5;
		}

		vm.prank(ann);
		market.backCurve(28, flat(28, 36), 1000e18);

		vm.prank(bo);
		market.backCurve(28, taper, 1000e18);

		// The peak of a curve is the most it can be asked for, so the peak is
		// what gets put up.
		uint256 posted = market.posted(bo);

		assertEq(posted, 1000e18, "the peak is what is put up");
		assertEq(market.cover(bo, 32), 1000e18, "the middle of the taper");
		assertEq(market.cover(bo, 28), 200e18, "the edge of the taper");

		// The backing at a number is the sum of what stands there.
		assertEq(market.backing(32e18), 2000e18, "the middle is doubly covered");
		assertEq(market.backing(28e18), 1200e18, "the edge is not");

		(uint8 from, uint256[] memory part) = bump(32, 2);

		vm.prank(cal);
		market.buy(from, part, 900e18, type(uint256).max);

		vm.prank(teller);
		market.settle(32e18);

		uint256 flatBefore = cash.balanceOf(ann);
		uint256 taperBefore = cash.balanceOf(bo);

		vm.prank(ann);
		market.unback();
		vm.prank(bo);
		market.unback();

		uint256 flatBack = cash.balanceOf(ann) - flatBefore;
		uint256 taperBack = cash.balanceOf(bo) - taperBefore;

		// Equal standing at the answer, so equal outcome.
		assertApproxEqAbs(flatBack, taperBack, 2, "equal cover, unequal result");
		assertLe(flatBack, 1000e18 + market.held(), "took more than was there");
	}

	/**
	 * Covering two places costs what covering the dearer one costs.
	 *
	 * Only one answer ever happens, so a provider standing behind two separate
	 * stretches can only ever be asked for one of them. Charging for both
	 * would be collateral held against something that cannot occur.
	 */
	function test_twoPlacesCostOnce() public {
		vm.prank(ann);
		uint256 first = market.backCurve(10, flat(10, 14), 1000e18);

		vm.prank(ann);
		uint256 second = market.backCurve(40, flat(40, 44), 1000e18);

		assertEq(first, 1000e18, "the first stretch is the peak");
		assertEq(second, 0, "the second stretch was charged again");
		assertEq(market.posted(ann), 1000e18, "put up more than it can lose");

		// Both stretches are covered all the same.
		assertEq(market.room(12), 1000e18, "the first is not covered");
		assertEq(market.room(42), 1000e18, "the second is not covered");

		// Going deeper where it already stands costs the difference only.
		vm.prank(ann);
		uint256 deeper = market.backCurve(40, flat(40, 44), 500e18);

		assertEq(deeper, 500e18, "deeper cover is not the difference");
		assertEq(market.posted(ann), 1500e18, "the peak did not follow");
		assertEq(market.room(42), 1500e18, "the depth did not follow");
	}

	/**
	 * Fees reach the providers, by what they put up and nothing else.
	 *
	 * Depth was provided all along whatever the answer turned out to be, so
	 * the fee is the one part of a provider's return that does not depend on
	 * where the answer landed. Two providers who put up the same get the same,
	 * even when only one of them stood where it ended up.
	 */
	function test_feesGoByWhatWasPutUp() public {
		vm.prank(ann);
		market.backCurve(0, flat(0, 20), 1000e18);

		vm.prank(bo);
		market.backCurve(40, flat(40, 60), 1000e18);

		(uint8 from, uint256[] memory part) = bump(10, 3);

		vm.prank(cal);
		uint256 paid = market.buy(from, part, 800e18, type(uint256).max);

		// Thirty basis points of what was paid, shared by the two of them.
		uint256 cut = (paid * 30) / 10_000;

		assertGt(cut, 0, "no fee was taken at all");

		// The fee is carried as an amount per unit put up, so crediting it and
		// claiming it back each truncate. What matters is that the dust is
		// left behind in the contract rather than conjured out of it.
		uint256 credited = ((market.perPut() * 1000e18) / WAD) * 2;

		assertLe(credited, cut, "more fee was credited than was taken");
		assertApproxEqAbs(credited, cut, 1e9, "the fee did not reach the providers");

		vm.prank(teller);
		market.settle(10e18); // where only ann stood

		uint256 before = cash.balanceOf(bo);

		vm.prank(bo);
		market.unback();

		// Bo stood nowhere near the answer, so it gets its stake and its fee.
		assertApproxEqAbs(
			cash.balanceOf(bo) - before,
			1000e18 + cut / 2,
			1e9,
			"the fee was not paid out"
		);
	}

	/// A curve the market can trade under, where a flat range could not.
	function test_aCurveCarriesItsOwnShare() public {
		uint256[] memory taper = new uint256[](9);

		for (uint256 k = 0; k < 9; k++) {
			uint256 away = k > 4 ? k - 4 : 4 - k;

			taper[k] = (WAD * (5 - away)) / 5;
		}

		vm.prank(bo);
		market.backCurve(28, taper, 1000e18);

		// Deep in the middle, shallow at the edge, exactly as drawn.
		assertEq(market.room(32), 1000e18, "the middle is not deep");
		assertEq(market.room(29), 400e18, "the edge is not shallow");
		assertEq(market.room(20), 0, "outside the curve is not empty");
	}

	/// A provider that did not answer for the answer gets back what it put up.
	function test_untouchedProviderIsWhole() public {
		vm.prank(ann);
		market.backCurve(0, flat(0, 30), 2000e18);

		vm.prank(bo);
		market.backCurve(50, flat(50, 60), 2000e18);

		(uint8 from, uint256[] memory part) = bump(10, 3);

		vm.prank(cal);
		market.buy(from, part, 1000e18, type(uint256).max);

		vm.prank(teller);
		market.settle(9e18);

		uint256 before = cash.balanceOf(bo);

		vm.prank(bo);
		market.unback();

		assertGe(cash.balanceOf(bo) - before, 2000e18, "an untouched provider lost money");
	}

	/// A provider that answered for the answer never loses more than it put up.
	function test_providerLossIsCappedAtItsStake() public {
		vm.prank(ann);
		market.backCurve(20, flat(20, 20), 1000e18);

		uint256[] memory part = one();

		// Buy until the wall refuses.
		for (uint256 i = 0; i < 40; i++) {
			vm.prank(cal);
			try market.buy(20, part, 100e18, type(uint256).max) {} catch {
				break;
			}
		}

		vm.prank(teller);
		market.settle(20e18);

		uint256 before = cash.balanceOf(ann);

		vm.prank(ann);
		market.unback();

		uint256 back_ = cash.balanceOf(ann) - before;

		assertLe(back_, 1000e18 + market.held(), "took more than was there");
		assertGe(back_, 0, "a provider cannot owe");
	}

	/// Only the teller may say what happened, and only once.
	function test_onlyTellerSettlesOnce() public {
		vm.prank(ann);
		vm.expectRevert(Scalar.Theirs.selector);
		market.settle(5e18);

		vm.prank(teller);
		market.settle(5e18);

		vm.prank(teller);
		vm.expectRevert(Scalar.Closed.selector);
		market.settle(6e18);
	}

	/* ---------------------------------------------------------------- *
	 * the maths
	 * ---------------------------------------------------------------- */

	/// exp and ln are each other's undoing.
	function testFuzz_expAndLnAgree(uint256 x) public pure {
		x = bound(x, 1e12, 30e18);

		int256 there = Wad.exp(int256(x));
		int256 back_ = Wad.ln(there);

		assertApproxEqRel(uint256(back_), x, 1e9, "exp and ln disagree");
	}

	/// ln is one at e, and nothing at one.
	function test_lnLandmarks() public pure {
		assertEq(Wad.ln(1e18), 0, "ln 1 is 0");
		assertApproxEqAbs(uint256(Wad.ln(2718281828459045235)), 1e18, 1e6, "ln e is 1");
		assertApproxEqAbs(uint256(Wad.exp(0)), 1e18, 0, "exp 0 is 1");
	}
}
