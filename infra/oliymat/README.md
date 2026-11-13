# Oliy Matematika TV — hsm joylash (supervisord + Cloudflare named tunnel)

Fayllar serverdagi konfiguratsiyalarning nusxasi (SIRLAR YO'Q — sirlar faqat `~/apps/oliymat/.env`, chmod 600).

| Fayl | Server joyi |
|---|---|
| `oliymat-{api,static,tunnel,bot}.conf` | `~/.config/supervisor/conf.d.enabled/` (keyin `supervisorctl reread && update`) |
| `oliymat.yml` | `~/.cloudflared/oliymat.yml` (tunnel `oliymat`, host `math.bugvector.uz`) |

Qoidalar (saboq):
- `cloudflared tunnel route dns` HAR DOIM aniq UUID va `--config oliymat.yml` bilan (standart config.yml MalakaPro'niki — DEF-021).
- `--no-autoupdate` majburiy (avto-yangilanish SIGTERM -> uzilish).
- Bot programi BIR MARTALIK (`autorestart=false`): webhook rejimida o'zi chiqadi (DEF-024).
- Webhook: `node api/scripts/telegram-webhook.mjs info|set|delete` (sirlar niqoblanadi).
- Yangilash: `git archive` -> scp -> `tar -xzf` -> `corepack pnpm install --frozen-lockfile && corepack pnpm -r build` -> `supervisorctl restart oliymat-api oliymat-static`.
- Doimiylik: reboot'dan keyin kunlik `_sup_boot.php?action=ensure` supervisord'ni tiklaydi, programlar o'zi ko'tariladi.
