import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CreditCard, CalendarDays, CheckCircle2, Clock, ReceiptText } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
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

const formatDate = (value?: string | null) => value ? new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR") : "-";
const formatMonth = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

const recalculateAccountBalances = async (userId: string) => {
  const [accountsResult, transactionsResult] = await Promise.all([
    supabase.from("accounts").select("id, initial_balance").eq("user_id", userId),
    supabase.from("transactions").select("type, amount, account_id").eq("user_id", userId).in("type", ["income", "expense"]),
  ]);
  if (accountsResult.error) throw accountsResult.error;
  if (transactionsResult.error) throw transactionsResult.error;

  await Promise.all((accountsResult.data || []).map((account) => {
    const movementTotal = (transactionsResult.data || [])
      .filter((transaction) => transaction.account_id === account.id)
      .reduce((sum, transaction) => transaction.type === "income" ? sum + Number(transaction.amount || 0) : sum - Number(transaction.amount || 0), 0);

    return supabase.from("accounts").update({ current_balance: Number(account.initial_balance || 0) + movementTotal }).eq("id", account.id).eq("user_id", userId);
  }));
};

const Invoices = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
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
      const month = transaction.invoice_month || transaction.transaction_date.slice(0, 7) + "-01";
      const key = `${account.id}_${month}`;
      const current = groups.get(key) || { key, account, invoiceMonth: month, dueDate: transaction.due_date, transactions: [], total: 0, paidTotal: 0, pendingTotal: 0, paid: false };
      current.transactions.push(transaction);
      current.total += Number(transaction.amount || 0);
      if (transaction.paid) current.paidTotal += Number(transaction.amount || 0);
      else current.pendingTotal += Number(transaction.amount || 0);
      if (!current.dueDate && transaction.due_date) current.dueDate = transaction.due_date;
      current.paid = current.pendingTotal <= 0;
      groups.set(key, current);
    });

    return Array.from(groups.values()).sort((a, b) => b.invoiceMonth.localeCompare(a.invoiceMonth) || a.account.name.localeCompare(b.account.name));
  }, [accounts, transactions]);

  const markInvoiceAsPaid = async (invoice: InvoiceGroup) => {
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente.");
      const ids = invoice.transactions.map((transaction) => transaction.id);
      const { error } = await supabase.from("transactions").update({ paid: true, paid_at: new Date().toISOString() }).in("id", ids).eq("user_id", userData.user.id);
      if (error) throw error;
      await recalculateAccountBalances(userData.user.id);
      toast.success("Fatura marcada como paga.");
      await loadData();
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível marcar a fatura como paga.");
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

      {message && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">{message}</Card>}
      {loading && <Card className="p-4 text-sm text-muted-foreground shadow-soft border-border">Carregando faturas...</Card>}

      {!loading && accounts.length === 0 && (
        <Card className="p-8 text-center shadow-soft border-border">
          <CreditCard className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
          <p className="font-semibold">Nenhum cartão de crédito cadastrado.</p>
          <p className="text-sm text-muted-foreground mt-1">Cadastre um cartão em Contas para começar a acompanhar faturas.</p>
        </Card>
      )}

      {!loading && accounts.length > 0 && invoices.length === 0 && (
        <Card className="p-8 text-center shadow-soft border-border">
          <ReceiptText className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
          <p className="font-semibold">Nenhuma fatura encontrada.</p>
          <p className="text-sm text-muted-foreground mt-1">Compras no cartão aparecerão aqui automaticamente.</p>
        </Card>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        {invoices.map((invoice) => (
          <Card key={invoice.key} className="p-5 shadow-soft border-border">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <div className="w-10 h-10 rounded-full bg-primary-soft text-primary flex items-center justify-center"><CreditCard className="w-5 h-5" /></div>
                  <div>
                    <p className="font-display font-bold">{invoice.account.name}</p>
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

            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
              <CalendarDays className="w-4 h-4" />
              <span>Vencimento: {formatDate(invoice.dueDate)}</span>
            </div>

            <div className="space-y-2 max-h-64 overflow-auto pr-1">
              {invoice.transactions.map((transaction) => (
                <div key={transaction.id} className="flex items-center justify-between rounded-xl bg-secondary/40 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{transaction.description}</p>
                    <p className="text-xs text-muted-foreground">Compra: {formatDate(transaction.purchase_date)} {transaction.installment_total ? `• ${transaction.installment_number}/${transaction.installment_total}` : ""}</p>
                  </div>
                  <div className="text-right flex-shrink-0 ml-3">
                    <p className="font-semibold">{formatCurrency(Number(transaction.amount))}</p>
                    <p className={`text-xs ${transaction.paid ? "text-success" : "text-warning"}`}>{transaction.paid ? "Pago" : "Pendente"}</p>
                  </div>
                </div>
              ))}
            </div>

            {!invoice.paid && (
              <Button type="button" onClick={() => markInvoiceAsPaid(invoice)} className="mt-4 w-full gradient-primary text-primary-foreground shadow-glow">
                <CheckCircle2 className="w-4 h-4 mr-2" /> Marcar fatura como paga
              </Button>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
};

export default Invoices;
