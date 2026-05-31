import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, ArrowLeftRight, Tag, Wallet, Target, PiggyBank, FileBarChart, Send, Settings, LogOut, Bell, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { supabase } from "@/lib/supabase";
import { ensureProfile, UserProfile } from "@/lib/profile";
import { toast } from "sonner";

const navItems = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/app/transactions", label: "Transações", icon: ArrowLeftRight },
  { to: "/app/categories", label: "Categorias", icon: Tag },
  { to: "/app/accounts", label: "Contas", icon: Wallet },
  { to: "/app/goals", label: "Metas", icon: Target },
  { to: "/app/budgets", label: "Orçamentos", icon: PiggyBank },
  { to: "/app/reports", label: "Relatórios", icon: FileBarChart },
];

const BrandIcon = () => (
  <div className="w-8 h-8 rounded-full overflow-hidden shadow-sm flex-shrink-0 bg-gradient-to-br from-emerald-300 via-cyan-400 to-blue-600 p-0.5">
    <div className="w-full h-full rounded-full bg-gradient-to-br from-cyan-300 to-blue-600 relative overflow-hidden flex items-center justify-center">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_10%,rgba(255,255,255,0.35),transparent_35%)]" />
      <div className="relative w-5 h-4 bg-white rounded-full shadow-sm">
        <div className="absolute -bottom-0.5 left-0 w-2 h-2 bg-white rotate-45 rounded-sm" />
        <div className="absolute -top-1.5 left-2 w-2.5 h-2.5 rounded-full bg-amber-400 border border-amber-200 flex items-center justify-center text-[7px] font-black text-white leading-none">$</div>
        <div className="absolute left-1 top-1 w-0.5 h-1.5 rounded-full bg-blue-800" />
        <div className="absolute right-1.5 top-1 w-0.5 h-1.5 rounded-full bg-blue-800" />
        <div className="absolute left-2 top-2.5 w-2 h-1 border-b-2 border-blue-800 rounded-full" />
        <div className="absolute right-0 top-1.5 w-2 h-1.5 rounded-full bg-white shadow-sm">
          <div className="absolute left-0.5 top-0.5 w-0.5 h-1 rounded-full bg-blue-700" />
          <div className="absolute right-0.5 top-0.5 w-0.5 h-1 rounded-full bg-blue-700" />
        </div>
        <div className="absolute -bottom-1 left-1.5 h-0.5 w-3 rotate-[-28deg] rounded-full bg-emerald-400" />
        <div className="absolute -bottom-1 left-4 h-0.5 w-2 rotate-[35deg] rounded-full bg-emerald-400" />
      </div>
    </div>
  </div>
);

const AppLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const currentPage = [...navItems, { to: "/app/telegram", label: "Assistente Telegram", icon: Send }, { to: "/app/settings", label: "Configurações", icon: Settings }]
    .find(n => n.to === location.pathname)?.label || "Dashboard";

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();

        if (!sessionData.session) {
          toast.info("Faça login para continuar.");
          navigate("/login", { replace: true });
          return;
        }

        const profileData = await ensureProfile();
        setProfile(profileData);
      } catch (error: any) {
        toast.error(error?.message || "Não foi possível carregar o perfil.");
        navigate("/login", { replace: true });
      } finally {
        setCheckingSession(false);
      }
    };

    loadProfile();
  }, [navigate]);

  const initials = useMemo(() => {
    const name = profile?.full_name || profile?.email || "U";
    return name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "U";
  }, [profile]);

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate("/login");
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-sm text-muted-foreground">Verificando sessão...</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden lg:flex w-64 flex-col border-r border-border bg-sidebar fixed inset-y-0">
        <div className="p-6">
          <div className="flex items-center gap-2.5">
            <BrandIcon />
            <span className="font-display font-bold text-lg leading-tight">Controle Financeiro</span>
          </div>
        </div>
        <nav className="flex-1 px-3 space-y-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  isActive
                    ? "bg-primary-soft text-primary"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                }`
              }
            >
              <item.icon className="w-4 h-4" />
              {item.label}
            </NavLink>
          ))}

          <div className="pt-4 mt-4 border-t border-border">
            <NavLink
              to="/app/telegram"
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  isActive
                    ? "bg-telegram-soft text-telegram"
                    : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                }`
              }
            >
              <Send className="w-4 h-4" />
              Assistente Telegram
            </NavLink>
            <NavLink
              to="/app/settings"
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  isActive ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                }`
              }
            >
              <Settings className="w-4 h-4" />
              Configurações
            </NavLink>
          </div>
        </nav>
        <div className="p-3 border-t border-border">
          <div className="flex items-center gap-3 px-2 py-2">
            <Avatar className="w-9 h-9 rounded-full">
              <AvatarFallback className="bg-primary-soft text-primary font-semibold rounded-full">{initials}</AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{profile?.full_name || "Usuário"}</p>
              <p className="text-xs text-muted-foreground truncate">{profile?.email || ""}</p>
            </div>
            <button onClick={signOut} title="Sair" className="p-1 rounded-full hover:bg-secondary">
              <LogOut className="w-4 h-4 text-muted-foreground hover:text-foreground" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 lg:ml-64">
        <header className="h-16 border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between px-6">
          <div>
            <h1 className="font-display font-bold text-xl">{currentPage}</h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden md:flex relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input placeholder="Buscar transações..." className="pl-9 w-64 bg-secondary border-0" />
            </div>
            <button className="relative w-10 h-10 rounded-full hover:bg-secondary flex items-center justify-center">
              <Bell className="w-5 h-5 text-muted-foreground" />
            </button>
          </div>
        </header>
        <main className="p-6 animate-fade-in">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AppLayout;
