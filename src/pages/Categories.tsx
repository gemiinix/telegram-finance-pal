import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash2 } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { defaultCategories } from "@/lib/default-categories";
import { toast } from "sonner";

type CategoryType = "income" | "expense" | "both";

type CategoryRow = {
  id: string;
  name: string;
  type: CategoryType;
  color: string | null;
  icon: string | null;
  is_default: boolean | null;
};

type TransactionRow = {
  id: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  category_id: string | null;
};

const typeLabels: Record<CategoryType, string> = {
  income: "Receita",
  expense: "Despesa",
  both: "Receita/Despesa",
};

const Categories = () => {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<CategoryType>("expense");
  const [icon, setIcon] = useState("📌");
  const [color, setColor] = useState("#3b82f6");
  const [message, setMessage] = useState("");

  const totalsByCategory = useMemo(() => {
    const map = new Map<string, number>();
    transactions.forEach((transaction) => {
      if (!transaction.category_id) return;
      map.set(transaction.category_id, (map.get(transaction.category_id) || 0) + Number(transaction.amount || 0));
    });
    return map;
  }, [transactions]);

  const loadData = async () => {
    setLoading(true);
    setMessage("");

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setMessage("Faça login novamente para carregar suas categorias.");
      setLoading(false);
      return;
    }

    const userId = userData.user.id;

    let categoriesResult = await supabase
      .from("categories")
      .select("id, name, type, color, icon, is_default")
      .eq("user_id", userId)
      .order("name", { ascending: true });

    if (!categoriesResult.error && (!categoriesResult.data || categoriesResult.data.length === 0)) {
      const { error: insertError } = await supabase.from("categories").insert(
        defaultCategories.map((category) => ({
          user_id: userId,
          name: category.name,
          type: category.type,
          color: category.color,
          icon: category.icon,
          is_default: true,
        }))
      );

      if (insertError) {
        setMessage(insertError.message);
      } else {
        categoriesResult = await supabase
          .from("categories")
          .select("id, name, type, color, icon, is_default")
          .eq("user_id", userId)
          .order("name", { ascending: true });
      }
    }

    const transactionsResult = await supabase
      .from("transactions")
      .select("id, type, amount, category_id")
      .eq("user_id", userId);

    if (categoriesResult.error) setMessage(categoriesResult.error.message);
    if (transactionsResult.error) setMessage(transactionsResult.error.message);

    setCategories((categoriesResult.data || []) as CategoryRow[]);
    setTransactions((transactionsResult.data || []) as TransactionRow[]);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const createCategory = async () => {
    setMessage("");

    if (!name.trim()) {
      setMessage("Informe o nome da categoria.");
      return;
    }

    setSaving(true);

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setMessage("Faça login novamente para salvar a categoria.");
      setSaving(false);
      return;
    }

    const { error } = await supabase.from("categories").insert({
      user_id: userData.user.id,
      name: name.trim(),
      type,
      color,
      icon,
      is_default: false,
    });

    if (error) {
      setMessage(error.message);
      toast.error(error.message);
    } else {
      toast.success("Categoria criada com sucesso!");
      setName("");
      setType("expense");
      setIcon("📌");
      setColor("#3b82f6");
      setFormOpen(false);
      await loadData();
    }

    setSaving(false);
  };

  const deleteCategory = async (category: CategoryRow) => {
    const total = totalsByCategory.get(category.id) || 0;
    if (total > 0) {
      setMessage("Não é possível excluir uma categoria que já possui transações. Crie outra categoria para novos lançamentos.");
      return;
    }

    const { error } = await supabase.from("categories").delete().eq("id", category.id);

    if (error) {
      setMessage(error.message);
      toast.error(error.message);
    } else {
      toast.success("Categoria removida.");
      await loadData();
    }
  };

  return (
    <div className="space-y-5 max-w-full">
      <Card className="shadow-soft border-border overflow-hidden">
        <button
          type="button"
          onClick={() => setFormOpen((open) => !open)}
          className="w-full p-5 flex items-center gap-2 text-left hover:bg-secondary/40 transition-colors"
          aria-expanded={formOpen}
        >
          <Plus className={`w-4 h-4 text-primary transition-transform duration-500 ${formOpen ? "rotate-[225deg]" : "rotate-0"}`} />
          <h2 className="font-display font-bold text-lg">Nova categoria</h2>
        </button>
        <div className={`transition-all duration-500 ease-in-out ${formOpen ? "max-h-[420px] opacity-100" : "max-h-0 opacity-0"} overflow-hidden`}>
          <div className="px-5 pb-5 grid md:grid-cols-6 gap-4 items-end">
            <div className="md:col-span-2">
              <Label>Nome</Label>
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex: Faculdade" className="mt-1.5" />
            </div>
            <div>
              <Label>Tipo</Label>
              <select value={type} onChange={(event) => setType(event.target.value as CategoryType)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="expense">Despesa</option>
                <option value="income">Receita</option>
                <option value="both">Ambos</option>
              </select>
            </div>
            <div>
              <Label>Ícone</Label>
              <Input value={icon} onChange={(event) => setIcon(event.target.value)} placeholder="📌" className="mt-1.5" />
            </div>
            <div>
              <Label>Cor</Label>
              <Input value={color} onChange={(event) => setColor(event.target.value)} placeholder="#3b82f6" className="mt-1.5" />
            </div>
            <div>
              <Button type="button" onClick={createCategory} disabled={saving} className="w-full gradient-primary text-primary-foreground shadow-glow">
                {saving ? "Salvando..." : "Salvar"}
              </Button>
            </div>
            {message && <div className="md:col-span-6 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">{message}</div>}
          </div>
        </div>
      </Card>

      <div className="flex justify-between items-center">
        <p className="text-muted-foreground text-sm">Organize seus gastos e receitas</p>
      </div>

      {loading ? (
        <Card className="p-6 shadow-soft border-border text-sm text-muted-foreground">Carregando categorias...</Card>
      ) : categories.length === 0 ? (
        <Card className="p-8 shadow-soft border-border text-center text-sm text-muted-foreground">Nenhuma categoria cadastrada ainda.</Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
          {categories.map((category) => {
            const total = totalsByCategory.get(category.id) || 0;
            return (
              <Card key={category.id} className="p-4 shadow-soft border-border hover:shadow-card transition-all">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full flex items-center justify-center text-xl" style={{ backgroundColor: `${category.color || "#64748b"}20` }}>
                    {category.icon || "📌"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{category.name}</p>
                    <p className="text-xs text-muted-foreground">{typeLabels[category.type]}</p>
                  </div>
                  <button onClick={() => deleteCategory(category)} className="p-2 hover:bg-destructive-soft rounded-full" title="Excluir categoria">
                    <Trash2 className="w-3.5 h-3.5 text-destructive" />
                  </button>
                </div>
                {total > 0 && (
                  <div className="mt-3 pt-3 border-t border-border flex justify-between text-sm">
                    <span className="text-muted-foreground">Total lançado</span>
                    <span className="font-semibold">{formatCurrency(total)}</span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Categories;
