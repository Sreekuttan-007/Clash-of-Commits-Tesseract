// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ProjectRegistry} from "./ProjectRegistry.sol";
import {ActionKind, Commitment, ReleaseKind, SkipReason, Status, TriggerKind} from "./Types.sol";

/// @title CommitmentEngine
/// @notice Holds WHEN / IF / THEN commitments in escrow and executes them when their
///         trigger fires. A commitment can be triggered by an upstream release (delivered
///         by the EventAdapter) or by another commitment paying out, which lets one
///         upstream event ripple through several downstream projects in one transaction.
/// @dev Safety properties of the cascade ("Domino Engine"):
///      - No cycles: a cascade commitment may only subscribe to a commitment that already
///        exists, so every edge points from a lower id to a higher id.
///      - Bounded work: depth is capped at MAX_CASCADE_DEPTH and the number of commitments
///        fired per transaction at MAX_CASCADE_STEPS.
///      - Failure isolation: a commitment that cannot fire is skipped with an event, never
///        reverted, so one stale commitment cannot block the rest of the chain.
///      All payouts are credited to `pendingWithdrawals` and pulled with `withdraw`.
contract CommitmentEngine is AccessControl, ReentrancyGuard {
    /// @notice Role held by the EventAdapter, the only caller allowed to report upstream events.
    bytes32 public constant ADAPTER_ROLE = keccak256("ADAPTER_ROLE");

    /// @notice Deepest cascade level that may fire. A release fires depth 0 directly.
    uint256 public constant MAX_CASCADE_DEPTH = 4;
    /// @notice Most commitments fired by a single event or approval.
    uint256 public constant MAX_CASCADE_STEPS = 16;
    /// @notice Most commitments subscribed to one upstream project or one parent commitment.
    uint256 public constant MAX_SUBSCRIBERS = 8;

    ProjectRegistry public immutable registry;

    Commitment[] private _commitments;
    mapping(bytes32 upstreamId => uint256[] ids) private _releaseSubscribers;
    mapping(uint256 parentId => uint256[] ids) private _dependents;

    /// @notice ETH each account can withdraw (pull payments).
    mapping(address account => uint256 amount) public pendingWithdrawals;

    event CommitmentCreated(
        uint256 indexed id,
        bytes32 indexed projectId,
        address indexed funder,
        TriggerKind trigger,
        bytes32 source,
        ActionKind action,
        uint96 amount,
        uint64 expiry
    );
    event UpstreamEventHandled(bytes32 indexed eventId, bytes32 indexed upstreamId, ReleaseKind kind);
    event CommitmentTriggered(uint256 indexed id, uint256 depth);
    event CommitmentExecuted(uint256 indexed id, address indexed beneficiary, uint96 amount, uint256 depth);
    event CommitmentSkipped(uint256 indexed id, SkipReason reason);
    event FixSubmitted(uint256 indexed id, address indexed claimant, bytes32 prRef);
    event FixRejected(uint256 indexed id, address indexed claimant);
    event FixApproved(uint256 indexed id, address indexed maintainer, address indexed claimant);
    event CommitmentRefunded(uint256 indexed id, address indexed funder, uint96 amount);
    event Withdrawn(address indexed account, uint256 amount);

    error ZeroAddress();
    error NotMaintainer(bytes32 projectId, address caller);
    error NotADependency(bytes32 projectId, bytes32 upstreamId);
    error UnknownCommitment(uint256 id);
    error TooManySubscribers();
    error InvalidAmount();
    error InvalidExpiry();
    error InvalidBeneficiary();
    error InvalidPrRef();
    error InvalidStatus(uint256 id, Status status);
    error CommitmentExpired(uint256 id);
    error NotExpired(uint256 id);
    error NotFunder(uint256 id, address caller);
    error SelfApproval(uint256 id);
    error NothingToWithdraw();
    error TransferFailed();

    constructor(ProjectRegistry registry_, address admin) {
        if (address(registry_) == address(0) || admin == address(0)) revert ZeroAddress();
        registry = registry_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    modifier onlyMaintainer(bytes32 projectId) {
        _requireMaintainer(projectId);
        _;
    }

    // ------------------------------------------------------------------
    // Creating commitments
    // ------------------------------------------------------------------

    /// @notice WHEN `upstreamId` publishes a release of at least `minKind`, THEN run `action`.
    /// @dev Caller must maintain `projectId`, and `projectId` must depend on `upstreamId`.
    ///      The ETH sent is the escrowed amount.
    /// @param beneficiary Grant recipient; must be zero for a Bounty.
    /// @param expiry Timestamp after which the commitment can no longer fire and can be refunded.
    function createReleaseCommitment(
        bytes32 projectId,
        bytes32 upstreamId,
        ReleaseKind minKind,
        ActionKind action,
        address beneficiary,
        uint64 expiry
    ) external payable onlyMaintainer(projectId) returns (uint256 id) {
        if (!registry.dependsOn(projectId, upstreamId)) revert NotADependency(projectId, upstreamId);
        uint256[] storage subscribers = _releaseSubscribers[upstreamId];
        if (subscribers.length >= MAX_SUBSCRIBERS) revert TooManySubscribers();

        id = _store(projectId, TriggerKind.UpstreamRelease, upstreamId, minKind, action, beneficiary, expiry);
        subscribers.push(id);
    }

    /// @notice WHEN commitment `parentId` executes, THEN run `action`.
    /// @dev `parentId` must already exist, which keeps the cascade graph acyclic.
    function createCascadeCommitment(
        bytes32 projectId,
        uint256 parentId,
        ActionKind action,
        address beneficiary,
        uint64 expiry
    ) external payable onlyMaintainer(projectId) returns (uint256 id) {
        if (parentId >= _commitments.length) revert UnknownCommitment(parentId);
        uint256[] storage dependents = _dependents[parentId];
        if (dependents.length >= MAX_SUBSCRIBERS) revert TooManySubscribers();

        id = _store(
            projectId, TriggerKind.CommitmentExecuted, bytes32(parentId), ReleaseKind.Patch, action, beneficiary, expiry
        );
        dependents.push(id);
    }

    // ------------------------------------------------------------------
    // Upstream events (called by the EventAdapter)
    // ------------------------------------------------------------------

    /// @notice Fires every open commitment subscribed to `upstreamId` whose threshold `kind` meets.
    function handleUpstreamEvent(bytes32 upstreamId, ReleaseKind kind, bytes32 eventId)
        external
        onlyRole(ADAPTER_ROLE)
    {
        emit UpstreamEventHandled(eventId, upstreamId, kind);

        uint256[] storage subscribers = _releaseSubscribers[upstreamId];
        uint256 budget = MAX_CASCADE_STEPS;
        uint256 count = subscribers.length;

        for (uint256 i; i < count; ++i) {
            uint256 id = subscribers[i];
            Commitment storage c = _commitments[id];
            if (c.status != Status.Open) continue;

            if (kind < c.minKind) {
                emit CommitmentSkipped(id, SkipReason.BelowThreshold);
            } else if (_isExpired(c)) {
                emit CommitmentSkipped(id, SkipReason.Expired);
            } else if (budget == 0) {
                emit CommitmentSkipped(id, SkipReason.BudgetExhausted);
            } else {
                budget = _fire(id, 0, budget);
            }
        }
    }

    // ------------------------------------------------------------------
    // Bounty workflow
    // ------------------------------------------------------------------

    /// @notice Claims a triggered bounty by pointing at the fix.
    /// @param prRef keccak256 of the pull request URL.
    function submitFix(uint256 id, bytes32 prRef) external {
        Commitment storage c = _get(id);
        if (c.status != Status.Triggered) revert InvalidStatus(id, c.status);
        if (_isExpired(c)) revert CommitmentExpired(id);
        if (prRef == bytes32(0)) revert InvalidPrRef();

        c.status = Status.Submitted;
        c.beneficiary = msg.sender;
        c.prRef = prRef;
        emit FixSubmitted(id, msg.sender, prRef);
    }

    /// @notice Maintainer turns down a submitted fix and reopens the bounty.
    function rejectFix(uint256 id) external {
        Commitment storage c = _get(id);
        _requireMaintainer(c.projectId);
        if (c.status != Status.Submitted) revert InvalidStatus(id, c.status);

        emit FixRejected(id, c.beneficiary);
        c.status = Status.Triggered;
        c.beneficiary = address(0);
        c.prRef = bytes32(0);
    }

    /// @notice Maintainer accepts a submitted fix: the bounty pays out and dependent
    ///         commitments cascade.
    function approveFix(uint256 id) external {
        Commitment storage c = _get(id);
        _requireMaintainer(c.projectId);
        if (c.status != Status.Submitted) revert InvalidStatus(id, c.status);
        if (_isExpired(c)) revert CommitmentExpired(id);
        if (c.beneficiary == msg.sender) revert SelfApproval(id);

        emit FixApproved(id, msg.sender, c.beneficiary);
        _execute(id, 0, MAX_CASCADE_STEPS);
    }

    // ------------------------------------------------------------------
    // Money out
    // ------------------------------------------------------------------

    /// @notice Returns escrow to the funder once a commitment has expired without paying out.
    function refund(uint256 id) external {
        Commitment storage c = _get(id);
        if (msg.sender != c.funder) revert NotFunder(id, msg.sender);
        if (!_isExpired(c)) revert NotExpired(id);
        if (c.status == Status.Executed || c.status == Status.Refunded) revert InvalidStatus(id, c.status);

        c.status = Status.Refunded;
        pendingWithdrawals[c.funder] += c.amount;
        emit CommitmentRefunded(id, c.funder, c.amount);
    }

    /// @notice Sends the caller everything credited to them.
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        pendingWithdrawals[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);

        (bool ok,) = msg.sender.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    function commitmentCount() external view returns (uint256) {
        return _commitments.length;
    }

    function getCommitment(uint256 id) external view returns (Commitment memory) {
        return _get(id);
    }

    function releaseSubscribersOf(bytes32 upstreamId) external view returns (uint256[] memory) {
        return _releaseSubscribers[upstreamId];
    }

    function dependentsOf(uint256 parentId) external view returns (uint256[] memory) {
        return _dependents[parentId];
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _store(
        bytes32 projectId,
        TriggerKind trigger,
        bytes32 source,
        ReleaseKind minKind,
        ActionKind action,
        address beneficiary,
        uint64 expiry
    ) private returns (uint256 id) {
        if (msg.value == 0 || msg.value > type(uint96).max) revert InvalidAmount();
        if (expiry <= block.timestamp) revert InvalidExpiry();
        bool needsBeneficiary = action == ActionKind.Grant;
        if (needsBeneficiary != (beneficiary != address(0))) revert InvalidBeneficiary();

        id = _commitments.length;
        _commitments.push(
            Commitment({
                funder: msg.sender,
                expiry: expiry,
                trigger: trigger,
                action: action,
                minKind: minKind,
                status: Status.Open,
                beneficiary: beneficiary,
                amount: uint96(msg.value),
                projectId: projectId,
                source: source,
                prRef: bytes32(0)
            })
        );
        emit CommitmentCreated(id, projectId, msg.sender, trigger, source, action, uint96(msg.value), expiry);
    }

    /// @dev Fires one commitment: a Bounty opens for claims, a Grant pays and cascades.
    function _fire(uint256 id, uint256 depth, uint256 budget) private returns (uint256) {
        --budget;
        Commitment storage c = _commitments[id];
        if (c.action == ActionKind.Bounty) {
            c.status = Status.Triggered;
            emit CommitmentTriggered(id, depth);
            return budget;
        }
        return _execute(id, depth, budget);
    }

    /// @dev Credits the beneficiary, then lets dependents react.
    function _execute(uint256 id, uint256 depth, uint256 budget) private returns (uint256) {
        Commitment storage c = _commitments[id];
        c.status = Status.Executed;
        pendingWithdrawals[c.beneficiary] += c.amount;
        emit CommitmentExecuted(id, c.beneficiary, c.amount, depth);
        return _cascade(id, depth + 1, budget);
    }

    /// @dev Fires the open dependents of `parentId` at `depth`, within the remaining budget.
    function _cascade(uint256 parentId, uint256 depth, uint256 budget) private returns (uint256) {
        uint256[] storage dependents = _dependents[parentId];
        uint256 count = dependents.length;

        for (uint256 i; i < count; ++i) {
            uint256 id = dependents[i];
            Commitment storage c = _commitments[id];
            if (c.status != Status.Open) continue;

            if (depth > MAX_CASCADE_DEPTH) {
                emit CommitmentSkipped(id, SkipReason.DepthLimit);
            } else if (_isExpired(c)) {
                emit CommitmentSkipped(id, SkipReason.Expired);
            } else if (budget == 0) {
                emit CommitmentSkipped(id, SkipReason.BudgetExhausted);
            } else {
                budget = _fire(id, depth, budget);
            }
        }
        return budget;
    }

    function _get(uint256 id) private view returns (Commitment storage) {
        if (id >= _commitments.length) revert UnknownCommitment(id);
        return _commitments[id];
    }

    function _isExpired(Commitment storage c) private view returns (bool) {
        return block.timestamp >= c.expiry;
    }

    function _requireMaintainer(bytes32 projectId) private view {
        if (registry.maintainerOf(projectId) != msg.sender) revert NotMaintainer(projectId, msg.sender);
    }
}
