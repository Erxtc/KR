// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { Scalar, IERC20 } from "../src/Scalar.sol";
import { Cash } from "./Cash.sol";

/**
 * What the market actually said, written down for the mirror to match.
 *
 * The front end has to price a shape without asking the chain — a slider that
 * costs a round trip per pixel is not a slider — so there is a copy of the
 * pricing in TypeScript. A copy is a liability unless something keeps it
 * honest, and the only honest thing to keep it against is the market itself.
 *
 * So this runs a market through a handful of states and writes out the tilt,
 * the integral, and every price it quoted. The TypeScript tests read that file
 * and must reproduce every number to the wei. If the two ever part company,
 * the mirror is wrong, and it says so without anybody having to notice.
 */
contract VectorsTest is Test {
	uint256 constant WAD = 1e18;
	uint8 constant N = 128;

	Cash cash;
	Scalar market;

	address ann = address(0xA11);

	function setUp() public {
		cash = new Cash();
		market = new Scalar(0, 1e18, 1000e18, 0, address(0x7E11), IERC20(address(cash)));

		cash.mint(ann, 1e33);
		vm.prank(ann);
		cash.approve(address(market), type(uint256).max);
		vm.prank(ann);
		market.back(1e24);
	}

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

	function flat(uint8 from, uint8 to) internal pure returns (uint256[] memory part) {
		part = new uint256[](to - from + 1);

		for (uint256 k = 0; k < part.length; k++) part[k] = WAD;
	}

	function write(string memory what) internal {
		vm.writeLine("ts/vectors.txt", what);
	}

	/// Every number in the state, so the mirror can start where the market is.
	function dump(string memory label) internal {
		write(string.concat("state ", label));
		write(string.concat("whole ", vm.toString(market.whole())));

		for (uint8 i = 0; i < N; i++) {
			if (market.owed(i) != 0) {
				write(string.concat("owed ", vm.toString(i), " ", vm.toString(market.owed(i))));
			}
		}
	}

	function quoted(uint8 from, uint256[] memory part, uint256 size) internal {
		write(
			string.concat(
				"quote ",
				vm.toString(from),
				" ",
				vm.toString(part.length),
				" ",
				vm.toString(size),
				" ",
				vm.toString(market.quote(from, part, size))
			)
		);

		for (uint256 k = 0; k < part.length; k++) {
			write(string.concat("part ", vm.toString(part[k])));
		}
	}

	function asked(uint8 first, uint8 last) internal {
		write(
			string.concat(
				"chance ",
				vm.toString(first),
				" ",
				vm.toString(last),
				" ",
				vm.toString(market.chance(first, last))
			)
		);
	}

	function test_writeVectors() public {
		vm.writeFile("ts/vectors.txt", "");

		write(string.concat("axis ", vm.toString(N), " 0 1000000000000000000"));
		write(string.concat("depth ", vm.toString(market.depth())));

		// A market nobody has traded in.
		dump("fresh");
		asked(0, 63);
		asked(64, N - 1);
		asked(20, 40);
		asked(0, N - 1);

		(uint8 from, uint256[] memory part) = bell(109, 7, 7);

		quoted(from, part, 2000e18);
		quoted(64, flat(64, N - 1), 500e18);
		quoted(0, flat(0, N - 1), 1000e18);

		// A market somebody has leaned on, twice, in two places.
		vm.prank(ann);
		market.buy(from, part, 3000e18, type(uint256).max);

		(uint8 lowFrom, uint256[] memory lowBell) = bell(38, 8, 8);

		vm.prank(ann);
		market.buy(lowFrom, lowBell, 6000e18, type(uint256).max);

		dump("leaned");
		asked(0, 63);
		asked(64, N - 1);
		asked(30, 46);
		asked(101, 117);

		quoted(from, part, 2000e18);
		quoted(lowFrom, lowBell, 1234e18);
		quoted(64, flat(64, N - 1), 500e18);
		quoted(60, flat(60, 100), 777e18);

		// And a single knot, the narrowest thing there is.
		uint256[] memory one = new uint256[](1);
		one[0] = WAD;

		quoted(70, one, 100e18);
		quoted(0, one, 100e18);
		quoted(N - 1, one, 100e18);
	}
}
