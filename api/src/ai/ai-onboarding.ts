import type { OnboardingHooks, TgFrom } from "@malakapro/bot-core";
import type { PrismaService } from "../prisma/prisma.service";
import { resolveReplyLang, type ReplyLang } from "./domain/lang";

/**
 * Onboarding ("darhol namuna yechim"): /start shows a short greeting and a "Namuna masala" button; the button sends a
 * prepared, pre-solved sample. Everything here is static text: NO model call, NO quota, NO job row.
 *
 * Sample rules (aisolver lint, ai-worker/aisolver/lint.py): every formula <= 30 visible chars, no tables,
 * balanced $$ blocks, each $$ block on one line. The tests port those rules and check every language.
 */

type ByLang = Record<ReplyLang, string>;

export const OB_TEXT: Record<"greeting" | "button" | "follow", ByLang> = {
  greeting: {
    uz_latn:
      "🆕 Birinchi marta? Avval namunani ko'r: masala qanday yechilishini bir bosishda ko'rsataman.",
    uz_cyrl:
      "🆕 Биринчи марта? Аввал намунани кўр: масала қандай ечилишини бир босишда кўрсатаман.",
    ru: "🆕 Впервые здесь? Сначала посмотри пример: одним нажатием покажу, как решается задача.",
  },
  button: {
    uz_latn: "📝 Namuna masala",
    uz_cyrl: "📝 Намуна масала",
    ru: "📝 Пример задачи",
  },
  follow: {
    uz_latn: "Sinab ko'r: rasm yoki matn yubor.",
    uz_cyrl: "Синаб кўр: расм ёки матн юбор.",
    ru: "Попробуй сам: пришли фото или текст задачи.",
  },
};

/** Prepared, already solved sample (rich Markdown). Short formulas, no tables. */
export const OB_SAMPLE: ByLang = {
  uz_latn: `**Shart.** $x^2-5x+6=0$ tenglamani yeching.

**Yechim.** Diskriminant:
$$D=25-24=1$$
Ildizlar:
$$x_1=\\frac{5+1}{2}=3$$
$$x_2=\\frac{5-1}{2}=2$$
Tekshiruv (Viyet): $x_1+x_2=5$, $x_1x_2=6$ ✓

**Javob:** $x=2$ va $x=3$.`,
  uz_cyrl: `**Шарт.** $x^2-5x+6=0$ тенгламани ечинг.

**Ечим.** Дискриминант:
$$D=25-24=1$$
Илдизлар:
$$x_1=\\frac{5+1}{2}=3$$
$$x_2=\\frac{5-1}{2}=2$$
Текшириш (Виета): $x_1+x_2=5$, $x_1x_2=6$ ✓

**Жавоб:** $x=2$ ва $x=3$.`,
  ru: `**Условие.** Решите уравнение $x^2-5x+6=0$.

**Решение.** Дискриминант:
$$D=25-24=1$$
Корни:
$$x_1=\\frac{5+1}{2}=3$$
$$x_2=\\frac{5-1}{2}=2$$
Проверка (Виета): $x_1+x_2=5$, $x_1x_2=6$ ✓

**Ответ:** $x=2$ и $x=3$.`,
};

export const onboardingStart = (lang: ReplyLang) => ({
  greeting: OB_TEXT.greeting[lang],
  sampleLabel: OB_TEXT.button[lang],
});
export const onboardingSample = (lang: ReplyLang) => ({
  markdown: OB_SAMPLE[lang],
  follow: OB_TEXT.follow[lang],
});

/** Stored reply language, else Telegram's language_code hint (ru), else Uzbek Latin. A missing user row is fine (first /start). */
export async function onboardingLang(
  prisma: Pick<PrismaService, "user">,
  from: TgFrom,
): Promise<ReplyLang> {
  const u = await prisma.user
    .findUnique({
      where: { telegramId: String(from.id) },
      select: { replyLang: true, tgLanguage: true },
    })
    .catch(() => null);
  return resolveReplyLang(u?.replyLang, u?.tgLanguage ?? from.language_code);
}

export function makeOnboarding(prisma: Pick<PrismaService, "user">): OnboardingHooks {
  return {
    start: async (from) => onboardingStart(await onboardingLang(prisma, from)),
    sample: async (from) => onboardingSample(await onboardingLang(prisma, from)),
  };
}
