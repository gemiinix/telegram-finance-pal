import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowUpRight, Wallet, AlertTriangle, Send, CheckCircle2, Clock, CalendarDays, RefreshCw, HandCoins, TrendingDown } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { iso, startOfMonth, endOfMonth, getPresetRange, type PeriodPreset } from "@/lib/date-utils";
import { supabase } from "@/lib/supabase";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import CashFlowProjection from "@/components/CashFlowProjection";
import FinancialAssistant from "@/components/FinancialAssistant";
import FinancialSummary from "@/components/FinancialSummary";
import { Loan, LoanPayment, getLoans, getLoanPayments } from "@/lib/loans";

type AccountRow = { id: string; name: string; type: string | null; initial_balance: number | null; current_balance: number | null };
type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type TransactionRow = { id: string; type: "income" | "expense" | "transfer"; amount: number; description: string; transaction_date: string; source: string | null; account_id: string | null; category_id: string | null; paid: boolean | null };
type InvoiceAllocationRow = { transaction_id: string; amount: number };
type RecurringRow = { id: string; title: string; amount: number; next_due: string; frequency: string; active: boolean };

const formatDateShort = (date: string) => new Date(date).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

type StatCardProps = {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone: "primary" | "success" | "warning";
  subtitle: string;
};

const StatCard = ({ label, value, icon: Icon, tone, subtitle }: StatCardProps) => (
  <Card className="p-5 shadow-soft border-border">
    <div className="flex items-start justify-between mb-3">
      <div className={`w-10 h-10 rounded-full ${tone === "success" ? "bg-success-soft" : tone === "warning" ? "bg-warning-soft" : "bg-primary-soft"} flex items-center justify-center`}>
        <Icon className={`w-5 h-5 ${tone === "success" ? "text-success" : tone === "warning" ? "text-warning" : "text-primary"}`} />
      </div>
      <Badge variant="secondary" className="font-medium text-xs">{subtitle}</Badge>
    </div>
    <p className="text-xs text-muted-foreground font-medium">{label}</p>
    <p className="font-display text-2xl font-bold mt-1">{value}</p>
  </Card>
);

const Dashboard = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [invoiceAllocations, setInvoiceAllocations] = useState<InvoiceAllocationRow[]>([]);
  const [telegramConnected, setTelegramConnected] = useState(false);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("month");
  const [startDate, setStartDate] = useState(getPresetRange("month").start);
  const [endDate, setEndDate] = useState(getPresetRange("month").end);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [recurringItems, setRecurringItems] = useState<RecurringRow[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [allLoanPayments, setAllLoanPayments] = useState<LoanPayment[]>([]);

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

      // Load loans data
      try {
        const loanList = await getLoans();
        setLoans(loanList);
        const payments: LoanPayment[] = [];
        for (const loan of loanList) {
          const loanPayments = await getLoanPayments(loan.id);
          payments.push(...loanPayments);
        }
        setAllLoanPayments(payments);
      } catch (e) {
        console.error("Erro ao carregar empréstimos:", e);
      }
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
      const [transactionsResult, allocationsResult] = await Promise.all([
        txQuery.order("transaction_date", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("invoice_payment_allocations").select("transaction_id, amount").eq("user_id", userId),
      ]);
      if (transactionsResult.error) setMessage(transactionsResult.error.message);
      if (allocationsResult.error) setMessage(allocationsResult.error.message);
      setTransactions((transactionsResult.data || []) as TransactionRow[]);
      setInvoiceAllocations((allocationsResult.data || []) as InvoiceAllocationRow[]);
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
  // Since transactions are now server-side filtered, use them directly
  const filtered = transactions;
  const periodLabel = periodPreset === "custom" ? "Personalizado" : getPresetRange(periodPreset).label;
  const totalBalance = useMemo(() => accounts.filter(a => a.type !== 'credit').reduce((sum, account) => sum + Number(account.current_balance || 0), 0), [accounts]);
  const income = useMemo(() => filtered.filter((transaction) => transaction.type === "income").reduce((sum, transaction) => sum + Number(transaction.amount), 0), [filtered]);
  const allocatedByTransaction = useMemo(() => {
    const totals = new Map<string, number>();
    invoiceAllocations.forEach((allocation) => {
      totals.set(allocation.transaction_id, (totals.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0));
    });
    return totals;
  }, [invoiceAllocations]);
  const paidExpense = useMemo(() => filtered
    .filter((transaction) => transaction.type === "expense")
    .reduce((sum, transaction) => {
      const amount = Number(transaction.amount || 0);
      const allocated = allocatedByTransaction.get(transaction.id) || 0;
      const paidAmount = transaction.paid ? amount : Math.min(amount, allocated);
      return sum + paidAmount;
    }, 0), [filtered, allocatedByTransaction]);
  const pendingExpense = useMemo(() => filtered
    .filter((transaction) => transaction.type === "expense" && !transaction.paid)
    .reduce((sum, transaction) => {
      const amount = Number(transaction.amount || 0);
      const allocated = allocatedByTransaction.get(transaction.id) || 0;
      return sum + Math.max(0, amount - allocated);
    }, 0), [filtered, allocatedByTransaction]);
  const result = income - paidExpense;

  // Carry-over derivado do saldo real das contas (mantido atualizado pelo trigger)
  // carryOver = saldo atual - efeito líquido do período selecionado
  // Assim o saldo final sempre bate com o saldo real quando o período é "até hoje"
  const carryOver = totalBalance - income + paidExpense;
  const totalAvailable = carryOver + income;
  const periodFinalBalance = totalAvailable - paidExpense;

  const expenseByCat = useMemo(() => categories.map((category) => ({
    name: category.name,
    color: category.color || "#64748b",
    value: filtered.filter((transaction) => transaction.category_id === category.id && transaction.type === "expense").reduce((sum, transaction) => sum + Number(transaction.amount), 0),
  })).filter((category) => category.value > 0).sort((a, b) => b.value - a.value).slice(0, 6), [categories, filtered]);

  const latestTransactions = useMemo(() => filtered.slice(0, 6), [filtered]);

  return (
    <div className="space-y-6 max-w-full">
      {!telegramConnected && (
        <Link to="/app/telegram" className="block">
          <div className="rounded-2xl gradient-telegram p-5 text-telegram-foreground flex items-center gap-4 shadow-card hover:shadow-elevated transition-all">
            <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-sm"><Send className="w-5 h-5" /></div>
            <div className="flex-1"><p className="font-semibold">Assistente Telegram não conectado</p><p className="text-sm text-telegram-foreground/90">Conecte seu bot para registrar transações por mensagem.</p></div>
          </div>
        </Link>
      )}
      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">{message}</Card>}
      {loading && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} className="p-4 shadow-soft border-border">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-8 w-28 mt-2" />
                <Skeleton className="h-4 w-32 mt-2" />
              </Card>
            ))}
          </div>
          <Card className="p-4 shadow-soft border-border">
            <Skeleton className="h-4 w-24 mb-4" />
            <Skeleton className="h-48 w-full" />
          </Card>
        </div>
      )}

      <Card className="p-4 shadow-soft border-border">
        <div className="flex items-center gap-2 mb-3"><CalendarDays className="w-4 h-4 text-primary" /><h2 className="font-display font-bold">Período do dashboard</h2></div>
        <div className="grid md:grid-cols-3 gap-3">
          <div><Label className="text-xs">Período</Label><select value={periodPreset} onChange={(event) => setPreset(event.target.value as PeriodPreset)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"><option value="month">Mês atual</option><option value="last_month">Mês anterior</option><option value="7d">Últimos 7 dias</option><option value="custom">Personalizado</option></select></div>
          <div><Label className="text-xs">De</Label><Input type="date" value={startDate} onChange={(event) => { setPeriodPreset("custom"); setStartDate(event.target.value); }} className="mt-1.5" /></div>
          <div><Label className="text-xs">Até</Label><Input type="date" value={endDate} onChange={(event) => { setPeriodPreset("custom"); setEndDate(event.target.value); }} className="mt-1.5" /></div>
        </div>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Saldo total" value={formatCurrency(totalBalance)} icon={Wallet} tone="primary" subtitle="Atual" />
        <StatCard label="Receitas" value={formatCurrency(income)} icon={ArrowUpRight} tone="success" subtitle={periodLabel} />
        <StatCard label="Despesas pagas" value={formatCurrency(paidExpense)} icon={CheckCircle2} tone="success" subtitle="Pago" />
        <StatCard label="Despesas pendentes" value={formatCurrency(pendingExpense)} icon={Clock} tone="warning" subtitle="Pendente" />
      </div>

      {loans.length > 0 && (() => {
        const totalLoanDebt = loans.reduce((sum, l) => sum + l.current_balance, 0);
        const totalLoanDiscount = allLoanPayments.reduce((sum, p) => sum + p.discount, 0);
        const totalPaidInstallments = loans.reduce((sum, l) => sum + l.paid_installments, 0);
        const totalInstallments = loans.reduce((sum, l) => sum + l.installments, 0);
        return (
          <Card className="p-6 shadow-soft border-border rounded-xl bg-amber-50/50">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center">
                <HandCoins className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <h3 className="font-display font-bold">Empréstimos</h3>
                <p className="text-xs text-muted-foreground">{loans.length} empréstimo(s) ativo(s)</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div>
                <p className="text-xs text-muted-foreground">Dívida restante</p>
                <p className="font-display text-xl font-bold mt-1">{formatCurrency(totalLoanDebt)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Parcelas pagas</p>
                <p className="font-display text-xl font-bold mt-1">{totalPaidInstallments}/{totalInstallments}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground flex items-center gap-1"><TrendingDown className="w-3 h-3 text-success" />Descontos obtidos</p>
                <p className="font-display text-xl font-bold mt-1 text-success">{formatCurrency(totalLoanDiscount)}</p>
              </div>
            </div>
          </Card>
        );
      })()}

      <FinancialSummary />

      <CashFlowProjection />

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-6 shadow-soft border-border lg:col-span-2 rounded-xl">
          <div className="mb-4"><h3 className="font-display font-bold">Balanço do período</h3><p className="text-xs text-muted-foreground">Inclui saldo remanescente de meses anteriores</p></div>
          <div className="space-y-2">
            <div className="flex justify-between items-center py-1">
              <span className="text-sm text-muted-foreground">Saldo em conta</span>
              <span className={`text-sm font-medium ${carryOver === 0 ? "text-muted-foreground" : ""}`}>{formatCurrency(carryOver)}</span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-sm text-success">+ Receitas</span>
              <span className="text-sm font-medium text-success">{formatCurrency(income)}</span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-sm font-bold">= Total disponível</span>
              <span className="text-sm font-bold">{formatCurrency(totalAvailable)}</span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-sm text-foreground">- Despesas pagas</span>
              <span className="text-sm font-medium text-foreground">{formatCurrency(paidExpense)}</span>
            </div>
            <div className="border-t border-border my-2"></div>
            <div className="flex justify-between items-center py-1">
              <span className="text-sm font-bold">= Saldo final</span>
              <span className={`text-2xl font-bold font-display ${periodFinalBalance >= 0 ? "text-success" : "text-destructive"}`}>{formatCurrency(periodFinalBalance)}</span>
            </div>
          </div>
        </Card>
        <Card className="p-6 shadow-soft border-border"><h3 className="font-display font-bold mb-1">Despesas por categoria</h3><p className="text-xs text-muted-foreground mb-4">{periodLabel}</p>{expenseByCat.length > 0 ? <><ResponsiveContainer width="100%" height={160}><PieChart><Pie data={expenseByCat} dataKey="value" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={2}>{expenseByCat.map((item, index) => <Cell key={index} fill={item.color} />)}</Pie><Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} /></PieChart></ResponsiveContainer><div className="space-y-1.5 mt-4">{expenseByCat.slice(0, 4).map(category => <div key={category.name} className="flex items-center justify-between text-sm"><span className="text-muted-foreground">{category.name}</span><span className="font-medium">{formatCurrency(category.value)}</span></div>)}</div></> : <div className="h-[220px] rounded-2xl bg-secondary/50 flex items-center justify-center text-center px-6"><p className="text-sm text-muted-foreground">Nenhuma despesa neste período.</p></div>}</Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-6 shadow-soft border-border"><div className="flex items-center gap-2 mb-4"><div className="w-9 h-9 rounded-full bg-warning-soft flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-warning" /></div><h3 className="font-display font-bold">Alertas</h3></div><div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">Você tem {formatCurrency(pendingExpense)} em despesas pendentes neste período.</div></Card>
        {(() => { const now = new Date(); const monthStart = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`; const nextM = new Date(now.getFullYear(), now.getMonth()+1, 1); const monthEnd = new Date(nextM.getTime()-86400000).toISOString().slice(0,10); const monthItems = recurringItems.filter(r => r.next_due >= monthStart && r.next_due <= monthEnd); const totalRecurring = monthItems.reduce((s, r) => s + Number(r.amount), 0); const top4 = [...recurringItems].slice(0, 4); return (<Card className="p-6 shadow-soft border-border lg:col-span-2"><div className="flex items-center justify-between mb-4"><div className="flex items-center gap-2"><div className="w-9 h-9 rounded-full bg-primary-soft flex items-center justify-center"><RefreshCw className="w-4 h-4 text-primary" /></div><h3 className="font-display font-bold">Gastos recorrentes do mês</h3></div><Link to="/app/recurrences" className="text-xs text-primary font-medium hover:underline">Ver todas</Link></div>{monthItems.length > 0 ? (<><div className="p-4 rounded-xl bg-secondary/50 mb-3"><div className="flex justify-between items-center"><span className="text-sm text-muted-foreground">Total previsto este mês</span><span className="font-display font-bold text-lg">{formatCurrency(totalRecurring)}</span></div></div><div className="space-y-2">{top4.map(r => (<div key={r.id} className="flex items-center justify-between text-sm p-2 rounded-lg hover:bg-secondary transition-colors"><div className="flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5 text-muted-foreground" /><span className="font-medium">{r.title}</span></div><span className="font-semibold">{formatCurrency(Number(r.amount))}</span></div>))}</div></>) : (<div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">Nenhuma recorrência ativa para este mês.</div>)}</Card>); })()}
        <Card className="p-6 shadow-soft border-border lg:col-span-2"><div className="flex items-center justify-between mb-4"><h3 className="font-display font-bold">Últimas transações do período</h3><Link to="/app/transactions" className="text-xs text-primary font-medium hover:underline">Ver todas</Link></div>{latestTransactions.length > 0 ? <div className="space-y-1">{latestTransactions.map(transaction => { const category = transaction.category_id ? categoryById.get(transaction.category_id) : null; return <div key={transaction.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-secondary transition-colors"><div className="w-10 h-10 rounded-full flex items-center justify-center text-lg" style={{ backgroundColor: `${category?.color || "#64748b"}20` }}>{category?.icon || "📌"}</div><div className="flex-1 min-w-0"><p className="text-sm font-medium truncate">{transaction.description}</p><div className="flex items-center gap-2 text-xs text-muted-foreground"><span>{category?.name || "Sem categoria"}</span><span>·</span><span>{formatDateShort(transaction.transaction_date)}</span><Badge variant="outline" className={`h-4 px-1.5 text-[10px] ${transaction.paid ? "border-success text-success" : "border-warning text-warning"}`}>{transaction.paid ? "Pago" : (allocatedByTransaction.get(transaction.id) || 0) > 0 ? "Parcial" : "Pendente"}</Badge>{transaction.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram"><Send className="w-2.5 h-2.5 mr-0.5" />TG</Badge>}</div></div><span className={`font-semibold text-sm ${transaction.type === "income" ? "text-success" : "text-foreground"}`}>{transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}</span></div>; })}</div> : <div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">Nenhuma transação neste período.</div>}</Card>
      </div>

      <FinancialAssistant />
    </div>
  );
};

export default Dashboard;
