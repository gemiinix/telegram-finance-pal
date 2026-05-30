import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Send } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { defaultCategories } from "@/lib/default-categories";
import { toast } from "sonner";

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

const today = new Date().toISOString().slice(0, 10);

const Transactions = () => {
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "income" | "expense" | "telegram">("all");
  const [txType, setTxType] = useState<"income" | "expense">("expense");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(today);
  const [message, setMessage] = useState("");

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const accountById = useMemo(() => new Map(accounts.map((item) => [item.id, item])), [accounts]);

  const filteredCategories = useMemo(() => {
    return categories.filter((category) => category.type === txType || category.type === "both");
  }, [categories, txType]);

  const filteredTransactions = transactions.filter((transaction) => {
    if (q && !transaction.description.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "telegram") return transaction.source === "telegram";
    if (filter !== "all" && transaction.type !== filter) return false;
    return true;
  });

  const loadData = async () => {
    setLoading(true);
    setMessage("");

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setMessage("Faça login novamente para carregar suas transações.");
      setLoading(false);
      return;
    }

    const userId = userData.user.id;

    const accountsResult = await supabase
      .from("accounts")
      .select("id, name, current_balance")
      .eq("user_id", userId)
      .order("created_at", { ascending: true });

    let categoriesResult = await supabase
      .from("categories")
      .select("id, name, type, color, icon")
      .eq("user_id", userId)
      .order("name", { ascending: true });

    if (!categoriesResult.error && (!categoriesResult.data || categoriesResult.data.length === 0)) {
      const { error: insertCategoriesError } = await supabase.from("categories").insert(
        defaultCategories.map((category) => ({
          user_id: userId,
          name: category.name,
          type: category.type,
          color: category.color,
          icon: category.icon,
          is_default: true,
        }))
      );

      if (insertCategoriesError) {
        setMessage(insertCategoriesError.message);
      } else {
        categoriesResult = await supabase
          .from("categories")
          .select("id, name, type, color, icon")
          .eq("user_id", userId)
          .order("name", { ascending: true });
      }
    }

    const transactionsResult = await supabase
      .from("transactions")
      .select("id, type, amount, description, transaction_date, source, account_id, category_id")
      .eq("user_id", userId)
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (accountsResult.error) setMessage(accountsResult.error.message);
    if (categoriesResult.error) setMessage(categoriesResult.error.message);
    if (transactionsResult.error) setMessage(transactionsResult.error.message);

    const loadedAccounts = (accountsResult.data || []) as AccountRow[];
    const loadedCategories = (categoriesResult.data || []) as CategoryRow[];

    setAccounts(loadedAccounts);
    setCategories(loadedCategories);
    setTransactions((transactionsResult.data || []) as TransactionRow[]);

    if (!accountId && loadedAccounts[0]) setAccountId(loadedAccounts[0].id);

    const firstExpenseCategory = loadedCategories.find((category) => category.type === "expense" || category.type === "both");
    if (!categoryId && firstExpenseCategory) setCategoryId(firstExpenseCategory.id);

    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const firstCompatibleCategory = filteredCategories[0];
    if (firstCompatibleCategory && !filteredCategories.some((category) => category.id === categoryId)) {
      setCategoryId(firstCompatibleCategory.id);
    }
  }, [txType, filteredCategories, categoryId]);

  const saveTransaction = async () => {
    setMessage("");

    if (!description.trim()) return setMessage("Informe a descrição.");
    if (!accountId) return setMessage("Cadastre ou selecione uma conta.");
    if (!categoryId) return setMessage("Cadastre ou selecione uma categoria.");

    const numericAmount = Number(amount.replace(",", "."));
    if (!numericAmount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      return setMessage("Informe um valor maior que zero.");
    }

    setSaving(true);
    const { data: userData } = await supabase.auth.getUser();

    if (!userData.user) {
      setMessage("Faça login novamente para salvar a transação.");
      setSaving(false);
      return;
    }

    const { error: txError } = await supabase.from("transactions").insert({
      user_id: userData.user.id,
      account_id: accountId,
      category_id: categoryId,
      type: txType,
      amount: numericAmount,
      description: description.trim(),
      transaction_date: date,
      source: "manual",
    });

    if (txError) {
      setMessage(txError.message);
      toast.error(txError.message);
      setSaving(false);
      return;
    }

    const account = accounts.find((item) => item.id === accountId);
    const currentBalance = Number(account?.current_balance || 0);
    const newBalance = txType === "income" ? currentBalance + numericAmount : currentBalance - numericAmount;

    const { error: balanceError } = await supabase.from("accounts").update({ current_balance: newBalance }).eq("id", accountId);

    if (balanceError) {
      setMessage(balanceError.message);
      toast.error(balanceError.message);
    } else {
      toast.success("Transação salva com sucesso!");
      setDescription("");
      setAmount("");
      setDate(today);
      await loadData();
    }

    setSaving(false);
  };

  return (
    <div className="space-y-5 max-w-7xl">
      <Card className="p-5 shadow-soft border-border">
        <div className="mb-4 flex items-center gap-2">
          <Plus className="w-4 h-4 text-primary" />
          <h2 className="font-display font-bold text-lg">Nova transação</h2>
        </div>

        <div className="grid md:grid-cols-6 gap-4 items-end">
          <div>
            <Label>Tipo</Label>
            <select value={txType} onChange={(event) => setTxType(event.target.value as "income" | "expense")} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="expense">Despesa</option>
              <option value="income">Receita</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <Label>Descrição</Label>
            <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex: Mercado" className="mt-1.5" />
          </div>
          <div>
            <Label>Valor</Label>
            <Input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0,00" className="mt-1.5" />
          </div>
          <div>
            <Label>Data</Label>
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Conta</Label>
            <select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">Selecione</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </div>
          <div className="md:col-span-2">
            <Label>Categoria</Label>
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">Selecione</option>
              {filteredCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </div>
          {message && <div className="md:col-span-6 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">{message}</div>}
          <div className="md:col-span-6 flex justify-end">
            <Button type="button" onClick={saveTransaction} disabled={saving} className="gradient-primary text-primary-foreground shadow-glow">
              {saving ? "Salvando..." : "Salvar transação"}
            </Button>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Buscar transações..." className="pl-9" />
        </div>
      </div>

      <div className="flex gap-2 flex-wrap">
        {[
          { k: "all", label: "Todas" },
          { k: "income", label: "Receitas" },
          { k: "expense", label: "Despesas" },
          { k: "telegram", label: "Via Telegram", icon: Send },
        ].map((item) => (
          <button key={item.k} onClick={() => setFilter(item.k as any)} className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${filter === item.k ? "bg-primary text-primary-foreground shadow-glow" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>
            {item.icon && <item.icon className="w-3.5 h-3.5" />}
            {item.label}
          </button>
        ))}
      </div>

      <Card className="shadow-soft border-border overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-muted-foreground">Carregando transações...</div>
        ) : filteredTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Nenhuma transação cadastrada ainda.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-secondary/50 text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Descrição</th>
                  <th className="text-left px-3 py-3 font-medium">Categoria</th>
                  <th className="text-left px-3 py-3 font-medium">Conta</th>
                  <th className="text-left px-3 py-3 font-medium">Data</th>
                  <th className="text-right px-3 py-3 font-medium">Valor</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.map((transaction) => {
                  const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
                  const account = transaction.account_id ? accountById.get(transaction.account_id) : null;

                  return (
                    <tr key={transaction.id} className="border-t border-border hover:bg-secondary/40">
                      <td className="px-5 py-3.5">
                        <p className="font-medium">{transaction.description}</p>
                        {transaction.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram mt-0.5"><Send className="w-2.5 h-2.5 mr-0.5" />Telegram</Badge>}
                      </td>
                      <td className="px-3 py-3.5 text-muted-foreground">{category?.name || "Sem categoria"}</td>
                      <td className="px-3 py-3.5 text-muted-foreground">{account?.name || "Sem conta"}</td>
                      <td className="px-3 py-3.5 text-muted-foreground">{new Date(transaction.transaction_date).toLocaleDateString("pt-BR")}</td>
                      <td className={`px-3 py-3.5 text-right font-semibold ${transaction.type === "income" ? "text-success" : ""}`}>
                        {transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

export default Transactions;
