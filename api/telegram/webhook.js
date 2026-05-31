import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

const supabase = supabaseUrl && supabaseServiceKey
  ? createClient(supabaseUrl, supabaseServiceKey)
  : null;

const normalize = (value = "") =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const parseAmount = (text) => {
  const match = text.match(/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)/i);
  if (!match) return 0;
  return Number(match[1].replace(",", "."));
};

const detectType = (text) => {
  const lower = normalize(text);
  if (/\b(recebi|ganhei|caiu|salario|salário|freelance|pix recebido)\b/.test(lower)) return "income";
  if (/\b(gastei|paguei|comprei|debito|débito|boleto|aluguel)\b/.test(lower)) return "expense";
  return "expense";
};

const detectCategoryName = (text, type) => {
  const lower = normalize(text);
  if (type === "income") {
    if (/freelance|freela/.test(lower)) return "Freelance";
    if (/investimento|dividendo|rendimento/.test(lower)) return "Investimentos";
    return "Salário";
  }

  if (/mercado|supermercado|feira|hortifruti/.test(lower)) return "Mercado";
  if (/almoco|almoço|janta|restaurante|lanche|ifood|comida|pizza/.test(lower)) return "Alimentação";
  if (/uber|99|onibus|ônibus|metro|metrô|gasolina|combustivel|combustível|transporte/.test(lower)) return "Transporte";
  if (/aluguel|condominio|condomínio|luz|agua|água|internet|energia/.test(lower)) return "Moradia";
  if (/farmacia|farmácia|remedio|remédio|consulta|medico|médico|saude|saúde/.test(lower)) return "Saúde";
  if (/netflix|spotify|prime|assinatura|hbo|disney/.test(lower)) return "Assinaturas";
  if (/cinema|jogo|lazer|bar|show/.test(lower)) return "Lazer";
  return "Outros";
};

const cleanDescription = (text) => {
  return text
    .replace(/(?:r\$\s*)?\d+(?:[.,]\d{1,2})?/i, "")
    .replace(/\b(gastei|paguei|comprei|recebi|ganhei|de|no|na|em|com)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim() || text.trim();
};

const sendTelegramMessage = async (chatId, text) => {
  if (!telegramBotToken) return;

  await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
};

const recalculateAccountBalances = async (userId) => {
  const [accountsResult, transactionsResult] = await Promise.all([
    supabase.from("accounts").select("id, initial_balance").eq("user_id", userId),
    supabase
      .from("transactions")
      .select("id, type, amount, account_id")
      .eq("user_id", userId)
      .in("type", ["income", "expense"]),
  ]);

  if (accountsResult.error) throw accountsResult.error;
  if (transactionsResult.error) throw transactionsResult.error;

  await Promise.all((accountsResult.data || []).map((account) => {
    const movementTotal = (transactionsResult.data || [])
      .filter((transaction) => transaction.account_id === account.id)
      .reduce((sum, transaction) => {
        const value = Number(transaction.amount || 0);
        return transaction.type === "income" ? sum + value : sum - value;
      }, 0);

    return supabase
      .from("accounts")
      .update({ current_balance: Number(account.initial_balance || 0) + movementTotal })
      .eq("id", account.id)
      .eq("user_id", userId);
  }));
};

const getDefaultAccount = async (userId) => {
  const { data, error } = await supabase
    .from("accounts")
    .select("id, name")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
};

const getCategory = async (userId, categoryName, type) => {
  const { data, error } = await supabase
    .from("categories")
    .select("id, name")
    .eq("user_id", userId)
    .ilike("name", categoryName)
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (data) return data;

  const { data: fallback, error: fallbackError } = await supabase
    .from("categories")
    .select("id, name")
    .eq("user_id", userId)
    .eq("type", type)
    .limit(1)
    .maybeSingle();

  if (fallbackError) throw fallbackError;
  return fallback;
};

const handleStart = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const text = message.text || "";
  const code = text.split(" ")[1]?.trim();

  if (!code) {
    await sendTelegramMessage(chatId, "Envie /start seguido do código de vínculo mostrado no sistema.");
    return;
  }

  const { data: link, error } = await supabase
    .from("telegram_links")
    .select("id, user_id, is_active")
    .eq("link_code", code)
    .maybeSingle();

  if (error) throw error;

  if (!link) {
    await sendTelegramMessage(chatId, "Código inválido. Gere um novo código na tela Telegram do sistema.");
    return;
  }

  const { error: updateError } = await supabase
    .from("telegram_links")
    .update({
      telegram_user_id: telegramUserId,
      telegram_username: message.from.username || null,
      telegram_first_name: message.from.first_name || null,
      is_active: true,
      linked_at: new Date().toISOString(),
    })
    .eq("id", link.id);

  if (updateError) throw updateError;

  await sendTelegramMessage(chatId, "✅ Telegram conectado ao seu controle financeiro. Agora envie algo como: gastei 45 no mercado");
};

const handleFinancialMessage = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const text = message.text || "";

  const { data: link, error } = await supabase
    .from("telegram_links")
    .select("user_id, is_active")
    .eq("telegram_user_id", telegramUserId)
    .eq("is_active", true)
    .maybeSingle();

  if (error) throw error;

  if (!link) {
    await sendTelegramMessage(chatId, "Você ainda não vinculou este Telegram. Gere um código na tela Telegram do sistema e envie /start CODIGO.");
    return;
  }

  const amount = parseAmount(text);
  if (!amount || amount <= 0) {
    await sendTelegramMessage(chatId, "Não consegui identificar o valor. Tente: gastei 45 no mercado");
    return;
  }

  const type = detectType(text);
  const categoryName = detectCategoryName(text, type);
  const account = await getDefaultAccount(link.user_id);

  if (!account) {
    await sendTelegramMessage(chatId, "Você precisa cadastrar pelo menos uma conta no sistema antes de usar o bot.");
    return;
  }

  const category = await getCategory(link.user_id, categoryName, type);

  if (!category) {
    await sendTelegramMessage(chatId, "Você precisa ter pelo menos uma categoria cadastrada no sistema.");
    return;
  }

  const description = cleanDescription(text);

  const { error: insertError } = await supabase.from("transactions").insert({
    user_id: link.user_id,
    account_id: account.id,
    category_id: category.id,
    type,
    amount,
    description,
    transaction_date: new Date().toISOString().slice(0, 10),
    source: "telegram",
  });

  if (insertError) throw insertError;

  await recalculateAccountBalances(link.user_id);

  await sendTelegramMessage(
    chatId,
    `✅ ${type === "income" ? "Receita" : "Despesa"} registrada: R$ ${amount.toFixed(2).replace(".", ",")} • ${category.name} • ${account.name}`
  );
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (!supabase) {
    return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });
  }

  if (webhookSecret) {
    const secretHeader = req.headers["x-telegram-bot-api-secret-token"];
    if (secretHeader !== webhookSecret) {
      return res.status(401).json({ ok: false, error: "Invalid webhook secret" });
    }
  }

  try {
    const update = req.body;
    const message = update.message;

    if (!message?.text) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    if (message.text.startsWith("/start")) {
      await handleStart(message);
    } else {
      await handleFinancialMessage(message);
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error(error);
    return res.status(200).json({ ok: false, error: error?.message || "Unknown error" });
  }
}
