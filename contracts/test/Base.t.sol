// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ProjectRegistry} from "../src/ProjectRegistry.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EventAdapter} from "../src/EventAdapter.sol";
import {ActionKind, ReleaseKind, Status} from "../src/Types.sol";

/// @dev Shared fixture: Library A with two downstream projects, B and C, as in the
///      problem statement's example scenario.
abstract contract BaseTest is Test {
    ProjectRegistry internal registry;
    CommitmentEngine internal engine;
    EventAdapter internal adapter;

    uint256 internal oracleKey = 0xA11CE;
    address internal oracle;

    address internal libMaintainer = makeAddr("libMaintainer");
    address internal bMaintainer = makeAddr("bMaintainer");
    address internal cMaintainer = makeAddr("cMaintainer");
    address internal contributor = makeAddr("contributor");
    address internal stranger = makeAddr("stranger");

    bytes32 internal libA;
    bytes32 internal projectB;
    bytes32 internal projectC;

    uint64 internal expiry;
    uint256 private _eventNonce;

    function setUp() public virtual {
        oracle = vm.addr(oracleKey);
        registry = new ProjectRegistry();
        engine = new CommitmentEngine(registry, address(this));
        adapter = new EventAdapter(engine, address(this), oracle);
        engine.grantRole(engine.ADAPTER_ROLE(), address(adapter));

        vm.deal(bMaintainer, 100 ether);
        vm.deal(cMaintainer, 100 ether);

        bytes32[] memory none = new bytes32[](0);
        vm.prank(libMaintainer);
        libA = registry.registerProject("acme/lib-a", none);

        bytes32[] memory onA = new bytes32[](1);
        onA[0] = libA;
        vm.prank(bMaintainer);
        projectB = registry.registerProject("acme/project-b", onA);
        vm.prank(cMaintainer);
        projectC = registry.registerProject("acme/project-c", onA);

        expiry = uint64(block.timestamp + 7 days);
    }

    // ----- commitment helpers -----

    function _bountyOnRelease(address maintainer, bytes32 project, ReleaseKind minKind, uint256 amount)
        internal
        returns (uint256 id)
    {
        vm.prank(maintainer);
        id = engine.createReleaseCommitment{value: amount}(project, libA, minKind, ActionKind.Bounty, address(0), expiry);
    }

    function _grantOnRelease(address maintainer, bytes32 project, address beneficiary, uint256 amount)
        internal
        returns (uint256 id)
    {
        vm.prank(maintainer);
        id = engine.createReleaseCommitment{value: amount}(
            project, libA, ReleaseKind.Patch, ActionKind.Grant, beneficiary, expiry
        );
    }

    function _cascade(address maintainer, bytes32 project, uint256 parent, ActionKind action, address beneficiary, uint256 amount)
        internal
        returns (uint256 id)
    {
        vm.prank(maintainer);
        id = engine.createCascadeCommitment{value: amount}(project, parent, action, beneficiary, expiry);
    }

    // ----- event helpers -----

    function _event(ReleaseKind kind) internal returns (EventAdapter.UpstreamEvent memory ev) {
        ev = EventAdapter.UpstreamEvent({
            eventId: keccak256(abi.encode("github:release", ++_eventNonce)),
            upstreamId: libA,
            kind: kind,
            issuedAt: uint64(block.timestamp)
        });
    }

    function _sign(EventAdapter.UpstreamEvent memory ev, uint256 key) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, adapter.digest(ev));
        return abi.encodePacked(r, s, v);
    }

    function _release(ReleaseKind kind) internal returns (EventAdapter.UpstreamEvent memory ev) {
        ev = _event(kind);
        adapter.relay(ev, _sign(ev, oracleKey));
    }

    function _status(uint256 id) internal view returns (Status) {
        return engine.getCommitment(id).status;
    }

    function _submitAndApprove(uint256 id, address maintainer) internal {
        vm.prank(contributor);
        engine.submitFix(id, keccak256("https://github.com/acme/project-b/pull/42"));
        vm.prank(maintainer);
        engine.approveFix(id);
    }
}
