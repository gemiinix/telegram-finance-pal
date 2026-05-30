import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { goals, formatCurrency } from "@/lib/mock-data";
import { Progress } from "@/components/ui/progress";

const Goals = () => {
  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex justify-between items-center">
        <p className="text-muted-foreground text-sm">Defina objetivos e acompanhe seu progresso</p>
        <Button className="gradient-primary text-primary-foreground shadow-glow"><Plus className="w-4 h-4 mr-1" /> Nova meta</Button>
      </div>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {goals.map(g => {
          const pct = Math.min(100, (g.current / g.target) * 100);
          return (
            <Card key={g.id} className="p-6 shadow-soft border-border">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-primary-soft flex items-center justify-center text-2xl">{g.icon}</div>
                <div className="flex-1">
                  <h3 className="font-display font-bold">{g.name}</h3>
                  <p className="text-xs text-muted-foreground">até {new Date(g.deadline).toLocaleDateString("pt-BR", { month: "short", year: "numeric" })}</p>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">{formatCurrency(g.current)}</span>
                  <span className="font-medium">{formatCurrency(g.target)}</span>
                </div>
                <Progress value={pct} className="h-2" />
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-primary">{pct.toFixed(0)}% concluído</span>
                  <span className="text-muted-foreground">faltam {formatCurrency(g.target - g.current)}</span>
                </div>
              </div>
              <Button variant="outline" size="sm" className="w-full mt-4">Registrar aporte</Button>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default Goals;
