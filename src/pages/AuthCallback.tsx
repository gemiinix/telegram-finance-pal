import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { PiggyBank } from "lucide-react";

const AuthCallback = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [message, setMessage] = useState("Confirmando seu acesso...");

  useEffect(() => {
    const finishAuth = async () => {
      const next = searchParams.get("next") || "/onboarding";

      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        navigate(next, { replace: true });
        return;
      }

      const code = searchParams.get("code");
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          setMessage("Não foi possível confirmar seu acesso. Tente fazer login novamente.");
          setTimeout(() => navigate("/login", { replace: true }), 2500);
          return;
        }
      }

      navigate(next, { replace: true });
    };

    finishAuth();
  }, [navigate, searchParams]);

  return (
    <div className="min-h-screen gradient-hero flex items-center justify-center p-6">
      <Card className="p-8 max-w-md w-full text-center shadow-elevated border-border">
        <div className="w-12 h-12 rounded-xl gradient-primary flex items-center justify-center shadow-glow mx-auto mb-4">
          <PiggyBank className="w-6 h-6 text-primary-foreground" />
        </div>
        <h1 className="font-display text-2xl font-bold mb-2">Controle Financeiro</h1>
        <p className="text-sm text-muted-foreground">{message}</p>
      </Card>
    </div>
  );
};

export default AuthCallback;
