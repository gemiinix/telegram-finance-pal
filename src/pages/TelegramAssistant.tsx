import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Send, Copy, Sparkles, Zap, MessageCircle, RefreshCw, Link2, BellRing, CalendarClock, Bot } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

const examples = [
  "Gastei 35 reais no almoço",
  "Recebi 3500 de salário",
  "Paguei 120 de luz hoje",
  "Gastei 45 no mercado",
  "Comprei 80 de gasolina",
  "assinatura netflix 39 mensal",
];

const interpret = (text: string) => {
  const lower = text.toLowerCase();
  const amount = parseFloat((text.match(/\d+([.,]\d+)?/)?.[0] || "0").replace(",", "."));
  let intent = "unknown", category = "Outros", confidence = 0.5;

  // Recurring pattern: "assinatura {nome} {valor} {frequência}"
  const recurringMatch = lower.match(/^assinatura\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s*(semanal|quinzenal|mensal|anual)?\s*$/);
  if (recurringMatch) {
    const freqMap: Record<string, string> = { semanal: "weekly", quinzenal: "biweekly", mensal: "monthly", anual: "yearly" };
    return {
      intent: "recurring",
      category: "Assinaturas",
      amount: parseFloat(recurringMatch[2].replace(",", ".")),
      confidence: 0.95,
      recurringName: recurringMatch[1].trim(),
      recurringFrequency: freqMap[recurringMatch[3] || "mensal"] || "monthly",
    };
  }

  if (/recebi|salário|salario|freelance/.test(lower)) { intent = "income"; category = "Salário"; confidence = 0.93; }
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

type TelegramLink = {
  id: string;
  link_code: string;
  telegram_user_id: string | null;
  telegram_username: string | null;
  telegram_first_name: string | null;
  is_active: boolean;
  linked_at: string | null;
};

const getErrorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

const generateCode = () => {
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `FIN-${random}`;
};

const TelegramAssistant = () => {
  const [link, setLink] = useState<TelegramLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [testingNotification, setTestingNotification] = useState<string | null>(null);
  const [configuringWebhook, setConfiguringWebhook] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [testResult, setTestResult] = useState<ReturnType<typeof interpret> | null>(null);

  const connected = Boolean(link?.is_active && link?.telegram_user_id);
  const botUsername = import.meta.env.VITE_TELEGRAM_BOT_USERNAME || "seu_bot";
  const appUrl = window.location.origin;
  const webhookUrl = `${appUrl}/api/telegram/webhook`;
  const startCommand = link ? `/start ${link.link_code}` : "/start CODIGO";
  const telegramStartUrl = link ? `https://t.me/${botUsername.replace("@", "")}?start=${link.link_code}` : "";

  const connectedLabel = useMemo(() => {
    if (!connected) return "Não conectado";
    return link?.telegram_username ? `@${link.telegram_username}` : link?.telegram_first_name || "Conectado";
  }, [connected, link]);

  const loadLink = async () => {
    setLoading(true);
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("telegram_links")
      .select("id, link_code, telegram_user_id, telegram_username, telegram_first_name, is_active, linked_at")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) toast.error(error.message);
    setLink((data || null) as TelegramLink | null);
    setLoading(false);
  };

  useEffect(() => { loadLink(); }, []);

  const createLinkCode = async () => {
    setCreating(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente para gerar o código.");

      const { data, error } = await supabase
        .from("telegram_links")
        .insert({ user_id: userData.user.id, link_code: generateCode() })
        .select("id, link_code, telegram_user_id, telegram_username, telegram_first_name, is_active, linked_at")
        .single();

      if (error) throw error;
      setLink(data as TelegramLink);
      toast.success("Código gerado com sucesso!");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Não foi possível gerar o código."));
    } finally {
      setCreating(false);
    }
  };

  const regenerateCode = async () => {
    setCreating(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) throw new Error("Faça login novamente para gerar o código.");
      const newCode = generateCode();

      if (link) {
        const { data, error } = await supabase
          .from("telegram_links")
          .update({ link_code: newCode, telegram_user_id: null, telegram_username: null, telegram_first_name: null, is_active: false, linked_at: null })
          .eq("id", link.id)
          .eq("user_id", userData.user.id)
          .select("id, link_code, telegram_user_id, telegram_username, telegram_first_name, is_active, linked_at")
          .single();

        if (error) throw error;
        setLink(data as TelegramLink);
      } else {
        await createLinkCode();
      }
      toast.success("Novo código gerado.");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Não foi possível gerar novo código."));
    } finally {
      setCreating(false);
    }
  };

  const copy = async (text: string, label = "Copiado!") => {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  };

  const handleTest = () => {
    if (!testMsg.trim()) return;
    setTestResult(interpret(testMsg));
  };

  const configureWebhook = async () => {
    setConfiguringWebhook(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session?.access_token) throw new Error("Sua sessão expirou. Entre novamente.");

      const response = await fetch("/api/telegram/setup-webhook", {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error || "Não foi possível configurar o webhook.");
      }

      toast.success(`Webhook configurado para ${payload.bot_username ? `@${payload.bot_username}` : "seu bot"}!`);
      if (payload.last_error_message) {
        toast.warning(`Telegram reportou um erro anterior: ${payload.last_error_message}`);
      }
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Não foi possível configurar o webhook."));
    } finally {
      setConfiguringWebhook(false);
    }
  };

  const runNotificationTest = async (type: "reminders" | "weekly-summary") => {
    if (!connected) {
      toast.warning("Conecte o Telegram antes de testar as notificações.");
      return;
    }

    setTestingNotification(type);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session?.access_token) throw new Error("Sua sessão expirou. Entre novamente.");

      const response = await fetch("/api/notifications/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({ type }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok || payload?.ok === false) throw new Error(payload?.error || "Não foi possível executar o teste.");
      toast.success(type === "reminders" ? "Lembrete de teste enviado." : "Resumo semanal enviado para teste.");
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, "Não foi possível executar o teste."));
    } finally {
      setTestingNotification(null);
    }
  };

  return (
    <div className="space-y-5 max-w-full">
      <Card className="p-6 gradient-telegram text-telegram-foreground border-0 shadow-elevated overflow-hidden relative">
        <div className="absolute -right-8 -top-8 w-40 h-40 bg-white/10 rounded-full" />
        <div className="absolute -right-16 -bottom-16 w-56 h-56 bg-white/5 rounded-full" />
        <div className="relative grid gap-4 md:grid-cols-[auto_1fr_auto] md:items-center">
          <div className="w-14 h-14 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center"><Send className="w-7 h-7" /></div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h2 className="font-display text-2xl font-bold">Assistente Telegram</h2>
              <Badge className={`${connected ? "bg-success text-success-foreground" : "bg-warning text-warning-foreground"} border-0 gap-1`}><span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse-soft" /> {connectedLabel}</Badge>
            </div>
            <p className="text-sm opacity-90">Conecte seu bot para registrar transações por mensagem.</p>
          </div>
          <Button variant="secondary" onClick={loadLink} disabled={loading} className="w-full md:w-auto justify-center whitespace-nowrap self-start md:self-center"><RefreshCw className="w-4 h-4 mr-1.5" /> Atualizar status</Button>
        </div>
      </Card>

      <div className="grid lg:grid-cols-3 gap-5">
        <Card className="p-6 shadow-soft border-border lg:col-span-2 space-y-4">
          <div><h3 className="font-display font-bold text-lg">Vincular seu Telegram</h3><p className="text-xs text-muted-foreground">Gere um código, envie para o bot e o sistema fará o vínculo automaticamente.</p></div>
          {!link ? (
            <Button onClick={createLinkCode} disabled={creating} className="gradient-telegram text-telegram-foreground"><Link2 className="w-4 h-4 mr-1.5" /> {creating ? "Gerando..." : "Gerar código de vínculo"}</Button>
          ) : (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div><Label className="text-xs">Código de vínculo</Label><div className="flex gap-2 mt-1.5"><Input value={link.link_code} readOnly className="font-mono font-semibold" /><Button variant="outline" size="icon" onClick={() => copy(link.link_code)}><Copy className="w-4 h-4" /></Button></div></div>
                <div><Label className="text-xs">Comando para enviar ao bot</Label><div className="flex gap-2 mt-1.5"><Input value={startCommand} readOnly className="font-mono text-xs" /><Button variant="outline" size="icon" onClick={() => copy(startCommand)}><Copy className="w-4 h-4" /></Button></div></div>
              </div>
              <div className="flex flex-wrap gap-2">
                {telegramStartUrl && <Button variant="outline" onClick={() => window.open(telegramStartUrl, "_blank")}>Abrir bot no Telegram</Button>}
                <Button variant="outline" onClick={regenerateCode} disabled={creating}><RefreshCw className="w-4 h-4 mr-1.5" /> Gerar novo código</Button>
              </div>
            </div>
          )}
          <div><Label className="text-xs">URL do webhook</Label><div className="flex gap-2 mt-1.5"><Input value={webhookUrl} readOnly className="font-mono text-xs" /><Button variant="outline" size="icon" onClick={() => copy(webhookUrl, "Webhook copiado!")}><Copy className="w-4 h-4" /></Button></div><p className="text-xs text-muted-foreground mt-1">O endereço de produção do webhook.</p><Button className="w-full mt-3 gradient-telegram text-telegram-foreground" onClick={configureWebhook} disabled={configuringWebhook}><Zap className="w-4 h-4 mr-2" />{configuringWebhook ? "Configurando webhook..." : "Configurar webhook automaticamente"}</Button><p className="text-xs text-muted-foreground mt-2">O servidor utiliza os segredos já salvos no Vercel. Você não precisa copiar token ou segredo.</p></div>
          <div className="p-4 rounded-xl bg-telegram-soft border border-telegram/20 text-sm"><p className="font-semibold text-telegram mb-2 flex items-center gap-2"><MessageCircle className="w-4 h-4" /> Como ativar</p><ol className="space-y-1 ml-5 list-decimal text-foreground/80"><li>As variáveis do bot e os segredos ficam cadastrados no Vercel.</li><li>Toque em <strong>Configurar webhook automaticamente</strong>.</li><li>Abra o bot no Telegram e envie o comando de vínculo gerado pelo sistema.</li></ol></div>
        </Card>

        <Card className="p-6 shadow-soft border-border">
          <div className="flex items-center gap-2 mb-3"><Sparkles className="w-4 h-4 text-warning" /><h3 className="font-display font-bold">Simulador</h3></div>
          <p className="text-xs text-muted-foreground mb-3">Teste a interpretação das frases antes de usar no Telegram.</p>
          <div className="space-y-2"><Input value={testMsg} onChange={e => setTestMsg(e.target.value)} placeholder="Ex: Gastei 50 no Uber" onKeyDown={e => e.key === "Enter" && handleTest()} /><Button onClick={handleTest} className="w-full gradient-telegram text-telegram-foreground"><Zap className="w-3.5 h-3.5 mr-1.5" /> Interpretar</Button></div>
          {testResult && <div className="mt-4 p-3 rounded-xl bg-secondary text-sm space-y-1.5 animate-fade-in"><div className="flex justify-between"><span className="text-muted-foreground">Intenção</span><Badge variant="outline">{testResult.intent}</Badge></div>{testResult.amount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Valor</span><span className="font-semibold">{formatCurrency(testResult.amount)}</span></div>}<div className="flex justify-between"><span className="text-muted-foreground">Categoria</span><span className="font-medium">{testResult.category}</span></div><div className="flex justify-between"><span className="text-muted-foreground">Confiança</span><span className={`font-semibold ${testResult.confidence >= 0.8 ? "text-success" : "text-warning"}`}>{(testResult.confidence * 100).toFixed(0)}%</span></div></div>}
          <div className="mt-4 pt-4 border-t border-border"><p className="text-xs font-medium text-muted-foreground mb-2">Exemplos de comandos</p><div className="flex flex-wrap gap-1.5">{examples.map(e => <button key={e} onClick={() => setTestMsg(e)} className="text-xs px-2 py-1 rounded-full bg-secondary hover:bg-accent text-foreground/80">{e}</button>)}</div></div>
        </Card>
      </div>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center justify-between gap-4 mb-4"><div><h3 className="font-display font-bold text-lg">Testes de notificação</h3><p className="text-xs text-muted-foreground">Execute testes reais pelo Telegram sem abrir URLs manualmente.</p></div><Badge variant="outline">{connected ? "Telegram conectado" : "Conecte primeiro"}</Badge></div>
        <div className="grid sm:grid-cols-2 gap-3"><Button variant="outline" disabled={!connected || Boolean(testingNotification)} onClick={() => runNotificationTest("reminders")}><BellRing className="w-4 h-4 mr-2" /> {testingNotification === "reminders" ? "Testando..." : "Testar lembretes"}</Button><Button variant="outline" disabled={!connected || Boolean(testingNotification)} onClick={() => runNotificationTest("weekly-summary")}><CalendarClock className="w-4 h-4 mr-2" /> {testingNotification === "weekly-summary" ? "Enviando..." : "Enviar resumo agora"}</Button></div>
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-9 h-9 rounded-full bg-primary-soft flex items-center justify-center"><Bot className="w-4 h-4 text-primary" /></div>
          <div><h3 className="font-display font-bold text-lg">Comandos do bot</h3><p className="text-xs text-muted-foreground">Comandos disponíveis no Telegram.</p></div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-secondary/50"><p className="text-sm font-semibold font-mono">/start</p><p className="text-xs text-muted-foreground">Vincular conta ao Telegram</p></div>
          <div className="p-3 rounded-xl bg-secondary/50"><p className="text-sm font-semibold font-mono">/resumo</p><p className="text-xs text-muted-foreground">Resumo financeiro do mês atual</p></div>
          <div className="p-3 rounded-xl bg-secondary/50"><p className="text-sm font-semibold font-mono">/pergunta [texto]</p><p className="text-xs text-muted-foreground">Faça uma pergunta sobre suas finanças</p></div>
          <div className="p-3 rounded-xl bg-secondary/50"><p className="text-sm font-semibold font-mono">/insights</p><p className="text-xs text-muted-foreground">Receba insights e resumo financeiro do período</p></div>
          <div className="p-3 rounded-xl bg-secondary/50"><p className="text-sm font-semibold font-mono">texto livre</p><p className="text-xs text-muted-foreground">Registrar transação por mensagem</p></div>
        </div>
      </Card>

      <Card className="p-6 shadow-soft border-border"><div className="flex items-center justify-between mb-4"><div><h3 className="font-display font-bold text-lg">Próximo teste</h3><p className="text-xs text-muted-foreground">Depois de configurar o webhook, envie uma mensagem real ao bot.</p></div><Badge variant="outline">Telegram real</Badge></div><div className="p-6 rounded-2xl bg-secondary/40 text-sm text-muted-foreground">Exemplo: <code className="bg-card px-2 py-1 rounded text-xs">gastei 45 no mercado</code>. Se estiver vinculado, a transação aparecerá em Transações com origem Telegram.</div></Card>
    </div>
  );
};

export default TelegramAssistant;
