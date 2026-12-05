import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src/generated", "eslint.config.js"] },
  {
    files: ["**/*.ts"],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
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
      // node:test's describe/it return promises the runner itself tracks; awaiting them is not required.
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            {
              from: "package",
              package: "node:test",
              name: ["describe", "it", "test", "before", "after", "beforeEach", "afterEach"],
            },
          ],
        },
      ],
    },
  },
  {
    // Test doubles implement async interfaces with synchronous bodies and empty callbacks.
    files: ["**/*.test.ts"],
    rules: {
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-empty-function": "off",
      // A describe block is a list of cases, not a function to read top to bottom.
      "max-lines-per-function": "off",
      "max-nested-callbacks": ["error", 5],
      // A lookup that misses throws and fails the test, which is the report a test wants.
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
);
