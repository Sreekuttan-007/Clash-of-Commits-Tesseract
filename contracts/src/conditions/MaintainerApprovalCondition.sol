// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CommitmentEngine} from "../CommitmentEngine.sol";
import {ICondition} from "../interfaces/ICondition.sol";
import {ProjectRegistry} from "../ProjectRegistry.sol";
import {Commitment, PollHint, Status} from "../Types.sol";

/// @title MaintainerApprovalCondition
/// @notice IF an authorised maintainer approved the fix of the current claimant.
/// @dev `approve` is the only way to record an approval. It checks the caller maintains the
///      commitment's approver project, rejects self-approval, and records the approval for
///      the claimant at that moment, so a rejected and resubmitted fix needs a fresh approval.
///      It then runs `engine.execute`, which re-checks this condition and releases escrow in
///      the same transaction. The plugin holds no funds and no allowances.
contract MaintainerApprovalCondition is ICondition {
    CommitmentEngine public immutable engine;
    ProjectRegistry public immutable registry;

    /// @notice The claimant whose fix was approved for each commitment.
    mapping(uint256 commitmentId => address claimant) public approvedClaimant;

    event ApprovalRecorded(uint256 indexed commitmentId, address indexed approver, address indexed claimant);

    error NotAwaitingApproval(uint256 commitmentId, Status status);
    error NotAuthorizedApprover(uint256 commitmentId, address caller);
    error SelfApproval(uint256 commitmentId);

    constructor(CommitmentEngine engine_, ProjectRegistry registry_) {
        engine = engine_;
        registry = registry_;
    }

    /// @notice Approves the submitted fix and releases the escrow to its claimant.
    function approve(uint256 commitmentId) external {
        Commitment memory c = engine.getCommitment(commitmentId);
        if (c.status != Status.Submitted) revert NotAwaitingApproval(commitmentId, c.status);
        if (!registry.isMaintainer(engine.approverProject(commitmentId), msg.sender)) {
            revert NotAuthorizedApprover(commitmentId, msg.sender);
        }
        if (msg.sender == c.beneficiary) revert SelfApproval(commitmentId);

        approvedClaimant[commitmentId] = c.beneficiary;
        emit ApprovalRecorded(commitmentId, msg.sender, c.beneficiary);
        engine.execute(commitmentId, "");
    }

    /// @inheritdoc ICondition
    function check(uint256 commitmentId, bytes calldata, bytes calldata)
        external
        view
        returns (bool ok, PollHint hint, uint64 retryAfter)
    {
        Commitment memory c = engine.getCommitment(commitmentId);
        bool approved = c.beneficiary != address(0) && approvedClaimant[commitmentId] == c.beneficiary;
        return (approved, approved ? PollHint.READY : PollHint.RETRY_LATER, 0);
    }

    /// @inheritdoc ICondition
    function validateConfig(bytes calldata config) external pure returns (bool) {
        return config.length == 0;
    }
}
