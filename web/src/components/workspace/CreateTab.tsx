import { useCallback, useState } from "react";
import { CommitmentBuilder } from "@/components/CommitmentBuilder";
import { useContracts, useDeployment } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import type { useViewer } from "@/hooks/viewer";
import type { Ecosystem } from "@/lib/domain";

/** The Create tab: the commitment builder wired to the escrowing transaction. */
export function CreateTab({
  ecosystem,
  viewer,
  onCreated,
}: {
  ecosystem: Ecosystem | undefined;
  viewer: ReturnType<typeof useViewer>;
  onCreated: () => void;
}) {
  const { releaseSeverityCondition } = useDeployment();
  const { engine } = useContracts();
  const tx = useTx();
  const [busy, setBusy] = useState(false);

  const dependenciesOf = useCallback(
    (projectId: string) => {
      const ids = new Set(ecosystem?.dependencies.filter((d) => d.downstream === projectId).map((d) => d.upstream));
      return (ecosystem?.projects ?? []).filter((p) => ids.has(p.id));
    },
    [ecosystem],
  );

  return (
    <CommitmentBuilder
      projects={ecosystem?.projects ?? []}
      commitments={ecosystem?.commitments ?? []}
      maintainedProjects={viewer.maintainedProjects}
      dependenciesOf={dependenciesOf}
      conditionAddress={releaseSeverityCondition}
      busy={busy}
      onSubmit={async (params, value) => {
        setBusy(true);
        try {
          await tx.run("Create commitment", { ...engine, functionName: "createCommitment", args: [params], value });
          onCreated();
        } catch {
          // the transaction toast already shows what went wrong
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
