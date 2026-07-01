import { useEffect, useState, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  Play,
  AlertTriangle,
  CalendarClock,
} from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { formatDate } from "@/lib/date-utils";
import { supabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit-logger";
import { toast } from "sonner";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Frequency = "weekly" | "biweekly" | "monthly" | "yearly";

type RecurringTransaction = {
  id: string;
  user_id: string;
  title: string;
  amount: number;
  category_id: string | null;
  account_id: string | null;
  frequency: Frequency;
  next_due: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};

type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type AccountRow = { id: string; name: string; type: string; current_balance: number | null };

const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: "Semanal",
  biweekly: "Quinzenal",
  monthly: "Mensal",
  yearly: "Anual",
};

const EMPTY_FORM = {
  title: "",
  amount: "",
  category_id: "",
  account_id: "",
  frequency: "monthly" as Frequency,
  next_due: "",
  active: true,
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function advanceDate(dateStr: string, frequency: Frequency): string {
  const [y, m, d] = dateStr.split("-").map(Number);

  switch (frequency) {
    case "weekly": {
      const date = new Date(y, m - 1, d + 7);
      return date.toISOString().slice(0, 10);
    }
    case "biweekly": {
      const date = new Date(y, m - 1, d + 14);
      return date.toISOString().slice(0, 10);
    }
    case "monthly": {
      const targetMonth = m; // m is 1-indexed from split; using as 0-indexed in Date() effectively adds 1 month
      const targetYear = targetMonth > 11 ? y + 1 : y;
      const actualMonth = targetMonth > 11 ? 0 : targetMonth;
      // Get last day of target month
      const lastDay = new Date(targetYear, actualMonth + 1, 0).getDate();
      const clampedDay = Math.min(d, lastDay);
      return `${targetYear}-${String(actualMonth + 1).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
    }
    case "yearly": {
      const targetYear = y + 1;
      // Handle Feb 29 in non-leap years
      const lastDay = new Date(targetYear, m - 1 + 1, 0).getDate();
      const clampedDay = Math.min(d, lastDay);
      return `${targetYear}-${String(m).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
    }
  }
}

function isOverdue(dateStr: string): boolean {
  const today = new Date().toISOString().slice(0, 10);
  return dateStr <= today;
}

// Use formatDate from @/lib/date-utils (imported above)
const formatDateBR = formatDate;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const Recurrences = () => {
  const [recurrences, setRecurrences] = useState<RecurringTransaction[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [deleteRecurrence, setDeleteRecurrence] = useState<RecurringTransaction | null>(null);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  /* ---- Pending recurrences (overdue with no transaction yet) ---- */
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());

  const loadData = async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    const userId = userData.user.id;

    const [recResult, catResult, accResult] = await Promise.all([
      supabase
        .from("recurring_transactions")
        .select("*")
        .eq("user_id", userId)
        .order("next_due", { ascending: true }),
      supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId),
      supabase.from("accounts").select("id, name, type, current_balance").eq("user_id", userId),
    ]);

    if (recResult.error) toast.error(recResult.error.message);
    if (catResult.error) toast.error(catResult.error.message);
    if (accResult.error) toast.error(accResult.error.message);

    const recs = (recResult.data || []) as RecurringTransaction[];
    setRecurrences(recs);
    setCategories((catResult.data || []) as CategoryRow[]);
    setAccounts((accResult.data || []) as AccountRow[]);

    // Check pending (overdue + active + no matching transaction) — single query
    const today = new Date().toISOString().slice(0, 10);
    const overdueActive = recs.filter((r) => r.active && r.next_due <= today);
    if (overdueActive.length > 0) {
      const overdueDescriptions = overdueActive.map(r => r.title);

      // Single query: find transactions matching ANY of these descriptions
      const { data: existingTxns } = await supabase
        .from("transactions")
        .select("description, transaction_date")
        .eq("user_id", userId)
        .in("description", overdueDescriptions);

      // Cross-reference in JS
      const existingSet = new Set(
        (existingTxns || []).map(t => `${t.description}|${t.transaction_date}`)
      );
      const pending = new Set(
        overdueActive
          .filter(r => !existingSet.has(`${r.title}|${r.next_due}`))
          .map(r => r.id)
      );
      setPendingIds(pending);
    } else {
      setPendingIds(new Set());
    }

    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  /* ---- Form Handlers ---- */

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (rec: RecurringTransaction) => {
    setEditingId(rec.id);
    setForm({
      title: rec.title,
      amount: String(rec.amount),
      category_id: rec.category_id || "",
      account_id: rec.account_id || "",
      frequency: rec.frequency,
      next_due: rec.next_due,
      active: rec.active,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      toast.error("Informe o título.");
      return;
    }
    const amount = parseFloat(form.amount.replace(",", "."));
    if (!amount || amount <= 0) {
      toast.error("Informe um valor válido.");
      return;
    }
    if (!form.next_due) {
      toast.error("Informe a data do próximo vencimento.");
      return;
    }

    setSaving(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast.error("Faça login novamente.");
      setSaving(false);
      return;
    }

    const payload = {
      user_id: userData.user.id,
      title: form.title.trim(),
      amount,
      category_id: form.category_id || null,
      account_id: form.account_id || null,
      frequency: form.frequency,
      next_due: form.next_due,
      active: form.active,
      updated_at: new Date().toISOString(),
    };

    let error;
    if (editingId) {
      const beforeRec = recurrences.find(r => r.id === editingId);
      ({ error } = await supabase
        .from("recurring_transactions")
        .update(payload)
        .eq("id", editingId)
        .eq("user_id", userData.user.id));
      if (!error) {
        logAudit({
          entity: 'recurring_transaction',
          entity_id: editingId,
          action: 'update',
          before_data: beforeRec ? { title: beforeRec.title, amount: beforeRec.amount, frequency: beforeRec.frequency, next_due: beforeRec.next_due, active: beforeRec.active, account_id: beforeRec.account_id, category_id: beforeRec.category_id } : null,
          after_data: { title: payload.title, amount: payload.amount, frequency: payload.frequency, next_due: payload.next_due, active: payload.active, account_id: payload.account_id, category_id: payload.category_id },
        });
      }
    } else {
      const { data: newRec, error: insertError } = await supabase.from("recurring_transactions").insert(payload).select("id").single();
      error = insertError;
      if (!error && newRec) {
        logAudit({
          entity: 'recurring_transaction',
          entity_id: newRec.id,
          action: 'create',
          after_data: { title: payload.title, amount: payload.amount, frequency: payload.frequency, next_due: payload.next_due, active: payload.active, account_id: payload.account_id, category_id: payload.category_id },
        });
      }
    }

    if (error) {
      toast.error(error.message);
    } else {
      toast.success(editingId ? "Recorrência atualizada!" : "Recorrência criada!");
      setDialogOpen(false);
      await loadData();
    }
    setSaving(false);
  };

  const handleDelete = (rec: RecurringTransaction) => {
    setDeleteRecurrence(rec);
  };

  const handleConfirmDelete = async () => {
    const rec = deleteRecurrence;
    if (!rec) return;
    setDeleteRecurrence(null);

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;

    const { error } = await supabase
      .from("recurring_transactions")
      .delete()
      .eq("id", rec.id)
      .eq("user_id", userData.user.id);

    if (error) {
      toast.error(error.message);
    } else {
      logAudit({
        entity: 'recurring_transaction',
        entity_id: rec.id,
        action: 'delete',
        before_data: { title: rec.title, amount: rec.amount, frequency: rec.frequency, next_due: rec.next_due, active: rec.active, account_id: rec.account_id, category_id: rec.category_id },
      });
      toast.success("Recorrência excluída!");
      await loadData();
    }
  };

  const handleToggleActive = async (rec: RecurringTransaction) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;

    const { error } = await supabase
      .from("recurring_transactions")
      .update({ active: !rec.active, updated_at: new Date().toISOString() })
      .eq("id", rec.id)
      .eq("user_id", userData.user.id);

    if (error) {
      toast.error(error.message);
    } else {
      logAudit({
        entity: 'recurring_transaction',
        entity_id: rec.id,
        action: 'update',
        before_data: { active: rec.active },
        after_data: { active: !rec.active },
        metadata: { toggle: true },
      });
      toast.success(rec.active ? "Recorrência desativada." : "Recorrência ativada.");
      await loadData();
    }
  };

  /* ---- Generate transaction from recurrence ---- */

  const generateTransaction = async (rec: RecurringTransaction) => {
    setGeneratingId(rec.id);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast.error("Faça login novamente.");
      setGeneratingId(null);
      return;
    }
    const userId = userData.user.id;

    // 1. Check for duplicate
    const { data: existing } = await supabase
      .from("transactions")
      .select("id")
      .eq("user_id", userId)
      .eq("description", rec.title)
      .eq("transaction_date", rec.next_due)
      .limit(1);

    if (existing && existing.length > 0) {
      toast.error("Já existe um lançamento para esta data. Avance a data para gerar novamente.");
      setGeneratingId(null);
      return;
    }

    // 2. Create transaction
    const { error: txError } = await supabase.from("transactions").insert({
      user_id: userId,
      type: "expense",
      description: rec.title,
      amount: rec.amount,
      transaction_date: rec.next_due,
      purchase_date: rec.next_due,
      paid: false,
      source: "manual",
      account_id: rec.account_id || null,
      category_id: rec.category_id || null,
    });

    if (txError) {
      toast.error(txError.message);
      setGeneratingId(null);
      return;
    }

    // 3. Account balance is updated automatically by the database trigger
    //    when the transaction is inserted above — no manual update needed.

    // 4. Advance next_due
    const newNextDue = advanceDate(rec.next_due, rec.frequency);
    const { error: updateError } = await supabase
      .from("recurring_transactions")
      .update({ next_due: newNextDue, updated_at: new Date().toISOString() })
      .eq("id", rec.id)
      .eq("user_id", userId);

    if (updateError) {
      toast.error(updateError.message);
    } else {
      toast.success(`Lançamento de ${formatCurrency(Number(rec.amount))} gerado! Próximo: ${formatDateBR(newNextDue)}`);
    }

    await loadData();
    setGeneratingId(null);
  };

  const generateAllPending = async () => {
    setGeneratingAll(true);
    const pending = recurrences.filter((r) => pendingIds.has(r.id));
    for (const rec of pending) {
      await generateTransaction(rec);
    }
    setGeneratingAll(false);
  };

  /* ---- Render ---- */

  const activeRecurrences = recurrences.filter((r) => r.active);
  const inactiveRecurrences = recurrences.filter((r) => !r.active);

  return (
    <div className="space-y-6 max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold">Recorrências</h2>
          <p className="text-sm text-muted-foreground">
            Gerencie suas cobranças recorrentes (assinaturas, contas fixas, etc.)
          </p>
        </div>
        <Button onClick={openCreate} className="gap-2">
          <Plus className="w-4 h-4" /> Nova recorrência
        </Button>
      </div>

      {/* Pending alert */}
      {pendingIds.size > 0 && (
        <Card className="p-4 border-warning/40 bg-warning-soft shadow-soft">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-warning/20 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-warning" />
              </div>
              <div>
                <p className="font-semibold text-sm">
                  {pendingIds.size} {pendingIds.size === 1 ? "recorrência vencida" : "recorrências vencidas"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Existem lançamentos pendentes que ainda não foram gerados.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={generateAllPending}
              disabled={generatingAll}
              className="gap-2"
            >
              <Play className="w-4 h-4" />
              {generatingAll ? "Gerando..." : "Gerar lançamentos pendentes"}
            </Button>
          </div>
        </Card>
      )}

      {loading && (
        <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">
          Carregando recorrências...
        </Card>
      )}

      {/* Active recurrences */}
      {!loading && activeRecurrences.length === 0 && inactiveRecurrences.length === 0 && (
        <Card className="p-8 text-center shadow-soft border-border">
          <CalendarClock className="w-12 h-12 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">Nenhuma recorrência cadastrada.</p>
          <p className="text-muted-foreground text-xs mt-1">
            Crie uma recorrência para acompanhar assinaturas e contas fixas.
          </p>
        </Card>
      )}

      {activeRecurrences.length > 0 && (
        <div>
          <h3 className="font-display font-bold text-sm text-muted-foreground mb-3 uppercase tracking-wider">
            Ativas ({activeRecurrences.length})
          </h3>
          <div className="grid md:grid-cols-2 gap-4">
            {activeRecurrences.map((rec) => {
              const cat = rec.category_id ? categoryMap.get(rec.category_id) : null;
              const acc = rec.account_id ? accountMap.get(rec.account_id) : null;
              const overdue = isOverdue(rec.next_due);
              const isPending = pendingIds.has(rec.id);
              const isGenerating = generatingId === rec.id;

              return (
                <Card
                  key={rec.id}
                  className={`p-5 shadow-soft border-border transition-all hover:shadow-elevated ${
                    overdue ? "border-l-4 border-l-destructive" : ""
                  }`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-lg"
                        style={{ backgroundColor: `${cat?.color || "#64748b"}20` }}
                      >
                        {cat?.icon || "🔄"}
                      </div>
                      <div>
                        <p className="font-semibold text-sm">{rec.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {cat?.name || "Sem categoria"}
                          {acc ? ` · ${acc.name}` : ""}
                        </p>
                      </div>
                    </div>
                    <p className="font-display font-bold text-lg">
                      {formatCurrency(Number(rec.amount))}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    <Badge variant="secondary" className="text-xs">
                      <RefreshCw className="w-3 h-3 mr-1" />
                      {FREQUENCY_LABELS[rec.frequency]}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      Próx: {formatDateBR(rec.next_due)}
                    </Badge>
                    {overdue && (
                      <Badge variant="destructive" className="text-xs">
                        Vencida
                      </Badge>
                    )}
                    {isPending && (
                      <Badge className="text-xs bg-warning text-warning-foreground border-0">
                        Pendente
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => generateTransaction(rec)}
                      disabled={isGenerating}
                      className="gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {isGenerating ? "Gerando..." : "Gerar lançamento"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => openEdit(rec)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => handleToggleActive(rec)}>
                      <RefreshCw className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => handleDelete(rec)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Inactive recurrences */}
      {inactiveRecurrences.length > 0 && (
        <div>
          <h3 className="font-display font-bold text-sm text-muted-foreground mb-3 uppercase tracking-wider">
            Inativas ({inactiveRecurrences.length})
          </h3>
          <div className="grid md:grid-cols-2 gap-4">
            {inactiveRecurrences.map((rec) => {
              const cat = rec.category_id ? categoryMap.get(rec.category_id) : null;
              const acc = rec.account_id ? accountMap.get(rec.account_id) : null;

              return (
                <Card key={rec.id} className="p-5 shadow-soft border-border opacity-60">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-lg"
                        style={{ backgroundColor: `${cat?.color || "#64748b"}20` }}
                      >
                        {cat?.icon || "🔄"}
                      </div>
                      <div>
                        <p className="font-semibold text-sm">{rec.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {cat?.name || "Sem categoria"}
                          {acc ? ` · ${acc.name}` : ""}
                        </p>
                      </div>
                    </div>
                    <p className="font-display font-bold text-lg text-muted-foreground">
                      {formatCurrency(Number(rec.amount))}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    <Badge variant="secondary" className="text-xs">
                      {FREQUENCY_LABELS[rec.frequency]}
                    </Badge>
                    <Badge variant="outline" className="text-xs text-muted-foreground">
                      Inativa
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={() => handleToggleActive(rec)}>
                      <RefreshCw className="w-3.5 h-3.5 mr-1" /> Reativar
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => openEdit(rec)}>
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => handleDelete(rec)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Editar recorrência" : "Nova recorrência"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs">Título *</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex: Netflix, Aluguel, Academia..."
                className="mt-1.5"
              />
            </div>
            <div>
              <Label className="text-xs">Valor (R$) *</Label>
              <Input
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="0,00"
                className="mt-1.5"
                type="text"
                inputMode="decimal"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Categoria</Label>
                <select
                  value={form.category_id}
                  onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Sem categoria</option>
                  {categories
                    .filter((c) => c.type === "expense" || c.type === "both")
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.icon ? `${c.icon} ` : ""}{c.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Conta</Label>
                <select
                  value={form.account_id}
                  onChange={(e) => setForm({ ...form, account_id: e.target.value })}
                  className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Sem conta</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Frequência *</Label>
                <select
                  value={form.frequency}
                  onChange={(e) =>
                    setForm({ ...form, frequency: e.target.value as Frequency })
                  }
                  className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="weekly">Semanal</option>
                  <option value="biweekly">Quinzenal</option>
                  <option value="monthly">Mensal</option>
                  <option value="yearly">Anual</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">Próximo vencimento *</Label>
                <Input
                  type="date"
                  value={form.next_due}
                  onChange={(e) => setForm({ ...form, next_due: e.target.value })}
                  className="mt-1.5"
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                checked={form.active}
                onCheckedChange={(checked) => setForm({ ...form, active: checked })}
              />
              <Label className="text-sm">Ativa</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Salvando..." : editingId ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteRecurrence !== null} onOpenChange={(open) => { if (!open) setDeleteRecurrence(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir recorrência?</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir a recorrência "{deleteRecurrence?.title}"? Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteRecurrence(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-destructive">Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Recurrences;
