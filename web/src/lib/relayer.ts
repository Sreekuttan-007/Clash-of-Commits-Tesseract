/** Calls to the relayer's demo endpoints. They exist only when the relayer runs with DEMO_MODE=true. */

export type SimulatedEvent = "release" | "advisory";

/** Asks the relayer to send itself a real, HMAC-signed GitHub webhook for acme/lib-a. */
export async function simulateWebhook(relayerUrl: string, event: SimulatedEvent): Promise<void> {
  const response = await fetch(`${relayerUrl}/dev/simulate`, {
    method: "POST",
    body: JSON.stringify({ kind: event, repo: "acme/lib-a" }),
  });
  if (!response.ok) throw new Error(`The relayer answered ${response.status}. Is it running in DEMO_MODE?`);
}

/** Rolls the local chain back to the freshly seeded demo and empties the relayer's queue. */
export async function resetDemo(relayerUrl: string): Promise<void> {
  const response = await fetch(`${relayerUrl}/dev/reset`, { method: "POST" });
  if (!response.ok) throw new Error(`The relayer could not reset the demo (HTTP ${response.status}).`);
}
