import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Send, TrendingUp, Shield, BarChart3, CreditCard, MessageCircle, ArrowRight, BellRing } from "lucide-react";

const Landing = () => {
  return (
    <div className="min-h-screen bg-background">
      <nav className="border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl overflow-hidden bg-white border border-blue-100 shadow-sm">
              <img src="/finzap-icon.svg" alt="Finzap" className="w-full h-full object-cover" />
            </div>
            <div className="leading-tight">
              <span className="font-display font-extrabold text-lg block">Finzap</span>
              <span className="text-[11px] text-muted-foreground hidden sm:block">Controle financeiro pessoal</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/login"><Button variant="ghost">Entrar</Button></Link>
            <Link to="/signup"><Button className="gradient-primary text-primary-foreground shadow-glow">Criar conta</Button></Link>
          </div>
        </div>
      </nav>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 gradient-hero" />
        <div className="container mx-auto px-6 py-20 lg:py-28 relative">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div className="space-y-6 animate-fade-in">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-telegram-soft text-telegram text-sm font-medium">
                <Send className="w-3.5 h-3.5" />
                Assistente pessoal via Telegram
              </div>
              <h1 className="font-display text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.05]">
                Organize suas finanças<br />
                <span className="bg-gradient-to-r from-primary to-telegram bg-clip-text text-transparent">do seu jeito.</span>
              </h1>
              <p className="text-lg text-muted-foreground max-w-lg leading-relaxed">
                Um sistema simples para registrar receitas, despesas, contas, cartões, faturas e transações. Use o painel web ou envie comandos para o seu bot do Telegram.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link to="/signup">
                  <Button size="lg" className="gradient-primary text-primary-foreground shadow-glow h-12 px-6">
                    Criar minha conta <ArrowRight className="ml-1 w-4 h-4" />
                  </Button>
                </Link>
                <Link to="/login">
                  <Button size="lg" variant="outline" className="h-12 px-6">Já tenho conta</Button>
                </Link>
              </div>
              <p className="text-sm text-muted-foreground pt-2">
                Uso pessoal, sem planos pagos, sem assinatura e sem informações comerciais.
              </p>
            </div>

            <div className="relative animate-fade-in">
              <div className="bg-card rounded-3xl shadow-elevated border border-border p-6 max-w-md mx-auto">
                <div className="flex items-center gap-3 pb-4 border-b border-border">
                  <div className="w-12 h-12 rounded-2xl overflow-hidden bg-white border border-blue-100 shadow-sm">
                    <img src="/finzap-icon.svg" alt="Finzap" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">Seu bot financeiro</p>
                    <p className="text-xs text-muted-foreground">aguardando configuração</p>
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
                      O bot interpreta a mensagem e registra a transação na sua conta.
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <div className="bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-4 py-2.5 max-w-[80%] text-sm shadow-soft">
                      Quanto gastei esse mês?
                    </div>
                  </div>
                  <div className="flex justify-start">
                    <div className="bg-secondary rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[85%] text-sm">
                      Quando houver dados reais, o sistema responde com seus totais e categorias.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20 container mx-auto px-6">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <h2 className="font-display text-4xl font-bold mb-4">Feito para controle pessoal</h2>
          <p className="text-muted-foreground text-lg">O foco é simplicidade, privacidade e organização, sem área comercial ou demonstrações fictícias.</p>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[
            { icon: MessageCircle, color: "telegram", title: "Registro por Telegram", desc: "Envie comandos simples para registrar receitas e despesas." },
            { icon: BarChart3, color: "primary", title: "Painel financeiro", desc: "Acompanhe saldo, categorias, contas e evolução mensal." },
            { icon: CreditCard, color: "success", title: "Cartões e faturas", desc: "Controle fechamento, vencimento, compras e parcelamentos." },
            { icon: TrendingUp, color: "primary", title: "Relatórios", desc: "Veja seus dados financeiros por período, categoria e origem." },
            { icon: Shield, color: "destructive", title: "Dados separados", desc: "Cada conta de usuário acessa apenas suas próprias informações." },
            { icon: BellRing, color: "warning", title: "Notificações", desc: "Receba lembretes e resumo semanal pelo Telegram." },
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

      <section className="py-16 container mx-auto px-6">
        <div className="rounded-3xl bg-card border border-border p-10 text-center shadow-soft">
          <h2 className="font-display text-3xl font-bold mb-4">Acesse sua área financeira</h2>
          <p className="text-muted-foreground text-lg mb-8 max-w-xl mx-auto">Crie uma conta para começar com seus próprios dados ou entre se já possui cadastro.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link to="/signup">
              <Button size="lg" className="gradient-primary text-primary-foreground h-12 px-8 font-semibold">
                Criar conta <ArrowRight className="ml-1 w-4 h-4" />
              </Button>
            </Link>
            <Link to="/login">
              <Button size="lg" variant="outline" className="h-12 px-8 font-semibold">
                Entrar
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        Finzap — sistema pessoal de controle financeiro com Telegram.
      </footer>
    </div>
  );
};

export default Landing;
