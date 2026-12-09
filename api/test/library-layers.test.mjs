/**
 * Layer rule cases (eslint-rules/layers.mjs, 0008.123). Each forbidden form must be reported exactly once;
 * each allowed import must not be reported. Paths are real files so folder and barrel checks run against disk.
 */
import { test, expect } from "vitest";
import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { layers } from "../../eslint-rules/layers.mjs";

const linter = new Linter({ configType: "flat" });
const config = [
  {
    files: ["api/src/**/*.ts"],
    languageOptions: { parser: tsParser },
    plugins: { local: { rules: { layers } } },
    rules: { "local/layers": "error" },
  },
];
const reported = (code, file) =>
  linter.verify(code, config, file).filter((m) => m.ruleId === "local/layers");

const APP = "api/src/library/application/sample.ts";
const DOM = "api/src/library/domain/sample.ts";
const INF = "api/src/library/infrastructure/sample.ts";
const PRES = "api/src/library/presentation/sample.ts";
const MOD = "api/src/library/library.module.ts";
const SHARED = "api/src/shared/domain/sample.ts";

const FORBIDDEN = [
  [
    "presentation imports infrastructure",
    PRES,
    `import { PrismaLibraryRepository } from "../infrastructure/prisma-library.repository";`,
  ],
  [
    "application imports the module file",
    APP,
    `import { LibraryModule } from "../library.module";`,
  ],
  ["application imports '..' (folder)", APP, `import { x } from "..";`],
  ["application imports '../../shared' (folder)", APP, `import { x } from "../../shared";`],
  [
    "application dynamic import of @prisma/client",
    APP,
    `export const load = () => import("@prisma/client");`,
  ],
  [
    "application TS type import() of @prisma/client",
    APP,
    `type A = import("@prisma/client").PrismaClient;`,
  ],
  ["domain require() of @prisma/client", DOM, `const p = require("@prisma/client");`],
  [
    "application imports another feature's service",
    APP,
    `import { ExamReportsService } from "../../exam-reports/exam-reports.service";`,
  ],
  [
    "application re-exports infrastructure",
    APP,
    `export { PrismaLibraryRepository } from "../infrastructure/prisma-library.repository";`,
  ],
  [
    "application export * from infrastructure",
    APP,
    `export * from "../infrastructure/prisma-library.repository";`,
  ],
  [
    "application TS import = require() of @prisma/client",
    APP,
    `import pc = require("@prisma/client");`,
  ],
  ["domain imports @nestjs/common", DOM, `import { Injectable } from "@nestjs/common";`],
  [
    "domain imports application",
    DOM,
    `import { LibraryService } from "../application/library.service";`,
  ],
  ["application imports a barrel './index'", APP, `import { x } from "./index";`],
  [
    "application imports prisma/ directly",
    APP,
    `import { PrismaService } from "../../prisma/prisma.service";`,
  ],
  ["domain imports @prisma/client type", DOM, `import type { Prisma } from "@prisma/client";`],
  [
    "application dynamic import with a non-literal path",
    APP,
    `export const load = (name) => import(name);`,
  ],
  [
    "shared/domain imports another feature",
    SHARED,
    `import { validateProblem } from "../../library/domain/problem";`,
  ],
  [
    "a file in a strict module outside the four layers",
    "api/src/library/helpers.ts",
    `export const x = 1;`,
  ],
];

for (const [name, file, code] of FORBIDDEN) {
  test(`forbidden: ${name}`, () => {
    expect(reported(code, file)).toHaveLength(1);
  });
}

test("allowed: application imports its port, domain, shared/domain, common and @nestjs/common", () => {
  const code = [
    `import { Inject, Injectable } from "@nestjs/common";`,
    `import { strictBody } from "../../common/strict-body";`,
    `import { cleanText, dedupeKey } from "../../shared/domain/text";`,
    `import { DAY_MS } from "../domain/problem";`,
    `import type { LibraryRepository } from "./library.repository";`,
  ].join("\n");
  expect(reported(code, APP)).toEqual([]);
});

test("allowed: infrastructure implements the port and uses Prisma and prisma/", () => {
  const code = [
    `import type { LibraryRepository } from "../application/library.repository";`,
    `import { PrismaService } from "../../prisma/prisma.service";`,
    `import { PrismaClient } from "@prisma/client";`,
  ].join("\n");
  expect(reported(code, INF)).toEqual([]);
});

test("allowed: presentation imports its service, its own guards from auth and common", () => {
  const code = [
    `import { LibraryService } from "../application/library.service";`,
    `import { JwtGuard } from "../../auth/jwt.guard";`,
    `import { Injectable } from "@nestjs/common";`,
  ].join("\n");
  expect(reported(code, PRES)).toEqual([]);
});

test("allowed: the module file wires its own layers, auth guards and @nestjs packages", () => {
  const code = [
    `import { LibraryService } from "./application/library.service";`,
    `import { PrismaLibraryRepository } from "./infrastructure/prisma-library.repository";`,
    `import { JwtGuard } from "../auth/jwt.guard";`,
    `import { jwtSecret } from "../common/jwt-secret";`,
    `import { JwtModule } from "@nestjs/jwt";`,
  ].join("\n");
  expect(reported(code, MOD)).toEqual([]);
});
