export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
}

// [FIX-5] Native navigatsiya: BackButton / MainButton / HapticFeedback
export interface TgBackButton {
  show: () => void;
  hide: () => void;
  onClick: (cb: () => void) => void;
  offClick: (cb: () => void) => void;
}

export interface TgMainButton {
  isVisible?: boolean;
  isActive?: boolean;
  isProgressVisible?: boolean;
  setText: (text: string) => void;
  show: () => void;
  hide: () => void;
  enable: () => void;
  disable: () => void;
  showProgress: (leaveActive?: boolean) => void;
  hideProgress: () => void;
  onClick: (cb: () => void) => void;
  offClick: (cb: () => void) => void;
}

/** [Bot API 7.0] "Settings" item of the Mini App context menu (the three-dots menu). */
export interface TgSettingsButton {
  isVisible?: boolean;
  show: () => void;
  hide: () => void;
  onClick: (cb: () => void) => void;
  offClick: (cb: () => void) => void;
}

/** [Bot API 6.9] Per-user+bot cloud key/value storage. Callbacks are `(error, result)`. */
export interface TgCloudStorage {
  setItem: (key: string, value: string, cb?: (err: unknown, stored?: boolean) => void) => void;
  getItem: (key: string, cb: (err: unknown, value?: string) => void) => void;
  removeItem: (key: string, cb?: (err: unknown, removed?: boolean) => void) => void;
  getKeys: (cb: (err: unknown, keys?: string[]) => void) => void;
}

export interface TgHaptic {
  impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  notificationOccurred: (type: "error" | "success" | "warning") => void;
  selectionChanged: () => void;
}

export interface TgInset {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TgWebApp {
  initData: string;
  initDataUnsafe: { user?: TgUser; start_param?: string };
  colorScheme: "light" | "dark";
  version?: string;
  ready: () => void;
  expand: () => void;
  BackButton?: TgBackButton;
  MainButton?: TgMainButton;
  SettingsButton?: TgSettingsButton;
  CloudStorage?: TgCloudStorage;
  platform?: string;
  themeParams?: Record<string, string | undefined>;
  HapticFeedback?: TgHaptic;
  // [Bot API 8.0] Fullscreen + safe-area
  isVersionAtLeast?: (version: string) => boolean;
  isFullscreen?: boolean;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  disableVerticalSwipes?: () => void;
  enableVerticalSwipes?: () => void;
  onEvent?: (event: string, cb: (payload?: unknown) => void) => void;
  offEvent?: (event: string, cb: (payload?: unknown) => void) => void;
  safeAreaInset?: TgInset;
  contentSafeAreaInset?: TgInset;
  // [Bot API 8.0] Bosh ekranga yorliq qo'shish
  checkHomeScreenStatus?: (cb: (status: string) => void) => void;
  addToHomeScreen?: () => void;
  // Tashqi/ichki havolani ochish (fayl ko'rish/yuklab olish — TMA'da <a> no-op)
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  // Ulashish
  openTelegramLink?: (url: string) => void;
  shareToStory?: (
    mediaUrl: string,
    params?: { text?: string; widget_link?: { url: string; name?: string } },
  ) => void;
  // [Bot API 6.2] Yopishdan oldin tasdiq (aktiv urinish himoyasi, T4)
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
  // [Bot API 8.0] Orientatsiya qulfi (CBT imtihon-sim, T13)
  lockOrientation?: () => void;
  unlockOrientation?: () => void;
  // [Bot API 8.0] Server-tayyorlangan xabarni ulashish (T33)
  shareMessage?: (msgId: string, callback?: (sent: boolean) => void) => void;
}

export function getTelegram(): TgWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;
}

/** [T33] savePreparedInlineMessage id'sini native share dialogi orqali yuborish. */
export function shareMessage(msgId: string, cb?: (sent: boolean) => void): void {
  const tg = getTelegram();
  try {
    tg?.shareMessage?.(msgId, cb);
  } catch {
    cb?.(false);
  }
}

/** [T13] CBT imtihonda orientatsiyani qulflash (qo'llab-quvvatlansa). */
export function setOrientationLock(on: boolean): void {
  const tg = getTelegram();
  try {
    if (on) tg?.lockOrientation?.();
    else tg?.unlockOrientation?.();
  } catch {
    /* eski client — jim */
  }
}

/** [T4] Mini App'ni yopishdan oldin tasdiq so'rash (aktiv test paytida yoqiladi). */
export function setClosingConfirmation(on: boolean): void {
  const tg = getTelegram();
  try {
    if (on) tg?.enableClosingConfirmation?.();
    else tg?.disableClosingConfirmation?.();
  } catch {
    /* eski client — jim o'tamiz */
  }
}

/** Fullscreen (Bot API 8.0) qo'llab-quvvatlanadimi — versiya + metod mavjudligi. */
export function supportsFullscreen(): boolean {
  const tg = getTelegram();
  return !!(
    tg &&
    typeof tg.requestFullscreen === "function" &&
    typeof tg.isVersionAtLeast === "function" &&
    tg.isVersionAtLeast("8.0")
  );
}

/** Joriy fullscreen holati. */
export function isFullscreenNow(): boolean {
  return !!getTelegram()?.isFullscreen;
}

/** Fullscreen'ni yoqish/o'chirish — qo'llab-quvvatlanmasa jimgina o'tadi. */
export function setFullscreen(on: boolean): void {
  const tg = getTelegram();
  if (!supportsFullscreen() || !tg) return;
  try {
    if (on) tg.requestFullscreen?.();
    else tg.exitFullscreen?.();
  } catch {
    /* qo'llab-quvvatlanmadi — e'tibor bermaymiz */
  }
}

/**
 * Fullscreen'да Telegram o'z UI'si (yopish tugmasi va h.k.) uchun band qiladigan
 * qo'shimcha bo'sh joy — OS darajasidagi `env(safe-area-inset-*)`dan FARQLI,
 * shuning uchun ikkalasi ham qo'llanishi kerak. Qo'llab-quvvatlanmasa — 0.
 */
export function getSafeAreaInsets(): { top: number; bottom: number } {
  const tg = getTelegram();
  const a = tg?.safeAreaInset;
  const b = tg?.contentSafeAreaInset;
  return {
    top: (a?.top ?? 0) + (b?.top ?? 0),
    bottom: (a?.bottom ?? 0) + (b?.bottom ?? 0),
  };
}

export type HomeScreenStatus = "unsupported" | "unknown" | "added" | "missed";

/**
 * Bosh-ekran yorlig'i holatini so'raydi (Bot API 8.0). Qo'llab-quvvatlanmasa
 * callback darhol "unsupported" bilan chaqiriladi — taklif UI umuman chiqmaydi.
 */
export function checkHomeScreenStatus(cb: (s: HomeScreenStatus) => void): void {
  const tg = getTelegram();
  const supported =
    tg &&
    typeof tg.checkHomeScreenStatus === "function" &&
    typeof tg.isVersionAtLeast === "function" &&
    tg.isVersionAtLeast("8.0");
  if (!supported) {
    cb("unsupported");
    return;
  }
  try {
    tg.checkHomeScreenStatus?.((status) => {
      cb(
        status === "added" || status === "missed" || status === "unknown" ? status : "unsupported",
      );
    });
  } catch {
    cb("unsupported");
  }
}

/** Bosh ekranga yorliq qo'shish so'rovi — qo'llab-quvvatlanmasa jimgina o'tadi. */
export function addToHomeScreen(): void {
  try {
    getTelegram()?.addToHomeScreen?.();
  } catch {
    /* qo'llab-quvvatlanmadi — e'tibor bermaymiz */
  }
}

/** t.me havolasini Telegram ichida ochadi (share/url dialogi va h.k.); tashqarida — oddiy oyna. */
export function openTelegramLink(url: string): void {
  const tg = getTelegram();
  try {
    if (typeof tg?.openTelegramLink === "function") tg.openTelegramLink(url);
    else window.open(url, "_blank");
  } catch {
    /* ochilmadi — e'tibor bermaymiz */
  }
}

/**
 * [B5/O6] Tashqi havolani (masalan fayl stream URL) TMA'da to'g'ri ochish.
 * `<a target=_blank>` / window.open Telegram WebView'da (ayniqsa iOS) ko'pincha
 * no-op — Telegram.WebApp.openLink() ni ishlatish shart. Fallback window.open.
 */
export function openLink(url: string, instantView = false): void {
  const tg = getTelegram();
  try {
    if (typeof tg?.openLink === "function") {
      tg.openLink(url, instantView ? { try_instant_view: true } : undefined);
    } else {
      window.open(url, "_blank");
    }
  } catch {
    /* ochilmadi — e'tibor bermaymiz */
  }
}

/** Matn+havolani Telegram share dialogi orqali ulashish. */
export function shareViaTelegram(link: string, text: string): void {
  openTelegramLink(
    `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`,
  );
}

/** shareToStory qo'llab-quvvatlanadimi (Bot API 7.8+). */
export function supportsShareToStory(): boolean {
  const tg = getTelegram();
  return !!(
    tg &&
    typeof tg.shareToStory === "function" &&
    typeof tg.isVersionAtLeast === "function" &&
    tg.isVersionAtLeast("7.8")
  );
}

/** Rasmni (HTTPS media URL) Story'ga joylash taklifi — qo'llab-quvvatlanmasa jimgina o'tadi. */
export function shareToStory(
  mediaUrl: string,
  text?: string,
  widgetLink?: { url: string; name?: string },
): void {
  if (!supportsShareToStory()) return;
  try {
    getTelegram()?.shareToStory?.(mediaUrl, { text, widget_link: widgetLink });
  } catch {
    /* qo'llab-quvvatlanmadi — e'tibor bermaymiz */
  }
}

/** Safe version gate: false when the client/lib is too old or the check itself throws. */
export function supportsVersion(version: string): boolean {
  const tg = getTelegram();
  try {
    return !!tg && typeof tg.isVersionAtLeast === "function" && tg.isVersionAtLeast(version);
  } catch {
    return false;
  }
}

/** True only inside a real Telegram client (the web-app script also exists in plain browsers). */
function insideTelegram(): boolean {
  const tg = getTelegram();
  return !!tg && typeof tg.initData === "string" && tg.initData.length > 0;
}

/** Native bottom main button (Bot API 6.0+), or undefined -> callers keep the in-page button. */
export function getBottomButton(): TgMainButton | undefined {
  const tg = getTelegram();
  const b = tg?.MainButton;
  if (!b || !insideTelegram() || !supportsVersion("6.0")) return undefined;
  if (
    typeof b.show !== "function" ||
    typeof b.onClick !== "function" ||
    typeof b.offClick !== "function"
  )
    return undefined;
  return b;
}

/** Context-menu Settings item (Bot API 7.0+). */
export function getSettingsButton(): TgSettingsButton | undefined {
  const b = getTelegram()?.SettingsButton;
  if (!b || !insideTelegram() || !supportsVersion("7.0")) return undefined;
  return b;
}

/** CloudStorage (Bot API 6.9+), or undefined -> callers fall back to localStorage. */
export function getCloudStorage(): TgCloudStorage | undefined {
  const cs = getTelegram()?.CloudStorage;
  if (!cs || !insideTelegram() || !supportsVersion("6.9")) return undefined;
  return cs;
}

let hapticsEnabled = true;
/** User preference (Settings screen). Telegram's own haptic setting is still respected by the client. */
export function setHapticsEnabled(on: boolean): void {
  hapticsEnabled = on;
}
export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

/*
 * DESIGN NOTE — Biometric / Location / Secure storage (NOT implemented; use case undecided,
 * decision 8 of docs/qa/AI_DECISIONS_2026-11-14.md: CTO sees no educational need and flags a
 * permission/privacy risk). API surface for the future decision:
 *
 *  - BiometricManager (Bot API 7.2): init(cb), requestAccess({reason}, cb), authenticate({reason}, cb),
 *    updateBiometricToken(token, cb), openSettings(); fields isInited, isBiometricAvailable,
 *    biometricType, isAccessRequested, isAccessGranted, isBiometricTokenSaved, deviceId.
 *    Permission model: the OS prompts once per bot (access request, per-bot toggle in Telegram
 *    settings); each authenticate() shows a system biometric sheet. The token lives in the device
 *    secure enclave, bound to this bot + device; Telegram never sees biometrics.
 *  - LocationManager (Bot API 8.0): init(cb), getLocation(cb), openSettings(); fields isInited,
 *    isLocationAvailable, isAccessRequested, isAccessGranted. Permission model: per-bot location
 *    permission prompt; if denied the app can only deep-link to settings (openSettings).
 *  - DeviceStorage (Bot API 9.0): setItem/getItem/removeItem/clear, device-local, plain.
 *  - SecureStorage (Bot API 9.0): setItem/getItem/restoreItem/removeItem/clear, Keychain/Keystore
 *    backed; restoreItem asks the user to confirm moving a key to a new device.
 *
 * Rules if ever enabled: feature-detect by isVersionAtLeast; request access only on an explicit user
 * tap (never on load); never store scores/answers/PII; the server stays the source of truth.
 */

/** Haptik javob — qurilma qo'llab-quvvatlamasa jimgina o'tadi. */
export function haptic(
  type: "success" | "error" | "warning" | "light" | "medium" | "heavy" | "selection",
): void {
  if (!hapticsEnabled) return;
  const h = getTelegram()?.HapticFeedback;
  if (!h) return;
  try {
    if (type === "success" || type === "error" || type === "warning") {
      h.notificationOccurred(type);
    } else if (type === "selection") {
      h.selectionChanged();
    } else {
      h.impactOccurred(type);
    }
  } catch {
    /* haptik yo'q — e'tibor bermaymiz */
  }
}
