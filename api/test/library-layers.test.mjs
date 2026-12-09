/**
 * Negative tests for the library layer rule (eslint-rules/library-layers.mjs). Each forbidden form must be
 * reported; the allowed form must not. Runs the same rule the repo's eslint config uses.
 */
import { test, expect } from "vitest";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { LIBRARY_LAYER_FILES, libraryLayerRules } from "../../eslint-rules/library-layers.mjs";

const linter = new Linter({ configType: "flat" });
const config = [
  { files: LIBRARY_LAYER_FILES, languageOptions: { parser: tsParser }, rules: libraryLayerRules },
];
const FILE = "api/src/library/application/sample.ts";
const reports = (code, file = FILE) => linter.verify(code, config, file);

test("application: importing infrastructure by relative path is reported", () => {
  const r = reports(
    `import { PrismaLibraryRepository } from "../infrastructure/prisma-library.repository";`,
  );
  expect(r.length).toBe(1);
});

test("application: a type-only import of @prisma/client is reported", () => {
  const r = reports(`import type { PrismaClient } from "@prisma/client";`);
  expect(r.length).toBe(1);
});

test("application: importing PrismaService by relative path is reported", () => {
  const r = reports(`import { PrismaService } from "../../prisma/prisma.service";`);
  expect(r.length).toBe(1);
});

test("application: importing a barrel index is reported", () => {
  expect(reports(`import { x } from "./index";`).length).toBe(1);
  expect(reports(`import { x } from "../index";`).length).toBe(1);
});

test("application: a re-export of infrastructure is reported", () => {
  const r = reports(
    `export { PrismaLibraryRepository } from "../infrastructure/prisma-library.repository";`,
  );
  expect(r.length).toBe(1);
});

test("application: an aliased path into infrastructure is reported", () => {
  const r = reports(`import { X } from "@/library/infrastructure/prisma-library.repository";`);
  expect(r.length).toBe(1);
});

test("domain: importing Prisma is reported", () => {
  const r = reports(`import type { Prisma } from "@prisma/client";`, "api/src/library/domain/x.ts");
  expect(r.length).toBe(1);
});

test("allowed: port, domain and shared domain imports are not reported", () => {
  const r = reports(
    [
      `import type { LibraryRepository } from "./library.repository";`,
      `import { validateProblem } from "../domain/problem";`,
      `import { cleanText } from "../../shared/domain/moderation";`,
    ].join("\n"),
  );
  expect(r).toEqual([]);
});
