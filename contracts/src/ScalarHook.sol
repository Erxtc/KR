// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { IPoolManager } from "v4-core/src/interfaces/IPoolManager.sol";
import { PoolKey } from "v4-core/src/types/PoolKey.sol";
import { SwapParams } from "v4-core/src/types/PoolOperation.sol";
import { BeforeSwapDelta, toBeforeSwapDelta } from "v4-core/src/types/BeforeSwapDelta.sol";

import { Scalar, IERC20, Wad } from "./Scalar.sol";

/**
 * The market on a number, with one shape of it made into a token.
 *
 * A pool prices one number: the ratio of two things. A market on a number is a
 * whole distribution over it, which is many prices, so the two do not line up
 * and no amount of tick arithmetic makes them. What is done here is to stop
 * pretending they do, and tokenise the one shape that *is* a single number.
 *
 * That shape is the ramp: nothing at the bottom of the axis, everything at the
 * top, straight between. Read at the answer it comes to
 *
 *     (answer − lo) / (top − lo)
 *
 * clamped at the ends, which is the number itself scaled onto nought-to-one.
 * So one RAMP is one unit of "the answer", and its price is the market's mean.
 * Anybody who only wants a view on the mean holds RAMP; anybody who wants to
 * say more calls `buy` and names a curve. They cannot disagree, because RAMP
 * is not a second mechanism — it is a shape trade whose shape is a straight
 * line, through the same tilt, priced by the same integral.
 *
 * Tokenising it is also the cheap way round. The ramp touches every knot, so
 * held knot by knot it would write half a hundred slots; held as a balance it
 * writes one. The commonest trade there is becomes the cheapest one, which is
 * the right way for the costs to fall.
 *
 * There are not two sets of books. The hook holds the ramp position itself, as
 * an ordinary holder, and RAMP balances divide that one position between
 * whoever owns them:
 *
 *     worth(this hook, answer) = total supply × what one ramp is worth
 *
 * exactly, because the hook's holding at each knot is the sum of every ramp
 * ever minted times the ramp's weight there. So the solvency wall, the
 * integral and the settlement arithmetic are untouched; RAMP is a divisor.
 *
 * On the pool itself. A hook that answers a swap in full consumes the whole of
 * `amountSpecified`, which means the pool's own curve never runs and its
 * stored price never moves — so a custom curve buys routing but leaves a pool
 * whose quoted price is a fiction. Being a plain ERC-20 instead, RAMP can be
 * paired in an ordinary pool with a real price, real concentrated liquidity
 * and real quoters, and arbitrage against mint and redeem keeps it honest, the
 * way every wrapped thing already works. The hook here does the one thing that
 * cannot be done from outside: it pays the pool's fees to the providers who
 * underwrite the distribution.
 */
contract ScalarHook is Scalar {
	IPoolManager public immutable manager;

	string public constant name = "Scalar Ramp";
	string public constant symbol = "RAMP";
	uint8 public constant decimals = 18;

	uint256 public totalSupply;
	mapping(address => uint256) public balanceOf;
	mapping(address => mapping(address => uint256)) public allowance;

	event Transfer(address indexed from, address indexed to, uint256 amount);
	event Approval(address indexed owner, address indexed spender, uint256 amount);
	event Minted(address indexed who, uint256 size, uint256 paid);
	event Burned(address indexed who, uint256 size, uint256 got);

	error NotTheManager();

	constructor(
		int256 lo_,
		int256 step_,
		uint256 depth_,
		uint16 fee_,
		address teller_,
		IERC20 cash_,
		IPoolManager manager_
	) Scalar(lo_, step_, depth_, fee_, teller_, cash_) {
		manager = manager_;
	}

	/* ------------------------------------------------------------------ *
	 * the shape
	 * ------------------------------------------------------------------ */

	/**
	 * The ramp, as a run of weights.
	 *
	 * It starts at the second knot because the first knot's weight is nothing
	 * and a weight of nothing is not part of a shape. Everything at or below
	 * the bottom of the axis is therefore worth nothing, and everything at or
	 * above the top is worth one, which is what the open ends mean.
	 */
	function ramp() public pure returns (uint8 from, uint256[] memory part) {
		from = 1;
		part = new uint256[](N - 1);

		for (uint256 k = 0; k < part.length; k++) part[k] = (WAD * (k + 1)) / (N - 1);
	}

	/// What one RAMP pays if the answer turns out to be this.
	function rampWorth(int256 value) public view returns (uint256) {
		(uint8 knot, uint256 part) = at(value);

		uint256 here = (WAD * knot) / (N - 1);

		if (knot == N - 1) return here;

		return _between(here, (WAD * (knot + 1)) / (N - 1), part);
	}

	/* ------------------------------------------------------------------ *
	 * minting and burning
	 * ------------------------------------------------------------------ */

	/// Buy `size` of the ramp and hold it as a token rather than as a curve.
	function mint(uint256 size, uint256 most) public returns (uint256 paid) {
		if (settled) revert Closed();

		(uint8 from, uint256[] memory part) = ramp();
		(uint256 was, uint256 became) = _move(address(0), from, part, size, true);

		paid = (depth * uint256(Wad.ln(int256((became * WAD) / was)))) / WAD;

		if (paid == 0) revert Range();

		paid = _takeIn(paid, most);

		totalSupply += size;
		balanceOf[msg.sender] += size;

		emit Transfer(address(0), msg.sender, size);
		emit Minted(msg.sender, size, paid);
	}

	/// Give `size` of it back at the price it now fetches.
	function burn(uint256 size, uint256 least) public returns (uint256 got) {
		if (settled) revert Closed();

		balanceOf[msg.sender] -= size;
		totalSupply -= size;

		(uint8 from, uint256[] memory part) = ramp();
		(uint256 was, uint256 became) = _move(address(0), from, part, size, false);

		got = _payOut((depth * uint256(Wad.ln(int256((was * WAD) / became)))) / WAD, least);

		emit Transfer(msg.sender, address(0), size);
		emit Burned(msg.sender, size, got);
	}

	/**
	 * What a RAMP was worth once the answer is in.
	 *
	 * The hook's own holding is never claimed with `claim` — nobody can call
	 * it as the hook — so this is the one way that position comes back out,
	 * divided between whoever holds the token.
	 */
	function redeem(uint256 size) external returns (uint256 got) {
		if (!settled) revert Open();

		balanceOf[msg.sender] -= size;
		totalSupply -= size;
		got = (size * rampWorth(answer)) / WAD;

		emit Transfer(msg.sender, address(0), size);

		if (got > 0) _push(got);
	}

	/* ------------------------------------------------------------------ *
	 * the token
	 * ------------------------------------------------------------------ */

	function approve(address who, uint256 amount) external returns (bool) {
		allowance[msg.sender][who] = amount;

		emit Approval(msg.sender, who, amount);

		return true;
	}

	function transfer(address to, uint256 amount) external returns (bool) {
		balanceOf[msg.sender] -= amount;
		balanceOf[to] += amount;

		emit Transfer(msg.sender, to, amount);

		return true;
	}

	function transferFrom(address from, address to, uint256 amount) external returns (bool) {
		uint256 let_ = allowance[from][msg.sender];

		if (let_ != type(uint256).max) allowance[from][msg.sender] = let_ - amount;

		balanceOf[from] -= amount;
		balanceOf[to] += amount;

		emit Transfer(from, to, amount);

		return true;
	}

	/* ------------------------------------------------------------------ *
	 * the hook
	 * ------------------------------------------------------------------ */

	/**
	 * Shut the secondary market once the answer is in.
	 *
	 * This is the whole of the hook, and the only thing here that cannot be
	 * done from outside a pool. The moment the market settles, one RAMP is
	 * worth a known number â€” so anybody with liquidity still resting in the
	 * pool is standing there with a stale quote waiting to be taken, and the
	 * first bot to notice takes it. Refusing the swap is what a hook is for:
	 * the pool being told something only this contract knows.
	 *
	 * Nothing else is hooked. V4 calls only the hooks whose bits are set in
	 * the address, so the rest of the interface is not written out as a dozen
	 * functions that do nothing â€” it is simply absent, which is the honest way
	 * to say that nothing happens there.
	 */
	function beforeSwap(address, PoolKey calldata, SwapParams calldata, bytes calldata)
		external
		view
		returns (bytes4, BeforeSwapDelta, uint24)
	{
		if (msg.sender != address(manager)) revert NotTheManager();
		if (settled) revert Closed();

		return (ScalarHook.beforeSwap.selector, toBeforeSwapDelta(int128(0), int128(0)), 0);
	}
}
