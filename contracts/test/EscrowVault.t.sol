// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {Base} from "./Base.t.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EscrowVault} from "../src/EscrowVault.sol";
import {MaintainerApprovalCondition} from "../src/conditions/MaintainerApprovalCondition.sol";
import {ActionKind, CreateParams, EventKind, Severity, Status} from "../src/Types.sol";

/// @dev A claimant that tries to re-enter `withdraw` from its receive function.
contract ReentrantClaimant {
    EscrowVault public immutable vault;
    uint256 public attempts;

    constructor(EscrowVault vault_) {
        vault = vault_;
    }

    function submit(CommitmentEngine engine, uint256 id) external {
        engine.submitFix(id, keccak256("pr"));
    }

    function pull() external {
        vault.withdraw();
    }

    receive() external payable {
        ++attempts;
        vault.withdraw(); // second withdrawal while the first is in flight
    }
}

/// @notice Escrow solvency: the vault always holds at least what it owes, money moves only
///         through the engine, and withdrawals cannot be re-entered.
contract EscrowVaultTest is Base {
    function test_OnlyEngineMovesMoney() public {
        vm.deal(stranger, 1 ether);
        vm.startPrank(stranger);
        vm.expectRevert(EscrowVault.NotEngine.selector);
        vault.deposit{value: 1 ether}(0);
        vm.expectRevert(EscrowVault.NotEngine.selector);
        vault.credit(0, stranger, 1);
        vm.expectRevert(EscrowVault.NotEngine.selector);
        vault.redirect(0, 1, 1);
        vm.stopPrank();
    }

    function test_EngineCanOnlyBeBoundOnceByAdmin() public {
        vm.expectRevert(EscrowVault.AlreadyBound.selector);
        vault.bindEngine(address(engine));

        vm.expectRevert(EscrowVault.NotAdmin.selector);
        vm.prank(stranger);
        vault.bindEngine(address(engine));
    }

    function test_EngineAndPluginsHoldNoFunds() public {
        _createDemo();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);

        assertEq(address(engine).balance, 0);
        assertEq(address(approvalCondition).balance, 0);
        assertEq(address(severityCondition).balance, 0);
        assertEq(address(trampoline).balance, 0);
        assertGe(address(vault).balance, vault.totalEscrowed() + vault.totalPending());
    }

    function test_RevertWhen_ReenteringWithdraw() public {
        ReentrantClaimant attacker = new ReentrantClaimant(vault);
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        _publishRelease(Severity.Critical);

        vm.prank(address(attacker));
        engine.submitFix(id, keccak256("pr"));
        _approve(id, bMaint);
        assertEq(vault.pendingOf(address(attacker)), 1 ether);

        vm.expectRevert(EscrowVault.TransferFailed.selector);
        attacker.pull();

        // The failed withdrawal rolled back; nothing was lost or double-spent.
        assertEq(vault.pendingOf(address(attacker)), 1 ether);
        assertEq(address(vault).balance, 1 ether);
    }

    function test_RevertWhen_RecipientRejectsEther() public {
        address rejecting = address(this); // this test contract has no receive function
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        _publishRelease(Severity.Critical);
        vm.prank(rejecting);
        engine.submitFix(id, keccak256("pr"));
        _approve(id, bMaint);

        vm.expectRevert(EscrowVault.TransferFailed.selector);
        vault.withdraw();
        assertEq(vault.pendingOf(rejecting), 1 ether, "funds stay claimable");
    }

    // ------------------------------------------------------------------
    // Fuzz
    // ------------------------------------------------------------------

    function testFuzz_EscrowAlwaysCoversCredits(uint96 amount, uint96 grant) public {
        amount = uint96(bound(amount, 1, 50 ether));
        grant = uint96(bound(grant, 1, 50 ether));

        uint256 bounty = _releaseBounty(Severity.Major, amount);
        uint256 dependent = _create(bMaint, _onParent(PROJECT_B, bounty, ActionKind.Grant, libA), grant);
        assertEq(vault.totalEscrowed(), uint256(amount) + grant);

        _publishRelease(Severity.Critical);
        _fixAndApprove(bounty, bMaint);

        assertEq(uint8(_status(dependent)), uint8(Status.Executed));
        assertEq(vault.pendingOf(contributor), amount);
        assertEq(vault.pendingOf(libA), grant);
        assertEq(vault.totalEscrowed(), 0);
        assertGe(address(vault).balance, vault.totalPending(), "the vault covers every credit");

        vm.prank(contributor);
        vault.withdraw();
        vm.prank(libA);
        vault.withdraw();
        assertEq(address(vault).balance, 0, "paid out exactly what was deposited");
    }

    function testFuzz_RefundsOnlyWorkAfterExpiry(uint256 elapsed) public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        uint256 expiry = engine.getCommitment(id).expiry;
        elapsed = bound(elapsed, 0, 90 days);
        vm.warp(block.timestamp + elapsed);

        vm.prank(bMaint);
        if (block.timestamp < expiry) {
            vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotExpired.selector, id));
            engine.refund(id);
            assertEq(vault.pendingOf(bMaint), 0);
        } else {
            engine.refund(id);
            assertEq(vault.pendingOf(bMaint), 1 ether);
        }
    }

    function testFuzz_ExecutedCommitmentCanNeverBeRefunded(uint256 elapsed) public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        _publishRelease(Severity.Critical);
        _fixAndApprove(id, bMaint);

        vm.warp(block.timestamp + bound(elapsed, 0, 365 days));
        vm.prank(bMaint);
        vm.expectRevert();
        engine.refund(id);
    }
}

/// @notice Stateful fuzzing of the whole money flow. The test contract is its own handler:
///         the fuzzer calls the `h_*` functions in random order with random arguments.
contract EscrowInvariantTest is Base {
    address[] private actors;
    uint256 private ghostDeposited;
    uint256 private ghostWithdrawn;

    function setUp() public override {
        super.setUp();
        actors.push(bMaint);
        actors.push(cMaint);
        actors.push(libA);
        actors.push(contributor);

        bytes4[] memory selectors = new bytes4[](8);
        selectors[0] = this.h_createGrant.selector;
        selectors[1] = this.h_createBounty.selector;
        selectors[2] = this.h_publishRelease.selector;
        selectors[3] = this.h_publishAdvisory.selector;
        selectors[4] = this.h_fixAndApprove.selector;
        selectors[5] = this.h_warp.selector;
        selectors[6] = this.h_refundOrCancel.selector;
        selectors[7] = this.h_withdraw.selector;
        targetSelector(StdInvariant.FuzzSelector({addr: address(this), selectors: selectors}));
        targetContract(address(this));
    }

    function h_createGrant(uint96 amount, bool cascade) external {
        amount = uint96(bound(amount, 1, 5 ether));
        uint256 count = engine.commitmentCount();
        CreateParams memory p = cascade && count > 0
            ? _onParent(PROJECT_B, count - 1, ActionKind.Grant, libA)
            : _onEvent(PROJECT_B, EventKind.Release, Severity.Minor, ActionKind.Grant);
        p.payee = LIB_A;
        p.beneficiary = libA;
        _tryCreate(p, amount);
    }

    function h_createBounty(uint96 amount, bool advisoryPatch) external {
        amount = uint96(bound(amount, 1, 5 ether));
        CreateParams memory p = advisoryPatch
            ? _onEvent(PROJECT_C, EventKind.Advisory, Severity.Critical, ActionKind.PatchBounty)
            : _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        if (advisoryPatch) p.reward = uint96(bound(amount, 1, 6 ether));
        if (advisoryPatch) p.reward = p.reward < amount ? amount : p.reward;
        _tryCreate(p, amount);
    }

    function h_publishRelease(uint8 severity) external {
        _publish(EventKind.Release, REPO_A, Severity(bound(severity, 0, 3)));
    }

    function h_publishAdvisory() external {
        _publishAdvisory();
    }

    function h_fixAndApprove(uint256 seed) external {
        uint256 count = engine.commitmentCount();
        if (count == 0) return;
        uint256 id = seed % count;
        if (_status(id) != Status.Triggered || block.timestamp >= engine.getCommitment(id).expiry) return;

        _submit(id, contributor);
        address approver = engine.approverProject(id) == LIB_A
            ? libA
            : engine.getCommitment(id).projectId == PROJECT_B ? bMaint : cMaint;
        _approve(id, approver);
    }

    function h_warp(uint32 secs) external {
        vm.warp(block.timestamp + bound(secs, 0, 20 days));
    }

    function h_refundOrCancel(uint256 seed, bool cancel) external {
        uint256 count = engine.commitmentCount();
        if (count == 0) return;
        uint256 id = seed % count;
        address funder = engine.getCommitment(id).funder;
        vm.prank(funder);
        if (cancel) {
            try engine.cancel(id) {} catch {}
        } else {
            try engine.refund(id) {} catch {}
        }
    }

    function h_withdraw(uint256 seed) external {
        address actor = actors[seed % actors.length];
        uint256 owed = vault.pendingOf(actor);
        vm.prank(actor);
        try vault.withdraw() {
            ghostWithdrawn += owed;
        } catch {}
    }

    /// @dev The vault always holds at least what it owes.
    function invariant_VaultIsSolvent() public view {
        assertGe(address(vault).balance, vault.totalEscrowed() + vault.totalPending());
    }

    /// @dev Pending withdrawals are fully backed.
    function invariant_BalanceCoversPendingWithdrawals() public view {
        assertGe(address(vault).balance, vault.totalPending());
    }

    /// @dev Per-commitment escrow adds up to the total.
    function invariant_EscrowLedgerAddsUp() public view {
        uint256 sum;
        for (uint256 id; id < engine.commitmentCount(); ++id) {
            sum += vault.escrowOf(id);
        }
        assertEq(sum, vault.totalEscrowed());
    }

    /// @dev Every wei deposited is either escrowed, waiting to be withdrawn, or withdrawn.
    function invariant_NoEtherCreatedOrDestroyed() public view {
        assertEq(ghostDeposited, vault.totalEscrowed() + vault.totalPending() + ghostWithdrawn);
    }

    function _tryCreate(CreateParams memory p, uint96 amount) private {
        address owner = p.projectId == PROJECT_B ? bMaint : cMaint;
        vm.deal(owner, owner.balance + amount);
        vm.prank(owner);
        try engine.createCommitment{value: amount}(p) returns (uint256 id) {
            ghostDeposited += amount;
            vm.prank(libA);
            try engine.approveSubscriber(id) {} catch {}
        } catch {}
    }
}
