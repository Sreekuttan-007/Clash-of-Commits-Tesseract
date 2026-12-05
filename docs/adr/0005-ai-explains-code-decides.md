# 0005. The AI helper only rephrases facts that deterministic code computed

**Status:** Accepted

## Context

A plain-English explanation of a graph node helps new users. A language model can also hallucinate amounts, be steered by text an attacker controls (project names are user input), and cost money per call.

## Decision

- The browser builds the facts with deterministic code (`web/src/lib/explain.ts`) from chain state.
- The relayer sends them to the model as one JSON-quoted string, under a system prompt that treats them as data.
- The model never computes or decides anything.
- `POST /explain` checks, in order: the endpoint is configured, the request comes from the app's own origin, the client is within its rate limit (20 per minute), the body is within the size cap, and the body passes the Zod schema.
- Before the facts reach the model, a prompt-injection filter strips control characters and override phrases.
- The model call has an 8 s timeout, and answers are cached.

## Consequences

- If the key is missing, the model fails or a client hits the rate limit, the bubble shows the deterministic summary. The app works fully offline and in CI.
- The model key never reaches the browser.
- Who gets paid, when and how much stays the contracts' decision alone.
