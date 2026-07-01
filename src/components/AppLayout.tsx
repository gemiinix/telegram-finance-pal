import { useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, ArrowLeftRight, Tag, Wallet, CreditCard, FileBarChart, Send, Settings, LogOut, Bell, Search, CalendarClock, Upload, MoreHorizontal, ChevronLeft, ChevronRight } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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

const AppLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('finzap-sidebar-collapsed') === 'true'; } catch { return false; }
  });

  const toggleSidebar = () => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('finzap-sidebar-collapsed', String(next)); } catch {}
      return next;
    });
  };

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
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#F4F6F9' }}>
        <p className="text-sm text-gray-400">Verificando sessão...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex" style={{ background: '#F4F6F9' }}>
      {/* ════════════════════════════════════════════
          SIDEBAR — SeeSale style: white, floating, rounded
         ════════════════════════════════════════════ */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 m-4 mr-0 transition-all duration-300 ease-in-out ${
          sidebarCollapsed ? 'w-[80px]' : 'w-[240px]'
        }`}
      >
        <div
          className="flex flex-col h-[calc(100vh-32px)] overflow-hidden px-4 py-6"
          style={{
            background: '#FFFFFF',
            borderRadius: '28px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.05)',
          }}
        >
          {/* Brand */}
          <div className={`flex items-center mb-8 ${sidebarCollapsed ? 'justify-center' : 'gap-3 px-1'}`}>
            <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 shadow-sm">
              <img src="/finzap-icon.svg" alt="Finzap" className="w-full h-full object-cover" />
            </div>
            {!sidebarCollapsed && (
              <div>
                <span className="font-bold text-[17px] text-gray-800 block leading-tight">Finzap</span>
                <span className="text-[11px] text-gray-400 block">Controle financeiro</span>
              </div>
            )}
          </div>

          {/* Nav */}
          <nav className="flex-1 space-y-1">
            <TooltipProvider delayDuration={200}>
              {navItems.map((item) => (
                <Tooltip key={item.to}>
                  <TooltipTrigger asChild>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      className={({ isActive }) => {
                        const base = `flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-200 ${
                          sidebarCollapsed ? 'justify-center px-2' : ''
                        }`;
                        if (isActive) {
                          return `${base} text-blue-600 bg-blue-50 font-semibold`;
                        }
                        return `${base} text-gray-400 hover:text-gray-700 hover:bg-gray-50`;
                      }}
                    >
                      <item.icon style={{ width: 20, height: 20, flexShrink: 0 }} />
                      {!sidebarCollapsed && <span>{item.label}</span>}
                    </NavLink>
                  </TooltipTrigger>
                  {sidebarCollapsed && (
                    <TooltipContent side="right" sideOffset={8}>{item.label}</TooltipContent>
                  )}
                </Tooltip>
              ))}

              <div className="pt-4 mt-4 border-t border-gray-100 space-y-1">
                {secondaryNavItems.map((item) => (
                  <Tooltip key={item.to}>
                    <TooltipTrigger asChild>
                      <NavLink
                        to={item.to}
                        className={({ isActive }) => {
                          const base = `flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-200 ${
                            sidebarCollapsed ? 'justify-center px-2' : ''
                          }`;
                          if (isActive) {
                            return `${base} text-blue-600 bg-blue-50 font-semibold`;
                          }
                          return `${base} text-gray-400 hover:text-gray-700 hover:bg-gray-50`;
                        }}
                      >
                        <item.icon style={{ width: 20, height: 20, flexShrink: 0 }} />
                        {!sidebarCollapsed && <span>{item.label}</span>}
                      </NavLink>
                    </TooltipTrigger>
                    {sidebarCollapsed && (
                      <TooltipContent side="right" sideOffset={8}>{item.label}</TooltipContent>
                    )}
                  </Tooltip>
                ))}
              </div>
            </TooltipProvider>
          </nav>

          {/* Collapse toggle */}
          <div className={`flex ${sidebarCollapsed ? 'justify-center' : 'justify-end'} py-2`}>
            <button
              onClick={toggleSidebar}
              title={sidebarCollapsed ? 'Expandir' : 'Recolher'}
              className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-600 hover:bg-gray-200 transition-colors"
            >
              {sidebarCollapsed ? <ChevronRight style={{ width: 14, height: 14 }} /> : <ChevronLeft style={{ width: 14, height: 14 }} />}
            </button>
          </div>

          {/* User profile */}
          <div className="pt-3 border-t border-gray-100">
            <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'gap-3'} py-2`}>
              <div
                className={`rounded-full shrink-0 flex items-center justify-center text-white font-bold ${
                  sidebarCollapsed ? 'w-9 h-9 text-xs' : 'w-10 h-10 text-sm'
                }`}
                style={{ background: 'linear-gradient(135deg, #60A5FA, #7C3AED)' }}
              >
                {initials}
              </div>
              {!sidebarCollapsed && (
                <>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800 truncate">{profile?.full_name || "Usuário"}</p>
                    <p className="text-[11px] text-gray-400 truncate">{profile?.email || ""}</p>
                  </div>
                  <button
                    onClick={signOut}
                    title="Sair"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-300 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                  >
                    <LogOut style={{ width: 16, height: 16 }} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </aside>

      {/* ════════════════════════════════════════════
          MAIN CONTENT
         ════════════════════════════════════════════ */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar */}
        <header
          className="m-4 mb-0 px-5 py-3 flex items-center justify-between gap-4"
          style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
          }}
        >
          <div className="min-w-0">
            <h1 className="font-bold text-lg text-gray-800 truncate">{currentPage}</h1>
            <p className="lg:hidden text-[11px] text-gray-400">Finzap</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSearchOpen(true)}
              className="hidden md:flex items-center gap-3 rounded-xl px-4 py-2 w-64 text-sm text-gray-400 border border-gray-200 hover:border-gray-300 transition-colors"
            >
              <Search style={{ width: 16, height: 16 }} />
              <span>Buscar...</span>
              <kbd className="ml-auto text-[10px] bg-gray-100 px-1.5 py-0.5 rounded font-mono text-gray-500">⌘K</kbd>
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="md:hidden w-10 h-10 rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-600 border border-gray-200"
            >
              <Search style={{ width: 18, height: 18 }} />
            </button>
            <button className="w-10 h-10 rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-600 border border-gray-200">
              <Bell style={{ width: 18, height: 18 }} />
            </button>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 p-4 pb-24 lg:pb-4 overflow-auto">
          <Outlet />
        </main>

        <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />
      </div>

      {/* ════════════════════════════════════════════
          MOBILE BOTTOM NAV
         ════════════════════════════════════════════ */}
      <nav
        className="lg:hidden fixed left-3 right-3 bottom-3 z-40 px-2 py-2"
        style={{
          background: '#FFFFFF',
          borderRadius: '20px',
          boxShadow: '0 4px 16px rgba(0,0,0,0.08)',
        }}
      >
        <div className="flex gap-1 justify-around">
          {mobileNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-2 text-[10px] font-semibold transition-all min-w-[56px] ${
                  isActive ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:bg-gray-50 hover:text-gray-600'
                }`
              }
            >
              <item.icon style={{ width: 16, height: 16 }} />
              <span>{item.label}</span>
            </NavLink>
          ))}
          <Sheet>
            <SheetTrigger className="flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-2 text-[10px] font-semibold text-gray-400 hover:bg-gray-50 min-w-[56px]">
              <MoreHorizontal style={{ width: 16, height: 16 }} />
              <span>Mais</span>
            </SheetTrigger>
            <SheetContent side="bottom" className="rounded-t-2xl pb-8">
              <SheetHeader><SheetTitle>Mais opções</SheetTitle></SheetHeader>
              <div className="grid grid-cols-3 gap-3 mt-4">
                {mobileMoreItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `flex flex-col items-center justify-center gap-2 rounded-xl p-4 text-xs font-semibold transition-all ${
                        isActive ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500 hover:text-gray-700'
                      }`
                    }
                  >
                    <item.icon style={{ width: 20, height: 20 }} />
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
