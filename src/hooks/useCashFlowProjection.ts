import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export interface ProjectionPoint {
  /** Days from today (0 = today) */
  day: number;
  /** ISO date string */
  date: string;
  /** Projected balance at this point */
  balance: number;
}

export interface CashFlowProjection {
  currentBalance: number;
  projections: {
    days30: number;
    days60: number;
    days90: number;
  };
  /** Daily data points for the chart (one per day, 0-90) */
  chartData: ProjectionPoint[];
  loading: boolean;
  error: string | null;
}

/**
 * Builds an ISO date string (YYYY-MM-DD) for today + N days.
 */
const addDays = (base: Date, n: number): string => {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Custom hook that computes a 90-day cash flow projection using
 * aggregated Supabase queries. All heavy filtering happens in the DB.
 *
 * Formula per period:
 *   Projected = CurrentBalance
 *     + future income (paid=false, transaction_date within period)
 *     - future expenses without invoice_month (paid=false, due_date or transaction_date within period)
 *     - future installments (paid=false, installment_group_id not null, due_date within period)
 *     - future invoices (paid=false, invoice_month within period)
 */
export function useCashFlowProjection(): CashFlowProjection {
  const [data, setData] = useState<CashFlowProjection>({
    currentBalance: 0,
    projections: { days30: 0, days60: 0, days90: 0 },
    chartData: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) {
          if (!cancelled) setData((prev) => ({ ...prev, loading: false, error: "Usuário não autenticado" }));
          return;
        }

        const userId = userData.user.id;
        const today = new Date();
        const todayISO = today.toISOString().slice(0, 10);
        const end90 = addDays(today, 90);

        // ---------- 1. Current balance (sum of all accounts) ----------
        const { data: accountRows, error: accErr } = await supabase
          .from("accounts")
          .select("current_balance")
          .eq("user_id", userId)
          .neq("type", "credit");

        if (accErr) throw accErr;

        const currentBalance = (accountRows || []).reduce(
          (sum, row) => sum + Number(row.current_balance || 0),
          0
        );

        // ---------- 2. Future income (paid=false, transaction_date > today, up to 90 days) ----------
        const { data: futureIncome, error: incErr } = await supabase
          .from("transactions")
          .select("amount, transaction_date")
          .eq("user_id", userId)
          .eq("type", "income")
          .eq("paid", false)
          .gt("transaction_date", todayISO)
          .lte("transaction_date", end90);

        if (incErr) throw incErr;

        // ---------- 3. Future expenses (paid=false, no invoice_month, no installment_group_id) ----------
        //    These are standalone expenses pending payment.
        //    Use coalesce of due_date / transaction_date as the reference date.
        const { data: futureExpenses, error: expErr } = await supabase
          .from("transactions")
          .select("id, amount, due_date, transaction_date")
          .eq("user_id", userId)
          .eq("type", "expense")
          .eq("paid", false)
          .is("invoice_month", null)
          .is("installment_group_id", null)
          .or(`due_date.gt.${todayISO},and(due_date.is.null,transaction_date.gt.${todayISO})`)
          .or(`due_date.lte.${end90},and(due_date.is.null,transaction_date.lte.${end90})`);

        if (expErr) throw expErr;

        // Filter expenses that actually fall within the 90-day window precisely
        const filteredExpenses = (futureExpenses || []).filter((t) => {
          const refDate = t.due_date || t.transaction_date;
          return refDate > todayISO && refDate <= end90;
        });

        // ---------- 4. Future installments (paid=false, has installment_group_id, due_date in range) ----------
        const { data: futureInstallments, error: instErr } = await supabase
          .from("transactions")
          .select("id, amount, due_date")
          .eq("user_id", userId)
          .eq("type", "expense")
          .eq("paid", false)
          .not("installment_group_id", "is", null)
          .gt("due_date", todayISO)
          .lte("due_date", end90);

        if (instErr) throw instErr;

        // ---------- 5. Future invoices (paid=false, has invoice_month, in range) ----------
        //    invoice_month is stored as YYYY-MM-DD (first day of month).
        //    We look for unpaid credit-card expenses whose invoice_month falls within the window.
        const { data: futureInvoices, error: invErr } = await supabase
          .from("transactions")
          .select("id, amount, invoice_month")
          .eq("user_id", userId)
          .eq("type", "expense")
          .eq("paid", false)
          .not("invoice_month", "is", null)
          .is("installment_group_id", null)
          .gt("invoice_month", todayISO)
          .lte("invoice_month", end90);

        if (invErr) throw invErr;

        // Also capture invoices that have both invoice_month AND installment_group_id
        // These are already counted in futureInstallments, so we skip them here.
        // The installment query already covers installment_group_id != null.

        // Subtract amounts already allocated by partial invoice payments.
        const expenseIds = [
          ...filteredExpenses.map((row) => row.id),
          ...(futureInstallments || []).map((row) => row.id),
          ...(futureInvoices || []).map((row) => row.id),
        ];
        const { data: allocations, error: allocationsError } = expenseIds.length > 0
          ? await supabase
              .from("invoice_payment_allocations")
              .select("transaction_id, amount")
              .eq("user_id", userId)
              .in("transaction_id", expenseIds)
          : { data: [], error: null };

        if (allocationsError) throw allocationsError;

        const allocatedByTransaction = new Map<string, number>();
        (allocations || []).forEach((allocation) => {
          allocatedByTransaction.set(
            allocation.transaction_id,
            (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
          );
        });

        const outstanding = (row: { id: string; amount: number }) =>
          Math.max(0, Number(row.amount || 0) - (allocatedByTransaction.get(row.id) || 0));

        // ---------- Build daily projection ----------
        // Create a map of date -> net change
        const dailyDelta: Record<string, number> = {};

        const ensureDay = (dateStr: string) => {
          if (!dailyDelta[dateStr]) dailyDelta[dateStr] = 0;
        };

        // Income
        for (const row of futureIncome || []) {
          const d = row.transaction_date;
          if (d > todayISO && d <= end90) {
            ensureDay(d);
            dailyDelta[d] += Number(row.amount);
          }
        }

        // Expenses (standalone)
        for (const row of filteredExpenses) {
          const d = row.due_date || row.transaction_date;
          ensureDay(d);
          dailyDelta[d] -= outstanding(row);
        }

        // Installments
        for (const row of futureInstallments || []) {
          const d = row.due_date;
          if (d && d > todayISO && d <= end90) {
            ensureDay(d);
            dailyDelta[d] -= outstanding(row);
          }
        }

        // Invoices
        for (const row of futureInvoices || []) {
          const d = row.invoice_month;
          if (d && d > todayISO && d <= end90) {
            ensureDay(d);
            dailyDelta[d] -= outstanding(row);
          }
        }

        // Build chart data: one point per day
        const chartData: ProjectionPoint[] = [];
        let runningBalance = currentBalance;

        for (let i = 0; i <= 90; i++) {
          const dateStr = addDays(today, i);
          if (i > 0 && dailyDelta[dateStr]) {
            runningBalance += dailyDelta[dateStr];
          }
          chartData.push({ day: i, date: dateStr, balance: runningBalance });
        }

        // Extract milestone projections
        const days30 = chartData[30]?.balance ?? currentBalance;
        const days60 = chartData[60]?.balance ?? currentBalance;
        const days90 = chartData[90]?.balance ?? currentBalance;

        if (!cancelled) {
          setData({
            currentBalance,
            projections: { days30, days60, days90 },
            chartData,
            loading: false,
            error: null,
          });
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setData((prev) => ({
            ...prev,
            loading: false,
            error: err instanceof Error && err.message ? err.message : "Erro ao calcular projeção",
          }));
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  return data;
}
