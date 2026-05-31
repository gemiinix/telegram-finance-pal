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
const formatMonth = (isoDate) => new Date(`${isoDate}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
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

const getDueDateFromInvoiceMonth = (invoiceMonthIso, dueDay) => {
  if (!invoiceMonthIso || !dueDay) return null;
  const date = new Date(`${invoiceMonthIso}T12:00:00`);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  const day = Math.min(Number(dueDay), lastDay);
  return new Date(date.getFullYear(), date.getMonth(), day, 12, 0, 0).toISOString().slice(0, 10);
};

const groupByUser = (items) => {
  const map = new Map();
  items.forEach((item) => {
    const list = map.get(item.user_id) || [];
    list.push(item);
    map.set(item.user_id, list);
  });
  return map;
};

const buildReminderMessage = ({ transactions, invoices, targetDate }) => {
  const transactionTotal = transactions.reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
  const invoiceTotal = invoices.reduce((sum, invoice) => sum + Number(invoice.total || 0), 0);
  const total = transactionTotal + invoiceTotal;
  const transactionLines = transactions.slice(0, 6).map((transaction) => `• ${transaction.description || "Lançamento"} — ${formatMoney(transaction.amount)}`).join("\n");
  const invoiceLines = invoices.slice(0, 6).map((invoice) => `• Fatura ${invoice.account_name} (${formatMonth(invoice.invoice_month)}) — ${formatMoney(invoice.total)}`).join("\n");
  const sections = [];
  if (invoiceLines) sections.push(`💳 Faturas de cartão\n${invoiceLines}`);
  if (transactionLines) sections.push(`🧾 Outros vencimentos\n${transactionLines}`);
  const hiddenCount = Math.max(0, transactions.length - 6) + Math.max(0, invoices.length - 6);
  const extra = hiddenCount > 0 ? `\n\n• +${hiddenCount} outros itens` : "";
  return `🔔 Lembrete financeiro\n\nVocê tem pendência(s) com vencimento em ${formatDate(targetDate)}.\n\n${sections.join("\n\n")}${extra}\n\n💰 Total previsto: ${formatMoney(total)}\n\nQuando pagar, marque como pago no sistema para manter seus saldos atualizados. ✅`;
};

const buildTestReminderMessage = () => `🔔 Teste de lembrete financeiro\n\nFuncionou! Seu Telegram está pronto para receber avisos de contas e faturas. ✅\n\nQuando houver pendências dentro do prazo configurado, eu vou te avisar por aqui. 💳`;

const buildInvoiceItems = (transactions, accounts, targetDates) => {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const groups = new Map();
  transactions.forEach((transaction) => {
    const account = transaction.account_id ? accountById.get(transaction.account_id) : null;
    if (!account || account.type !== "credit") return;
    const invoiceMonth = transaction.invoice_month || `${transaction.transaction_date.slice(0, 7)}-01`;
    const computedDueDate = transaction.due_date || getDueDateFromInvoiceMonth(invoiceMonth, account.payment_due_day);
    if (!computedDueDate || !targetDates.includes(computedDueDate)) return;
    const key = `${transaction.user_id}_${account.id}_${invoiceMonth}_${computedDueDate}`;
    const current = groups.get(key) || { user_id: transaction.user_id, account_id: account.id, account_name: account.name, invoice_month: invoiceMonth, due_date: computedDueDate, total: 0, count: 0 };
    current.total += Number(transaction.amount || 0);
    current.count += 1;
    groups.set(key, current);
  });
  return Array.from(groups.values());
};

export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!supabase) return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });

  const testMode = req.query?.test === "1" || req.query?.test === "true";

  if (cronSecret && !testMode) {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : req.query?.secret;
    if (token !== cronSecret) return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const today = brToday();
    const { data: settings, error: settingsError } = await supabase.from("notification_settings").select("user_id, bill_reminders_enabled, bill_reminder_days_before").eq("bill_reminders_enabled", true);
    if (settingsError) throw settingsError;
    const enabledSettings = settings || [];
    if (enabledSettings.length === 0) return res.status(200).json({ ok: true, sent: 0, users_checked: 0, message: "No enabled reminders" });

    if (testMode) {
      let sent = 0;
      const failures = [];
      for (const setting of enabledSettings) {
        const { data: link, error: linkError } = await supabase.from("telegram_links").select("telegram_user_id").eq("user_id", setting.user_id).eq("is_active", true).not("telegram_user_id", "is", null).limit(1).maybeSingle();
        if (linkError) {
          failures.push({ user_id: setting.user_id, error: linkError.message });
          continue;
        }
        if (!link?.telegram_user_id) continue;
        try {
          await sendTelegramMessage(link.telegram_user_id, buildTestReminderMessage());
          sent += 1;
        } catch (error) {
          failures.push({ user_id: setting.user_id, error: error?.message || "Telegram error" });
        }
      }
      return res.status(200).json({ ok: true, sent, users_checked: enabledSettings.length, test_mode: true, failures });
    }

    const targetDates = [...new Set(enabledSettings.map((setting) => addDays(today, Number(setting.bill_reminder_days_before || 0))))];
    const { data: regularTransactions, error: transactionsError } = await supabase.from("transactions").select("id, user_id, account_id, description, amount, due_date, paid").eq("type", "expense").eq("paid", false).not("due_date", "is", null).in("due_date", targetDates);
    if (transactionsError) throw transactionsError;
    const { data: accounts, error: accountsError } = await supabase.from("accounts").select("id, user_id, name, type, payment_due_day").eq("type", "credit");
    if (accountsError) throw accountsError;
    const { data: creditTransactions, error: creditTransactionsError } = await supabase.from("transactions").select("id, user_id, account_id, description, amount, transaction_date, due_date, invoice_month, paid").eq("type", "expense").eq("paid", false).not("account_id", "is", null);
    if (creditTransactionsError) throw creditTransactionsError;

    const creditAccountIds = new Set((accounts || []).map((account) => account.id));
    const regularWithoutCreditInvoices = (regularTransactions || []).filter((transaction) => !creditAccountIds.has(transaction.account_id));
    const invoiceItems = buildInvoiceItems(creditTransactions || [], accounts || [], targetDates);
    const byUserTransactions = groupByUser(regularWithoutCreditInvoices);
    const byUserInvoices = groupByUser(invoiceItems);
    let sent = 0;
    const failures = [];

    for (const setting of enabledSettings) {
      const targetDate = addDays(today, Number(setting.bill_reminder_days_before || 0));
      const transactions = (byUserTransactions.get(setting.user_id) || []).filter((transaction) => transaction.due_date === targetDate);
      const invoices = (byUserInvoices.get(setting.user_id) || []).filter((invoice) => invoice.due_date === targetDate);
      if (transactions.length === 0 && invoices.length === 0) continue;
      const { data: link, error: linkError } = await supabase.from("telegram_links").select("telegram_user_id").eq("user_id", setting.user_id).eq("is_active", true).not("telegram_user_id", "is", null).limit(1).maybeSingle();
      if (linkError) {
        failures.push({ user_id: setting.user_id, error: linkError.message });
        continue;
      }
      if (!link?.telegram_user_id) continue;
      try {
        await sendTelegramMessage(link.telegram_user_id, buildReminderMessage({ transactions, invoices, targetDate }));
        sent += 1;
      } catch (error) {
        failures.push({ user_id: setting.user_id, error: error?.message || "Telegram error" });
      }
    }

    return res.status(200).json({ ok: true, sent, users_checked: enabledSettings.length, regular_items_found: regularWithoutCreditInvoices.length, invoice_items_found: invoiceItems.length, target_dates: targetDates, failures });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: error?.message || "Unknown error" });
  }
}
