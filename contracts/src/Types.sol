// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice How disruptive an upstream release is, ordered from least to most severe.
enum ReleaseKind {
    Patch,
    Minor,
    Major,
    Critical
}

/// @notice The WHEN part of a commitment: what wakes it up.
enum TriggerKind {
    UpstreamRelease, // an upstream project publishes a release
    CommitmentExecuted // another commitment pays out (the Domino Engine)
}

/// @notice The THEN part of a commitment: what it does once it fires.
enum ActionKind {
    Bounty, // opens a migration bounty; pays whoever's fix the maintainer approves
    Grant // pays a fixed beneficiary immediately, with no human step
}

/// @notice Lifecycle of a commitment.
/// Open -> Triggered -> Submitted -> Executed   (Bounty)
/// Open -> Executed                              (Grant)
/// Open | Triggered | Submitted -> Refunded      (after expiry)
enum Status {
    Open,
    Triggered,
    Submitted,
    Executed,
    Refunded
}

/// @notice Why a commitment that was reached during an event or cascade did not fire.
enum SkipReason {
    BelowThreshold,
    Expired,
    DepthLimit,
    BudgetExhausted
}

/// @notice A WHEN / IF / THEN promise with its funds held in escrow.
/// @dev Packed into five storage slots. `source` holds the upstream project id for
///      UpstreamRelease triggers and the parent commitment id for CommitmentExecuted.
///      `beneficiary` is fixed at creation for a Grant and set to the claimant on
///      fix submission for a Bounty.
struct Commitment {
    address funder;
    uint64 expiry;
    TriggerKind trigger;
    ActionKind action;
    ReleaseKind minKind;
    Status status;
    address beneficiary;
    uint96 amount;
    bytes32 projectId;
    bytes32 source;
    bytes32 prRef;
}
