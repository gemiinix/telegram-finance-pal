import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { CalendarDays, CheckCircle2, ChevronDown, CreditCard, ListChecks, ReceiptText, RotateCcw, X, Wallet } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { detectBankLogo } from "@/lib/bank-logos";
import { logAudit } from "@/lib/audit-logger";
import { toast } from "sonner";

type AccountRow = { id: string; name: string; type: string; current_balance: number | null; statement_closing_day: number | null; payment_due_day: number | null };
type PayableAccountRow = { id: string; name: string; type: string; current_balance: number | null };
type TransactionRow = { id: string; account_id: string | null; description: string; amount: number; type: string; transaction_date: string; purchase_date: string | null; due_date: string | null; invoice_month: string | null; paid: boolean | null; installment_number: number | null; installment_total: number | null };
type InvoiceGroup = { key: string; account: AccountRow; invoiceMonth: string; dueDate: string | null; transactions: TransactionRow[]; total: number; paidTotal: number; pendingTotal: number; paid: boolean };
type StatusFilter = "all" | "open" | "paid";

const iso = (date: Date) => date.toISOString().slice(0, 10);
const addMonths = (date: Date, months: number) => new Date(date.getFullYear(), date.getMonth() + months, 1);
const formatDate = (value?: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR") : "-";
const formatMonth = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const monthInputValue = (value: string) => value.slice(0, 7);

const getInvoiceMonth = (transaction: TransactionRow, account: AccountRow) => {
  const sourceDate = transaction.purchase_date || transaction.transaction_date;
  const purchase = new Date(`${sourceDate}T12:00:00`);
  const closingDay = Number(account.statement_closing_day || 0);
  const dueDay = Number(account.payment_due_day || 0);
  const closingMonthOffset = closingDay > 0 && purchase.getDate() >= closingDay ? 1 : 0;
  const dueMonthOffset = closingDay > 0 && dueDay > 0 && dueDay <= closingDay ? 1 : 0;
  const parcelOffset = transaction.installment_number && transaction.installment_total ? Math.max(0, Number(transaction.installment_number) - 1) : 0;
  return iso(addMonths(purchase, closingMonthOffset + dueMonthOffset + parcelOffset));
};

const getDueDate = (invoiceMonth: string, dueDay?: number | null) => {
  if (!dueDay) return null;
  const base = new Date(`${invoiceMonth}T12:00:00`);
  const lastDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  return iso(new Date(base.getFullYear(), base.getMonth(), Math.min(Number(dueDay), lastDay), 12, 0, 0));
};

const logoPublicUrl = (name: string) => {
  const bank = detectBankLogo(name);
  if (!bank) return "";
  return supabase.storage.from("bank-logos").getPublicUrl(bank.fileName).data.publicUrl;
};

const InvoiceLogo = ({ account }: { account: AccountRow }) => {
  const [failed, setFailed] = useState(false);
  const logoUrl = logoPublicUrl(account.name);
  if (logoUrl && !failed) return <div className="w-11 h-11 rounded-full overflow-hidden border border-border bg-white shadow-sm"><img src={logoUrl} alt={account.name} onError={() => setFailed(true)} className="w-full h-full object-cover" /></div>;
  return <div className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shadow-sm"><CreditCard className="w-5 h-5" /></div>;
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

  // Payment modal state
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceGroup | null>(null);
  const [payableAccounts, setPayableAccounts] = useState<PayableAccountRow[]>([]);
  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [paymentDate, setPaymentDate] = useState(iso(new Date()));
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [paymentProcessing, setPaymentProcessing] = useState(false);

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
      supabase.from("accounts").select("id, name, type, current_balance, statement_closing_day, payment_due_day").eq("user_id", userId).eq("type", "credit").order("name", { ascending: true }),
      supabase.from("transactions").select("id, account_id, description, amount, type, transaction_date, purchase_date, due_date, invoice_month, paid, installment_number, installment_total").eq("user_id", userId).eq("type", "expense").order("transaction_date", { ascending: true }),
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
      const invoiceMonth = getInvoiceMonth(transaction, account);
      const dueDate = getDueDate(invoiceMonth, account.payment_due_day) || transaction.due_date;
      const key = `${account.id}_${invoiceMonth}`;
      const current = groups.get(key) || { key, account, invoiceMonth, dueDate, transactions: [], total: 0, paidTotal: 0, pendingTotal: 0, paid: false };
      current.transactions.push({ ...transaction, invoice_month: invoiceMonth, due_date: dueDate });
      current.total += Number(transaction.amount || 0);
      if (transaction.paid) current.paidTotal += Number(transaction.amount || 0);
      else current.pendingTotal += Number(transaction.amount || 0);
      current.paid = current.pendingTotal <= 0;
      groups.set(key, current);
    });
    return Array.from(groups.values()).sort((a, b) => b.invoiceMonth.localeCompare(a.invoiceMonth) || a.account.name.localeCompare(b.account.name));
  }, [accounts, transactions]);

  const filteredInvoices = useMemo(() => invoices.filter((invoice) => {
    if (selectedMonth && monthInputValue(invoice.invoiceMonth) !== selectedMonth) return false;
    if (selectedAccountId !== "all" && invoice.account.id !== selectedAccountId) return false;
    if (statusFilter === "open" && invoice.paid) return false;
    if (statusFilter === "paid" && !invoice.paid) return false;
    return true;
  }), [invoices, selectedMonth, selectedAccountId, statusFilter]);

  const totals = filteredInvoices.reduce((acc, invoice) => ({ total: acc.total + invoice.total, paid: acc.paid + invoice.paidTotal, pending: acc.pending + invoice.pendingTotal }), { total: 0, paid: 0, pending: 0 });

  const clearFilters = () => { setSelectedMonth(""); setSelectedAccountId("all"); setStatusFilter("open"); };
  const toggleExpanded = (key: string) => setExpandedKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key]);

  // Open payment modal — fetches non-credit accounts and pre-fills values
  const openPaymentModal = async (invoice: InvoiceGroup) => {
    // Prevent paying an already-paid invoice
    if (invoice.paid) {
      toast.info("Esta fatura já foi liquidada.");
      return;
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { toast.error("Faça login novamente."); return; }
    const { data: accs, error } = await supabase
      .from("accounts")
      .select("id, name, type, current_balance")
      .eq("user_id", userData.user.id)
      .neq("type", "credit")
      .order("name", { ascending: true });
    if (error) { toast.error(error.message); return; }
    setPayableAccounts((accs || []) as PayableAccountRow[]);
    setPaymentInvoice(invoice);
    setPaymentAccountId("");
    setPaymentDate(iso(new Date()));
    setPaymentAmount(invoice.pendingTotal.toFixed(2));
    setPaymentNote("");
    setPaymentModalOpen(true);
  };

  // Confirm payment — atomic: mark paid + create transaction + update balance
  const confirmPayment = async () => {
    if (!paymentInvoice || !paymentAccountId) return;
    const amount = parseFloat(paymentAmount);
    if (isNaN(amount) || amount <= 0) { toast.error("Informe um valor válido."); return; }
    try {
      setPaymentProcessing(true);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente.");
      const userId = userData.user.id;

      // 1. Mark all invoice transactions as paid
      const ids = paymentInvoice.transactions.map((t) => t.id);
      const { error: updateError } = await supabase
        .from("transactions")
        .update({ paid: true, paid_at: new Date().toISOString() })
        .in("id", ids)
        .eq("user_id", userId);
      if (updateError) throw updateError;

      // 2. Find "Outros" category (existing, never create new)
      const { data: categories } = await supabase
        .from("categories")
        .select("id")
        .eq("user_id", userId)
        .ilike("name", "Outros")
        .limit(1);
      const categoryId = categories && categories.length > 0 ? categories[0].id : null;

      // 3. Create real payment transaction on the paying account
      const displayName = detectBankLogo(paymentInvoice.account.name)?.label || paymentInvoice.account.name;
      const description = paymentNote
        ? `Pagamento fatura ${displayName} — ${paymentNote}`
        : `Pagamento fatura ${displayName}`;
      const { data: paymentTxData, error: insertError } = await supabase
        .from("transactions")
        .insert({
          user_id: userId,
          type: "expense",
          amount,
          description,
          transaction_date: paymentDate,
          paid: true,
          paid_at: new Date().toISOString(),
          source: "manual",
          account_id: paymentAccountId,
          category_id: categoryId,
        })
        .select("id")
        .single();
      if (insertError) throw insertError;
      if (paymentTxData) {
        logAudit({
          entity: 'transaction',
          entity_id: paymentTxData.id,
          action: 'create',
          after_data: { type: 'expense', amount, description, account_id: paymentAccountId, paid: true },
          metadata: { source: 'invoice_payment', invoice_account: paymentInvoice.account.name, invoice_month: paymentInvoice.invoiceMonth },
        });
      }

      // 4. Decrement current_balance of paying account
      const selectedAccount = payableAccounts.find((a) => a.id === paymentAccountId);
      if (selectedAccount) {
        const newBalance = (selectedAccount.current_balance ?? 0) - amount;
        const { error: balanceError } = await supabase
          .from("accounts")
          .update({ current_balance: newBalance })
          .eq("id", paymentAccountId)
          .eq("user_id", userId);
        if (balanceError) throw balanceError;
      }

      toast.success("Fatura paga com sucesso!");
      setPaymentModalOpen(false);
      await loadData();
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível registrar o pagamento.");
    } finally {
      setPaymentProcessing(false);
    }
  };

  // Undo payment — marks transactions as unpaid, removes payment transaction, restores balance
  const undoPayment = async (invoice: InvoiceGroup) => {
    try {
      setSavingId(invoice.key);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente.");
      const userId = userData.user.id;

      // Mark invoice transactions as unpaid
      const ids = invoice.transactions.map((t) => t.id);
      const { error: updateError } = await supabase
        .from("transactions")
        .update({ paid: false, paid_at: null })
        .in("id", ids)
        .eq("user_id", userId);
      if (updateError) throw updateError;

      // Find and delete the payment transaction + restore account balance
      const displayName = detectBankLogo(invoice.account.name)?.label || invoice.account.name;
      const paymentDesc = `Pagamento fatura ${displayName}`;
      const { data: paymentTxns } = await supabase
        .from("transactions")
        .select("id, account_id, amount")
        .eq("user_id", userId)
        .eq("type", "expense")
        .eq("source", "manual")
        .ilike("description", `${paymentDesc}%`)
        .order("created_at", { ascending: false })
        .limit(1);

      if (paymentTxns && paymentTxns.length > 0) {
        const paymentTxn = paymentTxns[0];
        // Restore account balance
        if (paymentTxn.account_id) {
          const { data: accData } = await supabase
            .from("accounts")
            .select("current_balance")
            .eq("id", paymentTxn.account_id)
            .eq("user_id", userId)
            .single();
          if (accData) {
            const restoredBalance = (accData.current_balance ?? 0) + Number(paymentTxn.amount);
            await supabase
              .from("accounts")
              .update({ current_balance: restoredBalance })
              .eq("id", paymentTxn.account_id)
              .eq("user_id", userId);
          }
        }
        // Delete the payment transaction
        await supabase
          .from("transactions")
          .delete()
          .eq("id", paymentTxn.id)
          .eq("user_id", userId);
      }

      toast.success("Pagamento da fatura desfeito.");
      await loadData();
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível desfazer o pagamento.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-5 max-w-7xl">
      <div><h2 className="font-display font-bold text-xl">Faturas de cartão</h2><p className="text-sm text-muted-foreground mt-1">Acompanhe compras, parcelas, vencimentos e status das faturas.</p></div>
      <Card className="p-4 shadow-soft border-border">
        <div className="flex items-center gap-2 mb-3"><CalendarDays className="w-4 h-4 text-primary" /><h3 className="font-display font-bold">Filtro de fatura</h3></div>
        <div className="grid md:grid-cols-[minmax(180px,240px)_minmax(180px,260px)_minmax(150px,190px)_auto] gap-3 items-end">
          <div><Label className="text-xs">Mês/Ano</Label><Input type="month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="mt-1.5" /></div>
          <div><Label className="text-xs">Cartão</Label><select value={selectedAccountId} onChange={(event) => setSelectedAccountId(event.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"><option value="all">Todos os cartões</option>{accounts.map((account) => <option key={account.id} value={account.id}>{detectBankLogo(account.name)?.label || account.name}</option>)}</select></div>
          <div><Label className="text-xs">Status</Label><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"><option value="open">Abertas</option><option value="paid">Pagas</option><option value="all">Todas</option></select></div>
          <Button type="button" variant="outline" onClick={clearFilters}><X className="w-4 h-4 mr-2" /> Limpar filtros</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground"><span className="rounded-full bg-secondary px-3 py-1">Faturas: {filteredInvoices.length}</span><span className="rounded-full bg-secondary px-3 py-1">Total: {formatCurrency(totals.total)}</span><span className="rounded-full bg-secondary px-3 py-1">Pago: {formatCurrency(totals.paid)}</span><span className="rounded-full bg-secondary px-3 py-1">Pendente: {formatCurrency(totals.pending)}</span></div>
      </Card>
      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">{message}</Card>}
      {loading && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">Carregando faturas...</Card>}
      {!loading && accounts.length === 0 && <Card className="p-8 text-center shadow-soft border-border"><CreditCard className="w-10 h-10 mx-auto text-muted-foreground mb-3" /><p className="font-semibold">Nenhum cartão de crédito cadastrado.</p><p className="text-sm text-muted-foreground mt-1">Cadastre um cartão em Contas para começar a acompanhar faturas.</p></Card>}
      {!loading && accounts.length > 0 && filteredInvoices.length === 0 && <Card className="p-8 text-center shadow-soft border-border"><ReceiptText className="w-10 h-10 mx-auto text-muted-foreground mb-3" /><p className="font-semibold">Nenhuma fatura encontrada.</p><p className="text-sm text-muted-foreground mt-1">Não há faturas para os filtros selecionados.</p></Card>}
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {filteredInvoices.map((invoice) => {
          const isExpanded = expandedKeys.includes(invoice.key);
          const displayName = detectBankLogo(invoice.account.name)?.label || invoice.account.name;
          const isSaving = savingId === invoice.key;
          return <Card key={invoice.key} className="p-5 shadow-soft border-border overflow-hidden">
            <div className="flex items-start justify-between gap-3 mb-4"><div className="flex items-center gap-3 min-w-0"><InvoiceLogo account={invoice.account} /><div className="min-w-0"><p className="font-display font-bold truncate">{displayName}</p><p className="text-xs text-muted-foreground capitalize">{formatMonth(invoice.invoiceMonth)}</p></div></div><Badge variant="outline" className={invoice.paid ? "border-success text-success" : "border-warning text-warning"}>{invoice.paid ? "Paga" : "Pendente"}</Badge></div>
            <div className="grid grid-cols-3 gap-3 mb-4"><div className="rounded-xl bg-secondary/50 p-3"><p className="text-[11px] text-muted-foreground">Total</p><p className="font-bold">{formatCurrency(invoice.total)}</p></div><div className="rounded-xl bg-secondary/50 p-3"><p className="text-[11px] text-muted-foreground">Pago</p><p className="font-bold text-success">{formatCurrency(invoice.paidTotal)}</p></div><div className="rounded-xl bg-secondary/50 p-3"><p className="text-[11px] text-muted-foreground">Pendente</p><p className="font-bold text-warning">{formatCurrency(invoice.pendingTotal)}</p></div></div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground mb-4"><div className="flex items-center gap-2"><CalendarDays className="w-4 h-4" /><span>Vencimento: {formatDate(invoice.dueDate)}</span></div><button type="button" onClick={() => toggleExpanded(invoice.key)} className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium text-foreground"><ListChecks className="w-3.5 h-3.5" />{isExpanded ? "Ocultar compras" : `Ver compras (${invoice.transactions.length})`}<ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`} /></button></div>
            <div className={`transition-all duration-500 ease-in-out ${isExpanded ? "max-h-80 opacity-100 mb-4" : "max-h-0 opacity-0 mb-0"} overflow-hidden`}><div className="space-y-2 max-h-72 overflow-auto rounded-2xl border border-border bg-secondary/20 p-2">{invoice.transactions.map((transaction) => <div key={transaction.id} className="flex items-center justify-between rounded-xl bg-card px-3 py-2 text-sm shadow-sm gap-3"><div className="min-w-0"><p className="font-medium truncate">{transaction.description}</p><p className="text-xs text-muted-foreground">Compra: {formatDate(transaction.purchase_date)} {transaction.installment_total ? `• ${transaction.installment_number}/${transaction.installment_total}` : ""}</p></div><div className="text-right flex-shrink-0"><p className="font-semibold">{formatCurrency(Number(transaction.amount))}</p><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${transaction.paid ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{transaction.paid ? "Pago" : "Pendente"}</span></div></div>)}</div></div>
            {!invoice.paid ? <Button type="button" disabled={Boolean(savingId)} onClick={() => openPaymentModal(invoice)} className="w-full gradient-primary text-primary-foreground shadow-glow"><CheckCircle2 className="w-4 h-4 mr-2" /> {isSaving ? "Salvando..." : "Marcar fatura como paga"}</Button> : <Button type="button" disabled={Boolean(savingId)} variant="outline" onClick={() => undoPayment(invoice)} className="w-full"><RotateCcw className="w-4 h-4 mr-2" /> {isSaving ? "Salvando..." : "Desfazer pagamento"}</Button>}
          </Card>;
        })}
      </div>

      {/* Payment Modal */}
      <Dialog open={paymentModalOpen} onOpenChange={(open) => { if (!paymentProcessing) setPaymentModalOpen(open); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wallet className="w-5 h-5 text-primary" />
              Registrar pagamento da fatura
            </DialogTitle>
            <DialogDescription>
              {paymentInvoice && (
                <>
                  {detectBankLogo(paymentInvoice.account.name)?.label || paymentInvoice.account.name}
                  {" — "}
                  <span className="capitalize">{formatMonth(paymentInvoice.invoiceMonth)}</span>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <Label className="text-sm font-medium">Conta de origem *</Label>
              <select
                value={paymentAccountId}
                onChange={(e) => setPaymentAccountId(e.target.value)}
                className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Selecione uma conta</option>
                {payableAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} — Saldo: {formatCurrency(acc.current_balance ?? 0)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label className="text-sm font-medium">Data do pagamento</Label>
              <Input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="mt-1.5"
              />
            </div>

            <div>
              <Label className="text-sm font-medium">Valor (R$)</Label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                className="mt-1.5"
              />
            </div>

            <div>
              <Label className="text-sm font-medium">Observação (opcional)</Label>
              <Textarea
                placeholder="Ex: Pagamento parcial, juros, etc."
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                className="mt-1.5 min-h-[60px]"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={paymentProcessing}
              onClick={() => setPaymentModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={!paymentAccountId || paymentProcessing}
              onClick={confirmPayment}
              className="gradient-primary text-primary-foreground shadow-glow"
            >
              <CheckCircle2 className="w-4 h-4 mr-2" />
              {paymentProcessing ? "Processando..." : "Confirmar pagamento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Invoices;
