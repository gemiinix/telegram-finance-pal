import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const cronSecret = process.env.CRON_SECRET;

const supabase = supabaseUrl && supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : null;

const brNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const formatDate = (value) => new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR");
import { money as formatMoney } from "../lib/format.js";

// The weekly message is a retrospective: always report the last fully completed
// Monday-to-Sunday period, regardless of which weekday the user selects.
export const getWeekRange = (now = brNow()) => {
  const currentMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const daysSinceMonday = (currentMonday.getDay() + 6) % 7;
  currentMonday.setDate(currentMonday.getDate() - daysSinceMonday);

  const start = new Date(currentMonday);
  start.setDate(start.getDate() - 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);

  return { start: iso(start), end: iso(end) };
};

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

const weekdayLabel = (day) => {
  const labels = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  return labels[Number(day) || 0] || "segunda";
};

// Vercel Hobby invokes this endpoint once daily at 12:00 UTC (09:00 in
// America/Sao_Paulo). Only the selected weekday is configurable on this plan.
export const shouldSendOnConfiguredDay = (setting, now) =>
  Number(setting.weekly_summary_day ?? 1) === now.getDay();

export const buildSummaryMessage = ({ start, end, transactions, categories, allocations = [] }) => {
  const categoryById = new Map((categories || []).map((category) => [category.id, category]));
  const allocatedByTransaction = new Map();
  allocations.forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });

  const expenses = transactions.filter((item) => item.type === "expense");
  const income = transactions.filter((item) => item.type === "income").reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const paidExpenses = expenses.reduce((sum, item) => {
    const amount = Number(item.amount || 0);
    const allocated = allocatedByTransaction.get(item.id) || 0;
    return sum + (item.paid ? amount : Math.min(amount, allocated));
  }, 0);
  const pendingExpenses = expenses.filter((item) => !item.paid).reduce((sum, item) => {
    const amount = Number(item.amount || 0);
    const allocated = allocatedByTransaction.get(item.id) || 0;
    return sum + Math.max(0, amount - allocated);
  }, 0);
  const totalExpenses = expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const result = income - paidExpenses;

  const byCategory = new Map();
  transactions
    .filter((item) => item.type === "expense")
    .forEach((item) => {
      const categoryName = categoryById.get(item.category_id)?.name || "Sem categoria";
      byCategory.set(categoryName, (byCategory.get(categoryName) || 0) + Number(item.amount || 0));
    });

  const topCategories = Array.from(byCategory.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, value]) => `• ${name}: ${formatMoney(value)}`)
    .join("\n");

  const telegramCount = transactions.filter((item) => item.source === "telegram").length;
  const latest = transactions
    .slice(0, 5)
    .map((item) => `• ${item.type === "income" ? "+" : "-"}${formatMoney(item.amount)} — ${item.description || "Lançamento"}`)
    .join("\n");

  return `📊 Resumo semanal\n\nPeríodo: ${formatDate(start)} a ${formatDate(end)}\n\n💰 Receitas: ${formatMoney(income)}\n💸 Despesas pagas: ${formatMoney(paidExpenses)}\n⏳ Despesas pendentes: ${formatMoney(pendingExpenses)}\n🧮 Total de despesas: ${formatMoney(totalExpenses)}\n📌 Resultado: ${formatMoney(result)}\n\n🏷️ Principais categorias\n${topCategories || "• Nenhuma despesa no período"}\n\n🧾 Lançamentos: ${transactions.length}\n🤖 Via Telegram: ${telegramCount}\n\n${latest ? `Últimos lançamentos\n${latest}\n\n` : ""}Boa organização para a próxima semana! ✅`;
};

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!supabase) {
    return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });
  }

  if (!cronSecret) {
    return res.status(500).json({ ok: false, error: "CRON_SECRET is not configured" });
  }
  if (req.headers.authorization !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const now = brNow();
    const force = req.query?.force === "1" || req.query?.force === "true";
    const { start, end } = getWeekRange(now);

    const { data: settings, error: settingsError } = await supabase
      .from("notification_settings")
      .select("user_id, weekly_telegram_summary_enabled, weekly_summary_day, weekly_summary_hour")
      .eq("weekly_telegram_summary_enabled", true);

    if (settingsError) throw settingsError;

    const enabledSettings = (settings || []).filter((setting) => force || shouldSendOnConfiguredDay(setting, now));
    if (enabledSettings.length === 0) {
      return res.status(200).json({
        ok: true,
        sent: 0,
        users_checked: 0,
        message: `No weekly summaries scheduled for this hour. Current BR day/hour: ${weekdayLabel(now.getDay())} ${now.getHours()}h`,
      });
    }

    let sent = 0;
    const failures = [];

    for (const setting of enabledSettings) {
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

      const [{ data: transactions, error: transactionsError }, { data: categories, error: categoriesError }] = await Promise.all([
        supabase
          .from("transactions")
          .select("id, type, amount, description, transaction_date, source, category_id, paid")
          .eq("user_id", setting.user_id)
          .gte("transaction_date", start)
          .lte("transaction_date", end)
          .order("transaction_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase.from("categories").select("id, name").eq("user_id", setting.user_id),
      ]);

      if (transactionsError) {
        failures.push({ user_id: setting.user_id, error: transactionsError.message });
        continue;
      }
      if (categoriesError) {
        failures.push({ user_id: setting.user_id, error: categoriesError.message });
        continue;
      }

      const expenseIds = (transactions || [])
        .filter((transaction) => transaction.type === "expense")
        .map((transaction) => transaction.id);
      const { data: allocations, error: allocationsError } = expenseIds.length > 0
        ? await supabase
            .from("invoice_payment_allocations")
            .select("transaction_id, amount")
            .eq("user_id", setting.user_id)
            .in("transaction_id", expenseIds)
        : { data: [], error: null };

      if (allocationsError) {
        failures.push({ user_id: setting.user_id, error: allocationsError.message });
        continue;
      }

      try {
        await sendTelegramMessage(link.telegram_user_id, buildSummaryMessage({
          start,
          end,
          transactions: transactions || [],
          categories: categories || [],
          allocations: allocations || [],
        }));
        sent += 1;
      } catch (error) {
        failures.push({ user_id: setting.user_id, error: error?.message || "Telegram error" });
      }
    }

    return res.status(200).json({
      ok: true,
      sent,
      users_checked: enabledSettings.length,
      week_start: start,
      week_end: end,
      current_br_day: now.getDay(),
      current_br_hour: now.getHours(),
      forced: force,
      failures,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: error?.message || "Unknown error" });
  }
}
