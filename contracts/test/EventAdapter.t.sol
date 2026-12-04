// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {BaseTest} from "./Base.t.sol";
import {EventAdapter} from "../src/EventAdapter.sol";
import {ReleaseKind, Status} from "../src/Types.sol";

/// @notice The trigger is trustworthy: only fresh, oracle-signed, never-seen events get through.
contract EventAdapterTest is BaseTest {
    function test_SignedEventIsRelayedAndConsumed() public {
        uint256 id = _bountyOnRelease(bMaintainer, projectB, ReleaseKind.Major, 1 ether);
        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Critical);

        vm.prank(stranger); // anyone may submit; the signature is what counts
        adapter.relay(ev, _sign(ev, oracleKey));

        assertTrue(adapter.consumed(ev.eventId));
        assertEq(uint8(_status(id)), uint8(Status.Triggered));
    }

    function test_RevertWhen_EventReplayed() public {
        EventAdapter.UpstreamEvent memory ev = _release(ReleaseKind.Major);
        bytes memory sig = _sign(ev, oracleKey);

        vm.expectRevert(abi.encodeWithSelector(EventAdapter.EventAlreadyConsumed.selector, ev.eventId));
        adapter.relay(ev, sig);
    }

    function test_RevertWhen_SignerIsNotOracle() public {
        uint256 forgerKey = 0xBAD;
        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Critical);

        bytes memory sig = _sign(ev, forgerKey);

        vm.expectRevert(abi.encodeWithSelector(EventAdapter.UntrustedSigner.selector, vm.addr(forgerKey)));
        adapter.relay(ev, sig);
    }

    function test_RevertWhen_PayloadTamperedAfterSigning() public {
        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Patch);
        bytes memory sig = _sign(ev, oracleKey);
        ev.kind = ReleaseKind.Critical; // escalate severity after signing

        vm.expectRevert(); // recovers a different, untrusted address
        adapter.relay(ev, sig);
    }

    function test_RevertWhen_EventTooOld() public {
        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Major);
        bytes memory sig = _sign(ev, oracleKey);
        vm.warp(block.timestamp + adapter.MAX_EVENT_AGE() + 1);

        vm.expectRevert(abi.encodeWithSelector(EventAdapter.StaleEvent.selector, ev.issuedAt));
        adapter.relay(ev, sig);
    }

    function test_RevertWhen_EventFromTheFuture() public {
        EventAdapter.UpstreamEvent memory ev = _event(ReleaseKind.Major);
        ev.issuedAt = uint64(block.timestamp + adapter.MAX_CLOCK_SKEW() + 1);
        bytes memory sig = _sign(ev, oracleKey);

        vm.expectRevert(abi.encodeWithSelector(EventAdapter.StaleEvent.selector, ev.issuedAt));
        adapter.relay(ev, sig);
    }

    function test_RevertWhen_EngineCalledDirectly() public {
        bytes32 adapterRole = engine.ADAPTER_ROLE();
        vm.prank(stranger);
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, adapterRole)
        );
        engine.handleUpstreamEvent(libA, ReleaseKind.Critical, bytes32("forged"));
    }
}
