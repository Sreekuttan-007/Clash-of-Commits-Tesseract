import type { ReactNode } from "react";
import { Input, Select } from "@/components/ui/form";
import type { Project } from "@/lib/domain";

/**
 * Inline controls for the builder sentence. Each one is labelled once: the label is both the
 * accessible name of the control and its hover title.
 */
export function SlotSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center align-middle" title={label}>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="w-auto">
        {children}
      </Select>
    </span>
  );
}

/** An inline text or number slot in the builder sentence, labelled for screen readers. */
export function SlotInput({
  label,
  value,
  onChange,
  type = "text",
  min,
  width = "w-24",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "date";
  min?: string;
  width?: string;
}) {
  return (
    <span className="inline-flex items-center align-middle" title={label}>
      <Input
        aria-label={label}
        type={type}
        inputMode={type === "text" ? "decimal" : undefined}
        min={min}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={width}
      />
    </span>
  );
}

/** The `<option>` list of projects for a slot select. */
export function ProjectOptions({ projects }: { projects: readonly Project[] }) {
  return projects.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  ));
}

/** The capitalised WHEN / IF / THEN markers between the slots. */
export const Keyword = ({ children }: { children: ReactNode }) => (
  <span className="text-xs font-semibold">{children}</span>
);
