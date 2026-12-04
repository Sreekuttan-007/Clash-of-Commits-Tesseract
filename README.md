# Chain of Consequences

PS-BLK-01, Blockchain and Web3 track, Clash of Commits.

Open-source projects depend on each other, but the money and promises between them don't. When an upstream library ships a critical release, the projects below it have to migrate, and nothing makes anyone pay for that work.

Chain of Consequences lets a downstream project write that promise as a WHEN / IF / THEN commitment and lock the funds in a smart contract. A GitHub release triggers it. Paying one commitment can set off others.

## What it does

The core flow starts when Project B locks ETH against "Library A publishes a Major release or worse". When the release arrives, a bounty opens. A contributor submits a fix, Project B's maintainer approves it, and the contributor withdraws the money. If nothing happens before the expiry time, the funder can take a refund.

The Domino Engine lets a commitment wait on another commitment instead of a release. When the first one pays out, the next one reacts in the same transaction. It can open a new bounty or pay a fixed grant.

## The demo scenario

`npm run seed` registers `acme/lib-a`, `acme/project-b` and `acme/project-c`, then creates four commitments:

| # | Owner | When | Then |
|---|---|---|---|
| 0 | project-b | lib-a ships a Major or Critical release | open a 1 ETH migration bounty |
| 1 | project-c | #0 pays out | open a 0.5 ETH migration bounty |
| 2 | project-b | #0 pays out | grant 0.1 ETH to lib-a's maintainer |
| 3 | project-c | #1 pays out | grant 0.05 ETH to lib-a's maintainer |

## How it fits together

```
GitHub release webhook
  -> relayer: checks the HMAC, classifies the release, signs it (EIP-712)
  -> EventAdapter: checks signer, age and replay
  -> CommitmentEngine: opens bounties, pays grants, runs the cascade
  -> web app: reads the chain and draws the graph
```

| Folder | Contents |
|---|---|
| `contracts/` | `ProjectRegistry`, `CommitmentEngine`, `EventAdapter`, Foundry tests and scripts |
| `relayer/` | Node and TypeScript webhook server using viem |
| `frontend/` | React, React Flow and viem |
| `scripts/` | ABI export and deployment helpers |
| `deployments/` | contract addresses, written by the deploy script |

## Run it locally

You need Node 22 or newer, Git and [Foundry](https://getfoundry.sh).

```
npm run setup
git clone --depth 1 --branch v1.9.6 https://github.com/foundry-rs/forge-std contracts/lib/forge-std
cp .env.example .env
```

Skip the clone or the copy if `contracts/lib/forge-std` or `.env` already exists.

Start a local chain and leave it running:

```
npm run chain
```

In a second terminal:

```
npm run build
npm run deploy
npm run seed
npm run relayer
```

In a third terminal:

```
npm run web
```

Open http://localhost:5173.

## Walk through the demo

1. Click "Publish critical release of lib-a". Commitment #0 changes to Triggered.
2. Submit the PR for #0 as the contributor, then approve it as the maintainer. #0 is Executed, #1 opens and #2 pays.
3. Submit and approve #1. #3 pays.
4. Withdraw as the contributor and as lib-a.

To send a webhook from the command line instead of the button:

```
npm run simulate --prefix relayer -- --tag v2.0.0 --notes "BREAKING CHANGE: init() renamed"
```

## How releases are classified

| Release | Kind |
|---|---|
| Notes mention `[critical]`, `security` or a CVE number | Critical |
| Notes mention `BREAKING CHANGE` or `[breaking]`, or the tag is `x.0.0` | Major |
| Tag is `x.y.0` | Minor |
| Anything else | Patch |

Drafts, pre-releases and edits are ignored.

## Security

- Payouts are credited to a balance and withdrawn by the recipient. `withdraw` has a reentrancy guard.
- Only an address with the oracle role can sign events. The relayer key pays gas and cannot forge or change them.
- Each event id works once, and events older than a day are rejected.
- GitHub webhooks are checked with HMAC SHA-256 in constant time.
- A cascade commitment can only follow one that already exists, so loops cannot form.
- A cascade stops at depth 4 or after 16 commitments in one transaction. Expired or over-limit commitments are skipped without reverting the rest.
- Only the project's maintainer can approve a fix, and they cannot approve their own.

## Tests

```
npm test
```

This runs the Foundry tests in `contracts/test` (core flow, cascade, event adapter, including fuzz tests) and the relayer's webhook tests.

## Where each step of the problem statement lives

| Scenario step | Code |
|---|---|
| Ecosystem graph of Library A and two downstream projects | `frontend/src/Graph.tsx`, `contracts/src/ProjectRegistry.sol` |
| Project B creates a commitment and deposits escrow | `createReleaseCommitment` in `contracts/src/CommitmentEngine.sol` |
| A critical release reaches the chain through the event adapter | `relayer/src/server.ts`, `contracts/src/EventAdapter.sol` |
| A contributor submits the migration PR | `submitFix` |
| An authorised maintainer approves it | `approveFix` |
| The contract releases escrow | `approveFix`, then `withdraw` |
| A second downstream commitment reacts | `_cascade`, tested in `contracts/test/DominoEngine.t.sol` |

## Limits of this version

- Project B is not sent a separate notification. The web app shows the change by polling the chain every 1.5 seconds.
- A PR is recorded as a hash. The contract does not check GitHub for it, so the maintainer's approval is the check.
- The oracle is a single trusted key.
- Each upstream project and each commitment accepts at most 8 subscribers, and slots are never freed. Someone could fill them with tiny commitments and block others.
- The web app signs with Anvil's public test keys so one person can play every role. It is for local use only. Never put a real key in `.env`.
- The `/demo/release` endpoint exists only when `DEMO_MODE=true`.
