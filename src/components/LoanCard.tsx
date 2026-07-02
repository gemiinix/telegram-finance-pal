import { useState } from "react";
import { Card } from "@/components/ui/card";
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
import { HandCoins, Pencil, Trash2, CheckCircle, TrendingDown } from "lucide-react";
import { formatCurrency } from "@/lib/format";
import { Loan, LoanPayment, getLoanInstallmentValue, payLoanInstallment, deleteLoan, deleteLoanPayment } from "@/lib/loans";
import { toast } from "sonner";

interface LoanCardProps {
  loan: Loan;
  payments: LoanPayment[];
  onUpdate: () => void;
  onEdit: (loan: Loan) => void;
}

export default function LoanCard({ loan, payments, onUpdate, onEdit }: LoanCardProps) {
  const [payDialogOpen, setPayDialogOpen] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payDescription, setPayDescription] = useState("");
  const [paying, setPaying] = useState(false);

  const nextParcel = loan.paid_installments + 1;
  const nominalAmount = getLoanInstallmentValue(loan, nextParcel) || 0;
  const totalPaid = payments.reduce((sum, p) => sum + p.paid_amount, 0);
  const totalDiscount = payments.reduce((sum, p) => sum + p.discount, 0);
  const progress = loan.installments > 0 ? (loan.paid_installments / loan.installments) * 100 : 0;

  const handlePay = async () => {
    const amount = Number(payAmount.replace(",", "."));
    if (Number.isNaN(amount) || amount <= 0) {
      toast.error("Informe um valor válido.");
      return;
    }

    setPaying(true);
    try {
      await payLoanInstallment(
        loan.id,
        nextParcel,
        nominalAmount,
        amount,
        payDate,
        payDescription.trim() || undefined
      );
      
      const discount = Math.max(0, nominalAmount - amount);
      if (discount > 0) {
        toast.success(`Parcela ${nextParcel} paga com ${formatCurrency(discount)} de desconto!`, { duration: 5000 });
      } else {
        toast.success(`Parcela ${nextParcel} paga com sucesso!`);
      }
      
      setPayDialogOpen(false);
      setPayAmount("");
      setPayDate(new Date().toISOString().slice(0, 10));
      setPayDescription("");
      onUpdate();
    } catch (error: any) {
      toast.error(error?.message || "Erro ao registrar pagamento.");
    } finally {
      setPaying(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Tem certeza que deseja excluir o empréstimo "${loan.name}"?`)) return;
    try {
      await deleteLoan(loan.id);
      toast.success("Empréstimo excluído com sucesso!");
      onUpdate();
    } catch (error: any) {
      toast.error(error?.message || "Erro ao excluir empréstimo.");
    }
  };

  return (
    <>
      <Card className="p-4 bg-card border-border shadow-[0_8px_22px_rgba(15,23,42,0.06)]">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 bg-amber-100">
              <HandCoins className="w-4 h-4 text-amber-600" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm leading-tight truncate">{loan.name}</p>
              <p className="text-[11px] text-muted-foreground">
                {loan.paid_installments}/{loan.installments} parcelas pagas
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {loan.paid_installments < loan.installments && (
              <button
                type="button"
                onClick={() => setPayDialogOpen(true)}
                className="p-1.5 rounded-md hover:bg-success-soft"
                title="Pagar parcela"
              >
                <CheckCircle className="w-3.5 h-3.5 text-success" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onEdit(loan)}
              className="p-1.5 rounded-md hover:bg-secondary"
              title="Editar"
            >
              <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="p-1.5 rounded-md hover:bg-destructive-soft"
              title="Excluir"
            >
              <Trash2 className="w-3.5 h-3.5 text-destructive" />
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <span className="text-sm text-muted-foreground">Dívida restante</span>
            <span className="font-semibold text-lg">{formatCurrency(loan.current_balance)}</span>
          </div>
          
          <div className="w-full bg-secondary rounded-full h-2">
            <div
              className="bg-amber-500 h-2 rounded-full transition-all"
              style={{ width: `${Math.min(progress, 100)}%` }}
            />
          </div>

          {totalDiscount > 0 && (
            <div className="flex items-center gap-1 text-xs text-success">
              <TrendingDown className="w-3 h-3" />
              <span>Você economizou {formatCurrency(totalDiscount)} em descontos!</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground pt-2 border-t border-border">
            <div>Total: {formatCurrency(loan.total_amount)}</div>
            <div>Taxa: {loan.interest_rate}% a.m.</div>
            {loan.start_date && (
              <div>Início: {new Date(loan.start_date).toLocaleDateString("pt-BR")}</div>
            )}
            {totalPaid > 0 && (
              <div>Pago: {formatCurrency(totalPaid)}</div>
            )}
          </div>
        </div>

        {payments.length > 0 && (
          <div className="mt-3 pt-3 border-t border-border">
            <p className="text-xs font-medium text-muted-foreground mb-2">Últimos pagamentos</p>
            <div className="space-y-1">
              {payments.slice(-3).map((payment) => (
                <div key={payment.id} className="flex justify-between items-center text-xs">
                  <span>Parcela {payment.installment_number}</span>
                  <div className="flex items-center gap-2">
                    {payment.discount > 0 && (
                      <span className="text-success">-{formatCurrency(payment.discount)}</span>
                    )}
                    <span className="font-medium">{formatCurrency(payment.paid_amount)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <AlertDialog open={payDialogOpen} onOpenChange={setPayDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Pagar parcela de {loan.name}</AlertDialogTitle>
            <AlertDialogDescription>
              Parcela {nextParcel} de {loan.installments}
              {nominalAmount > 0 && (
                <span className="block mt-1">
                  Valor do contrato: <strong>{formatCurrency(nominalAmount)}</strong>
                  {payAmount && Number(payAmount.replace(",", ".")) > 0 && (
                    <span className={
                      Number(payAmount.replace(",", ".")) < nominalAmount ? "text-success" : 
                      Number(payAmount.replace(",", ".")) > nominalAmount ? "text-destructive" : ""
                    }>
                      {Number(payAmount.replace(",", ".")) < nominalAmount
                        ? ` — Desconto: ${formatCurrency(nominalAmount - Number(payAmount.replace(",", ".")))}`
                        : Number(payAmount.replace(",", ".")) > nominalAmount
                          ? ` — Acima do valor: ${formatCurrency(Number(payAmount.replace(",", ".")) - nominalAmount)}`
                          : ''}
                    </span>
                  )}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Valor pago (com desconto)</Label>
              <Input
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                className="mt-1"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Se pagou com antecipação, digite o valor real pago.
              </p>
            </div>
            <div>
              <Label>Data do pagamento</Label>
              <Input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Descrição (opcional)</Label>
              <Input
                value={payDescription}
                onChange={(e) => setPayDescription(e.target.value)}
                placeholder={`Parcela ${nextParcel}`}
                className="mt-1"
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPayDialogOpen(false)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handlePay} disabled={paying} className="gradient-primary">
              {paying ? "Registrando..." : "Confirmar pagamento"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
