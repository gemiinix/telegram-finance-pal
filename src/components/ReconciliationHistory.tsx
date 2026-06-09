import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { History } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";

type ReconciliationRecord = {
  id: string;
  previous_balance: number;
  reconciled_balance: number;
  difference: number;
  reconciled_at: string;
  reason: string;
  created_at: string;
};

interface ReconciliationHistoryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accountId: string | null;
  accountName: string;
}

const ReconciliationHistory = ({
  open,
  onOpenChange,
  accountId,
  accountName,
}: ReconciliationHistoryProps) => {
  const [records, setRecords] = useState<ReconciliationRecord[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !accountId) return;

    const fetchHistory = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("account_balance_reconciliations")
          .select("id, previous_balance, reconciled_balance, difference, reconciled_at, reason, created_at")
          .eq("account_id", accountId)
          .order("reconciled_at", { ascending: false })
          .order("created_at", { ascending: false });

        if (error) throw error;
        setRecords((data || []) as ReconciliationRecord[]);
      } catch {
        setRecords([]);
      } finally {
        setLoading(false);
      }
    };

    fetchHistory();
  }, [open, accountId]);



  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="w-5 h-5 text-primary" />
            Histórico de conciliações
          </DialogTitle>
          <DialogDescription>
            Registros de conciliação da conta <strong>{accountName}</strong>.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="text-sm text-muted-foreground py-4">Carregando histórico...</p>
        ) : records.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            Nenhuma conciliação registrada para esta conta.
          </p>
        ) : (
          <ScrollArea className="max-h-[400px] pr-2">
            <div className="space-y-3">
              {records.map((record) => (
                <div
                  key={record.id}
                  className="rounded-xl border border-border bg-secondary/30 p-3 space-y-2 text-sm"
                >
                  <div className="flex justify-between items-center">
                    <span className="font-medium">
                      {new Date(record.reconciled_at + "T12:00:00").toLocaleDateString("pt-BR", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                    <span
                      className={`font-bold text-xs px-2 py-0.5 rounded-full ${
                        record.difference > 0
                          ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300"
                          : record.difference < 0
                          ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                          : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                      }`}
                    >
                      {record.difference === 0
                        ? "Conferência"
                        : `${record.difference > 0 ? "+" : ""}${formatCurrency(record.difference)}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Saldo anterior:</span>
                    <span className="text-right font-medium text-foreground">
                      {formatCurrency(record.previous_balance)}
                    </span>
                    <span>Saldo conciliado:</span>
                    <span className="text-right font-medium text-foreground">
                      {formatCurrency(record.reconciled_balance)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground italic border-t border-border pt-1.5 mt-1.5">
                    {record.reason}
                  </p>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ReconciliationHistory;
