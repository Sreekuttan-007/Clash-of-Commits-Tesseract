// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {Base} from "./Base.t.sol";
import {EventKind, PreviewStep, Severity, SkipReason, Status, StepKind} from "../src/Types.sol";

/// @notice The Blast Radius preview must equal what actually happens: same commitments, same
///         order, same ETH. Each test previews a hypothetical event, then runs the real flow
///         (the event, then every triggered bounty approved in order) and compares the
///         engine's emitted logs with the preview.
contract BlastRadiusTest is Base {
    struct Observed {
        uint256 id;
        StepKind kind;
        uint256 amount;
        uint256 depth;
        SkipReason reason;
    }

    bytes32 private constant TRIGGERED = keccak256("CommitmentTriggered(uint256,uint256)");
    bytes32 private constant EXECUTED = keccak256("CommitmentExecuted(uint256,address,uint256,uint256)");
    bytes32 private constant SKIPPED = keccak256("CommitmentSkipped(uint256,uint8)");
    bytes32 private constant PAUSED = keccak256("CommitmentPaused(uint256,uint256,uint256)");
    bytes32 private constant RESUMED = keccak256("CommitmentResumed(uint256,uint256)");
    bytes32 private constant DRAINED = keccak256("CommitmentDrained(uint256,uint256)");

    // ------------------------------------------------------------------
    // Preview == reality
    // ------------------------------------------------------------------

    function test_ReleasePreviewMatchesActualExecution() public {
        _createDemo();
        (PreviewStep[] memory steps, uint256 totalWei, bool truncated) =
            blast.preview(LIB_A, EventKind.Release, Severity.Critical);
        assertFalse(truncated);

        vm.recordLogs();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);
        _fixAndApprove(1, cMaint);
        Observed[] memory actual = _observe(vm.getRecordedLogs());

        _assertEqual(steps, actual);
        assertEq(totalWei, 1.65 ether, "1 + 0.5 bounties, 0.1 + 0.05 grants");
        assertEq(totalWei, vault.totalPending(), "preview total equals ETH actually credited");
    }

    function test_AdvisoryPreviewMatchesActualExecution() public {
        _createDemo();
        (PreviewStep[] memory steps, uint256 totalWei,) = blast.preview(LIB_A, EventKind.Advisory, Severity.Critical);

        vm.recordLogs();
        _publishAdvisory();
        _fixAndApprove(4, libA);
        Observed[] memory actual = _observe(vm.getRecordedLogs());

        _assertEqual(steps, actual);
        assertEq(totalWei, 0.12 ether, "the patch reward, funded by the paused grants");
        assertEq(totalWei, vault.totalPending());
    }

    function test_PreviewMatchesWhenParentsRunWhileGrantsArePaused() public {
        _createDemo();
        _publishAdvisory(); // grants #2 and #3 are now paused
        (PreviewStep[] memory steps, uint256 totalWei,) = blast.preview(LIB_A, EventKind.Release, Severity.Critical);

        vm.recordLogs();
        _publishRelease(Severity.Critical);
        _fixAndApprove(0, bMaint);
        _fixAndApprove(1, cMaint);
        Observed[] memory actual = _observe(vm.getRecordedLogs());

        _assertEqual(steps, actual);
        assertEq(totalWei, 1.5 ether, "paused grants do not pay");
    }

    function test_PreviewMatchesDepthCappedChain() public {
        _grantChain(7);
        (PreviewStep[] memory steps, uint256 totalWei,) = blast.preview(LIB_A, EventKind.Release, Severity.Minor);

        vm.recordLogs();
        _publishRelease(Severity.Minor);
        Observed[] memory actual = _observe(vm.getRecordedLogs());

        _assertEqual(steps, actual);
        assertEq(steps.length, 6, "five executed plus the one skipped at the depth cap");
        assertEq(uint8(steps[5].reason), uint8(SkipReason.DepthLimit));
        assertEq(totalWei, 5 * 0.01 ether);
    }

    function test_PreviewMatchesExpiredCommitments() public {
        _createDemo();
        vm.warp(block.timestamp + 31 days);
        (PreviewStep[] memory steps, uint256 totalWei,) = blast.preview(LIB_A, EventKind.Release, Severity.Critical);

        vm.recordLogs();
        _publishRelease(Severity.Critical);
        Observed[] memory actual = _observe(vm.getRecordedLogs());

        _assertEqual(steps, actual);
        assertEq(totalWei, 0);
        assertEq(uint8(steps[0].reason), uint8(SkipReason.Expired));
    }

    // ------------------------------------------------------------------
    // Preview content
    // ------------------------------------------------------------------

    function test_ReleaseBelowThresholdPreviewsNothingFiring() public {
        _createDemo();
        (PreviewStep[] memory steps, uint256 totalWei,) = blast.preview(LIB_A, EventKind.Release, Severity.Minor);

        assertEq(totalWei, 0);
        for (uint256 i; i < steps.length; ++i) {
            assertEq(uint8(steps[i].kind), uint8(StepKind.Skipped));
            assertEq(uint8(steps[i].reason), uint8(SkipReason.ConditionNotMet));
        }
    }

    function test_PreviewReportsCascadeOrderAndDepth() public {
        _createDemo();
        (PreviewStep[] memory steps,,) = blast.preview(LIB_A, EventKind.Release, Severity.Critical);

        // #0 triggers; #4 is an advisory subscriber and is skipped; then the approvals ripple.
        uint256[7] memory ids = [uint256(0), 4, 0, 1, 2, 1, 3];
        StepKind[7] memory kinds = [
            StepKind.Triggered,
            StepKind.Skipped,
            StepKind.Executed,
            StepKind.Triggered,
            StepKind.Executed,
            StepKind.Executed,
            StepKind.Executed
        ];
        assertEq(steps.length, 7);
        for (uint256 i; i < 7; ++i) {
            assertEq(steps[i].id, ids[i], "order");
            assertEq(uint8(steps[i].kind), uint8(kinds[i]), "kind");
        }
        assertEq(steps[4].depth, 1, "B's grant fires one level below the bounty");
        assertEq(steps[6].depth, 1);
    }

    function test_PreviewOfEmptyUpstreamIsEmpty() public view {
        (PreviewStep[] memory steps, uint256 totalWei, bool truncated) =
            blast.preview(PROJECT_C, EventKind.Release, Severity.Critical);
        assertEq(steps.length, 0);
        assertEq(totalWei, 0);
        assertFalse(truncated);
    }

    function test_PreviewChangesNoState() public {
        _createDemo();
        uint256 escrowed = vault.totalEscrowed();
        blast.preview(LIB_A, EventKind.Advisory, Severity.Critical);
        assertEq(vault.totalEscrowed(), escrowed);
        assertEq(uint8(_status(2)), uint8(Status.Open), "grants still open");
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// @dev Reads the engine's lifecycle events, in order, into comparable records.
    function _observe(Vm.Log[] memory logs) private view returns (Observed[] memory out) {
        Observed[] memory buffer = new Observed[](logs.length);
        uint256 n;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(engine)) continue;
            bytes32 topic = logs[i].topics[0];
            uint256 id = uint256(logs[i].topics[1]);
            Observed memory o;
            o.id = id;

            if (topic == TRIGGERED) {
                o.kind = StepKind.Triggered;
                o.depth = abi.decode(logs[i].data, (uint256));
            } else if (topic == EXECUTED) {
                o.kind = StepKind.Executed;
                (o.amount, o.depth) = abi.decode(logs[i].data, (uint256, uint256));
            } else if (topic == SKIPPED) {
                o.kind = StepKind.Skipped;
                o.reason = SkipReason(abi.decode(logs[i].data, (uint8)));
            } else if (topic == PAUSED) {
                o.kind = StepKind.Paused;
                o.amount = abi.decode(logs[i].data, (uint256));
            } else if (topic == RESUMED) {
                o.kind = StepKind.Resumed;
            } else if (topic == DRAINED) {
                o.kind = StepKind.Drained;
            } else {
                continue;
            }
            buffer[n++] = o;
        }
        out = new Observed[](n);
        for (uint256 i; i < n; ++i) {
            out[i] = buffer[i];
        }
    }

    function _assertEqual(PreviewStep[] memory steps, Observed[] memory actual) private pure {
        assertEq(steps.length, actual.length, "same number of steps");
        for (uint256 i; i < steps.length; ++i) {
            assertEq(steps[i].id, actual[i].id, "same commitment");
            assertEq(uint8(steps[i].kind), uint8(actual[i].kind), "same outcome");
            if (steps[i].kind == StepKind.Skipped) {
                assertEq(uint8(steps[i].reason), uint8(actual[i].reason), "same skip reason");
            }
            if (steps[i].kind == StepKind.Executed || steps[i].kind == StepKind.Paused) {
                assertEq(steps[i].amount, actual[i].amount, "same ETH");
            }
            if (steps[i].kind == StepKind.Executed || steps[i].kind == StepKind.Triggered) {
                assertEq(steps[i].depth, actual[i].depth, "same cascade depth");
            }
        }
    }
}
