/** A flat coloured tile for a maintainer address, since we have no profile pictures. */
export function Avatar({ seed, label, size = 32 }: { seed: string; label: string; size?: number }) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-md font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.45,
        background: `hsl(${hash % 360} 38% 66%)`,
        color: `hsl(${hash % 360} 45% 14%)`,
      }}
    >
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}
