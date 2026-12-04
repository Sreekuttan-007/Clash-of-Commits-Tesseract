// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {MaintainerApprovalCondition} from "../src/conditions/MaintainerApprovalCondition.sol";
import {ActionKind, Commitment, CreateParams, EventKind, Severity, Status} from "../src/Types.sol";

/// @notice CVE circuit breaker: a security advisory pauses grants that pay the affected
///         upstream, lends their escrow to a patch bounty, and resumes them once the patch
///         is approved. Demo ids: #2 and #3 are grants to lib-a, #4 is the patch bounty.
contract CircuitBreakerTest is Base {
    function setUp() public override {
        super.setUp();
        _createDemo();
    }

    // ------------------------------------------------------------------
    // Pause and redirect
    // ------------------------------------------------------------------

    function test_AdvisoryPausesGrantsAndRedirectsEscrowToPatchBounty() public {
        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentPaused(2, 4, 0.1 ether);
        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentPaused(3, 4, 0.02 ether);
        _publishAdvisory();

        assertEq(uint8(_status(4)), uint8(Status.Triggered), "patch bounty open for claims");
        assertEq(uint8(_status(2)), uint8(Status.Paused));
        assertEq(uint8(_status(3)), uint8(Status.Paused));

        // The reward target is 0.12 ETH: grant #2 lends all 0.1, grant #3 lends the 0.02 still needed.
        assertEq(vault.escrowOf(4), 0.12 ether);
        assertEq(vault.escrowOf(2), 0);
        assertEq(vault.escrowOf(3), 0.03 ether);
        assertEq(engine.getCommitment(2).amount, 0);
        assertEq(engine.getCommitment(3).amount, 0.03 ether);
        _assertSolvent();
    }

    function test_ReleaseDoesNotEngageTheBreaker() public {
        _publishRelease(Severity.Critical);
        assertEq(uint8(_status(2)), uint8(Status.Open));
        assertEq(uint8(_status(4)), uint8(Status.Open), "advisory commitments ignore releases");
    }

    function test_GrantsPayingOtherProjectsAreNotPaused() public {
        // B also funds project C; an advisory in lib-a must not touch that.
        CreateParams memory p = _onParent(PROJECT_B, 0, ActionKind.Grant, cMaint);
        p.payee = PROJECT_C;
        uint256 id = _create(bMaint, p, 0.2 ether);

        _publishAdvisory();
        assertEq(uint8(_status(id)), uint8(Status.Open));
        assertEq(vault.escrowOf(id), 0.2 ether);
    }

    function test_PatchBountyTriggeredByReleaseDoesNotPauseAnything() public {
        CreateParams memory p = _onEvent(PROJECT_C, EventKind.Release, Severity.Major, ActionKind.PatchBounty);
        p.reward = 0.05 ether;
        uint256 id = _create(cMaint, p, 0.05 ether);
        vm.prank(libA);
        engine.approveSubscriber(id);

        _publishRelease(Severity.Critical);
        assertEq(uint8(_status(id)), uint8(Status.Triggered));
        assertEq(uint8(_status(2)), uint8(Status.Open), "only an advisory can pause grants");
    }

    function test_SelfFundedPatchBountyPausesGrantsButBorrowsNothing() public {
        vm.prank(cMaint);
        engine.cancel(4); // retire the unfunded demo bounty

        CreateParams memory p = _onEvent(PROJECT_C, EventKind.Advisory, Severity.Critical, ActionKind.PatchBounty);
        p.reward = 0.12 ether;
        uint256 funded = _create(cMaint, p, 0.12 ether);
        vm.prank(libA);
        engine.approveSubscriber(funded);

        _publishAdvisory();
        assertEq(vault.escrowOf(funded), 0.12 ether, "no loan needed");
        assertEq(uint8(_status(2)), uint8(Status.Paused), "grants still pause while the CVE is open");
        assertEq(vault.escrowOf(2), 0.1 ether, "but keep their escrow");
    }

    // ------------------------------------------------------------------
    // Resume
    // ------------------------------------------------------------------

    function test_ApprovedPatchPaysContributorAndResumesGrants() public {
        _publishAdvisory();
        _submit(4, contributor);

        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentDrained(2, 4);
        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentResumed(3, 4);
        _approve(4, libA); // the patched upstream's maintainer approves

        assertEq(vault.pendingOf(contributor), 0.12 ether);
        assertEq(uint8(_status(4)), uint8(Status.Executed));
        assertEq(uint8(_status(2)), uint8(Status.Drained), "fully lent, nothing left to resume");
        assertEq(uint8(_status(3)), uint8(Status.Open), "resumes with what is left");
        assertEq(engine.getCommitment(3).amount, 0.03 ether);
        _assertSolvent();
    }

    function test_ResumedGrantFiresAfterItsParentRuns() public {
        _publishAdvisory();
        _fixAndApprove(4, libA);

        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);
        _fixAndApprove(1, cMaint); // runs #1, whose dependent #3 is the resumed grant

        assertEq(uint8(_status(3)), uint8(Status.Executed));
        assertEq(vault.pendingOf(libA), 0.03 ether, "only the unlent remainder is paid");
        assertEq(vault.pendingOf(contributor), 0.12 ether + 1 ether + 0.5 ether);
        _assertSolvent();
    }

    function test_GrantsStayPausedWhileTheirParentsRun() public {
        _publishAdvisory();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);

        assertEq(uint8(_status(2)), uint8(Status.Paused), "no payout to a project with an open CVE");
        assertEq(vault.pendingOf(libA), 0);
        assertEq(uint8(_status(1)), uint8(Status.Triggered), "unrelated dependents are unaffected");
    }

    function test_ResumedGrantWhoseParentAlreadyRanFiresImmediately() public {
        _publishAdvisory();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);
        _fixAndApprove(1, cMaint); // #3 skipped: paused

        assertEq(uint8(_status(3)), uint8(Status.Paused));
        _submit(4, contributor);
        vm.expectEmit(true, true, false, true, address(engine));
        emit CommitmentResumed(3, 4);
        _approve(4, libA); // resumes #3, which catches up in the same transaction

        assertEq(uint8(_status(3)), uint8(Status.Executed));
        assertEq(vault.pendingOf(libA), 0.03 ether);
    }

    function test_RevertWhen_NonUpstreamMaintainerApprovesPatch() public {
        _publishAdvisory();
        _submit(4, contributor);

        // B and C only depend on lib-a; they cannot approve a patch to it.
        vm.expectRevert(abi.encodeWithSelector(MaintainerApprovalCondition.NotAuthorizedApprover.selector, 4, cMaint));
        _approve(4, cMaint);
    }

    // ------------------------------------------------------------------
    // Money safety
    // ------------------------------------------------------------------

    function test_ExpiredPatchBountyReturnsBorrowedEscrowToGrants() public {
        _publishAdvisory();

        vm.warp(block.timestamp + 31 days);
        vm.prank(cMaint);
        engine.refund(4);

        assertEq(uint8(_status(4)), uint8(Status.Refunded));
        assertEq(vault.pendingOf(cMaint), 0, "the patch owner funded nothing, so gets nothing");
        assertEq(vault.escrowOf(2), 0.1 ether, "the lent escrow went back to the grants");
        assertEq(vault.escrowOf(3), 0.05 ether);
        assertEq(uint8(_status(2)), uint8(Status.Open), "and they are re-armed");
        _assertSolvent();
    }

    function test_PatchRefundDoesNotStealBorrowedFunds() public {
        // A patch bounty that is partly self-funded and expires before the grants do.
        CreateParams memory patch = _onEvent(PROJECT_C, EventKind.Advisory, Severity.Critical, ActionKind.PatchBounty);
        patch.reward = 0.3 ether;
        patch.expiry = uint40(block.timestamp + 10 days);
        uint256 id = _create(cMaint, patch, 0.05 ether);
        vm.prank(libA);
        engine.approveSubscriber(id);
        // Retire the demo's own patch bounty so only the short-lived one borrows.
        vm.prank(cMaint);
        engine.cancel(4);

        _publishAdvisory();
        assertEq(vault.escrowOf(id), 0.15 ether + 0.05 ether, "own 0.05 plus both grants (0.1 + 0.05)");

        vm.warp(block.timestamp + 11 days);
        vm.prank(cMaint);
        engine.refund(id);

        assertEq(vault.pendingOf(cMaint), 0.05 ether, "the owner recovers only its own 0.05");
        assertEq(vault.escrowOf(2), 0.1 ether);
        assertEq(vault.escrowOf(3), 0.05 ether);
        assertEq(uint8(_status(2)), uint8(Status.Open));
        _assertSolvent();
    }

    function test_PausedGrantRefundReturnsWhatItLent() public {
        _publishAdvisory();
        assertEq(uint8(_status(2)), uint8(Status.Paused));

        // The grant expires while paused and the patch bounty is still unpaid: its funder
        // must get back both the remainder and the loan.
        vm.warp(block.timestamp + 31 days);
        vm.prank(bMaint);
        engine.refund(2);

        assertEq(vault.pendingOf(bMaint), 0.1 ether, "B recovers its full 0.1 ETH");
        assertEq(uint8(_status(2)), uint8(Status.Refunded));
        assertEq(vault.escrowOf(4), 0.02 ether, "the patch bounty keeps only what grant #3 lent");
        _assertSolvent();
    }

    function test_CancelledGrantIsNotPaused() public {
        vm.prank(bMaint);
        engine.cancel(2);
        _publishAdvisory();

        assertEq(uint8(_status(2)), uint8(Status.Refunded));
        assertEq(uint8(_status(3)), uint8(Status.Paused));
        assertEq(vault.escrowOf(4), 0.05 ether, "only grant #3 is left to lend, so the reward is short");
        assertEq(vault.escrowOf(3), 0);
    }

    // ------------------------------------------------------------------

    function _assertSolvent() private view {
        assertGe(address(vault).balance, vault.totalEscrowed() + vault.totalPending(), "vault is solvent");
    }

    event CommitmentPaused(uint256 indexed id, uint256 indexed patchId, uint256 redirected);
    event CommitmentResumed(uint256 indexed id, uint256 indexed patchId);
    event CommitmentDrained(uint256 indexed id, uint256 indexed patchId);
}
