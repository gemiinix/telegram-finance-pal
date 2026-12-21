import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Download, Send, CalendarDays, Bookmark, X } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { iso, startOfMonth, endOfMonth, getPresetRange, type PeriodPreset } from "@/lib/date-utils";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type TransactionRow = { id: string; type: "income" | "expense" | "transfer"; amount: number; description: string; transaction_date: string; source: string | null; account_id: string | null; category_id: string | null; paid: boolean | null };
type InvoiceAllocationRow = { transaction_id: string; amount: number };
type SavedView = {
  id: string;
  name: string;
  filters_json: {
    periodPreset: PeriodPreset;
    startDate: string;
    endDate: string;
  };
};

const SummaryCard = ({ title, value, footer, tone = "default" }: { title: string; value: string | number; footer?: string; tone?: "default" | "success" | "danger" }) => {
  const toneClass = tone === "success" ? "text-success" : tone === "danger" ? "text-destructive" : "text-foreground";
  return (
    <Card className="p-4 sm:p-5 shadow-soft border-border min-w-0 overflow-hidden">
      <p className="text-xs text-muted-foreground truncate">{title}</p>
      <p className={`font-display text-2xl lg:text-[26px] 2xl:text-3xl leading-tight font-bold mt-1 break-words ${toneClass}`}>{value}</p>
      {footer && <p className="text-xs text-muted-foreground mt-1 break-words">{footer}</p>}
    </Card>
  );
};

const Reports = () => {
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [invoiceAllocations, setInvoiceAllocations] = useState<InvoiceAllocationRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("month");
  const [startDate, setStartDate] = useState(getPresetRange("month").start);
  const [endDate, setEndDate] = useState(getPresetRange("month").end);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [viewName, setViewName] = useState("");
  const [showSaveDialog, setShowSaveDialog] = useState(false);

  const loadSavedViews = async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data, error } = await supabase
      .from("saved_views")
      .select("id, name, filters_json")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: true });
    if (!error && data) setSavedViews(data as SavedView[]);
  };

  useEffect(() => {
    loadSavedViews();
  }, []);

  useEffect(() => {
    const loadData = async (queryStart: string, queryEnd: string) => {
      setLoading(true);
      setMessage("");
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setMessage("Faça login novamente para carregar seus relatórios.");
        setLoading(false);
        return;
      }
      const userId = userData.user.id;
      const [categoriesResult, transactionsResult, allocationsResult] = await Promise.all([
        supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId),
        supabase.from("transactions").select("id, type, amount, description, transaction_date, source, account_id, category_id, paid").eq("user_id", userId).gte("transaction_date", queryStart).lte("transaction_date", queryEnd).order("transaction_date", { ascending: false }),
        supabase.from("invoice_payment_allocations").select("transaction_id, amount").eq("user_id", userId),
      ]);
      if (categoriesResult.error) setMessage(categoriesResult.error.message);
      if (transactionsResult.error) setMessage(transactionsResult.error.message);
      if (allocationsResult.error) setMessage(allocationsResult.error.message);
      setCategories((categoriesResult.data || []) as CategoryRow[]);
      setTransactions((transactionsResult.data || []) as TransactionRow[]);
      setInvoiceAllocations((allocationsResult.data || []) as InvoiceAllocationRow[]);
      setLoading(false);
    };
    loadData(startDate, endDate);
  }, [startDate, endDate]);

  const defaultStartDate = getPresetRange("month").start;
  const defaultEndDate = getPresetRange("month").end;

  const isDefaultFilters = periodPreset === "month" && startDate === defaultStartDate && endDate === defaultEndDate;

  const handleSaveView = async () => {
    const trimmedName = viewName.trim();
    if (!trimmedName) {
      toast.error("O nome da visão não pode ser vazio.");
      return;
    }
    if (savedViews.some((v) => v.name.toLowerCase() === trimmedName.toLowerCase())) {
      toast.error(`Já existe uma visão com o nome "${trimmedName}".`);
      return;
    }
    if (isDefaultFilters) {
      toast.error("Nenhum filtro personalizado para salvar. Altere o período antes de salvar.");
      return;
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast.error("Faça login novamente.");
      return;
    }
    const { error } = await supabase.from("saved_views").insert({
      user_id: userData.user.id,
      name: trimmedName,
      filters_json: { periodPreset, startDate, endDate },
    });
    if (error) {
      if (error.code === "23505") {
        toast.error(`Já existe uma visão com o nome "${trimmedName}".`);
      } else {
        toast.error("Erro ao salvar visão: " + error.message);
      }
      return;
    }
    toast.success(`Visão "${trimmedName}" salva com sucesso!`);
    setViewName("");
    setShowSaveDialog(false);
    loadSavedViews();
  };

  const handleApplyView = (view: SavedView) => {
    setPeriodPreset(view.filters_json.periodPreset);
    setStartDate(view.filters_json.startDate);
    setEndDate(view.filters_json.endDate);
    toast.info(`Visão "${view.name}" aplicada`);
  };

  const handleDeleteView = async (e: React.MouseEvent, viewId: string, viewNameStr: string) => {
    e.stopPropagation();
    const { error } = await supabase.from("saved_views").delete().eq("id", viewId);
    if (error) {
      toast.error("Erro ao excluir visão: " + error.message);
      return;
    }
    toast.success(`Visão "${viewNameStr}" excluída.`);
    loadSavedViews();
  };

  const setPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    if (preset !== "custom") {
      const range = getPresetRange(preset);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const filteredTransactions = transactions;
  const periodLabel = periodPreset === "custom" ? "Período personalizado" : getPresetRange(periodPreset).label;
  const allocatedByTransaction = new Map<string, number>();
  invoiceAllocations.forEach((allocation) => {
    allocatedByTransaction.set(
      allocation.transaction_id,
      (allocatedByTransaction.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0),
    );
  });
  const incomeTotal = filteredTransactions.filter((transaction) => transaction.type === "income").reduce((sum, transaction) => sum + Number(transaction.amount), 0);
  const expenseTotal = filteredTransactions.filter((transaction) => transaction.type === "expense").reduce((sum, transaction) => sum + Number(transaction.amount), 0);
  const paidTotal = filteredTransactions.filter((transaction) => transaction.type === "expense").reduce((sum, transaction) => {
    const amount = Number(transaction.amount || 0);
    return sum + (transaction.paid ? amount : Math.min(amount, allocatedByTransaction.get(transaction.id) || 0));
  }, 0);
  const pendingTotal = filteredTransactions.filter((transaction) => transaction.type === "expense" && !transaction.paid).reduce((sum, transaction) => {
    const amount = Number(transaction.amount || 0);
    return sum + Math.max(0, amount - (allocatedByTransaction.get(transaction.id) || 0));
  }, 0);
  const balance = incomeTotal - paidTotal;
  const byCat = categories.map((category) => ({
    name: category.name,
    value: filteredTransactions.filter((transaction) => transaction.category_id === category.id && transaction.type === "expense").reduce((sum, transaction) => sum + Number(transaction.amount), 0),
  })).filter((category) => category.value > 0).sort((a, b) => b.value - a.value);
  const tgCount = filteredTransactions.filter((transaction) => transaction.source === "telegram").length;
  const tgTotal = filteredTransactions.filter((transaction) => transaction.source === "telegram").reduce((sum, transaction) => sum + Number(transaction.amount), 0);

  const exportCsv = () => {
    const header = ["Data", "Tipo", "Descrição", "Categoria", "Valor", "Valor pago", "Saldo pendente", "Origem", "Status"];
    const rows = filteredTransactions.map((transaction) => {
      const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
      return [
        transaction.transaction_date,
        transaction.type,
        transaction.description,
        category?.name || "Sem categoria",
        String(transaction.amount).replace(".", ","),
        String(transaction.type === "expense" ? (transaction.paid ? transaction.amount : Math.min(Number(transaction.amount), allocatedByTransaction.get(transaction.id) || 0)) : transaction.amount).replace(".", ","),
        String(transaction.type === "expense" && !transaction.paid ? Math.max(0, Number(transaction.amount) - (allocatedByTransaction.get(transaction.id) || 0)) : 0).replace(".", ","),
        transaction.source || "manual",
        transaction.paid ? "Pago" : transaction.type === "expense" && (allocatedByTransaction.get(transaction.id) || 0) > 0 ? "Parcial" : "Pendente",
      ];
    });
    const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `relatorio-${startDate || "inicio"}-${endDate || "fim"}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 w-full max-w-full min-w-0 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 min-w-0">
        <p className="text-muted-foreground text-sm break-words">Análise detalhada das suas finanças</p>
        <Button variant="outline" onClick={exportCsv} disabled={filteredTransactions.length === 0} className="w-full sm:w-auto shrink-0">
          <Download className="w-4 h-4 mr-2" /> Exportar CSV
        </Button>
      </div>
      <Card className="p-4 shadow-soft border-border min-w-0 overflow-hidden">
        <div className="flex items-center gap-2 mb-3 min-w-0"><CalendarDays className="w-4 h-4 text-primary shrink-0" /><h2 className="font-display font-bold truncate">Período dos relatórios</h2></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 min-w-0">
          <div className="min-w-0"><Label className="text-xs">Período</Label><select value={periodPreset} onChange={(event) => setPreset(event.target.value as PeriodPreset)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"><option value="month">Mês atual</option><option value="last_month">Mês anterior</option><option value="7d">Últimos 7 dias</option><option value="custom">Personalizado</option></select></div>
          <div className="min-w-0"><Label className="text-xs">De</Label><Input type="date" value={startDate} onChange={(event) => { setPeriodPreset("custom"); setStartDate(event.target.value); }} className="mt-1.5" /></div>
          <div className="min-w-0 sm:col-span-2 xl:col-span-1"><Label className="text-xs">Até</Label><Input type="date" value={endDate} onChange={(event) => { setPeriodPreset("custom"); setEndDate(event.target.value); }} className="mt-1.5" /></div>
        </div>
      </Card>
      <Card className="p-4 shadow-soft border-border min-w-0 overflow-hidden">
        <div className="flex items-center justify-between gap-2 mb-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Bookmark className="w-4 h-4 text-primary shrink-0" />
            <h2 className="font-display font-bold truncate">Visões salvas</h2>
          </div>
          <Button variant="outline" size="sm" onClick={() => setShowSaveDialog(true)} className="shrink-0">
            <Bookmark className="w-3.5 h-3.5 mr-1.5" /> Salvar visão atual
          </Button>
        </div>
        {savedViews.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {savedViews.map((view) => (
              <Badge
                key={view.id}
                variant="secondary"
                className="cursor-pointer hover:bg-secondary/80 transition-colors gap-1.5 pr-1 text-sm py-1 pl-2.5"
                onClick={() => handleApplyView(view)}
              >
                {view.name}
                <button
                  onClick={(e) => handleDeleteView(e, view.id, view.name)}
                  className="ml-0.5 rounded-full p-0.5 hover:bg-destructive/20 hover:text-destructive transition-colors"
                  aria-label={`Excluir visão ${view.name}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Nenhuma visão salva. Altere os filtros e salve para acessar rapidamente.</p>
        )}
      </Card>
      <Dialog open={showSaveDialog} onOpenChange={setShowSaveDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Salvar visão</DialogTitle>
            <DialogDescription>Dê um nome para esta combinação de filtros.</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Label htmlFor="view-name" className="text-xs">Nome da visão</Label>
            <Input
              id="view-name"
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="Ex: Semana atual, Último mês..."
              className="mt-1.5"
              onKeyDown={(e) => { if (e.key === "Enter") handleSaveView(); }}
              autoFocus
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => { setShowSaveDialog(false); setViewName(""); }}>Cancelar</Button>
            <Button onClick={handleSaveView}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border min-w-0 break-words">{message}</Card>}
      {loading && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">Carregando relatórios...</Card>}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 min-w-0">
        <SummaryCard title="Transações no período" value={filteredTransactions.length} footer={periodLabel} />
        <SummaryCard title="Receitas" value={formatCurrency(incomeTotal)} tone="success" />
        <SummaryCard title="Despesas" value={formatCurrency(expenseTotal)} footer={`Pagas: ${formatCurrency(paidTotal)} · Pendentes: ${formatCurrency(pendingTotal)}`} />
        <SummaryCard title="Resultado" value={formatCurrency(balance)} tone={balance >= 0 ? "success" : "danger"} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 min-w-0">
        <Card className="p-5 shadow-soft border-border min-w-0 overflow-hidden"><p className="text-xs text-muted-foreground flex items-center gap-1"><Send className="w-3 h-3 text-telegram shrink-0" /> Via Telegram</p><p className="font-display text-2xl lg:text-3xl font-bold mt-1 break-words">{tgCount}</p><p className="text-xs text-muted-foreground mt-1 break-words">{formatCurrency(tgTotal)} movimentados</p></Card>
        <Card className="p-5 shadow-soft border-border xl:col-span-2 min-w-0 overflow-hidden"><p className="text-xs text-muted-foreground">Categoria principal de despesa</p><p className="font-display text-xl font-bold mt-1 break-words">{byCat[0]?.name || "Nenhuma despesa"}</p><p className="text-xs text-muted-foreground mt-1 break-words">{formatCurrency(byCat[0]?.value || 0)}</p></Card>
      </div>
      <Card className="p-4 sm:p-6 shadow-soft border-border min-w-0 overflow-hidden"><h3 className="font-display font-bold mb-4">Despesas por categoria</h3>{byCat.length > 0 ? <div className="min-w-0 overflow-x-auto"><div className="min-w-[520px] sm:min-w-0 h-[320px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={byCat} layout="vertical" margin={{ left: 10, right: 12 }}><CartesianGrid strokeDasharray="3 3" stroke="hsl(220 18% 92%)" horizontal={false} /><XAxis type="number" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={value => `R$${value}`} /><YAxis type="category" dataKey="name" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} width={110} /><Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} /><Bar dataKey="value" radius={[0, 8, 8, 0]} fill="hsl(222 80% 56%)" /></BarChart></ResponsiveContainer></div></div> : <div className="h-[220px] rounded-2xl bg-secondary/50 flex items-center justify-center text-center px-6"><p className="text-sm text-muted-foreground">Nenhuma despesa neste período.</p></div>}</Card>
      <Card className="p-4 sm:p-6 shadow-soft border-border min-w-0 overflow-hidden"><h3 className="font-display font-bold mb-4">Últimas movimentações do período</h3>{filteredTransactions.length > 0 ? <div className="space-y-2 min-w-0">{filteredTransactions.slice(0, 8).map((transaction) => { const category = transaction.category_id ? categoryById.get(transaction.category_id) : null; return <div key={transaction.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-secondary/50 px-4 py-3 text-sm min-w-0"><div className="min-w-0"><p className="font-medium break-words">{transaction.description}</p><p className="text-xs text-muted-foreground break-words">{category?.name || "Sem categoria"} · {new Date(transaction.transaction_date).toLocaleDateString("pt-BR")} · {transaction.paid ? "Pago" : "Pendente"}</p></div><span className={`font-semibold shrink-0 ${transaction.type === "income" ? "text-success" : ""}`}>{transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}</span></div>; })}</div> : <div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground">Nenhuma movimentação neste período.</div>}</Card>
    </div>
  );
};

export default Reports;
