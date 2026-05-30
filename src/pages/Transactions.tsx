import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Filter, Send, Pencil, Trash2 } from "lucide-react";
import { transactions, formatCurrency, formatDate, getCategory, getAccount } from "@/lib/mock-data";

const Transactions = () => {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "income" | "expense" | "telegram">("all");

  const filtered = transactions.filter(t => {
    if (q && !t.description.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "telegram") return t.source === "telegram";
    if (filter !== "all" && t.type !== filter) return false;
    return true;
  });

  return (
    <div className="space-y-5 max-w-7xl">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar..." className="pl-9" />
          </div>
          <Button variant="outline" size="icon"><Filter className="w-4 h-4" /></Button>
        </div>
        <Button className="gradient-primary text-primary-foreground shadow-glow"><Plus className="w-4 h-4 mr-1" /> Nova transação</Button>
      </div>

      <div className="flex gap-2 flex-wrap">
        {[
          { k: "all", label: "Todas" },
          { k: "income", label: "Receitas" },
          { k: "expense", label: "Despesas" },
          { k: "telegram", label: "Via Telegram", icon: Send },
        ].map(f => (
          <button key={f.k} onClick={() => setFilter(f.k as any)}
            className={`px-4 py-1.5 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 ${
              filter === f.k ? "bg-primary text-primary-foreground shadow-glow" : "bg-secondary text-muted-foreground hover:text-foreground"
            }`}>
            {f.icon && <f.icon className="w-3.5 h-3.5" />}
            {f.label}
          </button>
        ))}
      </div>

      <Card className="shadow-soft border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-secondary/50 text-xs text-muted-foreground uppercase">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Descrição</th>
                <th className="text-left px-3 py-3 font-medium">Categoria</th>
                <th className="text-left px-3 py-3 font-medium">Conta</th>
                <th className="text-left px-3 py-3 font-medium">Data</th>
                <th className="text-right px-3 py-3 font-medium">Valor</th>
                <th className="px-3 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(t => {
                const cat = getCategory(t.categoryId);
                const acc = getAccount(t.accountId);
                return (
                  <tr key={t.id} className="border-t border-border hover:bg-secondary/40">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${cat?.color}20` }}>
                          <span>{cat?.icon}</span>
                        </div>
                        <div>
                          <p className="font-medium">{t.description}</p>
                          {t.source === "telegram" && <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-telegram text-telegram mt-0.5"><Send className="w-2.5 h-2.5 mr-0.5" />Telegram</Badge>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-muted-foreground">{cat?.name}</td>
                    <td className="px-3 py-3.5 text-muted-foreground">{acc?.name}</td>
                    <td className="px-3 py-3.5 text-muted-foreground">{formatDate(t.date)}</td>
                    <td className={`px-3 py-3.5 text-right font-semibold ${t.type === "income" ? "text-success" : ""}`}>
                      {t.type === "income" ? "+" : "-"}{formatCurrency(t.amount)}
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex items-center gap-1 justify-end">
                        <button className="p-1.5 hover:bg-secondary rounded"><Pencil className="w-3.5 h-3.5 text-muted-foreground" /></button>
                        <button className="p-1.5 hover:bg-destructive-soft rounded"><Trash2 className="w-3.5 h-3.5 text-destructive" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export default Transactions;
