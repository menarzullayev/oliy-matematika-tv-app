#!/usr/bin/env node
/**
 * Telegram webhook boshqaruvi (DEF-017): webhook rejimida hech qaysi kod setWebhook chaqirmaydi.
 *   node scripts/telegram-webhook.mjs info|set|delete [--env /yo'l/.env]
 * Xavfsizlik: BOT_TOKEN va WEBHOOK_SECRET hech qachon chiqarilmaydi (URL'dagi sir "***" bilan niqoblanadi).
 * `set` faqat PUBLIC_URL https va WEBHOOK_SECRET >= 24 belgi bo'lganda ishlaydi.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

/** guest_message (Bot API 10.0): the bot summoned in a chat it is not a member of. */
export const ALLOWED_UPDATES = ["message", "my_chat_member", "callback_query", "guest_message", "pre_checkout_query", "subscription"]; // [workstream P] Stars: pre_checkout_query + Update.subscription (successful_payment/refunded_payment arrive inside "message")

export function webhookUrl(env) {
  return `${String(env.PUBLIC_URL ?? "").replace(/\/+$/, "")}/api/v1/webhook/${env.WEBHOOK_SECRET}`;
}

const mask = (s, env) => String(s ?? "").split(env.WEBHOOK_SECRET || "\u0000").join("***").split(env.BOT_TOKEN || "\u0000").join("<token>");

export async function run(cmd, env, fetchImpl = fetch) {
  if (!env.BOT_TOKEN) return { ok: false, text: "BOT_TOKEN yo'q" };
  const api = (method, body) =>
    fetchImpl(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    }).then((r) => r.json());
  if (cmd === "info") {
    const r = await api("getWebhookInfo");
    if (!r.ok) return { ok: false, text: mask(`Telegram xatosi: ${r.description}`, env) };
    const i = r.result;
    return {
      ok: true,
      text: mask(
        `url=${i.url || "(yo'q)"} pending=${i.pending_update_count} last_error=${i.last_error_message ?? "-"} max_conn=${i.max_connections ?? "-"} ip=${i.ip_address ?? "-"}`,
        env,
      ),
    };
  }
  if (cmd === "set") {
    if (!/^https:\/\//.test(env.PUBLIC_URL ?? "")) return { ok: false, text: "PUBLIC_URL https bo'lishi shart" };
    if ((env.WEBHOOK_SECRET ?? "").length < 24) return { ok: false, text: "WEBHOOK_SECRET kamida 24 belgi" };
    if (!/^[A-Za-z0-9_-]+$/.test(env.WEBHOOK_SECRET)) return { ok: false, text: "WEBHOOK_SECRET faqat A-Z a-z 0-9 _ - (URL yo'liga tushadi)" };
    const r = await api("setWebhook", { url: webhookUrl(env), max_connections: 20, drop_pending_updates: false, allowed_updates: ALLOWED_UPDATES });
    return { ok: !!r.ok, text: mask(r.ok ? "webhook o'rnatildi" : `Telegram xatosi: ${r.description}`, env) };
  }
  if (cmd === "delete") {
    const r = await api("deleteWebhook", { drop_pending_updates: false });
    return { ok: !!r.ok, text: mask(r.ok ? "webhook o'chirildi" : `Telegram xatosi: ${r.description}`, env) };
  }
  return { ok: false, text: "buyruq: info | set | delete" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const ei = args.indexOf("--env");
  const envPath = ei >= 0 ? args[ei + 1] : resolve(dirname(fileURLToPath(import.meta.url)), "../../.env");
  let env;
  try {
    env = parseEnv(readFileSync(envPath, "utf-8"));
  } catch {
    console.error(`.env o'qilmadi: ${envPath}`);
    process.exit(2);
  }
  const r = await run(cmd, env);
  console.log((r.ok ? "OK  " : "FAIL ") + r.text);
  process.exit(r.ok ? 0 : 1);
}
