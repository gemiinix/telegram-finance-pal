import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { Search, Plus, Send, Pencil, Trash2, X, CheckCircle2, Clock, HandCoins, TrendingDown } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { iso, startOfMonth, endOfMonth, addMonths, addMonthsKeepingDay, getPresetRange, type PeriodPreset } from "@/lib/date-utils";
import { getInvoiceMonth, getDueDateFromInvoiceMonth, getInvoicePurchaseAmounts } from "@/lib/invoice-utils";
import { supabase } from "@/lib/supabase";
import { defaultCategories } from "@/lib/default-categories";
import { logAudit } from "@/lib/audit-logger";
import { toast } from "sonner";
import { Loan, LoanPayment, getLoans, getLoanPayments } from "@/lib/loans";

type AccountRow = {
  id: string;
  name: string;
  type: string | null;
  initial_balance: number | null;
  current_balance: number | null;
  statement_closing_day: number | null;
  payment_due_day: number | null;
};

type CategoryRow = { id: string; name: string; type: string; color: string | null; icon: string | null };

type InvoiceAllocationRow = { transaction_id: string; amount: number };

type TransactionRow = {
  id: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  description: string;
  transaction_date: string;
  purchase_date: string | null;
  due_date: string | null;
  source: string | null;
  account_id: string | null;
  category_id: string | null;
  paid: boolean | null;
  paid_at: string | null;
  installment_number: number | null;
  installment_total: number | null;
};

type TransactionFilter = "all" | "income" | "expense" | "telegram" | "paid" | "pending";

type LoanPaymentRow = LoanPayment & {
  _isLoanPayment: true;
  _loanName: string;
};

type DisplayRow = TransactionRow | LoanPaymentRow;

const isLoanPaymentRow = (row: DisplayRow): row is LoanPaymentRow => '_isLoanPayment' in row;

const today = new Date().toISOString().slice(0, 10);
const toNumber = (value: string) => Number(value.replace(".", "").replace(",", "."));
const toInputAmount = (value: number) => String(value || 0).replace(".", ",");
const openDatePicker = (event: { currentTarget: HTMLInputElement }) => {
  const input = event.currentTarget as HTMLInputElement & { showPicker?: () => void };
  input.showPicker?.();
};
const getTransactionDisplayDate = (transaction: TransactionRow) => {
  const baseDate = transaction.purchase_date || transaction.transaction_date;
  const installmentOffset = transaction.installment_total && transaction.installment_number ? Math.max(0, Number(transaction.installment_number) - 1) : 0;
  if (!installmentOffset) return baseDate;
  return iso(addMonthsKeepingDay(new Date(`${baseDate}T12:00:00`), installmentOffset));
};

const fieldClass = "mt-1.5 h-11 w-full rounded-xl border border-input bg-background px-3 text-sm";

const Transactions = () => {
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [invoiceAllocations, setInvoiceAllocations] = useState<InvoiceAllocationRow[]>([]);
  const [loanPaymentRows, setLoanPaymentRows] = useState<LoanPaymentRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<TransactionFilter>("all");
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>("month");
  const [startDate, setStartDate] = useState(getPresetRange("month").start);
  const [endDate, setEndDate] = useState(getPresetRange("month").end);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteTransactionState, setDeleteTransaction] = useState<TransactionRow | null>(null);
  const [txType, setTxType] = useState<"income" | "expense">("expense");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(today);
  const [paid, setPaid] = useState(false);
  const [installmentsEnabled, setInstallmentsEnabled] = useState(false);
  const [installmentTotal, setInstallmentTotal] = useState(2);
  const [message, setMessage] = useState("");

  const categoryById = useMemo(() => new Map(categories.map((item) => [item.id, item])), [categories]);
  const accountById = useMemo(() => new Map(accounts.map((item) => [item.id, item])), [accounts]);
  const allocatedByTransaction = useMemo(() => {
    const totals = new Map<string, number>();
    invoiceAllocations.forEach((allocation) => {
      totals.set(allocation.transaction_id, (totals.get(allocation.transaction_id) || 0) + Number(allocation.amount || 0));
    });
    return totals;
  }, [invoiceAllocations]);
  const selectedAccount = accountId ? accountById.get(accountId) : null;
  const canInstallment = txType === "expense" && selectedAccount?.type === "credit" && !editingId;
  const filteredCategories = useMemo(() => categories.filter((category) => category.type === txType || category.type === "both"), [categories, txType]);

  const filteredTransactions = useMemo((): DisplayRow[] => {
    const filteredTx = transactions
      .filter((transaction) => {
        const txDate = getTransactionDisplayDate(transaction);
        if (startDate && txDate < startDate) return false;
        if (endDate && txDate > endDate) return false;
        if (q && !transaction.description.toLowerCase().includes(q.toLowerCase())) return false;
        if (filter === "telegram") return transaction.source === "telegram";
        if (filter === "paid") return Boolean(transaction.paid);
        if (filter === "pending") return !transaction.paid;
        if (filter !== "all" && transaction.type !== filter) return false;
        return true;
      });

    // Include loan payments based on filter
    const filteredLoanPayments = (filter === "all" || filter === "expense" || filter === "paid")
      ? loanPaymentRows.filter((lp) => {
          if (startDate && lp.payment_date < startDate) return false;
          if (endDate && lp.payment_date > endDate) return false;
          if (q && !lp._loanName.toLowerCase().includes(q.toLowerCase()) && !(lp.description || '').toLowerCase().includes(q.toLowerCase())) return false;
          return true;
        })
      : [];

    const combined: DisplayRow[] = [...filteredTx, ...filteredLoanPayments];
    combined.sort((a, b) => {
      const dateA = isLoanPaymentRow(a) ? a.payment_date : getTransactionDisplayDate(a);
      const dateB = isLoanPaymentRow(b) ? b.payment_date : getTransactionDisplayDate(b);
      return dateB.localeCompare(dateA) || b.id.localeCompare(a.id);
    });
    return combined;
  }, [transactions, loanPaymentRows, startDate, endDate, q, filter]);

  const pendingTotal = useMemo(() => filteredTransactions
    .filter((row): row is TransactionRow => !isLoanPaymentRow(row) && row.type === "expense")
    .reduce((sum, transaction) => sum + getInvoicePurchaseAmounts(
      Number(transaction.amount || 0),
      allocatedByTransaction.get(transaction.id) || 0,
      Boolean(transaction.paid),
    ).remainingAmount, 0), [filteredTransactions, allocatedByTransaction]);
  const paidTotal = useMemo(() => {
    const txPaid = filteredTransactions
      .filter((row): row is TransactionRow => !isLoanPaymentRow(row) && row.type === "expense")
      .reduce((sum, transaction) => sum + getInvoicePurchaseAmounts(
        Number(transaction.amount || 0),
        allocatedByTransaction.get(transaction.id) || 0,
        Boolean(transaction.paid),
      ).paidAmount, 0);
    const loanPaid = filteredTransactions.filter(isLoanPaymentRow).reduce((sum, row) => sum + row.paid_amount, 0);
    return txPaid + loanPaid;
  }, [filteredTransactions, allocatedByTransaction]);

  const setPreset = (preset: PeriodPreset) => {
    setPeriodPreset(preset);
    if (preset !== "custom") {
      const range = getPresetRange(preset);
      setStartDate(range.start);
      setEndDate(range.end);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setEditOpen(false);
    setTxType("expense");
    setDescription("");
    setAmount("");
    setDate(today);
    setPaid(false);
    setInstallmentsEnabled(false);
    setInstallmentTotal(2);
    setMessage("");
    if (accounts[0]) setAccountId(accounts[0].id);
    const firstExpenseCategory = categories.find((category) => category.type === "expense" || category.type === "both");
    if (firstExpenseCategory) setCategoryId(firstExpenseCategory.id);
  };

  const loadMasterData = async () => {
    setMessage("");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setMessage("Faça login novamente para carregar suas transações.");
      return;
    }
    const userId = userData.user.id;
    const accountsResult = await supabase.from("accounts").select("id, name, type, initial_balance, current_balance, statement_closing_day, payment_due_day").eq("user_id", userId).order("created_at", { ascending: true });
    let categoriesResult = await supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId).order("name", { ascending: true });
    if (!categoriesResult.error && (!categoriesResult.data || categoriesResult.data.length === 0)) {
      const { error: insertCategoriesError } = await supabase.from("categories").insert(defaultCategories.map((category) => ({ user_id: userId, name: category.name, type: category.type, color: category.color, icon: category.icon, is_default: true })));
      if (insertCategoriesError) setMessage(insertCategoriesError.message);
      else categoriesResult = await supabase.from("categories").select("id, name, type, color, icon").eq("user_id", userId).order("name", { ascending: true });
    }
    if (accountsResult.error) setMessage(accountsResult.error.message);
    if (categoriesResult.error) setMessage(categoriesResult.error.message);
    const loadedAccounts = (accountsResult.data || []) as AccountRow[];
    const loadedCategories = (categoriesResult.data || []) as CategoryRow[];
    setAccounts(loadedAccounts);
    setCategories(loadedCategories);
    if (!accountId && loadedAccounts[0]) setAccountId(loadedAccounts[0].id);
    const firstExpenseCategory = loadedCategories.find((category) => category.type === "expense" || category.type === "both");
    if (!categoryId && firstExpenseCategory) setCategoryId(firstExpenseCategory.id);
  };

  const loadTransactions = async (queryStart?: string, queryEnd?: string) => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }
    const userId = userData.user.id;
    const txQuery = supabase
      .from("transactions")
      .select("id, type, amount, description, transaction_date, purchase_date, due_date, source, account_id, category_id, paid, paid_at, installment_number, installment_total")
      .eq("user_id", userId);
    if (queryStart) txQuery.gte("purchase_date", queryStart);
    if (queryEnd) txQuery.lte("purchase_date", queryEnd);
    const [transactionsResult, allocationsResult] = await Promise.all([
      txQuery.order("purchase_date", { ascending: false, nullsFirst: false }).order("transaction_date", { ascending: false }),
      supabase.from("invoice_payment_allocations").select("transaction_id, amount").eq("user_id", userId),
    ]);
    if (transactionsResult.error) setMessage(transactionsResult.error.message);
    if (allocationsResult.error) setMessage(allocationsResult.error.message);
    setTransactions((transactionsResult.data || []) as TransactionRow[]);
    setInvoiceAllocations((allocationsResult.data || []) as InvoiceAllocationRow[]);
    setLoading(false);
  };

  const loadLoanPayments = async () => {
    try {
      const loans = await getLoans();
      const rows: LoanPaymentRow[] = [];
      for (const loan of loans) {
        const payments = await getLoanPayments(loan.id);
        for (const p of payments) {
          rows.push({ ...p, _isLoanPayment: true, _loanName: loan.name });
        }
      }
      setLoanPaymentRows(rows);
    } catch (error) {
      console.error("Erro ao carregar pagamentos de empréstimos:", error);
    }
  };

  const loadData = async () => {
    setLoading(true);
    await loadMasterData();
    await Promise.all([loadTransactions(startDate, endDate), loadLoanPayments()]);
  };

  useEffect(() => { loadMasterData(); loadLoanPayments(); }, []);
  useEffect(() => { loadTransactions(startDate, endDate); }, [startDate, endDate]);
  useEffect(() => {
    const firstCompatibleCategory = filteredCategories[0];
    if (firstCompatibleCategory && !filteredCategories.some((category) => category.id === categoryId)) setCategoryId(firstCompatibleCategory.id);
  }, [txType, filteredCategories, categoryId]);
  useEffect(() => { if (txType === "income") setPaid(true); }, [txType]);
  useEffect(() => { if (!canInstallment) setInstallmentsEnabled(false); }, [canInstallment]);

  const startEdit = (transaction: TransactionRow) => {
    if (transaction.type === "transfer") return setMessage("Transferências ainda não podem ser editadas nesta tela.");
    if ((allocatedByTransaction.get(transaction.id) || 0) > 0) {
      toast.error("Desfaça os pagamentos vinculados à compra antes de editá-la.");
      return;
    }
    setEditingId(transaction.id);
    setTxType(transaction.type);
    setDescription(transaction.description);
    setAmount(toInputAmount(Number(transaction.amount)));
    setDate(transaction.purchase_date || transaction.transaction_date);
    setPaid(Boolean(transaction.paid));
    setInstallmentsEnabled(false);
    setInstallmentTotal(transaction.installment_total || 2);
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
    if (!numericAmount || Number.isNaN(numericAmount) || numericAmount <= 0) return setMessage("Informe um valor maior que zero.");
    const totalInstallments = installmentsEnabled && canInstallment ? Math.max(2, Math.min(60, Number(installmentTotal || 2))) : 1;
    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente para salvar a transação.");
      const account = selectedAccount;
      const singleInvoiceMonth = account?.type === "credit" ? getInvoiceMonth(date, account.statement_closing_day, account.payment_due_day) : null;
      const singleDueDate = txType === "expense" && account?.type === "credit" ? getDueDateFromInvoiceMonth(singleInvoiceMonth || date, account.payment_due_day) : date;
      const basePayload = {
        account_id: accountId,
        category_id: categoryId,
        type: txType,
        amount: numericAmount,
        description: description.trim(),
        transaction_date: txType === "expense" ? singleDueDate : date,
        purchase_date: date,
        due_date: txType === "expense" ? singleDueDate : null,
        invoice_month: singleInvoiceMonth,
        paid: txType === "income" ? true : account?.type === "credit"
          ? Boolean(editingId ? transactions.find((transaction) => transaction.id === editingId)?.paid : false)
          : paid,
        paid_at: txType === "income" || (account?.type !== "credit" && paid)
          ? new Date().toISOString()
          : account?.type === "credit" && editingId
            ? transactions.find((transaction) => transaction.id === editingId)?.paid_at ?? null
            : null,
        source: "manual",
      };

      if (editingId) {
        const beforeTx = transactions.find(t => t.id === editingId);
        const { error } = await supabase.from("transactions").update(basePayload).eq("id", editingId).eq("user_id", userData.user.id);
        if (error) throw error;
        logAudit({
          entity: 'transaction',
          entity_id: editingId,
          action: 'update',
          before_data: beforeTx ? { type: beforeTx.type, amount: beforeTx.amount, description: beforeTx.description, account_id: beforeTx.account_id, category_id: beforeTx.category_id, paid: beforeTx.paid } : null,
          after_data: { type: basePayload.type, amount: basePayload.amount, description: basePayload.description, account_id: basePayload.account_id, category_id: basePayload.category_id, paid: basePayload.paid },
        });
      } else if (totalInstallments > 1 && txType === "expense" && account?.type === "credit") {
        const installmentAmount = Math.round((numericAmount / totalInstallments) * 100) / 100;
        const rows = Array.from({ length: totalInstallments }, (_, index) => {
          const invoiceMonth = getInvoiceMonth(date, account.statement_closing_day, account.payment_due_day, index);
          const dueDate = getDueDateFromInvoiceMonth(invoiceMonth, account.payment_due_day);
          const amountForInstallment = index === totalInstallments - 1 ? Math.round((numericAmount - installmentAmount * (totalInstallments - 1)) * 100) / 100 : installmentAmount;
          return {
            user_id: userData.user.id,
            ...basePayload,
            amount: amountForInstallment,
            description: `${description.trim()} (${index + 1}/${totalInstallments})`,
            transaction_date: dueDate,
            due_date: dueDate,
            invoice_month: invoiceMonth,
            paid: false,
            paid_at: null,
            installment_number: index + 1,
            installment_total: totalInstallments,
          };
        });
        const { data: installmentData, error } = await supabase.from("transactions").insert(rows).select("id");
        if (error) throw error;
        if (installmentData) {
          for (let i = 0; i < installmentData.length; i++) {
            logAudit({
              entity: 'transaction',
              entity_id: installmentData[i].id,
              action: 'create',
              after_data: { ...rows[i], installment_number: rows[i].installment_number, installment_total: rows[i].installment_total },
              metadata: { batch: true, installment_index: i + 1, total_installments: totalInstallments },
            });
          }
        }
      } else {
        const { data: singleData, error } = await supabase.from("transactions").insert({ user_id: userData.user.id, ...basePayload, installment_number: null, installment_total: null }).select("id").single();
        if (error) throw error;
        if (singleData) {
          logAudit({
            entity: 'transaction',
            entity_id: singleData.id,
            action: 'create',
            after_data: { type: basePayload.type, amount: basePayload.amount, description: basePayload.description, account_id: basePayload.account_id, category_id: basePayload.category_id, paid: basePayload.paid },
          });
        }
      }

      toast.success(editingId ? "Transação atualizada com sucesso!" : totalInstallments > 1 ? "Parcelas criadas com sucesso!" : "Transação salva com sucesso!");
      resetForm();
      setFormOpen(false);
      await loadTransactions(startDate, endDate);
    } catch (error: unknown) {
      const text = error instanceof Error && error.message ? error.message : "Não foi possível salvar a transação.";
      setMessage(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  const togglePaid = async (transaction: TransactionRow) => {
    if (transaction.type === "expense" && accountById.get(transaction.account_id || "")?.type === "credit") {
      toast.info("Compras no cartão devem ser quitadas na tela de Faturas para manter o histórico e o saldo corretos.");
      return;
    }
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente.");
      const nextPaid = !transaction.paid;
      const { error } = await supabase.from("transactions").update({ paid: nextPaid, paid_at: nextPaid ? new Date().toISOString() : null }).eq("id", transaction.id).eq("user_id", userData.user.id);
      if (error) throw error;
      logAudit({
        entity: 'transaction',
        entity_id: transaction.id,
        action: nextPaid ? 'pay' : 'unpay',
        before_data: { paid: transaction.paid },
        after_data: { paid: nextPaid },
      });
      toast.success(nextPaid ? "Marcado como pago." : "Marcado como pendente.");
      await loadTransactions(startDate, endDate);
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Não foi possível alterar o status.");
    }
  };

  const deleteTransaction = (transaction: TransactionRow) => {
    if (transaction.source === "invoice_payment") {
      toast.info("Desfaça este pagamento pelo histórico da fatura para preservar a conciliação.");
      return;
    }
    if ((allocatedByTransaction.get(transaction.id) || 0) > 0) {
      toast.error("Desfaça os pagamentos vinculados à compra antes de excluí-la.");
      return;
    }
    setMessage("");
    setDeleteTransaction(transaction);
  };

  const handleConfirmDelete = async () => {
    const transaction = deleteTransactionState;
    if (!transaction) return;
    setDeleteTransaction(null);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente para excluir a transação.");
      const { error } = await supabase.from("transactions").delete().eq("id", transaction.id).eq("user_id", userData.user.id);
      if (error) throw error;
      logAudit({
        entity: 'transaction',
        entity_id: transaction.id,
        action: 'delete',
        before_data: { type: transaction.type, amount: transaction.amount, description: transaction.description, account_id: transaction.account_id, category_id: transaction.category_id, paid: transaction.paid },
      });
      if (editingId === transaction.id) resetForm();
      toast.success("Transação excluída com sucesso!");
      await loadTransactions(startDate, endDate);
    } catch (error: unknown) {
      const text = error instanceof Error && error.message ? error.message : "Não foi possível excluir a transação.";
      setMessage(text);
      toast.error(text);
    }
  };

  const transactionForm = (
    <form onSubmit={saveTransaction} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-4 items-end">
      <div className="xl:col-span-2"><Label>Tipo</Label><select value={txType} onChange={(event) => setTxType(event.target.value as "income" | "expense")} className={fieldClass}><option value="expense">Despesa</option><option value="income">Receita</option></select></div>
      <div className="xl:col-span-4"><Label>Descrição</Label><Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex: Mercado" className="mt-1.5 h-11 rounded-xl" /></div>
      <div className="xl:col-span-2"><Label>Valor total</Label><Input value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0,00" className="mt-1.5 h-11 rounded-xl" /></div>
      <div className="xl:col-span-2"><Label>Data da compra</Label><Input type="date" value={date} onClick={openDatePicker} onFocus={openDatePicker} onChange={(event) => setDate(event.target.value)} className="mt-1.5 h-11 rounded-xl cursor-pointer" /></div>
      <div className="xl:col-span-2"><Label>Conta</Label><select value={accountId} onChange={(event) => setAccountId(event.target.value)} className={fieldClass}><option value="">Selecione</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></div>
      <div className="xl:col-span-4"><Label>Categoria</Label><select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className={fieldClass}><option value="">Selecione</option>{filteredCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div>
      <div className="xl:col-span-2"><Label>Status</Label><select value={paid ? "paid" : "pending"} onChange={(event) => setPaid(event.target.value === "paid")} className={fieldClass} disabled={txType === "income" || selectedAccount?.type === "credit" || (installmentsEnabled && canInstallment)}><option value="pending">Pendente</option><option value="paid">Pago</option></select>{txType === "expense" && selectedAccount?.type === "credit" && <p className="text-[11px] text-muted-foreground mt-1">A quitação de compras no cartão é registrada em Faturas.</p>}</div>
      <div className="xl:col-span-4 min-h-[68px] rounded-xl border border-border p-3 bg-secondary/20 flex flex-col justify-center"><label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={installmentsEnabled} onChange={(event) => setInstallmentsEnabled(event.target.checked)} disabled={!canInstallment} />Compra parcelada</label><p className="text-[11px] text-muted-foreground mt-1">Disponível para despesas em cartão de crédito.</p></div>
      <div className="xl:col-span-2"><Label>Parcelas</Label><Input type="number" min={2} max={60} value={installmentTotal} onChange={(event) => setInstallmentTotal(Number(event.target.value))} disabled={!installmentsEnabled || !canInstallment} className="mt-1.5 h-11 rounded-xl" /></div>
      {message && <div className="sm:col-span-2 xl:col-span-12 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">{message}</div>}
      <div className="sm:col-span-2 xl:col-span-12 flex justify-end gap-2">{editingId && <Button type="button" variant="outline" onClick={resetForm}>Cancelar</Button>}<Button type="submit" disabled={saving} className="gradient-primary text-primary-foreground shadow-glow h-11 px-6">{saving ? "Salvando..." : editingId ? "Salvar alterações" : "Salvar transação"}</Button></div>
    </form>
  );

  const transactionFilters: { k: TransactionFilter; label: string; icon?: LucideIcon }[] = [
    { k: "all", label: "Todas" },
    { k: "income", label: "Receitas" },
    { k: "expense", label: "Despesas" },
    { k: "paid", label: "Pagas", icon: CheckCircle2 },
    { k: "pending", label: "Pendentes", icon: Clock },
    { k: "telegram", label: "Via Telegram", icon: Send },
  ];

  return (
    <div className="space-y-5 max-w-full">
      {editOpen && editingId && <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 pt-20"><Card className="w-full max-w-5xl p-5 shadow-elevated border-border bg-card"><div className="mb-4 flex items-center justify-between gap-3"><div className="flex items-center gap-2"><Pencil className="w-4 h-4 text-primary" /><h2 className="font-display font-bold text-lg">Editar transação</h2></div><button type="button" onClick={resetForm} className="w-9 h-9 rounded-full hover:bg-secondary flex items-center justify-center" title="Fechar edição"><X className="w-4 h-4" /></button></div>{transactionForm}</Card></div>}
      <Card className="shadow-soft border-border overflow-hidden"><button type="button" onClick={() => setFormOpen((open) => !open)} className="w-full p-5 flex items-center gap-2 text-left hover:bg-secondary/40 transition-colors" aria-expanded={formOpen}><Plus className={`w-4 h-4 text-primary transition-transform duration-500 ${formOpen ? "rotate-[225deg]" : "rotate-0"}`} /><h2 className="font-display font-bold text-lg">Nova transação</h2></button><div className={`transition-all duration-500 ease-in-out ${formOpen ? "max-h-[760px] opacity-100" : "max-h-0 opacity-0"} overflow-hidden`}><div className="px-5 pb-5">{!editingId && transactionForm}{editingId && !editOpen && <div className="rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">Há uma transação em edição. Use a janela aberta ou clique em cancelar.</div>}</div></div></Card>
      <Card className="p-4 shadow-soft border-border"><div className="grid lg:grid-cols-5 gap-3 items-end"><div className="relative lg:col-span-2"><Label className="text-xs">Buscar</Label><Search className="absolute left-3 bottom-3 w-4 h-4 text-muted-foreground" /><Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Buscar transações..." className="pl-9 mt-1.5" /></div><div><Label className="text-xs">Período</Label><select value={periodPreset} onChange={(event) => setPreset(event.target.value as PeriodPreset)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"><option value="month">Mês atual</option><option value="last_month">Mês anterior</option><option value="7d">Últimos 7 dias</option><option value="custom">Personalizado</option></select></div><div><Label className="text-xs">De</Label><Input type="date" value={startDate} onClick={openDatePicker} onFocus={openDatePicker} onChange={(event) => { setPeriodPreset("custom"); setStartDate(event.target.value); }} className="mt-1.5 cursor-pointer" /></div><div><Label className="text-xs">Até</Label><Input type="date" value={endDate} onClick={openDatePicker} onFocus={openDatePicker} onChange={(event) => { setPeriodPreset("custom"); setEndDate(event.target.value); }} className="mt-1.5 cursor-pointer" /></div></div><div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground"><span className="rounded-full bg-secondary px-3 py-1">Pagas: {formatCurrency(paidTotal)}</span><span className="rounded-full bg-secondary px-3 py-1">Pendentes: {formatCurrency(pendingTotal)}</span></div></Card>
      <div className="flex gap-2 flex-wrap">{transactionFilters.map((item) => <button key={item.k} onClick={() => setFilter(item.k)} className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${filter === item.k ? "bg-primary text-primary-foreground shadow-glow" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>{item.icon && <item.icon className="w-3.5 h-3.5" />}{item.label}</button>)}</div>
      {loading && (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Card key={i} className="p-4 shadow-soft border-border">
              <div className="flex items-center gap-3">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-6 w-20" />
              </div>
            </Card>
          ))}
        </div>
      )}
      <Card className="shadow-soft border-border overflow-hidden">
        {!loading && filteredTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Nenhuma transação cadastrada neste período.</div>
        ) : (
          <>
            <div className="overflow-x-auto hidden md:block">
              <table className="w-full text-sm"><thead className="bg-secondary/50 text-xs text-muted-foreground uppercase"><tr><th className="text-left px-5 py-3 font-medium">Descrição</th><th className="text-left px-3 py-3 font-medium">Categoria</th><th className="text-left px-3 py-3 font-medium">Conta</th><th className="text-left px-3 py-3 font-medium">Data da parcela</th><th className="text-left px-3 py-3 font-medium">Status</th><th className="text-right px-3 py-3 font-medium">Valor</th><th className="text-right px-5 py-3 font-medium">Ações</th></tr></thead><tbody>{filteredTransactions.map((row) => {
                if (isLoanPaymentRow(row)) {
                  return (
                    <tr key={`lp-${row.id}`} className="border-t border-border hover:bg-secondary/40">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0 bg-amber-100">
                            <HandCoins className="w-4 h-4 text-amber-600" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium truncate">{row._loanName} — Parcela {row.installment_number}</p>
                            {row.description && <p className="text-[11px] text-muted-foreground">{row.description}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-amber-600 font-medium">Empréstimo</td>
                      <td className="px-3 py-3 text-muted-foreground">—</td>
                      <td className="px-3 py-3 text-muted-foreground">{new Date(`${row.payment_date}T12:00:00`).toLocaleDateString("pt-BR")}</td>
                      <td className="px-3 py-3"><span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium bg-success/10 text-success"><CheckCircle2 className="w-3 h-3" />Pago</span></td>
                      <td className="px-3 py-3 text-right">
                        <span className="font-semibold">-{formatCurrency(row.paid_amount)}</span>
                        {row.discount > 0 && (
                          <Badge variant="outline" className="ml-1.5 h-4 px-1.5 text-[10px] border-success text-success">
                            <TrendingDown className="w-2.5 h-2.5 mr-0.5" />-{formatCurrency(row.discount)}
                          </Badge>
                        )}
                      </td>
                      <td className="px-5 py-3"><div className="flex justify-end gap-1 text-muted-foreground text-xs">—</div></td>
                    </tr>
                  );
                }
                const transaction = row as TransactionRow;
                const category = transaction.category_id ? categoryById.get(transaction.category_id) : null; const account = transaction.account_id ? accountById.get(transaction.account_id) : null; const displayDate = getTransactionDisplayDate(transaction); return <tr key={transaction.id} className="border-t border-border hover:bg-secondary/40"><td className="px-5 py-3"><div className="flex items-center gap-3"><div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0" style={{ backgroundColor: `${category?.color || "#64748b"}20` }}>{category?.icon || "📌"}</div><div className="min-w-0"><p className="font-medium truncate">{transaction.description}</p><div className="flex gap-1 flex-wrap mt-0.5">{transaction.installment_total && <Badge variant="outline" className="h-4 px-1.5 text-[10px]">{transaction.installment_number}/{transaction.installment_total}</Badge>}{transaction.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram"><Send className="w-2.5 h-2.5 mr-0.5" />Telegram</Badge>}</div></div></div></td><td className="px-3 py-3 text-muted-foreground">{category?.name || "Sem categoria"}</td><td className="px-3 py-3 text-muted-foreground">{account?.name || "Sem conta"}</td><td className="px-3 py-3 text-muted-foreground">{new Date(`${displayDate}T12:00:00`).toLocaleDateString("pt-BR")}</td><td className="px-3 py-3"><button type="button" disabled={transaction.type === "expense" && account?.type === "credit"} title={transaction.type === "expense" && account?.type === "credit" ? "Gerencie a quitação na tela de Faturas" : "Alterar status"} onClick={() => togglePaid(transaction)} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed ${transaction.paid ? "bg-success/10 text-success" : (allocatedByTransaction.get(transaction.id) || 0) > 0 ? "bg-primary/10 text-primary" : "bg-warning/10 text-warning"}`}>{transaction.paid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}{transaction.paid ? "Pago" : (allocatedByTransaction.get(transaction.id) || 0) > 0 ? "Parcial" : "Pendente"}</button></td><td className={`px-3 py-3 text-right font-semibold ${transaction.type === "income" ? "text-success" : ""}`}>{transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}</td><td className="px-5 py-3"><div className="flex justify-end gap-1"><button type="button" onClick={() => startEdit(transaction)} className="p-1.5 rounded-full hover:bg-secondary" title="Editar transação"><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></button><button type="button" onClick={() => deleteTransaction(transaction)} className="p-1.5 rounded-full hover:bg-destructive-soft" title="Excluir transação"><Trash2 className="w-3.5 h-3.5 text-destructive" /></button></div></td></tr>;
              })}</tbody></table>
            </div>
            <div className="md:hidden">
              {filteredTransactions.map((row) => {
                if (isLoanPaymentRow(row)) {
                  return (
                    <Card key={`lp-${row.id}`} className="p-3 mb-2 border-border shadow-soft">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0 bg-amber-100">
                          <HandCoins className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-sm truncate">{row._loanName} — Parcela {row.installment_number}</p>
                          <p className="text-xs text-amber-600">Empréstimo</p>
                          <p className="text-xs text-muted-foreground">{new Date(`${row.payment_date}T12:00:00`).toLocaleDateString("pt-BR")}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold text-sm">-{formatCurrency(row.paid_amount)}</p>
                          {row.discount > 0 && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px] mt-1 border-success text-success">
                              -{formatCurrency(row.discount)}
                            </Badge>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] mt-1 bg-success/10 text-success">Pago</span>
                        </div>
                      </div>
                    </Card>
                  );
                }
                const transaction = row as TransactionRow;
                const category = transaction.category_id ? categoryById.get(transaction.category_id) : null;
                const account = transaction.account_id ? accountById.get(transaction.account_id) : null;
                const displayDate = getTransactionDisplayDate(transaction);
                return (
                  <Card key={transaction.id} className="p-3 mb-2 border-border shadow-soft">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0" style={{ backgroundColor: `${category?.color || "#64748b"}20` }}>
                        {category?.icon || "📌"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm truncate">{transaction.description}</p>
                        <p className="text-xs text-muted-foreground">{category?.name || "Sem categoria"} · {account?.name || "Sem conta"}</p>
                        <p className="text-xs text-muted-foreground">{new Date(`${displayDate}T12:00:00`).toLocaleDateString("pt-BR")}</p>
                        {transaction.installment_total && (
                          <Badge variant="outline" className="h-4 px-1.5 text-[10px] mt-1">
                            {transaction.installment_number}/{transaction.installment_total}
                          </Badge>
                        )}
                      </div>
                      <div className="text-right">
                        <p className={`font-semibold text-sm ${transaction.type === "income" ? "text-success" : ""}`}>
                          {transaction.type === "income" ? "+" : "-"}{formatCurrency(Number(transaction.amount))}
                        </p>
                        <button type="button" disabled={transaction.type === "expense" && account?.type === "credit"} title={transaction.type === "expense" && account?.type === "credit" ? "Gerencie a quitação na tela de Faturas" : "Alterar status"} onClick={() => togglePaid(transaction)} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] mt-1 disabled:cursor-not-allowed ${transaction.paid ? "bg-success/10 text-success" : (allocatedByTransaction.get(transaction.id) || 0) > 0 ? "bg-primary/10 text-primary" : "bg-warning/10 text-warning"}`}>
                          {transaction.paid ? "Pago" : (allocatedByTransaction.get(transaction.id) || 0) > 0 ? "Parcial" : "Pendente"}
                        </button>
                      </div>
                    </div>
                    <div className="flex justify-end gap-1 mt-2 pt-2 border-t border-border">
                      <button type="button" onClick={() => startEdit(transaction)} className="p-1.5 rounded-full hover:bg-secondary" title="Editar transação"><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></button>
                      <button type="button" onClick={() => deleteTransaction(transaction)} className="p-1.5 rounded-full hover:bg-destructive-soft" title="Excluir transação"><Trash2 className="w-3.5 h-3.5 text-destructive" /></button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </>
        )}
      </Card>
      <AlertDialog open={deleteTransactionState !== null} onOpenChange={(open) => { if (!open) setDeleteTransaction(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir transação?</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir a transação "{deleteTransactionState?.description}"? Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteTransaction(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-destructive">Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Transactions;
