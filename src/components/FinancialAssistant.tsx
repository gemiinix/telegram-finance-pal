import { useState, useRef, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Bot, Send, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { askAssistant } from "@/lib/financial-assistant";

interface Message {
  id: number;
  question: string;
  answer: string;
}

const SUGGESTIONS = [
  "Resumo do mês",
  "Quanto gastei?",
  "Saldo das contas",
  "Próximos vencimentos",
];

const FinancialAssistant = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = async (question?: string) => {
    const q = (question || input).trim();
    if (!q || loading) return;

    setInput("");
    setLoading(true);

    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        addMessage(q, "Faça login para usar o assistente.");
        return;
      }

      const answer = await askAssistant(q, userData.user.id);
      addMessage(q, answer);
    } catch (err: any) {
      addMessage(q, `Erro: ${err?.message || "Não foi possível processar a pergunta."}`);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const addMessage = (question: string, answer: string) => {
    const id = nextId.current++;
    setMessages((prev) => [...prev.slice(-4), { id, question, answer }]);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <Card className="p-6 shadow-soft border-border rounded-2xl">
      {/* Header */}
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-full bg-primary-soft flex items-center justify-center">
          <Bot className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h3 className="font-display font-bold">🤖 Assistente Financeiro</h3>
          <p className="text-xs text-muted-foreground">
            Pergunte sobre suas finanças em linguagem natural
          </p>
        </div>
      </div>

      {/* Messages area */}
      <div
        ref={scrollRef}
        className="min-h-[120px] max-h-[320px] overflow-y-auto space-y-3 mb-4"
      >
        {messages.length === 0 && !loading && (
          <div className="p-4 rounded-xl bg-secondary/50 text-sm text-muted-foreground text-center">
            Faça uma pergunta sobre suas finanças.
            <br />
            Exemplos: &quot;quanto gastei esse mês?&quot;, &quot;qual meu saldo?&quot;
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className="space-y-2">
            {/* Question */}
            <div className="flex justify-end">
              <div className="bg-primary text-primary-foreground rounded-2xl rounded-br-md px-4 py-2 text-sm max-w-[85%]">
                {msg.question}
              </div>
            </div>
            {/* Answer */}
            <div className="flex justify-start">
              <div className="bg-secondary rounded-2xl rounded-bl-md px-4 py-2 text-sm max-w-[85%] whitespace-pre-line">
                {msg.answer}
              </div>
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex justify-start">
            <div className="bg-secondary rounded-2xl rounded-bl-md px-4 py-2 text-sm flex items-center gap-2 text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Analisando...
            </div>
          </div>
        )}
      </div>

      {/* Suggestion chips */}
      <div className="flex flex-wrap gap-2 mb-3">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => handleSubmit(s)}
            disabled={loading}
            className="text-xs px-3 py-1.5 rounded-full bg-secondary hover:bg-accent text-foreground/80 transition-colors disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Input */}
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Pergunte sobre suas finanças..."
          disabled={loading}
          className="flex-1"
        />
        <Button
          onClick={() => handleSubmit()}
          disabled={loading || !input.trim()}
          size="icon"
          className="shrink-0"
        >
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </Card>
  );
};

export default FinancialAssistant;
