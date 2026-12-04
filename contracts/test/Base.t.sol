// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {System, SystemDeployer} from "../script/SystemDeployer.sol";
import {ActionTrampoline} from "../src/ActionTrampoline.sol";
import {BlastRadius} from "../src/BlastRadius.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EscrowVault} from "../src/EscrowVault.sol";
import {EventAdapter} from "../src/EventAdapter.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {MaintainerApprovalCondition} from "../src/conditions/MaintainerApprovalCondition.sol";
import {ReleaseSeverityCondition} from "../src/conditions/ReleaseSeverityCondition.sol";
import {ActionKind, Commitment, CreateParams, EventKind, Severity, Status, TriggerKind} from "../src/Types.sol";

/// @notice Shared fixture: the full system plus three projects and the demo commitments.
///         The test contract is the admin.
abstract contract Base is Test, SystemDeployer {
    ProjectRegistry internal registry;
    EscrowVault internal vault;
    ActionTrampoline internal trampoline;
    EventAdapter internal adapter;
    CommitmentEngine internal engine;
    ReleaseSeverityCondition internal severityCondition;
    MaintainerApprovalCondition internal approvalCondition;
    BlastRadius internal blast;

    bytes32 internal constant LIB_A = keccak256("acme/lib-a");
    bytes32 internal constant PROJECT_B = keccak256("acme/project-b");
    bytes32 internal constant PROJECT_C = keccak256("acme/project-c");
    uint64 internal constant REPO_A = 1001;
    uint64 internal constant REPO_B = 1002;
    uint64 internal constant REPO_C = 1003;

    uint256 internal constant ORACLE_KEY = 0xA11CE;
    address internal oracle;

    address internal libA = makeAddr("libA");
    address internal bMaint = makeAddr("bMaint");
    address internal cMaint = makeAddr("cMaint");
    address internal contributor = makeAddr("contributor");
    address internal stranger = makeAddr("stranger");

    uint256 internal nextEventNonce;

    function setUp() public virtual {
        vm.warp(1_700_000_000);
        oracle = vm.addr(ORACLE_KEY);

        System memory s = _deploySystem(address(this));
        registry = s.registry;
        vault = s.vault;
        trampoline = s.trampoline;
        adapter = s.adapter;
        engine = s.engine;
        severityCondition = s.severity;
        approvalCondition = s.approval;
        blast = s.blast;

        adapter.grantRole(adapter.ORACLE_SIGNER_ROLE(), oracle);

        registry.registerProject(LIB_A, REPO_A, "acme/lib-a", libA);
        registry.registerProject(PROJECT_B, REPO_B, "acme/project-b", bMaint);
        registry.registerProject(PROJECT_C, REPO_C, "acme/project-c", cMaint);
        vm.prank(bMaint);
        registry.declareDependency(PROJECT_B, LIB_A);
        vm.prank(cMaint);
        registry.declareDependency(PROJECT_C, LIB_A);

        vm.deal(bMaint, 100 ether);
        vm.deal(cMaint, 100 ether);
    }

    // ------------------------------------------------------------------
    // Commitment builders
    // ------------------------------------------------------------------

    function _expiry() internal view returns (uint40) {
        return uint40(block.timestamp + 30 days);
    }

    /// @dev WHEN `LIB_A` publishes `kind` >= `min`, THEN `action`, owned by `project`.
    function _onEvent(bytes32 project, EventKind kind, Severity min, ActionKind action)
        internal
        view
        returns (CreateParams memory)
    {
        return CreateParams({
            projectId: project,
            trigger: TriggerKind.UpstreamEvent,
            source: LIB_A,
            condition: address(severityCondition),
            config: abi.encode(kind, min),
            action: action,
            payee: bytes32(0),
            beneficiary: address(0),
            hook: address(0),
            expiry: _expiry(),
            reward: 0
        });
    }

    /// @dev WHEN commitment `parent` executes, THEN `action`, owned by `project`.
    function _onParent(bytes32 project, uint256 parent, ActionKind action, address beneficiary)
        internal
        view
        returns (CreateParams memory)
    {
        return CreateParams({
            projectId: project,
            trigger: TriggerKind.CommitmentExecuted,
            source: bytes32(parent),
            condition: address(0),
            config: "",
            action: action,
            payee: action == ActionKind.Grant ? LIB_A : bytes32(0),
            beneficiary: beneficiary,
            hook: address(0),
            expiry: _expiry(),
            reward: 0
        });
    }

    function _create(address who, CreateParams memory p, uint256 value) internal returns (uint256 id) {
        vm.prank(who);
        id = engine.createCommitment{value: value}(p);
    }

    /// @dev A migration bounty owned by B that fires on a release >= `min`, approved and active.
    function _releaseBounty(Severity min, uint256 value) internal returns (uint256 id) {
        id = _create(bMaint, _onEvent(PROJECT_B, EventKind.Release, min, ActionKind.Bounty), value);
        vm.prank(libA);
        engine.approveSubscriber(id);
    }

    /// @dev Builds the five demo commitments (see SeedDemo.s.sol), ids 0..4, all active.
    function _createDemo() internal {
        _releaseBounty(Severity.Major, 1 ether); // #0
        uint256 one = _create(cMaint, _onParent(PROJECT_C, 0, ActionKind.Bounty, address(0)), 0.5 ether); // #1
        vm.prank(bMaint);
        engine.approveSubscriber(one);
        _create(bMaint, _onParent(PROJECT_B, 0, ActionKind.Grant, libA), 0.1 ether); // #2
        _create(cMaint, _onParent(PROJECT_C, 1, ActionKind.Grant, libA), 0.05 ether); // #3

        CreateParams memory patch = _onEvent(PROJECT_C, EventKind.Advisory, Severity.Critical, ActionKind.PatchBounty);
        patch.reward = 0.12 ether;
        uint256 id = _create(cMaint, patch, 0); // #4
        vm.prank(libA);
        engine.approveSubscriber(id);
    }

    // ------------------------------------------------------------------
    // Grant fixtures
    // ------------------------------------------------------------------

    /// @dev A grant to the lib-a maintainer that fires on any release; B owns it, lib-a approves.
    function _eventGrant() internal returns (uint256 id) {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Patch, ActionKind.Grant);
        p.payee = LIB_A;
        p.beneficiary = libA;
        id = _create(bMaint, p, 0.01 ether);
        vm.prank(libA);
        engine.approveSubscriber(id);
    }

    /// @dev A chain of `length` grants: the first fires on a release, each next follows the previous.
    function _grantChain(uint256 length) internal returns (uint256[] memory ids) {
        ids = new uint256[](length);
        ids[0] = _eventGrant();
        for (uint256 i = 1; i < length; ++i) {
            ids[i] = _create(bMaint, _onParent(PROJECT_B, ids[i - 1], ActionKind.Grant, libA), 0.01 ether);
        }
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    function _event(EventKind kind, uint64 repoId, Severity severity)
        internal
        returns (EventAdapter.UpstreamEvent memory ev)
    {
        ev = EventAdapter.UpstreamEvent({
            eventId: keccak256(abi.encode("event", nextEventNonce++)),
            kind: uint8(kind),
            repoId: repoId,
            commitSha: bytes32(uint256(0xc0ffee)),
            severity: uint8(severity),
            issuedAt: uint64(block.timestamp),
            deadline: uint64(block.timestamp + 1 hours)
        });
    }

    function _sign(EventAdapter.UpstreamEvent memory ev, uint256 key) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, adapter.hashEvent(ev));
        return abi.encodePacked(r, s, v);
    }

    /// @dev Signs with the oracle key and submits through the adapter, as the relayer would.
    function _publish(EventKind kind, uint64 repoId, Severity severity) internal returns (bytes32 eventId) {
        EventAdapter.UpstreamEvent memory ev = _event(kind, repoId, severity);
        adapter.submitEvent(ev, _sign(ev, ORACLE_KEY));
        return ev.eventId;
    }

    function _publishRelease(Severity severity) internal returns (bytes32) {
        return _publish(EventKind.Release, REPO_A, severity);
    }

    function _publishAdvisory() internal returns (bytes32) {
        return _publish(EventKind.Advisory, REPO_A, Severity.Critical);
    }

    // ------------------------------------------------------------------
    // Bounty workflow
    // ------------------------------------------------------------------

    function _submit(uint256 id, address who) internal {
        vm.prank(who);
        engine.submitFix(id, keccak256("https://github.com/acme/project-b/pull/7"));
    }

    function _approve(uint256 id, address who) internal {
        vm.prank(who);
        approvalCondition.approve(id);
    }

    /// @dev Contributor submits a fix for bounty `id` and `approver` approves it.
    function _fixAndApprove(uint256 id, address approver) internal {
        _submit(id, contributor);
        _approve(id, approver);
    }

    function _status(uint256 id) internal view returns (Status) {
        return engine.getCommitment(id).status;
    }
}
