// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EventKind, PollHint, Severity} from "../Types.sol";

/// @title ICondition
/// @notice A pluggable IF clause. The engine calls only plugins on its admin allow-list.
/// @dev Plugins are stateless readers of the world (or hold only their own bookkeeping).
///      They hold no funds and no allowances. `config` is fixed when the commitment is
///      created; `runtimeData` is the fresh witness a keeper supplies at execution time.
interface ICondition {
    /// @notice Evaluates the condition for `commitmentId`.
    /// @return ok True when the commitment may proceed.
    /// @return hint READY, RETRY_LATER (a later witness may satisfy it) or NEVER.
    /// @return retryAfter Earliest unix time worth polling again; zero when unknown.
    function check(uint256 commitmentId, bytes calldata config, bytes calldata runtimeData)
        external
        view
        returns (bool ok, PollHint hint, uint64 retryAfter);

    /// @notice True when `config` is well formed for this plugin.
    function validateConfig(bytes calldata config) external view returns (bool);
}

/// @title IEventFilter
/// @notice Optional extension for plugins that gate on upstream events. It lets the
///         Blast Radius preview ask "would this hypothetical event satisfy you?"
///         without a stored event.
interface IEventFilter {
    function matches(bytes calldata config, EventKind kind, Severity severity) external pure returns (bool);
}
