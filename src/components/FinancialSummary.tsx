import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/lib/supabase";
import {
  generateSummary,
  type SummaryPeriod,
  type FinancialSummary as FinancialSummaryType,
} from "@/lib/financial-summary";

const periodOptions: { value: SummaryPeriod; label: string }[] = [
  { value: "daily", label: "Hoje" },
  { value: "weekly", label: "Semana" },
  { value: "monthly", label: "Mês" },
];

const toneColor: Record<string, string> = {
  positive: "text-success",
  negative: "text-destructive",
  neutral: "text-foreground",
};

const FinancialSummary = () => {
  const [period, setPeriod] = useState<SummaryPeriod>("monthly");
  const [summary, setSummary] = useState<FinancialSummaryType | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user || cancelled) {
        setLoading(false);
        return;
      }

      try {
        const result = await generateSummary(userData.user.id, period);
        if (!cancelled) setSummary(result);
      } catch {
        if (!cancelled) setSummary(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [period]);

  const timestamp = summary
    ? new Date(summary.generatedAt).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <Card className="p-6 shadow-soft border-border">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display font-bold text-lg">📊 Resumo Financeiro</h3>
        <div className="flex gap-1">
          {periodOptions.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setPeriod(opt.value)}
              className={`px-3 py-1 text-xs font-medium rounded-full transition-colors ${
                period === opt.value
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:bg-accent"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 py-2.5">
              <Skeleton className="w-8 h-8 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      ) : !summary || summary.insights.length === 0 ? (
        <div className="p-6 rounded-xl bg-secondary/50 text-center">
          <p className="text-sm text-muted-foreground">
            Sem dados suficientes para gerar insights.
          </p>
        </div>
      ) : (
        <>
          <div className="divide-y divide-border">
            {summary.insights.map((insight, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 py-2.5"
              >
                <span className="text-lg flex-shrink-0 w-8 text-center">
                  {insight.icon}
                </span>
                <span className="text-sm text-foreground flex-1 min-w-0">
                  {insight.label}
                </span>
                {insight.value && (
                  <span
                    className={`text-sm font-semibold flex-shrink-0 ${toneColor[insight.tone]}`}
                  >
                    {insight.value}
                  </span>
                )}
              </div>
            ))}
          </div>
          {timestamp && (
            <p className="text-xs text-muted-foreground mt-3">
              Atualizado às {timestamp}
            </p>
          )}
        </>
      )}
    </Card>
  );
};

export default FinancialSummary;
