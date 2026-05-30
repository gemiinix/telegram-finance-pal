import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, Send, Wallet, Tag, User } from "lucide-react";
import { toast } from "sonner";

const steps = [
  { icon: User, title: "Seus dados", desc: "Vamos personalizar sua experiência" },
  { icon: Wallet, title: "Moeda e saldo", desc: "Configure sua moeda padrão" },
  { icon: Tag, title: "Categorias", desc: "Escolha o que faz sentido pra você" },
  { icon: Send, title: "Conectar Telegram", desc: "O coração do Finzap" },
];

const defaultCats = ["Alimentação", "Transporte", "Moradia", "Saúde", "Lazer", "Mercado", "Salário", "Assinaturas"];

const Onboarding = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>(defaultCats);

  const next = () => {
    if (step === steps.length - 1) {
      toast.success("Tudo pronto! Bem-vindo ao Finzap.");
      navigate("/app");
    } else setStep(step + 1);
  };

  const Icon = steps[step].icon;

  return (
    <div className="min-h-screen gradient-hero flex items-center justify-center p-6">
      <div className="w-full max-w-2xl bg-card rounded-3xl shadow-elevated border border-border p-8 animate-fade-in">
        {/* Progress */}
        <div className="flex items-center gap-2 mb-8">
          {steps.map((_, i) => (
            <div key={i} className={`h-1.5 flex-1 rounded-full transition-all ${i <= step ? "bg-primary" : "bg-secondary"}`} />
          ))}
        </div>

        <div className="flex items-center gap-3 mb-2">
          <div className="w-11 h-11 rounded-xl bg-primary-soft text-primary flex items-center justify-center">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold">{steps[step].title}</h2>
            <p className="text-sm text-muted-foreground">{steps[step].desc}</p>
          </div>
        </div>

        <div className="mt-8 min-h-[280px]">
          {step === 0 && (
            <div className="space-y-4">
              <div><Label>Como prefere ser chamado?</Label><Input placeholder="João" className="mt-1.5" /></div>
              <div><Label>Telegram @username (opcional)</Label><Input placeholder="@joaosilva" className="mt-1.5" /></div>
            </div>
          )}
          {step === 1 && (
            <div className="space-y-4">
              <div><Label>Moeda padrão</Label>
                <select className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  <option>BRL — Real Brasileiro</option>
                  <option>USD — Dólar</option>
                  <option>EUR — Euro</option>
                </select>
              </div>
              <div><Label>Saldo inicial (opcional)</Label><Input type="number" placeholder="0,00" className="mt-1.5" /></div>
            </div>
          )}
          {step === 2 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {defaultCats.map(cat => {
                const active = selected.includes(cat);
                return (
                  <button key={cat} onClick={() => setSelected(s => active ? s.filter(c => c !== cat) : [...s, cat])}
                    className={`p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                      active ? "border-primary bg-primary-soft text-primary" : "border-border hover:border-primary/40"
                    }`}>
                    {active && <Check className="w-3 h-3 inline mr-1" />}
                    {cat}
                  </button>
                );
              })}
            </div>
          )}
          {step === 3 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-telegram-soft border border-telegram/20">
                <p className="text-sm text-telegram font-medium mb-2 flex items-center gap-2"><Send className="w-4 h-4" /> Como conectar</p>
                <ol className="text-sm text-foreground/80 space-y-1 ml-5 list-decimal">
                  <li>Abra o Telegram e busque @BotFather</li>
                  <li>Envie <code className="bg-card px-1 rounded">/newbot</code> e siga as instruções</li>
                  <li>Cole o token abaixo</li>
                </ol>
              </div>
              <div><Label>Token do bot</Label><Input placeholder="123456:ABC-DEF..." className="mt-1.5 font-mono text-xs" /></div>
              <div><Label>Username do bot</Label><Input placeholder="@meufinzap_bot" className="mt-1.5" /></div>
              <p className="text-xs text-muted-foreground">Você pode pular agora e configurar depois em Configurações.</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between mt-8 pt-6 border-t border-border">
          <button onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0}
            className="text-sm text-muted-foreground hover:text-foreground disabled:opacity-40">Voltar</button>
          <Button onClick={next} className="gradient-primary text-primary-foreground shadow-glow">
            {step === steps.length - 1 ? "Concluir" : "Continuar"}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Onboarding;
