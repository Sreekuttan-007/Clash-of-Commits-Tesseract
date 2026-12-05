import {
  ACTION_LABEL,
  type Commitment,
  type Ecosystem,
  EventKind,
  type Project,
  SEVERITY_LABEL,
  Status,
  TriggerKind,
} from "./domain";
import { formatEth } from "./format";
import { parseNodeId } from "./graph";
import { ExplainResponseSchema } from "./schemas";

/** Names come from a public registry; cap them so one cannot flood the model's input. */
const MAX_NAME = 60;
const clip = (text: string) => (text.length > MAX_NAME ? `${text.slice(0, MAX_NAME)}…` : text);

const STATUS_NAME = Object.fromEntries(Object.entries(Status).map(([name, value]) => [value, name])) as Record<
  number,
  string
>;

type NameOf = (id: string) => string;

function projectFacts(eco: Ecosystem, project: Project, name: NameOf): string {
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

/** "fires on a release of lib-a at Major severity or worse", or the cascade equivalent. */
function triggerPhrase(c: Commitment, name: NameOf): string {
  if (c.trigger === TriggerKind.CommitmentExecuted)
    return `fires when commitment #${c.parentId ?? "?"} pays out (a cascade)`;
  const event = c.eventKind === EventKind.Advisory ? "security advisory" : "release";
  const severity = c.minSeverity !== null ? ` at ${SEVERITY_LABEL[c.minSeverity]} severity or worse` : "";
  return `fires on a ${event} of ${name(c.source)}${severity}`;
}

function commitmentFacts(c: Commitment, name: NameOf): string {
  return [
    `Commitment #${c.id}: a ${ACTION_LABEL[c.action]} for ${name(c.projectId)}.`,
    `It ${triggerPhrase(c, name)}.`,
    `Amount ${formatEth(c.amount)} ETH, ${formatEth(c.escrow)} ETH still in escrow.`,
    `Status: ${STATUS_NAME[c.status] ?? "unknown"}.`,
  ].join(" ");
}

/** Plain facts about one graph node, read from chain state. This is all the AI helper is told. */
export function nodeFacts(eco: Ecosystem, nodeId: string): string | undefined {
  const target = parseNodeId(nodeId);
  const name: NameOf = (id) => clip(eco.projects.find((p) => p.id === id)?.name ?? "an unknown project");
  if (target.type === "project") {
    const project = eco.projects.find((p) => p.id === target.id);
    return project && projectFacts(eco, project, name);
  }
  const commitment = eco.commitments.find((x) => String(x.id) === target.id);
  return commitment && commitmentFacts(commitment, name);
}

/** Asks the relayer's AI helper. Returns undefined when it is off or failing, so callers fall back to the facts. */
export async function fetchExplanation(
  relayerUrl: string,
  facts: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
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
