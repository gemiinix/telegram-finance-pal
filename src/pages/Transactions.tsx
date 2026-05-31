import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Send, Pencil, Trash2, X } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { defaultCategories } from "@/lib/default-categories";
import { toast } from "sonner";

type AccountRow = { id: string; name: string; initial_balance: number | null; current_balance: number | null };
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

const toNumber = (value: string) => Number(value.replace(".", "").replace(",", "."));
const toInputAmount = (value: number) => String(value || 0).replace(".", ",");

const Transactions = () => {
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "income" | "expense" | "telegram">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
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

  const resetForm = () => {
    setEditingId(null);
    setEditOpen(false);
    setTxType("expense");
    setDescription("");
    setAmount("");
    setDate(today);
    setMessage("");

    if (accounts[0]) setAccountId(accounts[0].id);
    const firstExpenseCategory = categories.find((category) => category.type === "expense" || category.type === "both");
    if (firstExpenseCategory) setCategoryId(firstExpenseCategory.id);
  };

  const recalculateAccountBalances = async (userId: string) => {
    const [accountsResult, transactionsResult] = await Promise.all([
      supabase.from("accounts").select("id, initial_balance").eq("user_id", userId),
      supabase
        .from("transactions")
        .select("id, type, amount, account_id")
        .eq("user_id", userId)
        .in("type", ["income", "expense"]),
    ]);

    if (accountsResult.error) throw accountsResult.error;
    if (transactionsResult.error) throw transactionsResult.error;

    const accountRows = (accountsResult.data || []) as Array<{ id: string; initial_balance: number | null }>;
    const transactionRows = (transactionsResult.data || []) as Array<{ type: "income" | "expense"; amount: number; account_id: string | null }>;

    await Promise.all(
      accountRows.map((account) => {
        const movementTotal = transactionRows
          .filter((transaction) => transaction.account_id === account.id)
          .reduce((sum, transaction) => {
            const value = Number(transaction.amount || 0);
            return transaction.type === "income" ? sum + value : sum - value;
          }, 0);

        return supabase
          .from("accounts")
          .update({ current_balance: Number(account.initial_balance || 0) + movementTotal })
          .eq("id", account.id)
          .eq("user_id", userId);
      })
    );
  };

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
      .select("id, name, initial_balance, current_balance")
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

  const startEdit = (transaction: TransactionRow) => {
    if (transaction.type === "transfer") {
      setMessage("Transferências ainda não podem ser editadas nesta tela.");
      return;
    }

    setEditingId(transaction.id);
    setTxType(transaction.type);
    setDescription(transaction.description);
    setAmount(toInputAmount(Number(transaction.amount)));
    setDate(transaction.transaction_date);
    setAccountId(transaction.account_id || "");
    setCategoryId(transaction.category_id || "");
    setMessage("");
    setEditOpen(true);
  };

  const saveTransaction = async (event?: FormEvent) => {
    event?.preventDefault();
    setMessage("");

    if (!description.trim()) return setMessage("Informe a descrição.");
    if (!accountId) return setMessage("Cadastre ou selecione uma conta.");
    if (!categoryId) return setMessage("Cadastre ou selecione uma categoria.");

    const numericAmount = toNumber(amount);
    if (!numericAmount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      return setMessage("Informe um valor maior que zero.");
    }

    setSaving(true);

    try {
      const { data: userData } = await supabase.auth.getUser();

      if (!userData.user) {
        throw new Error("Faça login novamente para salvar a transação.");
      }

      const payload = {
        account_id: accountId,
        category_id: categoryId,
        type: txType,
        amount: numericAmount,
        description: description.trim(),
        transaction_date: date,
        source: "manual",
      };

      if (editingId) {
        const { error } = await supabase
          .from("transactions")
          .update(payload)
          .eq("id", editingId)
          .eq("user_id", userData.user.id);

        if (error) throw error;
      } else {
        const { error } = await supabase.from("transactions").insert({
          user_id: userData.user.id,
          ...payload,
        });

        if (error) throw error;
      }

      await recalculateAccountBalances(userData.user.id);
      toast.success(editingId ? "Transação atualizada com sucesso!" : "Transação salva com sucesso!");
      resetForm();
      await loadData();
    } catch (error: any) {
      const text = error?.message || "Não foi possível salvar a transação.";
      setMessage(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  const deleteTransaction = async (transaction: TransactionRow) => {
    setMessage("");

    const confirmed = window.confirm(`Excluir a transação "${transaction.description}"? Essa ação recalculará o saldo da conta.`);
    if (!confirmed) return;

    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente para excluir a transação.");

      const { error } = await supabase
        .from("transactions")
        .delete()
        .eq("id", transaction.id)
        .eq("user_id", userData.user.id);

      if (error) throw error;

      await recalculateAccountBalances(userData.user.id);
      if (editingId === transaction.id) resetForm();
      toast.success("Transação excluída com sucesso!");
      await loadData();
    } catch (error: any) {
      const text = error?.message || "Não foi possível excluir a transação.";
      setMessage(text);
      toast.error(text);
    }
  };

  const transactionForm = (
    <form onSubmit={saveTransaction} className="grid md:grid-cols-6 gap-4 items-end">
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
      <div className="md:col-span-6 flex justify-end gap-2">
        {editingId && <Button type="button" variant="outline" onClick={resetForm}>Cancelar</Button>}
        <Button type="submit" disabled={saving} className="gradient-primary text-primary-foreground shadow-glow">
          {saving ? "Salvando..." : editingId ? "Salvar alterações" : "Salvar transação"}
        </Button>
      </div>
    </form>
  );

  return (
    <div className="space-y-5 max-w-7xl">
      {editOpen && editingId && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 pt-20">
          <Card className="w-full max-w-5xl p-5 shadow-elevated border-border bg-card">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-primary" />
                <h2 className="font-display font-bold text-lg">Editar transação</h2>
              </div>
              <button type="button" onClick={resetForm} className="w-9 h-9 rounded-full hover:bg-secondary flex items-center justify-center" title="Fechar edição">
                <X className="w-4 h-4" />
              </button>
            </div>
            {transactionForm}
          </Card>
        </div>
      )}

      <Card className="p-5 shadow-soft border-border">
        <div className="mb-4 flex items-center gap-2">
          <Plus className="w-4 h-4 text-primary" />
          <h2 className="font-display font-bold text-lg">Nova transação</h2>
        </div>
        {!editingId && transactionForm}
        {editingId && !editOpen && (
          <div className="rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">
            Há uma transação em edição. Use a janela aberta ou clique em cancelar.
          </div>
        )}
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
                  <th className="text-right px-5 py-3 font-medium">Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.map((transaction) => {
                  const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
                  const account = transaction.account_id ? accountById.get(transaction.account_id) : null;

                  return (
                    <tr key={transaction.id} className="border-t border-border hover:bg-secondary/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0" style={{ backgroundColor: `${category?.color || "#64748b"}20` }}>
                            {category?.icon || "📌"}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium truncate">{transaction.description}</p>
                            {transaction.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram mt-0.5"><Send className="w-2.5 h-2.5 mr-0.5" />Telegram</Badge>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-muted-foreground">{category?.name || "Sem categoria"}</td>
                      <td className="px-3 py-3 text-muted-foreground">{account?.name || "Sem conta"}</td>
                      <td className="px-3 py-3 text-muted-foreground">{new Date(transaction.transaction_date).toLocaleDateString("pt-BR")}</td>
                      <td className={`px-3 py-3 text-right font-semibold ${transaction.type === "income" ? "text-success" : ""}`}>
                        {transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => startEdit(transaction)} className="p-1.5 rounded-full hover:bg-secondary" title="Editar transação">
                            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
                          </button>
                          <button type="button" onClick={() => deleteTransaction(transaction)} className="p-1.5 rounded-full hover:bg-destructive-soft" title="Excluir transação">
                            <Trash2 className="w-3.5 h-3.5 text-destructive" />
                          </button>
                        </div>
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
