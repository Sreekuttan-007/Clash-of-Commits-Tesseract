# Kascade

[![CI](https://github.com/tejassvercodes/kascade-coc/actions/workflows/ci.yml/badge.svg)](https://github.com/tejassvercodes/kascade-coc/actions/workflows/ci.yml)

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

## Evaluation evidence

Every claim below points at the file or CI job that proves it. CI runs all of it on every push.

| Area | What is in place | Evidence |
| --- | --- | --- |
| **Problem alignment** | Every PS-BLK-01 consequence is a contract code path: release-triggered bounties, cascading grants (Domino Engine), the CVE circuit breaker, and a Blast Radius dry run. The UI animates the *real* cascade order and amounts from chain events or the contract's own preview. | [Scenario step → code → test](#scenario-step--code--test), `scripts/e2e.mjs` (8 steps on a live chain), `web/src/lib/cascade.ts` |
| **Code quality** | **Enforced limits on every function:** cyclomatic complexity ≤ 8, ≤ 40 lines (60 for JSX components), ≤ 4 parameters, nesting ≤ 3, modules ≤ 300 lines. **Architecture tests** fail the build if an import points up a layer (`lib` → `wallet` → `hooks` → `components`; relayer pure modules never touch I/O) or an export lacks a doc comment. TypeScript `strict` plus `noUncheckedIndexedAccess`, with **no non-null assertions** outside tests; ESLint with the **type-aware** typescript-eslint presets, **zero warnings**. The Node scripts meet the same limits and are type-checked through JSDoc. Runtime **Zod** schemas at every boundary. Layered design and decisions documented in [ARCHITECTURE.md](ARCHITECTURE.md) and [ADRs](docs/adr/README.md). `forge fmt` and Slither for Solidity. One command runs it all: `npm run check`. | `web/src/architecture.test.ts`, `relayer/src/architecture.test.ts`, `web/eslint.config.js`, `relayer/eslint.config.js`, `eslint.config.js`, `scripts/tsconfig.json`, [CONTRIBUTING.md](CONTRIBUTING.md) |
| **Security** | **0 known vulnerabilities** in every package, runtime and dev (`npm audit` gates CI; transitive wallet-connector issues pinned to patched versions with `overrides`). CodeQL `security-extended` scanning, Dependabot, least-privilege workflow permissions. No secrets in the repo or the browser; the model key stays on the relayer. HMAC-verified webhooks, EIP-712 signed events, on-chain replay and deadline checks. `/explain` is rate-limited per client, origin-checked, size-limited and schema-validated. Prompt-injection filter plus JSON-quoted facts before the model. Security headers on every relayer response; a hash-based Content-Security-Policy on the production web build. Slither: no high or medium findings. | [Security model](#security-model), `.github/workflows/codeql.yml`, `.github/dependabot.yml`, `relayer/src/promptGuard.ts`, `relayer/src/rateLimit.ts`, `web/csp.ts` |
| **Efficiency** | First-load JavaScript **313 kB gzipped**, held under a **330 kB budget** checked in CI. The signed-in workspace (graph, cascade animation, builder) and the 3D sign-in scene are code-split; the 3D scene waits for browser idle time. The graph rebuilds only when a pulse starts or ends. AI answers are cached, time out after 8 s and fall back to a deterministic summary. Gas snapshot checked in CI (3% tolerance). | `scripts/check-bundle.mjs`, `web/src/App.tsx`, `web/src/lib/idle.ts`, `web/src/hooks/useRecentPulses.ts`, `contracts/.gas-snapshot` |
| **Testing** | **129** Foundry tests (unit, fuzz, invariant, reentrancy), **126** relayer tests (**91% line, 92% branch coverage**, CI fails under 90%), **238** web unit/component tests (**96% line coverage of the whole app**, components and hooks included; CI fails under 95%), **20 property-based tests**, **13 architecture and documentation contract tests** with fast-check, **7** Playwright browser tests (including both guided-demo tracks), and the 8-step live-chain scenario. | `npm test`, `npm run test:coverage --prefix relayer`, `npm run test:coverage --prefix web`, `web/src/lib/properties.test.ts`, `relayer/src/properties.test.ts`, `.github/workflows/ci.yml` |
| **Accessibility** | axe-core **WCAG 2.2 AA and best-practice** scans **in a real browser** of the sign-in page, every tab and the open detail dialog, in **both themes** and on **desktop and phone** viewports, plus a no-horizontal-scroll check. Component-level axe tests, a contrast test computed from the design tokens, ARIA live regions for transactions, captions and the AI answer, a table alternative for the graph, keyboard navigation, `prefers-reduced-motion`. | `web/e2e/a11y.spec.ts`, `web/src/a11y.test.tsx`, `web/src/lib/theme.test.tsx` |

## GenAI integration

Clicking any node in the graph opens a short plain-English explanation of it. The design keeps the model away from anything that matters:

- **AI explains, code decides.** Who gets paid, when and how much is decided only by the contracts and shown by deterministic code (`web/src/lib/explain.ts` builds the facts from chain state). The model only rephrases those facts; it never computes or changes an amount.
- **Server-side only.** The browser calls the relayer's `POST /explain`; the relayer calls Groq (`openai/gpt-oss-20b`, low reasoning effort). The key never reaches the client.
- **Guardrails.** Zod-validated body (1–2,000 characters), per-client rate limit (20/min), origin check, prompt-injection filter and JSON-quoted facts, a system prompt that treats the facts as data, an 8 s timeout and a 200-entry answer cache.
- **Graceful degradation.** With no key, a rate limit or a model error, the bubble shows the deterministic summary instead, so the app works fully offline and in CI.

## Demo walkthrough

Run `npm run dev` (see [How to run](#how-to-run)), open <http://localhost:5173> and choose **Continue with demo wallet**.

**Guided demo (recommended for presenting).** The *Guided demo* panel at the top of the right-hand column runs the whole story one step at a time: two tracks (*Release cascade*, 8 steps, and *Security advisory*, 3 steps), each step with a sentence to say and a **Run** button that does it for real (it switches the demo wallet to the right persona, then sends the signed webhook or the transaction). Steps tick off from chain state, so doing a step by hand works too. **Reset demo** (click twice) reverts the local chain to the freshly seeded snapshot (`evm_revert`) and clears the relayer queue, so you can rehearse as often as you like. The presenter script is in [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md); `web/e2e/guided.spec.ts` runs both tracks in a real browser on every CI build.

To drive it by hand instead, use the **Act as** menu to play each persona. The seeded ecosystem is `acme/lib-a` (upstream) with `acme/project-b` and `acme/project-c` depending on it:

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

**Circuit breaker.** On a fresh chain (or after **Reset demo**), press **Publish security advisory** first. Grants #2 and #3 pause and lend their escrow to patch bounty #4; approving the patch (as the lib-a maintainer) pays the contributor and resumes the grants.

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
| Abuse of the AI endpoint | `/explain` is rate-limited per client address (token bucket), refuses other browser origins, caps the body at 8 KB (413) and validates it with Zod | `explainRoute.test.ts`, `rateLimit.test.ts` |
| Prompt injection through registry names | Control and zero-width characters stripped, override phrases and chat-template tokens replaced, facts sent as one JSON string, names capped at 60 characters | `promptGuard.test.ts`, `explain.test.ts`, `properties.test.ts` |
| Malformed or hostile input | Zod schemas validate webhook payloads, request bodies, `deployment.json` and relayer responses; arbitrary bytes never throw (property-tested) | `requests.test.ts`, `events.test.ts`, `schemas.test.ts` |
| Browser-side injection | Production build ships a Content-Security-Policy that allows only same-origin scripts plus the hashed theme script; the relayer sends `nosniff`, `frame-ancestors 'none'`, `no-store` | `web/csp.ts`, `explainRoute.test.ts` |
| SSRF / secrets | The webhook secret and keys never reach the browser; the demo endpoint only exists with `DEMO_MODE=true` | `server.test.ts` |
| XSS via PR links | Only `http(s)` URLs are rendered as links | `lib.test.ts` |

**Static analysis.** Slither runs in CI with `fail-on: high` and reports **no high and no medium findings**. The circuit breaker writes all of its state before it calls the vault. Cascade paths still touch several commitments in one call, so their `reentrancy-no-eth` notes are suppressed inline with the reason: the vault and trampoline are fixed at deployment, only the engine can move vault funds, and every external entry point is `nonReentrant`. The reentrancy tests above cover that. What remains is low or informational: calls inside bounded loops, deadline checks that use `block.timestamp`, and two `memory-safe` assembly blocks. The repo's `foundry.toml` documents the few `forge lint` rules that do not fit this design and why. The TypeScript side (relayer and web) runs ESLint with typescript-eslint and the React hooks rules in CI with `--max-warnings 0` (`npm run lint`); the Node scripts are linted and type-checked too.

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
| `npm run check` | Everything CI runs except the browser tests: format, lint, types, unit tests, build, bundle budget |
| `npm test` | Foundry, relayer and web tests |
| `npm run lint` | ESLint for the scripts, relayer and web (type-aware for the last two), zero warnings allowed |
| `npm run test:coverage --prefix web` / `--prefix relayer` | Unit tests with coverage |
| `npm run test:e2e` | The 8-step scenario against a running `npm run dev` (needs a fresh chain) |
| `npm run build` | `forge build` and regenerate the ABIs |
| `npm run typecheck` | Relayer and web |
| `node scripts/check-bundle.mjs` | First-load JavaScript budget (after `npm run build --prefix web`) |
| `npm run fmt:check` | `forge fmt --check` |
| `cd web && npx playwright test` | Demo flow plus axe scans in both themes, desktop and phone (starts the stack if needed) |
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

The app opens in the light theme and has a toggle in the header; your choice is remembered. Both palettes are checked against WCAG AA by a unit test that parses the real design tokens, so a colour change that drops below 4.5:1 fails the build.

![Light theme](docs/screenshots/08-light-theme.png)

### Accessibility

Semantic landmarks and a skip link; visible focus rings; every action reachable by keyboard; status is always colour **and** icon **and** label; an ARIA live region announces every transaction state; the graph has a synced **table view** for screen readers; contrast targets WCAG AA; animation honours `prefers-reduced-motion`; the layout works on a phone.

Accessibility is tested, not just intended:

- [`web/e2e/a11y.spec.ts`](web/e2e/a11y.spec.ts) runs axe-core over the sign-in page and every tab in a real browser, in both themes, on desktop and phone viewports, against WCAG 2.1 A and AA including colour contrast, and checks that nothing scrolls sideways on a phone. It runs in CI.
- [`web/src/a11y.test.tsx`](web/src/a11y.test.tsx), [`screens.test.tsx`](web/src/components/screens.test.tsx) and [`CascadeOverlay.test.tsx`](web/src/components/graph/CascadeOverlay.test.tsx) run the same rules on the builder, the table view, the stat cards, the banner, the activity feed and the cascade captions.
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
relayer/     Node 22 + TypeScript: webhook receiver, queue worker, EIP-712 signer, AI explain proxy,
             Zod request schemas, rate limiter, prompt guard, reconcile script, tests
web/         Vite + React + TypeScript + Tailwind: sign-in, graph, cascade animation, builder,
             blast radius, bounty board, feed
  src/lib/       pure logic (cascade model, schemas, formatting), each with tests
  src/hooks/     React hooks: chain data, cascade player, sign-in address chain
  src/components/ UI; src/components/graph/ the dependency graph and its animation
  e2e/           Playwright: demo flow, circuit breaker, accessibility
scripts/     ABI export, local orchestration (dev-stack, dev-env), live scenario check (e2e, on lib/chain)
deployments/ Contract addresses per chain id (generated)
docs/        Screenshots, design notes, workflow diagram
```

## License

MIT
