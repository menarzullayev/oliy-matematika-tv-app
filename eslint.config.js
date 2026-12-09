import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import { layers } from "./eslint-rules/layers.mjs";

export default defineConfig(
  globalIgnores([
    "**/dist/**",
    "**/node_modules/**",
    "coverage/**",
    "graphify-out/**",
    "claude-design/**",
    "content/**",
    ".design-sync/**",
    "api/prisma/*.cjs",
    "api/prisma/*.mjs",
    "api/prisma/*.d.cts",
    "api/prisma.config.ts",
  ]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["vitest.config.ts", "webapp/test/*.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // shortcut: autofix would drop `=== true` checks, which changes results for truthy non-boolean values.
      "@typescript-eslint/no-unnecessary-boolean-literal-compare": "off",
      // shortcut: `match` -> `exec` changes results for global regexes; kept as written.
      "@typescript-eslint/prefer-regexp-exec": "off",
      // shortcut: unused locals and parameters are removed in each module's cleanup PR.
      "@typescript-eslint/no-unused-vars": "off",
      // shortcut: remaining debt in existing code; each is fixed in its module's cleanup PR.
      "@typescript-eslint/no-unnecessary-type-parameters": "off",
      "@typescript-eslint/no-dynamic-delete": "off",
      "@typescript-eslint/no-floating-promises": "off",
      // shortcut: remaining debt in existing code (void in unions, throw of non-Error, return-await, template
      // and plus-operand types, escapes, control-char regexes); each is fixed in its module's cleanup PR.
      "@typescript-eslint/no-invalid-void-type": "off",
      "@typescript-eslint/only-throw-error": "off",
      "@typescript-eslint/no-unused-expressions": "off",
      "no-useless-escape": "off",
      "@typescript-eslint/return-await": "off",
      "@typescript-eslint/restrict-plus-operands": "off",
      "@typescript-eslint/restrict-template-expressions": "off",
      "@typescript-eslint/no-base-to-string": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "no-irregular-whitespace": "off",
      "no-control-regex": "off",
      "prefer-const": "off",
      // shortcut: existing untyped JSON boundaries use `any`; typed in the PRs that touch each module.
      "@typescript-eslint/no-explicit-any": "off",
      // shortcut: assertions kept where the compiler cannot see the runtime shape; remove per module.
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
      // shortcut: empty catch blocks are intentional best-effort cleanups; revisit per module.
      "no-empty": "off",
      // shortcut: unused locals are removed in the per-module cleanup PRs.
      // TypeScript already reports unknown names, with real types.
      "no-undef": "off",
      // Existing code: these rewrites change behaviour on falsy values, or are style-only, and
      // the PR that adopts the strict rules must review each one. shortcut: off until the
      // per-module cleanup (ISS in HANDOFF), then re-enable.
      "@typescript-eslint/prefer-nullish-coalescing": "off",
      "@typescript-eslint/prefer-optional-chain": "off",
      "@typescript-eslint/no-confusing-void-expression": "off",
      "@typescript-eslint/no-unnecessary-condition": "off",
      // Nest decorates empty classes (modules); the rule's own exception for decorators applies.
      "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
      // React event props take async handlers; errors there are shown in the UI, not thrown.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
      "@typescript-eslint/no-empty-function": ["error", { allow: ["arrowFunctions"] }],
      // shortcut: untyped Express/Socket.IO/Telegram objects in guards and gateways; typed in the L3 layer (PR2+), then re-enable.
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      // shortcut: Prisma/DOM lookups where the value is guaranteed by the surrounding code; narrowing per module later.
      "@typescript-eslint/no-non-null-assertion": "off",
      // shortcut: async service methods keep their Promise return type (removing async would change error delivery).
      "@typescript-eslint/require-await": "off",
      // shortcut: catch callbacks keep the untyped error they already handle; typed with the L3 layer.
      "@typescript-eslint/use-unknown-in-catch-callback-variable": "off",
      "@typescript-eslint/prefer-promise-reject-errors": "off",
      // shortcut: the body is untyped JSON at runtime, so "!!" is the boundary coercion, not a no-op.
      "@typescript-eslint/no-unnecessary-type-conversion": "off",
      // shortcut: benign reassignments before a try/catch; rewrite when the modules are cleaned.
      "no-useless-assignment": "off",
    },
  },
  {
    // The React frontend: its cleanup (unused imports and styles, fire-and-forget promises in
    // effects, numeric string concatenation in labels) is a separate change, not part of tooling.
    // shortcut: remove these overrides in the webapp cleanup PR, then the rules return.
    files: ["webapp/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-floating-promises": "off",
      "@typescript-eslint/no-unnecessary-type-conversion": "off",
      "@typescript-eslint/prefer-find": "off",
      "@typescript-eslint/no-unused-expressions": "off",
      "@typescript-eslint/restrict-plus-operands": "off",
      "@typescript-eslint/no-deprecated": "off",
      "@typescript-eslint/no-base-to-string": "off",
      // Timers and event props run async bodies that catch their own errors.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { arguments: false, attributes: false } },
      ],
    },
  },
  {
    // Operator scripts are CommonJS (run with node directly, no build).
    files: ["scripts/**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // PR2a part 2 (strict typing): the API auth and live paths. Remove a path from here only after it passes.
    files: ["api/src/auth/**/*.ts", "api/src/live/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
    },
  },
  {
    // PR2a part 3 (strict typing): payment and the Telegram webhook (money and trust boundaries).
    files: ["api/src/payment/**/*.ts", "api/src/webhook/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
    },
  },
  {
    // PR-A (strict typing): common, pricing, live, solver and the single-finding modules.
    files: [
      "api/src/common/**/*.ts",
      "api/src/pricing/**/*.ts",
      "api/src/live/**/*.ts",
      "api/src/solver/**/*.ts",
      "api/src/admin/**/*.ts",
      "api/src/certificates/**/*.ts",
      "api/src/courses/**/*.ts",
      "api/src/library/**/*.ts",
      "api/src/storage/**/*.ts",
      "api/src/user/**/*.ts",
      "api/src/*.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "no-empty": "error",
      "@typescript-eslint/no-floating-promises": "error",
    },
  },
  {
    // Layer rule (0008.123): strict for the features listed in STRICT_FEATURES inside eslint-rules/layers.mjs.
    files: ["api/src/**/*.ts"],
    plugins: { local: { rules: { layers } } },
    rules: { "local/layers": "error" },
  },
  {
    // React hooks in the webapp (PR2a): the plugin was missing, so the disable comments for it were removed in PR1.
    files: ["webapp/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    // Plain JavaScript (tests, Prisma helpers, this file): no type information.
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  prettier,
);
