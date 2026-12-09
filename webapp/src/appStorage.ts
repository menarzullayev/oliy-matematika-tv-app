import { getCloudStorage } from "./telegram";
import { createKv, type StorageLike } from "./storage";

/** App-wide storage: Telegram CloudStorage when available, otherwise localStorage only. */
export const kv = createKv({
  getCloud: () => getCloudStorage(),
  getLocal: (): StorageLike | undefined =>
    typeof window !== "undefined" ? window.localStorage : undefined,
});
