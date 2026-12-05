import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src/generated", "test-results", "playwright-report", "eslint.config.js"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Keep every function easy to follow and easy to test: at most 8 independent paths, 3 levels
      // of nesting, 3 nested callbacks, 4 parameters (group the rest into an object) and 40 lines.
      complexity: ["error", 8],
      "max-depth": ["error", 3],
      "max-nested-callbacks": ["error", 3],
      "max-params": ["error", 4],
      "max-lines-per-function": ["error", { max: 40, skipBlankLines: true, skipComments: true }],
      // Indexing may miss (noUncheckedIndexedAccess): handle the gap instead of asserting it away.
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    // Components return their markup, and JSX puts one attribute per line: 60 lines is the same
    // amount of logic as 40 in a plain function.
    files: ["**/*.tsx"],
    rules: { "max-lines-per-function": ["error", { max: 60, skipBlankLines: true, skipComments: true }] },
  },
  {
    files: ["**/*.test.{ts,tsx}", "e2e/**/*.ts"],
    rules: {
      // Test doubles implement async interfaces with synchronous bodies and no-op callbacks.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-empty-function": "off",
      // A describe block is a list of cases, not a function to read top to bottom.
      "max-lines-per-function": "off",
      "max-nested-callbacks": ["error", 5],
      // A lookup that misses throws and fails the test, which is the report a test wants.
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  {
    // Context modules export a provider and its hook together, and main.tsx is the entry point:
    // both are standard React patterns that the fast-refresh rule does not model.
    files: ["src/hooks/**/*.tsx", "src/main.tsx"],
    rules: { "react-refresh/only-export-components": "off" },
  },
);
