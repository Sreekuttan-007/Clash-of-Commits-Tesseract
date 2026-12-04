// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EscrowVault} from "../src/EscrowVault.sol";
import {MaintainerApprovalCondition} from "../src/conditions/MaintainerApprovalCondition.sol";
import {ActionKind, CreateParams, EventKind, PollHint, Severity, SkipReason, Status} from "../src/Types.sol";

/// @notice Scenario steps 2-8 (WHEN/IF/THEN, escrow, release, PR, approval, payout) and the
///         ways each can go wrong.
contract CoreFlowTest is Base {
    // ------------------------------------------------------------------
    // The scenario, end to end
    // ------------------------------------------------------------------

    function test_FullScenario() public {
        // Step 2: Project B commits 1 ETH to a migration bounty, escrowed in the vault.
        _createDemo();
        assertEq(vault.escrowOf(0), 1 ether, "escrowed in the vault");
        assertEq(address(engine).balance, 0, "the engine holds no funds");

        // Step 3 + 4: a critical release is published; the adapter notifies the engine.
        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentTriggered(0, 0);
        _publishRelease(Severity.Critical);
        assertEq(uint8(_status(0)), uint8(Status.Triggered), "bounty open for claims");
        assertEq(uint8(_status(1)), uint8(Status.Open), "dependents wait for the first payout");

        // Step 5: a contributor submits the migration PR.
        vm.expectEmit(true, true, false, true, address(engine));
        emit FixSubmitted(0, contributor, keccak256("https://github.com/acme/project-b/pull/7"));
        _submit(0, contributor);
        assertEq(uint8(_status(0)), uint8(Status.Submitted));

        // Steps 6 + 7: an authorised maintainer approves and the contract releases escrow.
        vm.expectEmit(true, true, true, true, address(approvalCondition));
        emit MaintainerApprovalCondition.ApprovalRecorded(0, bMaint, contributor);
        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentExecuted(0, contributor, 1 ether, 0);
        _approve(0, bMaint);
        assertEq(uint8(_status(0)), uint8(Status.Executed));
        assertEq(vault.pendingOf(contributor), 1 ether, "credited, not pushed");

        // Step 8: the second downstream commitments react in the same transaction.
        assertEq(uint8(_status(1)), uint8(Status.Triggered), "C's bounty opened");
        assertEq(uint8(_status(2)), uint8(Status.Executed), "B's grant paid");
        assertEq(vault.pendingOf(libA), 0.1 ether);

        // The contributor pulls the payment.
        uint256 before = contributor.balance;
        vm.prank(contributor);
        vault.withdraw();
        assertEq(contributor.balance - before, 1 ether);
        assertEq(vault.pendingOf(contributor), 0);
    }

    function test_SecondLevelCascadeFiresWhenSecondBountyIsApproved() public {
        _createDemo();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);
        _fixAndApprove(1, cMaint);

        assertEq(uint8(_status(3)), uint8(Status.Executed), "C's grant follows C's bounty");
        assertEq(vault.pendingOf(libA), 0.15 ether);
        assertEq(vault.pendingOf(contributor), 1.5 ether);
    }

    // ------------------------------------------------------------------
    // Trigger conditions
    // ------------------------------------------------------------------

    function test_ReleaseBelowThresholdDoesNotTrigger() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);

        vm.expectEmit(true, false, false, true, address(engine));
        emit CommitmentSkipped(id, SkipReason.ConditionNotMet);
        _publishRelease(Severity.Minor);

        assertEq(uint8(_status(id)), uint8(Status.Open));
    }

    function test_AdvisoryDoesNotTriggerReleaseCommitment() public {
        uint256 id = _releaseBounty(Severity.Patch, 1 ether);
        _publishAdvisory();
        assertEq(uint8(_status(id)), uint8(Status.Open), "kind is part of the condition");
    }

    function test_EventOfOtherRepositoryDoesNotTrigger() public {
        uint256 id = _releaseBounty(Severity.Patch, 1 ether);
        _publish(EventKind.Release, REPO_C, Severity.Critical);
        assertEq(uint8(_status(id)), uint8(Status.Open));
    }

    // ------------------------------------------------------------------
    // Fix submission and approval
    // ------------------------------------------------------------------

    function test_RevertWhen_FixSubmittedBeforeTrigger() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Open));
        _submit(id, contributor);
    }

    function test_RevertWhen_NonMaintainerApproves() public {
        uint256 id = _triggeredBounty();
        _submit(id, contributor);

        vm.expectRevert(
            abi.encodeWithSelector(MaintainerApprovalCondition.NotAuthorizedApprover.selector, id, stranger)
        );
        _approve(id, stranger);
    }

    function test_RevertWhen_MaintainerOfAnotherProjectApproves() public {
        uint256 id = _triggeredBounty();
        _submit(id, contributor);

        // The upstream maintainer has no say over B's migration bounty.
        vm.expectRevert(abi.encodeWithSelector(MaintainerApprovalCondition.NotAuthorizedApprover.selector, id, libA));
        _approve(id, libA);
    }

    function test_RevertWhen_MaintainerApprovesOwnFix() public {
        uint256 id = _triggeredBounty();
        vm.prank(bMaint);
        registry.addMaintainer(PROJECT_B, contributor);

        _submit(id, contributor); // the contributor is now also a maintainer
        vm.expectRevert(abi.encodeWithSelector(MaintainerApprovalCondition.SelfApproval.selector, id));
        _approve(id, contributor);

        _approve(id, bMaint); // a different maintainer can
        assertEq(vault.pendingOf(contributor), 1 ether);
    }

    function test_RevertWhen_ApprovingTwice() public {
        uint256 id = _triggeredBounty();
        vm.prank(bMaint);
        registry.addMaintainer(PROJECT_B, makeAddr("secondMaintainer"));
        _fixAndApprove(id, bMaint);

        vm.expectRevert(
            abi.encodeWithSelector(MaintainerApprovalCondition.NotAwaitingApproval.selector, id, Status.Executed)
        );
        _approve(id, makeAddr("secondMaintainer"));
        assertEq(vault.pendingOf(contributor), 1 ether, "paid exactly once");
    }

    function test_RevertWhen_ApprovingBeforeAnyFixIsSubmitted() public {
        uint256 id = _triggeredBounty();
        vm.expectRevert(
            abi.encodeWithSelector(MaintainerApprovalCondition.NotAwaitingApproval.selector, id, Status.Triggered)
        );
        _approve(id, bMaint);
    }

    function test_RevertWhen_ApprovingAfterExpiry() public {
        uint256 id = _triggeredBounty();
        _submit(id, contributor);
        vm.warp(block.timestamp + 31 days);

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotExecutable.selector, id, PollHint.NEVER));
        _approve(id, bMaint);
    }

    function test_RejectedFixReopensBountyForAnotherClaimant() public {
        uint256 id = _triggeredBounty();
        _submit(id, contributor);

        vm.prank(bMaint);
        engine.rejectFix(id);
        assertEq(uint8(_status(id)), uint8(Status.Triggered));

        address second = makeAddr("second");
        _submit(id, second);
        _approve(id, bMaint);
        assertEq(vault.pendingOf(second), 1 ether);
        assertEq(vault.pendingOf(contributor), 0);
    }

    function test_RevertWhen_NonMaintainerRejects() public {
        uint256 id = _triggeredBounty();
        _submit(id, contributor);

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotMaintainer.selector, PROJECT_B, stranger));
        vm.prank(stranger);
        engine.rejectFix(id);
    }

    function test_RevertWhen_SubmittingEmptyPrReference() public {
        uint256 id = _triggeredBounty();
        vm.expectRevert(CommitmentEngine.InvalidPrRef.selector);
        vm.prank(contributor);
        engine.submitFix(id, bytes32(0));
    }

    function test_CanExecuteReportsHints() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        bytes32 eventId = _publishRelease(Severity.Critical);

        // Already triggered by the push path, so nothing more to execute.
        (bool ok, PollHint hint,) = engine.canExecute(id, abi.encode(eventId));
        assertFalse(ok);
        assertEq(uint8(hint), uint8(PollHint.RETRY_LATER), "waiting for a claim");

        _submit(id, contributor);
        (ok, hint,) = engine.canExecute(id, "");
        assertFalse(ok);
        assertEq(uint8(hint), uint8(PollHint.RETRY_LATER), "waiting for approval");

        _approve(id, bMaint);
        (ok, hint,) = engine.canExecute(id, "");
        assertEq(uint8(hint), uint8(PollHint.NEVER), "done");

        (ok, hint,) = engine.canExecute(999, "");
        assertEq(uint8(hint), uint8(PollHint.NEVER), "unknown id");
    }

    // ------------------------------------------------------------------
    // Money back
    // ------------------------------------------------------------------

    function test_RefundAfterExpiryReturnsEscrow() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        vm.warp(block.timestamp + 31 days);

        vm.prank(bMaint);
        engine.refund(id);

        assertEq(uint8(_status(id)), uint8(Status.Refunded));
        assertEq(vault.pendingOf(bMaint), 1 ether);
        assertEq(vault.escrowOf(id), 0);
        assertEq(engine.subscribersOf(LIB_A).length, 0, "slot freed");
    }

    function test_RefundOfTriggeredButUnfixedBountyAfterExpiry() public {
        uint256 id = _triggeredBounty();
        vm.warp(block.timestamp + 31 days);
        vm.prank(bMaint);
        engine.refund(id);
        assertEq(vault.pendingOf(bMaint), 1 ether);
    }

    function test_RevertWhen_RefundingBeforeExpiry() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotExpired.selector, id));
        vm.prank(bMaint);
        engine.refund(id);
    }

    function test_RevertWhen_RefundingExecutedCommitment() public {
        uint256 id = _triggeredBounty();
        _fixAndApprove(id, bMaint);
        vm.warp(block.timestamp + 31 days);

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Executed));
        vm.prank(bMaint);
        engine.refund(id);
    }

    function test_RevertWhen_RefundingTwice() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        vm.warp(block.timestamp + 31 days);
        vm.startPrank(bMaint);
        engine.refund(id);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Refunded));
        engine.refund(id);
        vm.stopPrank();
    }

    function test_RevertWhen_NonFunderRefunds() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        vm.warp(block.timestamp + 31 days);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotFunder.selector, id, stranger));
        vm.prank(stranger);
        engine.refund(id);
    }

    function test_CancelBeforeTriggerRefundsAndFreesSlot() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        vm.prank(bMaint);
        engine.cancel(id);

        assertEq(uint8(_status(id)), uint8(Status.Refunded));
        assertEq(vault.pendingOf(bMaint), 1 ether);
        assertEq(engine.subscribersOf(LIB_A).length, 0);
    }

    function test_RevertWhen_CancellingAfterTrigger() public {
        uint256 id = _triggeredBounty();
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Triggered));
        vm.prank(bMaint);
        engine.cancel(id);
    }

    function test_RevertWhen_WithdrawingNothing() public {
        vm.expectRevert(EscrowVault.NothingToWithdraw.selector);
        vm.prank(stranger);
        vault.withdraw();
    }

    // ------------------------------------------------------------------
    // Creation checks
    // ------------------------------------------------------------------

    function test_RevertWhen_NonMaintainerCreatesCommitment() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        vm.deal(stranger, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotMaintainer.selector, PROJECT_B, stranger));
        _create(stranger, p, 1 ether);
    }

    function test_RevertWhen_UpstreamIsNotADependency() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        p.source = PROJECT_C; // B does not depend on C
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotADependency.selector, PROJECT_B, PROJECT_C));
        _create(bMaint, p, 1 ether);
    }

    function test_RevertWhen_NoFundsEscrowed() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        vm.expectRevert(CommitmentEngine.InvalidAmount.selector);
        _create(bMaint, p, 0);
    }

    function test_RevertWhen_ExpiryInThePast() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        p.expiry = uint40(block.timestamp);
        vm.expectRevert(CommitmentEngine.InvalidExpiry.selector);
        _create(bMaint, p, 1 ether);
    }

    function test_RevertWhen_BountyNamesBeneficiary() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        p.beneficiary = contributor;
        vm.expectRevert(CommitmentEngine.InvalidAction.selector);
        _create(bMaint, p, 1 ether);
    }

    function test_RevertWhen_GrantBeneficiaryIsNotAPayeeMaintainer() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Grant);
        p.payee = LIB_A;
        p.beneficiary = stranger;
        vm.expectRevert(CommitmentEngine.InvalidAction.selector);
        _create(bMaint, p, 1 ether);
    }

    function test_RevertWhen_ConditionPluginIsNotAllowListed() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        p.condition = makeAddr("evilPlugin");
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.ConditionNotAllowed.selector, p.condition));
        _create(bMaint, p, 1 ether);
    }

    function test_RevertWhen_ConditionConfigIsMalformed() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        p.config = abi.encode(uint256(9), uint256(0));
        vm.expectRevert(CommitmentEngine.InvalidConfig.selector);
        _create(bMaint, p, 1 ether);
    }

    function test_DelistedPluginMakesCommitmentUnexecutableButRefundable() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        engine.setConditionAllowed(address(severityCondition), false);
        _publishRelease(Severity.Critical);
        assertEq(uint8(_status(id)), uint8(Status.Open), "a de-listed plugin never fires");

        vm.warp(block.timestamp + 31 days);
        vm.prank(bMaint);
        engine.refund(id);
        assertEq(vault.pendingOf(bMaint), 1 ether);
    }

    function test_OnlyAdminManagesAllowList() public {
        vm.expectRevert();
        vm.prank(stranger);
        engine.setConditionAllowed(stranger, true);
    }

    function test_OnlyAdapterMayNotify() public {
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotEventSource.selector, stranger));
        vm.prank(stranger);
        engine.notify(bytes32(uint256(1)));
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// @dev A 1 ETH bounty owned by B that a critical release has already triggered.
    function _triggeredBounty() private returns (uint256 id) {
        id = _releaseBounty(Severity.Major, 1 ether);
        _publishRelease(Severity.Critical);
    }

    // Re-declared so `vm.expectEmit` can name them.
    event CommitmentTriggered(uint256 indexed id, uint256 depth);
    event CommitmentExecuted(uint256 indexed id, address indexed recipient, uint256 amount, uint256 depth);
    event CommitmentSkipped(uint256 indexed id, SkipReason reason);
    event FixSubmitted(uint256 indexed id, address indexed claimant, bytes32 prRef);
}
