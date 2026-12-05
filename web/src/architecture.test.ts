/**
 * Structural rules for the web app, checked by reading the source. They hold the layering and the
 * documentation standard in place as the code changes; ESLint holds the per-function limits
 * (complexity 8, 40 lines, 4 parameters, nesting 3).
 *
 *     components  ->  hooks  ->  wallet  ->  lib  ->  generated
 *
 * `lib/` is pure logic and types: it never imports React state, wagmi hooks or components.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname);
const LAYERS = ["lib", "wallet", "hooks", "components"] as const;
type Layer = (typeof LAYERS)[number];

/** What each layer may import from inside `src/` (besides itself). */
const ALLOWED: Record<Layer, readonly string[]> = {
  lib: ["generated"],
  wallet: ["lib"],
  hooks: ["lib", "wallet", "generated"],
  components: ["hooks", "lib", "wallet"],
};
const MAX_MODULE_LINES = 300;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "generated" ? [] : sourceFiles(path);
    // Test files and the shared test fixtures are not part of the app.
    return /\.tsx?$/.test(name) && !/(\.test\.tsx?|^test-[\w-]+\.tsx?)$/.test(name) ? [path] : [];
  });
}

const FILES = sourceFiles(SRC).map((path) => ({
  rel: relative(SRC, path).split(sep).join("/"),
  text: readFileSync(path, "utf8"),
}));

const layerOf = (rel: string): string | undefined => (rel.includes("/") ? rel.split("/")[0] : undefined);

/** Top-level folders a file imports through the `@/` alias. */
const importedLayers = (text: string) => [...text.matchAll(/from "@\/([^/"]+)/g)].map((m) => m[1]!);

describe("architecture", () => {
  it("finds the source of every layer", () => {
    const layers = new Set(FILES.map((f) => layerOf(f.rel)));
    for (const layer of LAYERS) expect(layers).toContain(layer);
  });

  it("imports only point down the layers", () => {
    const violations = FILES.flatMap(({ rel, text }) => {
      const layer = layerOf(rel) as Layer | undefined;
      if (!layer || !LAYERS.includes(layer)) return [];
      return importedLayers(text)
        .filter((target) => target !== layer && !ALLOWED[layer].includes(target))
        .map((target) => `${rel} imports @/${target}`);
    });
    expect(violations).toEqual([]);
  });

  it("keeps the design-system primitives free of app state", () => {
    const ui = FILES.filter((f) => f.rel.startsWith("components/ui/"));
    const leaks = ui.filter((f) => /from "@\/(hooks|wallet)|from "@\/components\/(?!ui\/)/.test(f.text));
    expect(leaks.map((f) => f.rel)).toEqual([]);
  });

  it("keeps every module small", () => {
    const large = FILES.filter((f) => f.text.split("\n").length > MAX_MODULE_LINES).map((f) => f.rel);
    expect(large).toEqual([]);
  });
});

describe("documentation", () => {
  const DECLARATION =
    /^export (default )?(async )?(function|class|interface|type [A-Z]\w* *[=<]|const \w+ = (async )?\()/;

  it("documents every exported function, component, hook, class and type", () => {
    const undocumented = FILES.flatMap(({ rel, text }) => {
      const lines = text.split("\n");
      return lines.flatMap((line, i) => {
        if (!DECLARATION.test(line)) return [];
        const before = lines.slice(Math.max(0, i - 3), i).join("\n");
        return before.includes("*/") ? [] : [`${rel}:${i + 1}`];
      });
    });
    expect(undocumented).toEqual([]);
  });

  it("explains every lint suppression on the line itself", () => {
    const bare = FILES.flatMap(({ rel, text }) =>
      text
        .split("\n")
        .map((line, i) => ({ line, at: `${rel}:${i + 1}` }))
        .filter(({ line }) => line.includes("eslint-disable") && !line.includes(" -- ")),
    );
    expect(bare.map((b) => b.at)).toEqual([]);
  });

  it("has no debugging leftovers", () => {
    const leftovers = FILES.filter((f) => /console\.log|debugger;|@ts-ignore/.test(f.text)).map((f) => f.rel);
    expect(leftovers).toEqual([]);
  });
});
