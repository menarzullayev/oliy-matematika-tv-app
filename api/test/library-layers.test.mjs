/**
 * Layer rule cases (eslint-rules/layers.mjs, 0008.123). Each forbidden form must be reported exactly once;
 * each allowed import must not be reported. Paths are real files so folder and barrel checks run against disk.
 */
import { test, expect } from "vitest";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { layers } from "../../eslint-rules/layers.mjs";

const linter = new Linter({ configType: "flat" });
const config = [
  {
    files: ["api/src/**/*.ts"],
    languageOptions: { parser: tseslint.parser },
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
    `import { JwtGuard } from "../../auth/presentation/jwt.guard";`,
    `import { Injectable } from "@nestjs/common";`,
  ].join("\n");
  expect(reported(code, PRES)).toEqual([]);
});

test("allowed: the module file wires its own layers, auth guards and @nestjs packages", () => {
  const code = [
    `import { LibraryService } from "./application/library.service";`,
    `import { PrismaLibraryRepository } from "./infrastructure/prisma-library.repository";`,
    `import { JwtGuard } from "../auth/presentation/jwt.guard";`,
    `import { jwtSecret } from "../common/jwt-secret";`,
    `import { JwtModule } from "@nestjs/jwt";`,
  ].join("\n");
  expect(reported(code, MOD)).toEqual([]);
});

// L2-1 (exam-reports, brand, courses): the same rule, checked on each feature's real files (0008.123).
const L21 = {
  "exam-reports": {
    infra: "prisma-exam-reports.repository",
    service: "exam-reports.service",
    port: "exam-reports.repository",
  },
  brand: { infra: "prisma-brand.repository", service: "brand.service", port: "brand.repository" },
  courses: {
    infra: "prisma-courses.repository",
    service: "courses.service",
    port: "courses.repository",
  },
  simulator: {
    infra: "prisma-simulator.repository",
    service: "simulator.service",
    port: "simulator.repository",
  },
  materials: {
    infra: "prisma-materials.repository",
    service: "materials.service",
    port: "materials.repository",
  },
};
for (const [f, n] of Object.entries(L21)) {
  const APP_F = `api/src/${f}/application/x.ts`;
  const DOM_F = `api/src/${f}/domain/x.ts`;
  const PRES_F = `api/src/${f}/presentation/x.ts`;
  const INF_F = `api/src/${f}/infrastructure/x.ts`;
  test(`forbidden in ${f}: presentation imports infrastructure`, () => {
    expect(reported(`import { X } from "../infrastructure/${n.infra}";`, PRES_F)).toHaveLength(1);
  });
  test(`forbidden in ${f}: application imports @prisma/client`, () => {
    expect(reported(`import { PrismaClient } from "@prisma/client";`, APP_F)).toHaveLength(1);
  });
  test(`forbidden in ${f}: application imports @nestjs/jwt (only @nestjs/common is allowed)`, () => {
    expect(reported(`import { JwtService } from "@nestjs/jwt";`, APP_F)).toHaveLength(1);
  });
  test(`forbidden in ${f}: domain imports @nestjs/common`, () => {
    expect(reported(`import { Injectable } from "@nestjs/common";`, DOM_F)).toHaveLength(1);
  });
  test(`forbidden in ${f}: infrastructure imports the service`, () => {
    expect(reported(`import { X } from "../application/${n.service}";`, INF_F)).toHaveLength(1);
  });
  test(`forbidden in ${f}: application imports the feature module file`, () => {
    expect(reported(`import { M } from "../${f}.module";`, APP_F)).toHaveLength(1);
  });
  test(`allowed in ${f}: application imports its port, domain, shared/domain/text and common`, () => {
    const code = [
      `import { Inject } from "@nestjs/common";`,
      `import { strictBody } from "../../common/strict-body";`,
      `import { cleanText } from "../../shared/domain/text";`,
      `import type { X } from "./${n.port}";`,
    ].join("\n");
    expect(reported(code, APP_F)).toEqual([]);
  });
}
test("forbidden: brand imports exam-reports (another feature)", () => {
  expect(
    reported(
      `import { canReview } from "../../exam-reports/domain/moderation";`,
      "api/src/brand/application/x.ts",
    ),
  ).toHaveLength(1);
});
test("forbidden: courses application imports the paywall of another feature", () => {
  expect(
    reported(
      `import { x } from "../../simulator/domain/scoring";`,
      "api/src/courses/application/x.ts",
    ),
  ).toHaveLength(1);
});

// L2-2 (rasch, certificates): storage and PDF/QR packages are allowed only where the adapters are.
const CERT_INF = "api/src/certificates/infrastructure/x.ts";
const CERT_APP = "api/src/certificates/application/x.ts";
const CERT_PRES = "api/src/certificates/presentation/x.ts";
const CERT_MOD = "api/src/certificates/certificates.module.ts";
test("allowed: certificate infrastructure imports the storage provider, pdfkit and qrcode", () => {
  const code = [
    `import { STORAGE_PROVIDER } from "../../storage/storage.provider";`,
    `import PDFDocument from "pdfkit";`,
    `import { toBuffer } from "qrcode";`,
  ].join("\n");
  expect(reported(code, CERT_INF)).toEqual([]);
});
test("allowed: the certificate module binds the storage provider", () => {
  expect(
    reported(`import { LocalStorageProvider } from "../storage/local-storage.provider";`, CERT_MOD),
  ).toEqual([]);
});
test("forbidden: certificate application imports the storage provider", () => {
  expect(
    reported(`import { STORAGE_PROVIDER } from "../../storage/storage.provider";`, CERT_APP),
  ).toHaveLength(1);
});
test("forbidden: certificate application and presentation import pdfkit or qrcode", () => {
  expect(reported(`import PDFDocument from "pdfkit";`, CERT_APP)).toHaveLength(1);
  expect(reported(`import { toBuffer } from "qrcode";`, CERT_PRES)).toHaveLength(1);
});

// grammy and @malakapro/bot-core: Telegram packages, allowed in presentation and infrastructure only (the rule's test file)
test("allowed: grammy and bot-core in presentation (inbound) and infrastructure (outbound)", () => {
  const code = [
    `import { Bot } from "grammy";`,
    `import { registerHandlers } from "@malakapro/bot-core";`,
  ].join("\n");
  expect(reported(code, PRES)).toEqual([]);
  expect(reported(code, INF)).toEqual([]);
});
test("forbidden: grammy in application", () => {
  expect(reported(`import { Bot } from "grammy";`, APP)).toHaveLength(1);
});
test("forbidden: grammy in domain", () => {
  expect(reported(`import type { Update } from "grammy/types";`, DOM)).toHaveLength(1);
});
test("forbidden: @malakapro/bot-core in application", () => {
  expect(reported(`import { registerHandlers } from "@malakapro/bot-core";`, APP)).toHaveLength(1);
});

// webhook (0008.123): infrastructure uses shared/domain only; the module reaches ai through its module file.
const WH_INF = "api/src/webhook/infrastructure/x.ts";
const WH_MOD = "api/src/webhook/webhook.module.ts";
test("forbidden: webhook infrastructure imports another feature's domain", () => {
  expect(
    reported(`import { profileFields } from "../../auth/domain/telegram-profile";`, WH_INF),
  ).toHaveLength(1);
});
test("allowed: webhook infrastructure imports shared/domain", () => {
  expect(
    reported(`import { profileFields } from "../../shared/domain/telegram-profile";`, WH_INF),
  ).toEqual([]);
});
test("forbidden: webhook module imports an ai root file", () => {
  expect(reported(`import { AiQueueService } from "../ai/ai-queue.service";`, WH_MOD)).toHaveLength(
    1,
  );
});
test("allowed: webhook module imports the ai module file", () => {
  expect(reported(`import { AiModule } from "../ai/ai.module";`, WH_MOD)).toEqual([]);
});
