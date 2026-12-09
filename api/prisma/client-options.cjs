"use strict";
// Prisma 7 needs an explicit driver adapter. This is the single place that builds it, and it keeps the two
// behaviours of the Prisma 6 engine that existing SQLite databases depend on:
//   1. a relative "file:" path is resolved against this folder (api/prisma), not the process cwd;
//   2. DateTime values are stored as integer milliseconds since the epoch, not as ISO-8601 text.
const { isAbsolute, resolve } = require("node:path");
const { PrismaBetterSqlite3 } = require("@prisma/adapter-better-sqlite3");

/** "file:./x.db" -> "file:<api/prisma>/x.db". Absolute paths are kept; Prisma 6 query parameters are dropped. */
function sqliteUrl(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL o'rnatilmagan");
  if (!url.startsWith("file:")) {
    // never echo the value: a server URL contains a password
    throw new Error(
      "DATABASE_URL: faqat SQLite (file:) qo'llanadi; PostgreSQL uchun @prisma/adapter-pg ulash kerak",
    );
  }
  const path = url.slice("file:".length).split("?")[0];
  if (!path) throw new Error("DATABASE_URL: fayl yo'li bo'sh");
  return "file:" + (isAbsolute(path) ? path : resolve(__dirname, path));
}

/** Options for `new PrismaClient(...)`. */
function prismaOptions(url) {
  return {
    adapter: new PrismaBetterSqlite3({ url: sqliteUrl(url) }, { timestampFormat: "unixepoch-ms" }),
  };
}

module.exports = { sqliteUrl, prismaOptions };
