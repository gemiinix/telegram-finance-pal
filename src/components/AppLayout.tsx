import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, ArrowLeftRight, Tag, Wallet, CreditCard, FileBarChart, Send, Settings, LogOut, Bell, Search, CalendarClock, Upload, MoreHorizontal } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { GlobalSearch } from "@/components/GlobalSearch";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { supabase } from "@/lib/supabase";
import { ensureProfile, UserProfile } from "@/lib/profile";
import { toast } from "sonner";

const navItems = [
  { to: "/app", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/app/transactions", label: "Transações", icon: ArrowLeftRight },
  { to: "/app/categories", label: "Categorias", icon: Tag },
  { to: "/app/accounts", label: "Contas", icon: Wallet },
  { to: "/app/invoices", label: "Faturas", icon: CreditCard },
  { to: "/app/reports", label: "Relatórios", icon: FileBarChart },
  { to: "/app/recurrences", label: "Recorrências", icon: CalendarClock },
  { to: "/app/import", label: "Importar", icon: Upload },
];

const secondaryNavItems = [
  { to: "/app/telegram", label: "Assistente Telegram", icon: Send },
  { to: "/app/settings", label: "Configurações", icon: Settings },
];

const mobileNavItems = [
  { to: "/app", label: "Início", icon: LayoutDashboard, end: true },
  { to: "/app/transactions", label: "Transações", icon: ArrowLeftRight },
  { to: "/app/accounts", label: "Contas", icon: Wallet },
  { to: "/app/invoices", label: "Faturas", icon: CreditCard },
  { to: "/app/reports", label: "Relatórios", icon: FileBarChart },
];

const mobileMoreItems = [
  { to: "/app/recurrences", label: "Recorrências", icon: CalendarClock },
  { to: "/app/categories", label: "Categorias", icon: Tag },
  { to: "/app/import", label: "Importar", icon: Upload },
  { to: "/app/telegram", label: "Telegram", icon: Send },
  { to: "/app/settings", label: "Ajustes", icon: Settings },
];

const BrandIcon = () => (
  <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white shadow-sm border border-blue-100/80 flex-shrink-0 soft-hover">
    <img src="/finzap-icon.svg" alt="Finzap" className="w-full h-full object-cover" />
  </div>
);

const AppLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);

  const currentPage = [...navItems, ...secondaryNavItems].find(n => n.to === location.pathname)?.label || "Dashboard";

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!sessionData.session) {
          toast.info("Faça login para continuar.");
          navigate("/login", { replace: true });
          return;
        }
        const { data: profileState, error: profileStateError } = await supabase
          .from("profiles")
          .select("onboarding_completed")
          .eq("id", sessionData.session.user.id)
          .maybeSingle();

        if (profileStateError) throw profileStateError;

        if (!profileState?.onboarding_completed) {
          navigate("/onboarding", { replace: true });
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
    return name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "U";
  }, [profile]);

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate("/login");
  };

  if (checkingSession) {
    return <div className="min-h-screen soft-app-bg flex items-center justify-center"><p className="text-sm text-muted-foreground">Verificando sessão...</p></div>;
  }

  const navClass = (isActive: boolean, variant: "primary" | "telegram" = "primary") => {
    const active = variant === "telegram"
      ? "bg-gradient-to-r from-sky-50 to-blue-50 text-telegram border border-sky-100 shadow-sm"
      : "bg-gradient-to-r from-blue-50 to-indigo-50 text-primary border border-blue-100 shadow-sm";
    return [
      "nav-item-hover flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-semibold",
      isActive ? active : "text-muted-foreground border border-transparent hover:bg-white/70 hover:text-foreground hover:shadow-sm",
    ].join(" ");
  };

  return (
    <div className="min-h-screen soft-app-bg p-3 sm:p-4 lg:p-6">
      <div className="mx-auto max-w-full flex gap-6">
        <aside className="hidden lg:flex w-[292px] shrink-0">
          <div className="floating-panel w-full min-h-[calc(100vh-48px)] px-5 py-6 flex flex-col">
            <div className="flex items-center gap-4 mb-8">
              <BrandIcon />
              <div>
                <span className="font-display font-extrabold text-[20px] leading-tight text-foreground block">Finzap</span>
                <span className="text-xs text-muted-foreground block">Controle financeiro</span>
              </div>
            </div>

            <nav className="flex-1 space-y-2">
              {navItems.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => navClass(isActive)}>
                  <item.icon className="w-4.5 h-4.5" />
                  {item.label}
                </NavLink>
              ))}

              <div className="pt-5 mt-5 border-t border-border/80 space-y-2">
                {secondaryNavItems.map((item) => (
                  <NavLink key={item.to} to={item.to} className={({ isActive }) => navClass(isActive, item.to.includes("telegram") ? "telegram" : "primary")}>
                    <item.icon className="w-4.5 h-4.5" />
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </nav>

            <div className="pt-6">
              <div className="glass-card rounded-[24px] p-3.5 soft-hover">
                <div className="flex items-center gap-3">
                  <Avatar className="w-14 h-14 rounded-full ring-4 ring-white shadow-sm">
                    <AvatarFallback className="avatar-premium text-white font-bold rounded-full text-lg">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold truncate text-foreground">{profile?.full_name || "Usuário"}</p>
                    <p className="text-xs text-muted-foreground truncate">{profile?.email || ""}</p>
                  </div>
                  <button onClick={signOut} title="Sair" className="w-10 h-10 rounded-2xl flex items-center justify-center text-muted-foreground hover:bg-white hover:text-foreground soft-hover">
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0">
          <header className="floating-panel px-4 sm:px-5 py-3 sm:py-4 mb-4 lg:mb-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="font-display font-extrabold text-lg sm:text-xl text-foreground truncate">{currentPage}</h1>
                <p className="lg:hidden text-[11px] text-muted-foreground truncate">Finzap</p>
              </div>
              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  onClick={() => setSearchOpen(true)}
                  className="hidden md:flex items-center gap-3 premium-input rounded-2xl px-4 py-2.5 w-72 text-sm text-muted-foreground soft-hover"
                >
                  <Search className="w-4 h-4" />
                  <span>Buscar...</span>
                  <kbd className="ml-auto text-xs bg-secondary px-2 py-0.5 rounded-lg font-mono">⌘K</kbd>
                </button>
                <button
                  onClick={() => setSearchOpen(true)}
                  className="md:hidden glass-card w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center text-muted-foreground hover:text-foreground soft-hover"
                >
                  <Search className="w-5 h-5" />
                </button>
                <button className="glass-card w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center text-muted-foreground hover:text-foreground soft-hover">
                  <Bell className="w-5 h-5" />
                </button>
              </div>
            </div>
          </header>
          <main className="animate-fade-in pb-24 lg:pb-6"><Outlet /></main>
          <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
        </div>
      </div>

      <nav className="lg:hidden fixed left-3 right-3 bottom-3 z-40 floating-panel px-2 py-2">
        <div className="flex w-full gap-0.5 justify-around">
          {mobileNavItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `flex flex-1 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-[10px] font-semibold transition-all ${isActive ? "bg-primary text-primary-foreground shadow-glow" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}>
              <item.icon className="w-4 h-4 flex-shrink-0" />
              <span className="truncate w-full text-center">{item.label}</span>
            </NavLink>
          ))}
          <Sheet>
            <SheetTrigger className="flex flex-1 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-[10px] font-semibold transition-all text-muted-foreground hover:bg-secondary hover:text-foreground">
              <MoreHorizontal className="w-4 h-4" />
              <span>Mais</span>
            </SheetTrigger>
            <SheetContent side="bottom" className="rounded-t-2xl pb-8">
              <SheetHeader>
                <SheetTitle>Mais opções</SheetTitle>
              </SheetHeader>
              <div className="grid grid-cols-3 gap-3 mt-4">
                {mobileMoreItems.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `flex flex-col items-center justify-center gap-2 rounded-2xl p-4 text-xs font-semibold transition-all ${isActive ? "bg-primary text-primary-foreground shadow-glow" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>
                    <item.icon className="w-5 h-5" />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </nav>
    </div>
  );
};

export default AppLayout;
