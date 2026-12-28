// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test, console } from "forge-std/Test.sol";
import { Scalar, IERC20 } from "../src/Scalar.sol";
import { Cash } from "./Cash.sol";

/**
 * Does it really cover every number?
 *
 * The claim is that the two end knots stand for everything beyond them, so any
 * number lands somewhere and nothing is off the axis. The existing fuzz test
 * for this runs on a market whose first knot is at zero, which is exactly the
 * case where reading the far tail cannot go wrong. These run it where it can.
 */
contract EndsTest is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	address ann = address(0xA11);

	function market(int256 lo, int256 step) internal returns (Scalar m) {
		m = new Scalar(lo, step, 1000e18, 30, address(0x7E11), IERC20(address(cash)));

		vm.prank(ann);
		cash.approve(address(m), type(uint256).max);
	}

	function setUp() public {
		cash = new Cash();
		cash.mint(ann, 1e32);
	}

	function flat(uint8 from, uint8 to) internal pure returns (uint256[] memory part) {
		part = new uint256[](to - from + 1);

		for (uint256 k = 0; k < part.length; k++) part[k] = WAD;
	}

	/// A market whose axis starts below zero must still read the far tails.
	function test_negativeStartReadsBothTails() public {
		Scalar m = market(-32e18, 1e18);

		(uint8 low, ) = m.at(type(int256).min);
		(uint8 high, ) = m.at(type(int256).max);

		assertEq(low, 0, "the bottom of the range is not the first knot");
		assertEq(high, N - 1, "the top of the range is not the last knot");
	}

	/// And so must one whose axis starts above zero.
	function test_positiveStartReadsBothTails() public {
		Scalar m = market(1_000_000e18, 1e18);

		(uint8 low, ) = m.at(0);
		(uint8 high, ) = m.at(type(int256).max);

		assertEq(low, 0, "below the axis is not the first knot");
		assertEq(high, N - 1, "above the axis is not the last knot");
	}

	/// Every number, on an axis placed anywhere, with any spacing.
	function testFuzz_everyNumberOnAnyAxis(int256 lo, uint64 step, int256 value) public {
		lo = bound(lo, -1e30, 1e30);
		step = uint64(bound(step, 1, type(uint64).max));

		Scalar m = market(lo, int256(uint256(step)));

		(uint8 knot, uint256 part) = m.at(value);

		assertLt(knot, N, "off the end of the axis");
		assertLt(part, WAD, "a fraction of a cell is not less than a cell");

		if (value <= lo) assertEq(knot, 0, "below the axis is not the first knot");
	}

	/// An axis that will not fit inside a number cannot be deployed at all.
	function test_anAxisMustFit() public {
		vm.expectRevert();
		new Scalar(type(int256).max - 1e18, 1e18, 1000e18, 30, address(0x7E11), IERC20(address(cash)));
	}

	/**
	 * What the ranges a provider actually wants cost it.
	 *
	 * Three shapes of the same question: everything, everything above nothing,
	 * and a plain nought-to-ten. The first two are the same thing on an axis
	 * that starts at nothing, which is the honest way to say "zero to
	 * infinity" — the first knot answers for nothing and below, and nothing
	 * below nothing ever happens.
	 */
	function test_whatRangesCost() public {
		Scalar m = market(0, 1e18);

		cash.mint(address(1), 1e32);
		cash.mint(address(2), 1e32);
		vm.prank(address(1));
		cash.approve(address(m), type(uint256).max);
		vm.prank(address(2));
		cash.approve(address(m), type(uint256).max);

		vm.prank(ann);
		uint256 g = gasleft();
		m.backCurve(0, flat(0, 10), 1000e18);
		uint256 narrow = g - gasleft();

		vm.prank(address(1));
		g = gasleft();
		m.back(1000e18);
		uint256 everything = g - gasleft();

		vm.prank(address(2));
		g = gasleft();
		m.backCurve(32, flat(32, N - 1), 1000e18);
		uint256 upper = g - gasleft();

		console.log("nought to ten   (11 knots)", narrow, narrow / 11);
		console.log("the whole axis  (64 knots)", everything, everything / 64);
		console.log("the upper half  (32 knots)", upper, upper / 32);
	}

	/**
	 * What an open end actually pays.
	 *
	 * A holding that reaches the last knot pays the same for every number
	 * above it, however far above. That is what "and everything beyond" means,
	 * and it is worth stating plainly rather than leaving to be discovered.
	 */
	function test_theTailPaysFlat() public {
		Scalar m = market(0, 1e18);

		vm.prank(ann);
		m.back(1e24);

		uint256[] memory part = new uint256[](1);
		part[0] = WAD;

		vm.prank(ann);
		m.buy(N - 1, part, 100e18, type(uint256).max);

		uint256 justOver = m.worth(ann, int256(uint256(N - 1)) * 1e18);
		uint256 farOver = m.worth(ann, type(int256).max);

		assertEq(justOver, farOver, "the tail does not pay flat");
		assertEq(justOver, 100e18, "the tail does not pay in full");
	}
}
