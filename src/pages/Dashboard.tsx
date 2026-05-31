import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, ArrowDownRight, Wallet, TrendingUp, AlertTriangle, Send } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, PieChart, Pie, Cell } from "recharts";

type AccountRow = { id: string; name: string; current_balance: number | null };
type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type TransactionRow = {
  id: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  description: string;
  transaction_date: string;
  source: string | null;
  account_id: string | null;
  category_id: string | null;
};

const formatDate = (date: string) => new Date(date).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

const Dashboard = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      setMessage("");

      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setMessage("Faça login novamente para carregar o dashboard.");
        setLoading(false);
        return;
      }

      const userId = userData.user.id;
      const [accountsResult, categoriesResult, transactionsResult] = await Promise.all([
        supabase.from("accounts").select("id, name, current_balance").eq("user_id", userId),
        supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId),
        supabase.from("transactions").select("id, type, amount, description, transaction_date, source, account_id, category_id").eq("user_id", userId).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }),
      ]);

      if (accountsResult.error) setMessage(accountsResult.error.message);
      if (categoriesResult.error) setMessage(categoriesResult.error.message);
      if (transactionsResult.error) setMessage(transactionsResult.error.message);

      setAccounts((accountsResult.data || []) as AccountRow[]);
      setCategories((categoriesResult.data || []) as CategoryRow[]);
      setTransactions((transactionsResult.data || []) as TransactionRow[]);
      setLoading(false);
    };

    loadData();
  }, []);

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);

  const currentMonth = new Date().getMonth();
  const currentYear = new Date().getFullYear();
  const currentMonthTransactions = transactions.filter((transaction) => {
    const date = new Date(transaction.transaction_date);
    return date.getMonth() === currentMonth && date.getFullYear() === currentYear;
  });

  const totalBalance = accounts.reduce((sum, account) => sum + Number(account.current_balance || 0), 0);
  const monthIncome = currentMonthTransactions.filter((transaction) => transaction.type === "income").reduce((sum, transaction) => sum + Number(transaction.amount), 0);
  const monthExpense = currentMonthTransactions.filter((transaction) => transaction.type === "expense").reduce((sum, transaction) => sum + Number(transaction.amount), 0);
  const result = monthIncome - monthExpense;
  const hasTransactions = transactions.length > 0;
  const hasAccounts = accounts.length > 0;

  const expenseByCat = categories
    .map((category) => ({
      name: category.name,
      color: category.color || "#64748b",
      value: currentMonthTransactions
        .filter((transaction) => transaction.category_id === category.id && transaction.type === "expense")
        .reduce((sum, transaction) => sum + Number(transaction.amount), 0),
    }))
    .filter((category) => category.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);

  const latestTransactions = transactions.slice(0, 6);

  const evolution = [
    { month: "Atual", balance: totalBalance },
  ];

  const cards = [
    { label: "Saldo total", value: formatCurrency(totalBalance), icon: Wallet, color: "primary", trend: hasAccounts ? "Atual" : "Sem contas" },
    { label: "Receitas do mês", value: formatCurrency(monthIncome), icon: ArrowUpRight, color: "success", trend: hasTransactions ? "Atual" : "Sem dados" },
    { label: "Despesas do mês", value: formatCurrency(monthExpense), icon: ArrowDownRight, color: "destructive", trend: hasTransactions ? "Atual" : "Sem dados" },
    { label: "Resultado", value: formatCurrency(result), icon: TrendingUp, color: result >= 0 ? "success" : "destructive", trend: hasTransactions ? (result >= 0 ? "Positivo" : "Negativo") : "Sem dados" },
  ];

  return (
    <div className="space-y-6 max-w-7xl">
      <Link to="/app/telegram" className="block">
        <div className="rounded-2xl gradient-telegram p-5 text-telegram-foreground flex items-center gap-4 shadow-card hover:shadow-elevated transition-all">
          <div className="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-sm">
            <Send className="w-5 h-5" />
          </div>
          <div className="flex-1">
            <p className="font-semibold">Assistente Telegram não conectado</p>
            <p className="text-sm text-telegram-foreground/90">Conecte seu bot para registrar transações por mensagem.</p>
          </div>
        </div>
      </Link>

      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">{message}</Card>}
      {loading && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">Carregando dashboard...</Card>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <Card key={card.label} className="p-5 shadow-soft border-border">
            <div className="flex items-start justify-between mb-3">
              <div className={`w-10 h-10 rounded-full bg-${card.color}-soft flex items-center justify-center`}>
                <card.icon className={`w-5 h-5 text-${card.color}`} />
              </div>
              <Badge variant="secondary" className="font-medium text-xs">{card.trend}</Badge>
            </div>
            <p className="text-xs text-muted-foreground font-medium">{card.label}</p>
            <p className="font-display text-2xl font-bold mt-1">{card.value}</p>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-6 shadow-soft border-border lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-bold">Saldo atual</h3>
              <p className="text-xs text-muted-foreground">Baseado nas contas cadastradas</p>
            </div>
          </div>
          {hasAccounts ? (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={evolution}>
                <XAxis dataKey="month" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={value => formatCurrency(Number(value))} />
                <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} formatter={(value: number) => formatCurrency(value)} />
                <Line type="monotone" dataKey="balance" stroke="hsl(222 80% 56%)" strokeWidth={3} dot={{ fill: "hsl(222 80% 56%)", r: 4 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] rounded-2xl bg-secondary/50 flex items-center justify-center text-center px-6">
              <p className="text-sm text-muted-foreground">Crie uma conta para começar.</p>
            </div>
          )}
        </Card>

        <Card className="p-6 shadow-soft border-border">
          <h3 className="font-display font-bold mb-1">Despesas por categoria</h3>
          <p className="text-xs text-muted-foreground mb-4">Este mês</p>
          {expenseByCat.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={160}>
                <PieChart>
                  <Pie data={expenseByCat} dataKey="value" cx="50%" cy="50%" innerRadius={45} outerRadius={70} paddingAngle={2}>
                    {expenseByCat.map((item, index) => <Cell key={index} fill={item.color} />)}
                  </Pie>
                  <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5 mt-4">
                {expenseByCat.slice(0, 4).map(category => (
                  <div key={category.name} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: category.color }} />
                      <span className="text-muted-foreground">{category.name}</span>
                    </div>
                    <span className="font-medium">{formatCurrency(category.value)}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="h-[220px] rounded-2xl bg-secondary/50 flex items-center justify-center text-center px-6">
              <p className="text-sm text-muted-foreground">Nenhuma despesa cadastrada ainda.</p>
            </div>
          )}
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-6 shadow-soft border-border">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-9 h-9 rounded-full bg-warning-soft flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-warning" />
            </div>
            <h3 className="font-display font-bold">Alertas</h3>
          </div>
          <div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">
            Nenhum alerta por enquanto. Os alertas aparecerão quando houver orçamentos, metas ou movimentações reais.
          </div>
        </Card>

        <Card className="p-6 shadow-soft border-border lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold">Últimas transações</h3>
            <Link to="/app/transactions" className="text-xs text-primary font-medium hover:underline">Ver todas</Link>
          </div>
          {latestTransactions.length > 0 ? (
            <div className="space-y-1">
              {latestTransactions.map(transaction => {
                const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
                return (
                  <div key={transaction.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-secondary transition-colors">
                    <div className="w-10 h-10 rounded-full flex items-center justify-center text-lg" style={{ backgroundColor: `${category?.color || "#64748b"}20` }}>
                      {category?.icon || "📌"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{transaction.description}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{category?.name || "Sem categoria"}</span>
                        <span>·</span>
                        <span>{formatDate(transaction.transaction_date)}</span>
                        {transaction.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram"><Send className="w-2.5 h-2.5 mr-0.5" />TG</Badge>}
                      </div>
                    </div>
                    <span className={`font-semibold text-sm ${transaction.type === "income" ? "text-success" : "text-foreground"}`}>
                      {transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">
              Nenhuma transação cadastrada ainda.
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
