import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  ChevronDown,
  ArrowLeft,
  ClipboardList,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { computeChanges } from "@/lib/audit-logger";
import { format } from "date-fns";

type AuditLogRow = {
  id: string;
  entity: string;
  entity_id: string;
  action: string;
  before_data: Record<string, any> | null;
  after_data: Record<string, any> | null;
  metadata: Record<string, any> | null;
  created_at: string;
};

const entityLabels: Record<string, string> = {
  transaction: "Transação",
  account: "Conta",
  recurring_transaction: "Recorrência",
  automation_rule: "Regra de Automação",
};

const actionLabels: Record<string, string> = {
  create: "criado(a)",
  update: "editado(a)",
  delete: "excluído(a)",
  pay: "pago(a)",
  unpay: "pagamento desfeito",
};

const entityFilterOptions = [
  { value: "", label: "Todos" },
  { value: "transaction", label: "Transações" },
  { value: "account", label: "Contas" },
  { value: "recurring_transaction", label: "Recorrências" },
  { value: "automation_rule", label: "Regras de Automação" },
];

const actionFilterOptions = [
  { value: "", label: "Todos" },
  { value: "create", label: "Criação" },
  { value: "update", label: "Edição" },
  { value: "delete", label: "Exclusão" },
  { value: "pay", label: "Pagamento" },
  { value: "unpay", label: "Pagamento desfeito" },
];

const ActionIcon = ({ action }: { action: string }) => {
  switch (action) {
    case "create":
      return <Plus className="w-4 h-4" />;
    case "update":
      return <Pencil className="w-4 h-4" />;
    case "delete":
      return <Trash2 className="w-4 h-4" />;
    case "pay":
      return <Check className="w-4 h-4" />;
    case "unpay":
      return <X className="w-4 h-4" />;
    default:
      return <Pencil className="w-4 h-4" />;
  }
};

const actionColor = (action: string) => {
  switch (action) {
    case "create":
      return "bg-success/10 text-success";
    case "update":
      return "bg-primary/10 text-primary";
    case "delete":
      return "bg-destructive/10 text-destructive";
    case "pay":
      return "bg-success/10 text-success";
    case "unpay":
      return "bg-warning/10 text-warning";
    default:
      return "bg-muted text-muted-foreground";
  }
};

const timelineColor = (action: string) => {
  switch (action) {
    case "create":
      return "bg-success";
    case "update":
      return "bg-primary";
    case "delete":
      return "bg-destructive";
    case "pay":
      return "bg-success";
    case "unpay":
      return "bg-warning";
    default:
      return "bg-muted-foreground";
  }
};

const getEntityDescription = (entry: AuditLogRow): string => {
  const data = entry.after_data || entry.before_data;
  if (!data) return "";
  return data.description || data.name || data.title || "";
};

const fieldLabels: Record<string, string> = {
  type: "Tipo",
  amount: "Valor",
  description: "Descrição",
  account_id: "Conta",
  category_id: "Categoria",
  paid: "Pago",
  name: "Nome",
  title: "Título",
  frequency: "Frequência",
  next_due: "Próximo vencimento",
  active: "Ativo",
  initial_balance: "Saldo inicial",
  current_balance: "Saldo atual",
  condition_type: "Tipo de condição",
  condition_value: "Valor da condição",
  action_type: "Tipo de ação",
  action_value: "Valor da ação",
  priority: "Prioridade",
  enabled: "Ativada",
};

const formatFieldValue = (key: string, value: any): string => {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (key === "amount" && typeof value === "number") {
    return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  return String(value);
};

const PAGE_SIZE = 20;

const AuditLog = () => {
  const [entries, setEntries] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [entityFilter, setEntityFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const fetchEntries = async (offset = 0, append = false) => {
    if (offset === 0) setLoading(true);
    else setLoadingMore(true);

    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData?.user) return;

      let query = supabase
        .from("audit_log")
        .select("id, entity, entity_id, action, before_data, after_data, metadata, created_at")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);

      if (entityFilter) query = query.eq("entity", entityFilter);
      if (actionFilter) query = query.eq("action", actionFilter);
      if (startDate) query = query.gte("created_at", `${startDate}T00:00:00`);
      if (endDate) query = query.lte("created_at", `${endDate}T23:59:59`);

      const { data, error } = await query;
      if (error) {
        console.error("Error fetching audit logs:", error);
        return;
      }

      const rows = (data || []) as AuditLogRow[];
      if (append) {
        setEntries((prev) => [...prev, ...rows]);
      } else {
        setEntries(rows);
      }
      setHasMore(rows.length === PAGE_SIZE);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchEntries(0, false);
  }, [entityFilter, actionFilter, startDate, endDate]);

  const loadMore = () => {
    fetchEntries(entries.length, true);
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderDetails = (entry: AuditLogRow) => {
    if (entry.action === "update" && entry.before_data && entry.after_data) {
      const changes = computeChanges(entry.before_data, entry.after_data);
      const keys = Object.keys(changes);
      if (keys.length === 0) return <p className="text-xs text-muted-foreground">Nenhuma alteração detectada.</p>;
      return (
        <div className="space-y-1.5">
          {keys.map((key) => (
            <div key={key} className="text-xs">
              <span className="font-medium text-foreground">{fieldLabels[key] || key}:</span>{" "}
              <span className="text-muted-foreground">
                {formatFieldValue(key, changes[key].from)} → {formatFieldValue(key, changes[key].to)}
              </span>
            </div>
          ))}
        </div>
      );
    }

    if (entry.action === "create" && entry.after_data) {
      const relevantKeys = Object.keys(entry.after_data).filter(
        (k) => !["user_id", "created_at", "updated_at", "paid_at", "source", "invoice_month"].includes(k)
      );
      return (
        <div className="space-y-1.5">
          {relevantKeys.map((key) => (
            <div key={key} className="text-xs">
              <span className="font-medium text-foreground">{fieldLabels[key] || key}:</span>{" "}
              <span className="text-muted-foreground">{formatFieldValue(key, entry.after_data![key])}</span>
            </div>
          ))}
        </div>
      );
    }

    if (entry.action === "delete" && entry.before_data) {
      const relevantKeys = Object.keys(entry.before_data).filter(
        (k) => !["id", "user_id", "created_at", "updated_at", "paid_at", "source", "invoice_month"].includes(k)
      );
      return (
        <div className="space-y-1.5">
          {relevantKeys.map((key) => (
            <div key={key} className="text-xs">
              <span className="font-medium text-foreground">{fieldLabels[key] || key}:</span>{" "}
              <span className="text-muted-foreground">{formatFieldValue(key, entry.before_data![key])}</span>
            </div>
          ))}
        </div>
      );
    }

    if ((entry.action === "pay" || entry.action === "unpay") && entry.after_data) {
      return (
        <div className="text-xs">
          <span className="font-medium text-foreground">Status:</span>{" "}
          <span className="text-muted-foreground">
            {entry.before_data?.paid ? "Pago" : "Pendente"} → {entry.after_data.paid ? "Pago" : "Pendente"}
          </span>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-5 max-w-full">
      <div className="flex items-center gap-2 mb-1">
        <a href="/app/settings" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </a>
        <h2 className="font-display text-2xl font-bold">📋 Histórico de Alterações</h2>
      </div>

      <Card className="p-4 shadow-soft border-border">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <Label className="text-xs">Entidade</Label>
            <select
              value={entityFilter}
              onChange={(e) => setEntityFilter(e.target.value)}
              className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {entityFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Ação</Label>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {actionFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">De</Label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1.5"
            />
          </div>
          <div>
            <Label className="text-xs">Até</Label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1.5"
            />
          </div>
        </div>
      </Card>

      {loading ? (
        <Card className="p-6 text-sm text-muted-foreground shadow-soft border-border">
          Carregando histórico...
        </Card>
      ) : entries.length === 0 ? (
        <Card className="p-8 text-center shadow-soft border-border">
          <ClipboardList className="w-12 h-12 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">Nenhuma alteração registrada.</p>
          <p className="text-muted-foreground text-xs mt-1">
            As alterações nas suas transações, contas e regras aparecerão aqui.
          </p>
        </Card>
      ) : (
        <div className="relative">
          {/* Timeline connector line */}
          <div className="absolute left-[19px] top-0 bottom-0 w-0.5 bg-border" />

          <div className="space-y-3">
            {entries.map((entry) => {
              const isExpanded = expandedIds.has(entry.id);
              const entityLabel = entityLabels[entry.entity] || entry.entity;
              const actionLabel = actionLabels[entry.action] || entry.action;
              const entityDesc = getEntityDescription(entry);
              const formattedDate = format(new Date(entry.created_at), "dd/MM/yyyy HH:mm");

              return (
                <div key={entry.id} className="relative pl-12">
                  {/* Timeline dot */}
                  <div className={`absolute left-[12px] top-4 w-4 h-4 rounded-full border-2 border-background ${timelineColor(entry.action)}`} />

                  <Card className="p-4 shadow-soft border-border">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${actionColor(entry.action)}`}>
                          <ActionIcon action={entry.action} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-sm">
                            {entityLabel} {actionLabel}
                          </p>
                          {entityDesc && (
                            <p className="text-xs text-muted-foreground truncate">{entityDesc}</p>
                          )}
                          {entry.metadata?.source === "invoice_payment" && (
                            <p className="text-xs text-muted-foreground">via pagamento de fatura</p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-xs text-muted-foreground">{formattedDate}</span>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(entry.id)}
                          className="p-1 rounded-md hover:bg-secondary"
                        >
                          <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-border">
                        {renderDetails(entry)}
                        {entry.metadata && Object.keys(entry.metadata).length > 0 && (
                          <div className="mt-2 pt-2 border-t border-border/50">
                            <p className="text-[11px] text-muted-foreground font-medium mb-1">Metadados</p>
                            {Object.entries(entry.metadata).map(([key, value]) => (
                              <div key={key} className="text-xs text-muted-foreground">
                                {key}: {String(value)}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                </div>
              );
            })}
          </div>

          {hasMore && (
            <div className="text-center mt-4 pl-12">
              <Button
                variant="outline"
                onClick={loadMore}
                disabled={loadingMore}
              >
                {loadingMore ? "Carregando..." : "Carregar mais"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AuditLog;
