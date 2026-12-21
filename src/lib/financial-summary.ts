import { supabase } from "@/lib/supabase";
import { formatCurrency } from "@/lib/format";
import {
  startOfDay,
  endOfDay,
  subDays,
  startOfMonth,
  endOfMonth,
  subMonths,
  format,
  addDays,
} from "date-fns";

export type SummaryPeriod = "daily" | "weekly" | "monthly";

export type InsightItem = {
  icon: string;
  label: string;
  value: string;
  tone: "positive" | "negative" | "neutral";
};

export type FinancialSummary = {
  period: SummaryPeriod;
  periodLabel: string;
  insights: InsightItem[];
  generatedAt: string;
};

type TransactionRow = {
  id: string;
  type: "income" | "expense";
  amount: number;
  category_id: string | null;
  transaction_date: string;
  paid: boolean | null;
};

type AccountRow = {
  id: string;
  name: string;
  type: string;
  current_balance: number | null;
  credit_limit: number | null;
  closing_day: number | null;
  due_day: number | null;
};

type CategoryRow = {
  id: string;
  name: string;
  type: string;
};

type RecurringRow = {
  id: string;
  title: string;
  amount: number;
  next_due: string;
};

const iso = (d: Date) => format(d, "yyyy-MM-dd");

function getDateRange(period: SummaryPeriod): {
  startDate: string;
  endDate: string;
  prevStartDate: string;
  prevEndDate: string;
  periodLabel: string;
  prevPeriodLabel: string;
} {
  const now = new Date();

  switch (period) {
    case "daily": {
      const today = startOfDay(now);
      const yesterday = subDays(today, 1);
      return {
        startDate: iso(today),
        endDate: iso(endOfDay(now)),
        prevStartDate: iso(yesterday),
        prevEndDate: iso(yesterday),
        periodLabel: "Hoje",
        prevPeriodLabel: "ontem",
      };
    }
    case "weekly": {
      const start = subDays(now, 6);
      const prevEnd = subDays(start, 1);
      const prevStart = subDays(prevEnd, 6);
      return {
        startDate: iso(startOfDay(start)),
        endDate: iso(endOfDay(now)),
        prevStartDate: iso(startOfDay(prevStart)),
        prevEndDate: iso(endOfDay(prevEnd)),
        periodLabel: "Esta semana",
        prevPeriodLabel: "semana anterior",
      };
    }
    case "monthly":
    default: {
      const monthStart = startOfMonth(now);
      const prevMonth = subMonths(monthStart, 1);
      const prevMonthEnd = endOfMonth(prevMonth);
      return {
        startDate: iso(monthStart),
        endDate: iso(endOfDay(now)),
        prevStartDate: iso(prevMonth),
        prevEndDate: iso(prevMonthEnd),
        periodLabel: "Este mês",
        prevPeriodLabel: "mês anterior",
      };
    }
  }
}

export async function generateSummary(
  userId: string,
  period: SummaryPeriod,
): Promise<FinancialSummary> {
  const { startDate, endDate, prevStartDate, prevEndDate, periodLabel, prevPeriodLabel } =
    getDateRange(period);

  const today = iso(new Date());
  const thirtyDaysFromNow = iso(addDays(new Date(), 30));

  const [currentTxResult, prevTxResult, accountsResult, categoriesResult, recurringResult, allocationsResult] =
    await Promise.all([
      supabase
        .from("transactions")
        .select("id, type, amount, category_id, transaction_date, paid")
        .eq("user_id", userId)
        .gte("transaction_date", startDate)
        .lte("transaction_date", endDate),
      supabase
        .from("transactions")
        .select("id, type, amount, category_id, transaction_date, paid")
        .eq("user_id", userId)
        .gte("transaction_date", prevStartDate)
        .lte("transaction_date", prevEndDate),
      supabase
        .from("accounts")
        .select("id, name, type, current_balance, credit_limit, closing_day, due_day")
        .eq("user_id", userId),
      supabase
        .from("categories")
        .select("id, name, type")
        .eq("user_id", userId),
      supabase
        .from("recurring_transactions")
        .select("id, title, amount, next_due")
        .eq("user_id", userId)
        .eq("active", true)
        .gte("next_due", today)
        .lte("next_due", thirtyDaysFromNow),
      supabase
        .from("invoice_payment_allocations")
        .select("transaction_id, amount")
        .eq("user_id", userId),
    ]);

  const currentTx = (currentTxResult.data || []) as TransactionRow[];
  const prevTx = (prevTxResult.data || []) as TransactionRow[];
  const accounts = (accountsResult.data || []) as AccountRow[];
  const categories = (categoriesResult.data || []) as CategoryRow[];
  const recurring = (recurringResult.data || []) as RecurringRow[];

  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const currentExpenses = currentTx.filter((t) => t.type === "expense");
  const currentIncome = currentTx.filter((t) => t.type === "income");
  const prevExpenses = prevTx.filter((t) => t.type === "expense");

  const totalCurrentExpense = currentExpenses.reduce((s, t) => s + Number(t.amount), 0);
  const totalPrevExpense = prevExpenses.reduce((s, t) => s + Number(t.amount), 0);
  const totalCurrentIncome = currentIncome.reduce((s, t) => s + Number(t.amount), 0);

  const insights: InsightItem[] = [];

  // a. Spending comparison
  if (totalPrevExpense > 0 && currentExpenses.length > 0) {
    const diffPercent = ((totalCurrentExpense - totalPrevExpense) / totalPrevExpense) * 100;
    const absPercent = Math.abs(diffPercent).toFixed(0);

    if (diffPercent < 0) {
      insights.push({
        icon: "📉",
        label: `Você gastou ${absPercent}% menos que ${prevPeriodLabel}`,
        value: formatCurrency(totalCurrentExpense),
        tone: "positive",
      });
    } else if (diffPercent > 0) {
      insights.push({
        icon: "📈",
        label: `Você gastou ${absPercent}% mais que ${prevPeriodLabel}`,
        value: formatCurrency(totalCurrentExpense),
        tone: "negative",
      });
    }
  }

  // b. Top category
  if (currentExpenses.length > 0) {
    const catTotals = new Map<string, number>();
    for (const t of currentExpenses) {
      const catId = t.category_id || "unknown";
      catTotals.set(catId, (catTotals.get(catId) || 0) + Number(t.amount));
    }
    let topCatId = "";
    let topCatAmount = 0;
    catTotals.forEach((amount, catId) => {
      if (amount > topCatAmount) {
        topCatId = catId;
        topCatAmount = amount;
      }
    });
    const topCat = categoryMap.get(topCatId);
    const catName = topCat?.name || "Sem categoria";
    insights.push({
      icon: "🏷️",
      label: `Categoria principal: ${catName}`,
      value: formatCurrency(topCatAmount),
      tone: "neutral",
    });
  }

  // c. Income vs Expense
  if (currentTx.length > 0) {
    const netResult = totalCurrentIncome - totalCurrentExpense;
    insights.push({
      icon: netResult >= 0 ? "✅" : "⚠️",
      label: `Resultado: ${netResult >= 0 ? "+" : "-"}${formatCurrency(Math.abs(netResult))}`,
      value: "",
      tone: netResult >= 0 ? "positive" : "negative",
    });
  }

  // d. Pending payments — subtract amounts already allocated to partial invoice payments.
  const allocatedByTransaction = new Map<string, number>();
  (allocationsResult.data || []).forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });
  const pendingExpenses = currentExpenses.filter((transaction) => transaction.paid === false);
  const totalPending = pendingExpenses.reduce((sum, transaction) => {
    const allocated = allocatedByTransaction.get(transaction.id) || 0;
    return sum + Math.max(0, Number(transaction.amount || 0) - allocated);
  }, 0);
  if (pendingExpenses.length > 0) {
    insights.push({
      icon: "🕐",
      label: `Pendente: ${formatCurrency(totalPending)} em ${pendingExpenses.length} transaç${pendingExpenses.length === 1 ? "ão" : "ões"}`,
      value: "",
      tone: "negative",
    });
  }

  // e. Next recurring
  if (recurring.length > 0) {
    const sorted = [...recurring].sort(
      (a, b) => new Date(a.next_due).getTime() - new Date(b.next_due).getTime(),
    );
    const next = sorted[0];
    const dueDate = format(new Date(next.next_due + "T12:00:00"), "dd/MM");
    insights.push({
      icon: "📅",
      label: `Próximo vencimento: ${next.title} ${formatCurrency(Number(next.amount))} em ${dueDate}`,
      value: "",
      tone: "neutral",
    });
  }

  // f. Account balances
  if (accounts.length > 0) {
    const nonCreditAccounts = accounts.filter(a => a.type !== 'credit');
    const totalBalance = nonCreditAccounts.reduce((s, a) => s + Number(a.current_balance || 0), 0);
    insights.push({
      icon: "💰",
      label: `Saldo em contas: ${formatCurrency(totalBalance)} em ${nonCreditAccounts.length} conta${nonCreditAccounts.length === 1 ? "" : "s"} (excl. cartões)`,
      value: "",
      tone: totalBalance >= 0 ? "positive" : "negative",
    });
  }

  return {
    period,
    periodLabel,
    insights: insights.slice(0, 6),
    generatedAt: new Date().toISOString(),
  };
}
