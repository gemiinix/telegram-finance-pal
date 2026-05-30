import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, ArrowDownRight, Wallet, TrendingUp, AlertTriangle, Send } from "lucide-react";
import { transactions, accounts, categories, formatCurrency, formatDate, getCategory } from "@/lib/mock-data";
import { LineChart, Line, ResponsiveContainer, XAxis, YAxis, Tooltip, PieChart, Pie, Cell } from "recharts";

const Dashboard = () => {
  const totalBalance = accounts.reduce((s, a) => s + a.balance, 0);
  const monthIncome = transactions.filter(t => t.type === "income").reduce((s, t) => s + t.amount, 0);
  const monthExpense = transactions.filter(t => t.type === "expense").reduce((s, t) => s + t.amount, 0);
  const result = monthIncome - monthExpense;
  const hasTransactions = transactions.length > 0;
  const hasAccounts = accounts.length > 0;

  const expenseByCat = categories.map(c => ({
    name: c.name, color: c.color,
    value: transactions.filter(t => t.categoryId === c.id && t.type === "expense").reduce((s, t) => s + t.amount, 0),
  })).filter(c => c.value > 0).sort((a, b) => b.value - a.value).slice(0, 6);

  const evolution = [
    { month: "Jan", balance: 0 },
    { month: "Fev", balance: 0 },
    { month: "Mar", balance: 0 },
    { month: "Abr", balance: 0 },
    { month: "Mai", balance: 0 },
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
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-sm">
            <Send className="w-5 h-5" />
          </div>
          <div className="flex-1">
            <p className="font-semibold">Assistente Telegram não conectado</p>
            <p className="text-sm text-telegram-foreground/90">Conecte seu bot para registrar transações por mensagem.</p>
          </div>
        </div>
      </Link>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-5 shadow-soft border-border">
            <div className="flex items-start justify-between mb-3">
              <div className={`w-10 h-10 rounded-xl bg-${c.color}-soft flex items-center justify-center`}>
                <c.icon className={`w-5 h-5 text-${c.color}`} />
              </div>
              <Badge variant="secondary" className="font-medium text-xs">{c.trend}</Badge>
            </div>
            <p className="text-xs text-muted-foreground font-medium">{c.label}</p>
            <p className="font-display text-2xl font-bold mt-1">{c.value}</p>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-6 shadow-soft border-border lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display font-bold">Evolução do saldo</h3>
              <p className="text-xs text-muted-foreground">Será preenchido quando houver dados reais</p>
            </div>
          </div>
          {hasTransactions || hasAccounts ? (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={evolution}>
                <XAxis dataKey="month" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={v => `R$${(Number(v)/1000).toFixed(0)}k`} />
                <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)", boxShadow: "0 8px 24px hsl(222 30% 20% / 0.08)" }} formatter={(v: number) => formatCurrency(v)} />
                <Line type="monotone" dataKey="balance" stroke="hsl(222 80% 56%)" strokeWidth={3} dot={{ fill: "hsl(222 80% 56%)", r: 4 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[240px] rounded-2xl bg-secondary/50 flex items-center justify-center text-center px-6">
              <p className="text-sm text-muted-foreground">Nenhuma movimentação registrada ainda. Crie uma conta ou lance sua primeira transação.</p>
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
                    {expenseByCat.map((e, i) => <Cell key={i} fill={e.color} />)}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5 mt-4">
                {expenseByCat.slice(0, 4).map(c => (
                  <div key={c.name} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                      <span className="text-muted-foreground">{c.name}</span>
                    </div>
                    <span className="font-medium">{formatCurrency(c.value)}</span>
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
            <div className="w-9 h-9 rounded-lg bg-warning-soft flex items-center justify-center">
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
          {transactions.length > 0 ? (
            <div className="space-y-1">
              {transactions.slice(0, 6).map(t => {
                const cat = getCategory(t.categoryId);
                return (
                  <div key={t.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-secondary transition-colors">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg" style={{ backgroundColor: `${cat?.color}20` }}>
                      {cat?.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{t.description}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>{cat?.name}</span>
                        <span>·</span>
                        <span>{formatDate(t.date)}</span>
                        {t.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram"><Send className="w-2.5 h-2.5 mr-0.5" />TG</Badge>}
                      </div>
                    </div>
                    <span className={`font-semibold text-sm ${t.type === "income" ? "text-success" : "text-foreground"}`}>
                      {t.type === "income" ? "+" : "-"}{formatCurrency(t.amount)}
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
