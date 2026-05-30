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

export const accounts: Account[] = [
  { id: "a1", name: "Conta Corrente", type: "bank", balance: 4820.50, color: "#3b82f6" },
  { id: "a2", name: "Poupança", type: "bank", balance: 12500.00, color: "#22c55e" },
  { id: "a3", name: "Cartão Nubank", type: "credit", balance: -1230.40, color: "#8b5cf6" },
  { id: "a4", name: "Pix Carteira", type: "pix", balance: 340.00, color: "#06b6d4" },
  { id: "a5", name: "Dinheiro", type: "cash", balance: 180.00, color: "#64748b" },
];

const today = new Date();
const d = (offset: number) => {
  const dt = new Date(today);
  dt.setDate(dt.getDate() - offset);
  return dt.toISOString();
};

export const transactions: Transaction[] = [
  { id: "t1", type: "expense", amount: 35.00, description: "Almoço no restaurante", categoryId: "c1", accountId: "a1", date: d(0), paymentMethod: "Débito", source: "telegram" },
  { id: "t2", type: "expense", amount: 120.00, description: "Conta de luz", categoryId: "c3", accountId: "a1", date: d(0), paymentMethod: "Pix", source: "telegram" },
  { id: "t3", type: "income", amount: 3500.00, description: "Salário mensal", categoryId: "c11", accountId: "a1", date: d(2), paymentMethod: "Transferência", source: "telegram" },
  { id: "t4", type: "expense", amount: 89.90, description: "Mercado da semana", categoryId: "c9", accountId: "a3", date: d(1), paymentMethod: "Crédito", source: "telegram" },
  { id: "t5", type: "expense", amount: 45.00, description: "Uber centro", categoryId: "c2", accountId: "a4", date: d(3), paymentMethod: "Pix", source: "manual" },
  { id: "t6", type: "expense", amount: 29.90, description: "Netflix", categoryId: "c8", accountId: "a3", date: d(4), paymentMethod: "Crédito", source: "manual" },
  { id: "t7", type: "expense", amount: 220.00, description: "Farmácia", categoryId: "c4", accountId: "a1", date: d(5), paymentMethod: "Débito", source: "manual" },
  { id: "t8", type: "income", amount: 800.00, description: "Projeto freelance", categoryId: "c12", accountId: "a1", date: d(6), paymentMethod: "Pix", source: "telegram" },
  { id: "t9", type: "expense", amount: 65.00, description: "Cinema com amigos", categoryId: "c6", accountId: "a5", date: d(7), paymentMethod: "Dinheiro", source: "manual" },
  { id: "t10", type: "expense", amount: 150.00, description: "Curso online", categoryId: "c5", accountId: "a3", date: d(8), paymentMethod: "Crédito", source: "telegram" },
  { id: "t11", type: "expense", amount: 78.50, description: "Padaria", categoryId: "c1", accountId: "a4", date: d(9), paymentMethod: "Pix", source: "manual" },
  { id: "t12", type: "expense", amount: 320.00, description: "Compras Shopping", categoryId: "c7", accountId: "a3", date: d(10), paymentMethod: "Crédito", source: "telegram" },
];

export const goals: Goal[] = [
  { id: "g1", name: "Reserva de emergência", target: 15000, current: 8200, deadline: "2026-12-31", icon: "🛡️" },
  { id: "g2", name: "Viagem Europa", target: 12000, current: 3400, deadline: "2027-06-30", icon: "✈️" },
  { id: "g3", name: "Notebook novo", target: 6500, current: 4100, deadline: "2026-09-30", icon: "💻" },
];

export const budgets: Budget[] = [
  { id: "b1", categoryId: "c1", limit: 600, spent: 412, month: "2026-05" },
  { id: "b2", categoryId: "c9", limit: 800, spent: 720, month: "2026-05" },
  { id: "b3", categoryId: "c2", limit: 300, spent: 295, month: "2026-05" },
  { id: "b4", categoryId: "c6", limit: 400, spent: 180, month: "2026-05" },
  { id: "b5", categoryId: "c8", limit: 200, spent: 109.90, month: "2026-05" },
];

export const telegramMessages: TelegramMessage[] = [
  { id: "m1", direction: "in", text: "Gastei 35 reais no almoço", status: "processed", intent: "expense", confidence: 0.96, relatedTxId: "t1", createdAt: d(0) },
  { id: "m2", direction: "out", text: "✅ Despesa registrada: R$ 35,00 em Alimentação, hoje.", status: "processed", createdAt: d(0) },
  { id: "m3", direction: "in", text: "Paguei 120 de luz hoje", status: "processed", intent: "expense", confidence: 0.92, relatedTxId: "t2", createdAt: d(0) },
  { id: "m4", direction: "out", text: "✅ Despesa registrada: R$ 120,00 em Moradia, hoje.", status: "processed", createdAt: d(0) },
  { id: "m5", direction: "in", text: "Recebi 3500 de salário", status: "processed", intent: "income", confidence: 0.98, relatedTxId: "t3", createdAt: d(2) },
  { id: "m6", direction: "out", text: "✅ Receita registrada: R$ 3.500,00 em Salário.", status: "processed", createdAt: d(2) },
  { id: "m7", direction: "in", text: "Quanto gastei com alimentação esse mês?", status: "processed", intent: "query", confidence: 0.94, createdAt: d(1) },
  { id: "m8", direction: "out", text: "📊 Você gastou R$ 412,00 em Alimentação este mês (68% do orçamento).", status: "processed", createdAt: d(1) },
  { id: "m9", direction: "in", text: "lanche 18", status: "pending", intent: "expense", confidence: 0.62, createdAt: d(0) },
  { id: "m10", direction: "out", text: "🤔 Foi uma despesa de R$ 18,00? Em qual categoria? (Alimentação?)", status: "pending", createdAt: d(0) },
];

export const formatCurrency = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

export const formatDate = (iso: string) => {
  const dt = new Date(iso);
  return dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
};

export const getCategory = (id: string) => categories.find(c => c.id === id);
export const getAccount = (id: string) => accounts.find(a => a.id === id);
