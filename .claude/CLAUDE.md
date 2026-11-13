# CLAUDE.md — Malaka Pro (loyiha)

> @MalakaProBot — ta'lim menejerlari uchun Telegram Bot + Mini App (sertifikat/test platformasi). User-level `~/.claude/CLAUDE.md` qoidalari ham amal qiladi; ular ustidan bu fayl ustuvor.

## Stack / monorepo (pnpm workspace)
- `bot/` grammY (TS) · `api/` NestJS + Socket.IO + Prisma (SQLite dev `file:./malakapro.db`) · `webapp/` React 18 + Vite (Telegram Mini App) · `packages/shared` (zod/TS tiplar) · `packages/ui` (design-system).
- Node v24 (nvm), pnpm 9 (corepack). Auth: Telegram initData → HMAC → JWT (access+refresh).

## ⚠️ Muhit — `/tmp` VOLATIL (jail)
Bu **HestiaCP jail**: `/` va `/tmp` (harness scratchpad ham) **tmpfs — sessiya davomida tozalanadi**. Faqat `/home/hsm` doimiy disk.
- Oraliq fayl/output/log'ни **HECH QACHON `/tmp`ga yozmang** — yo'qoladi.
- Doimiy scratch: **`/home/hsm/tmp/`** (`mkdir -p /home/hsm/tmp`). Yoki loyiha ichida.
- Jarayonlar boshqa PID namespace'da: `ps`/`pkill`/`fuser` jaildan ko'rinmaydi → **port/HTTP probe** ishlat (`ss -ltnp | grep 8010`, `curl :8011`).

## Deploy (jonli: malakapro.bugvector.uz)
- **Webapp:** `cd /home/hsm/apps/malakapro && pnpm --filter webapp build` → `webapp/dist` → static-server (:8011) **darhol** beradi (restart shart EMAS). Tekshir: `curl -s :8011/ | grep -o 'index-[A-Za-z0-9_]*\.js'`.
- **API/bot (:8010) restart** (kod o'zgarsa) jaildan MUMKIN EMAS (PID izolyatsiya). Host-namespace launcher orqali:
  `curl -sk -m45 "https://hsm.sammu.uz/_mp_boot.php?token=<REDACTED-in-oliymat-fork>&action=restart"` (`-k` majburiy — cert eskirgan; javob `RESTARTED`+500 NORMAL). Tasdiq: `tail api.log | grep api_started` (yangi PID) + `curl :8010/api/v1/payment/tiers` → 401.

## Ish qoidalari (agentlar uchun ham)
- **Build-verify majburiy:** har o'zgarishdan keyin `cd webapp && npx tsc --noEmit` (vite build tip tekshirmaydi!) + `pnpm --filter webapp build`; API uchun `pnpm -r build && pnpm -r test`. Yashil bo'lmasa — tugatilmagan.
- **Secret-guard:** `.env` (jonli BOT_TOKEN), `*.session`, `*.tokens.json`, `malakapro.db` — HECH QACHON stage/commit qilinmaydi (gitignored). `git add`da faqat aniq fayllarni ber, `git add -A` emas.
- **Commit:** conventional + co-author trailer `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`. Ish jarayonida direct commit (PR emas), har guruh oxirida push.
- **Server adolat:** `is_correct`/`statEffects` submit'dan OLDIN clientga YUBORILMAYDI (server-side scoring). Live/duel socket'да FIX-6 idempotentlik (questionId korrelatsiya + disabled busy||feedback + watchdog) saqlanadi.
- **Integrity:** soxta/mock ma'lumotni haqiqiy sifatida ko'rsatmang; ma'lumot yo'q bo'lsa halol bo'sh-holat (`—`/"hali yo'q"), fabrikatsiya emas.
- **Til:** UI matnlari `i18n.ts` orqali (uz/ru/en) — hardcode emas.

## Dizayn tizimi (1:1 redizayn)
- `webapp/src/styles.css` (CSS vars `:root`/`[data-theme=dark]`/`[data-density=compact]` + keyframes mp* + shell klasslar), `icons.tsx` (70 SVG `<Icon/>`), `theme.ts`, `ui.tsx`. Ekranlar `screens/*.tsx`, shell `shell/Chrome.tsx`. Spec: `claude-design/Malaka Pro Mini App.dc.html` (1:1 manba).
