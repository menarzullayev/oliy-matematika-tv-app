# Pro (Telegram Stars) — texnik hujjat [workstream P]

Qaror 7/7b: Pro = 400 Stars / 30 kun (obuna). Kuniga (Toshkent) 10 yechim / 15 tushuntirish / 2 yaratish, haftasiga (Du-Yak) 50 yechim.
Free: 3/5/1. Batafsil: Pro uchun kunlik cheklov yo'q (nusxa/vaqt/parallel cheklovlari qoladi). Admin: cheksiz. Pro navbatda birinchi (`ai_jobs.priority`).

## Jadvallar
Mini App'ning mavjud `subscriptions` jadvali (P2P premium) bilan to'qnashmaslik uchun: `ai_subscriptions`, `ai_payments`, `ai_jobs.priority`
(migratsiya `20261115140000_ai_pro_stars`). Effektiv Pro = `status in (active, cancelled)` VA `expires_at > now`.
`ai_payments.charge_id` UNIQUE => takroriy `successful_payment` no-op.

## Bot API (core.telegram.org, Bot API 10.2 bo'yicha tekshirilgan)
- `createInvoiceLink`: currency `XTR`, `provider_token` bo'sh, `prices` aynan 1 element, `subscription_period` = 2592000, payload <= 128 bayt.
- `pre_checkout_query` — `answerPreCheckoutQuery` 10 soniyada (bot-core 8 s da majburan rad javob beradi).
- `message.successful_payment`: `subscription_expiration_date`, `is_recurring`, `is_first_recurring`, `telegram_payment_charge_id`.
- `Update.subscription` = `BotSubscriptionUpdated {user, invoice_payload, state: canceled|active|failed}` (charge id YO'Q: obuna payload bo'yicha topiladi).
- `message.refunded_payment`, `refundStarPayment`, `editUserStarSubscription`.
- Webhook `allowed_updates` ga `pre_checkout_query` va `subscription` qo'shildi (`node scripts/telegram-webhook.mjs set` qayta ishga tushirilishi shart).
  Polling rejimida (`bot/`) `allowed_updates` berilmasa default ishlaydi; berilsa shu ikkisini qo'shing.

## Xavfsizlik
Payload = `pro1.<userId>.<nonce>.<hmac16>`; kalit `PRO_PAYLOAD_SECRET` (yo'q bo'lsa `BOT_TOKEN`; ikkalasi yo'q => invoys yaratilmaydi). Server tomonda:
valyuta XTR, summa aynan 400, payload imzosi va egasi to'lovchiga mos. Tekshiruvdan o'tmagan `successful_payment` -> `ai_payments.status=rejected`,
Pro BERILMAYDI, admin ogohlantiriladi. Charge id logda/xabarda faqat niqoblangan (`abc…xyz`). Faol (avto-yangilanuvchi) Pro bor foydalanuvchiga
`pre_checkout` ikkinchi obunani rad etadi.

## Boshqa agentlar uchun shartnomalar
- Upsell tugmasi: `callback_data = "pro:open"` (AiSolveService.handleCallback `pro:` prefiksini `AiProService` ga yo'naltiradi) yoki `/pro`.
- Kvota matni: `quotaDenyReply(reason, intent, lang, plan)`; `reason` endi `weekly_limit` ham bo'lishi mumkin. `enqueue` natijasida `plan: "pro"` faqat Pro uchun bor.
- Bonus (referal): `queue.bonus = { available: bonusAvailable, consume: async (tx,u,n) => (await consumeBonus(tx,u,n)) !== false }`.
  Faqat free reja va kunlik bepul limit TUGAGACH sarflanadi; `consume` enqueue tranzaksiyasi ICHIDA; ish `meta.bonus=true` bilan yoziladi
  (xato bilan tugasa qaytarish uchun belgi). Default `NULL_BONUS` (0 ta).
- `AiJob.priority` — claim `orderBy [priority desc, createdAt asc]`.

## Admin
`node scripts/pro-admin.mjs list|grant <tgId> [kun]|revoke <tgId> [--all]|refund <chargeId> --confirm --db <fayl>`. `refund` HAQIQIY pul qaytaradi (BOT_TOKEN muhitdan), `--confirm`siz faqat ko'rsatadi.

## Jonli sinov (faqat egasi)
Avtomatik testlarda hech qachon haqiqiy to'lov yo'q (hammasi soxta Telegram). Jonli sinov: egasi vaqtincha narxni 1 Star qilingan dev invoys bilan
(alohida sinov botida yoki `PRO_PRICE_STARS` ni kodda vaqtincha 1 ga tushirib) o'zi to'laydi, so'ng `pro-admin refund ... --confirm` bilan qaytaradi.
Tekshiriladigan ketma-ketlik: /pro -> to'lov -> rahmat xabari + admin ogohlantirish -> `list` -> kvota 10 -> Telegram'da obunani bekor qilish -> `subscription` update.
