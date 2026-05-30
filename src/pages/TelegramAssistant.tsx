import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Send, AlertCircle, Eye, EyeOff, Copy, Sparkles, Zap, MessageCircle } from "lucide-react";
import { telegramMessages, formatDate, formatCurrency } from "@/lib/mock-data";
import { toast } from "sonner";

const examples = [
  "Gastei 35 reais no almoço",
  "Recebi 3500 de salário",
  "Paguei 120 de luz hoje",
  "Quanto gastei com alimentação?",
  "Me mostra meu saldo",
  "Criar meta viagem 5000 até dezembro",
  "Definir orçamento de 800 para mercado",
  "Apagar último lançamento",
];

const interpret = (text: string) => {
  const lower = text.toLowerCase();
  const amount = parseFloat((text.match(/\d+([.,]\d+)?/)?.[0] || "0").replace(",", "."));
  let intent = "unknown", category = "Outros", confidence = 0.5;

  if (/saldo|quanto tenho/.test(lower)) { intent = "query_balance"; confidence = 0.95; }
  else if (/quanto gastei|relatório/.test(lower)) { intent = "query"; confidence = 0.9; }
  else if (/meta/.test(lower)) { intent = "goal"; confidence = 0.88; }
  else if (/orçamento|orcamento/.test(lower)) { intent = "budget"; confidence = 0.88; }
  else if (/apagar|deletar|remover/.test(lower)) { intent = "delete"; confidence = 0.85; }
  else if (/recebi|salário|salario|freelance/.test(lower)) { intent = "income"; category = "Salário"; confidence = 0.93; }
  else if (/transferi/.test(lower)) { intent = "transfer"; confidence = 0.85; }
  else if (/gastei|paguei|comprei/.test(lower)) {
    intent = "expense"; confidence = 0.92;
    if (/almoço|janta|comida|restaurante|lanche/.test(lower)) category = "Alimentação";
    else if (/uber|gasolina|transporte|ônibus/.test(lower)) category = "Transporte";
    else if (/mercado|supermercado/.test(lower)) category = "Mercado";
    else if (/luz|água|aluguel|internet/.test(lower)) category = "Moradia";
    else if (/farmácia|remédio|consulta/.test(lower)) category = "Saúde";
  }

  return { intent, category, amount, confidence };
};

const TelegramAssistant = () => {
  const [showToken, setShowToken] = useState(false);
  const [token, setToken] = useState("");
  const [botUsername, setBotUsername] = useState("");
  const [chatId, setChatId] = useState("");
  const [testMsg, setTestMsg] = useState("");
  const [testResult, setTestResult] = useState<any>(null);
  const connected = Boolean(token && botUsername && chatId);

  const handleTest = () => {
    if (!testMsg.trim()) return;
    const r = interpret(testMsg);
    setTestResult(r);
  };

  const webhookUrl = "Configure o webhook no Supabase para ativar o bot";

  return (
    <div className="space-y-5 max-w-7xl">
      <Card className="p-6 gradient-telegram text-telegram-foreground border-0 shadow-elevated overflow-hidden relative">
        <div className="absolute -right-8 -top-8 w-40 h-40 bg-white/10 rounded-full" />
        <div className="absolute -right-16 -bottom-16 w-56 h-56 bg-white/5 rounded-full" />
        <div className="relative flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center">
            <Send className="w-7 h-7" />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <h2 className="font-display text-2xl font-bold">Assistente Telegram</h2>
              <Badge className={`${connected ? "bg-success text-success-foreground" : "bg-warning text-warning-foreground"} border-0 gap-1`}>
                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse-soft" /> {connected ? "Conectado" : "Não conectado"}
              </Badge>
            </div>
            <p className="text-sm opacity-90">Configure seu bot para registrar transações por mensagem.</p>
          </div>
          <Button variant="secondary" onClick={() => toast.info("A conexão real será testada após configurar o backend do Telegram no Supabase.") }>
            <Zap className="w-4 h-4 mr-1.5" /> Testar conexão
          </Button>
        </div>
      </Card>

      <div className="grid lg:grid-cols-3 gap-5">
        <Card className="p-6 shadow-soft border-border lg:col-span-2 space-y-4">
          <div>
            <h3 className="font-display font-bold text-lg">Configuração do bot</h3>
            <p className="text-xs text-muted-foreground">Preencha com os dados reais do seu bot Telegram</p>
          </div>

          <div>
            <Label className="text-xs">Token do bot</Label>
            <div className="flex gap-2 mt-1.5">
              <div className="relative flex-1">
                <Input
                  type={showToken ? "text" : "password"}
                  value={token}
                  onChange={e => setToken(e.target.value)}
                  placeholder="Cole aqui o token gerado pelo BotFather"
                  className="font-mono text-xs pr-10"
                />
                <button onClick={() => setShowToken(!showToken)} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Username do bot</Label>
              <Input value={botUsername} onChange={e => setBotUsername(e.target.value)} placeholder="@seu_bot" className="mt-1.5" />
            </div>
            <div>
              <Label className="text-xs">Chat ID vinculado</Label>
              <Input value={chatId} onChange={e => setChatId(e.target.value)} placeholder="Será preenchido após vincular" className="mt-1.5 font-mono" />
            </div>
          </div>

          <div>
            <Label className="text-xs">URL do webhook</Label>
            <div className="flex gap-2 mt-1.5">
              <Input value={webhookUrl} readOnly className="font-mono text-xs" />
              <Button variant="outline" size="icon" onClick={() => { navigator.clipboard.writeText(webhookUrl); toast.success("Copiado!"); }}>
                <Copy className="w-4 h-4" />
              </Button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-telegram-soft border border-telegram/20 text-sm">
            <p className="font-semibold text-telegram mb-2 flex items-center gap-2"><MessageCircle className="w-4 h-4" /> Como criar seu bot</p>
            <ol className="space-y-1 ml-5 list-decimal text-foreground/80">
              <li>Abra o Telegram e procure por <strong>@BotFather</strong></li>
              <li>Envie <code className="bg-card px-1.5 py-0.5 rounded text-xs">/newbot</code> e escolha um nome</li>
              <li>Copie o token gerado e cole acima</li>
              <li>Inicie uma conversa com seu bot e envie <code className="bg-card px-1.5 py-0.5 rounded text-xs">/start</code></li>
            </ol>
          </div>
        </Card>

        <Card className="p-6 shadow-soft border-border">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-warning" />
            <h3 className="font-display font-bold">Simulador</h3>
          </div>
          <p className="text-xs text-muted-foreground mb-3">Teste comandos sem precisar do Telegram</p>
          <div className="space-y-2">
            <Input value={testMsg} onChange={e => setTestMsg(e.target.value)} placeholder="Ex: Gastei 50 no Uber" onKeyDown={e => e.key === "Enter" && handleTest()} />
            <Button onClick={handleTest} className="w-full gradient-telegram text-telegram-foreground"><Send className="w-3.5 h-3.5 mr-1.5" /> Interpretar</Button>
          </div>
          {testResult && (
            <div className="mt-4 p-3 rounded-xl bg-secondary text-sm space-y-1.5 animate-fade-in">
              <div className="flex justify-between"><span className="text-muted-foreground">Intenção</span><Badge variant="outline">{testResult.intent}</Badge></div>
              {testResult.amount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Valor</span><span className="font-semibold">{formatCurrency(testResult.amount)}</span></div>}
              <div className="flex justify-between"><span className="text-muted-foreground">Categoria</span><span className="font-medium">{testResult.category}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Confiança</span>
                <span className={`font-semibold ${testResult.confidence >= 0.8 ? "text-success" : "text-warning"}`}>{(testResult.confidence * 100).toFixed(0)}%</span>
              </div>
            </div>
          )}
          <div className="mt-4 pt-4 border-t border-border">
            <p className="text-xs font-medium text-muted-foreground mb-2">Exemplos de comandos</p>
            <div className="flex flex-wrap gap-1.5">
              {examples.slice(0, 5).map(e => (
                <button key={e} onClick={() => { setTestMsg(e); }} className="text-xs px-2 py-1 rounded-md bg-secondary hover:bg-accent text-foreground/80">{e}</button>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-display font-bold text-lg">Histórico de mensagens</h3>
            <p className="text-xs text-muted-foreground">Conversas processadas pelo assistente</p>
          </div>
          <Badge variant="outline">{telegramMessages.length} mensagens</Badge>
        </div>
        {telegramMessages.length > 0 ? (
          <div className="bg-secondary/40 rounded-2xl p-4 max-h-[500px] overflow-y-auto space-y-3">
            {telegramMessages.map(m => (
              <div key={m.id} className={`flex ${m.direction === "in" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[75%] ${m.direction === "in" ? "bg-primary text-primary-foreground" : "bg-card border border-border"} rounded-2xl px-4 py-2.5 shadow-soft`}>
                  <p className="text-sm">{m.text}</p>
                  <div className={`flex items-center gap-2 mt-1.5 text-[10px] ${m.direction === "in" ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                    <span>{formatDate(m.createdAt)}</span>
                    {m.intent && <span>· {m.intent}</span>}
                    {m.confidence && <span>· {(m.confidence * 100).toFixed(0)}%</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6 rounded-2xl bg-secondary/40 text-center text-sm text-muted-foreground">
            Nenhuma mensagem processada ainda. Quando o bot estiver conectado, o histórico aparecerá aqui.
          </div>
        )}
      </Card>
    </div>
  );
};

export default TelegramAssistant;
