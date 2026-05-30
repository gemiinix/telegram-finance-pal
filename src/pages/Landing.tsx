import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Send, Sparkles, TrendingUp, Shield, Zap, BarChart3, Target, PiggyBank, MessageCircle, CheckCircle2, ArrowRight } from "lucide-react";

const Landing = () => {
  return (
    <div className="min-h-screen bg-background">
      {/* Nav */}
      <nav className="border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl gradient-primary flex items-center justify-center shadow-glow">
              <PiggyBank className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-display font-bold text-lg">Finzap</span>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/login"><Button variant="ghost">Entrar</Button></Link>
            <Link to="/signup"><Button className="gradient-primary text-primary-foreground shadow-glow">Criar conta grátis</Button></Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 gradient-hero" />
        <div className="container mx-auto px-6 py-20 lg:py-28 relative">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div className="space-y-6 animate-fade-in">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-telegram-soft text-telegram text-sm font-medium">
                <Send className="w-3.5 h-3.5" />
                Powered by Telegram
              </div>
              <h1 className="font-display text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.05]">
                Controle financeiro<br />
                <span className="bg-gradient-to-r from-primary to-telegram bg-clip-text text-transparent">por mensagem.</span>
              </h1>
              <p className="text-lg text-muted-foreground max-w-lg leading-relaxed">
                Diga ao bot do Telegram o que você gastou e o Finzap organiza tudo. Sem planilhas, sem formulários, sem complicação.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link to="/signup">
                  <Button size="lg" className="gradient-primary text-primary-foreground shadow-glow h-12 px-6">
                    Começar grátis <ArrowRight className="ml-1 w-4 h-4" />
                  </Button>
                </Link>
                <Link to="/app">
                  <Button size="lg" variant="outline" className="h-12 px-6">Ver demonstração</Button>
                </Link>
              </div>
              <div className="flex items-center gap-6 pt-4 text-sm text-muted-foreground">
                <div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-success" /> Sem cartão</div>
                <div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-success" /> Setup em 2 min</div>
                <div className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-success" /> 100% seguro</div>
              </div>
            </div>

            {/* Chat mockup */}
            <div className="relative animate-fade-in">
              <div className="bg-card rounded-3xl shadow-elevated border border-border p-6 max-w-md mx-auto">
                <div className="flex items-center gap-3 pb-4 border-b border-border">
                  <div className="w-10 h-10 rounded-full gradient-telegram flex items-center justify-center">
                    <Send className="w-5 h-5 text-telegram-foreground" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">Finzap Bot</p>
                    <p className="text-xs text-success flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-success" /> online</p>
                  </div>
                </div>
                <div className="space-y-3 py-4">
                  <div className="flex justify-end">
                    <div className="bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[80%] text-sm shadow-soft">
                      Gastei 35 reais no almoço
                    </div>
                  </div>
                  <div className="flex justify-start">
                    <div className="bg-secondary rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[85%] text-sm">
                      ✅ Despesa registrada<br />
                      <strong>R$ 35,00</strong> em 🍽️ Alimentação, hoje.
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <div className="bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[80%] text-sm shadow-soft">
                      Quanto gastei esse mês?
                    </div>
                  </div>
                  <div className="flex justify-start">
                    <div className="bg-secondary rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[85%] text-sm">
                      📊 Total: <strong>R$ 1.582,30</strong><br />
                      Top categoria: Mercado (R$ 720)
                    </div>
                  </div>
                </div>
              </div>
              <div className="absolute -top-4 -right-4 bg-card rounded-2xl shadow-elevated border border-border p-3 hidden md:flex items-center gap-2 animate-pulse-soft">
                <Sparkles className="w-4 h-4 text-warning" />
                <span className="text-xs font-medium">IA interpretando…</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-20 container mx-auto px-6">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <h2 className="font-display text-4xl font-bold mb-4">Tudo que você precisa, conversando</h2>
          <p className="text-muted-foreground text-lg">Um assistente financeiro completo no seu Telegram — visualizações ricas no painel web.</p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            { icon: MessageCircle, color: "telegram", title: "Linguagem natural", desc: "“Gastei 50 no Uber” já vira transação categorizada." },
            { icon: BarChart3, color: "primary", title: "Dashboards lindos", desc: "Saldo, gráficos por categoria, evolução mensal." },
            { icon: Target, color: "success", title: "Metas e orçamentos", desc: "Defina limites e receba alertas inteligentes." },
            { icon: Zap, color: "warning", title: "Resposta instantânea", desc: "Confirmação na hora, com correção em 1 toque." },
            { icon: TrendingUp, color: "primary", title: "Relatórios reais", desc: "Compare meses, exporte CSV, analise tendências." },
            { icon: Shield, color: "destructive", title: "Privacidade total", desc: "Seus dados são seus. Criptografados e isolados." },
          ].map((f) => (
            <div key={f.title} className="p-6 rounded-2xl bg-card border border-border shadow-soft hover:shadow-card transition-all">
              <div className={`w-11 h-11 rounded-xl bg-${f.color}-soft flex items-center justify-center mb-4`}>
                <f.icon className={`w-5 h-5 text-${f.color}`} />
              </div>
              <h3 className="font-display font-bold text-lg mb-2">{f.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 container mx-auto px-6">
        <div className="rounded-3xl gradient-primary p-12 text-center text-primary-foreground shadow-elevated">
          <h2 className="font-display text-4xl font-bold mb-4">Pronto pra organizar suas finanças?</h2>
          <p className="text-primary-foreground/90 text-lg mb-8 max-w-xl mx-auto">Crie sua conta, conecte o bot e comece a registrar em segundos.</p>
          <Link to="/signup">
            <Button size="lg" variant="secondary" className="h-12 px-8 font-semibold">
              Criar minha conta grátis <ArrowRight className="ml-1 w-4 h-4" />
            </Button>
          </Link>
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        © 2026 Finzap. Seu assistente financeiro pessoal no Telegram.
      </footer>
    </div>
  );
};

export default Landing;
