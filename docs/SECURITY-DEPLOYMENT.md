# Security deployment checklist

The hardening changes require two server-side environment variables before the updated endpoints are deployed. Do not commit either secret or send it in chat.

## 1. Configure Vercel

In **Vercel → Project → Settings → Environment Variables**, add the following variables for the Production environment:

- `CRON_SECRET`: an independent random secret with at least 16 characters.
- `TELEGRAM_WEBHOOK_SECRET`: a different random token containing only letters, digits, underscores, and hyphens.

Generate independent values locally, for example:

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Paste the first value as `CRON_SECRET` and the second as `TELEGRAM_WEBHOOK_SECRET`. Keep both values private. If you use a Preview deployment to test the webhook, configure the corresponding Preview environment variables separately.

After adding the variables, redeploy the production deployment so the Functions receive them.

## 2. Configure the Telegram webhook from the app

The webhook now rejects requests unless Telegram sends the configured `X-Telegram-Bot-Api-Secret-Token` header.

1. Sign in to the production app.
2. Open **Assistente Telegram**.
3. Click **Configurar webhook automaticamente**.

The authenticated server endpoint uses `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` from Vercel, validates the bot with `getMe`, calls `setWebhook`, and verifies the result with `getWebhookInfo`. It is restricted to the configured owner account. No token or secret is sent to the browser, copied into a terminal, or committed to the repository.

The endpoint does not request `drop_pending_updates=true`, so pending Telegram updates are preserved.

## 3. Cron endpoints

Vercel Cron requests use `Authorization: Bearer <CRON_SECRET>`. The reminders and weekly-summary endpoints now fail closed when `CRON_SECRET` is missing or invalid. Do not call them with a query-string secret.

## 4. Authenticated notification tests

The buttons in the Telegram Assistant now call `POST /api/notifications/test` with the current Supabase access token. Each test is restricted to the signed-in user and that user's active Telegram link.

## 5. Validation after deploy

- Send `/start` or a normal expense message to the bot and confirm it is processed.
- Send the same Telegram update only through Telegram's normal retry behavior; duplicate update IDs are ignored.
- Use the Telegram Assistant test buttons and confirm only your linked Telegram receives the test.
- Confirm Vercel Cron invocations of reminders and weekly summary return success.
- Review Vercel Function logs for missing or invalid secrets before enabling the new webhook flow for users.

The Telegram webhook records the update ID before processing. If a handler fails after a partial side effect, it marks the update as failed and asks the user to resend instead of automatically replaying a potentially duplicated financial operation. A durable retry queue with reconciliation of partially completed updates remains a separate reliability improvement.
