import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Bell, User, Lock, Send } from "lucide-react";

const Settings = () => {
  return (
    <div className="space-y-5 max-w-3xl">
      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center"><User className="w-5 h-5" /></div>
          <h2 className="font-display font-bold text-lg">Perfil</h2>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><Label>Nome</Label><Input defaultValue="João Silva" className="mt-1.5" /></div>
          <div><Label>E-mail</Label><Input defaultValue="joao@email.com" className="mt-1.5" /></div>
          <div><Label>Moeda</Label>
            <select className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option>BRL</option><option>USD</option><option>EUR</option>
            </select>
          </div>
          <div><Label>Fuso horário</Label><Input defaultValue="America/Sao_Paulo" className="mt-1.5" /></div>
        </div>
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-warning-soft text-warning flex items-center justify-center"><Bell className="w-5 h-5" /></div>
          <h2 className="font-display font-bold text-lg">Notificações</h2>
        </div>
        <div className="space-y-4">
          {[
            { title: "Alertas de orçamento", desc: "Quando atingir 70%, 90% e 100%" },
            { title: "Lembretes de contas", desc: "Avisos antes do vencimento" },
            { title: "Resumo semanal via Telegram", desc: "Toda segunda às 9h" },
            { title: "E-mail de confirmação", desc: "Receber por e-mail" },
          ].map((s, i) => (
            <div key={i} className="flex items-center justify-between py-2">
              <div>
                <p className="font-medium text-sm">{s.title}</p>
                <p className="text-xs text-muted-foreground">{s.desc}</p>
              </div>
              <Switch defaultChecked={i < 3} />
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-telegram-soft text-telegram flex items-center justify-center"><Send className="w-5 h-5" /></div>
          <h2 className="font-display font-bold text-lg">Telegram</h2>
        </div>
        <p className="text-sm text-muted-foreground">Configure seu bot na página <a href="/app/telegram" className="text-telegram font-medium hover:underline">Assistente Telegram</a>.</p>
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-destructive-soft text-destructive flex items-center justify-center"><Lock className="w-5 h-5" /></div>
          <h2 className="font-display font-bold text-lg">Segurança</h2>
        </div>
        <div className="space-y-3">
          <Button variant="outline">Alterar senha</Button>
          <Button variant="outline" className="ml-2">Exportar meus dados</Button>
          <Button variant="outline" className="ml-2 text-destructive border-destructive/40 hover:bg-destructive-soft">Excluir conta</Button>
        </div>
      </Card>
    </div>
  );
};

export default Settings;
