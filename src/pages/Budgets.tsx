import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, AlertCircle } from "lucide-react";
import { budgets, formatCurrency, getCategory } from "@/lib/mock-data";
import { Progress } from "@/components/ui/progress";

const Budgets = () => {
  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex justify-between items-center">
        <p className="text-muted-foreground text-sm">Limites mensais por categoria · Maio 2026</p>
        <Button className="gradient-primary text-primary-foreground shadow-glow"><Plus className="w-4 h-4 mr-1" /> Novo orçamento</Button>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        {budgets.map(b => {
          const cat = getCategory(b.categoryId);
          const pct = (b.spent / b.limit) * 100;
          const color = pct >= 100 ? "destructive" : pct >= 90 ? "warning" : pct >= 70 ? "warning" : "success";
          return (
            <Card key={b.id} className="p-5 shadow-soft border-border">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center text-lg" style={{ backgroundColor: `${cat?.color}20` }}>
                  {cat?.icon}
                </div>
                <div className="flex-1">
                  <p className="font-semibold">{cat?.name}</p>
                  <p className="text-xs text-muted-foreground">{formatCurrency(b.spent)} de {formatCurrency(b.limit)}</p>
                </div>
                {pct >= 90 && (
                  <div className={`px-2 py-1 rounded-md bg-${color}-soft flex items-center gap-1 text-xs font-semibold text-${color}`}>
                    <AlertCircle className="w-3 h-3" /> {pct.toFixed(0)}%
                  </div>
                )}
              </div>
              <Progress value={Math.min(100, pct)} className="h-2" />
              <p className="text-xs text-muted-foreground mt-2">
                {pct >= 100 ? `Excedeu em ${formatCurrency(b.spent - b.limit)}` : `Restam ${formatCurrency(b.limit - b.spent)}`}
              </p>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default Budgets;
