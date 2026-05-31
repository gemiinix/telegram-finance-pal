import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
const supabase = supabaseUrl && supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : null;

const normalize = (v = "") => String(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s/.-]/g, " ").replace(/\s+/g, " ").trim();
const money = (v) => `R$ ${Number(v || 0).toFixed(2).replace(".", ",")}`;
const today = () => new Date().toISOString().slice(0, 10);
const addMonths = (date, n) => { const d = new Date(date); d.setMonth(d.getMonth() + n); return d; };
const monthStart = (date) => new Date(date.getFullYear(), date.getMonth(), 1).toISOString().slice(0, 10);

const send = async (chatId, text) => {
  if (!telegramBotToken) return;
  await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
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
  if (/\bhoje\b/.test(lower)) return today();
  const m = lower.match(/(?:dia\s*)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?/);
  if (!m) return today();
  let y = m[3] ? Number(m[3]) : new Date().getFullYear();
  if (y < 100) y += 2000;
  const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
  return Number.isNaN(d.getTime()) ? today() : d.toISOString().slice(0, 10);
};

const invoiceMonth = (purchaseDate, closingDay, index) => {
  const base = new Date(`${purchaseDate}T12:00:00`);
  const first = closingDay && base.getDate() > Number(closingDay) ? addMonths(base, 1) : base;
  return monthStart(addMonths(first, index));
};

const dueDate = (invoiceMonthIso, dueDay) => {
  if (!dueDay) return null;
  const d = new Date(`${invoiceMonthIso}T12:00:00`);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth(), Math.min(Number(dueDay), last)).toISOString().slice(0, 10);
};

const detectType = (text) => /\b(recebi|ganhei|caiu|salario|freelance|pix recebido)\b/.test(normalize(text)) ? "income" : "expense";

const detectCategory = (text, type) => {
  const l = normalize(text);
  if (type === "income") {
    if (/salario|salário/.test(l)) return "Salário";
    if (/freela|freelance/.test(l)) return "Freelance";
    if (/investimento|dividendo|rendimento/.test(l)) return "Investimentos";
    return null;
  }
  if (/mercado|supermercado|feira|hortifruti/.test(l)) return "Mercado";
  if (/almoco|almoço|janta|restaurante|lanche|ifood|comida|pizza/.test(l)) return "Alimentação";
  if (/uber|99|onibus|ônibus|metro|metrô|gasolina|combustivel|combustível|transporte/.test(l)) return "Transporte";
  if (/aluguel|condominio|condomínio|luz|agua|água|internet|energia/.test(l)) return "Moradia";
  if (/farmacia|farmácia|remedio|remédio|consulta|medico|médico|saude|saúde/.test(l)) return "Saúde";
  if (/netflix|spotify|prime|assinatura|hbo|disney/.test(l)) return "Assinaturas";
  if (/cinema|jogo|lazer|bar|show/.test(l)) return "Lazer";
  return null;
};

const cleanDescription = (text) => String(text || "")
  .replace(/(?:r\$\s*)?\d+(?:[.,]\d{1,2})?/i, "")
  .replace(/(?:em\s*)?\d{1,2}\s*x\b/gi, "")
  .replace(/parcelad[ao]?\s*(?:em\s*)?\d{1,2}/gi, "")
  .replace(/(?:em\s*)?\d{1,2}\s*vezes/gi, "")
  .replace(/(?:no\s*)?dia\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?/gi, "")
  .replace(/\b(gastei|paguei|comprei|compra|recebi|ganhei|de|no|na|em|com|cartao|cartão|credito|crédito|debito|débito|hoje)\b/gi, "")
  .replace(/\s+/g, " ").trim() || "Lançamento";

const getAccounts = async (userId) => {
  const { data, error } = await supabase.from("accounts").select("id, name, type, statement_closing_day, payment_due_day").eq("user_id", userId).order("created_at", { ascending: true });
  if (error) throw error;
  return data || [];
};

const getCategories = async (userId, type) => {
  const { data, error } = await supabase
    .from("categories")
    .select("id, name, type")
    .eq("user_id", userId)
    .in("type", [type, "both"])
    .order("name", { ascending: true });
  if (error) throw error;
  return data || [];
};

const findCategoryByText = (text, categories) => {
  const t = normalize(text);
  return categories.find(c => normalize(c.name) === t) || categories.find(c => normalize(c.name).includes(t) || t.includes(normalize(c.name)));
};

const findAccount = (text, accounts) => {
  const t = normalize(text);
  const aliases = { nubank: ["nubank", "nu bank", "nu"], santander: ["santander"], itau: ["itau"], bradesco: ["bradesco"], inter: ["inter"], caixa: ["caixa"], bb: ["banco do brasil", "bb"], c6: ["c6", "c6 bank"], picpay: ["picpay"], mercadopago: ["mercado pago", "mercadopago"], porto: ["porto", "porto seguro"], shopee: ["shopee"] };
  const scored = accounts.map((a, i) => {
    const n = normalize(a.name);
    let s = n && t.includes(n) ? 100 : 0;
    n.split(" ").filter(p => p.length >= 3).forEach(p => { if (t.includes(p)) s += 20; });
    Object.values(aliases).forEach(list => {
      const am = list.some(x => n.includes(normalize(x)));
      const tm = list.some(x => t.includes(normalize(x)));
      if (am && tm) s += 80;
    });
    if (/\b(cartao|credito)\b/.test(t) && a.type === "credit") s += 25;
    return { a, s, i };
  }).sort((x, y) => y.s - x.s || x.i - y.i);
  return scored[0]?.s > 0 ? scored[0].a : null;
};

const getCategory = async (userId, name, type) => {
  const exact = await supabase.from("categories").select("id, name").eq("user_id", userId).ilike("name", name).limit(1).maybeSingle();
  if (exact.error) throw exact.error;
  if (exact.data) return exact.data;
  const fallback = await supabase.from("categories").select("id, name").eq("user_id", userId).eq("type", type).limit(1).maybeSingle();
  if (fallback.error) throw fallback.error;
  return fallback.data;
};

const getState = async (telegramUserId) => {
  const { data, error } = await supabase.from("telegram_conversation_states").select("id, user_id, step, payload, expires_at").eq("telegram_user_id", telegramUserId).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw error;
  return data;
};
const saveState = async (userId, telegramUserId, step, payload) => {
  const { error } = await supabase.from("telegram_conversation_states").upsert({ user_id: userId, telegram_user_id: telegramUserId, step, payload, updated_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString() }, { onConflict: "telegram_user_id" });
  if (error) throw error;
};
const clearState = async (telegramUserId) => {
  const { error } = await supabase.from("telegram_conversation_states").delete().eq("telegram_user_id", telegramUserId);
  if (error) throw error;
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
  if (!payload.category_name) {
    const categories = await getCategories(userId, payload.type || "expense");
    await saveState(userId, telegramUserId, "category", payload);
    return send(chatId, `🏷️ Qual categoria você quer usar?\n\n${categories.map(c => `• ${c.name}`).join("\n") || "Cadastre uma categoria no sistema primeiro."}\n\nResponda com o nome da categoria.`);
  }
  payload.installments ||= 1;
  payload.purchase_date ||= today();
  await saveState(userId, telegramUserId, "confirm", payload);
  return send(chatId, `✨ Confere pra mim?\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n🏷️ Categoria: ${payload.category_name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n\nResponda "sim" para salvar ou "cancelar" para descartar.`);
};

const createRows = async (userId, payload) => {
  const category = await getCategory(userId, payload.category_name, payload.type || "expense");
  if (!category) throw new Error("Categoria não encontrada.");
  const n = Number(payload.installments || 1);
  const total = Number(payload.amount || 0);
  const each = Math.round((total / n) * 100) / 100;
  const group = n > 1 ? crypto.randomUUID() : null;
  const rows = Array.from({ length: n }, (_, i) => {
    const inv = payload.account_type === "credit" ? invoiceMonth(payload.purchase_date, payload.statement_closing_day, i) : monthStart(addMonths(new Date(`${payload.purchase_date}T12:00:00`), i));
    return { user_id: userId, account_id: payload.account_id, category_id: category.id, type: payload.type || "expense", amount: n > 1 ? each : total, description: n > 1 ? `${payload.description} (${i + 1}/${n})` : payload.description, transaction_date: inv, purchase_date: payload.purchase_date, due_date: payload.account_type === "credit" ? dueDate(inv, payload.payment_due_day) : null, paid: payload.type === "income", paid_at: payload.type === "income" ? new Date().toISOString() : null, installment_group_id: group, installment_number: n > 1 ? i + 1 : null, installment_total: n > 1 ? n : null, invoice_month: payload.account_type === "credit" ? inv : null, source: payload.source || "telegram" };
  });
  const { error } = await supabase.from("transactions").insert(rows);
  if (error) throw error;
  return { category, created: rows.length, each };
};

const recalc = async (userId) => {
  const accounts = await supabase.from("accounts").select("id, initial_balance").eq("user_id", userId);
  const txs = await supabase.from("transactions").select("type, amount, account_id, paid").eq("user_id", userId).in("type", ["income", "expense"]);
  if (accounts.error) throw accounts.error;
  if (txs.error) throw txs.error;
  await Promise.all((accounts.data || []).map(a => {
    const total = (txs.data || []).filter(t => t.account_id === a.id).reduce((sum, t) => t.type === "income" ? sum + Number(t.amount || 0) : (t.paid ? sum - Number(t.amount || 0) : sum), 0);
    return supabase.from("accounts").update({ current_balance: Number(a.initial_balance || 0) + total }).eq("id", a.id).eq("user_id", userId);
  }));
};

const buildPayloadFromText = async (userId, text) => {
  const accounts = await getAccounts(userId);
  const account = findAccount(text, accounts);
  const type = detectType(text);
  return { raw_text: text, type, amount: parseAmount(text), category_name: detectCategory(text, type), description: cleanDescription(text), installments: parseInstallments(text), purchase_date: parseDate(text), source: "telegram", account_id: account?.id, account_name: account?.name, account_type: account?.type, statement_closing_day: account?.statement_closing_day, payment_due_day: account?.payment_due_day };
};

const handleStart = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const code = (message.text || "").split(" ")[1]?.trim();
  if (!code) return send(chatId, "👋 Oi! Envie /start seguido do código da tela Assistente Telegram.\n\nExemplo:\n/start FIN-ABC123");
  const { data, error } = await supabase.from("telegram_links").select("id").eq("link_code", code).maybeSingle();
  if (error) throw error;
  if (!data) return send(chatId, "😕 Não encontrei esse código. Gere um novo código na tela Assistente Telegram e me envie novamente.");
  const update = await supabase.from("telegram_links").update({ telegram_user_id: telegramUserId, telegram_username: message.from.username || null, telegram_first_name: message.from.first_name || null, is_active: true, linked_at: new Date().toISOString() }).eq("id", data.id);
  if (update.error) throw update.error;
  await clearState(telegramUserId);
  await send(chatId, "✅ Prontinho! Telegram conectado.\n\nPode mandar:\n💸 gastei 45 no mercado no Santander\n🧾 comprei 1200 no Santander em 6x no dia 24/02/26\n\nSe faltar algo, eu pergunto 😊");
};

const handleGuided = async (message, link, state) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const text = message.text || "";
  const lower = normalize(text);
  let payload = { ...(state.payload || {}) };

  if (["cancelar", "cancela", "nao", "não"].includes(lower)) { await clearState(telegramUserId); return send(chatId, "🗑️ Combinado, descartei esse lançamento."); }

  if (state.step === "confirm" && !["sim", "s", "ok", "confirmar", "confirma"].includes(lower) && looksLikeNewTransaction(text)) {
    await clearState(telegramUserId);
    payload = await buildPayloadFromText(link.user_id, text);
    return nextQuestion(chatId, link.user_id, telegramUserId, payload);
  }

  if (state.step === "amount") payload.amount = parseAmount(text);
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
    return send(chatId, `✅ Salvei!\n\n💵 Total: ${money(payload.amount)}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments || 1}x\n📌 Status: ${payload.type === "income" ? "Pago" : "Pendente"}`);
  }
  await nextQuestion(chatId, link.user_id, telegramUserId, payload);
};

const handleMessage = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const text = message.text || "";
  const link = await supabase.from("telegram_links").select("user_id, is_active").eq("telegram_user_id", telegramUserId).eq("is_active", true).maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return send(chatId, "🔐 Ainda não conectei seu Telegram. Gere um código na tela Assistente Telegram e envie /start CODIGO.");
  const state = await getState(telegramUserId);
  if (state) return handleGuided(message, link.data, state);
  const payload = await buildPayloadFromText(link.data.user_id, text);
  if (!payload.amount || !payload.account_id || !payload.category_name) return nextQuestion(chatId, link.data.user_id, telegramUserId, payload);
  const result = await createRows(link.data.user_id, payload);
  await clearState(telegramUserId);
  await recalc(link.data.user_id);
  await send(chatId, `✅ Prontinho, lancei no sistema!\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n📌 Status: ${payload.type === "income" ? "Pago" : "Pendente"}`);
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!supabase) return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });
  if (webhookSecret && req.headers["x-telegram-bot-api-secret-token"] !== webhookSecret) return res.status(401).json({ ok: false, error: "Invalid webhook secret" });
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
