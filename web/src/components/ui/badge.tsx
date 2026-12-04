import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const badgeVariants = cva("inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium", {
  variants: {
    tone: {
      neutral: "border-line bg-surface-2 text-muted",
      cyan: "border-cyan/40 bg-cyan/10 text-cyan",
      amber: "border-amber/40 bg-amber/10 text-amber",
      ok: "border-ok/40 bg-ok/10 text-ok",
      bad: "border-bad/40 bg-bad/10 text-bad",
      violet: "border-violet/40 bg-violet/10 text-violet",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export type Tone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

export function Badge({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
