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
      return null;
    }
    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;

    // 2. Baixa o arquivo
    const audioRes = await fetch(fileUrl);
    if (!audioRes.ok) {
      return null;
    }
    const audioArrayBuf = await audioRes.arrayBuffer();
    const audioUint8 = new Uint8Array(audioArrayBuf);

    // 3. Determina extensão e mime type
    // Groq aceita: flac mp3 mp4 mpeg mpga m4a ogg opus wav webm
    // Telegram manda .oga → precisa mapear pra .ogg
    const filePath = fileData.result.file_path;
    const rawExt = filePath.split(".").pop()?.toLowerCase() || "ogg";
    const extMap = { oga: "ogg", opus: "ogg" };
    const ext = extMap[rawExt] || rawExt;
    const mimeMap = { ogg: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav", webm: "audio/webm", flac: "audio/flac", mpeg: "audio/mpeg", mpga: "audio/mpeg" };
    const mimeType = mimeMap[ext] || "audio/ogg";

    // 4. Usa File + FormData nativos do Node 20+ / Vercel
    const file = new File([audioUint8], `audio.${ext}`, { type: mimeType });
    const formData = new FormData();
    formData.append("file", file);
    formData.append("model", "whisper-large-v3");
    formData.append("language", "pt");
    formData.append("response_format", "json");

    // 5. Envia pra Groq Whisper
    const groqRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${groqKey}` },
      body: formData,
    });
    if (!groqRes.ok) {
      const errText = await groqRes.text();
      console.error("Groq Whisper error:", groqRes.status, errText);
      if (chatId) await send(chatId, "😕 Não consegui transcrever o áudio. Tenta de novo ou digita.");
      return null;
    }
    const result = await groqRes.json();
    const transcript = result?.text?.trim();
    if (!transcript) {
      if (chatId) await send(chatId, "😕 O áudio foi processado mas não entendi nada. Tenta falar mais perto do microfone.");
      return null;
    }
    return transcript;
  } catch (err) {
    console.error("transcribeAudio error:", err);
    if (chatId) await send(chatId, "😕 Erro ao processar áudio. Tenta de novo ou digita o que queria.");
    return null;
  }
};

// ─── AI: Download de arquivo do Telegram (retorna {buffer, filePath, ext}) ───
const downloadTelegramFile = async (fileId) => {
  const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_id: fileId }),
  });
  const fileData = await fileRes.json();
  if (!fileData.ok || !fileData.result?.file_path) return null;
  const filePath = fileData.result.file_path;
  const fileUrl = `https://api.telegram.org/file/bot${botToken}/${filePath}`;
  const dlRes = await fetch(fileUrl);
  if (!dlRes.ok) return null;
  const buffer = await dlRes.arrayBuffer();
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  return { buffer, filePath, ext };
};

// ─── AI: Extração de fatura de cartão de crédito (múltiplas transações) ───
const extractInvoiceFromFile = async (fileId, isDocument, chatId) => {
  const apiKey = geminiKey || groqKey;
  if (!apiKey || !botToken) return null;
  try {
    const dl = await downloadTelegramFile(fileId);
    if (!dl) return null;
    const base64 = Buffer.from(dl.buffer).toString("base64");
    const fileSizeKB = Math.round(dl.buffer.byteLength / 1024);

    // Determina mime type
    const imgExts = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
    const isPdf = dl.ext === "pdf";
    const mimeType = isPdf ? "application/pdf" : (imgExts[dl.ext] || "image/jpeg");

    const prompt = `Analise este documento de fatura de cartão de crédito. Ele pode ter múltiplas páginas.
Extraia TODAS as transações/compras listadas em TODAS as páginas.

Retorne APENAS um JSON válido (sem markdown, sem código, sem texto extra):
{
  "card_name": "nome do cartão/banco (ex: Nubank, Inter, Santander)",
  "invoice_month": "MM/YYYY da fatura",
  "due_date": "DD/MM/YYYY vencimento" ou null,
  "closing_date": "DD/MM/YYYY fechamento" ou null,
  "closing_day": número (dia do fechamento, ex: 15) ou null,
  "due_day": número (dia do vencimento, ex: 25) ou null,
  "total": número (valor total da fatura),
  "minimum_payment": número (pagamento mínimo) ou null,
  "best_purchase_date": "DD/MM/YYYY" ou null,
  "transactions": [
    {
      "date": "DD/MM/YYYY",
      "description": "descrição da compra",
      "amount": número (valor positivo em reais),
      "installment": "2/5" ou null
    }
  ]
}

Regras:
- Inclua TODAS as transações de TODAS as páginas, mesmo as pequenas
- Valores sempre positivos
- closing_day e due_day devem ser apenas o número do dia
- Ignore IOF, juros, encargos, multas (só compras reais)
- Se não for fatura de cartão, retorne: {"error": "not_invoice"}
- IMPORTANTE: Retorne APENAS o JSON, sem markdown \`\`\` ou texto antes/depois`;

    // Gemini (suporta PDF nativo, múltiplas páginas)
    if (geminiKey) {
      // Para PDFs grandes (>4MB), usa File API do Gemini
      let fileUri = null;
      if (isPdf && dl.buffer.byteLength > 4 * 1024 * 1024) {
        try {
          // 1. Upload via File API
          const uploadRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${geminiKey}`, {
            method: "POST",
            headers: {
              "Content-Type": mimeType,
              "X-Goog-Upload-Protocol": "raw",
            },
            body: Buffer.from(dl.buffer),
          });
          if (uploadRes.ok) {
            const uploadData = await uploadRes.json();
            fileUri = uploadData.file?.uri;
          }
        } catch (e) {
          console.error("Gemini File API upload error:", e);
        }
      }

      // Monta request: File API ou inline_data
      const filePart = fileUri
        ? { file_data: { mime_type: mimeType, file_uri: fileUri } }
        : { inline_data: { mime_type: mimeType, data: base64 } };

      const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              filePart
            ]
          }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
          },
        }),
      });
      if (geminiRes.ok) {
        const data = await geminiRes.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const blockReason = data.candidates?.[0]?.finishReason;

        // Tenta parse direto (responseMimeType=json), fallback pra regex
        let parsed = null;
        try {
          parsed = JSON.parse(text);
        } catch {
          const jsonMatch = text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try { parsed = JSON.parse(jsonMatch[0]); } catch (e2) {
              console.error("Gemini JSON parse error:", e2.message);
            }
          }
        }

        if (parsed) {
          if (!parsed.error && parsed.transactions?.length) return parsed;
        }

        if (blockReason && blockReason !== "STOP") {
          console.error("Gemini blocked:", blockReason);
          if (chatId) await send(chatId, `⚠️ Gemini bloqueou (${blockReason}). Tentando via Groq...`);
        }
      } else {
        const errText = await geminiRes.text();
        console.error("Gemini invoice error:", geminiRes.status, errText.slice(0, 300));
        if (geminiRes.status === 429) {
          if (chatId) await send(chatId, "⚠️ Gemini: quota excedida. Aguarde 1 minuto e tente novamente, ou mande screenshots das páginas da fatura (com legenda \"fatura\") que uso o Groq.");
        } else {
          if (chatId) await send(chatId, `⚠️ Gemini erro ${geminiRes.status}: ${errText.slice(0, 200)}`);
        }
      }
    }

    // Fallback: Groq Llama Vision (só imagens, não PDF)
    if (groqKey && !isPdf) {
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
          max_tokens: 4000,
        }),
      });
      if (groqRes.ok) {
        const data = await groqRes.json();
        const text = data.choices?.[0]?.message?.content || "";
        try {
          const parsed = JSON.parse(text);
          if (!parsed.error && parsed.transactions?.length) return parsed;
        } catch {
          const jsonMatch = text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try {
              const parsed = JSON.parse(jsonMatch[0]);
              if (!parsed.error && parsed.transactions?.length) return parsed;
            } catch {}
          }
        }
      }
    }

    return null;
  } catch (err) {
    console.error("extractInvoiceFromFile error:", err);
    return null;
  }
};

// ─── AI: Detecta se imagem/documento é fatura (múltiplas transações) ou cupom (única) ───
const looksLikeInvoice = (caption) => {
  if (!caption) return false;
  const t = normalize(caption);
  return /\b(fatura|invoice|extrato|cart(ao|ão)\s*(de\s*)?cred|cartao|demonstrativo)\b/.test(t);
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
- "recebi", "ganhei", "caiu", "entrou", "depositaram", "transferiram", "vendi", "vendeu", "faturei" = income
- "reembolso", "estorno" = income
- "salário", "freelance", "comissão", "bônus", "rendimento", "dividendo", "mesada", "pro labore", "aluguel recebido" = income
- Quando a descrição sugere recebimento de dinheiro (ex: "pix do João", "freelance site"), marcar como income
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
const detectType = (text) => /\b(recebi|ganhei|caiu|entrou|depositaram|depositou|deposito|depósito|rendimento|reembolso|estorno|venda|vendi|vendeu|comissao|comissão|bonus|bônus|dividendo|faturei|faturamento|salario|salário|freelance|pix recebido|pix entrou|pagamento recebido|honorario|honorários|pro\s*labore|mesada|aluguel recebido)\b/.test(normalize(text)) ? "income" : "expense";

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
  .replace(/\b(gastei|paguei|comprei|compra|recebi|ganhei|entrou|depositaram|depositou|vendi|vendeu|faturei|de|no|na|em|com|cartao|cartão|credito|crédito|debito|débito|hoje)\b/gi, "")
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

const looksLikeNewTransaction = (text) => /\b(gastei|paguei|comprei|compra|recebi|ganhei|caiu|entrou|depositaram|vendi|vendeu|faturei|reembolso|estorno)\b/.test(normalize(text));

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
    // transaction_date = data da compra/parcela (aparece no mês certo)
    // due_date = vencimento da fatura (pra controle de pagamento)
    const txDate = installmentDate(payload.purchase_date, i);
    const isPaid = payload.paid === true || (payload.paid === undefined && payload.type === "income");
    return { user_id: userId, account_id: payload.account_id, category_id: category.id, type: payload.type || "expense", amount: n > 1 ? each : total, description: n > 1 ? `${payload.description} (${i + 1}/${n})` : payload.description, transaction_date: txDate, purchase_date: payload.purchase_date, due_date: due, paid: isPaid, paid_at: isPaid ? new Date().toISOString() : null, installment_group_id: group, installment_number: n > 1 ? i + 1 : null, installment_total: n > 1 ? n : null, invoice_month: payload.account_type === "credit" ? inv : null, source: payload.source || "telegram" };
  });
  const r = await supabase.from("transactions").insert(rows).select("id");
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error(`Insert retornou 0 linhas (esperado ${rows.length})`);
  return { category, created: r.data.length, each };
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
  await send(chatId, "✅ Prontinho! Telegram conectado.\n\nPode mandar:\n💸 gastei 45 no Santander\n🧾 comprei 1200 no Santander em 6x no dia 24/02/26\n🎤 Áudio falando o que gastou\n📸 Foto do cupom fiscal ou nota\n📄 PDF da fatura do cartão (importa tudo de uma vez!)\n\nSe faltar descrição ou categoria, eu pergunto antes de salvar 😊\n\n🧠 Quanto mais você usa, mais esperto eu fico!");
};

const handleGuided = async (message, link, state) => {
  const chatId = String(message.chat.id), telegramUserId = String(message.from.id), text = message.text || "", lower = normalize(text);
  let payload = { ...(state.payload || {}) };
  if (["cancelar", "cancela", "nao", "não"].includes(lower)) { await clearState(telegramUserId); return send(chatId, "🗑️ Combinado, descartei."); }

  // ─── Steps de fatura de cartão ───
  // Step: auto-create card from invoice
  if (state.step === "invoice_create_card") {
    // User said "nao" → fall back to choosing existing account
    if (["nao", "não", "n"].includes(lower)) {
      const accounts = await getAccounts(link.user_id);
      await saveState(link.user_id, telegramUserId, "invoice_account", payload);
      return send(chatId, `💳 Em qual cartão/conta lançar?\n\n${accounts.map(a => `• ${a.name}`).join("\n")}`);
    }
    // User said "sim" → use detected closing/due days from invoice
    let closingDay = payload.closing_day;
    let paymentDueDay = payload.due_day;
    if (["sim", "s", "ok"].includes(lower) && closingDay && paymentDueDay) {
      // use detected values
    } else {
      // Parse "15 25" or "15" format
      const nums = text.match(/(\d{1,2})/g);
      if (!nums || nums.length === 0) {
        await saveState(link.user_id, telegramUserId, "invoice_create_card", payload);
        return send(chatId, `😅 Não entendi. Responda com os dias, ex: "15 25" (fechamento e vencimento), ou "nao" para escolher conta existente.`);
      }
      closingDay = Number(nums[0]);
      paymentDueDay = nums.length >= 2 ? Number(nums[1]) : closingDay;
    }
    // Create the account
    const cardName = payload.card_name || "Cartão";
    const { data: newAccount, error: createErr } = await supabase.from("accounts").insert({
      user_id: link.user_id,
      name: cardName,
      type: "credit",
      statement_closing_day: closingDay,
      payment_due_day: paymentDueDay,
      initial_balance: 0,
    }).select("id, name, type, statement_closing_day, payment_due_day").single();
    if (createErr) throw createErr;
    await send(chatId, `✅ Criei cartão ${cardName} (fecha dia ${closingDay}, vence dia ${paymentDueDay})`);
    // Continue to invoice_confirm with the new account
    payload.account_id = newAccount.id;
    payload.account_name = newAccount.name;
    payload.account_type = newAccount.type;
    payload.statement_closing_day = newAccount.statement_closing_day;
    payload.payment_due_day = newAccount.payment_due_day;
    await saveState(link.user_id, telegramUserId, "invoice_confirm", payload);
    const totalNew = (payload.transactions || []).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    return send(chatId, `📄 Fatura ${payload.card_name || ""} | ${payload.transactions?.length || 0} transações (${money(totalNew)}) | Lançar?\n\nResponda "sim" para lançar tudo ou "cancelar" para descartar.`);
  }
  if (state.step === "invoice_account") {
    const accounts = await getAccounts(link.user_id);
    const account = findAccount(text, accounts) || accounts.find(a => normalize(a.name).includes(lower));
    if (!account) {
      await saveState(link.user_id, telegramUserId, "invoice_account", payload);
      return send(chatId, `😅 Não encontrei essa conta. Escolha uma:\n\n${accounts.map(a => `• ${a.name}`).join("\n")}`);
    }
    payload.account_id = account.id;
    payload.account_name = account.name;
    payload.account_type = account.type;
    payload.statement_closing_day = account.statement_closing_day;
    payload.payment_due_day = account.payment_due_day;
    await saveState(link.user_id, telegramUserId, "invoice_confirm", payload);
    const totalNew = (payload.transactions || []).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    return send(chatId, `💳 Cartão: ${account.name}\n✨ ${payload.transactions?.length || 0} transações (${money(totalNew)})\n\nResponda \"sim\" para lançar tudo ou \"cancelar\" para descartar.`);
  }
  if (state.step === "invoice_confirm" && ["sim", "s", "ok", "confirmar", "confirma"].includes(lower)) {
    await clearState(telegramUserId);
    const result = await createInvoiceRows(link.user_id, payload);
    const baseTxCount = (payload.transactions || []).length;
    const installmentExtra = result.totalRows - baseTxCount;
    let confirmMsg = `✅ Pronto! Lancei ${result.totalRows} transações da fatura ${payload.card_name || ""} no cartão ${payload.account_name || ""}.`;
    if (installmentExtra > 0) {
      confirmMsg += `\n📦 (${baseTxCount} da fatura + ${installmentExtra} parcelas futuras)`;
    }
    confirmMsg += `\n\n📊 Todas como despesa pendente, categorizadas automaticamente pelas regras de automação. Confira no sistema!`;
    return send(chatId, confirmMsg);
  }
  if (state.step === "invoice_confirm" && !["sim", "s", "ok", "confirmar", "confirma"].includes(lower)) {
    await clearState(telegramUserId); return send(chatId, "🗑️ Combinado, descartei a fatura.");
  }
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

// ─── Handler de fatura (múltiplas transações) ───
const handleInvoice = async (chatId, userId, telegramUserId, fileId, isDocument) => {
  await send(chatId, "📄 Analisando fatura... isso pode levar alguns segundos.");
  const invoice = await extractInvoiceFromFile(fileId, isDocument, chatId);

  if (!invoice || !invoice.transactions?.length) {
    return send(chatId, "😕 Não consegui identificar transações nesse documento. Dicas:\n\n• Mande o PDF original da fatura (não screenshot)\n• Se for muito grande, tente mandar como arquivo (não comprimir)\n• PDFs com senha não funcionam\n\nOu mande uma foto/screenshot de cada página com a legenda \"fatura\".");
  }

  const accounts = await getAccounts(userId);
  const categories = await getCategories(userId, "expense");

  // Tenta encontrar a conta/cartão pela fatura
  let account = invoice.card_name ? findAccount(invoice.card_name, accounts) : null;

  // Se a conta existe mas não tem closing/due day, atualiza com dados da fatura
  if (account && invoice.closing_day && (!account.statement_closing_day || !account.payment_due_day)) {
    await supabase.from("accounts").update({
      statement_closing_day: invoice.closing_day,
      payment_due_day: invoice.due_day || invoice.closing_day,
    }).eq("id", account.id);
    account.statement_closing_day = invoice.closing_day;
    account.payment_due_day = invoice.due_day || invoice.closing_day;
    await send(chatId, `📋 Atualizei o cartão ${account.name}: fecha dia ${invoice.closing_day}, vence dia ${invoice.due_day || invoice.closing_day}.`);
  }

  // Parse invoice month
  let invoiceMonthStr = null;
  if (invoice.invoice_month) {
    const mm = invoice.invoice_month.match(/(\d{1,2})\/(\d{4})/);
    if (mm) invoiceMonthStr = `${mm[2]}-${mm[1].padStart(2, "0")}-01`;
  }

  // Busca transações existentes do usuário pra detectar duplicatas
  // Also look ahead for installment transactions that span future months
  let existingTxs = [];
  if (invoiceMonthStr && account) {
    const lookAheadEnd = iso(addMonths(new Date(`${invoiceMonthStr}T12:00:00`), 36));
    const { data } = await supabase.from("transactions")
      .select("description, amount, transaction_date, installment_number, installment_total, installment_group_id")
      .eq("user_id", userId)
      .eq("account_id", account.id)
      .gte("transaction_date", invoiceMonthStr)
      .lte("transaction_date", lookAheadEnd);
    existingTxs = data || [];
  }

  // Compara e filtra duplicatas (including installment-aware matching)
  const isDuplicate = (tx) => existingTxs.some(e => {
    const amtMatch = Math.abs(Number(e.amount) - tx.amount) < 0.02;
    const descMatch = normalize(e.description).includes(normalize(tx.description).slice(0, 10)) ||
                      normalize(tx.description).includes(normalize(e.description).slice(0, 10));
    // Check installment match: if the invoice tx has installment info like "3/5"
    // and an existing tx already has that installment_number/total, it's a dup
    if (tx.installment && e.installment_number && e.installment_total) {
      const instMatch = tx.installment.match(/(\d+)\s*\/\s*(\d+)/);
      if (instMatch) {
        const txInstNum = Number(instMatch[1]);
        const txInstTotal = Number(instMatch[2]);
        if (e.installment_number === txInstNum && e.installment_total === txInstTotal && amtMatch) {
          const baseDesc = normalize(tx.description).replace(/\s*\d+\/\d+\s*/g, "").trim();
          const existDesc = normalize(e.description).replace(/\s*\(\d+\/\d+\)\s*/g, "").trim();
          if (existDesc.includes(baseDesc.slice(0, 8)) || baseDesc.includes(existDesc.slice(0, 8))) return true;
        }
      }
    }
    return amtMatch && descMatch;
  });

  const newTxs = invoice.transactions.filter(tx => !isDuplicate(tx));
  const dupCount = invoice.transactions.length - newTxs.length;

  // Monta resumo com metadados completos
  const totalNew = newTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  let summary = `📄 Fatura ${invoice.card_name || "Cartão"}${invoice.invoice_month ? " — " + invoice.invoice_month : ""}\n`;
  summary += `💰 Total: ${money(invoice.total || totalNew)}\n`;
  if (invoice.due_date) summary += `📅 Vencimento: ${invoice.due_date}\n`;
  if (invoice.closing_date) summary += `📅 Fechamento: ${invoice.closing_date}\n`;
  if (invoice.minimum_payment) summary += `💳 Pagamento mínimo: ${money(invoice.minimum_payment)}\n`;
  summary += `📊 ${invoice.transactions.length} transações encontradas\n`;
  if (dupCount > 0) summary += `♻️ ${dupCount} já existem no sistema (ignoradas)\n`;
  summary += `✨ ${newTxs.length} novas para lançar\n\n`;

  if (newTxs.length === 0) {
    return send(chatId, summary + "✅ Todas as transações dessa fatura já estão no sistema!");
  }

  // Mostra as primeiras 10
  const preview = newTxs.slice(0, 10).map((t, i) =>
    `${i + 1}. ${t.date || ""} — ${t.description} — ${money(t.amount)}${t.installment ? " (" + t.installment + ")" : ""}`
  ).join("\n");
  if (newTxs.length > 10) summary += preview + `\n... e mais ${newTxs.length - 10} transações\n`;
  else summary += preview + "\n";

  // Salva no state pra confirmação
  await saveState(userId, telegramUserId, "invoice_confirm", {
    transactions: newTxs,
    account_id: account?.id,
    account_name: account?.name,
    account_type: account?.type,
    statement_closing_day: account?.statement_closing_day,
    payment_due_day: account?.payment_due_day,
    invoice_month: invoiceMonthStr,
    card_name: invoice.card_name,
    closing_day: invoice.closing_day,
    due_day: invoice.due_day,
  });

  if (!account) {
    summary += `\n💳 Não encontrei o cartão "${invoice.card_name || ""}" nas suas contas.\n`;
    await send(chatId, summary);
    // Offer to create the card automatically
    await saveState(userId, telegramUserId, "invoice_create_card", {
      transactions: newTxs,
      invoice_month: invoiceMonthStr,
      card_name: invoice.card_name,
      closing_day: invoice.closing_day,
      due_day: invoice.due_day,
    });
    let createMsg = `💳 Não encontrei o cartão "${invoice.card_name || ""}" nas suas contas.\n\n`;
    createMsg += `Quer que eu crie? Me diz:\n`;
    createMsg += `• Dia de fechamento da fatura (ex: 15)\n`;
    createMsg += `• Dia de vencimento (ex: 25)\n\n`;
    if (invoice.closing_day && invoice.due_day) {
      createMsg += `💡 Detectei na fatura: fecha dia ${invoice.closing_day}, vence dia ${invoice.due_day}. Responda "sim" para usar esses dados.\n\n`;
    }
    createMsg += `Ou responda o número do dia de fechamento e vencimento separados por espaço (ex: "15 25")\n`;
    createMsg += `Ou responda "nao" para escolher uma conta existente.`;
    return send(chatId, createMsg);
  }

  summary += `\n💳 Cartão: ${account.name}`;
  summary += `\n\nResponda "sim" para lançar tudo ou "cancelar" para descartar.`;
  return send(chatId, summary);
};

// ─── Criar transações em lote da fatura ───
const createInvoiceRows = async (userId, payload) => {
  const txs = payload.transactions || [];
  if (!txs.length || !payload.account_id) throw new Error("Dados incompletos.");

  const categories = await getCategories(userId, "expense");
  const rows = [];

  for (const tx of txs) {
    // Parse date
    let txDate = nowBr();
    if (tx.date) {
      const dm = tx.date.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
      if (dm) {
        let y = Number(dm[3]); if (y < 100) y += 2000;
        const d = new Date(y, Number(dm[2]) - 1, Number(dm[1]), 12, 0, 0);
        if (!Number.isNaN(d.getTime())) txDate = iso(d);
      }
    }

    // Auto-categorizar
    let categoryId = null;
    const autoResult = await applyAutomationRules(userId, tx.description || "");
    if (autoResult.category_id) {
      categoryId = autoResult.category_id;
    } else {
      // Fallback: tenta achar uma categoria genérica
      const general = categories.find(c => normalize(c.name).includes("outros") || normalize(c.name).includes("geral"));
      if (general) categoryId = general.id;
      else if (categories.length > 0) categoryId = categories[0].id;
    }
    if (!categoryId) continue;

    // Clean description for base (remove existing installment suffix if any)
    const baseDesc = (tx.description || "Compra cartão").replace(/\s*\(\d+\/\d+\)\s*$/, "").trim();

    // For installment transactions: create all remaining installments
    if (tx.installment) {
      const match = tx.installment.match(/(\d+)\s*\/\s*(\d+)/);
      if (match) {
        const currentNum = Number(match[1]);
        const totalNum = Number(match[2]);
        const groupId = crypto.randomUUID();
        const baseInvoiceMonth = new Date(`${payload.invoice_month}T12:00:00`);

        // Create from current installment to total
        for (let i = currentNum; i <= totalNum; i++) {
          const monthOffset = i - currentNum;
          const instInvMonth = monthStart(addMonths(baseInvoiceMonth, monthOffset));
          const instDueDate = payload.payment_due_day
            ? dueDate(instInvMonth, payload.payment_due_day)
            : instInvMonth;

          rows.push({
            user_id: userId,
            account_id: payload.account_id,
            category_id: categoryId,
            type: "expense",
            amount: Number(tx.amount) || 0,
            description: `${baseDesc} (${i}/${totalNum})`,
            transaction_date: instDueDate || instInvMonth,
            purchase_date: txDate,
            paid: false,
            invoice_month: instInvMonth,
            installment_group_id: groupId,
            installment_number: i,
            installment_total: totalNum,
            source: "telegram_invoice",
          });
        }
        continue; // skip the normal single-row push
      }
    }

    rows.push({
      user_id: userId,
      account_id: payload.account_id,
      category_id: categoryId,
      type: "expense",
      amount: Number(tx.amount) || 0,
      description: baseDesc,
      transaction_date: txDate,
      purchase_date: txDate,
      paid: false,
      invoice_month: payload.invoice_month,
      source: "telegram_invoice",
    });
  }

  if (rows.length === 0) throw new Error("Nenhuma transação pra inserir.");

  // Insere em lotes de 50
  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50);
    const r = await supabase.from("transactions").insert(batch);
    if (r.error) throw r.error;
  }

  return { totalRows: rows.length };
};

// ─── Handler de foto (cupom fiscal ou fatura) ───
const handlePhoto = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const photos = message.photo;
  if (!photos || photos.length === 0) return;

  const link = await supabase.from("telegram_links").select("user_id, is_active").eq("telegram_user_id", telegramUserId).eq("is_active", true).maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return send(chatId, "🔐 Ainda não conectei seu Telegram. Gere um código na tela Assistente Telegram e envie /start CODIGO.");

  const photo = photos[photos.length - 1];

  // Se a legenda mencionar fatura/cartão, trata como fatura
  if (looksLikeInvoice(message.caption)) {
    return handleInvoice(chatId, link.data.user_id, telegramUserId, photo.file_id, false);
  }

  // Senão trata como cupom fiscal (única transação)
  await send(chatId, "📸 Analisando a imagem...");
  const extracted = await extractFromImage(photo.file_id);

  if (!extracted) return send(chatId, "😕 Não consegui extrair dados dessa imagem. Tenta tirar uma foto mais nítida do cupom/nota, ou digita os dados manualmente.");

  // Monta payload com dados extraídos
  const accounts = await getAccounts(link.data.user_id);
  const type = extracted.type || "expense";
  const categories = await getCategories(link.data.user_id, type);

  let catName = null;
  let catAuto = false;
  if (extracted.description) {
    const autoResult = await applyAutomationRules(link.data.user_id, extracted.description);
    if (autoResult.category_id) {
      const { data: autoCat } = await supabase.from("categories").select("id, name").eq("id", autoResult.category_id).single();
      if (autoCat) { catName = autoCat.name; catAuto = true; }
    }
  }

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

// ─── Handler de documento (PDF de fatura) ───
const handleDocument = async (message) => {
  const chatId = String(message.chat.id);
  const telegramUserId = String(message.from.id);
  const doc = message.document;
  if (!doc) return;

  const link = await supabase.from("telegram_links").select("user_id, is_active").eq("telegram_user_id", telegramUserId).eq("is_active", true).maybeSingle();
  if (link.error) throw link.error;
  if (!link.data) return send(chatId, "🔐 Ainda não conectei seu Telegram. Gere um código na tela Assistente Telegram e envie /start CODIGO.");

  const ext = (doc.file_name || "").split(".").pop()?.toLowerCase();
  const isImage = ["jpg", "jpeg", "png", "webp"].includes(ext);
  const isPdf = ext === "pdf";

  if (!isPdf && !isImage) {
    return send(chatId, "📎 Envie um PDF da fatura ou uma foto do cupom/nota fiscal. Outros formatos não são suportados por enquanto.");
  }

  // PDFs e imagens com legenda de fatura → trata como fatura
  if (isPdf || looksLikeInvoice(message.caption) || looksLikeInvoice(doc.file_name)) {
    return handleInvoice(chatId, link.data.user_id, telegramUserId, doc.file_id, true);
  }

  // Imagem sem mencionar fatura → trata como cupom
  await send(chatId, "📸 Analisando a imagem...");
  const extracted = await extractFromImage(doc.file_id);
  if (!extracted) return send(chatId, "😕 Não consegui extrair dados.");

  const accounts = await getAccounts(link.data.user_id);
  let catName = null, catAuto = false;
  if (extracted.description) {
    const autoResult = await applyAutomationRules(link.data.user_id, extracted.description);
    if (autoResult.category_id) {
      const { data: autoCat } = await supabase.from("categories").select("id, name").eq("id", autoResult.category_id).single();
      if (autoCat) { catName = autoCat.name; catAuto = true; }
    }
  }
  let purchaseDate = nowBr();
  if (extracted.date) {
    const dm = extracted.date.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (dm) {
      let y = Number(dm[3]); if (y < 100) y += 2000;
      const d = new Date(y, Number(dm[2]) - 1, Number(dm[1]), 12, 0, 0);
      if (!Number.isNaN(d.getTime())) purchaseDate = iso(d);
    }
  }
  await send(chatId, `📋 Encontrei: ${money(extracted.amount || 0)} — ${extracted.description || "?"} — ${new Date(`${purchaseDate}T12:00:00`).toLocaleDateString("pt-BR")}\n\nVou lançar pra você!`);
  return nextQuestion(chatId, link.data.user_id, telegramUserId, {
    raw_text: extracted.description || "Compra", type: extracted.type || "expense",
    amount: Number(extracted.amount) || 0, category_name: catName, category_auto: catAuto,
    description: extracted.description || "", installments: 1, purchase_date: purchaseDate, source: "telegram_photo",
  });
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!secret) return res.status(500).json({ ok: false, error: "Missing TELEGRAM_WEBHOOK_SECRET server env var" });
  if (req.headers["x-telegram-bot-api-secret-token"] !== secret) {
    return res.status(401).json({ ok: false, error: "Invalid webhook secret" });
  }
  if (!supabase) return res.status(500).json({ ok: false, error: "Missing Supabase server env vars" });

  const updateId = req.body?.update_id;
  if (!Number.isSafeInteger(updateId) || updateId < 0) {
    return res.status(400).json({ ok: false, error: "Invalid Telegram update_id" });
  }

  try {
    const { error: claimError } = await supabase
      .from("telegram_webhook_updates")
      .insert({ update_id: updateId, status: "processing" });

    // Telegram may redeliver an update. A unique update_id prevents a second
    // execution after the first delivery has been claimed.
    if (claimError?.code === "23505") {
      return res.status(200).json({ ok: true, duplicate: true });
    }
    if (claimError) throw claimError;

    try {
      const message = req.body?.message;
      if (message) {
        // Áudio/voz
        if (message.voice || message.audio) {
          await handleVoice(message);
        } else if (message.photo && message.photo.length > 0) {
          // Foto (cupom fiscal, nota, comprovante, fatura)
          await handlePhoto(message);
        } else if (message.document) {
          // Documento (PDF de fatura, imagem como arquivo)
          await handleDocument(message);
        } else if (message.text) {
          // Texto
          if (message.text.startsWith("/start")) await handleStart(message);
          else await handleMessage(message);
        }
      }

      const { error: completeError } = await supabase
        .from("telegram_webhook_updates")
        .update({ status: "processed", completed_at: new Date().toISOString(), error: null })
        .eq("update_id", updateId);
      if (completeError) throw completeError;

      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error("Webhook processing error:", error);
      const errorMessage = String(error?.message || error).slice(0, 500);
      const { error: statusError } = await supabase
        .from("telegram_webhook_updates")
        .update({ status: "failed", error: errorMessage })
        .eq("update_id", updateId);
      if (statusError) console.error("Could not mark Telegram update as failed:", statusError);

      // Telegram receives 2xx after a failed update so a partial side effect is
      // not replayed automatically. The user is notified and can resend safely.
      try {
        const chatId = req.body?.message?.chat?.id;
        if (chatId) await send(String(chatId), "❌ Não consegui concluir essa mensagem. Revise os dados e envie novamente.");
      } catch {}
      return res.status(200).json({ ok: false, error: "Update processing failed" });
    }
  } catch (error) {
    console.error("Webhook claim error:", error);
    // A failure to persist the idempotency claim is transient; let Telegram retry.
    return res.status(500).json({ ok: false, error: "Could not register Telegram update" });
  }
}
