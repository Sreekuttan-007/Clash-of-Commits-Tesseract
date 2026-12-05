/**
 * Structural rules for the relayer, checked by reading the source. ESLint holds the per-function
 * limits (complexity 8, 40 lines, 4 parameters, nesting 3); these hold the module boundaries.
 *
 *     main  ->  server  ->  routes/  ->  services (store, worker, chain, explain, reconcile, demoReset)
 *                                  \->  pure modules (events, hmac, signer, requests, promptGuard, rateLimit, boundedMap, simulate, http)
 *
 * Pure modules do no I/O of their own: no database, no chain client, no HTTP server, no process
 * environment. That is what lets the security-critical parsing and signing be unit-tested exhaustively.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";

const SRC = import.meta.dirname;
const MAX_MODULE_LINES = 300;

/** Modules that must stay free of I/O. */
const PURE = ["events", "hmac", "signer", "requests", "promptGuard", "rateLimit", "boundedMap", "simulate", "http"];
/** What a pure module may not import: storage, chain clients, servers, the environment. */
const IO_IMPORTS =
  /from "(node:sqlite|node:fs|node:child_process|\.\/(store|chain|worker|server|main|config|reconcile|demoReset|githubApi)\.js|\.\/routes\/)/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "generated" ? [] : sourceFiles(path);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [path] : [];
  });
}

const FILES = sourceFiles(SRC).map((path) => ({
  rel: relative(SRC, path).split(sep).join("/"),
  text: readFileSync(path, "utf8"),
}));
const file = (rel: string) => FILES.find((f) => f.rel === rel);

describe("architecture", () => {
  it("pure modules do no I/O", () => {
    for (const name of PURE) assert.ok(file(`${name}.ts`), `${name}.ts exists`);
    const leaks = PURE.filter((name) => IO_IMPORTS.test(file(`${name}.ts`)!.text));
    assert.deepEqual(leaks, []);
  });

  it("routes never reach back up to the server or the entry point", () => {
    const routes = FILES.filter((f) => f.rel.startsWith("routes/"));
    assert.ok(routes.length >= 3);
    const upward = routes.filter((f) => /from "\.\.\/(server|main)\.js"/.test(f.text)).map((f) => f.rel);
    assert.deepEqual(upward, []);
  });

  it("only the entry points read the process environment", () => {
    const readers = FILES.filter((f) => f.text.includes("process.env")).map((f) => f.rel);
    assert.deepEqual(readers.sort(), ["main.ts", "reconcile-cli.ts"]);
  });

  it("keeps every module small", () => {
    const large = FILES.filter((f) => f.text.split("\n").length > MAX_MODULE_LINES).map((f) => f.rel);
    assert.deepEqual(large, []);
  });
});

describe("documentation", () => {
  const DECLARATION =
    /^export (default )?(async )?(function|class|interface|type [A-Z]\w* *[=<]|const \w+ = (async )?\()/;

  it("documents every exported function, class and type", () => {
    const undocumented = FILES.flatMap(({ rel, text }) => {
      const lines = text.split("\n");
      return lines.flatMap((line, i) => {
        if (!DECLARATION.test(line)) return [];
        return lines
          .slice(Math.max(0, i - 3), i)
          .join("\n")
          .includes("*/")
          ? []
          : [`${rel}:${i + 1}`];
      });
    });
    assert.deepEqual(undocumented, []);
  });

  it("logs only through the logger, except the command-line tool's own output", () => {
    const direct = FILES.filter((f) => /console\.(log|error|warn)/.test(f.text)).map((f) => f.rel);
    assert.deepEqual(direct.sort(), ["logger.ts", "reconcile-cli.ts"]);
  });
});
