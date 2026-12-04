// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {CommitmentEngine} from "../src/CommitmentEngine.sol";
import {EventAdapter} from "../src/EventAdapter.sol";
import {EventKind, PollHint, Severity, Status, StoredEvent} from "../src/Types.sol";

/// @notice Trusted EIP-712 relayer: only events signed by an authorised oracle key are
///         accepted, each at most once, before their deadline.
contract EventAdapterTest is Base {
    uint256 internal constant SECP256K1_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

    function test_AcceptsEventSignedByOracleAndStoresIt() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Major);

        vm.expectEmit(true, true, false, true, address(adapter));
        emit EventAdapter.EventAccepted(ev.eventId, REPO_A, EventKind.Release, Severity.Major, ev.commitSha, oracle);
        vm.prank(stranger); // anyone may relay; the signature is the authority
        adapter.submitEvent(ev, _sign(ev, ORACLE_KEY));

        StoredEvent memory stored = adapter.getEvent(ev.eventId);
        assertEq(uint8(stored.severity), uint8(Severity.Major));
        assertEq(stored.repoId, REPO_A);
        assertEq(stored.issuedAt, ev.issuedAt);
    }

    function test_UnknownEventHasZeroIssuedAt() public view {
        assertEq(adapter.getEvent(bytes32(uint256(42))).issuedAt, 0);
    }

    // ------------------------------------------------------------------
    // Rejections
    // ------------------------------------------------------------------

    function test_RevertWhen_SignerIsNotAnOracle() public {
        uint256 forgerKey = 0xBAD;
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        bytes memory signature = _sign(ev, forgerKey);

        vm.expectRevert(abi.encodeWithSelector(EventAdapter.UnauthorizedSigner.selector, vm.addr(forgerKey)));
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_PayloadIsTamperedAfterSigning() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Minor);
        bytes memory signature = _sign(ev, ORACLE_KEY);

        ev.severity = uint8(Severity.Critical); // attacker escalates the severity
        // The recovered address is some unrelated key, which holds no oracle role.
        vm.expectPartialRevert(EventAdapter.UnauthorizedSigner.selector);
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_RepositoryIsSwappedAfterSigning() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_C, Severity.Critical);
        bytes memory signature = _sign(ev, ORACLE_KEY);

        ev.repoId = REPO_A;
        vm.expectPartialRevert(EventAdapter.UnauthorizedSigner.selector);
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_DeadlineHasPassed() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        bytes memory signature = _sign(ev, ORACLE_KEY);

        vm.warp(ev.deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(EventAdapter.DeadlineExpired.selector, ev.deadline));
        adapter.submitEvent(ev, signature);
    }

    function test_AcceptsEventExactlyAtDeadline() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        bytes memory signature = _sign(ev, ORACLE_KEY);
        vm.warp(ev.deadline);
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_EventIsReplayed() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        bytes memory signature = _sign(ev, ORACLE_KEY);
        adapter.submitEvent(ev, signature);

        vm.expectRevert(abi.encodeWithSelector(EventAdapter.EventAlreadyProcessed.selector, ev.eventId));
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_ReplayedWithReencodedSignature() public {
        // Deduplication is by the semantic event id, never by signature bytes: a second valid
        // encoding of the same signature (high-S) must not slip through.
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ORACLE_KEY, adapter.hashEvent(ev));
        adapter.submitEvent(ev, abi.encodePacked(r, s, v));

        bytes memory malleated = abi.encodePacked(r, bytes32(SECP256K1_N - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        vm.expectRevert(
            abi.encodeWithSelector(ECDSA.ECDSAInvalidSignatureS.selector, bytes32(SECP256K1_N - uint256(s)))
        );
        adapter.submitEvent(ev, malleated);
    }

    function test_RevertWhen_SignatureIsForAnotherChain() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        bytes memory signature = _sign(ev, ORACLE_KEY);

        vm.chainId(block.chainid + 1); // the EIP-712 domain includes the chain id
        vm.expectPartialRevert(EventAdapter.UnauthorizedSigner.selector);
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_SignatureIsGarbage() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        vm.expectRevert(abi.encodeWithSelector(ECDSA.ECDSAInvalidSignatureLength.selector, 3));
        adapter.submitEvent(ev, hex"010203");
    }

    function test_RevertWhen_RepositoryIsUnknown() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, 9999, Severity.Critical);
        bytes memory signature = _sign(ev, ORACLE_KEY);
        vm.expectRevert(abi.encodeWithSelector(EventAdapter.UnknownRepository.selector, 9999));
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_EnumFieldsAreOutOfRange() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        ev.severity = 4;
        bytes memory signature = _sign(ev, ORACLE_KEY);
        vm.expectRevert(EventAdapter.InvalidEvent.selector);
        adapter.submitEvent(ev, signature);

        ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        ev.kind = 2;
        signature = _sign(ev, ORACLE_KEY);
        vm.expectRevert(EventAdapter.InvalidEvent.selector);
        adapter.submitEvent(ev, signature);
    }

    function test_RevertWhen_IssuedAtIsZero() public {
        EventAdapter.UpstreamEvent memory ev = _event(EventKind.Release, REPO_A, Severity.Critical);
        ev.issuedAt = 0;
        bytes memory signature = _sign(ev, ORACLE_KEY);
        vm.expectRevert(EventAdapter.InvalidEvent.selector);
        adapter.submitEvent(ev, signature);
    }

    /// @dev Pins the EIP-712 encoding to the relayer's. The same fixed event, chain and
    ///      contract address are hashed in relayer/src/signer.test.ts; both must give this digest.
    function test_DigestMatchesRelayerFixture() public {
        address fixedAdapter = 0x5FbDB2315678afecb367f032d93F642f64180aa3;
        vm.chainId(31337);
        deployCodeTo("EventAdapter.sol:EventAdapter", abi.encode(registry, address(this)), fixedAdapter);

        EventAdapter.UpstreamEvent memory ev = EventAdapter.UpstreamEvent({
            eventId: bytes32(0x1111111111111111111111111111111111111111111111111111111111111111),
            kind: uint8(EventKind.Release),
            repoId: 1001,
            commitSha: bytes32(0xabababababababababababababababababababab000000000000000000000000),
            severity: uint8(Severity.Critical),
            issuedAt: 1_700_000_000,
            deadline: 1_700_000_600
        });
        assertEq(
            EventAdapter(fixedAdapter).hashEvent(ev),
            0xddddebcca5501842c69eda9b13a7df92a579cca6c3135f2ddbb08ddd81271056,
            "digest differs from the relayer's: the typed data definitions have drifted"
        );
    }

    // ------------------------------------------------------------------
    // Key management
    // ------------------------------------------------------------------

    function test_SignerRotation() public {
        uint256 newKey = 0xB0B;
        bytes32 role = adapter.ORACLE_SIGNER_ROLE();

        adapter.grantRole(role, vm.addr(newKey)); // both active during rotation
        EventAdapter.UpstreamEvent memory first = _event(EventKind.Release, REPO_A, Severity.Major);
        adapter.submitEvent(first, _sign(first, newKey));
        EventAdapter.UpstreamEvent memory second = _event(EventKind.Release, REPO_A, Severity.Major);
        adapter.submitEvent(second, _sign(second, ORACLE_KEY));

        adapter.revokeRole(role, oracle); // retire the old key
        EventAdapter.UpstreamEvent memory third = _event(EventKind.Release, REPO_A, Severity.Major);
        bytes memory oldSignature = _sign(third, ORACLE_KEY);
        vm.expectRevert(abi.encodeWithSelector(EventAdapter.UnauthorizedSigner.selector, oracle));
        adapter.submitEvent(third, oldSignature);
    }

    function test_OnlyAdminGrantsOracleRole() public {
        bytes32 role = adapter.ORACLE_SIGNER_ROLE();
        vm.expectRevert();
        vm.prank(stranger);
        adapter.grantRole(role, stranger);
    }

    function test_EngineCanOnlyBeBoundOnce() public {
        vm.expectRevert(EventAdapter.AlreadyBound.selector);
        adapter.bindEngine(engine);
    }

    // ------------------------------------------------------------------
    // The condition plugin re-checks the event on-chain
    // ------------------------------------------------------------------

    function test_OldEventCannotTriggerALaterCommitment() public {
        bytes32 oldEvent = _publishRelease(Severity.Critical);
        vm.warp(block.timestamp + 1 days);
        uint256 id = _releaseBounty(Severity.Major, 1 ether);

        (bool ok, PollHint hint,) = engine.canExecute(id, abi.encode(oldEvent));
        assertFalse(ok, "the release predates the commitment");
        assertEq(uint8(hint), uint8(PollHint.RETRY_LATER));

        vm.expectRevert(abi.encodeWithSelector(CommitmentEngine.NotExecutable.selector, id, PollHint.RETRY_LATER));
        engine.execute(id, abi.encode(oldEvent));
    }

    function test_KeeperCanExecuteWithAVerifiedEventWitness() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        engine.setConditionAllowed(address(severityCondition), false);
        bytes32 eventId = _publishRelease(Severity.Critical); // push path ignored the de-listed plugin
        assertEq(uint8(_status(id)), uint8(Status.Open));

        engine.setConditionAllowed(address(severityCondition), true);
        (bool ok, PollHint hint,) = engine.canExecute(id, abi.encode(eventId));
        assertTrue(ok);
        assertEq(uint8(hint), uint8(PollHint.READY));

        vm.prank(stranger);
        engine.execute(id, abi.encode(eventId));
        assertEq(uint8(_status(id)), uint8(Status.Triggered));
    }

    function test_FabricatedWitnessIsRejected() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        // An event id the adapter never verified.
        (bool ok,,) = engine.canExecute(id, abi.encode(bytes32(uint256(123))));
        assertFalse(ok);

        (ok,,) = engine.canExecute(id, hex"1234"); // malformed witness
        assertFalse(ok);
    }

    function test_WitnessFromAnotherRepositoryIsRejected() public {
        uint256 id = _releaseBounty(Severity.Major, 1 ether);
        bytes32 otherRepo = _publish(EventKind.Release, REPO_C, Severity.Critical);
        (bool ok,,) = engine.canExecute(id, abi.encode(otherRepo));
        assertFalse(ok);
    }

    function test_ConditionPluginValidatesConfig() public view {
        assertTrue(severityCondition.validateConfig(abi.encode(EventKind.Release, Severity.Major)));
        assertFalse(severityCondition.validateConfig(abi.encode(uint256(2), uint256(0))), "unknown kind");
        assertFalse(severityCondition.validateConfig(abi.encode(uint256(0), uint256(4))), "unknown severity");
        assertFalse(severityCondition.validateConfig(hex"00"), "wrong length");
        assertTrue(approvalCondition.validateConfig(""));
        assertFalse(approvalCondition.validateConfig(hex"00"));
    }

    function testFuzz_MatchesIsMonotonicInSeverity(uint8 minSeverity, uint8 actual) public view {
        minSeverity = uint8(bound(minSeverity, 0, 3));
        actual = uint8(bound(actual, 0, 3));
        bool ok = severityCondition.matches(
            abi.encode(EventKind.Release, Severity(minSeverity)), EventKind.Release, Severity(actual)
        );
        assertEq(ok, actual >= minSeverity);
    }
}
