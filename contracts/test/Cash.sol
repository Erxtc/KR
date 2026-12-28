// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// The plainest possible token to settle in.
contract Cash {
	mapping(address => uint256) public balanceOf;
	mapping(address => mapping(address => uint256)) public allowance;

	function mint(address to, uint256 amount) external {
		balanceOf[to] += amount;
	}

	function approve(address who, uint256 amount) external returns (bool) {
		allowance[msg.sender][who] = amount;
		return true;
	}

	function transfer(address to, uint256 amount) external returns (bool) {
		balanceOf[msg.sender] -= amount;
		balanceOf[to] += amount;
		return true;
	}

	function transferFrom(address from, address to, uint256 amount) external returns (bool) {
		uint256 let_ = allowance[from][msg.sender];
		if (let_ != type(uint256).max) allowance[from][msg.sender] = let_ - amount;
		balanceOf[from] -= amount;
		balanceOf[to] += amount;
		return true;
	}
}
