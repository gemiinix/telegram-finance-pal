import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, CheckCircle2, Equal } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

type AccountRow = {
  id: string;
  name: string;
  type: string;
  current_balance: number | null;
};

interface ReconcileDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: AccountRow | null;
  onSuccess: () => void;
}

const ReconcileDialog = ({ open, onOpenChange, account, onSuccess }: ReconcileDialogProps) => {
  const [reconciledBalance, setReconciledBalance] = useState("");
  const [reconciledAt, setReconciledAt] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);

  const currentBalance = Number(account?.current_balance || 0);

  const parsedBalance = useMemo(() => {
    const cleaned = reconciledBalance.replace(",", ".");
    const value = Number(cleaned);
    return Number.isNaN(value) ? null : value;
  }, [reconciledBalance]);

  const difference = useMemo(() => {
    if (parsedBalance === null) return null;
    return Math.round((parsedBalance - currentBalance) * 100) / 100;
  }, [parsedBalance, currentBalance]);

  useEffect(() => {
    if (open) {
      setReconciledBalance("");
      setReconciledAt(new Date().toISOString().slice(0, 10));
      setReason("");
      setSaving(false);
      setShowConfirmation(false);
    }
  }, [open]);

  const handleSubmit = (event?: React.FormEvent) => {
    event?.preventDefault();

    if (parsedBalance === null) {
      toast.error("Informe um saldo real válido.");
      return;
    }
    if (!reconciledAt) {
      toast.error("Informe a data da conciliação.");
      return;
    }
    if (!reason.trim()) {
      toast.error("Informe o motivo da conciliação.");
      return;
    }

    setShowConfirmation(true);
  };

  const handleConfirm = async () => {
    if (!account || parsedBalance === null) return;

    setSaving(true);

    try {
      const { data, error } = await supabase.rpc("reconcile_account_balance", {
        p_account_id: account.id,
        p_reconciled_balance: parsedBalance,
        p_reconciled_at: reconciledAt,
        p_reason: reason.trim(),
      });

      if (error) throw error;

      const diff = (data as Record<string, unknown>)?.difference ?? difference;
      toast.success(
        `Saldo conciliado com sucesso! Diferença: ${formatCurrency(diff)}`
      );
      onOpenChange(false);
      onSuccess();
    } catch (error: unknown) {
      const text = (error instanceof Error ? error.message : null) || "Não foi possível conciliar o saldo.";
      toast.error(text);
    } finally {
      setSaving(false);
      setShowConfirmation(false);
    }
  };

  if (!account) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-primary" />
            Conciliar saldo
          </DialogTitle>
          <DialogDescription>
            Informe o saldo real observado para a conta <strong>{account.name}</strong>.
            As transações existentes não serão alteradas.
          </DialogDescription>
        </DialogHeader>

        {!showConfirmation ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="rounded-xl bg-secondary/50 p-4 space-y-2">
              <div className="flex justify-between items-center text-sm">
                <span className="text-muted-foreground">Saldo atual no sistema</span>
                <span className="font-semibold">{formatCurrency(currentBalance)}</span>
              </div>
              {parsedBalance !== null && difference !== null && (
                <>
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-muted-foreground">Saldo real informado</span>
                    <span className="font-semibold">{formatCurrency(parsedBalance)}</span>
                  </div>
                  <div className="border-t border-border pt-2 flex justify-between items-center text-sm">
                    <span className="text-muted-foreground">Diferença</span>
                    <span
                      className={`font-bold ${
                        difference > 0
                          ? "text-green-600"
                          : difference < 0
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }`}
                    >
                      {difference === 0 ? (
                        <span className="flex items-center gap-1">
                          <Equal className="w-3 h-3" />
                          Sem diferença
                        </span>
                      ) : (
                        `${difference > 0 ? "+" : ""}${formatCurrency(difference)}`
                      )}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div>
              <Label htmlFor="reconciled-balance">Saldo real (R$)</Label>
              <Input
                id="reconciled-balance"
                value={reconciledBalance}
                onChange={(e) => setReconciledBalance(e.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                className="mt-1.5"
                autoFocus
                required
              />
            </div>

            <div>
              <Label htmlFor="reconciled-at">Data da conciliação</Label>
              <Input
                id="reconciled-at"
                type="date"
                value={reconciledAt}
                onChange={(e) => setReconciledAt(e.target.value)}
                className="mt-1.5"
                required
              />
            </div>

            <div>
              <Label htmlFor="reason">Motivo / Observação</Label>
              <Textarea
                id="reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex: Conferência com extrato bancário de junho"
                className="mt-1.5 min-h-[80px]"
                required
              />
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-sm">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <p className="text-amber-800 dark:text-amber-200">
                As transações existentes não serão modificadas. Apenas o saldo atual da conta será ajustado.
              </p>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="gradient-primary text-primary-foreground">
                Revisar
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-secondary/50 p-4 space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Conta</span>
                <span className="font-medium">{account.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo anterior</span>
                <span className="font-medium">{formatCurrency(currentBalance)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo conciliado</span>
                <span className="font-bold">{formatCurrency(parsedBalance!)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-2">
                <span className="text-muted-foreground">Diferença</span>
                <span
                  className={`font-bold ${
                    difference! > 0
                      ? "text-green-600"
                      : difference! < 0
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }`}
                >
                  {difference === 0
                    ? "Sem diferença (conferência)"
                    : `${difference! > 0 ? "+" : ""}${formatCurrency(difference!)}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Data</span>
                <span className="font-medium">
                  {new Date(reconciledAt + "T12:00:00").toLocaleDateString("pt-BR")}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Motivo:</span>
                <p className="mt-1 font-medium">{reason}</p>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-sm">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <p className="text-amber-800 dark:text-amber-200">
                Confirmar a conciliação? Esta ação não pode ser desfeita.
              </p>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowConfirmation(false)}
                disabled={saving}
              >
                Voltar
              </Button>
              <Button
                type="button"
                onClick={handleConfirm}
                disabled={saving}
                className="gradient-primary text-primary-foreground"
              >
                {saving ? "Conciliando..." : "Confirmar conciliação"}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ReconcileDialog;
