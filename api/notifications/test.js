import { createClient } from "@supabase/supabase-js";
import { money as formatMoney } from "../lib/format.js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;

const supabase = supabaseUrl && supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

const sendTelegramMessage = async (chatId, text) => {
  if (!telegramBotToken) throw new Error("Missing TELEGRAM_BOT_TOKEN");
  const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.description || "Telegram sendMessage failed");
  }
};

const todayInSaoPaulo = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const dateIso = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0"),
].join("-");
const formatDate = (value) => new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR");

const getWeekRange = () => {
  const now = todayInSaoPaulo();
  const day = now.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  const start = new Date(now);
  start.setDate(now.getDate() + offset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: dateIso(start), end: dateIso(end) };
};

const buildWeeklyTestMessage = ({ start, end, transactions, categories }) => {
  const categoryById = new Map((categories || []).map((category) => [category.id, category]));
  const income = transactions
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const paidExpenses = transactions
    .filter((item) => item.type === "expense" && item.paid)
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const pendingExpenses = transactions
    .filter((item) => item.type === "expense" && !item.paid)
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const byCategory = new Map();
  transactions.filter((item) => item.type === "expense").forEach((item) => {
    const name = categoryById.get(item.category_id)?.name || "Sem categoria";
    byCategory.set(name, (byCategory.get(name) || 0) + Number(item.amount || 0));
  });
  const topCategories = Array.from(byCategory.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, value]) => `• ${name}: ${formatMoney(value)}`)
    .join("\n");

  return `📊 Resumo semanal de teste\n\nPeríodo: ${formatDate(start)} a ${formatDate(end)}\n\n💰 Receitas: ${formatMoney(income)}\n💸 Despesas pagas: ${formatMoney(paidExpenses)}\n⏳ Despesas pendentes: ${formatMoney(pendingExpenses)}\n📌 Resultado após despesas pagas: ${formatMoney(income - paidExpenses)}\n\n🏷️ Principais categorias\n${topCategories || "• Nenhuma despesa no período"}\n\n🧾 Lançamentos: ${transactions.length}\n\nEsta é uma prévia enviada somente para sua conta. ✅`;
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!supabase) return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });

  const authorization = req.headers.authorization || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return res.status(401).json({ ok: false, error: "Sessão não autenticada." });

  const { data: authData, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authData?.user) {
    return res.status(401).json({ ok: false, error: "Sessão inválida ou expirada." });
  }

  const type = req.body?.type;
  if (!["reminders", "weekly-summary"].includes(type)) {
    return res.status(400).json({ ok: false, error: "Tipo de notificação inválido." });
  }

  try {
    const userId = authData.user.id;
    const { data: link, error: linkError } = await supabase
      .from("telegram_links")
      .select("telegram_user_id")
      .eq("user_id", userId)
      .eq("is_active", true)
      .not("telegram_user_id", "is", null)
      .maybeSingle();

    if (linkError) throw linkError;
    if (!link?.telegram_user_id) {
      return res.status(409).json({ ok: false, error: "Conecte seu Telegram antes de testar as notificações." });
    }

    if (type === "reminders") {
      const message = "🔔 Teste de lembrete financeiro\n\nFuncionou! Seu Telegram está pronto para receber avisos de contas e faturas. ✅\n\nQuando houver pendências dentro do prazo configurado, eu vou te avisar por aqui. 💳";
      await sendTelegramMessage(link.telegram_user_id, message);
    } else {
      const { start, end } = getWeekRange();
      const [{ data: transactions, error: transactionsError }, { data: categories, error: categoriesError }] = await Promise.all([
        supabase
          .from("transactions")
          .select("id, type, amount, description, transaction_date, source, category_id, paid")
          .eq("user_id", userId)
          .gte("transaction_date", start)
          .lte("transaction_date", end)
          .order("transaction_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase.from("categories").select("id, name").eq("user_id", userId),
      ]);
      if (transactionsError) throw transactionsError;
      if (categoriesError) throw categoriesError;
      await sendTelegramMessage(link.telegram_user_id, buildWeeklyTestMessage({
        start, end, transactions: transactions || [], categories: categories || [],
      }));
    }

    return res.status(200).json({ ok: true, sent: 1, type });
  } catch (error) {
    console.error("Notification test error:", error);
    return res.status(500).json({ ok: false, error: error?.message || "Não foi possível enviar o teste." });
  }
}
