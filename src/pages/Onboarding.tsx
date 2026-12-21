import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, Send, Wallet, Tag, User } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { categories as defaultCategoryData } from "@/lib/mock-data";

const steps = [
  { icon: User, title: "Seus dados", desc: "Vamos personalizar sua experiência" },
  { icon: Wallet, title: "Moeda e saldo", desc: "Configure sua moeda padrão" },
  { icon: Tag, title: "Categorias", desc: "Escolha o que faz sentido pra você" },
  { icon: Send, title: "Conectar Telegram", desc: "Configure agora ou deixe para depois" },
];

const defaultCats = ["Alimentação", "Transporte", "Moradia", "Saúde", "Lazer", "Mercado", "Salário", "Assinaturas"];

const Onboarding = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>(defaultCats);
  const [name, setName] = useState("");
  const [telegramUsername, setTelegramUsername] = useState("");
  const [currency, setCurrency] = useState("BRL");
  const [initialBalance, setInitialBalance] = useState("");
  const [botUsername, setBotUsername] = useState("");
  const [botToken, setBotToken] = useState("");
  const [telegramAlreadyLinked, setTelegramAlreadyLinked] = useState(false);
  const [loadingExistingData, setLoadingExistingData] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const loadExistingData = async () => {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getUser();
        if (sessionError) throw sessionError;

        const user = sessionData.user;
        if (!user) {
          navigate("/login", { replace: true });
          return;
        }

        const [{ data: profile, error: profileError }, { data: telegramLink, error: telegramError }] = await Promise.all([
          supabase.from("profiles").select("full_name, currency").eq("id", user.id).maybeSingle(),
          supabase
            .from("telegram_links")
            .select("id")
            .eq("user_id", user.id)
            .eq("is_active", true)
            .not("telegram_user_id", "is", null)
            .limit(1)
            .maybeSingle(),
        ]);

        if (profileError) throw profileError;
        if (telegramError) throw telegramError;

        setName(profile?.full_name || user.user_metadata?.full_name || "");
        setCurrency(profile?.currency || "BRL");
        setTelegramAlreadyLinked(Boolean(telegramLink));
      } catch (error: any) {
        toast.error(error?.message || "Não foi possível carregar seus dados.");
      } finally {
        setLoadingExistingData(false);
      }
    };

    loadExistingData();
  }, [navigate]);

  const saveOnboarding = async () => {
    setSaving(true);

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getUser();
      if (sessionError) throw sessionError;

      const user = sessionData.user;
      if (!user) {
        toast.error("Sessão não encontrada. Faça login novamente.");
        navigate("/login");
        return;
      }

      const fullName = name.trim() || user.user_metadata?.full_name || user.email?.split("@")[0] || "Usuário";

      const { error: profileError } = await supabase.from("profiles").upsert({
        id: user.id,
        full_name: fullName,
        email: user.email,
        currency,
        updated_at: new Date().toISOString(),
      });

      if (profileError) throw profileError;

      const selectedCategories = defaultCategoryData
        .filter((category) => selected.includes(category.name))
        .map((category) => ({
          user_id: user.id,
          name: category.name,
          type: category.type,
          color: category.color,
          icon: category.icon,
          is_default: true,
        }));

      if (selectedCategories.length > 0) {
        const { error: categoriesError } = await supabase.from("categories").insert(selectedCategories);
        if (categoriesError && categoriesError.code !== "23505") throw categoriesError;
      }

      const parsedInitialBalance = Number(initialBalance.replace(",", "."));
      if (!Number.isNaN(parsedInitialBalance) && parsedInitialBalance !== 0) {
        const { error: accountError } = await supabase.from("accounts").insert({
          user_id: user.id,
          name: "Conta inicial",
          type: "bank",
          initial_balance: parsedInitialBalance,
          current_balance: parsedInitialBalance,
          color: "#3b82f6",
          icon: "wallet",
        });

        if (accountError) throw accountError;
      }

      if (botUsername.trim() || telegramUsername.trim()) {
        const { error: telegramError } = await supabase.from("telegram_integrations").insert({
          user_id: user.id,
          bot_username: botUsername.trim() || null,
          status: botUsername.trim() ? "pending" : "disconnected",
        });

        if (telegramError) throw telegramError;
      }

      if (botToken.trim()) {
        toast.info("Por segurança, o token do bot não será salvo no navegador. Vamos configurar o token no backend do Supabase na etapa do Telegram.");
      }

      const { error: completionError } = await supabase
        .from("profiles")
        .update({ onboarding_completed: true, updated_at: new Date().toISOString() })
        .eq("id", user.id);

      if (completionError) throw completionError;

      toast.success("Configuração inicial salva com sucesso!");
      navigate("/app");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível salvar suas informações.");
    } finally {
      setSaving(false);
    }
  };

  const next = () => {
    if (step === steps.length - 1) {
      saveOnboarding();
    } else {
      setStep(step + 1);
    }
  };

  const Icon = steps[step].icon;

  return (
    <div className="min-h-screen gradient-hero flex items-center justify-center p-6">
      <div className="w-full max-w-2xl bg-card rounded-3xl shadow-elevated border border-border p-8 animate-fade-in">
        {loadingExistingData && (
          <p className="text-sm text-muted-foreground mb-4">Carregando seus dados preservados...</p>
        )}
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
              <div>
                <Label>Como prefere ser chamado?</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" className="mt-1.5" />
              </div>
              <div>
                <Label>Telegram @username (opcional)</Label>
                <Input value={telegramUsername} onChange={(e) => setTelegramUsername(e.target.value)} placeholder="@seuusuario" className="mt-1.5" />
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <Label>Moeda padrão</Label>
                <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="BRL">BRL — Real Brasileiro</option>
                  <option value="USD">USD — Dólar</option>
                  <option value="EUR">EUR — Euro</option>
                </select>
              </div>
              <div>
                <Label>Saldo inicial (opcional)</Label>
                <Input value={initialBalance} onChange={(e) => setInitialBalance(e.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1.5" />
              </div>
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
              {telegramAlreadyLinked ? (
                <div className="p-4 rounded-xl bg-telegram-soft border border-telegram/20">
                  <p className="text-sm text-telegram font-semibold flex items-center gap-2">
                    <Check className="w-4 h-4" /> Telegram já conectado
                  </p>
                  <p className="text-sm text-foreground/80 mt-2">
                    Seu vínculo atual com o Telegram foi preservado e continuará funcionando. Não é necessário conectar novamente.
                  </p>
                </div>
              ) : (
              <>
              <div className="p-4 rounded-xl bg-telegram-soft border border-telegram/20">
                <p className="text-sm text-telegram font-medium mb-2 flex items-center gap-2"><Send className="w-4 h-4" /> Como conectar</p>
                <ol className="text-sm text-foreground/80 space-y-1 ml-5 list-decimal">
                  <li>Abra o Telegram e busque @BotFather</li>
                  <li>Envie <code className="bg-card px-1 rounded">/newbot</code> e siga as instruções</li>
                  <li>Informe o username do bot agora ou configure depois</li>
                </ol>
              </div>
              <div>
                <Label>Token do bot</Label>
                <Input value={botToken} onChange={(e) => setBotToken(e.target.value)} placeholder="Será configurado no backend do Supabase depois" className="mt-1.5 font-mono text-xs" />
              </div>
              <div>
                <Label>Username do bot</Label>
                <Input value={botUsername} onChange={(e) => setBotUsername(e.target.value)} placeholder="@seubot" className="mt-1.5" />
              </div>
              <p className="text-xs text-muted-foreground">Você pode deixar em branco agora e configurar depois em Assistente Telegram.</p>
              </>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between mt-8 pt-6 border-t border-border">
          <button onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || saving}
            className="text-sm text-muted-foreground hover:text-foreground disabled:opacity-40">Voltar</button>
          <Button onClick={next} disabled={saving || loadingExistingData} className="gradient-primary text-primary-foreground shadow-glow">
            {saving ? "Salvando..." : step === steps.length - 1 ? "Concluir" : "Continuar"}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Onboarding;
