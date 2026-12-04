// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {CommitmentEngine} from "./CommitmentEngine.sol";
import {IEventSource} from "./interfaces/IEventSource.sol";
import {ProjectRegistry} from "./ProjectRegistry.sol";
import {EventKind, Severity, StoredEvent} from "./Types.sol";

/// @title EventAdapter
/// @notice Verifies upstream events signed off-chain and hands them to the engine.
/// @dev The relayer observes GitHub and signs an EIP-712 `UpstreamEvent` with an oracle key
///      that is separate from the key that pays gas, so the account submitting transactions
///      cannot forge events. This contract recovers the signer (OpenZeppelin ECDSA rejects
///      malleable high-S signatures), requires `ORACLE_SIGNER_ROLE`, checks the deadline,
///      marks the semantic `eventId` consumed, and only then notifies the engine.
contract EventAdapter is EIP712, AccessControl, ReentrancyGuard, IEventSource {
    /// @notice Role of keys allowed to sign events. Several may be active; rotate by
    ///         granting the new key and revoking the old one.
    bytes32 public constant ORACLE_SIGNER_ROLE = keccak256("ORACLE_SIGNER_ROLE");

    bytes32 public constant UPSTREAM_EVENT_TYPEHASH = keccak256(
        "UpstreamEvent(bytes32 eventId,uint8 kind,uint64 repoId,bytes32 commitSha,uint8 severity,uint64 issuedAt,uint64 deadline)"
    );

    /// @notice The signed payload. Enum fields are `uint8` on the wire.
    struct UpstreamEvent {
        bytes32 eventId; // keccak256(domain, repository.id, release.id): one id per real-world event
        uint8 kind;
        uint64 repoId;
        bytes32 commitSha; // commit the release tag resolves to, left-aligned in 32 bytes
        uint8 severity;
        uint64 issuedAt;
        uint64 deadline;
    }

    ProjectRegistry public immutable registry;
    CommitmentEngine public engine;

    mapping(bytes32 eventId => StoredEvent) private _events;

    event EngineBound(address indexed engine);
    event EventAccepted(
        bytes32 indexed eventId,
        uint64 indexed repoId,
        EventKind kind,
        Severity severity,
        bytes32 commitSha,
        address signer
    );

    error ZeroAddress();
    error AlreadyBound();
    error EngineNotBound();
    error InvalidEvent();
    error DeadlineExpired(uint64 deadline);
    error UnauthorizedSigner(address signer);
    error EventAlreadyProcessed(bytes32 eventId);
    error UnknownRepository(uint64 repoId);

    constructor(ProjectRegistry registry_, address admin) EIP712("Kascade EventAdapter", "1") {
        if (address(registry_) == address(0) || admin == address(0)) revert ZeroAddress();
        registry = registry_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice One-time wiring of the engine, needed because the engine takes this adapter
    ///         in its constructor.
    function bindEngine(CommitmentEngine engine_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (address(engine) != address(0)) revert AlreadyBound();
        if (address(engine_) == address(0)) revert ZeroAddress();
        engine = engine_;
        emit EngineBound(address(engine_));
    }

    /// @notice Verifies a signed event, records it and notifies the engine in the same
    ///         transaction. Anyone may submit; the signature is what authorises the event.
    function submitEvent(UpstreamEvent calldata ev, bytes calldata signature) external nonReentrant {
        if (address(engine) == address(0)) revert EngineNotBound();
        if (block.timestamp > ev.deadline) revert DeadlineExpired(ev.deadline);
        if (ev.issuedAt == 0 || ev.kind > uint8(type(EventKind).max) || ev.severity > uint8(type(Severity).max)) {
            revert InvalidEvent();
        }

        address signer = ECDSA.recover(_hashEvent(ev), signature);
        if (!hasRole(ORACLE_SIGNER_ROLE, signer)) revert UnauthorizedSigner(signer);
        if (_events[ev.eventId].issuedAt != 0) revert EventAlreadyProcessed(ev.eventId);
        if (registry.projectByRepo(ev.repoId) == bytes32(0)) revert UnknownRepository(ev.repoId);

        // Effects before the interaction: the event is consumed before the engine runs.
        _events[ev.eventId] = StoredEvent({
            kind: EventKind(ev.kind), severity: Severity(ev.severity), repoId: ev.repoId, issuedAt: ev.issuedAt
        });
        emit EventAccepted(ev.eventId, ev.repoId, EventKind(ev.kind), Severity(ev.severity), ev.commitSha, signer);

        engine.notify(ev.eventId);
    }

    /// @inheritdoc IEventSource
    function getEvent(bytes32 eventId) external view returns (StoredEvent memory) {
        return _events[eventId];
    }

    /// @notice EIP-712 digest a signer must sign for `ev`.
    function hashEvent(UpstreamEvent calldata ev) external view returns (bytes32) {
        return _hashEvent(ev);
    }

    function _hashEvent(UpstreamEvent calldata ev) private view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    UPSTREAM_EVENT_TYPEHASH,
                    ev.eventId,
                    ev.kind,
                    ev.repoId,
                    ev.commitSha,
                    ev.severity,
                    ev.issuedAt,
                    ev.deadline
                )
            )
        );
    }
}
