import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ThemeToggle } from "@/components/ThemeToggle";
import { resolveTheme, setTheme } from "./theme";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = "dark";
});

describe("theme", () => {
  it("falls back to the system preference when nothing is saved", () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes("light"), media: query })) as typeof window.matchMedia;
    expect(resolveTheme()).toBe("light");
  });

  it("prefers a saved choice over the system", () => {
    localStorage.setItem("kascade:theme", "dark");
    expect(resolveTheme()).toBe("dark");
  });

  it("the toggle switches theme, reports its state and remembers the choice", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    const button = screen.getByRole("button", { name: /dark theme on/i });
    expect(button).toHaveAttribute("aria-pressed", "false");

    await user.click(button);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getByRole("button", { name: /light theme on/i })).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("kascade:theme")).toBe("light");

    act(() => setTheme("dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("button", { name: /dark theme on/i })).toHaveAttribute("aria-pressed", "false");
  });
});

// ---- WCAG AA, computed from the real tokens in index.css ------------------------------------

// Vitest runs from the web/ package root.
const css = readFileSync(join(process.cwd(), "src", "index.css"), "utf8");

function tokens(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1] as string, m[2] as string]));
}
const dark = tokens(css.slice(css.indexOf("@theme"), css.indexOf("}", css.indexOf("@theme"))));
const light = { ...dark, ...tokens(css.slice(css.indexOf(':root[data-theme="light"]'), css.indexOf("}", css.indexOf(':root[data-theme="light"]')))) };

const channel = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi as number) + 0.05) / ((lo as number) + 0.05);
};

describe.each([
  ["dark", dark],
  ["light", light],
])("%s palette meets WCAG AA", (_name, t) => {
  it("body and secondary text are legible on both surfaces", () => {
    for (const surface of ["bg", "surface", "surface-2"] as const) {
      expect(contrast(t.fg as string, t[surface] as string)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.muted as string, t[surface] as string)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("every accent is legible as text", () => {
    for (const accent of ["cyan", "amber", "ok", "bad", "violet"] as const) {
      for (const surface of ["bg", "surface"] as const) {
        expect(contrast(t[accent] as string, t[surface] as string), `${accent} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("the primary button's label is legible on its fill", () => {
    expect(contrast(t.bg as string, t.cyan as string)).toBeGreaterThanOrEqual(4.5);
  });
});
