// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test, console } from "forge-std/Test.sol";
import { Wad } from "../src/Scalar.sol";

/**
 * What the continuum costs over a histogram.
 *
 * The two differ in one term and nothing else. A histogram adds up the weight
 * at each knot; a density adds up the logarithmic mean of each pair of
 * neighbours. Same storage, same number of exponentials, same everything else
 * — so this harness holds one tilt and integrates it both ways.
 *
 * It used to be a fair fight only on paper, because the logarithmic mean was
 * written with a logarithm in it. Since the mean is now taken from the two
 * tilts that made the weights, there is no transcendental in it at all, and
 * the question becomes worth asking properly.
 */
contract Integrator {
	uint256 internal constant WAD = 1e18;
	uint8 internal constant N = 64;
	uint256 internal constant TAIL = 4;

	uint256 public immutable depth;
	uint128[N] public owed;

	constructor(uint256 depth_) {
		depth = depth_;
	}

	function fill(uint8 from, uint8 to, uint256 each) external {
		for (uint8 i = from; i <= to; i++) owed[i] = uint128(each * (1 + (i % 7)));
	}

	function _weigh(uint256 tilt) internal view returns (uint256) {
		return uint256(Wad.exp(int256((tilt * WAD) / depth)));
	}

	/// A histogram: the weight at each knot, added up.
	function bucketWay(uint8 first, uint8 last) public view returns (uint256 total) {
		for (uint8 j = first; j <= last; j++) total += _weigh(owed[j]);
	}

	/// A density: the logarithmic mean of each pair, added up.
	function curveWay(uint8 first, uint8 last) public view returns (uint256 total) {
		uint256 tilt = owed[first];
		uint256 here = _weigh(tilt);

		if (first == 0) total += TAIL * here;

		for (uint8 j = first; j < last; j++) {
			uint256 onward = owed[j + 1];
			uint256 next = _weigh(onward);

			if (tilt == onward) {
				total += here;
			} else {
				(uint256 low, uint256 high) = tilt < onward ? (here, next) : (next, here);
				uint256 apart = ((tilt < onward ? onward - tilt : tilt - onward) * WAD) / depth;

				total += apart == 0 ? (here + next) / 2 : ((high - low) * WAD) / apart;
			}

			tilt = onward;
			here = next;
		}

		if (last == N - 1) total += TAIL * here;
	}

	/// The same two, with the exponentials taken out of the comparison.
	function bucketBare(uint8 first, uint8 last) public view returns (uint256 total) {
		for (uint8 j = first; j <= last; j++) total += owed[j];
	}
}

contract CompareTest is Test {
	Integrator box;

	function setUp() public {
		box = new Integrator(1000e18);
		box.fill(0, 63, 3e18);
	}

	/**
	 * Touch everything first.
	 *
	 * Access-list warmth does not survive setUp, so whichever integrator is
	 * measured first would otherwise pay every cold read for both of them —
	 * which is the one thing this comparison is not about.
	 */
	function warm() internal view {
		box.bucketBare(0, 63);
	}

	function test_bucketsVersusCurve() public view {
		warm();

		console.log("knots | histogram | density | the continuum costs | per cell");

		uint8[4] memory spans = [1, 4, 10, 63];

		for (uint256 s = 0; s < spans.length; s++) {
			uint8 last = spans[s];

			uint256 g = gasleft();
			box.bucketWay(0, last);
			uint256 bucket = g - gasleft();

			g = gasleft();
			box.curveWay(0, last);
			uint256 curve = g - gasleft();

			console.log(uint256(last) + 1, bucket, curve, curve - bucket);
			console.log("   per cell:", (curve - bucket) / (uint256(last) + 1));
		}
	}

	/// Where the money actually goes in either of them.
	function test_whatDominates() public view {
		warm();

		uint256 g = gasleft();
		box.bucketBare(0, 63);
		uint256 bare = g - gasleft();

		g = gasleft();
		box.bucketWay(0, 63);
		uint256 bucket = g - gasleft();

		g = gasleft();
		box.curveWay(0, 63);
		uint256 curve = g - gasleft();

		console.log("64 knots, reads only          ", bare);
		console.log("64 knots, reads + exp         ", bucket);
		console.log("64 knots, reads + exp + means ", curve);
		console.log("so the exponentials cost      ", bucket - bare);
		console.log("and the continuum costs       ", curve - bucket);
	}
}
