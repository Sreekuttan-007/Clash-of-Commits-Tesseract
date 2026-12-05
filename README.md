# Kascade

[![CI](https://github.com/Sreekuttan-007/Clash-of-Commits-Tesseract/actions/workflows/ci.yml/badge.svg)](https://github.com/Sreekuttan-007/Clash-of-Commits-Tesseract/actions/workflows/ci.yml)

> **One release falls, and the funding follows.**

Kascade lets an open-source project lock funds behind a **WHEN / IF / THEN** rule tied to a real dependency edge. A verified GitHub event fires the rule, and paying one commitment can fire others in the same transaction (the *Domino Engine*).

Built for **PS-BLK-01: Chain of Consequences**.

![The ecosystem graph: lib-a with two dependent projects and their commitments](docs/screenshots/01-graph.png)

## Problem

Open-source repositories depend on each other, but their funding, security responses and operational commitments are disconnected. When a critical vulnerability hits an upstream library, a breaking release ships, or a maintainer abandons a package, downstream projects have no programmable way to coordinate migration bounties, pause funding streams or trigger succession across organisations.

## Solution

| Piece | What it does |
| --- | --- |
| **Commitments** | `WHEN` an upstream publishes a release of at least some severity, `IF` a condition plugin agrees, `THEN` open a migration bounty, pay a grant, or open a patch bounty. Funds sit in an escrow vault, not in the engine. |
| **Domino Engine** | A commitment can trigger on *another commitment's execution*, so one upstream release ripples through several downstream projects in one transaction, with bounded depth and work. |
| **Verified GitHub trigger** | HMAC-checked webhook, then an EIP-712 signed event from a dedicated oracle key, then on-chain verification (signature, role, deadline, replay) before anything moves. |
| **Blast Radius** | A `view` function and a UI panel that show which commitments *would* fire, in what order, and how much ETH would move, before anyone triggers anything. |
| **CVE circuit breaker** | A security advisory pauses grants that pay the affected upstream and lends their escrow to a patch bounty. When the patch is approved, the grants resume. |

## Demo walkthrough

Run `npm run dev` (see [How to run](#how-to-run)), open <http://localhost:5173>, and use the **Act as** menu to play each persona. The seeded ecosystem is `acme/lib-a` (upstream) with `acme/project-b` and `acme/project-c` depending on it:

| # | Owner | When | Then |
| --- | --- | --- | --- |
| 0 | B | lib-a release ≥ Major | 1 ETH migration bounty |
| 1 | C | #0 executes | 0.5 ETH migration bounty |
| 2 | B | #0 executes | 0.1 ETH grant to the lib-a maintainer |
| 3 | C | #1 executes | 0.05 ETH grant to the lib-a maintainer |
| 4 | C | lib-a security advisory | 0.12 ETH patch bounty funded by paused grants |

1. **Look before you leap.** The *Blast radius* panel already shows that a critical release would move **1.65 ETH** across seven steps. That number comes from the contract, not the UI.
2. **A release falls.** Press **Publish critical release of lib-a**. The relayer sends itself a real HMAC-signed GitHub webhook, verifies it, signs an EIP-712 event, and the adapter accepts it on-chain. Commitment #0 becomes *Triggered*.

   ![Commitment #0 triggered](docs/screenshots/02-triggered.png)

3. **A contributor claims it.** Act as *Contributor*, open the **Bounty board**, paste a PR URL, **Submit PR**. Only a hash of the URL goes on-chain.

   ![Bounty board with a submitted fix](docs/screenshots/03-bounty-board.png)

4. **A maintainer approves.** Act as *project-b maintainer* and **Approve**. Try it as *lib-a maintainer* or the contributor first: the contract refuses, and the UI explains why in plain English.
5. **The dominoes fall.** Escrow is credited, #2's grant pays lib-a, and #1 (project-c's bounty) opens, all in the approval transaction. The pulse travels from parent to child on the graph.

   ![Cascade after approval](docs/screenshots/04-cascade.png)

6. **Withdraw.** Recipients pull their own payments from the vault.

**Circuit breaker.** On a fresh chain, press **Publish security advisory** first. Grants #2 and #3 pause and lend their escrow to patch bounty #4; approving the patch (as the lib-a maintainer) pays the contributor and resumes the grants.

![Circuit breaker: grants paused, patch bounty funded](docs/screenshots/06-circuit-breaker.png)

## Architecture

```mermaid
flowchart LR
  GH[GitHub webhook] -->|raw bytes + HMAC| R

  subgraph Relayer["Relayer (Node, off-chain)"]
    R[Receiver: verify HMAC, store delivery id, 202] --> Q[(SQLite queue)]
    Q --> W[Worker: classify, resolve tag via API]
    W --> S[Oracle signer: EIP-712 key]
    W --> T[Submitter: gas key]
  end

  S -. signature .-> T
  T -->|submitEvent| A

  subgraph Chain["Contracts (Solidity)"]
    A[EventAdapter: verify signer, deadline, replay] -->|notify| E[CommitmentEngine]
    E -->|check| C1[ReleaseSeverityCondition]
    E -->|check| C2[MaintainerApprovalCondition]
    E -->|credit / redirect| V[(EscrowVault)]
    E -->|hook, gas-capped| TR[ActionTrampoline]
    E --- REG[ProjectRegistry]
    B[BlastRadius view] --> E
    C2 -->|execute| E
  end

  UI[React + wagmi + React Flow] -->|createCommitment, submitFix, approve, withdraw| Chain
  UI -->|preview| B
  UI -->|dev only: simulate| R
```

**Separation of concerns.** Off-chain code only *observes and submits*. Conditions are *re-checked on-chain* at execution time by allow-listed plugins, because an off-chain check is stale before its transaction lands. The engine and plugins hold no funds and no allowances; all ETH lives in `EscrowVault`, and recipients withdraw from it (pull payments).

**Two keys.** The oracle key signs events but holds no gas money. The submitter key pays gas but holds no role, so the account that submits transactions *cannot forge events*. The relayer refuses to start if both are the same key.

### Contracts

| Contract | Responsibility |
| --- | --- |
| [`ProjectRegistry`](contracts/src/ProjectRegistry.sol) | The graph: projects, per-project maintainers, dependency edges. Admin registers projects. |
| [`CommitmentEngine`](contracts/src/CommitmentEngine.sol) | Stores commitments, evaluates them, runs the cascade and the circuit breaker. |
| [`EscrowVault`](contracts/src/EscrowVault.sol) | The only holder of ETH. Per-commitment escrow, per-account pending withdrawals. |
| [`EventAdapter`](contracts/src/EventAdapter.sol) | EIP-712 verification of signed upstream events; consumes each event id once. |
| [`conditions/`](contracts/src/conditions) | `ICondition` plugins: `ReleaseSeverityCondition`, `MaintainerApprovalCondition`. |
| [`ActionTrampoline`](contracts/src/ActionTrampoline.sol) | Gas-capped, return-capped, target-restricted calls for grant hooks. |
| [`BlastRadius`](contracts/src/BlastRadius.sol) | Read-only dry run of the engine. |

**Domino Engine safety.** A cascade commitment may only follow a commitment that already exists, so every edge points from a lower id to a higher one and cycles cannot form. Depth is capped (`MAX_CASCADE_DEPTH = 4`) and so is work per transaction (`MAX_CASCADE_STEPS = 16`). A dependent that cannot fire is *skipped with an event*, never reverted, so one stale commitment cannot block a chain; anyone can finish a skipped one later with `execute`. A subscription takes one of the eight slots of its source only after the upstream maintainer (or the parent commitment's owner) approves it, and the slot is freed when the commitment fires, is refunded or is cancelled, so strangers cannot fill the slots to block others.

## Scenario step → code → test

Every step of the problem statement, where it lives, and the test that proves it. All tests pass in CI.

| # | Step | Implementation | Test |
| --- | --- | --- | --- |
| 1 | Open an ecosystem graph: Library A and two downstream projects | [`ProjectRegistry.registerProject / declareDependency`](contracts/src/ProjectRegistry.sol), [`EcosystemGraph`](web/src/components/graph/EcosystemGraph.tsx) | `ProjectRegistry.t.sol` › `test_GraphConnectsLibraryToBothDownstreamProjects` |
| 2 | Project B creates a WHEN / IF / THEN commitment and escrows funds | [`CommitmentEngine.createCommitment`](contracts/src/CommitmentEngine.sol), [`EscrowVault.deposit`](contracts/src/EscrowVault.sol), [`CommitmentBuilder`](web/src/components/CommitmentBuilder.tsx) | `CoreFlow.t.sol` › `test_FullScenario`; `CommitmentBuilder.test.tsx` |
| 3 | A critical release occurs in Library A | [`server.ts` receiver](relayer/src/server.ts), [`events.ts classifyDelivery`](relayer/src/events.ts), [`signer.ts`](relayer/src/signer.ts), [`EventAdapter.submitEvent`](contracts/src/EventAdapter.sol) | `EventAdapter.t.sol` › `test_AcceptsEventSignedByOracleAndStoresIt`; `server.test.ts`; `scripts/e2e.mjs` |
| 4 | The event adapter notifies Project B | [`CommitmentEngine.notify`](contracts/src/CommitmentEngine.sol) → `ReleaseSeverityCondition.check` | `CoreFlow.t.sol` › `test_FullScenario` (`CommitmentTriggered`), `test_ReleaseBelowThresholdDoesNotTrigger` |
| 5 | A contributor submits the migration PR | [`CommitmentEngine.submitFix`](contracts/src/CommitmentEngine.sol) | `test_FullScenario`; `test_RevertWhen_FixSubmittedBeforeTrigger` |
| 6 | An authorised maintainer approves | [`MaintainerApprovalCondition.approve`](contracts/src/conditions/MaintainerApprovalCondition.sol) | `test_RevertWhen_NonMaintainerApproves`, `..._MaintainerApprovesOwnFix`, `..._ApprovingTwice` |
| 7 | The smart contract releases escrow | [`CommitmentEngine._execute`](contracts/src/CommitmentEngine.sol) → [`EscrowVault.credit / withdraw`](contracts/src/EscrowVault.sol) | `test_FullScenario`; `EscrowVault.t.sol` › `testFuzz_EscrowAlwaysCoversCredits`, `EscrowInvariantTest` |
| 8 | A second downstream commitment reacts to the first execution | [`CommitmentEngine._cascade`](contracts/src/CommitmentEngine.sol) | `DominoEngine.t.sol` › `test_ApprovalFiresDependentsInOneTransaction`; `CoreFlow.t.sol` › `test_SecondLevelCascadeFiresWhenSecondBountyIsApproved` |

| Feature | Implementation | Tests |
| --- | --- | --- |
| Domino safety (depth, budget, cycles, expiry, slots) | `CommitmentEngine` | `DominoEngine.t.sol` (20 tests incl. fuzz) |
| Verified GitHub trigger | [`hmac.ts`](relayer/src/hmac.ts), [`signer.ts`](relayer/src/signer.ts), `EventAdapter` | `hmac.test.ts`, `signer.test.ts`, `EventAdapter.t.sol` (forged signer, tampered payload, expired deadline, replay, high-S, wrong chain, rotation) |
| Blast Radius | [`BlastRadius.preview`](contracts/src/BlastRadius.sol), [`BlastRadiusPanel`](web/src/components/BlastRadiusPanel.tsx) | `BlastRadius.t.sol`: preview equals the engine's real logs, step for step |
| CVE circuit breaker | `CommitmentEngine._engageBreaker / _resume / _unwindPatch` | `CircuitBreaker.t.sol` (14 tests: pause, redirect, resume, catch-up, expiry unwind) |
| Grant hooks | `ActionTrampoline` | `ActionTrampoline.t.sol` (revert, gas burner, huge return, reentrancy, blocked targets) |

## Security model

**What is trusted.** The oracle signer role (several keys allowed, rotatable by the admin), the admin (intended to be a timelocked multisig; registers projects and allow-lists plugins), and each project's maintainers for *their own* project. Nothing else.

| Threat | Mitigation | Evidence |
| --- | --- | --- |
| Forged or tampered event | EIP-712 signature recovered with OpenZeppelin `ECDSA` (low-S enforced); signer must hold `ORACLE_SIGNER_ROLE` | `test_RevertWhen_SignerIsNotAnOracle`, `..._PayloadIsTamperedAfterSigning`, `..._SignatureIsGarbage` |
| Replay of an event | Semantic `eventId` = `keccak256(domain, repository.id, release.id)` consumed *before* the engine is called; never de-duplicated on signature bytes | `test_RevertWhen_EventIsReplayed`, `..._ReplayedWithReencodedSignature` |
| Cross-chain / cross-deployment replay | Domain separator binds chain id and the adapter address | `test_RevertWhen_SignatureIsForAnotherChain` |
| Stale signatures | `deadline` checked on-chain; the worker signs a fresh event on every retry | `test_RevertWhen_DeadlineHasPassed` |
| An old release firing a new commitment | `ReleaseSeverityCondition` requires `event.issuedAt >= commitment.createdAt` and the same repository | `test_OldEventCannotTriggerALaterCommitment` |
| The gas payer forging events | Separate keys; the submitter has no role; relayer refuses identical keys | `config.test.ts` |
| Forged or replayed webhook | HMAC-SHA256 over the **raw bytes**, constant-time compare (`timingSafeEqual`), fail closed on a missing header, current + previous secret for rotation | `hmac.test.ts`, `server.test.ts` |
| Webhook redelivery / duplicates | `X-GitHub-Delivery` is unique in SQLite; second level is the on-chain `eventId` | `store.test.ts`, `server.test.ts` |
| Spoofed release commit | Tag resolved to its real SHA through the GitHub API; `target_commitish` is never trusted | `githubApi.ts` |
| Unauthorised or self-approval | `approve` checks the approver project's maintainers and rejects the claimant | `CoreFlow.t.sol` |
| Reentrancy | Checks-effects-interactions; `nonReentrant` on every entry point that moves value or runs a cascade; pull payments | `test_RevertWhen_ReenteringWithdraw`, `test_ReentrantHookCannotCallBackIntoTheEngine` |
| Malicious hook | `ActionTrampoline`: explicit gas limit, 63/64 check (reverts rather than letting a starved call silently fail), 256-byte return cap, cannot target engine/vault/itself | `ActionTrampoline.t.sol` |
| Griefing the cascade | Depth and step caps; skips instead of reverts; slot approval and freeing | `DominoEngine.t.sol` |
| Stealing escrow through the circuit breaker | Borrowed escrow is tracked per grant; an expired patch bounty unwinds it before its funder can refund | `test_PatchRefundDoesNotStealBorrowedFunds` |
| Insolvency | Invariants: vault balance ≥ escrowed + pending; per-commitment escrow sums to the total; every wei is accounted for | `EscrowInvariantTest` (thousands of random calls per run, more in CI if you raise `invariant.runs`) |
| A buggy plugin blocking events | Plugin calls are `try/catch`; a reverting or de-listed plugin counts as "not met" | `test_DelistedPluginMakesCommitmentUnexecutableButRefundable` |
| SSRF / secrets | The webhook secret and keys never reach the browser; the demo endpoint only exists with `DEMO_MODE=true` | `server.test.ts` |
| XSS via PR links | Only `http(s)` URLs are rendered as links | `lib.test.ts` |

**Static analysis.** Slither runs in CI with `fail-on: high` and reports **no high and no medium findings**. The circuit breaker writes all of its state before it calls the vault. Cascade paths still touch several commitments in one call, so their `reentrancy-no-eth` notes are suppressed inline with the reason: the vault and trampoline are fixed at deployment, only the engine can move vault funds, and every external entry point is `nonReentrant`. The reentrancy tests above cover that. What remains is low or informational: calls inside bounded loops, deadline checks that use `block.timestamp`, and two `memory-safe` assembly blocks. The repo's `foundry.toml` documents the few `forge lint` rules that do not fit this design and why. The TypeScript side (relayer and web) runs ESLint with typescript-eslint and the React hooks rules in CI with `--max-warnings 0` (`npm run lint`).

**Not done on purpose.** No mainnet deployment, no audit. See [Limitations](#limitations-and-future-work).

## Gas notes

Median gas from `forge test --gas-report` (optimizer 200 runs):

| Call | Gas |
| --- | --- |
| `createCommitment` (escrow + subscribe) | ~258k |
| `approveSubscriber` | ~137k |
| `EventAdapter.submitEvent` (verify + fan out to the demo's subscribers) | ~146k |
| `submitFix` | ~37k |
| `MaintainerApprovalCondition.approve` (approve + pay + cascade to several dependents) | ~169k |
| `EscrowVault.withdraw` | ~37k |

How it stays cheap: structs are packed (a commitment is six slots; `Commitment` fields are sized `uint40`/`uint96` to share slots), custom errors everywhere, `immutable` wiring, events instead of stored history (PR URLs live only in logs), and every loop is bounded (`MAX_SUBSCRIBERS = 8`, `MAX_CASCADE_STEPS = 16`, `MAX_PREVIEW_STEPS = 64`). Worst-case work per transaction is therefore a known constant, not a function of how many strangers subscribed. Subscriber sets use swap-and-pop so they never grow past their live size.

Per-test gas is tracked in [`contracts/.gas-snapshot`](contracts/.gas-snapshot) (`forge snapshot`), and CI fails any change that makes a call more than 3% more expensive.

## How to run

**Prerequisites:** Node 22.13+, [Foundry](https://getfoundry.sh) (`forge` and `anvil` on your PATH), git.

```bash
git clone --recursive <repo> && cd kascade
npm install          # also installs contracts/, relayer/ and web/ and the forge-std submodule
cp .env.example .env # optional: leave blank for local development
npm run dev
```

`npm run dev` starts, side by side: Anvil, then a script that deploys the contracts, seeds the demo ecosystem, publishes the deployment to the web app and starts the relayer, and the Vite web app at <http://localhost:5173>.

Keys: for local development you can leave them blank. `scripts/dev-env.mjs` fills each blank key from the matching account of Anvil's well-known test mnemonic, in memory; nothing is written to disk or committed. Paste your own keys into `.env` for any other network, and never commit it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Chain + deploy + seed + relayer + web |
| `npm test` | Foundry, relayer and web tests |
| `npm run test:e2e` | The 8-step scenario against a running `npm run dev` (needs a fresh chain) |
| `npm run build` | `forge build` and regenerate the ABIs |
| `npm run typecheck` | Relayer and web |
| `npm run fmt:check` | `forge fmt --check` |
| `cd web && npx playwright test` | UI smoke test of the demo flow (starts the stack if needed) |
| `E2E_SCENARIO=breaker npx playwright test breaker` | UI test of the circuit breaker (fresh chain) |

### Using a real GitHub webhook

Point a repository webhook at `POST /webhooks/github` (use a tunnel such as `cloudflared` for local work), content type `application/json`, the same secret as `GITHUB_WEBHOOK_SECRET`, events *Releases* and *Repository security advisories*. Set `DEMO_MODE=false` and a `GITHUB_TOKEN` so tags resolve through the real API.

### Reconciliation

GitHub does not retry failed deliveries. If the relayer was down, redeliver what it missed:

```bash
npm run reconcile -- --repo owner/name --hook <webhook id> [--hours 72] [--dry-run]
```

It lists recent deliveries through the API (needs a `GITHUB_TOKEN` with webhook read/write), and asks GitHub to redeliver those whose every attempt failed. Redelivery reuses the delivery id, which the relayer de-duplicates, so running it twice is harmless.

### Light and dark themes

The app follows your operating system's colour scheme and has a toggle in the header; your choice is remembered. Both palettes are checked against WCAG AA by a unit test that parses the real design tokens, so a colour change that drops below 4.5:1 fails the build.

![Light theme](docs/screenshots/08-light-theme.png)

### Accessibility

Semantic landmarks and a skip link; visible focus rings; every action reachable by keyboard; status is always colour **and** icon **and** label; an ARIA live region announces every transaction state; the graph has a synced **table view** for screen readers; contrast targets WCAG AA; animation honours `prefers-reduced-motion`; the layout works on a phone.

Accessibility is tested, not just intended:

- [`web/e2e/a11y.spec.ts`](web/e2e/a11y.spec.ts) runs axe-core over every tab in a real browser, in both themes, against WCAG 2.1 A and AA, including colour contrast. It runs in CI.
- [`web/src/a11y.test.tsx`](web/src/a11y.test.tsx) runs the same rules on the commitment builder, the graph's table view and the theme toggle in unit tests.
- [`web/src/lib/theme.test.tsx`](web/src/lib/theme.test.tsx) computes the WCAG contrast ratio of every text and background token pair from `index.css`.

## Limitations and Future work

**Limitations (honest ones).**

- **The oracle is trusted.** One compromised signing key can fabricate events. Mitigations are separate keys, several rotatable signers, deadlines and on-chain re-checks, but not decentralisation.
- **Clock skew.** A commitment ignores events issued before it was created. An event within a block time or so of creation can be excluded; a local Anvil chain, which stamps blocks ahead of the wall clock during bursts, makes this visible (the dev script waits for the clock to catch up).
- **ETH only**, testnet funds, no token economics.
- **The patch bounty tops up only to its reward target** and the preview assumes triggered bounties are approved in the order they triggered.
- **Subscription approval is deliberate friction**: a downstream project cannot subscribe until the upstream maintainer approves. That is the cost of slot-squatting protection.
- **`node:sqlite` is still flagged experimental** in Node 22; fine for a single relayer, swap for a hosted database to scale.
- **Not audited.**

**Future work (out of scope here).**

- **Chainlink CRE or zkTLS oracle.** Replace the trusted relayer by proving the GitHub event instead of attesting it. Note that Chainlink Functions (deprecated June 2026) and hosted OpenZeppelin Defender (shut down July 2026) are deliberately *not* used.
- **Signer quorum.** Require *k-of-n* oracle signatures per event.
- **UMA optimistic oracle** for slow, high-value payouts that deserve a dispute window.
- **Insurance pools** that underwrite migration bounties.

## Repository layout

```
contracts/   Foundry project: src/, test/, script/ (deploy + seed)
relayer/     Node 22 + TypeScript: webhook receiver, queue worker, EIP-712 signer, reconcile script, tests
web/         Vite + React + TypeScript + Tailwind: graph, builder, blast radius, bounty board, feed
scripts/     ABI export, local orchestration (dev-stack, dev-env), live scenario check (e2e)
deployments/ Contract addresses per chain id (generated)
docs/        Screenshots
```

## License

MIT
