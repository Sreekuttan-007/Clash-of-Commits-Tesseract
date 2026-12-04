// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StoredEvent} from "../Types.sol";

/// @notice Read access to events that have been verified and consumed on-chain.
interface IEventSource {
    /// @notice The stored event, or one with `issuedAt == 0` if the id was never accepted.
    function getEvent(bytes32 eventId) external view returns (StoredEvent memory);
}
