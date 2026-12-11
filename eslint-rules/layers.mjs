// Layer rule for api/src (0008.123). Layout: api/src/<module>/<layer>/..., where <module> is a feature folder or
// `shared`; <module>/<module>.module.ts is the Nest module file; api/src/*.ts is the composition root.
// Only the modules in STRICT_FEATURES are checked. A feature joins the list in its own PR, with negative tests.
//
//   domain          imports domain files (own module or shared) and Node builtins only
//   application     imports domain, application (own module), shared/domain, common, @nestjs/common
//   infrastructure  imports domain, its own repository ports (application/*.repository), shared/domain,
//                   prisma/, @prisma/*, common, @nestjs/common; never presentation or service code
//   presentation    imports domain, application, presentation (own module), shared/domain, common, auth guards,
//                   @nestjs/common; never infrastructure, prisma or another feature
//   module          the Nest wiring file: may import its own layers and @nestjs/*
//   everywhere      no other feature, no root file, no barrel (folder, "..", index), no *.module from a layer
// Checked forms: import, export ... from, export * from, import(), import type, TS import("x") types,
// import x = require(), require().
import { existsSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, resolve } from "node:path";

export const STRICT_FEATURES = [
  "auth",
  "brand",
  "certificates",
  "courses",
  "exam-reports",
  "library",
  "live",
  "materials",
  "payment",
  "pricing",
  "rasch",
  "shared",
  "simulator",
  "solver",
  "tests",
  "user",
  "webhook",
];
/** Cross-cutting modules that a presentation controller or a module file may import (guards, shared helpers). */
const CROSS_CUTTING = ["auth", "common"];
const LAYERS = new Set(["domain", "application", "infrastructure", "presentation"]);
const BUILTIN = new Set(builtinModules);

/** {module, layer} of a path under api/src; layer is "module" for <module>.module.ts and "root" for api/src/*.ts. */
export function locate(absPath) {
  const norm = absPath.replace(/\\/g, "/");
  const m = norm.match(/(?:^|\/)api\/src\/(.*)$/);
  if (!m) return null;
  const parts = m[1].split("/");
  if (parts.length === 1) return { module: "root", layer: "root" };
  const module = parts[0];
  if (parts.length === 2 && /\.module(\.ts)?$/.test(parts[1])) return { module, layer: "module" };
  return { module, layer: LAYERS.has(parts[1]) ? parts[1] : "unknown" };
}

/** True when a relative specifier names one .ts file (not a folder, "..", or an index barrel). */
function isFileTarget(abs) {
  if (/(^|[\\/])index(\.ts)?$/.test(abs)) return false;
  if (existsSync(`${abs}.ts`)) return true;
  return existsSync(abs) && statSync(abs).isFile();
}

/** The Telegram bot packages: allowed in presentation and infrastructure only (see allowedPackage). */
function isGrammy(source) {
  return (
    source === "grammy" ||
    source.startsWith("grammy/") ||
    source === "@malakapro/bot-core" ||
    source.startsWith("@malakapro/bot-core/")
  );
}

function allowedPackage(layer, source) {
  if (source.startsWith("node:") || BUILTIN.has(source)) return true;
  if (layer === "domain") return source === "@malakapro/shared";
  if (layer === "application") return source === "@nestjs/common" || source === "@malakapro/shared";
  // grammy and @malakapro/bot-core: the Telegram inbound side (update routing, handlers, the webhook controller).
  // Never in domain or application: their types must not leak into a port.
  if (layer === "presentation")
    return (
      source.startsWith("@nestjs/") ||
      source === "zod" ||
      source === "socket.io" ||
      isGrammy(source)
    );
  // pdfkit and qrcode: the certificate PDF and QR adapters (L2-2); no other feature uses them.
  if (layer === "infrastructure")
    return (
      source === "@nestjs/common" ||
      source === "@prisma/client" ||
      source.startsWith("@prisma/") ||
      source === "@nestjs/jwt" ||
      source === "pdfkit" ||
      source === "qrcode" ||
      // grammy and @malakapro/bot-core: the Telegram outbound side (sending through a port the application owns).
      isGrammy(source)
    );
  if (layer === "module") return source.startsWith("@nestjs/");
  return false;
}

function allowedRelative(here, target, abs) {
  if (target.module === "root") return false;
  // common, auth and prisma are not layered: their files are checked by module, not by layer folder.
  if (target.module === "common") return here.layer !== "domain";
  // storage: the file store behind StorageProvider (infrastructure adapters and the module that binds it; L2-2)
  // redis: the cache client behind infrastructure adapters only (channel-membership cache, L2-4)
  if (target.module === "redis") return here.layer === "infrastructure";
  if (target.module === "storage")
    return here.layer === "infrastructure" || here.layer === "module";
  // auth is layered too: its own files follow the feature rules below; other features reach its guards only
  if (CROSS_CUTTING.includes(target.module) && target.module !== here.module)
    return here.layer === "presentation" || here.layer === "module";
  if (target.module === "prisma") return here.layer === "infrastructure" || here.layer === "module";
  if (target.layer === "unknown" || target.layer === "root") return false;
  // a module file is the composition root: it may wire its own layers and other features' application and module files
  if (here.layer === "module" && (target.layer === "application" || target.layer === "module"))
    return true;
  if (target.layer === "module") return false;
  if (target.module === "shared") {
    if (here.layer === "module") return true;
    if (here.layer === "infrastructure")
      return target.layer === "domain" || target.layer === "infrastructure";
    return target.layer === "domain";
  }
  if (target.module !== here.module) return false; // any other feature: no cross-feature imports
  switch (here.layer) {
    case "domain":
      return target.layer === "domain";
    case "application":
      return target.layer === "domain" || target.layer === "application";
    case "infrastructure":
      return (
        target.layer === "domain" ||
        target.layer === "infrastructure" ||
        (target.layer === "application" && /\.(repository|port)(\.ts)?$/.test(abs))
      );
    case "presentation":
      return (
        target.layer === "domain" ||
        target.layer === "application" ||
        target.layer === "presentation"
      );
    case "module":
      return true;
    default:
      return false;
  }
}

const rule = {
  meta: {
    type: "problem",
    docs: {
      description: "Enforce the 0008.123 layer and module rules for STRICT_FEATURES in api/src",
    },
    schema: [],
    messages: {
      layout:
        "{{file}} is not in a layer folder (domain, application, infrastructure, presentation)",
      pkg: "{{layer}} must not import the package '{{source}}' (0008.123)",
      barrel: "'{{source}}' is a folder or barrel import; import the file itself (0008.123)",
      forbidden: "{{from}} must not import '{{source}}' ({{to}}) (0008.123)",
      dynamic: "dynamic import must use a literal path (0008.123)",
    },
  },
  create(context) {
    const file = context.filename;
    const here = locate(file);
    if (!here || !STRICT_FEATURES.includes(here.module)) return {};
    const from = `${here.module}/${here.layer}`;

    function check(node, source) {
      if (typeof source !== "string") return;
      if (!source.startsWith(".")) {
        if (!allowedPackage(here.layer, source)) {
          context.report({ node, messageId: "pkg", data: { layer: from, source } });
        }
        return;
      }
      const abs = resolve(dirname(file), source);
      if (!isFileTarget(abs)) {
        context.report({ node, messageId: "barrel", data: { source } });
        return;
      }
      const target = locate(abs);
      if (!target) return;
      if (!allowedRelative(here, target, abs)) {
        context.report({
          node,
          messageId: "forbidden",
          data: { from, source, to: `${target.module}/${target.layer}` },
        });
      }
    }

    return {
      Program(node) {
        if (here.layer === "unknown") {
          context.report({ node, messageId: "layout", data: { file } });
        }
      },
      ImportDeclaration(node) {
        check(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value);
      },
      ImportExpression(node) {
        if (node.source.type === "Literal") check(node, node.source.value);
        else context.report({ node, messageId: "dynamic" });
      },
      TSImportType(node) {
        const lit = node.argument?.literal ?? node.argument;
        if (lit?.type === "Literal") check(node, lit.value);
      },
      TSImportEqualsDeclaration(node) {
        const ref = node.moduleReference;
        if (ref?.type === "TSExternalModuleReference" && ref.expression?.type === "Literal") {
          check(node, ref.expression.value);
        }
      },
      CallExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require" &&
          node.arguments[0]?.type === "Literal"
        ) {
          check(node, node.arguments[0].value);
        }
      },
    };
  },
};

export const layers = rule;
export default rule;
