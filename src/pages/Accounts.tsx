import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Wallet, Landmark, CreditCard, Banknote, TrendingUp, X, Pencil, Trash2 } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { supabase } from "@/lib/supabase";
import { BankLogo, detectBankLogo } from "@/lib/bank-logos";
import { toast } from "sonner";

type AccountType = "bank" | "wallet" | "credit" | "pix" | "investment" | "cash";

type AccountRow = {
  id: string;
  name: string;
  type: AccountType;
  initial_balance: number | null;
  current_balance: number | null;
  color: string | null;
  icon: string | null;
};

const iconMap = {
  bank: Landmark,
  wallet: Wallet,
  credit: CreditCard,
  pix: Banknote,
  investment: TrendingUp,
  cash: Banknote,
};

const accountTypes = [
  { value: "bank", label: "Banco" },
  { value: "wallet", label: "Carteira" },
  { value: "credit", label: "Cartão de crédito" },
  { value: "pix", label: "Pix" },
  { value: "investment", label: "Investimentos" },
  { value: "cash", label: "Dinheiro" },
] as const;

const defaultColorByType: Record<AccountType, string> = {
  bank: "#3b82f6",
  wallet: "#22c55e",
  credit: "#8b5cf6",
  pix: "#06b6d4",
  investment: "#0ea5e9",
  cash: "#64748b",
};

const getStorageLogoUrl = (bank: BankLogo | null) => {
  if (!bank) return "";
  const { data } = supabase.storage.from("bank-logos").getPublicUrl(bank.fileName);
  return data.publicUrl;
};

const getInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

const hexToRgb = (hex: string) => {
  const clean = hex.replace("#", "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value)) return { r: 59, g: 130, b: 246 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
};

const rgbToHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;

const rgba = (hex: string, alpha: number) => {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const rgbToHsl = (hex: string) => {
  const { r, g, b } = hexToRgb(hex);
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case red:
        h = (green - blue) / d + (green < blue ? 6 : 0);
        break;
      case green:
        h = (blue - red) / d + 2;
        break;
      default:
        h = (red - green) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
};

const colorTone = (hex: string, lightness: number, alpha = 1) => {
  const { h, s } = rgbToHsl(hex);
  const safeSaturation = Math.max(32, Math.min(88, s));
  return `hsl(${h} ${safeSaturation}% ${lightness}% / ${alpha})`;
};

const useDominantLogoColor = (logoUrl: string, fallbackColor: string) => {
  const [color, setColor] = useState(fallbackColor);

  useEffect(() => {
    if (!logoUrl) {
      setColor(fallbackColor);
      return;
    }

    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = `${logoUrl}${logoUrl.includes("?") ? "&" : "?"}v=dominant`;

    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const size = 48;
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) return;

        context.drawImage(image, 0, 0, size, size);
        const pixels = context.getImageData(0, 0, size, size).data;
        const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();

        for (let i = 0; i < pixels.length; i += 16) {
          const r = pixels[i];
          const g = pixels[i + 1];
          const b = pixels[i + 2];
          const a = pixels[i + 3];

          if (a < 80) continue;
          if (r > 238 && g > 238 && b > 238) continue;
          if (r < 18 && g < 18 && b < 18) continue;

          const key = `${Math.round(r / 24) * 24},${Math.round(g / 24) * 24},${Math.round(b / 24) * 24}`;
          const current = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0 };
          current.r += r;
          current.g += g;
          current.b += b;
          current.count += 1;
          buckets.set(key, current);
        }

        const dominant = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
        if (!dominant || cancelled) return;

        setColor(
          rgbToHex(
            Math.round(dominant.r / dominant.count),
            Math.round(dominant.g / dominant.count),
            Math.round(dominant.b / dominant.count)
          )
        );
      } catch {
        if (!cancelled) setColor(fallbackColor);
      }
    };

    image.onerror = () => {
      if (!cancelled) setColor(fallbackColor);
    };

    return () => {
      cancelled = true;
    };
  }, [logoUrl, fallbackColor]);

  return color;
};

const AccountLogo = ({ account, logoUrl, color }: { account: AccountRow; logoUrl: string; color: string }) => {
  const detected = detectBankLogo(account.name);
  const [failed, setFailed] = useState(false);

  if (logoUrl && !failed) {
    return (
      <div className="w-12 h-12 rounded-xl border border-white/45 overflow-hidden shadow-soft flex-shrink-0" style={{ backgroundColor: colorTone(color, 88) }}>
        <img
          src={logoUrl}
          alt={`Logo ${detected?.label || account.name}`}
          className="w-full h-full object-cover rounded-xl"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  if (detected) {
    return (
      <div className="w-12 h-12 rounded-xl flex items-center justify-center font-bold text-sm flex-shrink-0" style={{ backgroundColor: colorTone(color, 86), color: colorTone(color, 28) }}>
        {getInitials(detected.label)}
      </div>
    );
  }

  const Icon = iconMap[account.type] || Wallet;
  return (
    <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: colorTone(color, 86) }}>
      <Icon className="w-5 h-5" style={{ color: colorTone(color, 28) }} />
    </div>
  );
};

const AccountCard = ({ account, onEdit, onDelete }: { account: AccountRow; onEdit: (account: AccountRow) => void; onDelete: (account: AccountRow) => void }) => {
  const detected = detectBankLogo(account.name);
  const logoUrl = getStorageLogoUrl(detected);
  const fallbackColor = account.color || detected?.color || defaultColorByType[account.type] || "#3b82f6";
  const dominantColor = useDominantLogoColor(logoUrl, fallbackColor);
  const balance = Number(account.current_balance || 0);

  const cardBackground = `linear-gradient(135deg, ${colorTone(dominantColor, 92)} 0%, ${colorTone(dominantColor, 84)} 48%, ${colorTone(dominantColor, 74)} 100%)`;

  return (
    <Card
      className="p-5 shadow-soft hover:shadow-card transition-all overflow-hidden"
      style={{ background: cardBackground, borderColor: rgba(dominantColor, 0.24) }}
    >
      <div className="flex items-start justify-between mb-4">
        <AccountLogo account={account} logoUrl={logoUrl} color={dominantColor} />
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground uppercase backdrop-blur-sm rounded-full px-2 py-1" style={{ backgroundColor: colorTone(dominantColor, 96, 0.65) }}>
            {accountTypes.find((item) => item.value === account.type)?.label || account.type}
          </span>
          <button type="button" onClick={() => onEdit(account)} className="p-2 rounded-lg" style={{ backgroundColor: colorTone(dominantColor, 96, 0.45) }} title="Editar conta">
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          <button type="button" onClick={() => onDelete(account)} className="p-2 rounded-lg" style={{ backgroundColor: colorTone(dominantColor, 96, 0.45) }} title="Excluir conta">
            <Trash2 className="w-3.5 h-3.5 text-destructive" />
          </button>
        </div>
      </div>
      <p className="font-semibold">{detected?.label || account.name}</p>
      {detected && account.name !== detected.label && <p className="text-xs text-muted-foreground mt-0.5">{account.name}</p>}
      <p className={`font-display text-2xl font-bold mt-1 ${balance < 0 ? "text-destructive" : ""}`}>{formatCurrency(balance)}</p>
      <div className="mt-3 h-1 rounded-full" style={{ backgroundColor: colorTone(dominantColor, 94) }}>
        <div className="h-1 rounded-full w-1/2" style={{ backgroundColor: dominantColor }} />
      </div>
    </Card>
  );
};

const Accounts = () => {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("bank");
  const [initialBalance, setInitialBalance] = useState("");
  const [currentBalance, setCurrentBalance] = useState("");
  const [message, setMessage] = useState("");

  const detectedBank = useMemo(() => detectBankLogo(name), [name]);
  const detectedPreviewUrl = getStorageLogoUrl(detectedBank);
  const total = accounts.reduce((sum, account) => sum + Number(account.current_balance || 0), 0);
  const shouldShowForm = showForm || (!loading && accounts.length === 0) || Boolean(editingId);

  const loadAccounts = async () => {
    setLoading(true);
    setMessage("");

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const { data, error } = await supabase
        .from("accounts")
        .select("id, name, type, initial_balance, current_balance, color, icon")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: true });

      if (error) throw error;
      setAccounts((data || []) as AccountRow[]);
    } catch (error: any) {
      const text = error?.message || "Não foi possível carregar suas contas.";
      setMessage(text);
      toast.error(text);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const resetForm = () => {
    setName("");
    setType("bank");
    setInitialBalance("");
    setCurrentBalance("");
    setEditingId(null);
    setShowForm(false);
    setMessage("");
  };

  const startCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const startEdit = (account: AccountRow) => {
    setEditingId(account.id);
    setName(account.name);
    setType(account.type);
    setInitialBalance(String(account.initial_balance ?? 0).replace(".", ","));
    setCurrentBalance(String(account.current_balance ?? 0).replace(".", ","));
    setShowForm(true);
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const saveAccount = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setMessage("");

    const cleanName = name.trim();
    if (!cleanName) {
      setMessage("Informe o nome da conta.");
      return;
    }

    setSaving(true);

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const parsedInitialBalance = Number(initialBalance.replace(",", ".") || 0);
      const parsedCurrentBalance = editingId
        ? Number(currentBalance.replace(",", ".") || 0)
        : parsedInitialBalance;

      if (Number.isNaN(parsedInitialBalance) || Number.isNaN(parsedCurrentBalance)) {
        throw new Error("Informe um saldo válido.");
      }

      const bank = detectBankLogo(cleanName);
      const payload = {
        name: cleanName,
        type,
        initial_balance: parsedInitialBalance,
        current_balance: parsedCurrentBalance,
        color: bank?.color || defaultColorByType[type],
        icon: bank?.fileName || type,
      };

      if (editingId) {
        const { error } = await supabase
          .from("accounts")
          .update(payload)
          .eq("id", editingId)
          .eq("user_id", userData.user.id);

        if (error) throw error;
        toast.success("Conta atualizada com sucesso!");
      } else {
        const { error } = await supabase.from("accounts").insert({
          user_id: userData.user.id,
          ...payload,
        });

        if (error) throw error;
        toast.success("Conta criada com sucesso!");
      }

      resetForm();
      await loadAccounts();
    } catch (error: any) {
      const text = error?.message || "Não foi possível salvar a conta.";
      setMessage(text);
      toast.error(text);
    } finally {
      setSaving(false);
    }
  };

  const deleteAccount = async (account: AccountRow) => {
    setMessage("");

    const confirmed = window.confirm(`Excluir a conta "${account.name}"? Essa ação não pode ser desfeita.`);
    if (!confirmed) return;

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) throw new Error("Usuário não autenticado.");

      const { data: linkedTransactions, error: txError } = await supabase
        .from("transactions")
        .select("id")
        .eq("user_id", userData.user.id)
        .or(`account_id.eq.${account.id},transfer_account_id.eq.${account.id}`)
        .limit(1);

      if (txError) throw txError;

      if (linkedTransactions && linkedTransactions.length > 0) {
        const text = "Não é possível excluir uma conta que já possui transações. Edite o nome/saldo da conta ou remova as transações vinculadas antes.";
        setMessage(text);
        toast.error(text);
        return;
      }

      const { error } = await supabase
        .from("accounts")
        .delete()
        .eq("id", account.id)
        .eq("user_id", userData.user.id);

      if (error) throw error;

      if (editingId === account.id) resetForm();
      toast.success("Conta excluída com sucesso!");
      await loadAccounts();
    } catch (error: any) {
      const text = error?.message || "Não foi possível excluir a conta.";
      setMessage(text);
      toast.error(text);
    }
  };

  return (
    <div className="space-y-5 max-w-7xl">
      <Card className="p-6 gradient-primary text-primary-foreground shadow-elevated border-0">
        <p className="text-sm opacity-90">Saldo consolidado</p>
        <p className="font-display text-4xl font-bold mt-1">{formatCurrency(total)}</p>
        <p className="text-sm opacity-80 mt-2">{accounts.length} contas ativas</p>
      </Card>

      <div className="flex justify-between items-center">
        <h2 className="font-display font-bold text-lg">Minhas contas</h2>
        {accounts.length > 0 && (
          <Button type="button" onClick={showForm ? resetForm : startCreate} className="gradient-primary text-primary-foreground shadow-glow">
            {showForm ? <X className="w-4 h-4 mr-1" /> : <Plus className="w-4 h-4 mr-1" />}
            {showForm ? "Cancelar" : "Nova conta"}
          </Button>
        )}
      </div>

      {shouldShowForm && (
        <Card className="p-5 shadow-soft border-border">
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-lg">{editingId ? "Editar conta" : accounts.length === 0 ? "Crie sua primeira conta" : "Nova conta"}</h3>
              <p className="text-sm text-muted-foreground mt-1">
                Digite o nome do banco para identificar automaticamente o logo salvo no Supabase Storage.
              </p>
            </div>
            {detectedBank && (
              <div className="flex items-center gap-2 rounded-xl bg-secondary px-3 py-2 text-sm overflow-hidden">
                <div className="w-7 h-7 rounded-lg overflow-hidden border border-border flex-shrink-0" style={{ backgroundColor: colorTone(detectedBank.color, 90) }}>
                  <img src={detectedPreviewUrl} alt={detectedBank.label} className="w-full h-full object-cover rounded-lg" />
                </div>
                <span className="font-medium">{detectedBank.label}</span>
              </div>
            )}
          </div>

          <form onSubmit={saveAccount} className="grid md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <Label>Nome da conta</Label>
              <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex: Nubank, Itaú, Bradesco" className="mt-1.5" required />
            </div>
            <div>
              <Label>Tipo</Label>
              <select value={type} onChange={(event) => setType(event.target.value as AccountType)} className="mt-1.5 w-full h-10 rounded-lg border border-input bg-background px-3 text-sm">
                {accountTypes.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>Saldo inicial</Label>
              <Input value={initialBalance} onChange={(event) => setInitialBalance(event.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1.5" />
            </div>
            {editingId && (
              <div>
                <Label>Saldo atual</Label>
                <Input value={currentBalance} onChange={(event) => setCurrentBalance(event.target.value)} inputMode="decimal" placeholder="0,00" className="mt-1.5" />
              </div>
            )}
            {message && <div className="md:col-span-4 rounded-xl bg-secondary px-4 py-3 text-sm text-muted-foreground">{message}</div>}
            <div className="md:col-span-4 flex justify-end">
              <Button type="submit" disabled={saving} className="gradient-primary text-primary-foreground shadow-glow">
                {saving ? "Salvando..." : editingId ? "Salvar alterações" : "Salvar conta"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Card className="p-6 shadow-soft border-border text-sm text-muted-foreground">
          Carregando contas...
        </Card>
      ) : accounts.length === 0 ? null : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {accounts.map((account) => (
            <AccountCard key={account.id} account={account} onEdit={startEdit} onDelete={deleteAccount} />
          ))}
        </div>
      )}
    </div>
  );
};

export default Accounts;
