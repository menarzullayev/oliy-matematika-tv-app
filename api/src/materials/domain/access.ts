/** Material kirish nazorati — sof funksiya. Demo hammaga; premium/pro faqat premium user. */
export function canAccessMaterial(
  item: { tier: string; isPremium: boolean; isDemo: boolean },
  user: { isPremium: boolean; role: string },
): boolean {
  // Admin/superadmin barchasini ko'radi.
  if (user.role === "admin" || user.role === "superadmin") return true;
  // Demo — hammaga ochiq.
  if (item.isDemo) return true;
  // Bepul (free, premium emas) — hammaga ochiq.
  if (item.tier === "free" && !item.isPremium) return true;
  // Aks holda premium foydalanuvchi talab qilinadi.
  return user.isPremium;
}
