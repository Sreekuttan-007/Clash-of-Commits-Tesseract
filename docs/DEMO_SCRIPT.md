# Presenting Kascade

A five-minute live demo for judges. Everything shown is real: signed webhooks, EIP-712 oracle signatures and on-chain transactions on a local Anvil chain. The **Guided demo** panel tells you what to say at each step and has a button that does it.

## Before you present (5 minutes before)

1. Start the stack: `npm run dev` from the repo root (Foundry must be on `PATH`). Wait for `starting relayer on :8787`.
2. Open <http://localhost:5173> in a maximised browser window (1440 px wide or more shows the graph and the guide side by side).
3. Choose **Continue with demo wallet**.
4. In the *Guided demo* panel, click **Reset demo** twice. Every commitment in the table should read *Armed*.
5. Optional: set `GROQ_API_KEY` in `.env` before starting, so node explanations come from the model. Without it they fall back to a deterministic summary, which is fine.

## The story in one sentence

> When an upstream library breaks its users, the money to fix it is already escrowed on-chain, and it pays out automatically, downstream, as each fix lands.

## Track 1: Release cascade (about 3 minutes)

Keep the **Ecosystem** tab open. Click the **Run** button for each step; the guide moves on by itself once the chain confirms it.

| # | Step | Run button | What the audience sees | What to say (short version) |
| --- | --- | --- | --- | --- |
| 1 | Meet the ecosystem | *Done, next step* | The graph: lib-a upstream, project-b and project-c downstream | "lib-a is a library; b and c depend on it. Each card is money already locked in escrow, waiting for a rule to fire." |
| 2 | Dry-run the blast radius | *Play the dry run* | An animated preview of the cascade, labelled *Dry run* | "Before anything happens, the contract itself predicts which commitments fire and how much moves: 1.65 ETH. Nothing is sent." |
| 3 | lib-a ships a breaking release | *Send the release webhook* | #0 turns *Triggered*, a pulse on the graph, a toast | "GitHub sends a signed webhook. We verify the HMAC, an oracle key signs it, the contract checks the signature. project-b's 1 ETH bounty opens." |
| 4 | A contributor fixes project-b | *Run as Contributor* | The wallet switches to the contributor, #0 becomes *Fix submitted* | "Anyone can claim it by submitting the PR. Only a hash of the URL goes on-chain." |
| 5 | project-b approves | *Run as project-b maintainer* | The cascade animation: #0 pays, #2 pays lib-a, #1 opens | "This is the chain of consequences: one approval, three effects, in the same transaction." |
| 6 | The contributor fixes project-c | *Run as Contributor* | #1 becomes *Fix submitted* | "The cascade opened a second bounty downstream. Same contributor claims it." |
| 7 | project-c approves | *Run as project-c maintainer* | #1 and #3 pay | "One upstream release funded four payouts across the graph." |
| 8 | The contributor withdraws | *Withdraw as Contributor* | *Track complete* | "Payouts are pull payments. The vault accounts for every wei." |

## Track 2: Security advisory (about 1.5 minutes)

1. Click the **Security advisory** tab in the guide. It will ask you to reset, because this story starts from the seeded chain.
2. Click **Reset demo** twice (takes about a second).
3. Run the three steps:

| # | Step | What happens | What to say |
| --- | --- | --- | --- |
| 1 | A security advisory hits lib-a | Grants #2 and #3 go *Paused*, patch bounty #4 opens | "A CVE lands. The circuit breaker stops paying the vulnerable library and lends that escrow to whoever patches it." |
| 2 | A contributor submits the patch | #4 becomes *Fix submitted* | "A contributor submits the fix to lib-a." |
| 3 | lib-a approves | #4 pays, the grants resume | "Money followed the fix, not the vulnerable code. The grants resume with what is left." |

## Things worth pointing at if you have time

- **Click any node** on the graph: a short plain-English explanation appears (AI rephrases facts that deterministic code computed; it never decides amounts).
- **Act as** menu (top bar): the guide switches personas for you; before step 5, try approving as the *lib-a maintainer*: the contract refuses, and the UI explains why in plain English.
- **Activity** tab: every on-chain event, in order.
- **Create** tab: a new commitment is a sentence ("When lib-a ships a major release, pay 1 ETH to whoever migrates project-b").

## Closing line

> Kascade turns "someone should fix this" into escrowed money that moves the moment the fix lands, and every step you just saw is enforced by the contracts, not by us.

## If something goes wrong

| Symptom | Fix |
| --- | --- |
| A Run button does nothing visible | The step may already be done; the guide moves on when the chain confirms. Wait 2 seconds. |
| A transaction toast says it failed | Click **Reset demo** twice and start the track again. Each track takes under a minute to replay. |
| A toast says the demo could not be reset | The relayer was started without demo mode or against a non-Anvil chain. Restart with `npm run dev`. |
| The page shows "connect a wallet" | Choose **Continue with demo wallet** again. |
| Everything is stuck | Stop `npm run dev` (Ctrl+C), start it again, reload the page. It takes about 40 seconds. |

The whole flow is covered by `web/e2e/guided.spec.ts`, which clicks every Run button in a real browser on every CI build, so if CI is green the demo works.
