// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {ActionTrampoline} from "../src/ActionTrampoline.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {IGrantHook} from "../src/interfaces/IGrantHook.sol";
import {ActionKind, CreateParams, EventKind, Severity, Status} from "../src/Types.sol";

contract RecordingHook is IGrantHook {
    uint256 public calls;
    uint256 public lastId;
    address public lastBeneficiary;
    uint256 public lastAmount;

    function onGrantPaid(uint256 id, address beneficiary, uint256 amount) external {
        ++calls;
        (lastId, lastBeneficiary, lastAmount) = (id, beneficiary, amount);
    }
}

contract RevertingHook is IGrantHook {
    function onGrantPaid(uint256, address, uint256) external pure {
        revert("hook says no");
    }
}

contract GasBurnerHook is IGrantHook {
    uint256 public sink;

    function onGrantPaid(uint256, address, uint256) external {
        while (true) {
            ++sink; // runs until the trampoline's gas limit stops it
        }
    }
}

contract BigReturnHook {
    fallback() external {
        assembly {
            return(0, 0x10000) // 64 KiB of return data
        }
    }
}

/// @dev Tries to re-enter the engine and the vault from inside a hook.
contract ReentrantHook is IGrantHook {
    CommitmentEngine public immutable engine;
    bool public reentryBlocked;

    constructor(CommitmentEngine engine_) {
        engine = engine_;
    }

    function onGrantPaid(uint256 id, address, uint256) external {
        try engine.execute(id, "") {}
        catch {
            reentryBlocked = true;
        }
    }
}

/// @notice Grant hooks run through the trampoline: gas-limited, return-capped, unable to
///         target the system, and never able to block a payout.
contract ActionTrampolineTest is Base {
    function test_HookReceivesPayoutDetails() public {
        RecordingHook hook = new RecordingHook();
        uint256 id = _hookedGrant(address(hook));

        vm.expectEmit(true, true, false, true, address(engine));
        emit HookCalled(id, address(hook), true);
        _publishRelease(Severity.Critical);

        assertEq(hook.calls(), 1);
        assertEq(hook.lastId(), id);
        assertEq(hook.lastBeneficiary(), libA);
        assertEq(hook.lastAmount(), 0.1 ether);
        assertEq(vault.pendingOf(libA), 0.1 ether);
    }

    function test_RevertingHookDoesNotBlockPayout() public {
        uint256 id = _hookedGrant(address(new RevertingHook()));

        vm.expectEmit(true, true, false, true, address(engine));
        emit HookCalled(id, engine.hookOf(id), false);
        _publishRelease(Severity.Critical);

        assertEq(uint8(_status(id)), uint8(Status.Executed));
        assertEq(vault.pendingOf(libA), 0.1 ether, "still paid");
    }

    function test_GasBurningHookIsCappedAndPayoutProceeds() public {
        uint256 id = _hookedGrant(address(new GasBurnerHook()));
        uint256 gasBefore = gasleft();
        _publishRelease(Severity.Critical);

        assertLt(gasBefore - gasleft(), 1_000_000, "the hook could not burn the whole transaction");
        assertEq(uint8(_status(id)), uint8(Status.Executed));
    }

    function test_HugeReturnDataIsCapped() public {
        address big = address(new BigReturnHook());
        vm.prank(address(engine));
        (bool ok, bytes memory ret) = trampoline.forward(big, 100_000, "");

        assertTrue(ok);
        assertEq(ret.length, trampoline.MAX_RETURN_BYTES());
    }

    function test_ReentrantHookCannotCallBackIntoTheEngine() public {
        ReentrantHook hook = new ReentrantHook(engine);
        uint256 id = _hookedGrant(address(hook));
        _publishRelease(Severity.Critical);

        assertTrue(hook.reentryBlocked(), "the engine's reentrancy guard held");
        assertEq(uint8(_status(id)), uint8(Status.Executed));
    }

    function test_RevertWhen_TargetIsTheEngineVaultOrTrampoline() public {
        vm.startPrank(address(engine));
        vm.expectRevert(abi.encodeWithSelector(ActionTrampoline.ForbiddenTarget.selector, address(engine)));
        trampoline.forward(address(engine), 100_000, "");
        vm.expectRevert(abi.encodeWithSelector(ActionTrampoline.ForbiddenTarget.selector, address(vault)));
        trampoline.forward(address(vault), 100_000, "");
        vm.expectRevert(abi.encodeWithSelector(ActionTrampoline.ForbiddenTarget.selector, address(trampoline)));
        trampoline.forward(address(trampoline), 100_000, "");
        vm.stopPrank();
    }

    function test_RevertWhen_CallerIsNotTheEngine() public {
        address target = address(new RecordingHook());
        vm.expectRevert(ActionTrampoline.NotEngine.selector);
        vm.prank(stranger);
        trampoline.forward(target, 100_000, "");
    }

    function test_RevertWhen_NotEnoughGasToHonourTheLimit() public {
        // Starving the call of gas would make a healthy hook fail silently, so it reverts instead.
        address target = address(new RecordingHook());
        vm.prank(address(engine));
        vm.expectPartialRevert(ActionTrampoline.InsufficientGas.selector);
        trampoline.forward{gas: 60_000}(target, 100_000, "");
    }

    function test_EngineCanOnlyBeBoundOnceByAdmin() public {
        vm.expectRevert(ActionTrampoline.AlreadyBound.selector);
        trampoline.bindEngine(address(engine));

        vm.expectRevert(ActionTrampoline.NotAdmin.selector);
        vm.prank(stranger);
        trampoline.bindEngine(address(engine));
    }

    function test_HookOnlyAllowedOnGrants() public {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Major, ActionKind.Bounty);
        p.hook = address(new RecordingHook());
        vm.expectRevert(CommitmentEngine.InvalidAction.selector);
        _create(bMaint, p, 1 ether);
    }

    // ------------------------------------------------------------------

    /// @dev B's 0.1 ETH grant to the lib-a maintainer, with a hook, firing on any release.
    function _hookedGrant(address hook) private returns (uint256 id) {
        CreateParams memory p = _onEvent(PROJECT_B, EventKind.Release, Severity.Patch, ActionKind.Grant);
        p.payee = LIB_A;
        p.beneficiary = libA;
        p.hook = hook;
        id = _create(bMaint, p, 0.1 ether);
        vm.prank(libA);
        engine.approveSubscriber(id);
    }

    event HookCalled(uint256 indexed id, address indexed hook, bool ok);
}
