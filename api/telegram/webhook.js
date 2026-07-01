import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const supabase = supabaseUrl && serviceKey ? createClient(supabaseUrl, serviceKey) : null;

const normalize = (v = "") => String(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s/.-]/g, " ").replace(/\s+/g, " ").trim();
const money = (v) => `R$ ${Number(v || 0).toFixed(2).replace(".", ",")}`;
const nowBr = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const iso = (d) => d.toISOString().slice(0, 10);
const addMonths = (date, n) => new Date(date.getFullYear(), date.getMonth() + n, 1);
const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);

const send = async (chatId, text) => {
  if (!botToken) return;
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
};

const parseAmount = (text) => {
  const clean = String(text || "").replace(/\b\d{1,2}\s*x\b/gi, "");
  const m = clean.match(/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)/i);
  return m ? Number(m[1].replace(",", ".")) : 0;
};

const parseInstallments = (text) => {
  const m = normalize(text).match(/(?:em\s*)?(\d{1,2})\s*x\b|parcelad[ao]?\s*(?:em\s*)?(\d{1,2})|(?:em\s*)?(\d{1,2})\s*vezes/);
  const n = Number(m?.[1] || m?.[2] || m?.[3] || 1);
  return n > 1 ? Math.min(n, 36) : 1;
};

const parseDate = (text) => {
  const lower = normalize(text);
  if (/\bhoje\b/.test(lower)) return nowBr();
  const m = lower.match(/(?:dia\s*)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?/);
  if (!m) return nowBr();
  let y = m[3] ? Number(m[3]) : new Date().getFullYear();
  if (y < 100) y += 2000;
  const d = new Date(y, Number(m[2]) - 1, Number(m[1]), 12, 0, 0);
  return Number.isNaN(d.getTime()) ? nowBr() : iso(d);
};

const invoiceMonth = (purchaseDate, closingDay, dueDay, i) => {
  const base = new Date(`${purchaseDate}T12:00:00`);
  const closing = Number(closingDay || 0);
  const due = Number(dueDay || 0);
  const closingMonthOffset = closing > 0 && base.getDate() >= closing ? 1 : 0;
  const dueMonthOffset = closing > 0 && due > 0 && due <= closing ? 1 : 0;
  return monthStart(addMonths(base, closingMonthOffset + dueMonthOffset + i));
};

const dueDate = (invoiceMonthIso, dueDay) => {
  if (!dueDay) return null;
  const d = new Date(`${invoiceMonthIso}T12:00:00`);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return iso(new Date(d.getFullYear(), d.getMonth(), Math.min(Number(dueDay), last), 12, 0, 0));
};

const installmentDate = (purchaseDate, i) => iso(addMonths(new Date(`${purchaseDate}T12:00:00`), i));
const detectType = (text) => /\b(recebi|ganhei|caiu|salario|salário|freelance|pix recebido)\b/.test(normalize(text)) ? "income" : "expense";

const cleanDescription = (text) => String(text || "")
  .replace(/(?:r\$\s*)?\d+(?:[.,]\d{1,2})?/i, "")
  .replace(/(?:em\s*)?\d{1,2}\s*x\b/gi, "")
  .replace(/parcelad[ao]?\s*(?:em\s*)?\d{1,2}/gi, "")
  .replace(/(?:em\s*)?\d{1,2}\s*vezes/gi, "")
  .replace(/(?:no\s*)?dia\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?/gi, "")
  .replace(/\bcategoria\s+[a-zà-ÿ0-9\s-]+/gi, "")
  .replace(/\b(gastei|paguei|comprei|compra|recebi|ganhei|de|no|na|em|com|cartao|cartão|credito|crédito|debito|débito|hoje)\b/gi, "")
  .replace(/\s+/g, " ")
  .trim();

const isDescriptionMissing = (value) => {
  const v = normalize(value || "");
  return !v || ["lancamento", "novo lancamento", "nova transacao", "transacao"].includes(v) || v.length < 3;
};

const getAccounts = async (userId) => {
  const r = await supabase.from("accounts").select("id, name, type, statement_closing_day, payment_due_day").eq("user_id", userId).order("created_at", { ascending: true });
  if (r.error) throw r.error;
  return r.data || [];
};

const getCategories = async (userId, type) => {
  const r = await supabase.from("categories").select("id, name, type").eq("user_id", userId).in("type", [type, "both"]).order("name", { ascending: true });
  if (r.error) throw r.error;
  return r.data || [];
};

const findCategoryByText = (text, categories) => {
  const t = normalize(text);
  return categories.find(c => normalize(c.name) === t) || categories.find(c => normalize(c.name).includes(t) || t.includes(normalize(c.name)));
};

const findExplicitCategory = (text, categories) => {
  const normalizedText = normalize(text);
  if (!/\bcategoria\b/.test(normalizedText)) return null;
  const afterCategory = normalizedText.split(/\bcategoria\b/).pop()?.trim() || "";
  return findCategoryByText(afterCategory, categories);
};

const findAccount = (text, accounts) => {
  const t = normalize(text);
  const aliases = { nubank: ["nubank", "nu bank", "nu"], santander: ["santander"], itau: ["itau"], bradesco: ["bradesco"], inter: ["inter"], caixa: ["caixa"], bb: ["banco do brasil", "bb"], c6: ["c6", "c6 bank"], picpay: ["picpay"], mercadopago: ["mercado pago", "mercadopago"], porto: ["porto", "porto seguro"], shopee: ["shopee"] };
  const scored = accounts.map((a, i) => {
    const n = normalize(a.name);
    let s = n && t.includes(n) ? 100 : 0;
    n.split(" ").filter(p => p.length >= 3).forEach(p => { if (t.includes(p)) s += 20; });
    Object.values(aliases).forEach(list => { if (list.some(x => n.includes(normalize(x))) && list.some(x => t.includes(normalize(x)))) s += 80; });
    if (/\b(cartao|cartão|credito|crédito)\b/.test(t) && a.type === "credit") s += 25;
    return { a, s, i };
  }).sort((x, y) => y.s - x.s || x.i - y.i);
  return scored[0]?.s > 0 ? scored[0].a : null;
};

const getCategory = async (userId, name, type) => {
  const exact = await supabase.from("categories").select("id, name").eq("user_id", userId).ilike("name", name).limit(1).maybeSingle();
  if (exact.error) throw exact.error;
  if (exact.data) return exact.data;
  return null;
};

const getState = async (telegramUserId) => {
  const r = await supabase.from("telegram_conversation_states").select("id, user_id, step, payload, expires_at").eq("telegram_user_id", telegramUserId).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (r.error) throw r.error;
  return r.data;
};

const saveState = async (userId, telegramUserId, step, payload) => {
  const r = await supabase.from("telegram_conversation_states").upsert({ user_id: userId, telegram_user_id: telegramUserId, step, payload, updated_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString() }, { onConflict: "telegram_user_id" });
  if (r.error) throw r.error;
};

const clearState = async (telegramUserId) => {
  const r = await supabase.from("telegram_conversation_states").delete().eq("telegram_user_id", telegramUserId);
  if (r.error) throw r.error;
};

const looksLikeNewTransaction = (text) => /\b(gastei|paguei|comprei|compra|recebi|ganhei|caiu)\b/.test(normalize(text));

const nextQuestion = async (chatId, userId, telegramUserId, payload) => {
  const accounts = await getAccounts(userId);
  if (!payload.amount) {
    await saveState(userId, telegramUserId, "amount", payload);
    return send(chatId, "🤔 Qual foi o valor?\n\nPode responder assim:\n45\n120,90\nR$ 300");
  }
  if (!payload.account_id) {
    const account = payload.raw_text ? findAccount(payload.raw_text, accounts) : null;
    if (account) Object.assign(payload, { account_id: account.id, account_name: account.name, account_type: account.type, statement_closing_day: account.statement_closing_day, payment_due_day: account.payment_due_day });
    else {
      await saveState(userId, telegramUserId, "account", payload);
      return send(chatId, `💳 Em qual conta ou cartão foi?\n\n${accounts.map(a => `• ${a.name}`).join("\n") || "Cadastre uma conta no sistema primeiro."}`);
    }
  }
  if (isDescriptionMissing(payload.description)) {
    await saveState(userId, telegramUserId, "description", payload);
    return send(chatId, "📝 Qual descrição você quer usar para esse lançamento?\n\nExemplos:\nUber\nMercado\nAlmoço\nCurso online");
  }
  if (!payload.category_name) {
    const categories = await getCategories(userId, payload.type || "expense");
    await saveState(userId, telegramUserId, "category", payload);
    return send(chatId, `🏷️ Qual categoria você quer usar?\n\n${categories.map(c => `• ${c.name}`).join("\n") || "Cadastre uma categoria no sistema primeiro."}\n\nResponda com o nome da categoria.`);
  }
  payload.installments ||= 1;
  payload.purchase_date ||= nowBr();
  await saveState(userId, telegramUserId, "confirm", payload);
  return send(chatId, `✨ Confere pra mim?\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${payload.category_name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n\nResponda "sim" para salvar ou "cancelar" para descartar.`);
};

const createRows = async (userId, payload) => {
  if (isDescriptionMissing(payload.description)) throw new Error("Descrição obrigatória.");
  if (!payload.category_name) throw new Error("Categoria obrigatória.");
  const category = await getCategory(userId, payload.category_name, payload.type || "expense");
  if (!category) throw new Error("Categoria não encontrada.");
  const n = Number(payload.installments || 1), total = Number(payload.amount || 0), each = Math.round((total / n) * 100) / 100, group = n > 1 ? crypto.randomUUID() : null;
  const rows = Array.from({ length: n }, (_, i) => {
    const inv = payload.account_type === "credit" ? invoiceMonth(payload.purchase_date, payload.statement_closing_day, payload.payment_due_day, i) : monthStart(addMonths(new Date(`${payload.purchase_date}T12:00:00`), i));
    const due = payload.account_type === "credit" ? dueDate(inv, payload.payment_due_day) : null;
    const txDate = due || installmentDate(payload.purchase_date, i);
    return { user_id: userId, account_id: payload.account_id, category_id: category.id, type: payload.type || "expense", amount: n > 1 ? each : total, description: n > 1 ? `${payload.description} (${i + 1}/${n})` : payload.description, transaction_date: txDate, purchase_date: payload.purchase_date, due_date: due, paid: payload.type === "income", paid_at: payload.type === "income" ? new Date().toISOString() : null, installment_group_id: group, installment_number: n > 1 ? i + 1 : null, installment_total: n > 1 ? n : null, invoice_month: payload.account_type === "credit" ? inv : null, source: payload.source || "telegram" };
  });
  const r = await supabase.from("transactions").insert(rows);
  if (r.error) throw r.error;
  return { category, created: rows.length, each };
};

const recalc = async (userId) => {
  if (!userId || !supabase) return;
  // Busca todas as contas do usuário
  const { data: userAccounts, error: accError } = await supabase
    .from("accounts")
    .select("id, type, initial_balance")
    .eq("user_id", userId);
  if (accError || !userAccounts) return;

  for (const account of userAccounts) {
    if (account.type === "credit") {
      // Crédito: saldo = -1 * despesas não pagas
      const { data: unpaid } = await supabase
        .from("transactions")
        .select("amount")
        .eq("account_id", account.id)
        .eq("type", "expense")
        .eq("paid", false);
      const total = (unpaid || []).reduce((s, t) => s + Number(t.amount || 0), 0);
      await supabase
        .from("accounts")
        .update({ current_balance: -1 * total })
        .eq("id", account.id);
    } else {
      // Conta normal: initial_balance + receitas pagas - despesas pagas
      const { data: paidIncome } = await supabase
        .from("transactions")
        .select("amount")
        .eq("account_id", account.id)
        .eq("type", "income")
        .eq("paid", true);
      const { data: paidExpense } = await supabase
        .from("transactions")
        .select("amount")
        .eq("account_id", account.id)
        .eq("type", "expense")
        .eq("paid", true);
      const { data: paidTransferOut } = await supabase
        .from("transactions")
        .select("amount")
        .eq("account_id", account.id)
        .eq("type", "transfer")
        .eq("paid", true);
      const { data: paidTransferIn } = await supabase
        .from("transactions")
        .select("amount")
        .eq("transfer_account_id", account.id)
        .eq("type", "transfer")
        .eq("paid", true);
      const incomeSum = (paidIncome || []).reduce((s, t) => s + Number(t.amount || 0), 0);
      const expenseSum = (paidExpense || []).reduce((s, t) => s + Number(t.amount || 0), 0);
      const transferOutSum = (paidTransferOut || []).reduce((s, t) => s + Number(t.amount || 0), 0);
      const transferInSum = (paidTransferIn || []).reduce((s, t) => s + Number(t.amount || 0), 0);
      const balance = Number(account.initial_balance || 0) + incomeSum - expenseSum - transferOutSum + transferInSum;
      await supabase
        .from("accounts")
        .update({ current_balance: balance })
        .eq("id", account.id);
    }
  }
};

const buildPayloadFromText = async (userId, text) => {
  const accounts = await getAccounts(userId);
  const account = findAccount(text, accounts);
  const type = detectType(text);
  const categories = await getCategories(userId, type);
  const explicitCategory = findExplicitCategory(text, categories);
  return {
    raw_text: text,
    type,
    amount: parseAmount(text),
    category_name: explicitCategory?.name || null,
    description: cleanDescription(text),
    installments: parseInstallments(text),
    purchase_date: parseDate(text),
    source: "telegram",
    account_id: account?.id,
    account_name: account?.name,
    account_type: account?.type,
    statement_closing_day: account?.statement_closing_day,
    payment_due_day: account?.payment_due_day,
  };
};

const handleStart = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const code = (message.text || "").split(" ")[1]?.trim();
  if (!code) return send(chatId, "👋 Oi! Envie /start seguido do código da tela Assistente Telegram.\n\nExemplo:\n/start FIN-ABC123");
  const r = await supabase.from("telegram_links").select("id").eq("link_code", code).maybeSingle();
  if (r.error) throw r.error;
  if (!r.data) return send(chatId, "😕 Não encontrei esse código. Gere um novo código na tela Assistente Telegram e me envie novamente.");
  const up = await supabase.from("telegram_links").update({ telegram_user_id: telegramUserId, telegram_username: message.from.username || null, telegram_first_name: message.from.first_name || null, is_active: true, linked_at: new Date().toISOString() }).eq("id", r.data.id);
  if (up.error) throw up.error;
  await clearState(telegramUserId);
  await send(chatId, "✅ Prontinho! Telegram conectado.\n\nPode mandar:\n💸 gastei 45 no Santander\n🧾 comprei 1200 no Santander em 6x no dia 24/02/26\n\nSe faltar descrição ou categoria, eu pergunto antes de salvar 😊");
};

const handleGuided = async (message, link, state) => {
  const chatId = String(message.chat.id), telegramUserId = String(message.from.id), text = message.text || "", lower = normalize(text);
  let payload = { ...(state.payload || {}) };
  if (["cancelar", "cancela", "nao", "não"].includes(lower)) { await clearState(telegramUserId); return send(chatId, "🗑️ Combinado, descartei esse lançamento."); }
  if (state.step === "confirm" && !["sim", "s", "ok", "confirmar", "confirma"].includes(lower) && looksLikeNewTransaction(text)) { await clearState(telegramUserId); payload = await buildPayloadFromText(link.user_id, text); return nextQuestion(chatId, link.user_id, telegramUserId, payload); }
  if (state.step === "amount") payload.amount = parseAmount(text);
  if (state.step === "description") payload.description = cleanDescription(text) || String(text || "").trim();
  if (state.step === "account") {
    const accounts = await getAccounts(link.user_id);
    const account = findAccount(text, accounts) || accounts.find(a => normalize(a.name).includes(lower));
    if (account) Object.assign(payload, { account_id: account.id, account_name: account.name, account_type: account.type, statement_closing_day: account.statement_closing_day, payment_due_day: account.payment_due_day });
  }
  if (state.step === "category") {
    const categories = await getCategories(link.user_id, payload.type || "expense");
    const category = findCategoryByText(text, categories);
    if (category) payload.category_name = category.name;
    else {
      await saveState(link.user_id, telegramUserId, "category", payload);
      return send(chatId, `😅 Não encontrei essa categoria. Escolha uma dessas:\n\n${categories.map(c => `• ${c.name}`).join("\n")}`);
    }
  }
  if (state.step === "confirm" && ["sim", "s", "ok", "confirmar", "confirma"].includes(lower)) {
    await clearState(telegramUserId);
    const result = await createRows(link.user_id, payload);
    await recalc(link.user_id);
    return send(chatId, `✅ Salvei!\n\n💵 Total: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments || 1}x\n📌 Status: ${payload.type === "income" ? "Pago" : "Pendente"}`);
  }
  await nextQuestion(chatId, link.user_id, telegramUserId, payload);
};

const handleMessage = async (message) => {
  const chatId = String(message.chat.id), telegramUserId = String(message.from.id), text = message.text || "";
  const link = await supabase.from("telegram_links").select("user_id, is_active").eq("telegram_user_id", telegramUserId).eq("is_active", true).maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return send(chatId, "🔐 Ainda não conectei seu Telegram. Gere um código na tela Assistente Telegram e envie /start CODIGO.");
  const state = await getState(telegramUserId);
  if (state) return handleGuided(message, link.data, state);
  const payload = await buildPayloadFromText(link.data.user_id, text);
  if (!payload.amount || !payload.account_id || isDescriptionMissing(payload.description) || !payload.category_name) return nextQuestion(chatId, link.data.user_id, telegramUserId, payload);
  const result = await createRows(link.data.user_id, payload);
  await clearState(telegramUserId);
  await recalc(link.data.user_id);
  await send(chatId, `✅ Prontinho, lancei no sistema!\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n📌 Status: ${payload.type === "income" ? "Pago" : "Pendente"}`);
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!supabase) return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });
  if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) return res.status(401).json({ ok: false, error: "Invalid webhook secret" });
  try {
    const message = req.body?.message;
    if (!message?.text) return res.status(200).json({ ok: true, ignored: true });
    if (message.text.startsWith("/start")) await handleStart(message);
    else await handleMessage(message);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error(error);
    return res.status(200).json({ ok: false, error: error?.message || "Unknown error" });
  }
}
