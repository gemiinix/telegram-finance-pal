import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Pencil } from "lucide-react";
import { categories, transactions, formatCurrency } from "@/lib/mock-data";

const Categories = () => {
  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex justify-between items-center">
        <p className="text-muted-foreground text-sm">Organize seus gastos e receitas</p>
        <Button className="gradient-primary text-primary-foreground shadow-glow"><Plus className="w-4 h-4 mr-1" /> Nova categoria</Button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {categories.map(cat => {
          const total = transactions.filter(t => t.categoryId === cat.id).reduce((s, t) => s + t.amount, 0);
          return (
            <Card key={cat.id} className="p-4 shadow-soft border-border hover:shadow-card transition-all">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center text-xl" style={{ backgroundColor: `${cat.color}20` }}>
                  {cat.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{cat.name}</p>
                  <p className="text-xs text-muted-foreground capitalize">{cat.type === "both" ? "Receita/Despesa" : cat.type === "income" ? "Receita" : "Despesa"}</p>
                </div>
                <button className="p-2 hover:bg-secondary rounded-lg"><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></button>
              </div>
              {total > 0 && (
                <div className="mt-3 pt-3 border-t border-border flex justify-between text-sm">
                  <span className="text-muted-foreground">Total</span>
                  <span className="font-semibold">{formatCurrency(total)}</span>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default Categories;
