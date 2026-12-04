// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./Base.t.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {ActionKind, ReleaseKind, Status} from "../src/Types.sol";

/// @notice Feature 1: an upstream release opens an escrowed migration bounty, a contributor
///         submits a fix, an authorised maintainer approves it and the escrow pays out.
contract CommitmentFlowTest is BaseTest {
    bytes32 internal constant PR = keccak256("https://github.com/acme/project-b/pull/42");

    // ----- happy path -----

    function test_CriticalReleaseOpensBountyAndApprovedFixPays() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        assertEq(address(engine).balance, 1 ether, "escrow funded");

        _release(ReleaseKind.Critical);
        assertEq(uint8(_status(id)), uint8(Status.Triggered), "bounty opened");

        vm.prank(contributor);
        engine.submitFix(id, PR);
        assertEq(uint8(_status(id)), uint8(Status.Submitted));
        assertEq(engine.getCommitment(id).beneficiary, contributor);

        vm.prank(bMaintainer);
        engine.approveFix(id);
        assertEq(uint8(_status(id)), uint8(Status.Executed), "paid");
        assertEq(engine.pendingWithdrawals(contributor), 1 ether);

        vm.prank(contributor);
        engine.withdraw();
        assertEq(contributor.balance, 1 ether);
        assertEq(address(engine).balance, 0);
    }

    function test_ReleaseBelowThresholdLeavesCommitmentOpen() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        _release(ReleaseKind.Minor);
        assertEq(uint8(_status(id)), uint8(Status.Open));
    }

    function test_GrantPaysWithoutHumanStep() public {
        uint256 id = _grantOnRelease(bMaintainer, projectB, libMaintainer, 0.2 ether);
        _release(ReleaseKind.Patch);
        assertEq(uint8(_status(id)), uint8(Status.Executed));
        assertEq(engine.pendingWithdrawals(libMaintainer), 0.2 ether);
    }

    function test_RejectedFixReopensBounty() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        _release(ReleaseKind.Major);
        vm.prank(contributor);
        engine.submitFix(id, PR);

        vm.prank(bMaintainer);
        engine.rejectFix(id);

        assertEq(uint8(_status(id)), uint8(Status.Triggered));
        assertEq(engine.getCommitment(id).beneficiary, address(0));
    }

    // ----- creation rules -----

    function test_RevertWhen_NonMaintainerCreatesCommitment() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotMaintainer.selector, projectB, stranger));
        engine.createReleaseCommitment{value: 1 ether}(
            projectB, libA, ReleaseKind.Major, ActionKind.Bounty, address(0), expiry
        );
    }

    function test_RevertWhen_UpstreamIsNotADependency() public {
        vm.prank(bMaintainer);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotADependency.selector, projectB, projectC));
        engine.createReleaseCommitment{value: 1 ether}(
            projectB, projectC, ReleaseKind.Major, ActionKind.Bounty, address(0), expiry
        );
    }

    function test_RevertWhen_NoFundsEscrowed() public {
        vm.prank(bMaintainer);
        vm.expectRevert(CommitmentEngine.InvalidAmount.selector);
        engine.createReleaseCommitment(projectB, libA, ReleaseKind.Major, ActionKind.Bounty, address(0), expiry);
    }

    function test_RevertWhen_BountyNamesBeneficiary() public {
        vm.prank(bMaintainer);
        vm.expectRevert(CommitmentEngine.InvalidBeneficiary.selector);
        engine.createReleaseCommitment{value: 1 ether}(
            projectB, libA, ReleaseKind.Major, ActionKind.Bounty, contributor, expiry
        );
    }

    // ----- approval rules -----

    function test_RevertWhen_NonMaintainerApproves() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        _release(ReleaseKind.Major);
        vm.prank(contributor);
        engine.submitFix(id, PR);

        vm.prank(cMaintainer);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotMaintainer.selector, projectB, cMaintainer));
        engine.approveFix(id);
    }

    function test_RevertWhen_MaintainerApprovesOwnFix() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        _release(ReleaseKind.Major);
        vm.prank(bMaintainer);
        engine.submitFix(id, PR);

        vm.prank(bMaintainer);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.SelfApproval.selector, id));
        engine.approveFix(id);
    }

    function test_RevertWhen_FixSubmittedBeforeTrigger() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        vm.prank(contributor);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Open));
        engine.submitFix(id, PR);
    }

    function test_RevertWhen_ApprovingTwice() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        _release(ReleaseKind.Major);
        _submitAndApprove(id, bMaintainer);

        vm.prank(bMaintainer);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Executed));
        engine.approveFix(id);
    }

    // ----- expiry and refunds -----

    function test_RefundAfterExpiryReturnsEscrow() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        vm.warp(expiry);

        vm.prank(bMaintainer);
        engine.refund(id);
        assertEq(uint8(_status(id)), uint8(Status.Refunded));

        uint256 before = bMaintainer.balance;
        vm.prank(bMaintainer);
        engine.withdraw();
        assertEq(bMaintainer.balance - before, 1 ether);
    }

    function test_ExpiredCommitmentIsSkippedByRelease() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        vm.warp(expiry);
        _release(ReleaseKind.Critical);
        assertEq(uint8(_status(id)), uint8(Status.Open));
    }

    function test_RevertWhen_RefundingExecutedCommitment() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        _release(ReleaseKind.Major);
        _submitAndApprove(id, bMaintainer);
        vm.warp(expiry);

        vm.prank(bMaintainer);
        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.InvalidStatus.selector, id, Status.Executed));
        engine.refund(id);
    }

    function testFuzz_RefundOnlyPossibleAfterExpiry(uint64 elapsed) public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        elapsed = uint64(bound(elapsed, 0, 30 days));
        vm.warp(block.timestamp + elapsed);

        vm.prank(bMaintainer);
        if (block.timestamp < expiry) {
            vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotExpired.selector, id));
        }
        engine.refund(id);
    }

    function testFuzz_EscrowAlwaysCoversCredits(uint96 bounty, uint96 grant) public {
        bounty = uint96(bound(bounty, 1, 10 ether));
        grant = uint96(bound(grant, 1, 10 ether));
        uint256 b = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, bounty);
        _cascade(cMaintainer, projectC, b, ActionKind.Grant, libMaintainer, grant);

        _release(ReleaseKind.Critical);
        _submitAndApprove(b, bMaintainer);

        uint256 credited = engine.pendingWithdrawals(contributor) + engine.pendingWithdrawals(libMaintainer);
        assertEq(credited, uint256(bounty) + grant);
        assertEq(address(engine).balance, credited);
    }

    function test_RevertWhen_WithdrawingNothing() public {
        vm.prank(stranger);
        vm.expectRevert(CommitmentEngine.NothingToWithdraw.selector);
        engine.withdraw();
    }
}
