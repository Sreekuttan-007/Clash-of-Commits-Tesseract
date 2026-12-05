import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Megaphone, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/card";
import { useDeployment } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import { simulateWebhook, type SimulatedEvent } from "@/lib/relayer";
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

const QUEUE_REFRESH_MS = 2_000;
const QUEUE_ROWS = 4;

/** One "publish" button; shows a spinner while its own webhook is in flight. */
function PublishButton({
  event,
  simulate,
  children,
}: {
  event: SimulatedEvent;
  simulate: { isPending: boolean; variables?: SimulatedEvent; mutate: (event: SimulatedEvent) => void };
  children: ReactNode;
}) {
  const busy = simulate.isPending && simulate.variables === event;
  const Icon = event === "release" ? Megaphone : ShieldAlert;
  return (
    <Button
      variant={event === "release" ? "primary" : "outline"}
      disabled={simulate.isPending}
      onClick={() => simulate.mutate(event)}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
      {children}
    </Button>
  );
}

/** The relayer's most recent deliveries and their status. */
function RelayerQueue({
  rows,
  unreachable,
  relayerUrl,
}: {
  rows: DeliveryRow[] | undefined;
  unreachable: boolean;
  relayerUrl: string;
}) {
  if (unreachable) return <p className="text-sm text-bad">Relayer unreachable at {relayerUrl}.</p>;
  if (!rows?.length) return <p className="text-sm text-muted">No webhooks received yet.</p>;
  return (
    <ul className="space-y-1">
      {rows.slice(0, QUEUE_ROWS).map((d) => (
        <li key={d.deliveryId} className="flex items-center justify-between gap-2 text-sm">
          <span className="truncate text-muted">{d.eventName}</span>
          <Badge tone={TONE[d.status]} title={d.detail ?? undefined}>
            {d.status}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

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
    refetchInterval: QUEUE_REFRESH_MS,
    retry: false,
  });

  const simulate = useMutation({
    mutationFn: (kind: SimulatedEvent) => simulateWebhook(relayerUrl, kind),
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
        <PublishButton event="release" simulate={simulate}>
          Publish critical release of lib-a
        </PublishButton>
        <PublishButton event="advisory" simulate={simulate}>
          Publish security advisory
        </PublishButton>
      </div>
      {simulate.isError && (
        <p role="alert" className="text-sm text-bad">
          {simulate.error.message}
        </p>
      )}
      <div>
        <h3 className="mb-1 text-sm font-medium text-muted">Relayer queue</h3>
        <RelayerQueue rows={deliveries.data} unreachable={deliveries.isError} relayerUrl={relayerUrl} />
      </div>
    </Section>
  );
}
