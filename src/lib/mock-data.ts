export type TxType = "income" | "expense" | "transfer";
export type TxSource = "manual" | "telegram";

export interface Category {
  id: string;
  name: string;
  type: "income" | "expense" | "both";
  color: string;
  icon: string;
}

export interface Account {
  id: string;
  name: string;
  type: "bank" | "wallet" | "credit" | "pix" | "investment" | "cash";
  balance: number;
  color: string;
}

export interface Transaction {
  id: string;
  type: TxType;
  amount: number;
  description: string;
  categoryId: string;
  accountId: string;
  date: string; // ISO
  paymentMethod: string;
  notes?: string;
  source: TxSource;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  current: number;
  deadline: string;
  icon: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  limit: number;
  spent: number;
  month: string; // YYYY-MM
}

export interface TelegramMessage {
  id: string;
  direction: "in" | "out";
  text: string;
  status: "processed" | "pending" | "failed";
  intent?: string;
  confidence?: number;
  relatedTxId?: string;
  createdAt: string;
}

// Categorias padrão do sistema. Elas servem como estrutura inicial, não como dados financeiros de demonstração.
export const categories: Category[] = [
  { id: "c1", name: "Alimentação", type: "expense", color: "#f97316", icon: "🍽️" },
  { id: "c2", name: "Transporte", type: "expense", color: "#3b82f6", icon: "🚗" },
  { id: "c3", name: "Moradia", type: "expense", color: "#8b5cf6", icon: "🏠" },
  { id: "c4", name: "Saúde", type: "expense", color: "#ef4444", icon: "💊" },
  { id: "c5", name: "Educação", type: "expense", color: "#06b6d4", icon: "📚" },
  { id: "c6", name: "Lazer", type: "expense", color: "#ec4899", icon: "🎮" },
  { id: "c7", name: "Compras", type: "expense", color: "#f59e0b", icon: "🛍️" },
  { id: "c8", name: "Assinaturas", type: "expense", color: "#6366f1", icon: "📺" },
  { id: "c9", name: "Mercado", type: "expense", color: "#10b981", icon: "🛒" },
  { id: "c10", name: "Viagem", type: "expense", color: "#14b8a6", icon: "✈️" },
  { id: "c11", name: "Salário", type: "income", color: "#22c55e", icon: "💼" },
  { id: "c12", name: "Freelance", type: "income", color: "#84cc16", icon: "💻" },
  { id: "c13", name: "Investimentos", type: "both", color: "#0ea5e9", icon: "📈" },
  { id: "c14", name: "Outros", type: "both", color: "#64748b", icon: "📌" },
];

export const accounts: Account[] = [];
export const transactions: Transaction[] = [];
export const goals: Goal[] = [];
export const budgets: Budget[] = [];
export const telegramMessages: TelegramMessage[] = [];

export const formatCurrency = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

export const formatDate = (iso: string) => {
  const dt = new Date(iso);
  return dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
};

export const getCategory = (id: string) => categories.find(c => c.id === id);
export const getAccount = (id: string) => accounts.find(a => a.id === id);
