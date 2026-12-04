// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {
    ActionKind,
    Commitment,
    CreateParams,
    EventKind,
    PollHint,
    Severity,
    SkipReason,
    Status,
    TriggerKind
} from "../src/Types.sol";

/// @notice The Domino Engine: commitments reacting to other commitments in one transaction,
///         with bounded depth and work, no cycles, isolated failures and slot protection.
contract DominoEngineTest is Base {
    uint256 internal constant GRANT = 0.01 ether;

    // ------------------------------------------------------------------
    // Cascade basics
    // ------------------------------------------------------------------

    function test_ApprovalFiresDependentsInOneTransaction() public {
        _createDemo();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);

        assertEq(uint8(_status(1)), uint8(Status.Triggered));
        assertEq(uint8(_status(2)), uint8(Status.Executed));
        assertEq(engine.subscribersOf(bytes32(uint256(0))).length, 0, "slots freed once the dependents fired");
    }

    function test_DependentsReportTheirDepth() public {
        _createDemo();
        _publishRelease(Severity.Critical);
        _submit(0, contributor);

        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentTriggered(1, 1);
        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentExecuted(2, libA, 0.1 ether, 1);
        _approve(0, bMaint);
    }

    // ------------------------------------------------------------------
    // Depth cap
    // ------------------------------------------------------------------

    function test_CascadeStopsAtMaxDepth() public {
        uint256[] memory ids = _grantChain(7); // depth 0..6
        _publishRelease(Severity.Critical);

        for (uint256 i; i <= engine.MAX_CASCADE_DEPTH(); ++i) {
            assertEq(uint8(_status(ids[i])), uint8(Status.Executed), "within the depth cap");
        }
        assertEq(uint8(_status(ids[5])), uint8(Status.Open), "past the depth cap");
        assertEq(uint8(_status(ids[6])), uint8(Status.Open));
    }

    function test_DepthLimitEmitsSkip() public {
        uint256[] memory ids = _grantChain(6);
        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentSkipped(ids[5], SkipReason.DepthLimit);
        _publishRelease(Severity.Critical);
    }

    function test_KeeperCanDriveASkippedDependentAfterwards() public {
        uint256[] memory ids = _grantChain(6);
        _publishRelease(Severity.Critical);
        assertEq(uint8(_status(ids[5])), uint8(Status.Open));

        (bool ok, PollHint hint,) = engine.canExecute(ids[5], "");
        assertTrue(ok);
        assertEq(uint8(hint), uint8(PollHint.READY));

        vm.prank(stranger); // permissionless
        engine.execute(ids[5], "");
        assertEq(uint8(_status(ids[5])), uint8(Status.Executed));
        assertEq(vault.pendingOf(libA), 6 * GRANT);
    }

    // ------------------------------------------------------------------
    // Step budget
    // ------------------------------------------------------------------

    function test_StepBudgetCapsWorkPerTransaction() public {
        // 8 grants fire on the event; the first has 8 bounty dependents and the second has 1.
        // That is 17 commitments to fire, one more than MAX_CASCADE_STEPS.
        uint256[] memory roots = new uint256[](8);
        for (uint256 i; i < 8; ++i) {
            roots[i] = _eventGrant();
        }
        for (uint256 i; i < 8; ++i) {
            _create(bMaint, _onParent(PROJECT_B, roots[0], ActionKind.Bounty, address(0)), GRANT);
        }
        _create(bMaint, _onParent(PROJECT_B, roots[1], ActionKind.Bounty, address(0)), GRANT);

        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentSkipped(roots[7], SkipReason.BudgetExhausted);
        bytes32 eventId = _publishRelease(Severity.Critical);

        for (uint256 i; i < 7; ++i) {
            assertEq(uint8(_status(roots[i])), uint8(Status.Executed));
        }
        assertEq(uint8(_status(roots[7])), uint8(Status.Open), "work that did not fit is skipped, not reverted");

        // Anyone can finish the job in a fresh transaction by presenting the same verified event.
        vm.prank(stranger);
        engine.execute(roots[7], abi.encode(eventId));
        assertEq(uint8(_status(roots[7])), uint8(Status.Executed));
    }

    function test_RevertWhen_TooManyDependentsOfOneParent() public {
        uint256 parent = _eventGrant();
        for (uint256 i; i < engine.MAX_SUBSCRIBERS(); ++i) {
            _create(bMaint, _onParent(PROJECT_B, parent, ActionKind.Bounty, address(0)), GRANT);
        }
        CreateParams memory p = _onParent(PROJECT_B, parent, ActionKind.Bounty, address(0));
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.TooManySubscribers.selector, bytes32(parent)));
        _create(bMaint, p, GRANT);
    }

    // ------------------------------------------------------------------
    // No cycles
    // ------------------------------------------------------------------

    function test_RevertWhen_ParentDoesNotExist() public {
        CreateParams memory p = _onParent(PROJECT_B, 7, ActionKind.Bounty, address(0));
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, 7));
        _create(bMaint, p, GRANT);
    }

    function test_RevertWhen_CommitmentFollowsItself() public {
        uint256 next = engine.commitmentCount();
        CreateParams memory p = _onParent(PROJECT_B, next, ActionKind.Bounty, address(0));
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, next));
        _create(bMaint, p, GRANT);
    }

    function test_RevertWhen_ParentAlreadyFinalised() public {
        uint256 id = _releaseBounty(Severity.Major, GRANT);
        vm.prank(bMaint);
        engine.cancel(id);

        CreateParams memory p = _onParent(PROJECT_B, id, ActionKind.Bounty, address(0));
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.ParentFinalised.selector, id));
        _create(bMaint, p, GRANT);
    }

    function testFuzz_ParentAlwaysPrecedesChild(uint8 count, uint256 seed) public {
        count = uint8(bound(count, 2, 24));
        _eventGrant();

        for (uint256 i = 1; i < count; ++i) {
            seed = uint256(keccak256(abi.encode(seed)));
            uint256 parent = seed % i; // any existing commitment
            CreateParams memory p = _onParent(PROJECT_B, parent, ActionKind.Bounty, address(0));
            vm.prank(bMaint);
            try engine.createCommitment{value: GRANT}(p) {}
                catch {
                // The parent's subscriber slots can fill up; that is the only allowed failure.
            }
        }

        uint256 total = engine.commitmentCount();
        for (uint256 id; id < total; ++id) {
            Commitment memory c = engine.getCommitment(id);
            if (c.trigger == TriggerKind.CommitmentExecuted) {
                assertLt(uint256(c.source), id, "edges always point from a lower id to a higher id");
            }
        }
    }

    function testFuzz_RevertWhen_ParentIsNotYetCreated(uint256 offset) public {
        offset = bound(offset, 0, type(uint128).max);
        uint256 parent = engine.commitmentCount() + offset;
        CreateParams memory p = _onParent(PROJECT_B, parent, ActionKind.Bounty, address(0));

        vm.prank(bMaint);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.UnknownCommitment.selector, parent));
        engine.createCommitment{value: GRANT}(p);
    }

    // ------------------------------------------------------------------
    // Failure isolation
    // ------------------------------------------------------------------

    function test_ExpiredDependentIsSkippedAndSiblingsStillFire() public {
        uint256 root = _eventGrant();

        CreateParams memory shortLived = _onParent(PROJECT_B, root, ActionKind.Grant, libA);
        shortLived.expiry = uint40(block.timestamp + 5 days);
        uint256 expiring = _create(bMaint, shortLived, GRANT);
        uint256 healthy = _create(bMaint, _onParent(PROJECT_B, root, ActionKind.Grant, libA), GRANT);

        vm.warp(block.timestamp + 10 days);
        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentSkipped(expiring, SkipReason.Expired);
        _publishRelease(Severity.Critical);

        assertEq(uint8(_status(expiring)), uint8(Status.Open), "expired dependent not paid");
        assertEq(uint8(_status(healthy)), uint8(Status.Executed), "siblings unaffected");

        vm.prank(bMaint);
        engine.refund(expiring); // and its funder can recover the escrow
        assertEq(vault.pendingOf(bMaint), GRANT);
    }

    function test_CascadeChildCannotRunBeforeItsParent() public {
        uint256 parent = _releaseBounty(Severity.Major, GRANT);
        uint256 child = _create(bMaint, _onParent(PROJECT_B, parent, ActionKind.Grant, libA), GRANT);

        (bool ok, PollHint hint,) = engine.canExecute(child, "");
        assertFalse(ok);
        assertEq(uint8(hint), uint8(PollHint.RETRY_LATER));

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotExecutable.selector, child, PollHint.RETRY_LATER));
        engine.execute(child, "");
    }

    function test_ChildOfCancelledParentCanNeverRun() public {
        uint256 parent = _releaseBounty(Severity.Major, GRANT);
        uint256 child = _create(bMaint, _onParent(PROJECT_B, parent, ActionKind.Grant, libA), GRANT);
        vm.prank(bMaint);
        engine.cancel(parent);

        (bool ok, PollHint hint,) = engine.canExecute(child, "");
        assertFalse(ok);
        assertEq(uint8(hint), uint8(PollHint.NEVER));
    }

    // ------------------------------------------------------------------
    // Subscription slots cannot be squatted
    // ------------------------------------------------------------------

    function test_UnapprovedSubscriptionTakesNoSlot() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        for (uint256 i; i < 20; ++i) {
            _create(bMaint, p, 1 wei); // a flood of pending subscriptions
        }
        assertEq(engine.subscribersOf(LIB_A).length, 0, "pending subscriptions hold no slot");
        assertEq(uint8(_status(0)), uint8(Status.PendingApproval));

        uint256 honest =
            _create(cMaint, _onEvent(PROJECT_C, EventKind.Release, Severity.Major, ActionKind.Bounty), 1 ether);
        vm.prank(libA);
        engine.approveSubscriber(honest);
        assertEq(uint8(_status(honest)), uint8(Status.Open), "the flood did not block anyone");
    }

    function test_RevertWhen_StrangerApprovesSubscriber() public {
        uint256 id = _create(bMaint, _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty), GRANT);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotGatekeeper.selector, id, stranger));
        vm.prank(stranger);
        engine.approveSubscriber(id);

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotGatekeeper.selector, id, bMaint));
        vm.prank(bMaint); // the subscriber cannot approve itself
        engine.approveSubscriber(id);
    }

    function test_OnlyParentOwnerApprovesCascadeSubscriber() public {
        uint256 parent = _releaseBounty(Severity.Major, GRANT);
        uint256 child = _create(cMaint, _onParent(PROJECT_C, parent, ActionKind.Bounty, address(0)), GRANT);
        assertEq(uint8(_status(child)), uint8(Status.PendingApproval));

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotGatekeeper.selector, child, libA));
        vm.prank(libA); // the upstream has no say over B's commitment
        engine.approveSubscriber(child);

        vm.prank(bMaint);
        engine.approveSubscriber(child);
        assertEq(uint8(_status(child)), uint8(Status.Open));
    }

    function test_SlotsAreCappedAndFreedOnCancelAndTrigger() public {
        uint256 max = engine.MAX_SUBSCRIBERS();
        uint256[] memory ids = new uint256[](max);
        for (uint256 i; i < max; ++i) {
            ids[i] = _releaseBounty(Severity.Major, GRANT);
        }
        assertEq(engine.subscribersOf(LIB_A).length, max);

        uint256 extra =
            _create(bMaint, _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty), GRANT);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.TooManySubscribers.selector, LIB_A));
        vm.prank(libA);
        engine.approveSubscriber(extra);

        vm.prank(bMaint);
        engine.cancel(ids[0]); // cancelling frees a slot
        vm.prank(libA);
        engine.approveSubscriber(extra);
        assertEq(engine.subscribersOf(LIB_A).length, max);

        _publishRelease(Severity.Critical); // triggering frees them all
        assertEq(engine.subscribersOf(LIB_A).length, 0);
    }

    function test_RevertWhen_ApprovingSubscriberTwiceOrAfterExpiry() public {
        uint256 id = _create(bMaint, _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty), GRANT);
        vm.prank(libA);
        engine.approveSubscriber(id);

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Open));
        vm.prank(libA);
        engine.approveSubscriber(id);

        uint256 late = _create(bMaint, _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty), GRANT);
        vm.warp(block.timestamp + 31 days);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.CommitmentExpired.selector, late));
        vm.prank(libA);
        engine.approveSubscriber(late);
    }

    event CommitmentTriggered(uint256 indexed id, uint256 depth);
    event CommitmentExecuted(uint256 indexed id, address indexed recipient, uint256 amount, uint256 depth);
    event CommitmentSkipped(uint256 indexed id, SkipReason reason);
}
