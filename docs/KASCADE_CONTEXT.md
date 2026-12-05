# Kascade: full context

## 1. Hackathon
- **Event:** Clash of Commits, a 24-hour hackathon, Blockchain and Web3 track
- **Team:** Tesseract (Tejassver Rishi S, Shankar S, Sreekuttan S, Safwan Shaik)
- **Problem statement:** PS-BLK-01, "Chain of Consequences"
- **Judging:**
  - An AI grader scores the code on Code Quality (high), PS Alignment (high), Security (medium), Efficiency (medium), Testing (low) and Accessibility (low).
  - A human panel may also judge.
- **Repo:** https://github.com/Sreekuttan-007/Clash-of-Commits-Tesseract

## 2. Problem statement
Open-source projects depend on each other, but their funding, security response and commitments aren't connected. When an upstream library ships a critical bug, a breaking release, or gets abandoned, downstream projects have no programmable way to fund migrations, pause grants or coordinate across organisations.

### Required scenario
1. Show an ecosystem graph: Library A upstream, Projects B and C downstream.
2. B creates a WHEN / IF / THEN commitment and locks testnet funds in escrow.
3. A critical release of Library A is simulated.
4. An event adapter notifies B.
5. A contributor submits a migration PR.
6. An authorised maintainer approves it.
7. The contract releases the escrow.
8. A second commitment, C's, reacts automatically to the first payout.

**Suggested stack:** Solidity, Foundry, React Flow, wagmi, viem and GitHub webhooks.

## 3. What Kascade is
**Tagline:** "One release falls, and the funding follows."

A project locks money behind a rule tied to a real dependency:

> WHEN lib-a ships a critical release, IF a maintainer approves the fix, THEN pay 1 ETH.

A verified GitHub event fires the rule. Paying one commitment can fire other commitments in the same transaction. That's the **Domino Engine**.

**One line:** Existing tools either watch for problems or hand out money. Kascade notices the problem and pays for the fix automatically.

## 4. Existing tools and their gaps
| Tool | What it does | Gap |
|---|---|---|
| GitHub Sponsors, Open Collective | Donations to one project | Ignores who depends on whom |
| Gitcoin, IssueHunt | Bounties | A person posts and approves every payout |
| Dependabot, Snyk | Alerts when a dependency breaks | Moves no money |
| Drips | Streams funding to dependencies | No event triggers and no chained payouts |

## 5. USPs
1. **Money follows dependencies.** When an upstream library breaks, the money to fix the downstream project is already set aside and unlocks on its own.
2. **Domino Engine.** One payout can set off the next, in a single transaction.
3. **A real event is the trigger.** The money moves when a GitHub release actually happens, and the release is verified on-chain.
4. **Rules anyone can read.** "WHEN, IF, THEN", enforced by code exactly as written.
5. **Locked, safe money.** It's paid to whoever fixes the problem, or refunded to the funder after the deadline. Maintainers can't approve their own fix.
6. **Blast Radius** *(planned).* See which projects would be affected, and how much money would move, before an event happens.
7. **CVE circuit breaker** *(planned).* A security alert pauses grants to the affected library and moves that money into a patch bounty.

## 6. How it works, end to end
1. **Register:** projects sign up in `ProjectRegistry` and list their upstream dependencies.
2. **Commit:** a maintainer creates a commitment and deposits ETH. There are two kinds:
   - a release commitment, triggered by an upstream release
   - a cascade commitment, triggered when another commitment executes
3. **Event:**
   - GitHub sends a release webhook.
   - The relayer checks its HMAC signature and classifies the release as Patch, Minor, Major or Critical.
   - The oracle key signs the event as EIP-712 data, and the relayer key submits it.
4. **Verify:** `EventAdapter` checks the signer's role, the event's age and that it hasn't been used before. Then it calls the engine.
5. **Trigger:** matching commitments become Triggered.
6. **Fix:** a contributor calls `submitFix` with a PR reference, and the maintainer calls `approveFix` or `rejectFix`.
7. **Pay:** the payout is credited, the contributor calls `withdraw`, and the cascade fires any dependent commitments.
8. **Expiry:** if nobody fixes it in time, the funder calls `refund`.

```mermaid
flowchart LR
  GH[GitHub release webhook] --> R[Relayer: HMAC check + classify]
  R --> O[Oracle signs EIP-712 event]
  O --> A[EventAdapter: verify signer, freshness, replay]
  A --> E[CommitmentEngine: trigger matching commitments]
  E --> F[Contributor submits fix]
  F --> M[Maintainer approves]
  M --> P[Payout credited, withdraw]
  P --> D[Domino: dependent commitments fire]
```

## 7. Blockchain and Web 3.0 use
### Blockchain
- Commitments are stored as smart contracts, so nobody can change one after it's funded.
- Escrow stays locked until the conditions are met.
- Signed GitHub events are verified on-chain.
- Replay protection means one release can pay out only once.
- The cascade runs in one transaction, with bounded depth and steps.
- Every trigger, approval, payout and refund is logged as an on-chain event.

### Web 3.0
- Wallet addresses act as identity.
- Contributors withdraw their own payouts.
- It's open, so any project or funder can join.
- Organisations coordinate through a shared contract instead of trusting each other.
- Other protocols and DAOs can build on top of it.

### Roles
- The **oracle** signs events.
- The **relayer** pays gas and can't forge events.
- **Maintainers** approve fixes, and self-approval is blocked.
- The **admin** grants roles.

## 8. Tech stack
| Layer | Tech |
|---|---|
| Contracts | Solidity 0.8.24, Foundry, OpenZeppelin 5.1 (AccessControl, ReentrancyGuard, EIP712, ECDSA) |
| Chain | Anvil locally; target Sepolia or an L2 such as Base or Arbitrum |
| Relayer | Node 22, TypeScript, viem, GitHub webhooks (HMAC SHA-256) |
| Frontend | React 18, Vite, React Flow (@xyflow/react), viem |
| Tests | Foundry unit and fuzz tests, Node test runner |

## 9. Code layout
```
contracts/src/     Types.sol, ProjectRegistry.sol, CommitmentEngine.sol, EventAdapter.sol
contracts/test/    Base.t.sol, CommitmentFlow.t.sol, DominoEngine.t.sol, EventAdapter.t.sol
contracts/script/  Deploy.s.sol, SeedDemo.s.sol
relayer/src/       github.ts, oracle.ts, server.ts, config.ts, simulate.ts, github.test.ts
frontend/src/      App.tsx, Graph.tsx, chain.ts, useEcosystem.ts, styles.css
scripts/           export-abis.mjs, dev-stack.mjs, dev-env.mjs, e2e.mjs, lib/chain.mjs
docs/              BUILD_PROMPT.md, KASCADE_CONTEXT.md
```

### Contract safety limits
| Limit | Value |
|---|---|
| `MAX_CASCADE_DEPTH` | 4 |
| `MAX_CASCADE_STEPS` | 16 per transaction |
| `MAX_SUBSCRIBERS` | 8 per commitment |
| `MAX_UPSTREAMS` | 8 per project |
| `MAX_EVENT_AGE` | 1 day |
| `MAX_CLOCK_SKEW` | 5 minutes |
| Cycle prevention | A child commitment's id is always higher than its parent's |

A dependent commitment that can't fire is skipped with an event rather than reverting the whole transaction.

### Relayer routes
- `POST /webhooks/github`: the real GitHub webhook
- `POST /demo/release`: sends a signed demo release (demo mode only)
- `GET /health`

## 10. Demo seed data
| # | Owner | Trigger | Action |
|---|---|---|---|
| 0 | B | lib-a release of Major or above | 1 ETH migration bounty |
| 1 | C | #0 executes | 0.5 ETH bounty |
| 2 | B | #0 executes | 0.1 ETH grant to lib-a maintainer |
| 3 | C | #1 executes | 0.05 ETH grant to lib-a maintainer |

## 11. Current status
### Built
- Contracts for the core flow and the Domino cascade, compile-checked with solc
- Relayer: webhook verification, release classification and EIP-712 signing, with 6 tests passing
- Frontend running on http://localhost:5173
- README

### Not yet done
- Foundry isn't installed, so the contract tests have never run.
- Nothing has been deployed, so the frontend shows "No deployment found".
- There's no CI pipeline.
- There's no wallet connection; wagmi and RainbowKit are still to come.
- Blast Radius and the circuit breaker aren't built.
- The code and README still say "Chain of Consequences" rather than Kascade.
- A subscriber-slot blocking weakness is still open.
- `.env.example` contains Anvil public test keys.

### Upgrade plan (see `docs/BUILD_PROMPT.md`)
- Condition plug-ins (`ICondition`) and a separate `EscrowVault`
- An `ActionTrampoline` for grant calls
- Permissionless `execute` and `canExecute`
- A webhook receiver that verifies, queues, then acknowledges, with two levels of de-duplication
- A Tailwind, shadcn/ui, wagmi and RainbowKit UI
- CI with Slither

## 12. Pitch deck (Canva: Volto_COC)
1. **Problem:** "Open source runs on dependencies. Its money doesn't follow them."
2. **Current solutions:** "Today's tools watch or fund. None react." A Solution / What it is / Gap table.
3. **Our solution:** "One release falls, and the funding follows." The WHEN / IF / THEN example plus the USPs.
4. **Blockchain and Web 3.0:** "Code holds the money and the rules." Two columns plus the tech stack.

## 13. Likely reviewer questions
- **Why blockchain and not a database?** Funders from different organisations need a promise nobody can change. The contract holds the money and pays only when the rule is met.
- **Can GitHub data be faked?** The webhook HMAC is checked, the oracle signs the event with EIP-712, and the contract verifies the signer. The relayer can't forge an event.
- **Isn't the oracle a single point of trust?** Yes, in this version. The upgrade path is a quorum of signers, or zkTLS or Chainlink CRE.
- **What stops a double payout?** Each event id is marked as used on-chain.
- **Can the cascade loop or run out of gas?** No. Cycles are impossible, and depth and steps are capped.
- **Can a maintainer pay themselves?** No. Self-approval is blocked.
- **What if nobody fixes it?** The funder gets a refund after expiry.
- **Why not Chainlink Functions or OpenZeppelin Defender?** Chainlink Functions was deprecated in June 2026, and Defender shut down in July 2026.
- **Business model?** A small fee on executed payouts, or paid plans for companies managing many commitments.

## 14. Future work
- A CRE or zkTLS oracle, and a signer quorum
- UMA for slow, high-value payouts
- Insurance pools
- GitLab and npm adapters
- A GitHub App integration
- Stablecoin support
