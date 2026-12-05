import { Badge } from "@/components/ui/badge";
import { STATUS_META } from "@/components/statusMeta";
import type { Status } from "@/lib/domain";

/** A commitment's status as a coloured badge with a plain-English label. */
export function StatusBadge({ status }: { status: Status }) {
  const { label, icon: Icon, tone, hint } = STATUS_META[status];
  return (
    <Badge tone={tone} title={hint}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </Badge>
  );
}
