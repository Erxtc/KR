// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { Scalar, IERC20, Wad } from "../src/Scalar.sol";
import { Cash } from "./Cash.sol";

/**
 * Somebody who does not care what the market was for.
 *
 * The handler backs, buys and sells at random, in any order, in any amount, at
 * any place. Everything it does is a thing a real caller could do; nothing it
 * does is a thing the tests go on to assume. What is asserted afterwards is
 * only what must be true of the market no matter which of those sequences
 * actually happened.
 */
contract Hand is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Scalar public market;
	Cash public cash;

	address[3] public folk = [address(0xA11), address(0xB0), address(0xCA1)];

	/// What each person last bought, so that a sale is of something they hold.
	struct Last {
		uint8 centre;
		uint8 reach;
		uint96 size;
	}

	mapping(address => Last) public last;

	uint256 public bought;
	uint256 public sold;
	uint256 public backedUp;

	constructor(Scalar m, Cash c) {
		market = m;
		cash = c;

		for (uint256 i = 0; i < folk.length; i++) {
			cash.mint(folk[i], 1e32);
			vm.prank(folk[i]);
			cash.approve(address(market), type(uint256).max);
		}
	}


	/// A plain range: the same weight at every knot in it, which is the flat case.
	function flat(uint8 from, uint8 to) internal pure returns (uint256[] memory part) {
		part = new uint256[](to - from + 1);

		for (uint256 k = 0; k < part.length; k++) part[k] = 1e18;
	}

	function shape(uint8 centre, uint8 reach)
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

	function flatten(uint96 size) public {
		size = uint96(bound(size, 1e18, 1_000_000e18));

		vm.prank(folk[0]);
		market.back(size);

		backedUp += size;
	}

	function back(uint256 who, uint8 from, uint8 to, uint96 size) public {
		from = uint8(bound(from, 0, N - 1));
		to = uint8(bound(to, from, N - 1));
		size = uint96(bound(size, 1e18, 100_000e18));

		vm.prank(folk[who % folk.length]);
		market.backCurve(from, flat(from, to), size);

		backedUp += size;
	}

	function buy(uint256 who, uint8 centre, uint8 reach, uint96 size) public {
		centre = uint8(bound(centre, 0, N - 1));
		reach = uint8(bound(reach, 0, 10));
		size = uint96(bound(size, 1e15, 50_000e18));

		(uint8 from, uint256[] memory part) = shape(centre, reach);

		address someone = folk[who % folk.length];

		vm.prank(someone);
		uint256 paid = market.buy(from, part, size, type(uint256).max);

		last[someone] = Last({ centre: centre, reach: reach, size: uint96(size) });
		bought += paid;
	}

	/**
	 * Sell back a shape the seller actually holds.
	 *
	 * Selling a shape at random is a shape nobody holds, so it is refused and
	 * the sell path never runs. Remembering what each person last bought is
	 * what makes this call reach the code it is meant to be testing.
	 */
	function sell(uint256 who, uint256 part_) public {
		address someone = folk[who % folk.length];
		Last memory it = last[someone];

		if (it.size == 0) return;

		(uint8 from, uint256[] memory part) = shape(it.centre, it.reach);
		uint256 size = bound(part_, 1, it.size);

		vm.prank(someone);
		uint256 got = market.sell(from, part, size, 0);

		last[someone].size = uint96(it.size - size);
		sold += got;
	}
}

contract ScalarInvariant is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	Scalar market;
	Hand hand;

	function setUp() public {
		cash = new Cash();
		market = new Scalar(0, 1e18, 1000e18, 30, address(0x7E11), IERC20(address(cash)));
		hand = new Hand(market, cash);

		// Somebody stands behind the whole axis before anyone trades, so the
		// handler spends its calls on the market rather than on the wall.
		// Without this most of what it tries is refused, and invariants that
		// hold in a market nothing happened in hold for the wrong reason.
		hand.flatten(500_000e18);

		targetContract(address(hand));
	}

	/// Every knot is good for what it owes. This is the whole of solvency.
	function invariant_everyKnotIsAnsweredFor() public view {
		for (uint8 i = 0; i < N; i++) {
			assertLe(
				market.owed(i),
				market.floor() + market.backed(i),
				"a knot owes more than answers for it"
			);
		}
	}

	/**
	 * And so is every number in between, which is the point of the continuum.
	 *
	 * The wall is only ever checked at the knots. The claim is that this is
	 * enough, because what is owed and what stands behind it are both straight
	 * lines between knots and an inequality at both ends of a straight line
	 * holds all the way along. That is an argument, so here it is as a test:
	 * the axis is read at tenths of a cell, between the knots where nothing
	 * was ever checked.
	 */
	function invariant_everyNumberIsAnsweredFor() public view {
		for (uint256 tenth = 1; tenth < 10 * uint256(N - 1); tenth++) {
			int256 value = int256(tenth) * 1e17;

			assertLe(market.owes(value), market.backing(value), "a number nothing answers for");
		}
	}

	/**
	 * The money in the contract is the money it was given, less what it gave back.
	 *
	 * If this drifts, something is being conjured or lost, and no amount of
	 * correct pricing would make up for it.
	 */
	function invariant_cashIsAccountedFor() public view {
		assertGe(
			cash.balanceOf(address(market)),
			market.staked() + market.held(),
			"the contract holds less than it owes itself"
		);
	}

	/**
	 * The integral kept as a running total is the integral computed outright.
	 *
	 * Every trade updates it by only the few cells it touched, which is the
	 * whole reason a continuum is affordable here. This checks that shortcut
	 * against the long way round after every sequence of trades: if the two
	 * ever part company, every price quoted afterwards is wrong.
	 */
	function invariant_theIntegralIsTheIntegral() public view {
		uint256 total = 4 * (market.weightAt(0) + market.weightAt(N - 1));

		for (uint8 j = 0; j < N - 1; j++) {
			total += mean(j);
		}

		assertEq(total, market.whole(), "the running integral has drifted");
	}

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

	/// No place is ever believed impossible, so no payoff is ever given away.
	function invariant_nothingIsFree() public view {
		for (uint8 i = 0; i < N; i++) {
			if (market.owed(i) > 0) assertGt(market.weightAt(i), 0, "a place priced at nothing");
		}
	}

	/// The market is never stretched past what the arithmetic can carry.
	function invariant_spreadIsCapped() public view {
		for (uint8 i = 0; i < N; i++) {
			assertLe((market.owed(i) * WAD) / market.depth(), 35e18, "stretched past the cap");
		}
	}

	/// Traders cannot have taken out more than they put in while it is open.
	function invariant_tradersAreNetPayers() public view {
		assertGe(hand.bought(), hand.sold(), "traders took out more than they paid");
	}
}
