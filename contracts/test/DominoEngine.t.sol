// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./Base.t.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EventAdapter} from "../src/EventAdapter.sol";
import {ActionKind, ReleaseKind, SkipReason, Status} from "../src/Types.sol";

/// @notice Feature 2: a second downstream commitment automatically reacts to the first
///         one's execution, and the chain stays bounded.
contract DominoEngineTest is BaseTest {
    /// The problem statement's scenario end to end: B's migration bounty pays out, which
    /// opens C's bounty and sends B's thank-you grant upstream in the same transaction.
    function test_ApprovalCascadesToSecondDownstreamCommitment() public {
        uint256 bBounty = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        uint256 cBounty = _cascade(cMaintainer, projectC, bBounty, ActionKind.Bounty, address(0), 0.5 ether);
        uint256 bGrant = _cascade(bMaintainer, projectB, bBounty, ActionKind.Grant, libMaintainer, 0.1 ether);

        _release(ReleaseKind.Critical);
        assertEq(uint8(_status(cBounty)), uint8(Status.Open), "C waits for B");

        _submitAndApprove(bBounty, bMaintainer);

        assertEq(uint8(_status(bBounty)), uint8(Status.Executed));
        assertEq(uint8(_status(cBounty)), uint8(Status.Triggered), "C's bounty opened by the cascade");
        assertEq(uint8(_status(bGrant)), uint8(Status.Executed), "grant paid by the cascade");
        assertEq(engine.pendingWithdrawals(libMaintainer), 0.1 ether);
    }

    function test_CascadeEmitsDepth() public {
        uint256 root = _grantOnRelease(bMaintainer, projectB, libMaintainer, 1 ether);
        uint256 child = _cascade(cMaintainer, projectC, root, ActionKind.Grant, libMaintainer, 1 ether);

        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Patch);
        bytes memory sig = _sign(ev, oracleKey);

        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentEngine.CommitmentExecuted(child, libMaintainer, 1 ether, 1);
        adapter.relay(ev, sig);
    }

    function test_CascadeStopsAtMaxDepth() public {
        uint256 maxDepth = engine.MAX_CASCADE_DEPTH();
        uint256[] memory chain = new uint256[](maxDepth + 2);
        chain[0] = _grantOnRelease(bMaintainer, projectB, libMaintainer, 1 ether);
        for (uint256 i = 1; i < chain.length; ++i) {
            chain[i] = _cascade(bMaintainer, projectB, chain[i - 1], ActionKind.Grant, libMaintainer, 1 ether);
        }

        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Patch);
        bytes memory sig = _sign(ev, oracleKey);

        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentEngine.CommitmentSkipped(chain[maxDepth + 1], SkipReason.DepthLimit);
        adapter.relay(ev, sig);

        for (uint256 i; i <= maxDepth; ++i) {
            assertEq(uint8(_status(chain[i])), uint8(Status.Executed));
        }
        assertEq(uint8(_status(chain[maxDepth + 1])), uint8(Status.Open), "beyond max depth stays open");
    }

    function test_CascadeBudgetCapsFanOut() public {
        uint256 root = _grantOnRelease(bMaintainer, projectB, libMaintainer, 1 ether);
        uint256 fanOut = engine.MAX_SUBSCRIBERS();
        for (uint256 i; i < fanOut; ++i) {
            uint256 child = _cascade(bMaintainer, projectB, root, ActionKind.Grant, libMaintainer, 1 ether);
            _cascade(bMaintainer, projectB, child, ActionKind.Grant, libMaintainer, 1 ether);
            _cascade(bMaintainer, projectB, child, ActionKind.Grant, libMaintainer, 1 ether);
        }

        _release(ReleaseKind.Patch);

        uint256 executed;
        uint256 total = engine.commitmentCount();
        for (uint256 id; id < total; ++id) {
            if (_status(id) == Status.Executed) ++executed;
        }
        assertEq(executed, engine.MAX_CASCADE_STEPS(), "work per transaction is bounded");
        assertLt(executed, total);
    }

    function test_ExpiredDependentIsSkippedAndOthersStillFire() public {
        uint256 root = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        vm.prank(cMaintainer);
        uint256 shortLived = engine.createCascadeCommitment{value: 0.5 ether}(
            projectC, root, ActionKind.Grant, libMaintainer, uint64(block.timestamp + 1 hours)
        );
        uint256 healthy = _cascade(bMaintainer, projectB, root, ActionKind.Grant, libMaintainer, 0.1 ether);

        _release(ReleaseKind.Major);
        vm.warp(block.timestamp + 2 hours);
        _submitAndApprove(root, bMaintainer);

        assertEq(uint8(_status(shortLived)), uint8(Status.Open), "expired dependent skipped");
        assertEq(uint8(_status(healthy)), uint8(Status.Executed), "sibling still fired");
    }

    function test_RevertWhen_ParentDoesNotExist() public {
        vm.prank(bMaintainer);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, 99));
        engine.createCascadeCommitment{value: 1 ether}(projectB, 99, ActionKind.Grant, libMaintainer, expiry);
    }

    function test_RevertWhen_TooManyDependents() public {
        uint256 root = _grantOnRelease(bMaintainer, projectB, libMaintainer, 1 ether);
        for (uint256 i; i < engine.MAX_SUBSCRIBERS(); ++i) {
            _cascade(bMaintainer, projectB, root, ActionKind.Grant, libMaintainer, 1 ether);
        }
        vm.prank(bMaintainer);
        vm.expectRevert(CommitmentEngine.TooManySubscribers.selector);
        engine.createCascadeCommitment{value: 1 ether}(projectB, root, ActionKind.Grant, libMaintainer, expiry);
    }

    /// Cycles are impossible by construction: a parent id is always lower than its child's.
    function testFuzz_CascadeParentAlwaysPrecedesChild(uint8 parentSeed) public {
        uint256 root = _grantOnRelease(bMaintainer, projectB, libMaintainer, 1 ether);
        uint256 a = _cascade(bMaintainer, projectB, root, ActionKind.Grant, libMaintainer, 1 ether);
        uint256 parent = bound(parentSeed, root, a);
        uint256 child = _cascade(bMaintainer, projectB, parent, ActionKind.Grant, libMaintainer, 1 ether);
        assertLt(uint256(engine.getCommitment(child).source), child);
    }
}
