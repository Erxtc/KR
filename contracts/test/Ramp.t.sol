// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test, console } from "forge-std/Test.sol";
import { ScalarHook } from "../src/ScalarHook.sol";
import { Scalar, IERC20 } from "../src/Scalar.sol";
import { IPoolManager } from "v4-core/src/interfaces/IPoolManager.sol";
import { Cash } from "./Cash.sol";

/**
 * Is the ramp token really a divisor, or is it a second set of books?
 *
 * The claim is that the hook holds one ordinary ramp position and the token
 * only divides it, so that
 *
 *     worth(hook, answer) = total supply × what one ramp is worth
 *
 * exactly. If that holds, nothing about the wall, the integral or the
 * settlement arithmetic has to know the token exists. If it does not hold,
 * then there are two ledgers and one of them is wrong.
 */
contract RampTest is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	ScalarHook market;

	address ann = address(0xA11);
	address bo = address(0xB0);
	address teller = address(0x7E11);

	function setUp() public {
		cash = new Cash();
		market = new ScalarHook(
			0, 1e18, 1000e18, 30, teller, IERC20(address(cash)), IPoolManager(address(0))
		);

		for (uint256 i = 0; i < 2; i++) {
			address who = [ann, bo][i];
			cash.mint(who, 1e32);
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

	/// One ramp is the answer itself, scaled onto nought-to-one.
	function test_whatOneRampIsWorth() public view {
		assertEq(market.rampWorth(-5e18), 0, "below the axis is worth nothing");
		assertEq(market.rampWorth(0), 0, "the bottom is worth nothing");
		assertEq(market.rampWorth(1e30), WAD, "above the axis is worth one");
		assertApproxEqAbs(market.rampWorth(int256(uint256(N - 1)) * 1e18 / 2), WAD / 2, 1e16, "the middle is a half");

		// And it is a straight line between knots, like everything else.
		uint256 low = market.rampWorth(40e18);
		uint256 high = market.rampWorth(41e18);

		assertApproxEqAbs(market.rampWorth(40.5e18), (low + high) / 2, 2, "not a straight line");
	}

	/// The token divides exactly one position, and that position is the hook's.
	function testFuzz_theTokenIsADivisor(uint96 one, uint96 two, int256 answer) public {
		one = uint96(bound(one, 1e15, 15_000e18));
		two = uint96(bound(two, 1e15, 15_000e18));
		answer = bound(answer, -1e24, 1e24);

		vm.prank(ann);
		market.mint(one, type(uint256).max);

		vm.prank(bo);
		market.mint(two, type(uint256).max);

		assertEq(market.totalSupply(), uint256(one) + two, "the supply is not what was minted");

		vm.prank(teller);
		market.settle(answer);

		uint256 held = market.owes(answer);
		uint256 owed = (market.totalSupply() * market.rampWorth(answer)) / WAD;

		// A knot's worth of rounding per holder, and never in the holders'
		// favour: the position must cover what the token claims against it.
		assertGe(held + 2, owed, "the token claims more than the market owes");
		assertApproxEqAbs(held, owed, 1e9, "the token is not a divisor of what is owed");
	}

	/// Minting and burning the same amount back costs only the fee.
	function testFuzz_rampRoundTripNeverPays(uint96 size) public {
		size = uint96(bound(size, 1e15, 20_000e18));

		uint256 before = cash.balanceOf(bo);

		vm.prank(bo);
		market.mint(size, type(uint256).max);

		vm.prank(bo);
		market.burn(size, 0);

		assertLe(cash.balanceOf(bo), before, "a round trip paid the holder");
		assertEq(market.balanceOf(bo), 0, "the token did not come back");
		assertEq(market.totalSupply(), 0, "the supply did not come back");

		for (uint8 i = 0; i < N; i++) assertEq(market.owed(i), 0, "the tilt did not come back");
	}

	/// What the token costs against what the same shape costs knot by knot.
	function test_whatTokenisingSaves() public {
		(uint8 from, uint256[] memory part) = market.ramp();

		vm.prank(bo);
		uint256 g = gasleft();
		market.buy(from, part, 100e18, type(uint256).max);
		uint256 asCurve = g - gasleft();

		vm.prank(bo);
		g = gasleft();
		market.mint(100e18, type(uint256).max);
		uint256 asToken = g - gasleft();

		vm.prank(bo);
		g = gasleft();
		market.mint(100e18, type(uint256).max);
		uint256 again = g - gasleft();

		console.log("the ramp held knot by knot ", asCurve);
		console.log("the ramp held as a token   ", asToken);
		console.log("and again                  ", again);
	}
}
