import { useQuery } from "@tanstack/react-query";
import { Sparkles, X } from "lucide-react";
import { useDeployment } from "@/hooks/deployment";
import type { Ecosystem } from "@/lib/domain";
import { fetchExplanation, nodeFacts } from "@/lib/explain";

/** A speech bubble over the graph: the AI helper's short take on the clicked node. */
export function NodeExplainer({
  ecosystem,
  nodeId,
  onClose,
}: {
  ecosystem: Ecosystem;
  nodeId: string;
  onClose: () => void;
}) {
  const { relayerUrl } = useDeployment();
  const facts = nodeFacts(ecosystem, nodeId);
  const { data, isPending } = useQuery({
    queryKey: ["explain", facts],
    enabled: facts !== undefined,
    // No client cache, so every click shows the loading bubble; the relayer caches the Groq answer.
    gcTime: 0,
    queryFn: async ({ signal }) => {
      // Hold the thinking bubble briefly so it reads as an answer arriving, even when the summary is instant.
      const [ai] = await Promise.all([
        fetchExplanation(relayerUrl, facts!, signal),
        new Promise((r) => setTimeout(r, 1_000)),
      ]);
      return { ai };
    },
  });
  if (!facts) return null;

  return (
    <div className="pointer-events-none absolute right-4 top-4 z-10 flex max-w-xs flex-col items-end">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto relative rounded-[1.75rem] border border-line bg-surface px-5 py-4 text-sm leading-relaxed shadow-lg"
      >
        <div className="mb-1 flex items-center gap-2 text-xs font-medium text-cyan">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          {isPending ? "Thinking" : data?.ai ? "AI helper" : "Summary"}
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-full p-1 text-muted hover:text-fg"
            aria-label="Close explanation"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        {isPending ? (
          <p className="flex gap-1.5 py-1.5" aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-2 w-2 animate-bounce rounded-full bg-muted"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </p>
        ) : (
          <p>{data?.ai ?? facts}</p>
        )}
      </div>
      {/* Cloud tail: two shrinking puffs, like a thought bubble. */}
      <span aria-hidden className="mr-10 mt-1 h-3.5 w-3.5 rounded-full border border-line bg-surface shadow" />
      <span aria-hidden className="mr-14 mt-1 h-2 w-2 rounded-full border border-line bg-surface shadow" />
    </div>
  );
}
