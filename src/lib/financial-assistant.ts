import { supabase } from "@/lib/supabase";
import { formatCurrency } from "@/lib/format";
import { iso, startOfMonth, endOfMonth } from "@/lib/date-utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type IntentType =
  | "spending"
  | "income"
  | "balance"
  | "invoice"
  | "category_analysis"
  | "projection"
  | "pending"
  | "summary"
  | "recurrences"
  | "unknown";

export interface QueryIntent {
  type: IntentType;
  period?: { start: string; end: string };
  categoryFilter?: string;
  accountFilter?: string;
}

// ---------------------------------------------------------------------------
// Helpers — date arithmetic
// ---------------------------------------------------------------------------

const addDays = (base: Date, n: number) => {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
};

// ---------------------------------------------------------------------------
// Month name mapping (pt-BR)
// ---------------------------------------------------------------------------

const MONTH_NAMES: Record<string, number> = {
  janeiro: 0, fevereiro: 1, março: 2, marco: 2, abril: 3, maio: 4,
  junho: 5, julh: 6, julho: 6, agosto: 7, setembro: 8, outubro: 9,
  novembro: 10, dezembro: 11,
  jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5,
  jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11,
};

// ---------------------------------------------------------------------------
// 1. interpretQuestion — keyword-based intent extraction
// ---------------------------------------------------------------------------

export function interpretQuestion(question: string): QueryIntent {
  const q = question
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

  const intent: QueryIntent = { type: "unknown" };

  // ---------- detect period ----------
  const now = new Date();

  if (/esse mes|este mes|mes atual|mes corrente/.test(q)) {
    intent.period = { start: iso(startOfMonth(now)), end: iso(endOfMonth(now)) };
  } else if (/mes passado|mes anterior|ultimo mes/.test(q)) {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    intent.period = { start: iso(startOfMonth(prev)), end: iso(endOfMonth(prev)) };
  } else if (/hoje/.test(q)) {
    intent.period = { start: iso(now), end: iso(now) };
  } else if (/semana|ultimos 7|7 dias/.test(q)) {
    intent.period = { start: iso(addDays(now, -6)), end: iso(now) };
  } else {
    // Try named month: "gastos de junho", "receitas de março"
    for (const [name, monthIdx] of Object.entries(MONTH_NAMES)) {
      const pattern = new RegExp(`\\b${name}\\b`);
      if (pattern.test(q)) {
        const year = monthIdx > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear();
        const d = new Date(year, monthIdx, 1);
        intent.period = { start: iso(startOfMonth(d)), end: iso(endOfMonth(d)) };
        break;
      }
    }
  }

  // Default period = current month when not set and intent needs one
  const ensurePeriod = () => {
    if (!intent.period) {
      intent.period = { start: iso(startOfMonth(now)), end: iso(endOfMonth(now)) };
    }
  };

  // ---------- detect intent type ----------
  if (/recorr|assinatura|proximos? vencimento/.test(q)) {
    intent.type = "recurrences";
  } else if (/resumo|como (estao|estão)|visao geral|panorama/.test(q)) {
    intent.type = "summary";
    ensurePeriod();
  } else if (/projecao|projeção|daqui\s+\d+\s*dias?|quanto vou ter/.test(q)) {
    intent.type = "projection";
  } else if (/fatura|invoice|credito|cartao/.test(q)) {
    intent.type = "invoice";
  } else if (/saldo|quanto tenho|tenho nas contas/.test(q)) {
    intent.type = "balance";
  } else if (/pendente|falta pagar|nao pag|a pagar|devendo/.test(q)) {
    intent.type = "pending";
    ensurePeriod();
  } else if (/maior gasto|onde gasto|categoria.*(cresc|mais|maior)|por categoria/.test(q)) {
    intent.type = "category_analysis";
    ensurePeriod();
  } else if (/gast|despes|compr|paguei/.test(q)) {
    intent.type = "spending";
    ensurePeriod();
  } else if (/receb|receita|ganhe|entrada|salario/.test(q)) {
    intent.type = "income";
    ensurePeriod();
  }

  return intent;
}

// ---------------------------------------------------------------------------
// 2. executeQuery — runs Supabase queries and formats answer
// ---------------------------------------------------------------------------

export async function executeQuery(intent: QueryIntent, userId: string): Promise<string> {
  switch (intent.type) {
    case "spending":
      return handleSpending(intent, userId);
    case "income":
      return handleIncome(intent, userId);
    case "balance":
      return handleBalance(intent, userId);
    case "invoice":
      return handleInvoice(intent, userId);
    case "category_analysis":
      return handleCategoryAnalysis(intent, userId);
    case "projection":
      return handleProjection(userId);
    case "pending":
      return handlePending(intent, userId);
    case "summary":
      return handleSummary(intent, userId);
    case "recurrences":
      return handleRecurrences(userId);
    case "unknown":
    default:
      return "Desculpe, não entendi a pergunta. Tente algo como:\n• \"quanto gastei esse mês?\"\n• \"qual meu saldo?\"\n• \"resumo do mês\"";
  }
}

// ---------------------------------------------------------------------------
// 3. askAssistant — public entry point
// ---------------------------------------------------------------------------

export async function askAssistant(question: string, userId: string): Promise<string> {
  const intent = interpretQuestion(question);
  // Try to resolve category/account filters from the question
  await resolveFilters(intent, question, userId);
  return executeQuery(intent, userId);
}

// ---------------------------------------------------------------------------
// Filter resolution — match user categories/accounts by name
// ---------------------------------------------------------------------------

async function resolveFilters(intent: QueryIntent, question: string, userId: string) {
  const q = question.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  if (intent.type === "spending" || intent.type === "category_analysis") {
    const { data: cats } = await supabase
      .from("categories")
      .select("id, name")
      .eq("user_id", userId);

    if (cats) {
      for (const cat of cats) {
        const catNorm = cat.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (q.includes(catNorm)) {
          intent.categoryFilter = cat.id;
          break;
        }
      }
    }
  }

  if (intent.type === "balance" || intent.type === "invoice") {
    const { data: accs } = await supabase
      .from("accounts")
      .select("id, name")
      .eq("user_id", userId);

    if (accs) {
      for (const acc of accs) {
        const accNorm = acc.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (q.includes(accNorm)) {
          intent.accountFilter = acc.id;
          break;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function handleSpending(intent: QueryIntent, userId: string): Promise<string> {
  const { start, end } = intent.period!;

  let query = supabase
    .from("transactions")
    .select("amount, category_id")
    .eq("user_id", userId)
    .eq("type", "expense")
    .gte("transaction_date", start)
    .lte("transaction_date", end);

  if (intent.categoryFilter) {
    query = query.eq("category_id", intent.categoryFilter);
  }

  const { data, error } = await query;
  if (error) return `Erro ao consultar despesas: ${error.message}`;
  if (!data || data.length === 0) return "Nenhuma despesa encontrada nesse período.";

  const total = data.reduce((s, t) => s + Number(t.amount), 0);
  const count = data.length;

  let catLabel = "";
  if (intent.categoryFilter) {
    const { data: cat } = await supabase.from("categories").select("name").eq("id", intent.categoryFilter).single();
    catLabel = cat ? ` com ${cat.name}` : "";
  }

  return `💸 Você gastou ${formatCurrency(total)}${catLabel} nesse período.\nTotal de ${count} transação(ões) de ${start} a ${end}.`;
}

async function handleIncome(intent: QueryIntent, userId: string): Promise<string> {
  const { start, end } = intent.period!;

  const { data, error } = await supabase
    .from("transactions")
    .select("amount")
    .eq("user_id", userId)
    .eq("type", "income")
    .gte("transaction_date", start)
    .lte("transaction_date", end);

  if (error) return `Erro ao consultar receitas: ${error.message}`;
  if (!data || data.length === 0) return "Nenhuma receita encontrada nesse período.";

  const total = data.reduce((s, t) => s + Number(t.amount), 0);
  return `💰 Você recebeu ${formatCurrency(total)} nesse período.\nTotal de ${data.length} entrada(s) de ${start} a ${end}.`;
}

async function handleBalance(intent: QueryIntent, userId: string): Promise<string> {
  let query = supabase
    .from("accounts")
    .select("name, current_balance, type")
    .eq("user_id", userId);

  if (intent.accountFilter) {
    query = query.eq("id", intent.accountFilter);
  }

  const { data, error } = await query;
  if (error) return `Erro ao consultar saldos: ${error.message}`;
  if (!data || data.length === 0) return "Nenhuma conta encontrada.";

  if (data.length === 1) {
    const acc = data[0];
    return `🏦 ${acc.name}: ${formatCurrency(Number(acc.current_balance || 0))}`;
  }

  const nonCredit = data.filter(a => a.type !== 'credit');
  const creditCards = data.filter(a => a.type === 'credit');
  const total = nonCredit.reduce((s, a) => s + Number(a.current_balance || 0), 0);
  const lines = nonCredit.slice(0, 4).map(
    (a) => `• ${a.name}: ${formatCurrency(Number(a.current_balance || 0))}`
  );
  let response = `🏦 Saldo em contas: ${formatCurrency(total)}\n${lines.join("\n")}`;
  if (creditCards.length > 0) {
    const creditTotal = creditCards.reduce((s, a) => s + Number(a.current_balance || 0), 0);
    response += `\n\n💳 Dívida em cartões: ${formatCurrency(creditTotal)}`;
  }
  return response;
}

async function handleInvoice(intent: QueryIntent, userId: string): Promise<string> {
  let query = supabase
    .from("accounts")
    .select("id, name, type, credit_limit, current_balance")
    .eq("user_id", userId)
    .eq("type", "credit");

  if (intent.accountFilter) {
    query = query.eq("id", intent.accountFilter);
  }

  const { data: accounts, error } = await query;
  if (error) return `Erro ao consultar faturas: ${error.message}`;
  if (!accounts || accounts.length === 0) return "Nenhum cartão de crédito encontrado.";

  // Fetch unpaid purchases and their applied partial payments.
  const creditAccountIds = accounts.slice(0, 4).map(a => a.id);
  const { data: unpaidAll } = await supabase
    .from("transactions")
    .select("id, amount, account_id")
    .eq("user_id", userId)
    .in("account_id", creditAccountIds)
    .eq("type", "expense")
    .eq("paid", false);

  const unpaidIds = (unpaidAll || []).map((transaction) => transaction.id);
  const { data: allocations } = unpaidIds.length > 0
    ? await supabase.from("invoice_payment_allocations").select("transaction_id, amount").eq("user_id", userId).in("transaction_id", unpaidIds)
    : { data: [] as { transaction_id: string; amount: number }[] };

  const allocatedByTransaction = new Map<string, number>();
  (allocations || []).forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });

  // Group outstanding balances by card, not original purchase amounts.
  const totalsByAccount = new Map<string, number>();
  for (const transaction of (unpaidAll || [])) {
    const outstanding = Math.max(0, Number(transaction.amount) - (allocatedByTransaction.get(transaction.id) || 0));
    const current = totalsByAccount.get(transaction.account_id) || 0;
    totalsByAccount.set(transaction.account_id, current + outstanding);
  }

  const lines: string[] = [];
  let grandTotal = 0;

  for (const acc of accounts.slice(0, 4)) {
    const total = totalsByAccount.get(acc.id) || 0;
    grandTotal += total;
    lines.push(`• ${acc.name}: ${formatCurrency(total)} pendente`);
  }

  return `💳 Faturas pendentes: ${formatCurrency(grandTotal)}\n${lines.join("\n")}`;
}

async function handleCategoryAnalysis(intent: QueryIntent, userId: string): Promise<string> {
  const { start, end } = intent.period!;

  const { data: transactions, error } = await supabase
    .from("transactions")
    .select("amount, category_id")
    .eq("user_id", userId)
    .eq("type", "expense")
    .gte("transaction_date", start)
    .lte("transaction_date", end);

  if (error) return `Erro ao analisar categorias: ${error.message}`;
  if (!transactions || transactions.length === 0) return "Nenhuma despesa nesse período para analisar.";

  const { data: categories } = await supabase
    .from("categories")
    .select("id, name")
    .eq("user_id", userId);

  const catMap = new Map((categories || []).map((c) => [c.id, c.name]));

  const totals: Record<string, number> = {};
  for (const t of transactions) {
    const catId = t.category_id || "sem-categoria";
    totals[catId] = (totals[catId] || 0) + Number(t.amount);
  }

  const sorted = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const totalAll = sorted.reduce((s, [, v]) => s + v, 0);

  const lines = sorted.map(([id, val]) => {
    const name = catMap.get(id) || "Sem categoria";
    const pct = totalAll > 0 ? ((val / totalAll) * 100).toFixed(0) : "0";
    return `• ${name}: ${formatCurrency(val)} (${pct}%)`;
  });

  return `📊 Maiores gastos por categoria:\n${lines.join("\n")}`;
}

async function handleProjection(userId: string): Promise<string> {
  // Reuse the same logic from useCashFlowProjection
  const { data: accountRows } = await supabase
    .from("accounts")
    .select("current_balance, type")
    .eq("user_id", userId);

  const currentBalance = (accountRows || [])
    .filter((row: { type: string | null; current_balance: number | null }) => row.type !== "credit")
    .reduce((sum, row) => sum + Number(row.current_balance || 0), 0);

  const today = new Date();
  const todayISO = iso(today);
  const end30 = iso(addDays(today, 30));

  // Future income (unpaid, next 30 days)
  const { data: futureIncome } = await supabase
    .from("transactions")
    .select("amount")
    .eq("user_id", userId)
    .eq("type", "income")
    .eq("paid", false)
    .gt("transaction_date", todayISO)
    .lte("transaction_date", end30);

  const incomeSum = (futureIncome || []).reduce((s, t) => s + Number(t.amount), 0);

  // Future expenses (unpaid, next 30 days)
  const { data: futureExpenses } = await supabase
    .from("transactions")
    .select("id, amount")
    .eq("user_id", userId)
    .eq("type", "expense")
    .eq("paid", false)
    .gt("transaction_date", todayISO)
    .lte("transaction_date", end30);

  const futureExpenseIds = (futureExpenses || []).map((transaction) => transaction.id);
  const { data: expenseAllocations } = futureExpenseIds.length > 0
    ? await supabase
        .from("invoice_payment_allocations")
        .select("transaction_id, amount")
        .eq("user_id", userId)
        .in("transaction_id", futureExpenseIds)
    : { data: [] as { transaction_id: string; amount: number }[] };

  const allocatedByTransaction = new Map<string, number>();
  (expenseAllocations || []).forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });

  const expenseSum = (futureExpenses || []).reduce((sum, transaction) => (
    sum + Math.max(0, Number(transaction.amount) - (allocatedByTransaction.get(transaction.id) || 0))
  ), 0);

  const projected = currentBalance + incomeSum - expenseSum;

  return `🔮 Projeção para 30 dias:\nSaldo atual: ${formatCurrency(currentBalance)}\n+ Receitas previstas: ${formatCurrency(incomeSum)}\n- Despesas previstas: ${formatCurrency(expenseSum)}\n= Saldo projetado: ${formatCurrency(projected)}`;
}

async function handlePending(intent: QueryIntent, userId: string): Promise<string> {
  const { start, end } = intent.period!;

  const { data, error } = await supabase
    .from("transactions")
    .select("id, amount, description, transaction_date")
    .eq("user_id", userId)
    .eq("type", "expense")
    .eq("paid", false)
    .gte("transaction_date", start)
    .lte("transaction_date", end)
    .order("amount", { ascending: false })
    .limit(10);

  if (error) return `Erro ao consultar pendentes: ${error.message}`;
  if (!data || data.length === 0) return "✅ Nenhuma despesa pendente nesse período!";

  const ids = data.map((transaction) => transaction.id);
  const { data: allocations } = await supabase
    .from("invoice_payment_allocations")
    .select("transaction_id, amount")
    .eq("user_id", userId)
    .in("transaction_id", ids);

  const allocatedByTransaction = new Map<string, number>();
  (allocations || []).forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });

  const outstandingByTransaction = new Map(data.map((transaction) => [
    transaction.id,
    Math.max(0, Number(transaction.amount) - (allocatedByTransaction.get(transaction.id) || 0)),
  ]));
  const total = [...outstandingByTransaction.values()].reduce((sum, value) => sum + value, 0);
  const top3 = data
    .map((transaction) => ({ ...transaction, outstanding: outstandingByTransaction.get(transaction.id) || 0 }))
    .filter((transaction) => transaction.outstanding > 0)
    .slice(0, 3)
    .map((transaction) => `• ${transaction.description}: ${formatCurrency(transaction.outstanding)}`);

  return `⏳ Despesas pendentes: ${formatCurrency(total)} (${data.length} itens)\nMaiores:\n${top3.join("\n")}`;
}

async function handleSummary(intent: QueryIntent, userId: string): Promise<string> {
  const { start, end } = intent.period!;

  const { data: txs } = await supabase
    .from("transactions")
    .select("id, type, amount, paid")
    .eq("user_id", userId)
    .gte("transaction_date", start)
    .lte("transaction_date", end);

  if (!txs || txs.length === 0) return "Nenhuma transação nesse período.";

  const expenses = txs.filter((transaction) => transaction.type === "expense");
  const expenseIds = expenses.map((transaction) => transaction.id);
  const { data: allocations } = expenseIds.length > 0
    ? await supabase.from("invoice_payment_allocations").select("transaction_id, amount").eq("user_id", userId).in("transaction_id", expenseIds)
    : { data: [] as { transaction_id: string; amount: number }[] };

  const allocatedByTransaction = new Map<string, number>();
  (allocations || []).forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });

  const income = txs.filter((t) => t.type === "income").reduce((sum, t) => sum + Number(t.amount), 0);
  const expense = expenses.reduce((sum, t) => sum + Number(t.amount), 0);
  const pending = expenses.filter((transaction) => !transaction.paid).reduce((sum, transaction) => (
    sum + Math.max(0, Number(transaction.amount) - (allocatedByTransaction.get(transaction.id) || 0))
  ), 0);
  const balance = income - expense;

  return `📋 Resumo do período (${start} a ${end}):\n💰 Receitas: ${formatCurrency(income)}\n💸 Despesas: ${formatCurrency(expense)} (${formatCurrency(pending)} pendente)\n${balance >= 0 ? "✅" : "⚠️"} Resultado: ${formatCurrency(balance)}`;
}

async function handleRecurrences(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from("recurring_transactions")
    .select("title, amount, next_due, frequency")
    .eq("user_id", userId)
    .eq("active", true)
    .order("next_due", { ascending: true })
    .limit(10);

  if (error) return `Erro ao consultar recorrências: ${error.message}`;
  if (!data || data.length === 0) return "Nenhuma recorrência ativa encontrada.";

  const freqLabel: Record<string, string> = {
    weekly: "semanal",
    biweekly: "quinzenal",
    monthly: "mensal",
    yearly: "anual",
  };

  const total = data.reduce((s, r) => s + Number(r.amount), 0);
  const lines = data.slice(0, 4).map(
    (r) =>
      `• ${r.title}: ${formatCurrency(Number(r.amount))} (${freqLabel[r.frequency] || r.frequency}) — próx: ${r.next_due}`
  );

  return `🔄 ${data.length} recorrência(s) ativa(s) — Total: ${formatCurrency(total)}/período\n${lines.join("\n")}`;
}
