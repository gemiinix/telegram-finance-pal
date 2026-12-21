import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const telegramWebhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
const supabase = supabaseUrl && supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

// The project currently has a single owner profile. Keep webhook administration
// restricted to that authenticated account instead of exposing a public setup endpoint.
const webhookSetupOwnerId = "9483e17c-d756-48f1-a2b3-957d138ffd51";
const productionWebhookUrl = "https://telegram-finance-pal.vercel.app/api/telegram/webhook";

const telegramRequest = async (method, body) => {
  const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/${method}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/x-www-form-urlencoded" } : undefined,
    body: body ? body.toString() : undefined,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    console.error(`Telegram ${method} failed:`, response.status, payload?.description || "Unknown Telegram API error");
    throw new Error(`O Telegram recusou a operação ${method}. Confira o token do bot nas variáveis do Vercel.`);
  }
  return payload.result;
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!supabase || !telegramBotToken || !telegramWebhookSecret) {
    return res.status(500).json({
      ok: false,
      error: "Verifique TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET e as variáveis do Supabase no Vercel.",
    });
  }

  const authorization = req.headers.authorization || "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!accessToken) {
    return res.status(401).json({ ok: false, error: "Entre no sistema para configurar o webhook." });
  }

  const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
  if (authError || !authData?.user) {
    return res.status(401).json({ ok: false, error: "Sua sessão expirou. Entre novamente no sistema." });
  }
  if (authData.user.id !== webhookSetupOwnerId) {
    return res.status(403).json({ ok: false, error: "Somente a conta proprietária pode configurar o webhook." });
  }

  try {
    const bot = await telegramRequest("getMe");
    await telegramRequest("setWebhook", new URLSearchParams({
      url: productionWebhookUrl,
      secret_token: telegramWebhookSecret,
    }));
    const webhook = await telegramRequest("getWebhookInfo");

    if (webhook.url !== productionWebhookUrl) {
      throw new Error("O Telegram não confirmou o endereço esperado do webhook.");
    }

    return res.status(200).json({
      ok: true,
      bot_username: bot.username || null,
      webhook_url: webhook.url,
      pending_update_count: webhook.pending_update_count ?? 0,
      last_error_message: webhook.last_error_message || null,
    });
  } catch (error) {
    console.error("Telegram webhook setup error:", error);
    return res.status(502).json({
      ok: false,
      error: error?.message || "Não foi possível configurar o webhook.",
    });
  }
}
