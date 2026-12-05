// Lints the Node scripts in scripts/ (dev stack, ABI export, bundle budget, live scenario).
// relayer/ and web/ have their own, type-aware configs; the scripts are plain ESM, type-checked
// separately by `tsc -p scripts` through their JSDoc. The same per-function limits apply everywhere.
import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["**/node_modules/**", "relayer/**", "web/**", "contracts/**", "deployments/**"] },
  {
    files: ["scripts/**/*.mjs", "eslint.config.js"],
    ...js.configs.recommended,
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: globals.node },
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      eqeqeq: ["error", "always"],
      "prefer-const": "error",
      "no-var": "error",
      complexity: ["error", 8],
      "max-depth": ["error", 3],
      "max-nested-callbacks": ["error", 3],
      "max-params": ["error", 4],
      "max-lines-per-function": ["error", { max: 40, skipBlankLines: true, skipComments: true }],
      "max-lines": ["error", { max: 300 }],
    },
  },
];
