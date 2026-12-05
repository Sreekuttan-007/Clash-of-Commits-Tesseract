import { createHash } from "node:crypto";
import type { Plugin } from "vite";

/**
 * Adds a Content-Security-Policy to the production build. Inline scripts (only the theme loader in
 * index.html) are allowed by their SHA-256 hash, so no other inline script can run. Development is
 * left alone because Vite's dev server injects its own inline scripts for hot reload.
 */
export function contentSecurityPolicy(): Plugin {
  return {
    name: "kascade-csp",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
        const hashes = inline.map(
          (m) =>
            `'sha256-${createHash("sha256")
              .update(m[1] ?? "")
              .digest("base64")}'`,
        );
        const policy = [
          "default-src 'self'",
          `script-src 'self' ${hashes.join(" ")}`,
          // React and the wallet modal set inline style attributes.
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https:",
          "font-src 'self' data:",
          // The chain RPC and the relayer are configured per deployment, so any http(s)/ws(s) origin.
          "connect-src 'self' http: https: ws: wss:",
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join("; ");
        return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}
