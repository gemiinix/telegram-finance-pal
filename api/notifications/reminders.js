import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const cronSecret = process.env.CRON_SECRET || process.env.NOTIFICATIONS_CRON_SECRET;

const supabase = supabaseUrl && supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : null;

const brToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const addDays = (isoDate, days) => {
  const date = new Date(`${isoDate}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};
const formatDate = (isoDate) => new Date(`${isoDate}T12:00:00`).toLocaleDateString("pt-BR");
const formatMoney = (value) => `R$ ${Number(value || 0).toFixed(2).replace(".", ",")}`;

const sendTelegramMessage = async (chatId, text) => {
  if (!telegramBotToken) throw new Error("Missing TELEGRAM_BOT_TOKEN");
  const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) throw new Error(payload?.description || "Telegram sendMessage failed");
};

const groupByUser = (transactions) => {
  const map = new Map();
  transactions.forEach((transaction) => {
    const list = map.get(transaction.user_id) || [];
    list.push(transaction);
    map.set(transaction.user_id, list);
  });
  return map;
};

const buildReminderMessage = (transactions, targetDate) => {
  const total = transactions.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const lines = transactions
    .slice(0, 10)
    .map((transaction) => `• ${transaction.description || "Lançamento"} — ${formatMoney(transaction.amount)}`)
    .join("\n");
  const extra = transactions.length > 10 ? `\n• +${transactions.length - 10} outros lançamentos` : "";

  return `🔔 Lembrete financeiro\n\nVocê tem ${transactions.length} pendência(s) com vencimento em ${formatDate(targetDate)}.\n\n${lines}${extra}\n\n💳 Total previsto: ${formatMoney(total)}\n\nQuando pagar, marque como pago no sistema para manter seus saldos atualizados. ✅`;
};

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!supabase) {
    return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });
  }

  if (cronSecret) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : req.query?.secret;
    if (token !== cronSecret) {
      return res.status(401).json({ ok: false, error: "Unauthorized" });
    }
  }

  try {
    const today = brToday();

    const { data: settings, error: settingsError } = await supabase
      .from("notification_settings")
      .select("user_id, bill_reminders_enabled, bill_reminder_days_before")
      .eq("bill_reminders_enabled", true);

    if (settingsError) throw settingsError;

    const enabledSettings = settings || [];
    if (enabledSettings.length === 0) {
      return res.status(200).json({ ok: true, sent: 0, users_checked: 0, message: "No enabled reminders" });
    }

    const targetDates = [...new Set(enabledSettings.map((setting) => addDays(today, Number(setting.bill_reminder_days_before || 0))))];

    const { data: transactions, error: transactionsError } = await supabase
      .from("transactions")
      .select("id, user_id, description, amount, due_date, paid")
      .eq("type", "expense")
      .eq("paid", false)
      .not("due_date", "is", null)
      .in("due_date", targetDates);

    if (transactionsError) throw transactionsError;

    const byUser = groupByUser(transactions || []);
    let sent = 0;
    const failures = [];

    for (const setting of enabledSettings) {
      const targetDate = addDays(today, Number(setting.bill_reminder_days_before || 0));
      const userTransactions = (byUser.get(setting.user_id) || []).filter((transaction) => transaction.due_date === targetDate);
      if (userTransactions.length === 0) continue;

      const { data: link, error: linkError } = await supabase
        .from("telegram_links")
        .select("telegram_user_id")
        .eq("user_id", setting.user_id)
        .eq("is_active", true)
        .not("telegram_user_id", "is", null)
        .limit(1)
        .maybeSingle();

      if (linkError) {
        failures.push({ user_id: setting.user_id, error: linkError.message });
        continue;
      }
      if (!link?.telegram_user_id) continue;

      try {
        await sendTelegramMessage(link.telegram_user_id, buildReminderMessage(userTransactions, targetDate));
        sent += 1;
      } catch (error) {
        failures.push({ user_id: setting.user_id, error: error?.message || "Telegram error" });
      }
    }

    return res.status(200).json({ ok: true, sent, users_checked: enabledSettings.length, failures });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: error?.message || "Unknown error" });
  }
}
