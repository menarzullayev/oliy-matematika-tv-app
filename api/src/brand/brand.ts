/**
 * Brand protection (REQ-009 / FEAT-009): users can check whether a Telegram handle / link belongs to the
 * official list. Wording is deliberately honest: "not on the official list" is NOT "fraud".
 */
export type AssetKind = "channel" | "group" | "bot";
export const ASSET_KINDS: readonly AssetKind[] = ["channel", "group", "bot"];

/** "@Name", "t.me/Name", "https://t.me/Name?start=x" -> "name"; invalid -> null. */
export function normalizeHandle(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim().slice(0, 200);
  s = s
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?(t|telegram)\.me\//i, "")
    .replace(/^@/, "");
  s = s.split(/[/?#]/)[0] ?? "";
  // Telegram usernames: 5-32 chars, letters/digits/underscore, must start with a letter
  if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(s)) return null;
  return s.toLowerCase();
}

export type VerifyResult =
  | { status: "official"; kind: AssetKind; title: string }
  | { status: "not_listed" }
  | { status: "invalid" };

export function verifyHandle(
  input: unknown,
  assets: ReadonlyArray<{ handle: string; kind: string; title: string; active: boolean }>,
): VerifyResult {
  const h = normalizeHandle(input);
  if (!h) return { status: "invalid" };
  const a = assets.find((x) => x.active && x.handle === h);
  return a
    ? { status: "official", kind: a.kind as AssetKind, title: a.title }
    : { status: "not_listed" };
}
