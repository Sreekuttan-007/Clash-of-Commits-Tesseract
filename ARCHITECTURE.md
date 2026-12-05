# Kascade architecture

Kascade turns "someone should fix this" into escrowed money that moves the moment the fix lands. It has three parts:

- **Contracts** hold the money and enforce the rules.
- **The relayer** turns GitHub webhooks into signed on-chain events.
- **The web app** lets people create commitments, claim bounties and watch the cascade.

Every boundary between the parts is validated, and each part's internal layering is checked by a test.

## The three parts

```mermaid
flowchart LR
  GH[GitHub] -->|signed webhook| REL[Relayer]
  REL -->|EIP-712 signed event| ADP[EventAdapter]
  ADP --> ENG[CommitmentEngine]
  ENG --> VAULT[(EscrowVault)]
  WEB[Web app] -->|transactions| ENG
  WEB -->|view calls| BR[BlastRadius]
  WEB -->|/explain, demo only: /dev/*| REL
```

| Part | Holds | Trusts |
| --- | --- | --- |
| `contracts/` | All ETH (only in `EscrowVault`), the dependency graph, every commitment and its state | The oracle signer role, the admin, each project's own maintainers |
| `relayer/` | A durable delivery queue (SQLite). It never holds funds. | GitHub's HMAC, and its own two keys: the oracle key signs, the submitter key pays gas |
| `web/` | Nothing. All state is read from the chain. | Nothing it receives: every response is parsed with Zod |

## Relayer layers

```mermaid
flowchart TB
  main["main.ts<br/>wiring, process environment"] --> server["server.ts<br/>route table, security headers, CORS, 500s"]
  server --> routes["routes/<br/>webhook, explain, demo"]
  routes --> services["services<br/>store, worker, chain, explain, reconcile, demoReset"]
  routes --> pure["pure modules<br/>events, hmac, signer, requests, promptGuard, rateLimit, simulate, http"]
  services --> pure
```

| Layer | Modules | Rule |
| --- | --- | --- |
| Entry points | `main.ts`, `reconcile-cli.ts` | The only modules that read `process.env`. `config.ts` validates what they read. |
| Server | `server.ts` | Routes requests and sets headers. It holds no business logic. |
| Routes | `routes/*.ts` | Each route validates its input and calls services. Routes never import `server` or `main`. |
| Services | `store`, `worker`, `chain`, `explain`, `reconcile`, `demoReset` | Do the I/O: SQLite, the chain, Groq, GitHub. |
| Pure modules | `events`, `hmac`, `signer`, `requests`, `promptGuard`, `rateLimit`, `simulate`, `http` | No database, chain client, server or environment. These modules hold the security-critical parsing and signing, so they can be tested exhaustively, including property-based tests. |

`relayer/src/architecture.test.ts` fails if any of these rules breaks.

## Web layers

```mermaid
flowchart TB
  root["App.tsx, Workspace.tsx<br/>composition"] --> components["components/<br/>screens, panels, graph, guide"]
  components --> hooks["hooks/<br/>chain reads, transactions, players"]
  hooks --> wallet["wallet/<br/>wagmi config, demo wallet"]
  hooks --> lib["lib/<br/>pure logic and types"]
  wallet --> lib
  components --> lib
  ui["components/ui/<br/>design-system primitives"] --> lib
```

| Layer | Holds | May import |
| --- | --- | --- |
| `lib/` | Domain types, builders, validators, cascade maths, the demo script. No React state, no wagmi. | `generated/` ABIs |
| `wallet/` | The wagmi config and the local demo wallet | `lib/` |
| `hooks/` | Chain reads (react-query), transactions, the cascade player, the guided-demo runner | `lib/`, `wallet/`, `generated/` |
| `components/` | Screens and panels. `components/ui/` holds the primitives and never touches app state. | `hooks/`, `lib/`, `wallet/` |

`web/src/architecture.test.ts` fails if an import points up a layer, if a primitive imports app state, or if a module grows past 300 lines.

## Code quality rules (enforced, not aspirational)

| Rule | Limit | Enforced by |
| --- | --- | --- |
| Cyclomatic complexity per function | 8 | ESLint `complexity` |
| Function length | 40 lines (60 for components, because JSX puts one attribute per line) | ESLint `max-lines-per-function` |
| Parameters | 4 (group the rest into an object) | ESLint `max-params` |
| Nesting | 3 blocks, 3 callbacks | ESLint `max-depth`, `max-nested-callbacks` |
| Module size | 300 lines | `architecture.test.ts` |
| Documentation | Every exported function, component, hook, class and type has a doc comment | `architecture.test.ts` |
| Types | `strict` plus `noUncheckedIndexedAccess`; no non-null assertions (`!`) outside tests; type-aware lint presets; zero warnings | `tsc`, ESLint |
| Node scripts | `scripts/` meets the same per-function limits and is type-checked through JSDoc (`strict`) | `npm run lint:scripts`, `npm run typecheck:scripts` |
| Format | Prettier, checked in CI | `npm run format:check` |

## Key flows

**A release fires a bounty.**

1. GitHub posts a release webhook.
2. The receiver verifies the HMAC over the raw bytes, stores the delivery id, and answers 202 within milliseconds.
3. The worker classifies the release (semver jump plus the notes) and resolves the tag to its real commit.
4. The worker signs the event with EIP-712 and submits it with a separate gas key.
5. `EventAdapter` verifies the signer, the deadline and replay protection, then notifies the engine.
6. The engine re-checks every condition on-chain and opens the bounty.

**An approval cascades.**

1. A maintainer approves a submitted fix.
2. In the same transaction, the bounty is credited to the claimant, grants that depend on it pay, and downstream bounties open.
3. The cascade has depth and step caps, and any step whose condition fails is skipped rather than reverting the transaction.

**The UI animates what really happened.**

- The graph's cascade animation is built from the chain's own events, in their real order and amounts.
- The dry run uses the contract's `BlastRadius.preview` view, so the UI never invents a number.

## Decisions

Architecture decision records are in [docs/adr](docs/adr/README.md).
