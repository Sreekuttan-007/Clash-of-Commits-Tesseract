// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CommitmentEngine} from "./CommitmentEngine.sol";
import {EscrowVault} from "./EscrowVault.sol";
import {IEventFilter} from "./interfaces/ICondition.sol";
import {
    ActionKind,
    Commitment,
    EventKind,
    PreviewStep,
    Severity,
    SkipReason,
    Status,
    StepKind,
    TriggerKind
} from "./Types.sol";

/// @title BlastRadius
/// @notice Read-only dry run of the engine: which commitments a hypothetical upstream event
///         would fire, in what order, and how much ETH would move. No transaction needed.
/// @dev The walk mirrors the engine's `notify` / `_execute` / `_cascade` / breaker logic rule
///      for rule, using the same constants. It assumes every bounty that triggers is approved
///      afterwards, in the order they triggered, so the preview shows the whole domino chain.
///      Tests assert that the preview equals what an actual run does.
contract BlastRadius {
    /// @notice Most steps returned; the result is flagged `truncated` beyond this.
    uint256 public constant MAX_PREVIEW_STEPS = 64;

    CommitmentEngine public immutable engine;
    EscrowVault public immutable vault;

    /// @dev One grant paused in the simulation.
    struct SimPause {
        uint256 grantId;
        uint256 patchId;
        uint256 lent;
        bool active;
    }

    /// @dev Memory-only simulation state; arrays are preallocated because memory cannot grow.
    struct Sim {
        PreviewStep[] steps;
        uint256 count;
        uint256 total;
        bool truncated;
        uint256[] queue; // triggered bounties waiting for an assumed approval
        uint256 head;
        uint256 tail;
        SimPause[] pauses;
        uint256 pauseCount;
    }

    constructor(CommitmentEngine engine_, EscrowVault vault_) {
        engine = engine_;
        vault = vault_;
    }

    /// @notice Simulates `kind`/`severity` hitting `upstreamId`.
    /// @return steps Every commitment reached, in the order the engine would reach it.
    /// @return totalWei ETH that would be credited to recipients.
    /// @return truncated True if the simulation hit `MAX_PREVIEW_STEPS`.
    function preview(bytes32 upstreamId, EventKind kind, Severity severity)
        external
        view
        returns (PreviewStep[] memory steps, uint256 totalWei, bool truncated)
    {
        Sim memory s;
        s.steps = new PreviewStep[](MAX_PREVIEW_STEPS);
        s.queue = new uint256[](MAX_PREVIEW_STEPS);
        s.pauses = new SimPause[](MAX_PREVIEW_STEPS);

        _simEvent(s, upstreamId, kind, severity);
        while (s.head < s.tail) {
            // Each assumed approval is its own transaction with a fresh step budget.
            _simExecute(s, s.queue[s.head++], 0, engine.MAX_CASCADE_STEPS());
        }

        steps = s.steps;
        uint256 count = s.count;
        // solhint-disable-next-line no-inline-assembly
        assembly ("memory-safe") {
            mstore(steps, count)
        }
        return (steps, s.total, s.truncated);
    }

    // ------------------------------------------------------------------
    // Simulation (mirrors CommitmentEngine)
    // ------------------------------------------------------------------

    function _simEvent(Sim memory s, bytes32 upstream, EventKind kind, Severity severity) private view {
        uint256[] memory ids = engine.subscribersOf(upstream);
        uint256 budget = engine.MAX_CASCADE_STEPS();

        for (uint256 i; i < ids.length; ++i) {
            Commitment memory c = engine.getCommitment(ids[i]);
            (bool blocked, SkipReason reason) = _blocker(s, ids[i], c, 0, budget);
            if (blocked) {
                _push(s, ids[i], 0, StepKind.Skipped, reason, 0);
            } else if (!_conditionMatches(ids[i], c, kind, severity)) {
                _push(s, ids[i], 0, StepKind.Skipped, SkipReason.ConditionNotMet, 0);
            } else {
                budget = _simFire(s, ids[i], 0, budget, kind == EventKind.Advisory);
            }
        }
    }

    function _simFire(Sim memory s, uint256 id, uint256 depth, uint256 budget, bool advisory)
        private
        view
        returns (uint256)
    {
        --budget;
        Commitment memory c = engine.getCommitment(id);
        if (c.action == ActionKind.Grant) return _simExecute(s, id, depth, budget);

        _push(s, id, depth, StepKind.Triggered, SkipReason.ConditionNotMet, c.amount);
        if (s.tail < s.queue.length) s.queue[s.tail++] = id;
        if (advisory && c.action == ActionKind.PatchBounty) _simBreaker(s, id, c);
        return budget;
    }

    function _simExecute(Sim memory s, uint256 id, uint256 depth, uint256 budget) private view returns (uint256) {
        Commitment memory c = engine.getCommitment(id);
        uint256 amount = _escrow(s, id);
        s.total += amount;
        _push(s, id, depth, StepKind.Executed, SkipReason.ConditionNotMet, uint96(amount));

        if (c.action == ActionKind.PatchBounty) budget = _simResume(s, id, c.source, depth, budget);
        return _simCascade(s, id, depth + 1, budget);
    }

    function _simCascade(Sim memory s, uint256 parentId, uint256 depth, uint256 budget) private view returns (uint256) {
        uint256[] memory ids = engine.subscribersOf(bytes32(parentId));
        for (uint256 i; i < ids.length; ++i) {
            Commitment memory c = engine.getCommitment(ids[i]);
            (bool blocked, SkipReason reason) = _blocker(s, ids[i], c, depth, budget);
            if (blocked) {
                _push(s, ids[i], uint8(depth), StepKind.Skipped, reason, 0);
            } else {
                budget = _simFire(s, ids[i], depth, budget, false);
            }
        }
        return budget;
    }

    function _simBreaker(Sim memory s, uint256 patchId, Commitment memory patch) private view {
        uint256 need = patch.amount - vault.escrowOf(patchId);
        uint256[] memory grants = engine.grantsPayingOf(patch.source);

        for (uint256 i; i < grants.length; ++i) {
            Commitment memory g = engine.getCommitment(grants[i]);
            if (g.status != Status.Open || block.timestamp >= g.expiry) continue;

            uint256 take = need < g.amount ? need : g.amount;
            need -= take;
            if (s.pauseCount < s.pauses.length) {
                s.pauses[s.pauseCount++] = SimPause(grants[i], patchId, take, true);
            }
            _push(s, grants[i], 0, StepKind.Paused, SkipReason.ConditionNotMet, uint96(take));
        }
    }

    function _simResume(Sim memory s, uint256 patchId, bytes32 upstream, uint256 depth, uint256 budget)
        private
        view
        returns (uint256)
    {
        uint256[] memory grants = engine.grantsPayingOf(upstream);
        for (uint256 i; i < grants.length; ++i) {
            uint256 idx = _findPause(s, grants[i], patchId);
            if (idx == type(uint256).max) continue;

            Commitment memory g = engine.getCommitment(grants[i]);
            uint256 remaining = g.amount - s.pauses[idx].lent;
            if (remaining == 0) {
                _push(s, grants[i], uint8(depth), StepKind.Drained, SkipReason.ConditionNotMet, 0);
                continue;
            }

            s.pauses[idx].active = false;
            g.status = Status.Open; // the engine re-opens the grant before trying to fire it
            _push(s, grants[i], uint8(depth), StepKind.Resumed, SkipReason.ConditionNotMet, uint96(remaining));

            bool caughtUp = g.trigger == TriggerKind.CommitmentExecuted
                && engine.getCommitment(uint256(g.source)).status == Status.Executed;
            if (caughtUp) {
                (bool blocked,) = _blocker(s, grants[i], g, depth + 1, budget);
                if (!blocked) budget = _simFire(s, grants[i], depth + 1, budget, false);
            }
        }
        return budget;
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// @dev Same rules and order as the engine's `_blocker`, plus pauses made in the simulation.
    function _blocker(Sim memory s, uint256 id, Commitment memory c, uint256 depth, uint256 budget)
        private
        view
        returns (bool blocked, SkipReason reason)
    {
        if (c.status == Status.Paused || _findActivePause(s, id)) return (true, SkipReason.Paused);
        if (block.timestamp >= c.expiry) return (true, SkipReason.Expired);
        if (depth > engine.MAX_CASCADE_DEPTH()) return (true, SkipReason.DepthLimit);
        if (budget == 0) return (true, SkipReason.BudgetExhausted);
    }

    /// @dev Would the commitment's plugin accept the hypothetical event?
    function _conditionMatches(uint256 id, Commitment memory c, EventKind kind, Severity severity)
        private
        view
        returns (bool)
    {
        if (!engine.conditionAllowed(c.condition)) return false;
        try IEventFilter(c.condition).matches(engine.configOf(id), kind, severity) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }

    /// @dev Escrow a commitment would hold in the simulation: its vault balance, plus what a
    ///      patch bounty borrowed, minus what a paused grant lent.
    function _escrow(Sim memory s, uint256 id) private view returns (uint256 amount) {
        amount = vault.escrowOf(id);
        for (uint256 i; i < s.pauseCount; ++i) {
            if (s.pauses[i].patchId == id) amount += s.pauses[i].lent;
            if (s.pauses[i].grantId == id) amount -= s.pauses[i].lent;
        }
    }

    function _findPause(Sim memory s, uint256 grantId, uint256 patchId) private pure returns (uint256) {
        for (uint256 i; i < s.pauseCount; ++i) {
            if (s.pauses[i].active && s.pauses[i].grantId == grantId && s.pauses[i].patchId == patchId) return i;
        }
        return type(uint256).max;
    }

    function _findActivePause(Sim memory s, uint256 grantId) private pure returns (bool) {
        for (uint256 i; i < s.pauseCount; ++i) {
            if (s.pauses[i].active && s.pauses[i].grantId == grantId) return true;
        }
        return false;
    }

    function _push(Sim memory s, uint256 id, uint256 depth, StepKind kind, SkipReason reason, uint96 amount)
        private
        pure
    {
        if (s.count == s.steps.length) {
            s.truncated = true;
            return;
        }
        s.steps[s.count++] = PreviewStep({id: id, depth: uint8(depth), kind: kind, reason: reason, amount: amount});
    }
}
