import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Bell, User, Lock, Send, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { ensureProfile } from "@/lib/profile";

type NotificationSettings = {
  budget_alerts_enabled: boolean;
  bill_reminders_enabled: boolean;
  weekly_telegram_summary_enabled: boolean;
  email_notifications_enabled: boolean;
};

const defaultNotificationSettings: NotificationSettings = {
  budget_alerts_enabled: true,
  bill_reminders_enabled: true,
  weekly_telegram_summary_enabled: true,
  email_notifications_enabled: false,
};

const Settings = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [currency, setCurrency] = useState("BRL");
  const [timezone, setTimezone] = useState("America/Sao_Paulo");
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(defaultNotificationSettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingNotification, setSavingNotification] = useState<string | null>(null);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const profile = await ensureProfile();
        if (profile) {
          setName(profile.full_name || "");
          setEmail(profile.email || "");
          setCurrency(profile.currency || "BRL");
        }

        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError) throw userError;
        if (!userData.user) throw new Error("Usuário não autenticado.");

        const { data, error } = await supabase
          .from("notification_settings")
          .select("budget_alerts_enabled, bill_reminders_enabled, weekly_telegram_summary_enabled, email_notifications_enabled")
          .eq("user_id", userData.user.id)
          .maybeSingle();

        if (error) throw error;

        if (data) {
          setNotificationSettings(data as NotificationSettings);
        } else {
          const { data: created, error: insertError } = await supabase
            .from("notification_settings")
            .insert({ user_id: userData.user.id, ...defaultNotificationSettings })
            .select("budget_alerts_enabled, bill_reminders_enabled, weekly_telegram_summary_enabled, email_notifications_enabled")
            .single();

          if (insertError) throw insertError;
          setNotificationSettings(created as NotificationSettings);
        }
      } catch (error: any) {
        toast.error(error?.message || "Não foi possível carregar as configurações.");
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  const saveProfile = async () => {
    setSaving(true);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const { error } = await supabase.from("profiles").upsert({
        id: userData.user.id,
        full_name: name,
        email,
        currency,
        updated_at: new Date().toISOString(),
      });

      if (error) throw error;
      toast.success("Perfil salvo com sucesso!");
    } catch (error: any) {
      toast.error(error?.message || "Não foi possível salvar o perfil.");
    } finally {
      setSaving(false);
    }
  };

  const updateNotificationSetting = async (key: keyof NotificationSettings, value: boolean) => {
    const previous = notificationSettings;
    setNotificationSettings((current) => ({ ...current, [key]: value }));
    setSavingNotification(key);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const { error } = await supabase
        .from("notification_settings")
        .upsert({ user_id: userData.user.id, ...notificationSettings, [key]: value }, { onConflict: "user_id" });

      if (error) throw error;
      toast.success("Preferência de notificação salva.");
    } catch (error: any) {
      setNotificationSettings(previous);
      toast.error(error?.message || "Não foi possível salvar a preferência.");
    } finally {
      setSavingNotification(null);
    }
  };

  const notificationItems: Array<{ key: keyof NotificationSettings; title: string; desc: string }> = [
    { key: "budget_alerts_enabled", title: "Alertas de orçamento", desc: "Quando atingir 70%, 90% e 100%" },
    { key: "bill_reminders_enabled", title: "Lembretes de contas", desc: "Avisos antes do vencimento" },
    { key: "weekly_telegram_summary_enabled", title: "Resumo semanal via Telegram", desc: "Toda segunda às 9h" },
    { key: "email_notifications_enabled", title: "E-mail de confirmação", desc: "Receber por e-mail" },
  ];

  return (
    <div className="space-y-5 max-w-3xl">
      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-primary-soft text-primary flex items-center justify-center"><User className="w-5 h-5" /></div>
          <h2 className="font-display font-bold text-lg">Perfil</h2>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando perfil...</p>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <Label>Nome</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" />
              </div>
              <div>
                <Label>E-mail</Label>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5" />
              </div>
              <div>
                <Label>Moeda</Label>
                <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="BRL">BRL</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <div>
                <Label>Fuso horário</Label>
                <Input value={timezone} onChange={(e) => setTimezone(e.target.value)} className="mt-1.5" />
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <Button onClick={saveProfile} disabled={saving} className="gradient-primary text-primary-foreground shadow-glow">
                <Save className="w-4 h-4 mr-2" /> {saving ? "Salvando..." : "Salvar alterações"}
              </Button>
            </div>
          </>
        )}
      </Card>

      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-10 h-10 rounded-xl bg-warning-soft text-warning flex items-center justify-center"><Bell className="w-5 h-5" /></div>
          <div>
            <h2 className="font-display font-bold text-lg">Notificações</h2>
            <p className="text-xs text-muted-foreground">Preferências salvas no Supabase.</p>
          </div>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Carregando notificações...</p>
        ) : (
          <div className="space-y-4">
            {notificationItems.map((item) => (
              <div key={item.key} className="flex items-center justify-between gap-4 py-2">
                <div>
                  <p className="font-medium text-sm">{item.title}</p>
                  <p className="text-xs text-muted-foreground">{item.desc}</p>
                </div>
                <div className="flex items-center gap-2">
                  {savingNotification === item.key && <span className="text-[11px] text-muted-foreground">Salvando...</span>}
                  <Switch
                    checked={notificationSettings[item.key]}
                    disabled={Boolean(savingNotification)}
                    onCheckedChange={(checked) => updateNotificationSetting(item.key, checked)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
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
