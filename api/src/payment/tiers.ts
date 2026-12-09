/**
 * Tarif metama'lumotlari va tier-gate — sof funksiyalar (test qilinadigan).
 * Tariflar: free | standart | pro [ADR-0007/0010].
 */
import type { TierInfo } from "@malakapro/shared";

/** Tarif tartibi (kirish darajasi) — yuqori indeks = kengroq kirish. */
export const TIER_RANK: Record<string, number> = {
  free: 0,
  standart: 1,
  pro: 2,
};

/** [FIX-7] Tarif matnlari — uz/ru/en lokalizatsiyasi. */
interface TierText {
  name: string;
  features: string[];
}
const TIER_I18N: Record<string, Record<"free" | "standart" | "pro", TierText>> = {
  uz: {
    free: { name: "Bepul", features: ["Demo testlar", "Cheklangan materiallar"] },
    standart: { name: "Standart", features: ["Barcha testlar", "Simulyatorlar", "Kurslar"] },
    pro: {
      name: "Pro",
      features: [
        "Standart barcha imkoniyatlari",
        "Premium materiallar",
        "Live + Duel",
        "Sertifikat",
      ],
    },
  },
  ru: {
    free: { name: "Бесплатно", features: ["Демо-тесты", "Ограниченные материалы"] },
    standart: { name: "Стандарт", features: ["Все тесты", "Симуляторы", "Курсы"] },
    pro: {
      name: "Про",
      features: ["Все возможности Стандарта", "Премиум-материалы", "Live + Дуэль", "Сертификат"],
    },
  },
  en: {
    free: { name: "Free", features: ["Demo tests", "Limited materials"] },
    standart: { name: "Standard", features: ["All tests", "Simulators", "Courses"] },
    pro: {
      name: "Pro",
      features: ["Everything in Standard", "Premium materials", "Live + Duel", "Certificate"],
    },
  },
};

/** Tarif ro'yxati (narxlar PaymentSettings'дан dinamik keladi; bu yerda default 0). */
export function tierCatalog(prices: { standart: number; pro: number }, lang = "uz"): TierInfo[] {
  const L = TIER_I18N[lang] ?? TIER_I18N.uz;
  return [
    { tier: "free", name: L.free.name, price: 0, features: L.free.features },
    {
      tier: "standart",
      name: L.standart.name,
      price: prices.standart,
      features: L.standart.features,
    },
    { tier: "pro", name: L.pro.name, price: prices.pro, features: L.pro.features },
  ];
}

/**
 * Foydalanuvchi `userTier` bilan `requiredTier` kontentga kira oladimi?
 * Admin/superadmin hamma narsaga kiradi.
 */
export function canAccessTier(requiredTier: string, userTier: string, role = "user"): boolean {
  if (role === "admin" || role === "superadmin") return true;
  const need = TIER_RANK[requiredTier] ?? 0;
  const have = TIER_RANK[userTier] ?? 0;
  return have >= need;
}
