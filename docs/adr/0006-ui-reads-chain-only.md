# 0006. The web app holds no state of its own; it reads the chain and animates real events

**Status:** Accepted

## Context

A demo UI is tempting to fake: hard-coded amounts, scripted animations. Judges and users need to trust that what they see is what the contracts did.

## Decision

- The ecosystem is rebuilt from the registry's events and the engine's state, re-read every 5 s and on every contract event.
- The cascade animation is built either from the chain's own events (`cascadeFromActivity`) or from the contract's `BlastRadius.preview` view (`cascadeFromPreview`).
- The guided demo ticks a step off only when chain state shows it happened.
- All shared logic lives in `lib/` as pure functions, so the rules the UI applies are unit- and property-tested.

## Consequences

- Reloading the page loses nothing, and two browsers always agree.
- The animation can never show an amount the chain did not move.
- The cost is a few RPC reads per refresh. Reads run in parallel, the graph rebuilds only when a pulse starts or ends, and the first-load bundle stays under a 330 kB budget checked in CI.
