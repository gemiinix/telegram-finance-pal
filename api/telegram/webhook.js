import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const groqKey = process.env.GROQ_API_KEY;
const geminiKey = process.env.GEMINI_API_KEY;
const supabase = supabaseUrl && serviceKey ? createClient(supabaseUrl, serviceKey) : null;

const normalize = (v = "") => String(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s/.-]/g, " ").replace(/\s+/g, " ").trim();
import { money } from "../lib/format.js";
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

// ─── AI: Transcrição de áudio via Groq Whisper ───
const buildMultipart = (fields, fileFieldName, fileBuffer, fileName, fileMimeType) => {
  const boundary = "----FormBoundary" + Math.random().toString(36).slice(2);
  const parts = [];
  for (const [key, value] of Object.entries(fields)) {
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}`);
  }
  const fileHeader = `--${boundary}\r\nContent-Disposition: form-data; name="${fileFieldName}"; filename="${fileName}"\r\nContent-Type: ${fileMimeType}\r\n\r\n`;
  const fileFooter = `\r\n--${boundary}--\r\n`;
  const headerBuf = Buffer.from(fileHeader, "utf-8");
  const fieldsBuf = Buffer.from(parts.join("\r\n") + "\r\n", "utf-8");
  const footerBuf = Buffer.from(fileFooter, "utf-8");
  const body = Buffer.concat([fieldsBuf, headerBuf, Buffer.from(fileBuffer), footerBuf]);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
};

const transcribeAudio = async (fileId, chatId) => {
  if (!groqKey || !botToken) {
    if (chatId) await send(chatId, "⚠️ GROQ_API_KEY não configurada. Configure no Vercel.");
    return null;
  }
  try {
    // 1. Pega URL do arquivo no Telegram
    const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId }),
    });
    const fileData = await fileRes.json();
    if (!fileData.ok || !fileData.result?.file_path) {
      if (chatId) await send(chatId, `❌ Erro ao buscar arquivo no Telegram: ${JSON.stringify(fileData).slice(0, 200)}`);
      return null;
    }
    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;

    // 2. Baixa o arquivo
    const audioRes = await fetch(fileUrl);
    if (!audioRes.ok) {
      if (chatId) await send(chatId, `❌ Erro ao baixar áudio: HTTP ${audioRes.status}`);
      return null;
    }
    const audioBuffer = await audioRes.arrayBuffer();

    // 3. Determina extensão e mime type
    const filePath = fileData.result.file_path;
    const ext = filePath.split(".").pop()?.toLowerCase() || "ogg";
    const mimeMap = { ogg: "audio/ogg", oga: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", webm: "audio/webm" };
    const mimeType = mimeMap[ext] || "audio/ogg";

    // 4. Monta multipart manualmente (compatível com Vercel serverless)
    const { body, contentType } = buildMultipart(
      { model: "whisper-large-v3", language: "pt", response_format: "text" },
      "file", audioBuffer, `audio.${ext}`, mimeType
    );

    // 5. Envia pra Groq Whisper
    const groqRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${groqKey}`,
        "Content-Type": contentType,
      },
      body,
    });
    if (!groqRes.ok) {
      const errText = await groqRes.text();
      console.error("Groq Whisper error:", groqRes.status, errText);
      if (chatId) await send(chatId, `❌ Groq Whisper erro ${groqRes.status}: ${errText.slice(0, 300)}`);
      return null;
    }
    const transcript = await groqRes.text();
    if (!transcript?.trim()) {
      if (chatId) await send(chatId, "😕 O áudio foi transcrito mas veio vazio. Tenta falar mais alto ou mais perto do microfone.");
      return null;
    }
    return transcript.trim();
  } catch (err) {
    console.error("transcribeAudio error:", err);
    if (chatId) await send(chatId, `❌ Erro inesperado: ${String(err?.message || err).slice(0, 200)}`);
    return null;
  }
};

// ─── AI: Extração de dados de imagem (cupom fiscal) via Gemini ───
const extractFromImage = async (fileId) => {
  const apiKey = geminiKey || groqKey;
  if (!apiKey || !botToken) return null;
  try {
    // 1. Pega URL do arquivo
    const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId }),
    });
    const fileData = await fileRes.json();
    if (!fileData.ok || !fileData.result?.file_path) return null;
    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;

    // 2. Baixa a imagem
    const imgRes = await fetch(fileUrl);
    if (!imgRes.ok) return null;
    const imgBuffer = await imgRes.arrayBuffer();
    const base64 = Buffer.from(imgBuffer).toString("base64");
    const filePath = fileData.result.file_path;
    const ext = filePath.split(".").pop()?.toLowerCase() || "jpg";
    const mimeMap = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
    const mimeType = mimeMap[ext] || "image/jpeg";

    const prompt = `Analise esta imagem de um comprovante, cupom fiscal, nota fiscal ou recibo.
Extraia as seguintes informações e retorne APENAS um JSON válido (sem markdown, sem texto extra):
{
  "amount": número (valor total em reais, ex: 45.90),
  "description": "nome do estabelecimento ou descrição curta",
  "date": "DD/MM/YYYY" ou null se não encontrar,
  "items": ["item1", "item2"] ou [] se não identificar,
  "type": "expense" ou "income"
}

Se não conseguir identificar como comprovante financeiro, retorne: {"error": "not_receipt"}`;

    // 3. Tenta Gemini primeiro, fallback pra Groq
    if (geminiKey) {
      const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64 } }
            ]
          }]
        }),
      });
      if (geminiRes.ok) {
        const geminiData = await geminiRes.json();
        const text = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (!parsed.error) return parsed;
        }
      }
    }

    // Fallback: Groq com Llama Vision
    if (groqKey) {
      const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": `Bearer ${groqKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "llama-3.2-90b-vision-preview",
          messages: [{
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } }
            ]
          }],
          temperature: 0.1,
          max_tokens: 500,
        }),
      });
      if (groqRes.ok) {
        const groqData = await groqRes.json();
        const text = groqData.choices?.[0]?.message?.content || "";
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (!parsed.error) return parsed;
        }
      }
    }

    return null;
  } catch (err) {
    console.error("extractFromImage error:", err);
    return null;
  }
};

// ─── AI: Interpretação de linguagem natural via Groq ───
const parseWithAI = async (text, accounts, categories) => {
  if (!groqKey) return null;
  try {
    const accountNames = accounts.map(a => `${a.name} (${a.type})`).join(", ");
    const categoryNames = categories.map(c => c.name).join(", ");
    const today = nowBr();

    const prompt = `Você é um parser de transações financeiras em português brasileiro.
Data de hoje: ${today}

Contas disponíveis: ${accountNames || "nenhuma"}
Categorias disponíveis: ${categoryNames || "nenhuma"}

A mensagem do usuário é:
"${text}"

Extraia as informações e retorne APENAS um JSON válido (sem markdown):
{
  "amount": número ou 0 se não encontrar,
  "description": "descrição curta do gasto/receita",
  "type": "expense" ou "income",
  "account_name": "nome da conta" ou null,
  "category_name": "nome da categoria" ou null,
  "date": "YYYY-MM-DD" ou null,
  "installments": número ou 1,
  "paid": true/false ou null se não mencionado
}

Regras:
- "gastei", "paguei", "comprei" = expense
- "recebi", "ganhei", "caiu" = income  
- "ontem" = dia anterior a hoje
- "semana passada" = 7 dias atrás
- Se mencionar cartão/crédito sem nome específico, account_name = null
- paid: se disser "paguei" com débito/pix = true, se for crédito = false
- Mantenha a descrição limpa e curta (nome do estabelecimento/serviço)`;

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${groqKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        max_tokens: 300,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || "";
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]);
  } catch (err) {
    console.error("parseWithAI error:", err);
    return null;
  }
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

const applyAutomationRules = async (userId, description) => {
  const { data: rules, error } = await supabase
    .from("automation_rules")
    .select("*")
    .eq("user_id", userId)
    .eq("enabled", true)
    .order("priority", { ascending: false });

  if (error || !rules) return {};

  const desc = (description || "").toLowerCase();
  const result = {};
  const applied = new Set();

  for (const rule of rules) {
    if (applied.has(rule.action_type)) continue;

    const value = (rule.condition_value || "").toLowerCase();
    let matched = false;

    switch (rule.condition_type) {
      case "contains": matched = desc.includes(value); break;
      case "starts_with": matched = desc.startsWith(value); break;
      case "equals": matched = desc === value; break;
      case "regex":
        try { matched = new RegExp(rule.condition_value, "i").test(description); } catch {}
        break;
    }

    if (matched) {
      applied.add(rule.action_type);
      if (rule.action_type === "set_category") result.category_id = rule.action_value;
      if (rule.action_type === "set_account") result.account_id = rule.action_value;
    }
  }

  return result;
};

const learnCategory = async (userId, description, categoryId) => {
  const clean = (description || "").trim();
  if (clean.length < 3) return;

  const { data: existing } = await supabase
    .from("automation_rules")
    .select("id")
    .eq("user_id", userId)
    .eq("condition_value", clean)
    .eq("action_type", "set_category")
    .limit(1);

  if (existing && existing.length > 0) return;

  const { data: cat } = await supabase
    .from("categories")
    .select("name")
    .eq("id", categoryId)
    .single();

  await supabase.from("automation_rules").insert({
    user_id: userId,
    name: `Auto: ${clean} → ${cat?.name || 'categoria'}`,
    condition_type: "contains",
    condition_value: clean,
    action_type: "set_category",
    action_value: categoryId,
    priority: 5,
    enabled: true,
  });
};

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
    // Try automation rules before asking
    const autoResult = await applyAutomationRules(userId, payload.description);
    if (autoResult.category_id) {
      const { data: autoCat } = await supabase.from("categories").select("id, name").eq("id", autoResult.category_id).single();
      if (autoCat) {
        payload.category_name = autoCat.name;
        payload.category_auto = true;
      }
    }
    if (!payload.category_name) {
      const categories = await getCategories(userId, payload.type || "expense");
      await saveState(userId, telegramUserId, "category", payload);
      return send(chatId, `🏷️ Qual categoria você quer usar?\n\n${categories.map(c => `• ${c.name}`).join("\n") || "Cadastre uma categoria no sistema primeiro."}\n\nResponda com o nome da categoria.`);
    }
  }
  // Ask paid status for expenses (income is always paid)
  if (payload.type !== "income" && payload.paid === undefined) {
    const suggestion = payload.account_type === "credit" ? "Pendente ⏳ (cartão de crédito)" : "Pago ✅";
    await saveState(userId, telegramUserId, "paid_status", payload);
    return send(chatId, `💰 Esse valor já foi pago ou está pendente?\n\n• Pago ✅\n• Pendente ⏳\n\n(Dica: débito/PIX geralmente é pago, cartão de crédito é pendente)\n\n💡 Sugestão: ${suggestion}`);
  }
  payload.installments ||= 1;
  payload.purchase_date ||= nowBr();
  // Default paid for income
  if (payload.type === "income") payload.paid = true;
  await saveState(userId, telegramUserId, "confirm", payload);
  const paidLabel = payload.paid ? "Pago ✅" : "Pendente ⏳";
  return send(chatId, `✨ Confere pra mim?\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${payload.category_name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n📌 Status: ${paidLabel}\n\nResponda "sim" para salvar ou "cancelar" para descartar.`);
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
    const isPaid = payload.paid === true || (payload.paid === undefined && payload.type === "income");
    return { user_id: userId, account_id: payload.account_id, category_id: category.id, type: payload.type || "expense", amount: n > 1 ? each : total, description: n > 1 ? `${payload.description} (${i + 1}/${n})` : payload.description, transaction_date: txDate, purchase_date: payload.purchase_date, due_date: due, paid: isPaid, paid_at: isPaid ? new Date().toISOString() : null, installment_group_id: group, installment_number: n > 1 ? i + 1 : null, installment_total: n > 1 ? n : null, invoice_month: payload.account_type === "credit" ? inv : null, source: payload.source || "telegram" };
  });
  const r = await supabase.from("transactions").insert(rows);
  if (r.error) throw r.error;
  return { category, created: rows.length, each };
};

const buildPayloadFromText = async (userId, text) => {
  const accounts = await getAccounts(userId);
  const type = detectType(text);
  const categories = await getCategories(userId, type);

  // ─── Tenta IA primeiro (se disponível e texto é complexo) ───
  const isComplex = text.length > 25 || /\b(ontem|semana|passad|anterior|dia \d)/.test(normalize(text));
  if (groqKey && isComplex) {
    const aiResult = await parseWithAI(text, accounts, categories);
    if (aiResult && aiResult.amount > 0) {
      const aiAccount = aiResult.account_name ? findAccount(aiResult.account_name, accounts) : findAccount(text, accounts);
      const aiType = aiResult.type || type;

      // Resolve categoria
      let catName = null;
      let catAuto = false;
      if (aiResult.category_name) {
        const matched = findCategoryByText(aiResult.category_name, categories);
        if (matched) { catName = matched.name; catAuto = true; }
      }
      // Fallback pra automation rules
      if (!catName && aiResult.description) {
        const autoResult = await applyAutomationRules(userId, aiResult.description);
        if (autoResult.category_id) {
          const { data: autoCat } = await supabase.from("categories").select("id, name").eq("id", autoResult.category_id).single();
          if (autoCat) { catName = autoCat.name; catAuto = true; }
        }
      }

      return {
        raw_text: text,
        type: aiType,
        amount: Number(aiResult.amount) || 0,
        category_name: catName,
        category_auto: catAuto,
        description: aiResult.description || cleanDescription(text),
        installments: Number(aiResult.installments) || parseInstallments(text),
        purchase_date: aiResult.date || parseDate(text),
        paid: aiResult.paid ?? undefined,
        source: "telegram",
        account_id: aiAccount?.id,
        account_name: aiAccount?.name,
        account_type: aiAccount?.type,
        statement_closing_day: aiAccount?.statement_closing_day,
        payment_due_day: aiAccount?.payment_due_day,
        ai_parsed: true,
      };
    }
  }

  // ─── Fallback: parser manual (regex) ───
  const account = findAccount(text, accounts);
  const explicitCategory = findExplicitCategory(text, categories);
  const desc = cleanDescription(text);

  let autoCategoryName = null;
  let categoryAuto = false;
  if (!explicitCategory) {
    const autoResult = await applyAutomationRules(userId, desc);
    if (autoResult.category_id) {
      const { data: autoCat } = await supabase.from("categories").select("id, name").eq("id", autoResult.category_id).single();
      if (autoCat) {
        autoCategoryName = autoCat.name;
        categoryAuto = true;
      }
    }
  }

  return {
    raw_text: text,
    type,
    amount: parseAmount(text),
    category_name: explicitCategory?.name || autoCategoryName || null,
    category_auto: explicitCategory ? false : categoryAuto,
    description: desc,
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
  await send(chatId, "✅ Prontinho! Telegram conectado.\n\nPode mandar:\n💸 gastei 45 no Santander\n🧾 comprei 1200 no Santander em 6x no dia 24/02/26\n🎤 Áudio falando o que gastou\n📸 Foto do cupom fiscal ou nota\n\nSe faltar descrição ou categoria, eu pergunto antes de salvar 😊\n\n🧠 Quanto mais você usa, mais esperto eu fico!");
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
    if (category) {
      payload.category_name = category.name;
      payload.category_auto = false;
    } else {
      await saveState(link.user_id, telegramUserId, "category", payload);
      return send(chatId, `😅 Não encontrei essa categoria. Escolha uma dessas:\n\n${categories.map(c => `• ${c.name}`).join("\n")}`);
    }
  }
  if (state.step === "paid_status") {
    if (["pago", "sim", "p", "1"].includes(lower)) payload.paid = true;
    else if (["pendente", "nao", "não", "n", "2"].includes(lower)) payload.paid = false;
    else {
      // Smart default based on account type
      const defaultPaid = ["bank", "pix", "wallet", "cash"].includes(payload.account_type);
      payload.paid = defaultPaid;
    }
  }
  if (state.step === "confirm" && ["sim", "s", "ok", "confirmar", "confirma"].includes(lower)) {
    await clearState(telegramUserId);
    const result = await createRows(link.user_id, payload);
    const paidLabel = payload.paid ? "Pago ✅" : "Pendente ⏳";
    let msg = `✅ Salvei!\n\n💵 Total: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments || 1}x\n📌 Status: ${paidLabel}`;
    // Auto-learn: create rule if category was manually chosen
    if (!payload.category_auto && payload.description && result.category?.id) {
      await learnCategory(link.user_id, payload.description, result.category.id);
      msg += `\n\n🧠 Aprendi! Da próxima vez que você mencionar "${payload.description}", vou categorizar automaticamente como ${result.category.name}.`;
    }
    return send(chatId, msg);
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
  if (!payload.amount || !payload.account_id || isDescriptionMissing(payload.description) || !payload.category_name || (payload.type !== "income" && payload.paid === undefined)) return nextQuestion(chatId, link.data.user_id, telegramUserId, payload);
  const result = await createRows(link.data.user_id, payload);
  await clearState(telegramUserId);
  const paidLabel = payload.paid ? "Pago ✅" : "Pendente ⏳";
  let msg = `✅ Prontinho, lancei no sistema!\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n📌 Status: ${paidLabel}`;
  // Auto-learn: create rule if category was manually chosen
  if (!payload.category_auto && payload.description && result.category?.id) {
    await learnCategory(link.data.user_id, payload.description, result.category.id);
    msg += `\n\n🧠 Aprendi! Da próxima vez que você mencionar "${payload.description}", vou categorizar automaticamente como ${result.category.name}.`;
  }
  await send(chatId, msg);
};

// ─── Handler de áudio ───
const handleVoice = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const voice = message.voice || message.audio;
  if (!voice?.file_id) return;

  const link = await supabase.from("telegram_links").select("user_id, is_active").eq("telegram_user_id", telegramUserId).eq("is_active", true).maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return send(chatId, "🔐 Ainda não conectei seu Telegram. Gere um código na tela Assistente Telegram e envie /start CODIGO.");

  // Verifica duração mínima (Whisper precisa de pelo menos 0.1s)
  if (voice.duration && voice.duration < 1) return send(chatId, "⚠️ Áudio muito curto! Manda um áudio de pelo menos 2 segundos.");

  await send(chatId, "🎤 Transcrevendo seu áudio...");
  const transcript = await transcribeAudio(voice.file_id, chatId);
  if (!transcript) return; // error message already sent inside transcribeAudio

  await send(chatId, `📝 Entendi: "${transcript}"`);

  // Processa o texto transcrito normalmente
  const state = await getState(telegramUserId);
  if (state) {
    // Injeta texto no fluxo guiado
    message.text = transcript;
    return handleGuided(message, link.data, state);
  }
  const payload = await buildPayloadFromText(link.data.user_id, transcript);
  if (!payload.amount || !payload.account_id || isDescriptionMissing(payload.description) || !payload.category_name || (payload.type !== "income" && payload.paid === undefined)) return nextQuestion(chatId, link.data.user_id, telegramUserId, payload);
  const result = await createRows(link.data.user_id, payload);
  await clearState(telegramUserId);
  const paidLabel = payload.paid ? "Pago ✅" : "Pendente ⏳";
  let msg = `✅ Prontinho, lancei no sistema!\n\n${payload.type === "income" ? "💰 Receita" : "💸 Despesa"}: ${money(payload.amount)}\n📝 Descrição: ${payload.description}\n🏷️ Categoria: ${result.category.name}\n💳 Conta/cartão: ${payload.account_name}\n🧾 Parcelas: ${payload.installments}x\n📅 Data: ${new Date(`${payload.purchase_date}T12:00:00`).toLocaleDateString("pt-BR")}\n📌 Status: ${paidLabel}`;
  if (!payload.category_auto && payload.description && result.category?.id) {
    await learnCategory(link.data.user_id, payload.description, result.category.id);
    msg += `\n\n🧠 Aprendi! Da próxima vez que você mencionar "${payload.description}", vou categorizar automaticamente como ${result.category.name}.`;
  }
  await send(chatId, msg);
};

// ─── Handler de foto (cupom fiscal) ───
const handlePhoto = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const photos = message.photo;
  if (!photos || photos.length === 0) return;

  const link = await supabase.from("telegram_links").select("user_id, is_active").eq("telegram_user_id", telegramUserId).eq("is_active", true).maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return send(chatId, "🔐 Ainda não conectei seu Telegram. Gere um código na tela Assistente Telegram e envie /start CODIGO.");

  // Pega a foto de maior resolução (última do array)
  const photo = photos[photos.length - 1];
  await send(chatId, "📸 Analisando a imagem...");
  const extracted = await extractFromImage(photo.file_id);

  if (!extracted) return send(chatId, "😕 Não consegui extrair dados dessa imagem. Tenta tirar uma foto mais nítida do cupom/nota, ou digita os dados manualmente.");

  // Monta payload com dados extraídos
  const accounts = await getAccounts(link.data.user_id);
  const type = extracted.type || "expense";
  const categories = await getCategories(link.data.user_id, type);

  // Tenta resolver categoria
  let catName = null;
  let catAuto = false;
  if (extracted.description) {
    const autoResult = await applyAutomationRules(link.data.user_id, extracted.description);
    if (autoResult.category_id) {
      const { data: autoCat } = await supabase.from("categories").select("id, name").eq("id", autoResult.category_id).single();
      if (autoCat) { catName = autoCat.name; catAuto = true; }
    }
  }

  // Parse date from extracted
  let purchaseDate = nowBr();
  if (extracted.date) {
    const dm = extracted.date.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (dm) {
      let y = Number(dm[3]); if (y < 100) y += 2000;
      const d = new Date(y, Number(dm[2]) - 1, Number(dm[1]), 12, 0, 0);
      if (!Number.isNaN(d.getTime())) purchaseDate = iso(d);
    }
  }

  const itemsText = extracted.items?.length ? `\n🛒 Itens: ${extracted.items.slice(0, 5).join(", ")}` : "";
  await send(chatId, `📋 Encontrei no cupom:\n\n💵 Valor: ${money(extracted.amount || 0)}\n📝 Local: ${extracted.description || "não identificado"}\n📅 Data: ${new Date(`${purchaseDate}T12:00:00`).toLocaleDateString("pt-BR")}${itemsText}\n\nVou lançar isso pra você!`);

  const payload = {
    raw_text: extracted.description || "Compra",
    type,
    amount: Number(extracted.amount) || 0,
    category_name: catName,
    category_auto: catAuto,
    description: extracted.description || "",
    installments: 1,
    purchase_date: purchaseDate,
    source: "telegram_photo",
  };

  return nextQuestion(chatId, link.data.user_id, telegramUserId, payload);
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!supabase) return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });
  if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) return res.status(401).json({ ok: false, error: "Invalid webhook secret" });
  try {
    const message = req.body?.message;
    if (!message) return res.status(200).json({ ok: true, ignored: true });

    // Áudio/voz
    if (message.voice || message.audio) {
      await handleVoice(message);
      return res.status(200).json({ ok: true });
    }

    // Foto (cupom fiscal, nota, comprovante)
    if (message.photo && message.photo.length > 0) {
      await handlePhoto(message);
      return res.status(200).json({ ok: true });
    }

    // Texto
    if (!message.text) return res.status(200).json({ ok: true, ignored: true });
    if (message.text.startsWith("/start")) await handleStart(message);
    else await handleMessage(message);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error(error);
    return res.status(200).json({ ok: false, error: error?.message || "Unknown error" });
  }
}
