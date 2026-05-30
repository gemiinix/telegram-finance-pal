import { Link, useNavigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PiggyBank } from "lucide-react";
import { toast } from "sonner";

const Auth = ({ mode }: { mode: "login" | "signup" }) => {
  const navigate = useNavigate();
  const isSignup = mode === "signup";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    toast.success(isSignup ? "Conta criada com sucesso!" : "Bem-vindo de volta!");
    navigate(isSignup ? "/onboarding" : "/app");
  };

  return (
    <div className="min-h-screen flex">
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-6 animate-fade-in">
          <Link to="/" className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl gradient-primary flex items-center justify-center shadow-glow">
              <PiggyBank className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-display font-bold text-lg">Finzap</span>
          </Link>
          <div>
            <h1 className="font-display text-3xl font-bold">{isSignup ? "Crie sua conta" : "Entre na sua conta"}</h1>
            <p className="text-muted-foreground mt-2">
              {isSignup ? "Comece a organizar suas finanças em 2 minutos." : "Acesse seu painel financeiro."}
            </p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignup && (
              <div className="space-y-1.5">
                <Label htmlFor="name">Nome</Label>
                <Input id="name" placeholder="João Silva" required />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="email">E-mail</Label>
              <Input id="email" type="email" placeholder="voce@email.com" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Senha</Label>
              <Input id="password" type="password" placeholder="••••••••" required />
            </div>
            <Button type="submit" className="w-full gradient-primary text-primary-foreground shadow-glow h-11">
              {isSignup ? "Criar conta" : "Entrar"}
            </Button>
          </form>
          <p className="text-center text-sm text-muted-foreground">
            {isSignup ? "Já tem conta? " : "Novo por aqui? "}
            <Link to={isSignup ? "/login" : "/signup"} className="text-primary font-medium hover:underline">
              {isSignup ? "Entrar" : "Criar conta"}
            </Link>
          </p>
        </div>
      </div>
      <div className="hidden lg:flex flex-1 gradient-hero items-center justify-center p-12">
        <div className="max-w-md space-y-6">
          <div className="bg-card rounded-3xl shadow-elevated border border-border p-6">
            <p className="text-sm text-muted-foreground mb-4">Você ➝ Bot</p>
            <div className="space-y-3">
              <div className="bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-4 py-2.5 ml-auto max-w-[85%] text-sm w-fit">
                Recebi 3500 de salário
              </div>
              <div className="bg-secondary rounded-2xl rounded-tl-sm px-4 py-2.5 max-w-[85%] text-sm w-fit">
                ✅ Receita registrada: <strong>R$ 3.500</strong> em 💼 Salário
              </div>
            </div>
          </div>
          <h2 className="font-display text-2xl font-bold text-center">Suas finanças, por mensagem.</h2>
        </div>
      </div>
    </div>
  );
};

export default Auth;
