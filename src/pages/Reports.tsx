import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Download, Send } from "lucide-react";
import { transactions, formatCurrency, categories } from "@/lib/mock-data";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

const Reports = () => {
  const byCat = categories.map(c => ({
    name: c.name,
    value: transactions.filter(t => t.categoryId === c.id && t.type === "expense").reduce((s, t) => s + t.amount, 0),
    color: c.color,
  })).filter(c => c.value > 0).sort((a, b) => b.value - a.value);

  const tgCount = transactions.filter(t => t.source === "telegram").length;
  const tgTotal = transactions.filter(t => t.source === "telegram").reduce((s, t) => s + t.amount, 0);

  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex justify-between items-center">
        <p className="text-muted-foreground text-sm">Análise detalhada das suas finanças</p>
        <Button variant="outline"><Download className="w-4 h-4 mr-2" /> Exportar CSV</Button>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground">Total de transações</p>
          <p className="font-display text-3xl font-bold mt-1">{transactions.length}</p>
        </Card>
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground flex items-center gap-1"><Send className="w-3 h-3 text-telegram" /> Via Telegram</p>
          <p className="font-display text-3xl font-bold mt-1">{tgCount}</p>
          <p className="text-xs text-muted-foreground mt-1">{formatCurrency(tgTotal)} movimentados</p>
        </Card>
        <Card className="p-5 shadow-soft border-border">
          <p className="text-xs text-muted-foreground">Categoria principal</p>
          <p className="font-display text-xl font-bold mt-1">{byCat[0]?.name}</p>
          <p className="text-xs text-muted-foreground mt-1">{formatCurrency(byCat[0]?.value || 0)}</p>
        </Card>
      </div>

      <Card className="p-6 shadow-soft border-border">
        <h3 className="font-display font-bold mb-4">Despesas por categoria</h3>
        <ResponsiveContainer width="100%" height={320}>
          <BarChart data={byCat} layout="vertical" margin={{ left: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 18% 92%)" horizontal={false} />
            <XAxis type="number" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={v => `R$${v}`} />
            <YAxis type="category" dataKey="name" stroke="hsl(220 10% 46%)" fontSize={12} tickLine={false} axisLine={false} width={100} />
            <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={{ borderRadius: 12, border: "1px solid hsl(220 18% 90%)" }} />
            <Bar dataKey="value" radius={[0, 8, 8, 0]}>
              {byCat.map((c, i) => <Bar key={i} dataKey="value" fill={c.color} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <h3 className="font-display font-bold mb-1">Comparativo mensal</h3>
        <p className="text-xs text-muted-foreground mb-4">Maio vs Abril</p>
        <div className="grid grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-secondary">
            <p className="text-xs text-muted-foreground">Maio (atual)</p>
            <p className="font-display text-2xl font-bold mt-1">{formatCurrency(1582.30)}</p>
            <p className="text-xs text-destructive mt-1">+12% vs mês anterior</p>
          </div>
          <div className="p-4 rounded-xl bg-secondary">
            <p className="text-xs text-muted-foreground">Abril</p>
            <p className="font-display text-2xl font-bold mt-1">{formatCurrency(1412.50)}</p>
            <p className="text-xs text-success mt-1">-8% vs Março</p>
          </div>
        </div>
      </Card>
    </div>
  );
};

export default Reports;
