// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test, console } from "forge-std/Test.sol";
import { Scalar, IERC20, Wad } from "../src/Scalar.sol";
import { Cash } from "./Cash.sol";

/**
 * Where the gas goes, taken apart.
 *
 * `quote` is the same walk as `buy` with nothing written, so the difference
 * between them is the storage and the token, and `quote` itself is the reads
 * and the arithmetic. A second buy by the same person writes to slots that are
 * already warm and already non-zero; a first buy by someone else does not. Four
 * measurements and the whole cost comes apart.
 */
contract CostTest is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	Scalar market;

	address ann = address(0xA11);
	address[8] folk = [
		address(0x1), address(0x2), address(0x3), address(0x4),
		address(0x5), address(0x6), address(0x7), address(0x8)
	];

	function setUp() public {
		cash = new Cash();
		market = new Scalar(0, 1e18, 1000e18, 30, address(0x7E11), IERC20(address(cash)));

		cash.mint(ann, 1e32);
		vm.prank(ann);
		cash.approve(address(market), type(uint256).max);
		vm.prank(ann);
		market.back(1e27);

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

	function bump(uint8 centre, uint8 reach)
		internal
		pure
		returns (uint8 from, uint256[] memory part)
	{
		from = centre > reach ? centre - reach : 0;
		uint8 to = centre + reach >= N ? N - 1 : centre + reach;

		part = new uint256[](to - from + 1);

		for (uint256 k = 0; k < part.length; k++) {
			uint256 away = (from + k) > centre ? (from + k) - centre : centre - (from + k);

			part[k] = (WAD * (reach + 1 - away)) / (reach + 1);
		}
	}

	/**
	 * What every part of it costs, side by side.
	 *
	 * Backing is measured twice: once by somebody who is first to stand at
	 * those knots and once by somebody standing where cover already is. The
	 * first write to a slot costs four times the second, so those are two
	 * different questions and quoting one of them alone would mislead.
	 */
	function test_everyOperation() public {
		(uint8 from, uint256[] memory part) = bump(32, 4);

		Scalar fresh = new Scalar(0, 1e18, 1000e18, 30, address(0x7E11), IERC20(address(cash)));

		cash.mint(address(0xF1), 1e32);
		vm.prank(address(0xF1));
		cash.approve(address(fresh), type(uint256).max);
		vm.prank(address(0xF1));
		uint256 g = gasleft();
		fresh.back(1e24);
		uint256 firstBacker = g - gasleft();

		cash.mint(address(0xF2), 1e32);
		vm.prank(address(0xF2));
		cash.approve(address(market), type(uint256).max);
		vm.prank(address(0xF2));
		g = gasleft();
		market.back(1e24);
		uint256 laterBacker = g - gasleft();

		vm.prank(folk[2]);
		g = gasleft();
		market.buy(from, part, 100e18, type(uint256).max);
		uint256 bought = g - gasleft();

		vm.prank(folk[2]);
		g = gasleft();
		market.sell(from, part, 50e18, 0);
		uint256 sold = g - gasleft();

		g = gasleft();
		market.chance(20, 40);
		uint256 asked = g - gasleft();

		g = gasleft();
		market.chance(0, N - 1);
		uint256 askedWide = g - gasleft();

		vm.prank(address(0x7E11));
		market.settle(32e18);

		vm.prank(folk[2]);
		g = gasleft();
		market.claim();
		uint256 claimed = g - gasleft();

		vm.prank(address(0xF2));
		g = gasleft();
		market.unback();
		uint256 unbacked = g - gasleft();

		console.log("back, first at those knots ", firstBacker);
		console.log("back, cover already there  ", laterBacker);
		console.log("buy, nine knots            ", bought);
		console.log("sell, nine knots           ", sold);
		console.log("chance over twenty knots   ", asked);
		console.log("chance over the whole axis ", askedWide);
		console.log("claim                      ", claimed);
		console.log("unback                     ", unbacked);
	}

	function test_whereTheGasGoes() public {
		(uint8 from, uint256[] memory part) = bump(32, 4);

		uint256 g = gasleft();
		market.quote(from, part, 100e18);
		uint256 quoted = g - gasleft();

		vm.prank(folk[0]);
		g = gasleft();
		market.buy(from, part, 100e18, type(uint256).max);
		uint256 cold = g - gasleft();

		// Warmth from one call carries into the next inside a single test,
		// which a later transaction would never get. Cooling the slots is the
		// difference between measuring a repeat trade and measuring a repeat
		// trade that happens to follow the first one in the same block.
		vm.cool(address(market));

		vm.prank(folk[0]);
		g = gasleft();
		market.buy(from, part, 100e18, type(uint256).max);
		uint256 again = g - gasleft();

		vm.prank(folk[1]);
		g = gasleft();
		market.buy(from, part, 100e18, type(uint256).max);
		uint256 newcomer = g - gasleft();

		console.log("a nine knot trade");
		console.log("  quote (reads + arithmetic) ", quoted);
		console.log("  first buy, fresh knots     ", cold);
		console.log("  same person again          ", again);
		console.log("  a newcomer, knots warm      ", newcomer);
		console.log("  writes + token on a repeat ", again - quoted);
		console.log("  cost of being first        ", cold - again);
		console.log("  cost of a new holder       ", newcomer - again);
	}

	/// What a quote costs against how wide the shape is: the arithmetic alone.
	function test_quoteByWidth() public view {
		uint8[5] memory reaches = [0, 1, 2, 4, 8];

		console.log("knots | quote gas | per knot");

		for (uint256 r = 0; r < reaches.length; r++) {
			(uint8 from, uint256[] memory part) = bump(32, reaches[r]);

			uint256 g = gasleft();
			market.quote(from, part, 100e18);
			uint256 used = g - gasleft();

			console.log(part.length, used, used / part.length);
		}
	}

	/// A quote must be exactly what the trade then charges, or it is a lie.
	function testFuzz_quoteIsHonest(uint8 centre, uint8 reach, uint96 size) public {
		centre = uint8(bound(centre, 0, N - 1));
		reach = uint8(bound(reach, 0, 8));
		size = uint96(bound(size, 1e15, 20_000e18));

		(uint8 from, uint256[] memory part) = bump(centre, reach);

		uint256 said = market.quote(from, part, size);

		vm.prank(folk[0]);
		try market.buy(from, part, size, type(uint256).max) returns (uint256 paid) {
			assertEq(paid, said, "the quote was not the price");
		} catch {}
	}

	/**
	 * What it costs to stand behind the axis, by how much of it.
	 *
	 * Backing is kept at every knot so that the wall is an O(1) read on the
	 * trade path. The bill for that is here, and it is the largest single
	 * number in the contract.
	 */
	function test_backingByWidth() public {
		uint8[4] memory widths = [1, 8, 32, 64];

		console.log("knots backed | gas | per knot");

		for (uint256 w = 0; w < widths.length; w++) {
			address who = folk[w];

			vm.prank(who);
			uint256 g = gasleft();
			market.backCurve(0, flat(0, widths[w] - 1), 1e24);
			uint256 used = g - gasleft();

			console.log(widths[w], used, used / widths[w]);
		}
	}
}
