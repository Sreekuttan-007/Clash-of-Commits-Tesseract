// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {CommitmentEngine} from "./CommitmentEngine.sol";
import {ReleaseKind} from "./Types.sol";

/// @title EventAdapter
/// @notice Brings off-chain upstream events (GitHub releases) on-chain. An event is
///         accepted only if an address holding ORACLE_ROLE signed it as EIP-712 typed
///         data, it is fresh, and its id has never been used before.
/// @dev Anyone may submit a signed event, so the relayer holds no special power: it
///      cannot forge, alter or replay events. Key separation: the oracle signs, the
///      relayer pays gas, maintainers approve fixes.
contract EventAdapter is AccessControl, EIP712 {
    bytes32 public constant ORACLE_ROLE = keccak256("ORACLE_ROLE");

    bytes32 public constant UPSTREAM_EVENT_TYPEHASH =
        keccak256("UpstreamEvent(bytes32 eventId,bytes32 upstreamId,uint8 kind,uint64 issuedAt)");

    /// @notice Oldest event the adapter will accept.
    uint64 public constant MAX_EVENT_AGE = 1 days;
    /// @notice Tolerated clock difference between the oracle and the chain.
    uint64 public constant MAX_CLOCK_SKEW = 5 minutes;

    struct UpstreamEvent {
        bytes32 eventId;
        bytes32 upstreamId;
        ReleaseKind kind;
        uint64 issuedAt;
    }

    CommitmentEngine public immutable engine;

    /// @notice Event ids already delivered (replay protection).
    mapping(bytes32 eventId => bool) public consumed;

    event EventRelayed(
        bytes32 indexed eventId, bytes32 indexed upstreamId, ReleaseKind kind, address signer, address submitter
    );

    error ZeroAddress();
    error EventAlreadyConsumed(bytes32 eventId);
    error StaleEvent(uint64 issuedAt);
    error UntrustedSigner(address signer);

    constructor(CommitmentEngine engine_, address admin, address oracle)
        EIP712("ChainOfConsequences.EventAdapter", "1")
    {
        if (address(engine_) == address(0) || admin == address(0) || oracle == address(0)) revert ZeroAddress();
        engine = engine_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ORACLE_ROLE, oracle);
    }

    /// @notice Verifies a signed upstream event and forwards it to the engine.
    function relay(UpstreamEvent calldata ev, bytes calldata signature) external {
        if (consumed[ev.eventId]) revert EventAlreadyConsumed(ev.eventId);
        if (ev.issuedAt > block.timestamp + MAX_CLOCK_SKEW || ev.issuedAt + MAX_EVENT_AGE < block.timestamp) {
            revert StaleEvent(ev.issuedAt);
        }

        address signer = ECDSA.recover(digest(ev), signature);
        if (!hasRole(ORACLE_ROLE, signer)) revert UntrustedSigner(signer);

        consumed[ev.eventId] = true;
        emit EventRelayed(ev.eventId, ev.upstreamId, ev.kind, signer, msg.sender);
        engine.handleUpstreamEvent(ev.upstreamId, ev.kind, ev.eventId);
    }

    /// @notice The EIP-712 digest the oracle must sign for `ev`.
    function digest(UpstreamEvent calldata ev) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(UPSTREAM_EVENT_TYPEHASH, ev.eventId, ev.upstreamId, uint8(ev.kind), ev.issuedAt))
        );
    }
}
