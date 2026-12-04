// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Optional callback a grant recipient contract can implement to react to a payout.
/// @dev Called through the ActionTrampoline with a fixed gas limit. A failing hook never
///      blocks the payout or the rest of the cascade.
interface IGrantHook {
    function onGrantPaid(uint256 commitmentId, address beneficiary, uint256 amount) external;
}
