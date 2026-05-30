import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, Wallet, Landmark, CreditCard, Banknote, TrendingUp } from "lucide-react";
import { accounts, formatCurrency } from "@/lib/mock-data";

const iconMap = { bank: Landmark, wallet: Wallet, credit: CreditCard, pix: Banknote, investment: TrendingUp, cash: Banknote };

const Accounts = () => {
  const total = accounts.reduce((s, a) => s + a.balance, 0);
  return (
    <div className="space-y-5 max-w-7xl">
      <Card className="p-6 gradient-primary text-primary-foreground shadow-elevated border-0">
        <p className="text-sm opacity-90">Saldo consolidado</p>
        <p className="font-display text-4xl font-bold mt-1">{formatCurrency(total)}</p>
        <p className="text-sm opacity-80 mt-2">{accounts.length} contas ativas</p>
      </Card>
      <div className="flex justify-between items-center">
        <h2 className="font-display font-bold text-lg">Minhas contas</h2>
        <Button className="gradient-primary text-primary-foreground shadow-glow"><Plus className="w-4 h-4 mr-1" /> Nova conta</Button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {accounts.map(a => {
          const Icon = iconMap[a.type];
          return (
            <Card key={a.id} className="p-5 shadow-soft border-border hover:shadow-card transition-all cursor-pointer">
              <div className="flex items-start justify-between mb-4">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${a.color}20` }}>
                  <Icon className="w-5 h-5" style={{ color: a.color }} />
                </div>
                <span className="text-xs text-muted-foreground uppercase">{a.type}</span>
              </div>
              <p className="font-semibold">{a.name}</p>
              <p className={`font-display text-2xl font-bold mt-1 ${a.balance < 0 ? "text-destructive" : ""}`}>{formatCurrency(a.balance)}</p>
            </Card>
          );
        })}
      </div>
    </div>
  );
};

export default Accounts;
