import type { ReplyLang } from "./ai-lang";

/**
 * Non-task and guard replies (no model call, no quota). Tone: short, friendly, informal "sen",
 * 1-2 sentences, at most one emoji; non-task replies end by saying what can be sent.
 * Plain text only (no HTML special characters): the bot sends replies with parse_mode HTML.
 */
export type NonTaskIntent = "chat" | "unclear" | "off_topic";
export type ChatKind = "greeting" | "thanks" | "other";

type ByLang = Record<ReplyLang, string>;

const CHAT: Record<ChatKind, ByLang> = {
  greeting: {
    uz_latn: "Salom! 👋 Matematika masalasini rasm yoki matn qilib yubor, yechib beraman.",
    uz_cyrl: "Салом! 👋 Математика масаласини расм ёки матн қилиб юбор, ечиб бераман.",
    ru: "Привет! 👋 Пришли задачу по математике фото или текстом, и я её решу.",
  },
  thanks: {
    uz_latn: "Marhamat! 😊 Yana masala bo'lsa, rasm yoki matn qilib yubor.",
    uz_cyrl: "Марҳамат! 😊 Яна масала бўлса, расм ёки матн қилиб юбор.",
    ru: "Пожалуйста! 😊 Будет ещё задача, пришли фото или текстом.",
  },
  other: {
    uz_latn:
      "Men matematika masalalarini bosqichma-bosqich yechaman. 🙂 Masalani rasm yoki matn qilib yubor.",
    uz_cyrl:
      "Мен математика масалаларини босқичма-босқич ечаман. 🙂 Масалани расм ёки матн қилиб юбор.",
    ru: "Я пошагово решаю задачи по математике. 🙂 Пришли задачу фото или текстом.",
  },
};

const UNCLEAR: ByLang = {
  uz_latn: "Buni to'liq tushunmadim. 🤔 Masala matnini yoki rasmini yubor, yechib beraman.",
  uz_cyrl: "Буни тўлиқ тушунмадим. 🤔 Масала матнини ёки расмини юбор, ечиб бераман.",
  ru: "Не совсем понял. 🤔 Пришли условие задачи фото или текстом, и я решу.",
};

const OFF_TOPIC: ByLang = {
  uz_latn: "Men faqat matematika bilan shug'ullanaman. 🙂 Masalani rasm yoki matn qilib yubor.",
  uz_cyrl: "Мен фақат математика билан шуғулланаман. 🙂 Масалани расм ёки матн қилиб юбор.",
  ru: "Я занимаюсь только математикой. 🙂 Пришли задачу фото или текстом.",
};

export function nonTaskReply(
  intent: NonTaskIntent,
  lang: ReplyLang,
  chatKind: ChatKind = "other",
): string {
  if (intent === "chat") return CHAT[chatKind][lang];
  return (intent === "unclear" ? UNCLEAR : OFF_TOPIC)[lang];
}

export type GuardReplyReason = "rate" | "busy" | "too_big" | "paused";

export function guardReply(
  reason: GuardReplyReason,
  lang: ReplyLang,
  opts: { retryAfterSec?: number; maxImageMb?: number } = {},
): string {
  const min = Math.max(1, Math.ceil((opts.retryAfterSec ?? 60) / 60));
  const mb = opts.maxImageMb ?? 10;
  switch (reason) {
    case "rate":
      return {
        uz_latn: "Sekinroq 🙂 Bir daqiqa kutib, keyin yubor.",
        uz_cyrl: "Секинроқ 🙂 Бир дақиқа кутиб, кейин юбор.",
        ru: "Помедленнее 🙂 Подожди минуту и отправь снова.",
      }[lang];
    case "busy":
      return {
        uz_latn: "Oldingi masalang hali yechilmoqda ⏳ Tugagach keyingisini yubor.",
        uz_cyrl: "Олдинги масалан ҳали ечилмоқда ⏳ Тугагач кейингисини юбор.",
        ru: "Прошлая задача ещё решается ⏳ Когда закончу, пришли следующую.",
      }[lang];
    case "too_big":
      return {
        uz_latn: `Rasm juda katta (${mb} MB gacha bo'lsin). Kichikroq rasm yubor.`,
        uz_cyrl: `Расм жуда катта (${mb} MB гача бўлсин). Кичикроқ расм юбор.`,
        ru: `Фото слишком большое (до ${mb} МБ). Пришли поменьше.`,
      }[lang];
    case "paused":
      return {
        uz_latn: `Juda ko'p xabar yubording, ${min} daqiqa dam olamiz ⏸ Keyin davom etamiz.`,
        uz_cyrl: `Жуда кўп хабар юбординг, ${min} дақиқа дам оламиз ⏸ Кейин давом этамиз.`,
        ru: `Слишком много сообщений, отдохнём ${min} мин ⏸ Потом продолжим.`,
      }[lang];
  }
}

export function langChangedReply(lang: ReplyLang): string {
  return {
    uz_latn: "Til o'zgartirildi: o'zbekcha (lotin) ✅",
    uz_cyrl: "Тил ўзгартирилди: ўзбекча (кирилл) ✅",
    ru: "Язык изменён: русский ✅",
  }[lang];
}
