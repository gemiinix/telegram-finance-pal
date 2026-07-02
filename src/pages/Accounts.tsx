import { useEffect, useMemo, useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Wallet, Landmark, CreditCard, Banknote, TrendingUp, X, Pencil, Trash2, CalendarDays, Scale, History, HandCoins } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { BankLogo, detectBankLogo } from "@/lib/bank-logos";
import { logAudit } from "@/lib/audit-logger";
import { toast } from "sonner";
import ReconcileDialog from "@/components/ReconcileDialog";
import ReconciliationHistory from "@/components/ReconciliationHistory";
import { Loan, LoanPayment, getLoans, getLoanPayments, createLoan, updateLoan, deleteLoan } from "@/lib/loans";
import LoanCard from "@/components/LoanCard";

type AccountType = "bank" | "wallet" | "credit" | "pix" | "investment" | "cash";

type AccountRow = {
  id: string;
  name: string;
  type: AccountType;
  initial_balance: number | null;
  current_balance: number | null;
  color: string | null;
  icon: string | null;
  statement_closing_day: number | null;
  payment_due_day: number | null;
};

const iconMap: Record<string, any> = {
  bank: Landmark,
  wallet: Wallet,
  credit: CreditCard,
  pix: Banknote,
  investment: TrendingUp,
  cash: Banknote,
};

const accountTypes = [
  { value: "bank", label: "Banco" },
  { value: "wallet", label: "Carteira" },
  { value: "credit", label: "Cartão de crédito" },
  { value: "pix", label: "Pix" },
  { value: "investment", label: "Investimentos" },
  { value: "cash", label: "Dinheiro" },
] as const;

const defaultColorByType: Record<AccountType, string> = {
  bank: "#3b82f6",
  wallet: "#22c55e",
  credit: "#8b5cf6",
  pix: "#06b6d4",
  investment: "#0ea5e9",
  cash: "#64748b",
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

const hexToRgb = (hex: string) => {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return { r: 59, g: 130, b: 246 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
};

const rgba = (hex: string, alpha: number) => {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const parseOptionalDay = (value: string, field: string) => {
  if (!value.trim()) return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 31) {
    throw new Error(`${field} deve ser um número entre 1 e 31.`);
  }
  return parsed;
};

const AccountLogo = ({ account, logoUrl, color }: { account: AccountRow; logoUrl: string; color: string }) => {
  const detected = detectBankLogo(account.name);
  const [failed, setFailed] = useState(false);

  if (logoUrl && !failed) {
    return (
      <div className="w-9 h-9 rounded-full border border-border overflow-hidden bg-white flex-shrink-0 shadow-sm">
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
      <div className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs flex-shrink-0" style={{ backgroundColor: rgba(color, 0.12), color }}>
        {getInitials(detected.label)}
      </div>
    );
  }

  const Icon = iconMap[account.type] || Wallet;
  return (
    <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0" style={{ backgroundColor: rgba(color, 0.12) }}>
      <Icon className="w-4 h-4" style={{ color }} />
    </div>
  );
};

const RECONCILABLE_TYPES: AccountType[] = ["bank", "wallet", "pix", "investment", "cash"];

const AccountCard = ({ account, onEdit, onDelete, onReconcile, onHistory }: { account: AccountRow; onEdit: (account: AccountRow) => void; onDelete: (account: AccountRow) => void; onReconcile: (account: AccountRow) => void; onHistory: (account: AccountRow) => void }) => {
  const detected = detectBankLogo(account.name);
  const logoUrl = getStorageLogoUrl(detected);
  const color = account.color || detected?.color || defaultColorByType[account.type] || "#3b82f6";
  const balance = Number(account.current_balance || 0);

  return (
    <Card className="p-3 bg-card border-border shadow-[0_8px_22px_rgba(15,23,42,0.06)] hover:shadow-[0_12px_28px_rgba(15,23,42,0.09)] transition-all">
      <div className="flex items-start justify-between gap-3 mb-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <AccountLogo account={account} logoUrl={logoUrl} color={color} />
          <div className="min-w-0">
            <p className="font-semibold text-sm leading-tight truncate">{detected?.label || account.name}</p>
            {detected && account.name !== detected.label && <p className="text-[11px] text-muted-foreground truncate mt-0.5">{account.name}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {RECONCILABLE_TYPES.includes(account.type) && (
            <>
              <button type="button" onClick={() => onReconcile(account)} className="p-1.5 rounded-md hover:bg-secondary" title="Conciliar saldo">
                <Scale className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
              <button type="button" onClick={() => onHistory(account)} className="p-1.5 rounded-md hover:bg-secondary" title="Histórico de conciliações">
                <History className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            </>
          )}
          <button type="button" onClick={() => onEdit(account)} className="p-1.5 rounded-md hover:bg-secondary" title="Editar conta">
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          <button type="button" onClick={() => onDelete(account)} className="p-1.5 rounded-md hover:bg-destructive-soft" title="Excluir conta">
            <Trash2 className="w-3.5 h-3.5 text-destructive" />
          </button>
        </div>
      </div>

      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{accountTypes.find((item) => item.value === account.type)?.label || account.type}</p>
          <p className={`font-display text-xl font-bold leading-tight mt-0.5 ${balance < 0 ? "text-destructive" : ""}`}>{formatCurrency(balance)}</p>
          {account.type === "credit" && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-muted-foreground">
              {account.statement_closing_day && <span className="rounded-full bg-secondary px-2 py-0.5">Fecha dia {account.statement_closing_day}</span>}
              {account.payment_due_day && <span className="rounded-full bg-secondary px-2 py-0.5">Vence dia {account.payment_due_day}</span>}
            </div>
          )}
        </div>
        <div className="w-12 h-1 rounded-full" style={{ backgroundColor: rgba(color, 0.16) }}>
          <div className="h-1 rounded-full w-1/2" style={{ backgroundColor: color }} />
        </div>
      </div>
    </Card>
  );
};

const Accounts = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("bank");
  const [initialBalance, setInitialBalance] = useState("");
  const [currentBalance, setCurrentBalance] = useState("");
  const [statementClosingDay, setStatementClosingDay] = useState("");
  const [paymentDueDay, setPaymentDueDay] = useState("");
  const [message, setMessage] = useState("");
  const [reconcileAccount, setReconcileAccount] = useState<AccountRow | null>(null);
  const [historyAccount, setHistoryAccount] = useState<AccountRow | null>(null);
  const [deleteAccountState, setDeleteAccount] = useState<AccountRow | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loanPayments, setLoanPayments] = useState<Record<string, LoanPayment[]>>({});
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null);
  const [loanName, setLoanName] = useState("");
  const [loanCreditor, setLoanCreditor] = useState("");
  const [loanTotalAmountInput, setLoanTotalAmountInput] = useState("");
  const [loanInterestRateInput, setLoanInterestRateInput] = useState("");
  const [loanInstallmentsInput, setLoanInstallmentsInput] = useState("");
  const [loanStartDateInput, setLoanStartDateInput] = useState("");
  const [loanEndDateInput, setLoanEndDateInput] = useState("");
  const [loanInstallmentValuesInput, setLoanInstallmentValuesInput] = useState("");
  const [savingLoan, setSavingLoan] = useState(false);

  const detectedBank = useMemo(() => detectBankLogo(name), [name]);
  const detectedPreviewUrl = getStorageLogoUrl(detectedBank);
  const nonCreditAccounts = accounts.filter(a => a.type !== 'credit');
  const creditAccounts = accounts.filter(a => a.type === 'credit');
  const total = nonCreditAccounts.reduce((sum, account) => sum + Number(account.current_balance || 0), 0);
  const totalCreditDebt = creditAccounts.reduce((sum, account) => sum + Number(account.current_balance || 0), 0);
  const totalLoanDebt = loans.reduce((sum, loan) => sum + loan.current_balance, 0);
  const shouldShowForm = showForm || (!loading && accounts.length === 0) || Boolean(editingId);

  const loadLoans = async () => {
    try {
      const loanList = await getLoans();
      setLoans(loanList);
      const payments: Record<string, LoanPayment[]> = {};
      for (const loan of loanList) {
        payments[loan.id] = await getLoanPayments(loan.id);
      }
      setLoanPayments(payments);
    } catch (error: any) {
      console.error("Erro ao carregar empréstimos:", error);
    }
  };

  const loadAccounts = async () => {
    setLoading(true);
    setMessage("");

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const [{ data, error }] = await Promise.all([
        supabase
          .from("accounts")
          .select("id, name, type, initial_balance, current_balance, color, icon, statement_closing_day, payment_due_day")
          .eq("user_id", userData.user.id)
          .order("created_at", { ascending: true }),
        loadLoans(),
      ]);

      if (error) throw error;
      setAccounts((data || []) as AccountRow[]);
    } catch (error: any) {
      const text = error?.message || "Não foi possível carregar suas contas.";
      setMessage(text);
      toast.error(text);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const resetForm = () => {
    setName("");
    setType("bank");
    setInitialBalance("");
    setCurrentBalance("");
    setStatementClosingDay("");
    setPaymentDueDay("");
    setEditingId(null);
    setShowForm(false);
    setMessage("");
  };

  const resetLoanForm = () => {
    setLoanName("");
    setLoanCreditor("");
    setLoanTotalAmountInput("");
    setLoanInterestRateInput("");
    setLoanInstallmentsInput("");
    setLoanStartDateInput("");
    setLoanEndDateInput("");
    setLoanInstallmentValuesInput("");
    setEditingLoanId(null);
    setShowLoanForm(false);
  };

  const startCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const startEdit = (account: AccountRow) => {
    setEditingId(account.id);
    setName(account.name);
    setType(account.type);
    setInitialBalance(String(account.initial_balance ?? 0).replace(".", ","));
    setCurrentBalance(String(account.current_balance ?? 0).replace(".", ","));
    setStatementClosingDay(account.statement_closing_day ? String(account.statement_closing_day) : "");
    setPaymentDueDay(account.payment_due_day ? String(account.payment_due_day) : "");
    setShowForm(true);
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const startEditLoan = (loan: Loan) => {
    setEditingLoanId(loan.id);
    setLoanName(loan.name);
    setLoanCreditor(loan.creditor || "");
    setLoanTotalAmountInput(String(loan.total_amount).replace(".", ","));
    setLoanInterestRateInput(String(loan.interest_rate).replace(".", ","));
    setLoanInstallmentsInput(String(loan.installments));
    setLoanStartDateInput(loan.start_date || "");
    setLoanEndDateInput(loan.end_date || "");
    setLoanInstallmentValuesInput(loan.installment_values?.map(v => String(v).replace(".", ",")).join("\n") || "");
    setShowLoanForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const saveAccount = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setMessage("");

    const cleanName = name.trim();
    if (!cleanName) {
      setMessage("Informe o nome da conta.");
      return;
    }

    setSaving(true);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const parsedInitialBalance = Number(initialBalance.replace(",", ".") || 0);
      const parsedCurrentBalance = editingId
        ? Number(currentBalance.replace(",", ".") || 0)
        : parsedInitialBalance;

      if (Number.isNaN(parsedInitialBalance) || Number.isNaN(parsedCurrentBalance)) {
        throw new Error("Informe um saldo válido.");
      }

      const parsedClosingDay = type === "credit" ? parseOptionalDay(statementClosingDay, "O dia de fechamento") : null;
      const parsedDueDay = type === "credit" ? parseOptionalDay(paymentDueDay, "O dia de vencimento") : null;

      const bank = detectBankLogo(cleanName);
      const payload: any = {
        name: cleanName,
        type,
        initial_balance: parsedInitialBalance,
        color: bank?.color || defaultColorByType[type],
        icon: bank?.fileName || type,
        statement_closing_day: parsedClosingDay,
        payment_due_day: parsedDueDay,
      };

      if (!editingId) {
        payload.current_balance = parsedInitialBalance;
      }

      if (editingId) {
        const beforeAccount = accounts.find(a => a.id === editingId);
        const { error } = await supabase
          .from("accounts")
          .update(payload)
          .eq("id", editingId)
          .eq("user_id", userData.user.id);

        if (error) throw error;
        logAudit({
          entity: 'account',
          entity_id: editingId,
          action: 'update',
          before_data: beforeAccount ? { name: beforeAccount.name, type: beforeAccount.type, initial_balance: beforeAccount.initial_balance, current_balance: beforeAccount.current_balance } : null,
          after_data: { name: payload.name, type: payload.type, initial_balance: payload.initial_balance, current_balance: payload.current_balance },
        });
        toast.success("Conta atualizada com sucesso!");
      } else {
        const { data: newAccount, error } = await supabase.from("accounts").insert({
          user_id: userData.user.id,
          ...payload,
        }).select("id").single();

        if (error) throw error;
        if (newAccount) {
          logAudit({
            entity: 'account',
            entity_id: newAccount.id,
            action: 'create',
            after_data: { name: payload.name, type: payload.type, initial_balance: payload.initial_balance, current_balance: payload.current_balance },
          });
        }
        toast.success("Conta criada com sucesso!");
      }

      resetForm();
      await loadAccounts();
    } catch (error: any) {
      const text = error?.message || "Não foi possível salvar a conta.";
      setMessage(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLoan = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const cleanLoanName = loanName.trim();
    if (!cleanLoanName) {
      toast.error("Informe o nome do empréstimo.");
      return;
    }
    const parsedTotal = Number(loanTotalAmountInput.replace(",", ".") || 0);
    if (Number.isNaN(parsedTotal) || parsedTotal <= 0) {
      toast.error("Informe o valor total do empréstimo.");
      return;
    }
    const parsedRate = Number(loanInterestRateInput.replace(",", ".") || 0);
    const parsedInstallments = Number(loanInstallmentsInput || 0);
    if (!parsedInstallments || parsedInstallments < 1) {
      toast.error("Informe o número de parcelas.");
      return;
    }
    const parsedInstallmentValues = loanInstallmentValuesInput.trim()
      ? loanInstallmentValuesInput.split(/[\n,;]/).map(v => Number(v.trim().replace(",", "."))).filter(v => !isNaN(v) && v > 0)
      : null;

    setSavingLoan(true);
    try {
      if (editingLoanId) {
        await updateLoan(editingLoanId, {
          name: cleanLoanName,
          creditor: loanCreditor.trim() || null,
          total_amount: parsedTotal,
          interest_rate: parsedRate,
          installments: parsedInstallments,
          start_date: loanStartDateInput || null,
          end_date: loanEndDateInput || null,
          installment_values: parsedInstallmentValues,
        });
        toast.success("Empréstimo atualizado com sucesso!");
      } else {
        await createLoan({
          user_id: "",
          name: cleanLoanName,
          creditor: loanCreditor.trim() || null,
          total_amount: parsedTotal,
          interest_rate: parsedRate,
          installments: parsedInstallments,
          start_date: loanStartDateInput || null,
          end_date: loanEndDateInput || null,
          installment_values: parsedInstallmentValues,
        });
        toast.success("Empréstimo criado com sucesso!");
      }
      resetLoanForm();
      await loadLoans();
    } catch (error: any) {
      toast.error(error?.message || "Erro ao salvar empréstimo.");
    } finally {
      setSavingLoan(false);
    }
  };

  const deleteAccount = (account: AccountRow) => {
    setMessage("");
    setDeleteAccount(account);
  };

  const handleConfirmDelete = async () => {
    const account = deleteAccountState;
    if (!account) return;
    setDeleteAccount(null);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const { data: linkedTransactions, error: txError } = await supabase
        .from("transactions")
        .select("id")
        .eq("user_id", userData.user.id)
        .or(`account_id.eq.${account.id},transfer_account_id.eq.${account.id}`)
        .limit(1);

      if (txError) throw txError;

      if (linkedTransactions && linkedTransactions.length > 0) {
        const text = "Não é possível excluir uma conta que já possui transações. Edite o nome/saldo da conta ou remova as transações vinculadas antes.";
        setMessage(text);
        toast.error(text);
        return;
      }

      const { error } = await supabase
        .from("accounts")
        .delete()
        .eq("id", account.id)
        .eq("user_id", userData.user.id);

      if (error) throw error;
      logAudit({
        entity: 'account',
        entity_id: account.id,
        action: 'delete',
        before_data: { name: account.name, type: account.type, initial_balance: account.initial_balance, current_balance: account.current_balance },
      });

      if (editingId === account.id) resetForm();
      toast.success("Conta excluída com sucesso!");
      await loadAccounts();
    } catch (error: any) {
      const text = error?.message || "Não foi possível excluir a conta.";
      setMessage(text);
      toast.error(text);
    }
  };

  return (
    <div className="space-y-5 max-w-full">
      <Card className="p-6 gradient-primary text-primary-foreground shadow-elevated border-0">
        <p className="text-sm opacity-90">Saldo em contas</p>
        <p className="font-display text-4xl font-bold mt-1">{formatCurrency(total)}</p>
        <p className="text-sm opacity-80 mt-2">{nonCreditAccounts.length} conta{nonCreditAccounts.length === 1 ? '' : 's'} (excl. cartões)</p>
        {creditAccounts.length > 0 && (
          <div className="mt-3 pt-3 border-t border-white/20">
            <p className="text-sm opacity-90">Dívida em cartões</p>
            <p className="font-display text-2xl font-bold mt-1">{formatCurrency(totalCreditDebt)}</p>
            <p className="text-sm opacity-80 mt-1">{creditAccounts.length} cartão(ões)</p>
          </div>
        )}
        {loans.length > 0 && (
          <div className="mt-3 pt-3 border-t border-white/20">
            <p className="text-sm opacity-90">Dívida em empréstimos</p>
            <p className="font-display text-2xl font-bold mt-1">{formatCurrency(totalLoanDebt)}</p>
            <p className="text-sm opacity-80 mt-1">{loans.length} empréstimo(s)</p>
          </div>
        )}
      </Card>

      {/* === Contas === */}
      <div className="flex justify-between items-center">
        <h2 className="font-display font-bold text-lg">Minhas contas</h2>
        {accounts.length > 0 && (
          <Button type="button" onClick={showForm ? resetForm : startCreate} className="gradient-primary text-primary-foreground shadow-glow">
            {showForm ? <X className="w-4 h-4 mr-1" /> : <Plus className="w-4 h-4 mr-1" />}
            {showForm ? "Cancelar" : "Nova conta"}
          </Button>
        )}
      </div>

      {shouldShowForm && (
        <Card className="p-5 shadow-soft border-border">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-lg">{editingId ? "Editar conta" : accounts.length === 0 ? "Crie sua primeira conta" : "Nova conta"}</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Digite o nome do banco para identificar automaticamente o logo salvo no Supabase Storage.
              </p>
            </div>
            {detectedBank && (
              <div className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-2 text-sm overflow-hidden">
                <div className="w-7 h-7 rounded-full overflow-hidden bg-white border border-border flex-shrink-0">
                  <img src={detectedPreviewUrl} alt={detectedBank.label} className="w-full h-full object-cover rounded-full" />
                </div>
                <span className="font-medium">{detectedBank.label}</span>
              </div>
            )}
          </div>

          <form onSubmit={saveAccount} className="grid md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <Label>Nome da conta</Label>
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex: Nubank, Itaú, Bradesco" className="mt-1.5" required />
            </div>
            <div>
              <Label>Tipo</Label>
              <select value={type} onChange={(event) => setType(event.target.value as AccountType)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
                {accountTypes.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>Saldo inicial</Label>
              <Input value={initialBalance} onChange={(event) => setInitialBalance(event.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1.5" />
            </div>

            {type === "credit" && (
              <div className="md:col-span-4 rounded-2xl border border-border bg-secondary/30 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-8 h-8 rounded-full bg-primary-soft text-primary flex items-center justify-center">
                    <CalendarDays className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">Configuração da fatura</p>
                    <p className="text-xs text-muted-foreground">Usado para calcular em qual fatura cada compra e parcela entra.</p>
                  </div>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label>Dia de fechamento da fatura</Label>
                    <Input value={statementClosingDay} onChange={(event) => setStatementClosingDay(event.target.value)} inputMode="numeric" placeholder="Ex: 20" className="mt-1.5" />
                    <p className="text-xs text-muted-foreground mt-1">Exemplo: se fecha dia 20, compras após esse dia entram na próxima fatura.</p>
                  </div>
                  <div>
                    <Label>Dia de vencimento da fatura</Label>
                    <Input value={paymentDueDay} onChange={(event) => setPaymentDueDay(event.target.value)} inputMode="numeric" placeholder="Ex: 10" className="mt-1.5" />
                    <p className="text-xs text-muted-foreground mt-1">Exemplo: vencimento todo dia 10.</p>
                  </div>
                </div>
              </div>
            )}

            {message && <div className="md:col-span-4 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">{message}</div>}
            <div className="md:col-span-4 flex justify-end">
              <Button type="submit" disabled={saving} className="gradient-primary text-primary-foreground shadow-glow">
                {saving ? "Salvando..." : editingId ? "Salvar alterações" : "Salvar conta"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Card className="p-6 shadow-soft border-border text-sm text-muted-foreground">
          Carregando contas...
        </Card>
      ) : accounts.length === 0 ? null : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {accounts.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              onEdit={startEdit}
              onDelete={deleteAccount}
              onReconcile={setReconcileAccount}
              onHistory={setHistoryAccount}
            />
          ))}
        </div>
      )}

      {/* === Empréstimos === */}
      <div className="flex justify-between items-center mt-6">
        <h2 className="font-display font-bold text-lg flex items-center gap-2">
          <HandCoins className="w-5 h-5 text-amber-600" />
          Empréstimos
        </h2>
        <Button type="button" onClick={() => { if (showLoanForm) resetLoanForm(); else setShowLoanForm(true); }} className="bg-amber-500 hover:bg-amber-600 text-white shadow-glow">
          {showLoanForm ? <X className="w-4 h-4 mr-1" /> : <Plus className="w-4 h-4 mr-1" />}
          {showLoanForm ? "Cancelar" : "Novo empréstimo"}
        </Button>
      </div>

      {showLoanForm && (
        <Card className="p-5 shadow-soft border-border">
          <div className="mb-4">
            <h3 className="font-display font-bold text-lg">{editingLoanId ? "Editar empréstimo" : "Novo empréstimo"}</h3>
            <p className="text-sm text-muted-foreground mt-1">Registre os dados do contrato para acompanhar o pagamento.</p>
          </div>
          <form onSubmit={handleSaveLoan} className="space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label>Nome do empréstimo</Label>
                <Input value={loanName} onChange={(e) => setLoanName(e.target.value)} placeholder="Ex: Financiamento carro" className="mt-1.5" required />
              </div>
              <div>
                <Label>Credor (opcional)</Label>
                <Input value={loanCreditor} onChange={(e) => setLoanCreditor(e.target.value)} placeholder="Ex: Banco do Brasil" className="mt-1.5" />
              </div>
            </div>
            <div className="grid md:grid-cols-3 gap-4">
              <div>
                <Label>Valor total do empréstimo</Label>
                <Input value={loanTotalAmountInput} onChange={(e) => setLoanTotalAmountInput(e.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1.5" />
                <p className="text-xs text-muted-foreground mt-1">Valor líquido recebido.</p>
              </div>
              <div>
                <Label>Taxa de juros (% a.m.)</Label>
                <Input value={loanInterestRateInput} onChange={(e) => setLoanInterestRateInput(e.target.value)} inputMode="decimal" placeholder="Ex: 1,5" className="mt-1.5" />
                <p className="text-xs text-muted-foreground mt-1">Percentual mensal de juros.</p>
              </div>
              <div>
                <Label>Número de parcelas</Label>
                <Input value={loanInstallmentsInput} onChange={(e) => setLoanInstallmentsInput(e.target.value)} inputMode="numeric" placeholder="Ex: 24" className="mt-1.5" />
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label>Data de início</Label>
                <Input type="date" value={loanStartDateInput} onChange={(e) => setLoanStartDateInput(e.target.value)} className="mt-1.5" />
              </div>
              <div>
                <Label>Data de fim (previsão)</Label>
                <Input type="date" value={loanEndDateInput} onChange={(e) => setLoanEndDateInput(e.target.value)} className="mt-1.5" />
              </div>
            </div>
            <div>
              <Label>Valores das parcelas (um por linha)</Label>
              <textarea
                value={loanInstallmentValuesInput}
                onChange={(e) => setLoanInstallmentValuesInput(e.target.value)}
                placeholder={`63,87\n83,87\n83,87`}
                className="mt-1.5 w-full min-h-[80px] rounded-lg border border-input bg-background px-3 py-2 text-sm font-mono"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Digite o valor de cada parcela em ordem, um por linha. Se deixar vazio, o sistema calcula pelo sistema PRICE.
              </p>
              {loanInstallmentValuesInput.trim() && (
                <p className="text-xs text-success mt-1">
                  {loanInstallmentValuesInput.split(/[\n,;]/).filter(Boolean).length} parcela(s) informada(s)
                </p>
              )}
            </div>
            <div className="flex justify-end">
              <Button type="submit" disabled={savingLoan} className="bg-amber-500 hover:bg-amber-600 text-white shadow-glow">
                {savingLoan ? "Salvando..." : editingLoanId ? "Salvar alterações" : "Salvar empréstimo"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {!loading && loans.length === 0 && !showLoanForm && (
        <Card className="p-6 shadow-soft border-border text-sm text-muted-foreground text-center">
          Nenhum empréstimo cadastrado. Clique em "Novo empréstimo" para adicionar.
        </Card>
      )}

      {loans.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {loans.map((loan) => (
            <LoanCard
              key={loan.id}
              loan={loan}
              payments={loanPayments[loan.id] || []}
              onUpdate={loadLoans}
              onEdit={startEditLoan}
            />
          ))}
        </div>
      )}

      <ReconcileDialog
        open={reconcileAccount !== null}
        onOpenChange={(open) => { if (!open) setReconcileAccount(null); }}
        account={reconcileAccount}
        onSuccess={loadAccounts}
      />

      <ReconciliationHistory
        open={historyAccount !== null}
        onOpenChange={(open) => { if (!open) setHistoryAccount(null); }}
        accountId={historyAccount?.id || null}
        accountName={historyAccount?.name || ""}
      />

      <AlertDialog open={deleteAccountState !== null} onOpenChange={(open) => { if (!open) setDeleteAccount(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir conta?</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir a conta "{deleteAccountState?.name}"? Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteAccount(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-destructive">Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Accounts;
