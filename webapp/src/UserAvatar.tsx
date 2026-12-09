import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { fetchAvatarUrl, peekAvatarUrl } from "./api";

/**
 * Foydalanuvchi avatari — real Telegram profil surati (backend proxy orqali,
 * GET /users/:id/avatar) yoki halol fallback (chaqiruvchi bergan initials).
 * Surat yo'q/maxfiy bo'lsa 404 → fallback qoladi (soxta narsa ko'rsatilmaydi).
 *
 * `style` tashqi doiraga qo'shiladi (fon/border/soya/shrift — chaqiruvchi
 * dizayni saqlanadi); surat yuklangach u fonning USTIDA to'liq yopib turadi.
 */
export function UserAvatar({
  userId,
  size,
  fallback,
  style,
}: {
  userId?: string | null;
  size: number;
  fallback: ReactNode;
  style?: CSSProperties;
}) {
  const [url, setUrl] = useState<string | null>(() => peekAvatarUrl(userId));

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void fetchAvatarUrl(userId).then((u) => {
      if (alive && u) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  return (
    <div
      style={{
        width: size,
        height: size,
        flex: "none",
        borderRadius: "50%",
        display: "grid",
        placeItems: "center",
        color: "#fff",
        fontWeight: 800,
        overflow: "hidden",
        ...style,
      }}
    >
      {url ? (
        <img src={url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        fallback
      )}
    </div>
  );
}
