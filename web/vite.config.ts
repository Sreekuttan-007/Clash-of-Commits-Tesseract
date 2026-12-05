/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { contentSecurityPolicy } from "./csp";

export default defineConfig({
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  build: {
    // The wallet SDK vendor chunks are third-party and lazy-loaded; app code stays under 200 kB.
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Split heavy vendors so the app shell loads and caches independently.
        manualChunks: {
          react: ["react", "react-dom"],
          web3: ["viem", "wagmi", "@rainbow-me/rainbowkit", "@tanstack/react-query"],
          graph: ["@xyflow/react"],
          motion: ["framer-motion"],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      // Generated ABIs, the entry point, test fixtures and the WebGL scene are not unit-testable logic.
      exclude: [
        "src/generated/**",
        "src/main.tsx",
        "src/test-*.{ts,tsx}",
        "src/**/*.test.{ts,tsx}",
        "src/components/login/BlockScene.tsx",
      ],
      reporter: ["text-summary", "json-summary"],
      // CI fails if coverage drops below today's level (whole app, not only the logic layer).
      thresholds: { lines: 95, statements: 94, functions: 92, branches: 84 },
    },
  },
});
