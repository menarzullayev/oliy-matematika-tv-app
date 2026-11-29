import type { SqlDriverAdapterFactory } from "@prisma/client/runtime/client";

export function sqliteUrl(url?: string): string;
export function prismaOptions(url?: string): { adapter: SqlDriverAdapterFactory };
