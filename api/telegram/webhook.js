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
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const parseAmount = (text) => {
  const match = text.match(/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)/i);
  if (!match) return 0;
  return Number(match[1].replace(",", "."));
};

const formatMoney = (value) => `R$ ${Number(value || 0).toFixed(2).replace(".", ",")}`;

const detectType = (text) => {
  const lower = normalize(text);
  if (/\b(recebi|ganhei|caiu|salario|freelance|pix recebido)\b/.test(lower)) return "income";
  if (/\b(gastei|paguei|comprei|debito|boleto|aluguel)\b/.test(lower)) return "expense";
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
  if (/almoco|janta|restaurante|lanche|ifood|comida|pizza/.test(lower)) return "Alimentação";
  if (/uber|99|onibus|metro|gasolina|combustivel|transporte/.test(lower)) return "Transporte";
  if (/aluguel|condominio|luz|agua|internet|energia/.test(lower)) return "Moradia";
  if (/farmacia|remedio|consulta|medico|saude/.test(lower)) return "Saúde";
  if (/netflix|spotify|prime|assinatura|hbo|disney/.test(lower)) return "Assinaturas";
  if (/cinema|jogo|lazer|bar|show/.test(lower)) return "Lazer";
  return "Outros";
};

const cleanDescription = (text) => {
  return text
    .replace(/(?:r\$\s*)?\d+(?:[.,]\d{1,2})?/i, "")
    .replace(/\b(gastei|paguei|comprei|recebi|ganhei|de|no|na|em|com|cartao|cartão|credito|crédito|debito|débito)\b/gi, "")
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

const getAccounts = async (userId) => {
  const { data, error } = await supabase
    .from("accounts")
    .select("id, name")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  if (error) throw error;
  return data || [];
};

const detectAccountFromText = (text, accounts) => {
  const normalizedText = normalize(text);
  if (!accounts.length) return null;

  const bankAliases = {
    nubank: ["nubank", "nu bank", "roxinho", "nu"],
    santander: ["santander"],
    itau: ["itau", "itaú"],
    bradesco: ["bradesco"],
    inter: ["inter", "banco inter"],
    caixa: ["caixa"],
    bb: ["banco do brasil", "bb"],
    c6: ["c6", "c6 bank"],
    picpay: ["picpay", "pic pay"],
    mercadopago: ["mercado pago", "mercadopago"],
    porto: ["porto", "porto seguro"],
    shopee: ["shopee", "shopee pay"],
  };

  const scored = accounts
    .map((account, index) => {
      const normalizedName = normalize(account.name);
      const nameParts = normalizedName.split(" ").filter((part) => part.length >= 3);
      let score = 0;

      if (normalizedName && normalizedText.includes(normalizedName)) score += 100;

      nameParts.forEach((part) => {
        if (normalizedText.includes(part)) score += 20;
      });

      Object.entries(bankAliases).forEach(([bankKey, aliases]) => {
        const accountMatchesBank = normalizedName.includes(bankKey) || aliases.some((alias) => normalizedName.includes(normalize(alias)));
        const textMatchesBank = aliases.some((alias) => normalizedText.includes(normalize(alias)));
        if (accountMatchesBank && textMatchesBank) score += 80;
      });

      if (/\b(cartao|credito|debito)\b/.test(normalizedText) && /\b(cartao|credito|debito)\b/.test(normalizedName)) score += 15;

      return { account, score, index };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index);

  return scored[0]?.score > 0 ? scored[0].account : accounts[0];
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
    await sendTelegramMessage(
      chatId,
      "👋 Oi! Para conectar seu Telegram ao sistema, envie o comando com o código de vínculo.\n\nExemplo:\n/start FIN-ABC123"
    );
    return;
  }

  const { data: link, error } = await supabase
    .from("telegram_links")
    .select("id, user_id, is_active")
    .eq("link_code", code)
    .maybeSingle();

  if (error) throw error;

  if (!link) {
    await sendTelegramMessage(
      chatId,
      "😕 Não encontrei esse código de vínculo.\n\nGere um novo código na tela Assistente Telegram do sistema e me envie novamente, combinado?"
    );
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

  await sendTelegramMessage(
    chatId,
    "✅ Prontinho! Seu Telegram foi conectado ao controle financeiro.\n\nAgora você pode me mandar algo como:\n💸 gastei 45 no mercado no Santander\n💰 recebi 3200 de salário no Nubank"
  );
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
    await sendTelegramMessage(
      chatId,
      "🔐 Ainda não encontrei seu vínculo com o sistema.\n\nAbra a tela Assistente Telegram, gere um código e envie aqui assim:\n/start FIN-ABC123"
    );
    return;
  }

  const amount = parseAmount(text);
  if (!amount || amount <= 0) {
    await sendTelegramMessage(
      chatId,
      "🤔 Não consegui identificar o valor dessa movimentação.\n\nMe envie de um jeito parecido com:\n💸 gastei 45 no mercado no Santander\n💰 recebi 3200 de salário no Nubank"
    );
    return;
  }

  const type = detectType(text);
  const categoryName = detectCategoryName(text, type);
  const accounts = await getAccounts(link.user_id);
  const account = detectAccountFromText(text, accounts);

  if (!account) {
    await sendTelegramMessage(
      chatId,
      "💳 Antes de registrar pelo Telegram, cadastre pelo menos uma conta ou cartão no sistema.\n\nDepois disso eu consigo lançar tudo pra você rapidinho 😊"
    );
    return;
  }

  const category = await getCategory(link.user_id, categoryName, type);

  if (!category) {
    await sendTelegramMessage(
      chatId,
      "🏷️ Não encontrei nenhuma categoria cadastrada ainda.\n\nCrie pelo menos uma categoria no sistema e tente novamente."
    );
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

  const title = type === "income" ? "💰 Receita registrada!" : "💸 Despesa registrada!";
  await sendTelegramMessage(
    chatId,
    `${title}\n\n✅ Prontinho, lancei no sistema.\n\n💵 Valor: ${formatMoney(amount)}\n🏷️ Categoria: ${category.name}\n💳 Conta/cartão: ${account.name}\n📝 Descrição: ${description}`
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
