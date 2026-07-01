import { useEffect, useState, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  Zap,
  Plus,
  Pencil,
  Trash2,
  FlaskConical,
  CheckCircle2,
  XCircle,
  ArrowLeft,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { logAudit } from "@/lib/audit-logger";
import { toast } from "sonner";
import {
  type AutomationRule,
  type ConditionType,
  type ActionType,
  matchesCondition,
  testRules,
} from "@/lib/automation-engine";

/* ------------------------------------------------------------------ */
/* Lookup types                                                        */
/* ------------------------------------------------------------------ */

type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };
type AccountRow = { id: string; name: string; type: string };

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

const CONDITION_LABELS: Record<ConditionType, string> = {
  contains: "Descrição contém",
  starts_with: "Descrição começa com",
  equals: "Descrição é igual a",
  regex: "Expressão regular",
};

const ACTION_LABELS: Record<ActionType, string> = {
  set_category: "Definir categoria",
  set_description: "Definir descrição",
  set_account: "Definir conta",
  set_installments: "Definir parcelas",
};

/* ------------------------------------------------------------------ */
/* Empty form                                                          */
/* ------------------------------------------------------------------ */

const EMPTY_FORM = {
  name: "",
  condition_type: "contains" as ConditionType,
  condition_value: "",
  action_type: "set_category" as ActionType,
  action_value: "",
  priority: 0,
  enabled: true,
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const AutomationRules = () => {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Test section
  const [testInput, setTestInput] = useState("");
  const [testResults, setTestResults] = useState<Array<{ rule: AutomationRule; matched: boolean }> | null>(null);
  const [testing, setTesting] = useState(false);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  /* ---- Data loading ---- */

  const loadData = async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    const userId = userData.user.id;

    const [rulesResult, catResult, accResult] = await Promise.all([
      supabase
        .from("automation_rules")
        .select("*")
        .eq("user_id", userId)
        .order("priority", { ascending: false }),
      supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId),
      supabase.from("accounts").select("id, name, type").eq("user_id", userId),
    ]);

    if (rulesResult.error) toast.error(rulesResult.error.message);
    if (catResult.error) toast.error(catResult.error.message);
    if (accResult.error) toast.error(accResult.error.message);

    setRules((rulesResult.data || []) as AutomationRule[]);
    setCategories((catResult.data || []) as CategoryRow[]);
    setAccounts((accResult.data || []) as AccountRow[]);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  /* ---- Human-readable helpers ---- */

  const describeCondition = (rule: AutomationRule) => {
    return `${CONDITION_LABELS[rule.condition_type]}: "${rule.condition_value}"`;
  };

  const describeAction = (rule: AutomationRule) => {
    switch (rule.action_type) {
      case "set_category": {
        const cat = categoryMap.get(rule.action_value);
        return `Categoria → ${cat ? `${cat.icon || ""} ${cat.name}`.trim() : rule.action_value}`;
      }
      case "set_description":
        return `Descrição → "${rule.action_value}"`;
      case "set_account": {
        const acc = accountMap.get(rule.action_value);
        return `Conta → ${acc ? acc.name : rule.action_value}`;
      }
      case "set_installments":
        return `Parcelas → ${rule.action_value}x`;
      default:
        return rule.action_value;
    }
  };

  /* ---- CRUD handlers ---- */

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (rule: AutomationRule) => {
    setEditingId(rule.id);
    setForm({
      name: rule.name,
      condition_type: rule.condition_type,
      condition_value: rule.condition_value,
      action_type: rule.action_type,
      action_value: rule.action_value,
      priority: rule.priority,
      enabled: rule.enabled,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error("Informe o nome da regra.");
      return;
    }
    if (!form.condition_value.trim()) {
      toast.error("Informe o valor da condição.");
      return;
    }
    if (!form.action_value.trim()) {
      toast.error("Informe o valor da ação.");
      return;
    }

    // Validate regex
    if (form.condition_type === "regex") {
      try {
        new RegExp(form.condition_value);
      } catch {
        toast.error("Expressão regular inválida.");
        return;
      }
    }

    // Validate installments
    if (form.action_type === "set_installments") {
      const n = parseInt(form.action_value, 10);
      if (!n || n < 1) {
        toast.error("Informe um número de parcelas válido.");
        return;
      }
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
      name: form.name.trim(),
      condition_type: form.condition_type,
      condition_value: form.condition_value.trim(),
      action_type: form.action_type,
      action_value: form.action_value.trim(),
      priority: form.priority,
      enabled: form.enabled,
      updated_at: new Date().toISOString(),
    };

    let error;
    if (editingId) {
      const beforeRule = rules.find(r => r.id === editingId);
      ({ error } = await supabase
        .from("automation_rules")
        .update(payload)
        .eq("id", editingId)
        .eq("user_id", userData.user.id));
      if (!error) {
        logAudit({
          entity: 'automation_rule',
          entity_id: editingId,
          action: 'update',
          before_data: beforeRule ? { name: beforeRule.name, condition_type: beforeRule.condition_type, condition_value: beforeRule.condition_value, action_type: beforeRule.action_type, action_value: beforeRule.action_value, priority: beforeRule.priority, enabled: beforeRule.enabled } : null,
          after_data: { name: payload.name, condition_type: payload.condition_type, condition_value: payload.condition_value, action_type: payload.action_type, action_value: payload.action_value, priority: payload.priority, enabled: payload.enabled },
        });
      }
    } else {
      const { data: newRule, error: insertError } = await supabase.from("automation_rules").insert(payload).select("id").single();
      error = insertError;
      if (!error && newRule) {
        logAudit({
          entity: 'automation_rule',
          entity_id: newRule.id,
          action: 'create',
          after_data: { name: payload.name, condition_type: payload.condition_type, condition_value: payload.condition_value, action_type: payload.action_type, action_value: payload.action_value, priority: payload.priority, enabled: payload.enabled },
        });
      }
    }

    if (error) {
      toast.error(error.message);
    } else {
      toast.success(editingId ? "Regra atualizada!" : "Regra criada!");
      setDialogOpen(false);
      await loadData();
    }
    setSaving(false);
  };

  const handleDelete = async (rule: AutomationRule) => {
    if (!confirm(`Excluir a regra "${rule.name}"?`)) return;

    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;

    const { error } = await supabase
      .from("automation_rules")
      .delete()
      .eq("id", rule.id)
      .eq("user_id", userData.user.id);

    if (error) {
      toast.error(error.message);
    } else {
      logAudit({
        entity: 'automation_rule',
        entity_id: rule.id,
        action: 'delete',
        before_data: { name: rule.name, condition_type: rule.condition_type, condition_value: rule.condition_value, action_type: rule.action_type, action_value: rule.action_value, priority: rule.priority, enabled: rule.enabled },
      });
      toast.success("Regra excluída!");
      await loadData();
    }
  };

  const handleToggleEnabled = async (rule: AutomationRule) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;

    const { error } = await supabase
      .from("automation_rules")
      .update({ enabled: !rule.enabled, updated_at: new Date().toISOString() })
      .eq("id", rule.id)
      .eq("user_id", userData.user.id);

    if (error) {
      toast.error(error.message);
    } else {
      logAudit({
        entity: 'automation_rule',
        entity_id: rule.id,
        action: 'update',
        before_data: { enabled: rule.enabled },
        after_data: { enabled: !rule.enabled },
        metadata: { toggle: true },
      });
      toast.success(rule.enabled ? "Regra desativada." : "Regra ativada.");
      await loadData();
    }
  };

  /* ---- Test handler ---- */

  const handleTest = async () => {
    if (!testInput.trim()) {
      toast.error("Digite uma descrição para testar.");
      return;
    }

    setTesting(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast.error("Faça login novamente.");
      setTesting(false);
      return;
    }

    const results = await testRules(userData.user.id, testInput.trim());
    setTestResults(results);
    setTesting(false);
  };

  /* ---- Action value input based on action_type ---- */

  const renderActionValueInput = () => {
    switch (form.action_type) {
      case "set_category":
        return (
          <select
            value={form.action_value}
            onChange={(e) => setForm({ ...form, action_value: e.target.value })}
            className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="">Selecione uma categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon ? `${c.icon} ` : ""}{c.name}
              </option>
            ))}
          </select>
        );
      case "set_account":
        return (
          <select
            value={form.action_value}
            onChange={(e) => setForm({ ...form, action_value: e.target.value })}
            className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="">Selecione uma conta</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        );
      case "set_installments":
        return (
          <Input
            type="number"
            min={1}
            value={form.action_value}
            onChange={(e) => setForm({ ...form, action_value: e.target.value })}
            placeholder="Número de parcelas"
            className="mt-1.5"
          />
        );
      case "set_description":
      default:
        return (
          <Input
            value={form.action_value}
            onChange={(e) => setForm({ ...form, action_value: e.target.value })}
            placeholder="Nova descrição"
            className="mt-1.5"
          />
        );
    }
  };

  /* ---- Render ---- */

  const enabledRules = rules.filter((r) => r.enabled);
  const disabledRules = rules.filter((r) => !r.enabled);

  return (
    <div className="space-y-6 max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <a
              href="/app/settings"
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </a>
            <h2 className="font-display text-2xl font-bold">⚡ Regras de Automação</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            Automatize a categorização de novos lançamentos
          </p>
        </div>
        <Button onClick={openCreate} className="gap-2">
          <Plus className="w-4 h-4" /> Nova regra
        </Button>
      </div>

      {loading && (
        <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">
          Carregando regras...
        </Card>
      )}

      {/* Empty state */}
      {!loading && rules.length === 0 && (
        <Card className="p-8 text-center shadow-soft border-border">
          <Zap className="w-12 h-12 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">Nenhuma regra cadastrada.</p>
          <p className="text-muted-foreground text-xs mt-1">
            Crie regras para categorizar automaticamente novos lançamentos com base na descrição.
          </p>
        </Card>
      )}

      {/* Enabled rules */}
      {enabledRules.length > 0 && (
        <div>
          <h3 className="font-display font-bold text-sm text-muted-foreground mb-3 uppercase tracking-wider">
            Ativas ({enabledRules.length})
          </h3>
          <div className="grid md:grid-cols-2 gap-4">
            {enabledRules.map((rule) => (
              <Card
                key={rule.id}
                className="p-5 shadow-soft border-border transition-all hover:shadow-elevated"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-primary-soft flex items-center justify-center">
                      <Zap className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <p className="font-semibold text-sm">{rule.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Prioridade: {rule.priority}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={rule.enabled}
                    onCheckedChange={() => handleToggleEnabled(rule)}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 mb-4">
                  <Badge variant="secondary" className="text-xs">
                    {describeCondition(rule)}
                  </Badge>
                  <Badge variant="outline" className="text-xs">
                    {describeAction(rule)}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(rule)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => handleDelete(rule)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Disabled rules */}
      {disabledRules.length > 0 && (
        <div>
          <h3 className="font-display font-bold text-sm text-muted-foreground mb-3 uppercase tracking-wider">
            Inativas ({disabledRules.length})
          </h3>
          <div className="grid md:grid-cols-2 gap-4">
            {disabledRules.map((rule) => (
              <Card
                key={rule.id}
                className="p-5 shadow-soft border-border opacity-60"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                      <Zap className="w-5 h-5 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="font-semibold text-sm">{rule.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Prioridade: {rule.priority}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={rule.enabled}
                    onCheckedChange={() => handleToggleEnabled(rule)}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 mb-4">
                  <Badge variant="secondary" className="text-xs">
                    {describeCondition(rule)}
                  </Badge>
                  <Badge variant="outline" className="text-xs text-muted-foreground">
                    {describeAction(rule)}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(rule)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => handleDelete(rule)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Test Section */}
      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg">🧪 Testar regras</h2>
            <p className="text-xs text-muted-foreground">
              Veja quais regras seriam aplicadas a uma descrição
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <Input
            value={testInput}
            onChange={(e) => setTestInput(e.target.value)}
            placeholder="Digite uma descrição para testar"
            className="flex-1"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleTest();
            }}
          />
          <Button onClick={handleTest} disabled={testing} className="gap-2">
            <FlaskConical className="w-4 h-4" />
            {testing ? "Testando..." : "Testar"}
          </Button>
        </div>

        {testResults !== null && (
          <div className="space-y-2">
            {testResults.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma regra cadastrada.</p>
            ) : (
              <>
                {testResults.filter((r) => r.matched).length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma regra corresponde a essa descrição.
                  </p>
                )}
                {testResults.map(({ rule, matched }) => (
                  <div
                    key={rule.id}
                    className={`flex items-center gap-3 p-3 rounded-lg border ${
                      matched
                        ? "border-green-500/30 bg-green-50 dark:bg-green-950/20"
                        : "border-border bg-muted/30"
                    }`}
                  >
                    {matched ? (
                      <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-muted-foreground shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium ${!matched ? "text-muted-foreground" : ""}`}>
                        {rule.name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {describeCondition(rule)} → {describeAction(rule)}
                      </p>
                    </div>
                    {!rule.enabled && (
                      <Badge variant="outline" className="text-xs shrink-0">
                        Inativa
                      </Badge>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Editar regra" : "Nova regra"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {/* Nome */}
            <div>
              <Label className="text-xs">Nome *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder='Ex: "Uber → Transporte"'
                className="mt-1.5"
              />
            </div>

            {/* Condição */}
            <div>
              <Label className="text-xs">Condição *</Label>
              <div className="grid grid-cols-2 gap-3 mt-1.5">
                <select
                  value={form.condition_type}
                  onChange={(e) =>
                    setForm({ ...form, condition_type: e.target.value as ConditionType })
                  }
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {(Object.keys(CONDITION_LABELS) as ConditionType[]).map((key) => (
                    <option key={key} value={key}>
                      {CONDITION_LABELS[key]}
                    </option>
                  ))}
                </select>
                <Input
                  value={form.condition_value}
                  onChange={(e) => setForm({ ...form, condition_value: e.target.value })}
                  placeholder={
                    form.condition_type === "regex"
                      ? "^uber.*"
                      : "Valor para comparação"
                  }
                />
              </div>
            </div>

            {/* Ação */}
            <div>
              <Label className="text-xs">Ação *</Label>
              <div className="mt-1.5">
                <select
                  value={form.action_type}
                  onChange={(e) =>
                    setForm({ ...form, action_type: e.target.value as ActionType, action_value: "" })
                  }
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm mb-2"
                >
                  {(Object.keys(ACTION_LABELS) as ActionType[]).map((key) => (
                    <option key={key} value={key}>
                      {ACTION_LABELS[key]}
                    </option>
                  ))}
                </select>
                {renderActionValueInput()}
              </div>
            </div>

            {/* Prioridade + Ativada */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Prioridade</Label>
                <Input
                  type="number"
                  value={form.priority}
                  onChange={(e) =>
                    setForm({ ...form, priority: parseInt(e.target.value, 10) || 0 })
                  }
                  className="mt-1.5"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Maior = executa primeiro
                </p>
              </div>
              <div className="flex items-center gap-3 pt-5">
                <Switch
                  checked={form.enabled}
                  onCheckedChange={(checked) => setForm({ ...form, enabled: checked })}
                />
                <Label className="text-sm">Ativada</Label>
              </div>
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
    </div>
  );
};

export default AutomationRules;
