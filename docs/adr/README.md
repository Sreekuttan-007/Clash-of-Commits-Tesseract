# Architecture decision records

Each record states one decision, why it was made, and what it costs. They are short on purpose.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-pull-payments-single-vault.md) | All ETH lives in one vault; recipients pull their payments | Accepted |
| [0002](0002-two-relayer-keys.md) | The relayer uses separate keys to sign events and to pay gas | Accepted |
| [0003](0003-conditions-rechecked-on-chain.md) | Conditions are re-checked on-chain by allow-listed plugins | Accepted |
| [0004](0004-ack-then-queue-webhooks.md) | Webhooks are acknowledged at once and processed from a durable queue | Accepted |
| [0005](0005-ai-explains-code-decides.md) | The AI helper only rephrases facts that deterministic code computed | Accepted |
| [0006](0006-ui-reads-chain-only.md) | The web app holds no state of its own; it reads the chain and animates real events | Accepted |
