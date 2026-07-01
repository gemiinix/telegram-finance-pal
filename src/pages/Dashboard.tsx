import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { ArrowUpRight, Wallet, AlertTriangle, Send, CheckCircle2, Clock, CalendarDays, RefreshCw, X } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { iso, startOfMonth, endOfMonth, getPresetRange, type PeriodPreset } from "@/lib/date-utils";
import { supabase } from "@/lib/supabase";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import CashFlowProjection from "@/components/CashFlowProjection";
import FinancialAssistant from "@/components/FinancialAssistant";
import FinancialSummary from "@/components/FinancialSummary";

type AccountRow = { id: string; name: string; type: string | null; initial_balance: number | null; current_balance: number | null };
type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type TransactionRow = { id: string; type: "income" | "expense" | "transfer"; amount: number; description: string; transaction_date: string; source: string | null; account_id: string | null; category_id: string | null; paid: boolean | null };
type RecurringRow = { id: string; title: string; amount: number; next_due: string; frequency: string; active: boolean };

const formatDateShort = (date: string) => new Date(date).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

/* ── Metric Pill (replaces StatCard) ── */
const MetricPill = ({ label, value, variant = "blue" }: { label: string; value: string; variant?: "blue" | "yellow" | "green" | "red" }) => {
  const colors: Record<string, string> = {
    blue: "bg-[#2563EB] text-white",
    yellow: "bg-[#FBBF24] text-gray-900",
    green: "bg-[#10B981] text-white",
    red: "bg-[#EF4444] text-white",
  };
  return (
    <div className={`${colors[variant]} rounded-full px-5 py-2.5 flex items-center gap-2 shadow-sm whitespace-nowrap`}>
      <span className="text-xs font-medium opacity-90">{label}</span>
      <span className="text-sm font-bold">{value}</span>
    </div>
  );
};

/* ── Dashboard Card wrapper ── */
const DashCard = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white rounded-[18px] shadow-[0_1px_4px_rgba(0,0,0,0.06)] border border-gray-100 p-6 ${className}`}>
    {children}
  </div>
);

const Dashboard = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [telegramConnected, setTelegramConnected] = useState(false);
  const [telegramDismissed, setTelegramDismissed] = useState(false);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("month");
  const [startDate, setStartDate] = useState(getPresetRange("month").start);
  const [endDate, setEndDate] = useState(getPresetRange("month").end);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [recurringItems, setRecurringItems] = useState<RecurringRow[]>([]);

  // Load master data (accounts, categories, telegram, recurrences) — once on mount
  useEffect(() => {
    const loadMasterData = async () => {
      setMessage("");
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setMessage("Faça login novamente para carregar o dashboard.");
        setLoading(false);
        return;
      }
      const userId = userData.user.id;
      const [accountsResult, categoriesResult, telegramResult, recurringResult] = await Promise.all([
        supabase.from("accounts").select("id, name, type, initial_balance, current_balance").eq("user_id", userId),
        supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId),
        supabase.from("telegram_links").select("id, is_active, telegram_user_id").eq("user_id", userId).eq("is_active", true).not("telegram_user_id", "is", null).limit(1),
        supabase.from("recurring_transactions").select("id, title, amount, next_due, frequency, active").eq("user_id", userId).eq("active", true).order("amount", { ascending: false }),
      ]);
      if (accountsResult.error) setMessage(accountsResult.error.message);
      if (categoriesResult.error) setMessage(categoriesResult.error.message);
      if (telegramResult.error) setMessage(telegramResult.error.message);
      setAccounts((accountsResult.data || []) as AccountRow[]);
      setCategories((categoriesResult.data || []) as CategoryRow[]);
      setTelegramConnected(Boolean(telegramResult.data && telegramResult.data.length > 0));
      setRecurringItems((recurringResult.data || []) as RecurringRow[]);
    };
    loadMasterData();
  }, []);

  // Load transactions with server-side date filter — re-runs when dates change
  useEffect(() => {
    const loadTransactions = async () => {
      setLoading(true);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setLoading(false);
        return;
      }
      const userId = userData.user.id;
      const txQuery = supabase
        .from("transactions")
        .select("id, type, amount, description, transaction_date, source, account_id, category_id, paid")
        .eq("user_id", userId);
      if (startDate) txQuery.gte("transaction_date", startDate);
      if (endDate) txQuery.lte("transaction_date", endDate);
      const transactionsResult = await txQuery
        .order("transaction_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (transactionsResult.error) setMessage(transactionsResult.error.message);
      setTransactions((transactionsResult.data || []) as TransactionRow[]);
      setLoading(false);
    };
    loadTransactions();
  }, [startDate, endDate]);

  const setPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    if (preset !== "custom") {
      const range = getPresetRange(preset);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const filtered = transactions;
  const periodLabel = periodPreset === "custom" ? "Personalizado" : getPresetRange(periodPreset).label;
  const totalBalance = useMemo(() => accounts.filter(a => a.type !== 'credit').reduce((sum, account) => sum + Number(account.current_balance || 0), 0), [accounts]);
  const income = useMemo(() => filtered.filter((transaction) => transaction.type === "income").reduce((sum, transaction) => sum + Number(transaction.amount), 0), [filtered]);
  const paidExpense = useMemo(() => filtered.filter((transaction) => transaction.type === "expense" && transaction.paid).reduce((sum, transaction) => sum + Number(transaction.amount), 0), [filtered]);
  const pendingExpense = useMemo(() => filtered.filter((transaction) => transaction.type === "expense" && !transaction.paid).reduce((sum, transaction) => sum + Number(transaction.amount), 0), [filtered]);
  const result = income - paidExpense;

  const carryOver = totalBalance - income + paidExpense;
  const totalAvailable = carryOver + income;
  const periodFinalBalance = totalAvailable - paidExpense;

  const expenseByCat = useMemo(() => categories.map((category) => ({
    name: category.name,
    color: category.color || "#64748b",
    value: filtered.filter((transaction) => transaction.category_id === category.id && transaction.type === "expense").reduce((sum, transaction) => sum + Number(transaction.amount), 0),
  })).filter((category) => category.value > 0).sort((a, b) => b.value - a.value).slice(0, 6), [categories, filtered]);

  const latestTransactions = useMemo(() => filtered.slice(0, 6), [filtered]);

  // Recurring items for this month
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const nextM = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const monthEnd = new Date(nextM.getTime() - 86400000).toISOString().slice(0, 10);
  const monthItems = recurringItems.filter(r => r.next_due >= monthStart && r.next_due <= monthEnd);
  const totalRecurring = monthItems.reduce((s, r) => s + Number(r.amount), 0);
  const top4 = [...recurringItems].slice(0, 4);

  return (
    <div className="space-y-5 max-w-full">
      {/* ── Telegram small dismissible notification ── */}
      {!telegramConnected && !telegramDismissed && (
        <div className="flex items-center gap-3 bg-sky-50 border border-sky-200 rounded-full px-5 py-2.5 text-sm">
          <Send className="w-4 h-4 text-sky-600 shrink-0" />
          <span className="text-sky-800 flex-1">
            Assistente Telegram não conectado.{" "}
            <Link to="/app/telegram" className="font-semibold underline underline-offset-2 hover:text-sky-900">Conectar agora</Link>
          </span>
          <button onClick={() => setTelegramDismissed(true)} className="text-sky-400 hover:text-sky-600 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {message && <div className="text-sm text-muted-foreground bg-white rounded-full px-5 py-2.5 border border-gray-200">{message}</div>}

      {/* ── Loading skeleton ── */}
      {loading && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-48 rounded-full" />
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <DashCard key={i}><Skeleton className="h-48 w-full rounded-xl" /></DashCard>
            ))}
          </div>
        </div>
      )}

      {/* ── Metric Pills Row ── */}
      <div className="flex flex-wrap gap-3">
        <MetricPill label="Saldo total" value={formatCurrency(totalBalance)} variant="blue" />
        <MetricPill label="Receitas" value={formatCurrency(income)} variant="green" />
        <MetricPill label="Despesas pagas" value={formatCurrency(paidExpense)} variant="blue" />
        <MetricPill label="Despesas pendentes" value={formatCurrency(pendingExpense)} variant="yellow" />
        <MetricPill label="Resultado" value={formatCurrency(result)} variant={result >= 0 ? "green" : "red"} />
      </div>

      {/* ── Compact Period Selector ── */}
      <div className="flex items-center gap-3 flex-wrap">
        <CalendarDays className="w-4 h-4 text-gray-400" />
        <select
          value={periodPreset}
          onChange={(event) => setPreset(event.target.value as PeriodPreset)}
          className="h-9 rounded-full border border-gray-200 bg-white px-4 text-sm font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
        >
          <option value="month">Mês atual</option>
          <option value="last_month">Mês anterior</option>
          <option value="7d">Últimos 7 dias</option>
          <option value="custom">Personalizado</option>
        </select>
        {periodPreset === "custom" && (
          <>
            <Input
              type="date"
              value={startDate}
              onChange={(event) => { setPeriodPreset("custom"); setStartDate(event.target.value); }}
              className="h-9 w-auto rounded-full text-sm"
            />
            <Input
              type="date"
              value={endDate}
              onChange={(event) => { setPeriodPreset("custom"); setEndDate(event.target.value); }}
              className="h-9 w-auto rounded-full text-sm"
            />
          </>
        )}
      </div>

      {/* ── Main Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">

        {/* Balanço do período */}
        <DashCard>
          <h3 className="font-semibold text-base mb-1">Balanço do período</h3>
          <p className="text-xs text-gray-400 mb-4">Inclui saldo remanescente de meses anteriores</p>
          <div className="space-y-2.5">
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-500">Saldo em conta</span>
              <span className={`text-sm font-medium ${carryOver === 0 ? "text-gray-400" : "text-gray-700"}`}>{formatCurrency(carryOver)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-emerald-600">+ Receitas</span>
              <span className="text-sm font-medium text-emerald-600">{formatCurrency(income)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm font-bold text-gray-800">= Total disponível</span>
              <span className="text-sm font-bold text-gray-800">{formatCurrency(totalAvailable)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-600">- Despesas pagas</span>
              <span className="text-sm font-medium text-gray-600">{formatCurrency(paidExpense)}</span>
            </div>
            <div className="border-t border-gray-100 my-1"></div>
            <div className="flex justify-between items-center">
              <span className="text-sm font-bold text-gray-800">= Saldo final</span>
              <span className={`text-2xl font-bold ${periodFinalBalance >= 0 ? "text-emerald-600" : "text-red-500"}`}>{formatCurrency(periodFinalBalance)}</span>
            </div>
          </div>
        </DashCard>

        {/* Despesas por categoria — Pie chart */}
        <DashCard>
          <h3 className="font-semibold text-base mb-1">Despesas por categoria</h3>
          <p className="text-xs text-gray-400 mb-4">{periodLabel}</p>
          {expenseByCat.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie data={expenseByCat} dataKey="value" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={2}>
                    {expenseByCat.map((item, index) => <Cell key={index} fill={item.color} />)}
                  </Pie>
                  <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "1px solid #e5e7eb" }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5 mt-4">
                {expenseByCat.slice(0, 4).map(category => (
                  <div key={category.name} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: category.color }}></div>
                      <span className="text-gray-500">{category.name}</span>
                    </div>
                    <span className="font-medium text-gray-700">{formatCurrency(category.value)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="h-[220px] rounded-2xl bg-gray-50 flex items-center justify-center text-center px-6">
              <p className="text-sm text-gray-400">Nenhuma despesa neste período.</p>
            </div>
          )}
        </DashCard>

        {/* Alertas + Recorrências */}
        <DashCard>
          <div className="flex items-center gap-2 mb-4">
            <div className="w-8 h-8 rounded-full bg-amber-50 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            </div>
            <h3 className="font-semibold text-base">Alertas</h3>
          </div>
          <div className="p-3 rounded-xl bg-amber-50/60 text-sm text-amber-800 mb-5">
            Você tem {formatCurrency(pendingExpense)} em despesas pendentes neste período.
          </div>

          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-blue-500" />
              <h4 className="font-semibold text-sm">Recorrências do mês</h4>
            </div>
            <Link to="/app/recurrences" className="text-xs text-blue-600 font-medium hover:underline">Ver todas</Link>
          </div>
          {monthItems.length > 0 ? (
            <>
              <div className="p-3 rounded-xl bg-blue-50/60 mb-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-gray-500">Total previsto</span>
                  <span className="font-bold text-sm text-gray-800">{formatCurrency(totalRecurring)}</span>
                </div>
              </div>
              <div className="space-y-1.5">
                {top4.map(r => (
                  <div key={r.id} className="flex items-center justify-between text-sm py-1.5">
                    <span className="text-gray-600">{r.title}</span>
                    <span className="font-semibold text-gray-800">{formatCurrency(Number(r.amount))}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="p-3 rounded-xl bg-gray-50 text-sm text-gray-400">Nenhuma recorrência ativa.</div>
          )}
        </DashCard>

        {/* Cash Flow — spans 2 columns */}
        <div className="md:col-span-2 xl:col-span-2">
          <CashFlowProjection />
        </div>

        {/* Últimas transações */}
        <DashCard className="xl:col-span-1 md:col-span-2 xl:row-span-1">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-base">Últimas transações</h3>
            <Link to="/app/transactions" className="text-xs text-blue-600 font-medium hover:underline">Ver todas</Link>
          </div>
          {latestTransactions.length > 0 ? (
            <div className="space-y-1">
              {latestTransactions.map(transaction => {
                const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
                return (
                  <div key={transaction.id} className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-gray-50 transition-colors">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center text-base shrink-0" style={{ backgroundColor: `${category?.color || "#64748b"}15` }}>
                      {category?.icon || "📌"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate text-gray-800">{transaction.description}</p>
                      <div className="flex items-center gap-1.5 text-[11px] text-gray-400">
                        <span>{category?.name || "Sem categoria"}</span>
                        <span>·</span>
                        <span>{formatDateShort(transaction.transaction_date)}</span>
                        <Badge variant="outline" className={`h-4 px-1.5 text-[10px] ${transaction.paid ? "border-emerald-300 text-emerald-600" : "border-amber-300 text-amber-600"}`}>
                          {transaction.paid ? "Pago" : "Pendente"}
                        </Badge>
                        {transaction.source === "telegram" && (
                          <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-sky-300 text-sky-600">
                            <Send className="w-2.5 h-2.5 mr-0.5" />TG
                          </Badge>
                        )}
                      </div>
                    </div>
                    <span className={`font-semibold text-sm shrink-0 ${transaction.type === "income" ? "text-emerald-600" : "text-gray-700"}`}>
                      {transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-gray-50 text-sm text-gray-400">Nenhuma transação neste período.</div>
          )}
        </DashCard>

        {/* Resumo Financeiro — spans 2 columns */}
        <div className="md:col-span-2 xl:col-span-2">
          <FinancialSummary />
        </div>

        {/* Financial Assistant */}
        <div className="md:col-span-2 xl:col-span-3">
          <FinancialAssistant />
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
