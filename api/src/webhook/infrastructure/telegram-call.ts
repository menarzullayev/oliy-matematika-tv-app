import type { TelegramCall } from "../application/webhook-ai.port";

type FetchRetry = (url: string, init: () => RequestInit) => Promise<Response>;

/** Plain Bot API call (JSON body) with the retry the ai feature uses. Returns Telegram's {ok, description}. */
export function makeTelegramCall(fetchRetry: FetchRetry): TelegramCall {
  return async (token, method, body) => {
    const r = await fetchRetry(`https://api.telegram.org/bot${token}/${method}`, () => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    }));
    return (await r.json()) as { ok: boolean; description?: string };
  };
}
