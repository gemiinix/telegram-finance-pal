import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Download, Send } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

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

const Reports = () => {
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      setMessage("");

      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setMessage("Faça login novamente para carregar seus relatórios.");
        setLoading(false);
        return;
      }

      const userId = userData.user.id;
      const [categoriesResult, transactionsResult] = await Promise.all([
        supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId),
        supabase.from("transactions").select("id, type, amount, description, transaction_date, source, account_id, category_id").eq("user_id", userId).order("transaction_date", { ascending: false }),
      ]);

      if (categoriesResult.error) setMessage(categoriesResult.error.message);
      if (transactionsResult.error) setMessage(transactionsResult.error.message);

      setCategories((categoriesResult.data || []) as CategoryRow[]);
      setTransactions((transactionsResult.data || []) as TransactionRow[]);
      setLoading(false);
    };

    loadData();
  }, []);

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);

  const incomeTotal = transactions
    .filter((transaction) => transaction.type === "income")
    .reduce((sum, transaction) => sum + Number(transaction.amount), 0);

  const expenseTotal = transactions
    .filter((transaction) => transaction.type === "expense")
    .reduce((sum, transaction) => sum + Number(transaction.amount), 0);

  const balance = incomeTotal - expenseTotal;

  const byCat = categories
    .map((category) => ({
      name: category.name,
      value: transactions
        .filter((transaction) => transaction.category_id === category.id && transaction.type === "expense")
        .reduce((sum, transaction) => sum + Number(transaction.amount), 0),
      color: category.color || "#64748b",
    }))
    .filter((category) => category.value > 0)
    .sort((a, b) => b.value - a.value);

  const tgCount = transactions.filter((transaction) => transaction.source === "telegram").length;
  const tgTotal = transactions
    .filter((transaction) => transaction.source === "telegram")
    .reduce((sum, transaction) => sum + Number(transaction.amount), 0);

  const exportCsv = () => {
    const header = ["Data", "Tipo", "Descrição", "Categoria", "Valor", "Origem"];
    const rows = transactions.map((transaction) => {
      const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
      return [
        transaction.transaction_date,
        transaction.type,
        transaction.description,
        category?.name || "",
        String(transaction.amount).replace(".", ","),
        transaction.source || "manual",
      ];
    });

    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";"))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "transacoes.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex justify-between items-center">
        <p className="text-muted-foreground text-sm">Análise detalhada das suas finanças</p>
        <Button variant="outline" onClick={exportCsv} disabled={transactions.length === 0}>
          <Download className="w-4 h-4 mr-2" /> Exportar CSV
        </Button>
      </div>

      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">{message}</Card>}
      {loading && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">Carregando relatórios...</Card>}

      <div className="grid md:grid-cols-4 gap-4">
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground">Total de transações</p>
          <p className="font-display text-3xl font-bold mt-1">{transactions.length}</p>
        </Card>
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground">Receitas</p>
          <p className="font-display text-3xl font-bold mt-1 text-success">{formatCurrency(incomeTotal)}</p>
        </Card>
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground">Despesas</p>
          <p className="font-display text-3xl font-bold mt-1">{formatCurrency(expenseTotal)}</p>
        </Card>
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground">Resultado</p>
          <p className={`font-display text-3xl font-bold mt-1 ${balance >= 0 ? "text-success" : "text-destructive"}`}>{formatCurrency(balance)}</p>
        </Card>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground flex items-center gap-1"><Send className="w-3 h-3 text-telegram" /> Via Telegram</p>
          <p className="font-display text-3xl font-bold mt-1">{tgCount}</p>
          <p className="text-xs text-muted-foreground mt-1">{formatCurrency(tgTotal)} movimentados</p>
        </Card>
        <Card className="p-5 shadow-soft border-border md:col-span-2">
          <p className="text-xs text-muted-foreground">Categoria principal de despesa</p>
          <p className="font-display text-xl font-bold mt-1">{byCat[0]?.name || "Nenhuma despesa"}</p>
          <p className="text-xs text-muted-foreground mt-1">{formatCurrency(byCat[0]?.value || 0)}</p>
        </Card>
      </div>

      <Card className="p-6 shadow-soft border-border">
        <h3 className="font-display font-bold mb-4">Despesas por categoria</h3>
        {byCat.length > 0 ? (
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={byCat} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 18% 92%)" horizontal={false} />
              <XAxis type="number" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={value => `R$${value}`} />
              <YAxis type="category" dataKey="name" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} width={120} />
              <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} />
              <Bar dataKey="value" radius={[0, 8, 8, 0]} fill="hsl(222 80% 56%)" />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-[220px] rounded-2xl bg-secondary/50 flex items-center justify-center text-center px-6">
            <p className="text-sm text-muted-foreground">Nenhuma despesa cadastrada ainda.</p>
          </div>
        )}
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <h3 className="font-display font-bold mb-4">Últimas movimentações</h3>
        {transactions.length > 0 ? (
          <div className="space-y-2">
            {transactions.slice(0, 8).map((transaction) => {
              const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
              return (
                <div key={transaction.id} className="flex items-center justify-between rounded-xl bg-secondary/50 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{transaction.description}</p>
                    <p className="text-xs text-muted-foreground">{category?.name || "Sem categoria"} · {new Date(transaction.transaction_date).toLocaleDateString("pt-BR")}</p>
                  </div>
                  <span className={`font-semibold ${transaction.type === "income" ? "text-success" : ""}`}>
                    {transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">Nenhuma movimentação cadastrada ainda.</div>
        )}
      </Card>
    </div>
  );
};

export default Reports;
