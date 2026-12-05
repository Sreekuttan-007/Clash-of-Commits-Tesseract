import { z } from "zod";
import { MAX_FACTS_LENGTH } from "./explain.js";
import { DEMO_REPOSITORIES, type DemoRepository } from "./simulate.js";

/** Body of POST /explain: the plain facts about one graph node. */
export const ExplainBodySchema = z.object({
  facts: z.string().trim().min(1).max(MAX_FACTS_LENGTH),
});

const demoRepositories = Object.keys(DEMO_REPOSITORIES) as [DemoRepository, ...DemoRepository[]];

/** Body of POST /dev/simulate: which kind of event to fake, and for which demo repository. */
export const SimulateBodySchema = z.object({
  kind: z.enum(["release", "advisory"]),
  repo: z.enum(demoRepositories).default("acme/lib-a"),
});

/** A parsed request body, or why it was rejected. */
export type BodyResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Parses a raw request body as JSON and validates it, with a short client-facing error. */
export function parseBody<T>(raw: Buffer, schema: z.ZodType<T>): BodyResult<T> {
  let json: unknown;
  try {
    json = JSON.parse(raw.toString("utf8") || "{}");
  } catch {
    return { ok: false, error: "body must be JSON" };
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { ok: true, data: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, error: issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "invalid body" };
}
