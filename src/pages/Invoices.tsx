import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CreditCard, CalendarDays, CheckCircle2, ReceiptText, ChevronDown, ListChecks, X, RotateCcw, Clock } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { BankLogo, detectBankLogo } from "@/lib/bank-logos";
import { toast } from "sonner";

type AccountRow = { id: string; name: string; type: string; statement_closing_day: number | null; payment_due_day: number | null };
type TransactionRow = {
  id: string;
  account_id: string | null;
  category_id: string | null;
  description: string;
  amount: number;
  type: string;
  transaction_date: string;
  purchase_date: string | null;
  due_date: string | null;
  invoice_month: string | null;
  paid: boolean | null;
  installment_number: number | null;
  installment_total: number | null;
};

type InvoiceGroup = {
  key: string;
  account: AccountRow;
  invoiceMonth: string;
  dueDate: string | null;
  transactions: TransactionRow[];
  total: number;
  paidTotal: number;
  pendingTotal: number;
  paid: boolean;
};

type StatusFilter = "all" | "open" | "paid";

const formatDate = (value?: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR") : "-";
const formatMonth = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const monthInputValue = (value: string) => value.slice(0, 7);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const addMonths = (date: Date, months: number) => new Date(date.getFullYear(), date.getMonth() + months, 1);

const getInvoiceMonthFromClosing = (transaction: TransactionRow, account: AccountRow) => {
  const sourceDate = transaction.purchase_date || transaction.transaction_date;
  const purchase = new Date(`${sourceDate}T12:00:00`);
  const closingDay = Number(account.statement_closing_day || 0);
  const offset = closingDay > 0 && purchase.getDate() >= closingDay ? 1 : 0;
  return iso(addMonths(purchase, offset));
};

const getDueDateFromInvoiceMonth = (invoiceMonth: string, dueDay?: number | null) => {
  if (!dueDay) return null;
  const base = new Date(`${invoiceMonth}T12:00:00`);
  const lastDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const day = Math.min(Number(dueDay), lastDay);
  return iso(new Date(base.getFullYear(), base.getMonth(), day, 12, 0, 0));
};

const getStorageLogoUrl = (bank: BankLogo | null) => {
  if (!bank) return "";
  const { data } = supabase.storage.from("bank-logos").getPublicUrl(bank.fileName);
  return data.publicUrl;
};

const getInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

const InvoiceLogo = ({ account }: { account: AccountRow }) => {
  const detected = detectBankLogo(account.name);
  const logoUrl = getStorageLogoUrl(detected);
  const [failed, setFailed] = useState(false);

  if (logoUrl && !failed) {
    return (
      <div className="w-11 h-11 rounded-full border border-border overflow-hidden bg-white flex-shrink-0 shadow-sm">
        <img
          src={logoUrl}
          alt={`Logo ${detected?.label || account.name}`}
          className="w-full h-full object-cover rounded-full"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  if (detected) {
    return (
      <div className="w-11 h-11 rounded-full flex items-center justify-center font-bold text-xs flex-shrink-0 shadow-sm" style={{ backgroundColor: `${detected.color}18`, color: detected.color }}>
        {getInitials(detected.label)}
      </div>
    );
  }

  return (
    <div className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center flex-shrink-0 shadow-sm">
      <CreditCard className="w-5 h-5" />
    </div>
  );
};

const Invoices = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("open");
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const loadData = async () => {
    setLoading(true);
    setMessage("");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setMessage("Faça login novamente para carregar suas faturas.");
      setLoading(false);
      return;
    }
    const userId = userData.user.id;
    const [accountsResult, transactionsResult] = await Promise.all([
      supabase.from("accounts").select("id, name, type, statement_closing_day, payment_due_day").eq("user_id", userId).eq("type", "credit").order("name", { ascending: true }),
      supabase.from("transactions").select("id, account_id, category_id, description, amount, type, transaction_date, purchase_date, due_date, invoice_month, paid, installment_number, installment_total").eq("user_id", userId).eq("type", "expense").order("transaction_date", { ascending: true }),
    ]);
    if (accountsResult.error) setMessage(accountsResult.error.message);
    if (transactionsResult.error) setMessage(transactionsResult.error.message);
    setAccounts((accountsResult.data || []) as AccountRow[]);
    setTransactions((transactionsResult.data || []) as TransactionRow[]);
    setLoading(false);
  };

  useEffect(() => { loadData(); }, []);

  const invoices = useMemo(() => {
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const groups = new Map<string, InvoiceGroup>();

    transactions.forEach((transaction) => {
      const account = transaction.account_id ? accountById.get(transaction.account_id) : null;
      if (!account) return;
      const month = getInvoiceMonthFromClosing(transaction, account);
      const calculatedDueDate = getDueDateFromInvoiceMonth(month, account.payment_due_day) || transaction.due_date;
      const normalizedTransaction = { ...transaction, invoice_month: month, due_date: calculatedDueDate };
      const key = `${account.id}_${month}`;
      const current = groups.get(key) || { key, account, invoiceMonth: month, dueDate: calculatedDueDate, transactions: [], total: 0, paidTotal: 0, pendingTotal: 0, paid: false };
      current.transactions.push(normalizedTransaction);
      current.total += Number(transaction.amount || 0);
      if (transaction.paid) current.paidTotal += Number(transaction.amount || 0);
      else current.pendingTotal += Number(transaction.amount || 0);
      if (!current.dueDate && calculatedDueDate) current.dueDate = calculatedDueDate;
      current.paid = current.pendingTotal <= 0;
      groups.set(key, current);
    });

    return Array.from(groups.values()).sort((a, b) => b.invoiceMonth.localeCompare(a.invoiceMonth) || a.account.name.localeCompare(b.account.name));
  }, [accounts, transactions]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((invoice) => {
      if (selectedMonth && monthInputValue(invoice.invoiceMonth) !== selectedMonth) return false;
      if (selectedAccountId !== "all" && invoice.account.id !== selectedAccountId) return false;
      if (statusFilter === "open" && invoice.paid) return false;
      if (statusFilter === "paid" && !invoice.paid) return false;
      return true;
    });
  }, [invoices, selectedMonth, selectedAccountId, statusFilter]);

  const totals = useMemo(() => {
    return filteredInvoices.reduce((acc, invoice) => ({
      total: acc.total + invoice.total,
      paid: acc.paid + invoice.paidTotal,
      pending: acc.pending + invoice.pendingTotal,
    }), { total: 0, paid: 0, pending: 0 });
  }, [filteredInvoices]);

  const toggleExpanded = (key: string) => {
    setExpandedKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);
  };

  const clearFilters = () => {
    setSelectedMonth("");
    setSelectedAccountId("all");
    setStatusFilter("open");
  };

  const updateInvoicePaidStatus = async (invoice: InvoiceGroup, paid: boolean) => {
    try {
      setSavingId(invoice.key);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente.");
      const ids = invoice.transactions.map((transaction) => transaction.id);
      const { error } = await supabase
        .from("transactions")
        .update({ paid, paid_at: paid ? new Date().toISOString() : null })
        .in("id", ids)
        .eq("user_id", userData.user.id);
      if (error) throw error;
      toast.success(paid ? "Fatura marcada como paga." : "Pagamento da fatura desfeito.");
      await loadData();
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível atualizar a fatura.");
    } finally {
      setSavingId(null);
    }
  };

  const toggleTransactionPaid = async (transaction: TransactionRow) => {
    try {
      setSavingId(transaction.id);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente.");
      const nextPaid = !transaction.paid;
      const { error } = await supabase
        .from("transactions")
        .update({ paid: nextPaid, paid_at: nextPaid ? new Date().toISOString() : null })
        .eq("id", transaction.id)
        .eq("user_id", userData.user.id);
      if (error) throw error;
      toast.success(nextPaid ? "Compra marcada como paga." : "Compra marcada como pendente.");
      await loadData();
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível atualizar a compra.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl">Faturas de cartão</h2>
          <p className="text-sm text-muted-foreground mt-1">Acompanhe compras, parcelas, vencimentos e status das faturas.</p>
        </div>
      </div>

      <Card className="p-4 shadow-soft border-border">
        <div className="flex items-center gap-2 mb-3">
          <CalendarDays className="w-4 h-4 text-primary" />
          <h3 className="font-display font-bold">Filtro de fatura</h3>
        </div>
        <div className="grid md:grid-cols-[minmax(180px,240px)_minmax(180px,260px)_minmax(150px,190px)_auto] gap-3 items-end">
          <div>
            <Label className="text-xs">Mês/Ano</Label>
            <Input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label className="text-xs">Cartão</Label>
            <select value={selectedAccountId} onChange={(event) => setSelectedAccountId(event.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="all">Todos os cartões</option>
              {accounts.map((account) => <option key={account.id} value={account.id}>{detectBankLogo(account.name)?.label || account.name}</option>)}
            </select>
          </div>
          <div>
            <Label className="text-xs">Status</Label>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="open">Abertas</option>
              <option value="paid">Pagas</option>
              <option value="all">Todas</option>
            </select>
          </div>
          <Button type="button" variant="outline" onClick={clearFilters}>
            <X className="w-4 h-4 mr-2" /> Limpar filtros
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span className="rounded-full bg-secondary px-3 py-1">Faturas: {filteredInvoices.length}</span>
          <span className="rounded-full bg-secondary px-3 py-1">Total: {formatCurrency(totals.total)}</span>
          <span className="rounded-full bg-secondary px-3 py-1">Pago: {formatCurrency(totals.paid)}</span>
          <span className="rounded-full bg-secondary px-3 py-1">Pendente: {formatCurrency(totals.pending)}</span>
        </div>
      </Card>

      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">{message}</Card>}
      {loading && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">Carregando faturas...</Card>}

      {!loading && accounts.length === 0 && (
        <Card className="p-8 text-center shadow-soft border-border">
          <CreditCard className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
          <p className="font-semibold">Nenhum cartão de crédito cadastrado.</p>
          <p className="text-sm text-muted-foreground mt-1">Cadastre um cartão em Contas para começar a acompanhar faturas.</p>
        </Card>
      )}

      {!loading && accounts.length > 0 && filteredInvoices.length === 0 && (
        <Card className="p-8 text-center shadow-soft border-border">
          <ReceiptText className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
          <p className="font-semibold">Nenhuma fatura encontrada.</p>
          <p className="text-sm text-muted-foreground mt-1">Não há faturas para os filtros selecionados.</p>
        </Card>
      )}

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {filteredInvoices.map((invoice) => {
          const detected = detectBankLogo(invoice.account.name);
          const displayName = detected?.label || invoice.account.name;
          const isExpanded = expandedKeys.includes(invoice.key);
          const isSaving = savingId === invoice.key;
          return (
            <Card key={invoice.key} className="p-5 shadow-soft border-border overflow-hidden">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <InvoiceLogo account={invoice.account} />
                    <div className="min-w-0">
                      <p className="font-display font-bold truncate">{displayName}</p>
                      {detected && invoice.account.name !== detected.label && <p className="text-[11px] text-muted-foreground truncate">{invoice.account.name}</p>}
                      <p className="text-xs text-muted-foreground capitalize">{formatMonth(invoice.invoiceMonth)}</p>
                    </div>
                  </div>
                </div>
                <Badge variant="outline" className={invoice.paid ? "border-success text-success" : "border-warning text-warning"}>{invoice.paid ? "Paga" : "Pendente"}</Badge>
              </div>

              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="rounded-xl bg-secondary/50 p-3"><p className="text-[11px] text-muted-foreground">Total</p><p className="font-bold">{formatCurrency(invoice.total)}</p></div>
                <div className="rounded-xl bg-secondary/50 p-3"><p className="text-[11px] text-muted-foreground">Pago</p><p className="font-bold text-success">{formatCurrency(invoice.paidTotal)}</p></div>
                <div className="rounded-xl bg-secondary/50 p-3"><p className="text-[11px] text-muted-foreground">Pendente</p><p className="font-bold text-warning">{formatCurrency(invoice.pendingTotal)}</p></div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground mb-4">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4" />
                  <span>Vencimento: {formatDate(invoice.dueDate)}</span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleExpanded(invoice.key)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium text-foreground hover:bg-secondary/80 transition-colors"
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  {isExpanded ? "Ocultar compras" : `Ver compras (${invoice.transactions.length})`}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${isExpanded ? "rotate-180" : ""}`} />
                </button>
              </div>

              <div className={`transition-all duration-500 ease-in-out ${isExpanded ? "max-h-80 opacity-100 mb-4" : "max-h-0 opacity-0 mb-0"} overflow-hidden`}>
                <div className="space-y-2 max-h-72 overflow-auto rounded-2xl border border-border bg-secondary/20 p-2 pr-1">
                  {invoice.transactions.map((transaction) => {
                    const itemSaving = savingId === transaction.id;
                    return (
                      <div key={transaction.id} className="flex items-center justify-between rounded-xl bg-card px-3 py-2 text-sm shadow-sm gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium truncate">{transaction.description}</p>
                          <p className="text-xs text-muted-foreground">Compra: {formatDate(transaction.purchase_date)} {transaction.installment_total ? `• ${transaction.installment_number}/${transaction.installment_total}` : ""}</p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="font-semibold">{formatCurrency(Number(transaction.amount))}</p>
                          <button
                            type="button"
                            disabled={Boolean(savingId)}
                            onClick={() => toggleTransactionPaid(transaction)}
                            className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${transaction.paid ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}
                            title={transaction.paid ? "Marcar como pendente" : "Marcar como pago"}
                          >
                            {transaction.paid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                            {itemSaving ? "Salvando..." : transaction.paid ? "Pago" : "Pendente"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                {!invoice.paid ? (
                  <Button type="button" disabled={Boolean(savingId)} onClick={() => updateInvoicePaidStatus(invoice, true)} className="flex-1 gradient-primary text-primary-foreground shadow-glow">
                    <CheckCircle2 className="w-4 h-4 mr-2" /> {isSaving ? "Salvando..." : "Marcar fatura como paga"}
                  </Button>
                ) : (
                  <Button type="button" disabled={Boolean(savingId)} variant="outline" onClick={() => updateInvoicePaidStatus(invoice, false)} className="flex-1">
                    <RotateCcw className="w-4 h-4 mr-2" /> {isSaving ? "Salvando..." : "Desfazer pagamento"}
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default Invoices;
