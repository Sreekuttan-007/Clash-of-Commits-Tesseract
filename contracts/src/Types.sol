// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice How disruptive an upstream release is, ordered from least to most severe.
///         Security advisories are always reported as `Critical`.
enum Severity {
    Patch,
    Minor,
    Major,
    Critical
}

/// @notice What happened upstream.
enum EventKind {
    Release,
    Advisory
}

/// @notice The WHEN part of a commitment: what wakes it up.
enum TriggerKind {
    UpstreamEvent, // a verified release or advisory of an upstream project
    CommitmentExecuted // another commitment paid out (the Domino Engine)
}

/// @notice The THEN part of a commitment: what it does once it fires.
enum ActionKind {
    Bounty, // opens a migration bounty paid to whoever's fix the maintainer approves
    Grant, // pays a fixed upstream maintainer immediately, with no human step
    PatchBounty // security bounty funded by grants that the CVE circuit breaker paused
}

/// @notice Lifecycle of a commitment.
/// PendingApproval -> Open                      (gatekeeper approves the subscription)
/// Open -> Executed                             (Grant)
/// Open -> Triggered -> Submitted -> Executed   (Bounty, PatchBounty)
/// Open -> Paused -> Open | Drained             (Grant hit by the circuit breaker)
/// PendingApproval | Open -> Refunded           (cancelled)
/// any non-final -> Refunded                    (after expiry)
enum Status {
    PendingApproval,
    Open,
    Triggered,
    Submitted,
    Paused,
    Executed,
    Refunded,
    Drained
}

/// @notice Why a commitment that was reached during an event or cascade did not fire.
enum SkipReason {
    ConditionNotMet,
    Expired,
    Paused,
    DepthLimit,
    BudgetExhausted
}

/// @notice Answer a keeper gets when asking whether a commitment can run.
enum PollHint {
    READY, // execute now
    RETRY_LATER, // not yet; poll again (see retryAfter)
    NEVER // can never run, stop polling
}

/// @notice A WHEN / IF / THEN promise. Its funds live in the EscrowVault, keyed by id.
/// @dev Packed into six storage slots. `source` is the upstream project id for
///      UpstreamEvent triggers and the parent commitment id for CommitmentExecuted.
///      `beneficiary` is fixed at creation for a Grant and becomes the claimant for a bounty.
///      `amount` is the payout; for a PatchBounty it is the reward target, which the
///      circuit breaker tops up from paused grants.
struct Commitment {
    address funder;
    uint40 expiry;
    uint40 createdAt;
    Status status;
    ActionKind action;
    address beneficiary;
    uint96 amount;
    bytes32 projectId;
    bytes32 source;
    bytes32 payee;
    address condition;
    TriggerKind trigger;
}

/// @notice Everything a caller chooses when creating a commitment.
struct CreateParams {
    bytes32 projectId; // owning project; the caller must maintain it
    TriggerKind trigger;
    bytes32 source; // upstream project id, or parent commitment id
    address condition; // allow-listed plugin evaluated at trigger time (zero for cascades)
    bytes config; // immutable plugin configuration
    ActionKind action;
    bytes32 payee; // Grant: the project being funded
    address beneficiary; // Grant: a maintainer of `payee`
    address hook; // Grant: optional contract notified after payout
    uint40 expiry;
    uint96 reward; // PatchBounty: reward target; zero otherwise
}

/// @notice A verified upstream event, as stored by the EventAdapter.
/// @dev One slot. `issuedAt == 0` means the event id has not been seen.
struct StoredEvent {
    EventKind kind;
    Severity severity;
    uint64 repoId;
    uint64 issuedAt;
}

/// @notice What a Blast Radius step reports.
enum StepKind {
    Triggered, // commitment fires and a bounty opens for claims
    Executed, // commitment pays out
    Paused, // grant paused by the circuit breaker (amount = escrow redirected)
    Resumed, // paused grant re-armed after the patch is approved
    Drained, // paused grant whose whole escrow was redirected
    Skipped // commitment reached but not fired (see reason)
}

/// @notice One entry of the Blast Radius preview, in execution order.
struct PreviewStep {
    uint256 id;
    uint8 depth;
    StepKind kind;
    SkipReason reason; // only meaningful when kind == Skipped
    uint96 amount;
}
