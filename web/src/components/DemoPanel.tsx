import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Megaphone, ShieldAlert } from "lucide-react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/card";
import { useDeployment } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import { DeliveriesResponseSchema, type DeliveryRowSchema } from "@/lib/schemas";
import type { z } from "zod";

type DeliveryRow = z.infer<typeof DeliveryRowSchema>;

const TONE: Record<DeliveryRow["status"], Tone> = {
  pending: "amber",
  processing: "amber",
  done: "ok",
  ignored: "neutral",
  failed: "bad",
};

/**
 * Development only. Each button asks the relayer to send itself a real, HMAC-signed GitHub
 * webhook, so the whole path is exercised: signature check, queue, EIP-712 signing, on-chain
 * verification. The secret never reaches the browser.
 */
export function DemoPanel() {
  const { relayerUrl } = useDeployment();
  const tx = useTx();

  const deliveries = useQuery({
    queryKey: ["deliveries"],
    queryFn: async () =>
      DeliveriesResponseSchema.parse(await (await fetch(`${relayerUrl}/deliveries`)).json()).deliveries,
    refetchInterval: 2_000,
    retry: false,
  });

  const simulate = useMutation({
    mutationFn: async (kind: "release" | "advisory") => {
      const response = await fetch(`${relayerUrl}/dev/simulate`, {
        method: "POST",
        body: JSON.stringify({ kind, repo: "acme/lib-a" }),
      });
      if (!response.ok) throw new Error(`The relayer answered ${response.status}. Is it running in DEMO_MODE?`);
    },
    onSuccess: (_data, kind) => {
      tx.notify(`Sent a signed ${kind === "release" ? "critical release" : "security advisory"} webhook for lib-a.`);
      void deliveries.refetch();
    },
    onError: (error) => tx.notify(`Could not reach the relayer. ${error.message}`),
  });

  return (
    <Section
      title="Demo control panel"
      hint="Development only. Sends a real HMAC-signed webhook to the relayer, as GitHub would."
    >
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={simulate.isPending} onClick={() => simulate.mutate("release")}>
          {simulate.isPending && simulate.variables === "release" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Megaphone className="h-4 w-4" aria-hidden />
          )}
          Publish critical release of lib-a
        </Button>
        <Button variant="outline" disabled={simulate.isPending} onClick={() => simulate.mutate("advisory")}>
          {simulate.isPending && simulate.variables === "advisory" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <ShieldAlert className="h-4 w-4" aria-hidden />
          )}
          Publish security advisory
        </Button>
      </div>
      {simulate.isError && (
        <p role="alert" className="text-sm text-bad">
          {simulate.error.message}
        </p>
      )}
      <div>
        <h3 className="mb-1 text-sm font-medium text-muted">Relayer queue</h3>
        {deliveries.isError ? (
          <p className="text-sm text-bad">Relayer unreachable at {relayerUrl}.</p>
        ) : (deliveries.data ?? []).length === 0 ? (
          <p className="text-sm text-muted">No webhooks received yet.</p>
        ) : (
          <ul className="space-y-1">
            {deliveries.data?.slice(0, 4).map((d) => (
              <li key={d.deliveryId} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate text-muted">{d.eventName}</span>
                <Badge tone={TONE[d.status]} title={d.detail ?? undefined}>
                  {d.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}
