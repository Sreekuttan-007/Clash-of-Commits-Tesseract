// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ActionTrampoline} from "./ActionTrampoline.sol";
import {EscrowVault} from "./EscrowVault.sol";
import {ICondition} from "./interfaces/ICondition.sol";
import {IEventSource} from "./interfaces/IEventSource.sol";
import {IGrantHook} from "./interfaces/IGrantHook.sol";
import {IdSet} from "./libraries/IdSet.sol";
import {ProjectRegistry} from "./ProjectRegistry.sol";
import {
    ActionKind,
    Commitment,
    CreateParams,
    EventKind,
    PollHint,
    SkipReason,
    Status,
    StoredEvent,
    TriggerKind
} from "./Types.sol";

/// @title CommitmentEngine
/// @notice Stores WHEN / IF / THEN commitments and executes them. Observation, condition
///         checks and action dispatch are separate: off-chain code only observes and submits;
///         every condition is re-checked here at execution time by an allow-listed plugin.
/// @dev Money never touches this contract: escrow lives in the EscrowVault and recipients
///      withdraw from it (pull payments). State changes happen before any external call and
///      every entry point that can move value is `nonReentrant`.
///      Cascades touch several commitments in one call, so a later commitment's state is
///      written after an earlier one's call into the vault. That is safe: the vault and the
///      trampoline are fixed at deployment, only this engine can move vault funds, and the
///      `nonReentrant` entry points block any re-entry. Slither's reentrancy-no-eth findings
///      on those paths are suppressed inline for that reason.
///
///      Domino Engine safety:
///      - No cycles: a cascade commitment may only follow a commitment that already exists,
///        so every edge points from a lower id to a higher id.
///      - Bounded work: depth is capped at MAX_CASCADE_DEPTH and the commitments fired per
///        transaction at MAX_CASCADE_STEPS.
///      - Failure isolation: a commitment that cannot fire is skipped with an event, never
///        reverted, so one stale commitment cannot block the rest of the chain.
///      - No slot squatting: a subscription only takes one of the MAX_SUBSCRIBERS slots of its
///        source once the parent's owner (or the upstream maintainer) approves it, and the
///        slot is freed when the commitment fires, is refunded or is cancelled.
contract CommitmentEngine is AccessControl, ReentrancyGuard {
    using IdSet for IdSet.Set;

    /// @notice Deepest cascade level that may fire. An event fires depth 0 directly.
    uint256 public constant MAX_CASCADE_DEPTH = 4;
    /// @notice Most commitments fired by one event, approval or execution.
    uint256 public constant MAX_CASCADE_STEPS = 16;
    /// @notice Most active subscribers per source (an upstream project or a parent commitment)
    ///         and most grants the circuit breaker tracks per funded project.
    uint256 public constant MAX_SUBSCRIBERS = 8;
    /// @notice Gas given to a grant hook.
    uint256 public constant HOOK_GAS_LIMIT = 100_000;

    ProjectRegistry public immutable registry;
    EscrowVault public immutable vault;
    ActionTrampoline public immutable trampoline;
    /// @notice The only contract allowed to call `notify`.
    IEventSource public immutable eventSource;

    /// @notice Plugin that decides whether a submitted fix may be paid.
    ICondition public approvalCondition;
    mapping(address plugin => bool allowed) public conditionAllowed;

    /// @dev Remembers how much a grant lent to a patch bounty, so it can be returned.
    struct Pause {
        uint160 patchId;
        uint96 redirected;
    }

    Commitment[] private _commitments;
    mapping(uint256 id => bytes config) private _configs;
    mapping(uint256 id => address hook) private _hooks;
    mapping(uint256 id => Pause) private _pauses;
    /// @dev Keyed by upstream project id (event triggers) or `bytes32(parentId)` (cascades).
    ///      Project ids are keccak256 digests, so they cannot collide with small commitment ids.
    mapping(bytes32 source => IdSet.Set) private _subscribers;
    /// @dev Grants that fund a project, which the circuit breaker may pause.
    mapping(bytes32 payee => IdSet.Set) private _grantsPaying;

    event CommitmentCreated(
        uint256 indexed id,
        bytes32 indexed projectId,
        address indexed funder,
        TriggerKind trigger,
        bytes32 source,
        ActionKind action,
        uint96 amount,
        uint40 expiry,
        Status status
    );
    event SubscriberApproved(uint256 indexed id, address indexed approver);
    event UpstreamEventHandled(bytes32 indexed eventId, bytes32 indexed upstreamId, EventKind kind, uint8 severity);
    event CommitmentTriggered(uint256 indexed id, uint256 depth);
    event CommitmentExecuted(uint256 indexed id, address indexed recipient, uint256 amount, uint256 depth);
    event CommitmentSkipped(uint256 indexed id, SkipReason reason);
    event FixSubmitted(uint256 indexed id, address indexed claimant, bytes32 prRef);
    event FixRejected(uint256 indexed id, address indexed rejecter, address indexed claimant);
    event CommitmentPaused(uint256 indexed id, uint256 indexed patchId, uint256 redirected);
    event CommitmentResumed(uint256 indexed id, uint256 indexed patchId);
    event CommitmentDrained(uint256 indexed id, uint256 indexed patchId);
    event CommitmentRefunded(uint256 indexed id, address indexed funder, uint256 amount);
    event CommitmentCancelled(uint256 indexed id, address indexed funder, uint256 amount);
    event HookCalled(uint256 indexed id, address indexed hook, bool ok);
    event ConditionAllowlistUpdated(address indexed plugin, bool allowed);
    event ApprovalConditionSet(address indexed plugin);

    error ZeroAddress();
    error NotMaintainer(bytes32 projectId, address caller);
    error NotEventSource(address caller);
    error NotADependency(bytes32 projectId, bytes32 upstreamId);
    error UnknownCommitment(uint256 id);
    error ParentFinalised(uint256 parentId);
    error ConditionNotAllowed(address plugin);
    error InvalidConfig();
    error InvalidAction();
    error InvalidAmount();
    error InvalidExpiry();
    error InvalidPrRef();
    error InvalidStatus(uint256 id, Status status);
    error TooManySubscribers(bytes32 source);
    error NotGatekeeper(uint256 id, address caller);
    error NotExecutable(uint256 id, PollHint hint);
    error CommitmentExpired(uint256 id);
    error NotExpired(uint256 id);
    error NotFunder(uint256 id, address caller);

    constructor(
        ProjectRegistry registry_,
        EscrowVault vault_,
        ActionTrampoline trampoline_,
        IEventSource eventSource_,
        address admin
    ) {
        if (
            address(registry_) == address(0) || address(vault_) == address(0) || address(trampoline_) == address(0)
                || address(eventSource_) == address(0) || admin == address(0)
        ) revert ZeroAddress();
        registry = registry_;
        vault = vault_;
        trampoline = trampoline_;
        eventSource = eventSource_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ------------------------------------------------------------------
    // Administration
    // ------------------------------------------------------------------

    /// @notice Adds or removes a condition plugin. Removing one makes its commitments
    ///         unexecutable (they can still be refunded after expiry).
    function setConditionAllowed(address plugin, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (plugin == address(0)) revert ZeroAddress();
        conditionAllowed[plugin] = allowed;
        emit ConditionAllowlistUpdated(plugin, allowed);
    }

    /// @notice Chooses the plugin that gates payout of submitted fixes. It must be allow-listed.
    function setApprovalCondition(ICondition plugin) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _requireAllowed(address(plugin));
        approvalCondition = plugin;
        emit ApprovalConditionSet(address(plugin));
    }

    // ------------------------------------------------------------------
    // Creating and approving commitments
    // ------------------------------------------------------------------

    /// @notice Creates a commitment and escrows `msg.value` for it.
    /// @dev The caller must maintain `p.projectId`. If the caller is also the gatekeeper of
    ///      the source (the upstream maintainer, or the parent commitment's owner) the
    ///      subscription is active at once; otherwise it waits in `PendingApproval`.
    ///      For a PatchBounty `msg.value` may be less than the reward target; the circuit
    ///      breaker tops it up from paused grants.
    function createCommitment(CreateParams calldata p) external payable nonReentrant returns (uint256 id) {
        if (!registry.isMaintainer(p.projectId, msg.sender)) revert NotMaintainer(p.projectId, msg.sender);
        if (p.expiry <= block.timestamp) revert InvalidExpiry();
        if (msg.value > type(uint96).max) revert InvalidAmount();

        id = _commitments.length;
        bool approved = _checkTrigger(p, id);
        uint96 amount = _checkAction(p);

        _commitments.push(
            Commitment({
                funder: msg.sender,
                expiry: p.expiry,
                createdAt: uint40(block.timestamp),
                status: approved ? Status.Open : Status.PendingApproval,
                action: p.action,
                beneficiary: p.beneficiary,
                amount: amount,
                projectId: p.projectId,
                source: p.source,
                payee: p.payee,
                condition: p.condition,
                trigger: p.trigger
            })
        );
        if (p.config.length != 0) _configs[id] = p.config;
        if (p.hook != address(0)) _hooks[id] = p.hook;
        if (approved) _subscribe(id, p.source, p.payee, p.action);

        emit CommitmentCreated(
            id, p.projectId, msg.sender, p.trigger, p.source, p.action, amount, p.expiry, _commitments[id].status
        );
        if (msg.value != 0) vault.deposit{value: msg.value}(id);
    }

    /// @notice Activates a pending subscription. Only the gatekeeper may call: the upstream
    ///         project's maintainers for event triggers, the parent commitment's project
    ///         maintainers for cascades. This is what stops strangers filling the slots.
    function approveSubscriber(uint256 id) external {
        Commitment storage c = _get(id);
        if (c.status != Status.PendingApproval) revert InvalidStatus(id, c.status);
        if (block.timestamp >= c.expiry) revert CommitmentExpired(id);
        if (!registry.isMaintainer(_gatekeeperProject(c), msg.sender)) revert NotGatekeeper(id, msg.sender);

        c.status = Status.Open;
        _subscribe(id, c.source, c.payee, c.action);
        emit SubscriberApproved(id, msg.sender);
    }

    // ------------------------------------------------------------------
    // Triggers
    // ------------------------------------------------------------------

    /// @notice Called by the EventAdapter right after it accepts a signed event. Fires every
    ///         subscribed commitment of the affected upstream whose condition holds.
    function notify(bytes32 eventId) external nonReentrant {
        if (msg.sender != address(eventSource)) revert NotEventSource(msg.sender);

        StoredEvent memory ev = eventSource.getEvent(eventId);
        bytes32 upstream = registry.projectByRepo(ev.repoId);
        emit UpstreamEventHandled(eventId, upstream, ev.kind, uint8(ev.severity));

        uint256[] memory ids = _subscribers[upstream].values();
        bytes memory witness = abi.encode(eventId);
        uint256 budget = MAX_CASCADE_STEPS;

        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            (bool blocked, SkipReason reason) = _blocker(_commitments[id], 0, budget);
            if (blocked) {
                emit CommitmentSkipped(id, reason);
                continue;
            }
            (bool ok,,) = _evaluate(id, witness);
            if (!ok) {
                emit CommitmentSkipped(id, SkipReason.ConditionNotMet);
                continue;
            }
            budget = _fireFromEvent(id, budget, ev.kind == EventKind.Advisory);
        }
    }

    /// @notice Runs a commitment whose conditions now hold. Permissionless: the conditions
    ///         are enforced on-chain, so it does not matter who calls.
    /// @param runtimeData Fresh witness for the plugin, for example `abi.encode(eventId)`.
    ///        Not needed for cascades.
    function execute(uint256 id, bytes calldata runtimeData) external nonReentrant {
        (bool ok, PollHint hint,) = _evaluate(id, runtimeData);
        if (!ok) revert NotExecutable(id, hint);

        Commitment storage c = _commitments[id];
        if (c.status == Status.Submitted) {
            _execute(id, 0, MAX_CASCADE_STEPS);
        } else if (c.trigger == TriggerKind.CommitmentExecuted) {
            _fire(id, 0, MAX_CASCADE_STEPS);
        } else {
            StoredEvent memory ev = eventSource.getEvent(abi.decode(runtimeData, (bytes32)));
            _fireFromEvent(id, MAX_CASCADE_STEPS, ev.kind == EventKind.Advisory);
        }
    }

    /// @notice For keepers: can `execute(id, runtimeData)` succeed right now?
    /// @return ok True when it can.
    /// @return hint READY, RETRY_LATER or NEVER.
    /// @return retryAfter Earliest unix time worth polling again; zero when unknown.
    function canExecute(uint256 id, bytes calldata runtimeData)
        external
        view
        returns (bool ok, PollHint hint, uint64 retryAfter)
    {
        return _evaluate(id, runtimeData);
    }

    // ------------------------------------------------------------------
    // Bounty workflow
    // ------------------------------------------------------------------

    /// @notice Claims a triggered bounty by pointing at the fix.
    /// @param prRef keccak256 of the pull request URL.
    function submitFix(uint256 id, bytes32 prRef) external {
        Commitment storage c = _get(id);
        if (c.status != Status.Triggered) revert InvalidStatus(id, c.status);
        if (block.timestamp >= c.expiry) revert CommitmentExpired(id);
        if (prRef == bytes32(0)) revert InvalidPrRef();

        c.status = Status.Submitted;
        c.beneficiary = msg.sender;
        emit FixSubmitted(id, msg.sender, prRef);
    }

    /// @notice An authorised maintainer turns down a submitted fix and reopens the bounty.
    function rejectFix(uint256 id) external {
        Commitment storage c = _get(id);
        if (c.status != Status.Submitted) revert InvalidStatus(id, c.status);
        bytes32 approver = approverProject(id);
        if (!registry.isMaintainer(approver, msg.sender)) revert NotMaintainer(approver, msg.sender);

        address claimant = c.beneficiary;
        c.status = Status.Triggered;
        c.beneficiary = address(0);
        emit FixRejected(id, msg.sender, claimant);
    }

    // ------------------------------------------------------------------
    // Money back
    // ------------------------------------------------------------------

    /// @notice Withdraws a commitment that has not fired yet. Only the funder, and only
    ///         before it triggers; this frees the subscription slot.
    function cancel(uint256 id) external nonReentrant {
        Commitment storage c = _get(id);
        if (msg.sender != c.funder) revert NotFunder(id, msg.sender);
        if (c.status != Status.PendingApproval && c.status != Status.Open) revert InvalidStatus(id, c.status);

        c.status = Status.Refunded;
        _unsubscribe(id, c);
        uint256 amount = _creditFunder(id, c.funder);
        emit CommitmentCancelled(id, c.funder, amount);
    }

    /// @notice Returns escrow to the funder once a commitment has expired without paying out.
    // slither-disable-next-line reentrancy-no-eth
    function refund(uint256 id) external nonReentrant {
        Commitment storage c = _get(id);
        if (msg.sender != c.funder) revert NotFunder(id, msg.sender);
        if (block.timestamp < c.expiry) revert NotExpired(id);
        Status status = c.status;
        if (status >= Status.Executed) revert InvalidStatus(id, status);

        c.status = Status.Refunded;
        _unsubscribe(id, c);
        if (status == Status.Paused) _restoreRedirect(id, c);
        if (c.action == ActionKind.PatchBounty) _unwindPatch(id, c.source);
        uint256 amount = _creditFunder(id, c.funder);
        emit CommitmentRefunded(id, c.funder, amount);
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

    function configOf(uint256 id) external view returns (bytes memory) {
        return _configs[id];
    }

    function hookOf(uint256 id) external view returns (address) {
        return _hooks[id];
    }

    function pauseOf(uint256 id) external view returns (Pause memory) {
        return _pauses[id];
    }

    /// @notice Active subscribers of an upstream project or of `bytes32(parentId)`.
    function subscribersOf(bytes32 source) external view returns (uint256[] memory) {
        return _subscribers[source].values();
    }

    /// @notice Grants funding `payee` that the circuit breaker can pause.
    function grantsPayingOf(bytes32 payee) external view returns (uint256[] memory) {
        return _grantsPaying[payee].values();
    }

    /// @notice The project whose maintainers approve a fix: the owner for a migration bounty,
    ///         the patched upstream for a patch bounty.
    function approverProject(uint256 id) public view returns (bytes32) {
        Commitment storage c = _get(id);
        return c.action == ActionKind.PatchBounty ? c.source : c.projectId;
    }

    // ------------------------------------------------------------------
    // Validation
    // ------------------------------------------------------------------

    /// @dev Validates the WHEN/IF part. Returns whether the caller already holds the
    ///      gatekeeper role for the source, so the subscription needs no approval.
    function _checkTrigger(CreateParams calldata p, uint256 id) private view returns (bool approved) {
        if (p.trigger == TriggerKind.UpstreamEvent) {
            if (!registry.dependsOn(p.projectId, p.source)) revert NotADependency(p.projectId, p.source);
            _requireAllowed(p.condition);
            if (!ICondition(p.condition).validateConfig(p.config)) revert InvalidConfig();
            return registry.isMaintainer(p.source, msg.sender);
        }

        if (p.condition != address(0) || p.config.length != 0) revert InvalidConfig();
        uint256 parentId = uint256(p.source);
        if (parentId >= id) revert UnknownCommitment(parentId);
        Commitment storage parent = _commitments[parentId];
        if (parent.status >= Status.Executed) revert ParentFinalised(parentId);
        return registry.isMaintainer(parent.projectId, msg.sender);
    }

    /// @dev Validates the THEN part and returns the commitment's payout amount.
    function _checkAction(CreateParams calldata p) private view returns (uint96) {
        if (p.action == ActionKind.Bounty) {
            if (p.payee != 0 || p.beneficiary != address(0) || p.hook != address(0) || p.reward != 0) {
                revert InvalidAction();
            }
            if (msg.value == 0) revert InvalidAmount();
            return uint96(msg.value);
        }

        if (p.action == ActionKind.Grant) {
            if (p.reward != 0 || p.payee == 0 || !registry.isMaintainer(p.payee, p.beneficiary)) {
                revert InvalidAction();
            }
            if (msg.value == 0) revert InvalidAmount();
            return uint96(msg.value);
        }

        // PatchBounty: only an event (an advisory) can trigger it, and it names no payee.
        if (
            p.trigger != TriggerKind.UpstreamEvent || p.payee != 0 || p.beneficiary != address(0)
                || p.hook != address(0)
        ) revert InvalidAction();
        if (p.reward == 0 || msg.value > p.reward) revert InvalidAmount();
        return p.reward;
    }

    // ------------------------------------------------------------------
    // Evaluation
    // ------------------------------------------------------------------

    /// @dev The one place that decides whether a commitment may run, shared by `execute`,
    ///      `canExecute` and the event fan-out so they can never disagree.
    function _evaluate(uint256 id, bytes memory runtimeData)
        private
        view
        returns (bool ok, PollHint hint, uint64 retryAfter)
    {
        if (id >= _commitments.length) return (false, PollHint.NEVER, 0);
        Commitment storage c = _commitments[id];
        Status status = c.status;

        if (status >= Status.Executed || block.timestamp >= c.expiry) return (false, PollHint.NEVER, 0);

        if (status == Status.Open) {
            if (c.trigger == TriggerKind.CommitmentExecuted) return _evaluateCascade(c);
            return _callPlugin(c.condition, id, _configs[id], runtimeData);
        }
        if (status == Status.Submitted) return _callPlugin(address(approvalCondition), id, "", runtimeData);

        // PendingApproval, Triggered (awaiting a claim) or Paused: may change later.
        return (false, PollHint.RETRY_LATER, 0);
    }

    function _evaluateCascade(Commitment storage c) private view returns (bool, PollHint, uint64) {
        Status parent = _commitments[uint256(c.source)].status;
        if (parent == Status.Executed) return (true, PollHint.READY, 0);
        if (parent == Status.Refunded || parent == Status.Drained) return (false, PollHint.NEVER, 0);
        return (false, PollHint.RETRY_LATER, 0);
    }

    /// @dev Calls an allow-listed plugin. A reverting or de-listed plugin counts as "not met"
    ///      so one bad plugin cannot block an event fan-out.
    function _callPlugin(address plugin, uint256 id, bytes memory config, bytes memory runtimeData)
        private
        view
        returns (bool, PollHint, uint64)
    {
        if (!conditionAllowed[plugin]) return (false, PollHint.NEVER, 0);
        try ICondition(plugin).check(id, config, runtimeData) returns (bool ok, PollHint hint, uint64 retryAfter) {
            return (ok, hint, retryAfter);
        } catch {
            return (false, PollHint.RETRY_LATER, 0);
        }
    }

    /// @dev Why a commitment reached at `depth` must not fire now. Shared with the preview
    ///      contract's rules so both agree.
    function _blocker(Commitment storage c, uint256 depth, uint256 budget)
        private
        view
        returns (bool blocked, SkipReason reason)
    {
        if (c.status == Status.Paused) return (true, SkipReason.Paused);
        if (block.timestamp >= c.expiry) return (true, SkipReason.Expired);
        if (depth > MAX_CASCADE_DEPTH) return (true, SkipReason.DepthLimit);
        if (budget == 0) return (true, SkipReason.BudgetExhausted);
    }

    // ------------------------------------------------------------------
    // Firing
    // ------------------------------------------------------------------

    /// @dev Fires `id` because of an upstream event; an advisory that triggers a patch
    ///      bounty also engages the circuit breaker.
    // slither-disable-next-line reentrancy-no-eth
    function _fireFromEvent(uint256 id, uint256 budget, bool advisory) private returns (uint256) {
        budget = _fire(id, 0, budget);
        if (advisory && _commitments[id].action == ActionKind.PatchBounty) _engageBreaker(id);
        return budget;
    }

    /// @dev Fires one commitment: a grant pays and cascades, a bounty opens for claims.
    function _fire(uint256 id, uint256 depth, uint256 budget) private returns (uint256) {
        --budget;
        Commitment storage c = _commitments[id];
        if (c.action == ActionKind.Grant) return _execute(id, depth, budget);

        c.status = Status.Triggered;
        _unsubscribe(id, c);
        emit CommitmentTriggered(id, depth);
        return budget;
    }

    /// @dev Credits the recipient, then lets dependents react. All state is final before the
    ///      optional hook runs.
    // slither-disable-next-line reentrancy-no-eth
    function _execute(uint256 id, uint256 depth, uint256 budget) private returns (uint256) {
        Commitment storage c = _commitments[id];
        c.status = Status.Executed;
        _unsubscribe(id, c);

        address recipient = c.beneficiary;
        uint256 amount = vault.escrowOf(id);
        vault.credit(id, recipient, amount);
        emit CommitmentExecuted(id, recipient, amount, depth);

        address hook = _hooks[id];
        if (hook != address(0)) _callHook(id, hook, recipient, amount);

        if (c.action == ActionKind.PatchBounty) budget = _resume(id, c.source, depth, budget);
        return _cascade(id, depth + 1, budget);
    }

    /// @dev Fires the subscribers of executed commitment `parentId` at `depth`.
    function _cascade(uint256 parentId, uint256 depth, uint256 budget) private returns (uint256) {
        uint256[] memory ids = _subscribers[bytes32(parentId)].values();
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            (bool blocked, SkipReason reason) = _blocker(_commitments[id], depth, budget);
            if (blocked) {
                emit CommitmentSkipped(id, reason);
                continue;
            }
            budget = _fire(id, depth, budget);
        }
        return budget;
    }

    function _callHook(uint256 id, address hook, address recipient, uint256 amount) private {
        bytes memory data = abi.encodeCall(IGrantHook.onGrantPaid, (id, recipient, amount));
        // The returned bytes are capped by the trampoline and deliberately ignored.
        // forge-lint: disable-next-line(unused-return)
        // slither-disable-next-line unused-return
        (bool ok,) = trampoline.forward(hook, HOOK_GAS_LIMIT, data);
        emit HookCalled(id, hook, ok);
    }

    // ------------------------------------------------------------------
    // CVE circuit breaker
    // ------------------------------------------------------------------

    /// @dev A security advisory triggered patch bounty `patchId`. Pause every open grant that
    ///      funds the affected upstream and lend their escrow to the patch bounty until it
    ///      reaches its reward target.
    function _engageBreaker(uint256 patchId) private {
        Commitment storage patch = _commitments[patchId];
        uint256 need = patch.amount - vault.escrowOf(patchId);
        uint256[] memory grants = _grantsPaying[patch.source].values();
        uint256[] memory takes = new uint256[](grants.length);

        // Effects first: pause every eligible grant and record what it lends.
        for (uint256 i; i < grants.length; ++i) {
            uint256 id = grants[i];
            Commitment storage g = _commitments[id];
            if (g.status != Status.Open || block.timestamp >= g.expiry) continue;

            uint256 take = need < g.amount ? need : g.amount;
            need -= take;
            g.status = Status.Paused;
            g.amount -= uint96(take);
            _pauses[id] = Pause({patchId: uint160(patchId), redirected: uint96(take)});
            takes[i] = take;
            emit CommitmentPaused(id, patchId, take);
        }

        // Interactions last: move the lent escrow inside the vault.
        for (uint256 i; i < grants.length; ++i) {
            if (takes[i] != 0) vault.redirect(grants[i], patchId, takes[i]);
        }
    }

    /// @dev The patch was approved and paid out: paused grants resume with what is left of
    ///      their escrow. A resumed cascade grant whose parent already ran fires right away.
    // slither-disable-next-line reentrancy-no-eth
    function _resume(uint256 patchId, bytes32 upstream, uint256 depth, uint256 budget) private returns (uint256) {
        uint256[] memory grants = _grantsPaying[upstream].values();
        for (uint256 i; i < grants.length; ++i) {
            uint256 id = grants[i];
            Commitment storage g = _commitments[id];
            if (g.status != Status.Paused || _pauses[id].patchId != patchId) continue;

            delete _pauses[id];
            if (g.amount == 0) {
                g.status = Status.Drained;
                _unsubscribe(id, g);
                emit CommitmentDrained(id, patchId);
                continue;
            }

            g.status = Status.Open;
            emit CommitmentResumed(id, patchId);
            if (_caughtUp(g)) {
                (bool blocked,) = _blocker(g, depth + 1, budget);
                if (!blocked) budget = _fire(id, depth + 1, budget);
            }
        }
        return budget;
    }

    /// @dev True for a cascade commitment whose parent already executed while it was paused.
    function _caughtUp(Commitment storage c) private view returns (bool) {
        return c.trigger == TriggerKind.CommitmentExecuted && _commitments[uint256(c.source)].status == Status.Executed;
    }

    /// @dev A paused grant is being refunded: take back what it lent to the patch bounty.
    function _restoreRedirect(uint256 id, Commitment storage g) private {
        Pause memory pause = _pauses[id];
        delete _pauses[id];
        if (pause.redirected != 0) {
            g.amount += pause.redirected;
            vault.redirect(pause.patchId, id, pause.redirected);
        }
    }

    /// @dev The patch bounty expired unpaid: give every paused grant its escrow back and
    ///      re-arm it, so the funder only refunds their own money.
    // slither-disable-next-line reentrancy-no-eth
    function _unwindPatch(uint256 patchId, bytes32 upstream) private {
        uint256[] memory grants = _grantsPaying[upstream].values();
        for (uint256 i; i < grants.length; ++i) {
            uint256 id = grants[i];
            Commitment storage g = _commitments[id];
            if (g.status != Status.Paused || _pauses[id].patchId != patchId) continue;

            g.status = Status.Open;
            emit CommitmentResumed(id, patchId);
            _restoreRedirect(id, g);
        }
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _subscribe(uint256 id, bytes32 source, bytes32 payee, ActionKind action) private {
        IdSet.Set storage subs = _subscribers[source];
        if (subs.length() >= MAX_SUBSCRIBERS) revert TooManySubscribers(source);
        subs.add(id);

        if (action == ActionKind.Grant) {
            IdSet.Set storage grants = _grantsPaying[payee];
            if (grants.length() >= MAX_SUBSCRIBERS) revert TooManySubscribers(payee);
            grants.add(id);
        }
    }

    /// @dev Frees the commitment's slots. Safe to call when it holds none.
    function _unsubscribe(uint256 id, Commitment storage c) private {
        // `remove` reports whether the id was present; being absent is fine, so ignore it.
        // slither-disable-next-line unused-return
        _subscribers[c.source].remove(id);
        // slither-disable-next-line unused-return
        if (c.action == ActionKind.Grant) _grantsPaying[c.payee].remove(id);
    }

    function _creditFunder(uint256 id, address funder) private returns (uint256 amount) {
        amount = vault.escrowOf(id);
        if (amount != 0) vault.credit(id, funder, amount);
    }

    function _gatekeeperProject(Commitment storage c) private view returns (bytes32) {
        if (c.trigger == TriggerKind.UpstreamEvent) return c.source;
        return _commitments[uint256(c.source)].projectId;
    }

    function _requireAllowed(address plugin) private view {
        if (!conditionAllowed[plugin]) revert ConditionNotAllowed(plugin);
    }

    function _get(uint256 id) private view returns (Commitment storage) {
        if (id >= _commitments.length) revert UnknownCommitment(id);
        return _commitments[id];
    }
}
