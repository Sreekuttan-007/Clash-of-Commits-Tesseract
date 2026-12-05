import { ACTION_LABEL, SEVERITY_LABEL, Status, TriggerKind, type Ecosystem } from "./domain";
import { formatEth } from "./format";
import { parseNodeId } from "./graph";
import { ExplainResponseSchema } from "./schemas";

/** Names come from a public registry; cap them so one cannot flood the model's input. */
const MAX_NAME = 60;
const clip = (text: string) => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME)}…` : text);

const STATUS_NAME = Object.fromEntries(Object.entries(Status).map(([name, value]) => [value, name])) as Record<number, string>;

/** Plain facts about one graph node, read from chain state. This is all the AI helper is told. */
export function nodeFacts(eco: Ecosystem, nodeId: string): string | undefined {
  const target = parseNodeId(nodeId);
  const name = (id: string) => clip(eco.projects.find((p) => p.id === id)?.name ?? "an unknown project");

  if (target.type === "project") {
    const project = eco.projects.find((p) => p.id === target.id);
    if (!project) return undefined;
    const upstream = eco.dependencies.filter((d) => d.downstream === project.id).map((d) => name(d.upstream));
    const downstream = eco.dependencies.filter((d) => d.upstream === project.id).map((d) => name(d.downstream));
    const funded = eco.commitments.filter((c) => c.projectId === project.id);
    const locked = funded.reduce((sum, c) => sum + c.escrow, 0n);
    return [
      `Project ${clip(project.name)}.`,
      `Depends on: ${upstream.join(", ") || "nothing"}.`,
      `Used by: ${downstream.join(", ") || "nothing"}.`,
      `${funded.length} commitment(s) fund it, ${formatEth(locked)} ETH in escrow.`,
    ].join(" ");
  }

  const c = eco.commitments.find((x) => String(x.id) === target.id);
  if (!c) return undefined;
  const trigger =
    c.trigger === TriggerKind.CommitmentExecuted
      ? `fires when commitment #${c.parentId ?? "?"} pays out (a cascade)`
      : `fires on a ${c.eventKind === 1 ? "security advisory" : "release"} of ${name(c.source)}${c.minSeverity !== null ? ` at ${SEVERITY_LABEL[c.minSeverity]} severity or worse` : ""}`;
  return [
    `Commitment #${c.id}: a ${ACTION_LABEL[c.action]} for ${name(c.projectId)}.`,
    `It ${trigger}.`,
    `Amount ${formatEth(c.amount)} ETH, ${formatEth(c.escrow)} ETH still in escrow.`,
    `Status: ${STATUS_NAME[c.status] ?? "unknown"}.`,
  ].join(" ");
}

/** Asks the relayer's AI helper. Returns undefined when it is off or failing, so callers fall back to the facts. */
export async function fetchExplanation(relayerUrl: string, facts: string, signal?: AbortSignal): Promise<string | undefined> {
  try {
    const response = await fetch(`${relayerUrl}/explain`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ facts }),
      signal,
    });
    if (!response.ok) return undefined;
    const parsed = ExplainResponseSchema.safeParse(await response.json());
    if (!parsed.success) return undefined;
    const { text } = parsed.data;
    // An empty answer is as good as none: the caller falls back to the plain facts.
    return text?.trim() === "" ? undefined : text;
  } catch {
    return undefined;
  }
}
