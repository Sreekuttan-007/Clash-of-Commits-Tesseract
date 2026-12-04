// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CommitmentEngine} from "../CommitmentEngine.sol";
import {ICondition, IEventFilter} from "../interfaces/ICondition.sol";
import {IEventSource} from "../interfaces/IEventSource.sol";
import {ProjectRegistry} from "../ProjectRegistry.sol";
import {Commitment, EventKind, PollHint, Severity, StoredEvent} from "../Types.sol";

/// @title ReleaseSeverityCondition
/// @notice IF the upstream published an event of a given kind with severity at least the
///         committed minimum. Used for both release and security-advisory triggers.
/// @dev Config (fixed at creation): `abi.encode(EventKind kind, Severity minSeverity)`.
///      Runtime witness: `abi.encode(bytes32 eventId)`. The witness is not trusted: the
///      event is read from the EventAdapter, which only stores events whose signature it
///      verified. The event must also concern the commitment's upstream repository and
///      must not predate the commitment, so an old release cannot fire a new commitment.
contract ReleaseSeverityCondition is ICondition, IEventFilter {
    CommitmentEngine public immutable engine;
    IEventSource public immutable events;
    ProjectRegistry public immutable registry;

    constructor(CommitmentEngine engine_, IEventSource events_, ProjectRegistry registry_) {
        engine = engine_;
        events = events_;
        registry = registry_;
    }

    /// @inheritdoc ICondition
    function check(uint256 commitmentId, bytes calldata config, bytes calldata runtimeData)
        external
        view
        returns (bool ok, PollHint hint, uint64 retryAfter)
    {
        if (runtimeData.length != 32) return (false, PollHint.RETRY_LATER, 0);

        StoredEvent memory ev = events.getEvent(abi.decode(runtimeData, (bytes32)));
        if (ev.issuedAt == 0) return (false, PollHint.RETRY_LATER, 0);

        Commitment memory c = engine.getCommitment(commitmentId);
        bool relevant = ev.repoId == registry.repoIdOf(c.source) && ev.issuedAt >= c.createdAt
            && _matches(config, ev.kind, ev.severity);
        return (relevant, relevant ? PollHint.READY : PollHint.RETRY_LATER, 0);
    }

    /// @inheritdoc ICondition
    function validateConfig(bytes calldata config) external pure returns (bool) {
        if (config.length != 64) return false;
        (uint256 kind, uint256 minSeverity) = abi.decode(config, (uint256, uint256));
        return kind <= uint256(type(EventKind).max) && minSeverity <= uint256(type(Severity).max);
    }

    /// @inheritdoc IEventFilter
    function matches(bytes calldata config, EventKind kind, Severity severity) external pure returns (bool) {
        return _matches(config, kind, severity);
    }

    function _matches(bytes calldata config, EventKind kind, Severity severity) private pure returns (bool) {
        (EventKind wanted, Severity minSeverity) = abi.decode(config, (EventKind, Severity));
        return kind == wanted && severity >= minSeverity;
    }
}
