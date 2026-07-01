import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { ArrowUpRight, Wallet, AlertTriangle, Send, CheckCircle2, Clock, CalendarDays, RefreshCw, X, TrendingUp, TrendingDown } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { iso, startOfMonth, endOfMonth, getPresetRange, type PeriodPreset } from "@/lib/date-utils";
import { supabase } from "@/lib/supabase";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";
import CashFlowProjection from "@/components/CashFlowProjection";
import FinancialAssistant from "@/components/FinancialAssistant";
import FinancialSummary from "@/components/FinancialSummary";

type AccountRow = { id: string; name: string; type: string | null; initial_balance: number | null; current_balance: number | null };
type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type TransactionRow = { id: string; type: "income" | "expense" | "transfer"; amount: number; description: string; transaction_date: string; source: string | null; account_id: string | null; category_id: string | null; paid: boolean | null };
type RecurringRow = { id: string; title: string; amount: number; next_due: string; frequency: string; active: boolean };

const formatDateShort = (date: string) => new Date(date).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

/* ── Top Metric Card (small, with icon circle + title + big value) ── */
const MetricCard = ({ label, value, icon: Icon, color, bgColor }: {
  label: string; value: string; icon: React.ElementType; color: string; bgColor: string;
}) => (
  <div className="bg-white rounded-[18px] shadow-[0_2px_12px_rgba(0,0,0,0.06)] p-4 flex items-center gap-3 min-w-0">
    <div className={`w-10 h-10 rounded-full ${bgColor} flex items-center justify-center shrink-0`}>
      <Icon className={`w-5 h-5 ${color}`} />
    </div>
    <div className="min-w-0">
      <p className="text-[11px] text-gray-400 font-medium uppercase tracking-wide truncate">{label}</p>
      <p className="text-lg font-bold text-gray-800 truncate">{value}</p>
    </div>
  </div>
);

/* ── Dashboard Card wrapper ── */
const DashCard = ({ children, className = "", title, subtitle }: {
  children: React.ReactNode; className?: string; title?: string; subtitle?: string;
}) => (
  <div className={`bg-white rounded-[18px] shadow-[0_2px_12px_rgba(0,0,0,0.06)] p-5 ${className}`}>
    {title && (
      <div className="mb-4">
        <h3 className="text-[15px] font-semibold text-gray-800">{title}</h3>
        {subtitle && <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>}
      </div>
    )}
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

  useEffect(() => {
    const loadMasterData = async () => {
      setMessage("");
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setMessage("Faça login novamente para carregar o dashboard."); setLoading(false); return; }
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

  useEffect(() => {
    const loadTransactions = async () => {
      setLoading(true);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { setLoading(false); return; }
      const userId = userData.user.id;
      const txQuery = supabase.from("transactions").select("id, type, amount, description, transaction_date, source, account_id, category_id, paid").eq("user_id", userId);
      if (startDate) txQuery.gte("transaction_date", startDate);
      if (endDate) txQuery.lte("transaction_date", endDate);
      const transactionsResult = await txQuery.order("transaction_date", { ascending: false }).order("created_at", { ascending: false });
      if (transactionsResult.error) setMessage(transactionsResult.error.message);
      setTransactions((transactionsResult.data || []) as TransactionRow[]);
      setLoading(false);
    };
    loadTransactions();
  }, [startDate, endDate]);

  const setPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    if (preset !== "custom") { const range = getPresetRange(preset); setStartDate(range.start); setEndDate(range.end); }
  };

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const filtered = transactions;
  const periodLabel = periodPreset === "custom" ? "Personalizado" : getPresetRange(periodPreset).label;
  const totalBalance = useMemo(() => accounts.filter(a => a.type !== 'credit').reduce((sum, account) => sum + Number(account.current_balance || 0), 0), [accounts]);
  const income = useMemo(() => filtered.filter((t) => t.type === "income").reduce((sum, t) => sum + Number(t.amount), 0), [filtered]);
  const paidExpense = useMemo(() => filtered.filter((t) => t.type === "expense" && t.paid).reduce((sum, t) => sum + Number(t.amount), 0), [filtered]);
  const pendingExpense = useMemo(() => filtered.filter((t) => t.type === "expense" && !t.paid).reduce((sum, t) => sum + Number(t.amount), 0), [filtered]);
  const result = income - paidExpense;
  const carryOver = totalBalance - income + paidExpense;
  const totalAvailable = carryOver + income;
  const periodFinalBalance = totalAvailable - paidExpense;

  const expenseByCat = useMemo(() => categories.map((category) => ({
    name: category.name,
    color: category.color || "#64748b",
    value: filtered.filter((t) => t.category_id === category.id && t.type === "expense").reduce((sum, t) => sum + Number(t.amount), 0),
  })).filter((c) => c.value > 0).sort((a, b) => b.value - a.value).slice(0, 6), [categories, filtered]);

  const latestTransactions = useMemo(() => filtered.slice(0, 5), [filtered]);

  // Expense by category for bar chart (top 5)
  const expenseBarData = useMemo(() => expenseByCat.slice(0, 5).map(c => ({
    name: c.name.length > 10 ? c.name.slice(0, 10) + '…' : c.name,
    value: c.value,
    fill: c.color,
  })), [expenseByCat]);

  // Income vs Expense for comparison
  const comparisonData = useMemo(() => [
    { name: "Receitas", value: income, fill: "#10B981" },
    { name: "Despesas", value: paidExpense + pendingExpense, fill: "#2563EB" },
  ], [income, paidExpense, pendingExpense]);

  // Recurring items
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const nextM = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const monthEnd = new Date(nextM.getTime() - 86400000).toISOString().slice(0, 10);
  const monthItems = recurringItems.filter(r => r.next_due >= monthStart && r.next_due <= monthEnd);
  const totalRecurring = monthItems.reduce((s, r) => s + Number(r.amount), 0);
  const top4 = [...recurringItems].slice(0, 4);

  const totalExpense = paidExpense + pendingExpense;
  const expensePercent = income > 0 ? Math.round((totalExpense / income) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* ── Telegram notification (compact) ── */}
      {!telegramConnected && !telegramDismissed && (
        <div className="flex items-center gap-3 bg-sky-50 rounded-[14px] px-4 py-2.5 text-sm">
          <Send className="w-4 h-4 text-sky-600 shrink-0" />
          <span className="text-sky-700 flex-1">
            Telegram não conectado.{" "}
            <Link to="/app/telegram" className="font-semibold underline underline-offset-2 hover:text-sky-900">Conectar</Link>
          </span>
          <button onClick={() => setTelegramDismissed(true)} className="text-sky-400 hover:text-sky-600"><X className="w-4 h-4" /></button>
        </div>
      )}

      {message && <div className="text-sm text-red-600 bg-red-50 rounded-[14px] px-4 py-2.5">{message}</div>}

      {/* ── Loading ── */}
      {loading && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[72px] rounded-[18px]" />)}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[240px] rounded-[18px]" />)}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════
          TOP: Metric Cards Row (like SeeSale colored badges)
         ══════════════════════════════════════════════════════ */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <MetricCard label="Saldo total" value={formatCurrency(totalBalance)} icon={Wallet} color="text-blue-600" bgColor="bg-blue-100" />
        <MetricCard label="Receitas" value={formatCurrency(income)} icon={TrendingUp} color="text-emerald-600" bgColor="bg-emerald-100" />
        <MetricCard label="Despesas pagas" value={formatCurrency(paidExpense)} icon={CheckCircle2} color="text-blue-600" bgColor="bg-blue-100" />
        <MetricCard label="Pendentes" value={formatCurrency(pendingExpense)} icon={Clock} color="text-amber-600" bgColor="bg-amber-100" />
        <MetricCard label="Resultado" value={formatCurrency(result)} icon={result >= 0 ? TrendingUp : TrendingDown} color={result >= 0 ? "text-emerald-600" : "text-red-600"} bgColor={result >= 0 ? "bg-emerald-100" : "bg-red-100"} />
      </div>

      {/* ── Period selector (compact inline) ── */}
      <div className="flex items-center gap-3 flex-wrap">
        <CalendarDays className="w-4 h-4 text-gray-400" />
        <select
          value={periodPreset}
          onChange={(e) => setPreset(e.target.value as PeriodPreset)}
          className="h-9 rounded-full border border-gray-200 bg-white px-4 text-sm font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-200"
        >
          <option value="month">Mês atual</option>
          <option value="last_month">Mês anterior</option>
          <option value="7d">Últimos 7 dias</option>
          <option value="custom">Personalizado</option>
        </select>
        {periodPreset === "custom" && (
          <>
            <Input type="date" value={startDate} onChange={(e) => { setPeriodPreset("custom"); setStartDate(e.target.value); }} className="h-9 w-[155px] rounded-full text-sm px-3" />
            <span className="text-gray-400 text-sm">até</span>
            <Input type="date" value={endDate} onChange={(e) => { setPeriodPreset("custom"); setEndDate(e.target.value); }} className="h-9 w-[155px] rounded-full text-sm px-3" />
          </>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════
          MAIN GRID: Charts & Data Cards (SeeSale style)
         ══════════════════════════════════════════════════════ */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">

        {/* ── Bar Chart: Despesas por Categoria ── */}
        <DashCard title="Despesas por categoria" subtitle={periodLabel}>
          {expenseBarData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={expenseBarData} margin={{ top: 5, right: 5, left: -15, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} tickFormatter={(v: number) => v >= 1000 ? `${(v/1000).toFixed(0)}k` : String(v)} />
                <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }} />
                <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={40}>
                  {expenseBarData.map((entry, i) => <Cell key={i} fill={i % 2 === 0 ? "#2563EB" : "#FBBF24"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[200px] rounded-xl bg-gray-50 flex items-center justify-center">
              <p className="text-sm text-gray-400">Nenhuma despesa registrada.</p>
            </div>
          )}
        </DashCard>

        {/* ── Donut Chart: Receitas vs Despesas ── */}
        <DashCard title="Receitas vs Despesas" subtitle={periodLabel}>
          <div className="flex items-center justify-center relative" style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={comparisonData} dataKey="value" cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={3} startAngle={90} endAngle={-270}>
                  {comparisonData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                </Pie>
                <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-center">
                <p className="text-2xl font-bold text-gray-800">{expensePercent}%</p>
                <p className="text-[10px] text-gray-400">comprometido</p>
              </div>
            </div>
          </div>
          <div className="flex justify-center gap-6 mt-2">
            <div className="flex items-center gap-2 text-sm"><div className="w-3 h-3 rounded-full bg-[#10B981]" /><span className="text-gray-500">Receitas</span></div>
            <div className="flex items-center gap-2 text-sm"><div className="w-3 h-3 rounded-full bg-[#2563EB]" /><span className="text-gray-500">Despesas</span></div>
          </div>
        </DashCard>

        {/* ── Balanço do período ── */}
        <DashCard title="Balanço do período" subtitle="Inclui saldo de meses anteriores">
          <div className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-sm text-gray-500">Saldo em conta</span>
              <span className="text-sm font-medium text-gray-700">{formatCurrency(carryOver)}</span>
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
              <span className="text-sm text-gray-500">- Despesas pagas</span>
              <span className="text-sm font-medium text-gray-600">{formatCurrency(paidExpense)}</span>
            </div>
            <div className="border-t border-gray-100 my-1" />
            <div className="flex justify-between items-center">
              <span className="text-sm font-bold text-gray-800">= Saldo final</span>
              <span className={`text-xl font-bold ${periodFinalBalance >= 0 ? "text-emerald-600" : "text-red-500"}`}>{formatCurrency(periodFinalBalance)}</span>
            </div>
          </div>
        </DashCard>

        {/* ── Pie Chart: Distribuição por categoria ── */}
        <DashCard title="Distribuição de despesas" subtitle="Por categoria">
          {expenseByCat.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie data={expenseByCat} dataKey="value" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={2}>
                    {expenseByCat.map((item, index) => <Cell key={index} fill={item.color} />)}
                  </Pie>
                  <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "none", boxShadow: "0 4px 12px rgba(0,0,0,0.08)" }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-2 mt-3">
                {expenseByCat.slice(0, 5).map(c => (
                  <div key={c.name} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="text-gray-500 truncate">{c.name}</span>
                    </div>
                    <span className="font-medium text-gray-700">{formatCurrency(c.value)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="h-[200px] rounded-xl bg-gray-50 flex items-center justify-center">
              <p className="text-sm text-gray-400">Sem despesas no período.</p>
            </div>
          )}
        </DashCard>

        {/* ── Últimas transações ── */}
        <DashCard title="Últimas transações" className="xl:row-span-1">
          {latestTransactions.length > 0 ? (
            <div className="space-y-1">
              {latestTransactions.map(tx => {
                const cat = tx.category_id ? categoryById.get(tx.category_id) : null;
                return (
                  <div key={tx.id} className="flex items-center gap-3 py-2 px-2 rounded-xl hover:bg-gray-50 transition-colors">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm shrink-0" style={{ backgroundColor: `${cat?.color || "#64748b"}18` }}>
                      {cat?.icon || "📌"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate text-gray-800">{tx.description}</p>
                      <p className="text-[11px] text-gray-400">{cat?.name || "Sem categoria"} · {formatDateShort(tx.transaction_date)}</p>
                    </div>
                    <span className={`font-semibold text-sm shrink-0 ${tx.type === "income" ? "text-emerald-600" : "text-gray-700"}`}>
                      {tx.type === "income" ? "+" : "-"}{formatCurrency(Number(tx.amount))}
                    </span>
                  </div>
                );
              })}
              <Link to="/app/transactions" className="block text-center text-xs text-blue-600 font-medium pt-2 hover:underline">Ver todas →</Link>
            </div>
          ) : (
            <div className="h-[160px] rounded-xl bg-gray-50 flex items-center justify-center">
              <p className="text-sm text-gray-400">Nenhuma transação.</p>
            </div>
          )}
        </DashCard>

        {/* ── Alertas + Recorrências ── */}
        <DashCard>
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
            </div>
            <h3 className="text-[15px] font-semibold text-gray-800">Alertas</h3>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 text-sm text-amber-800 mb-4">
            {formatCurrency(pendingExpense)} em despesas pendentes.
          </div>

          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-blue-500" />
              <h4 className="text-sm font-semibold text-gray-700">Recorrências</h4>
            </div>
            <Link to="/app/recurrences" className="text-xs text-blue-600 font-medium hover:underline">Ver todas</Link>
          </div>
          {top4.length > 0 ? (
            <div className="space-y-2">
              {top4.map(r => (
                <div key={r.id} className="flex items-center justify-between text-sm py-1">
                  <span className="text-gray-500 truncate">{r.title}</span>
                  <span className="font-semibold text-gray-700">{formatCurrency(Number(r.amount))}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-gray-50 text-sm text-gray-400">Nenhuma recorrência ativa.</div>
          )}
        </DashCard>

        {/* ── Cash Flow Projection (spans 2 cols on xl) ── */}
        <div className="xl:col-span-2">
          <CashFlowProjection />
        </div>

        {/* ── Financial Summary ── */}
        <div className="xl:col-span-1">
          <FinancialSummary />
        </div>

        {/* ── Financial Assistant (full width) ── */}
        <div className="xl:col-span-3 md:col-span-2">
          <FinancialAssistant />
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
