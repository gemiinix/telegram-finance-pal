import { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeftRight, Wallet, Tag, Loader2 } from "lucide-react";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/lib/supabase";
import { formatCurrency } from "@/lib/mock-data";

interface SearchResults {
  transactions: Array<{
    id: string;
    description: string;
    amount: number;
    type: string;
    transaction_date: string;
    paid: boolean;
  }>;
  accounts: Array<{
    id: string;
    name: string;
    type: string;
    current_balance: number;
  }>;
  categories: Array<{
    id: string;
    name: string;
    type: string;
    color: string;
    icon: string;
  }>;
}

const emptyResults: SearchResults = {
  transactions: [],
  accounts: [],
  categories: [],
};

const typeLabels: Record<string, string> = {
  income: "Receita",
  expense: "Despesa",
  transfer: "Transferência",
  bank: "Banco",
  wallet: "Carteira",
  credit: "Crédito",
  pix: "Pix",
  investment: "Investimento",
  cash: "Dinheiro",
  both: "Ambos",
};

const typeBadgeColors: Record<string, string> = {
  income: "bg-emerald-100 text-emerald-700 border-emerald-200",
  expense: "bg-red-100 text-red-700 border-red-200",
  transfer: "bg-blue-100 text-blue-700 border-blue-200",
  bank: "bg-indigo-100 text-indigo-700 border-indigo-200",
  wallet: "bg-amber-100 text-amber-700 border-amber-200",
  credit: "bg-purple-100 text-purple-700 border-purple-200",
  pix: "bg-teal-100 text-teal-700 border-teal-200",
  investment: "bg-cyan-100 text-cyan-700 border-cyan-200",
  cash: "bg-lime-100 text-lime-700 border-lime-200",
  both: "bg-gray-100 text-gray-700 border-gray-200",
};

interface GlobalSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function GlobalSearch({ open, onOpenChange }: GlobalSearchProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>(emptyResults);
  const [loading, setLoading] = useState(false);
  const searchIdRef = useRef(0);

  // Ctrl+K / Cmd+K global shortcut
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [open, onOpenChange]);

  // Reset state when dialog closes
  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults(emptyResults);
      setLoading(false);
    }
  }, [open]);

  const search = useCallback(async (searchQuery: string) => {
    const currentSearchId = ++searchIdRef.current;

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData?.session?.user?.id;
      if (!userId) return;

      setLoading(true);

      const [transactionsRes, accountsRes, categoriesRes] = await Promise.all([
        supabase
          .from("transactions")
          .select("id, description, amount, type, transaction_date, paid")
          .eq("user_id", userId)
          .ilike("description", `%${searchQuery}%`)
          .order("transaction_date", { ascending: false })
          .limit(5),
        supabase
          .from("accounts")
          .select("id, name, type, current_balance")
          .eq("user_id", userId)
          .ilike("name", `%${searchQuery}%`)
          .limit(5),
        supabase
          .from("categories")
          .select("id, name, type, color, icon")
          .eq("user_id", userId)
          .ilike("name", `%${searchQuery}%`)
          .limit(5),
      ]);

      // Ignore stale results if a newer search was triggered
      if (currentSearchId !== searchIdRef.current) return;

      setResults({
        transactions: transactionsRes.data || [],
        accounts: accountsRes.data || [],
        categories: categoriesRes.data || [],
      });
    } catch (error) {
      console.error("Global search error:", error);
      if (currentSearchId === searchIdRef.current) {
        setResults(emptyResults);
      }
    } finally {
      if (currentSearchId === searchIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Debounced search — 200ms delay, minimum 2 characters
  useEffect(() => {
    if (!query.trim() || query.trim().length < 2) {
      setResults(emptyResults);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      search(query.trim());
    }, 200);

    return () => clearTimeout(timer);
  }, [query, search]);

  const handleSelect = (route: string) => {
    navigate(route);
    onOpenChange(false);
  };

  const hasResults =
    results.transactions.length > 0 ||
    results.accounts.length > 0 ||
    results.categories.length > 0;

  const hasQuery = query.trim().length >= 2;

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        placeholder="Buscar transações, contas, categorias..."
        value={query}
        onValueChange={setQuery}
      />
      <CommandList className="max-h-[400px]">
        {/* Empty state — no query yet */}
        {!hasQuery && !loading && (
          <div className="py-8 text-center text-sm text-muted-foreground">
            Digite para buscar transações, contas e categorias...
          </div>
        )}

        {/* Loading state */}
        {loading && (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Buscando...
          </div>
        )}

        {/* No results */}
        {hasQuery && !loading && !hasResults && (
          <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
        )}

        {/* Results */}
        {!loading && hasResults && (
          <>
            {results.transactions.length > 0 && (
              <CommandGroup heading="Transações">
                {results.transactions.map((tx) => (
                  <CommandItem
                    key={`tx-${tx.id}`}
                    value={`tx-${tx.id}-${tx.description}`}
                    onSelect={() => handleSelect("/app/transactions")}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50">
                      <ArrowLeftRight className="h-4 w-4 text-blue-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {tx.description || "Sem descrição"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(tx.transaction_date).toLocaleDateString("pt-BR")}
                        {!tx.paid && " • Pendente"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-sm font-semibold ${
                          tx.type === "income"
                            ? "text-emerald-600"
                            : tx.type === "expense"
                            ? "text-red-600"
                            : "text-blue-600"
                        }`}
                      >
                        {tx.type === "income" ? "+" : tx.type === "expense" ? "-" : ""}
                        {formatCurrency(tx.amount)}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${
                          typeBadgeColors[tx.type] || ""
                        }`}
                      >
                        {typeLabels[tx.type] || tx.type}
                      </Badge>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results.accounts.length > 0 && (
              <CommandGroup heading="Contas">
                {results.accounts.map((account) => (
                  <CommandItem
                    key={`acc-${account.id}`}
                    value={`acc-${account.id}-${account.name}`}
                    onSelect={() => handleSelect("/app/accounts")}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50">
                      <Wallet className="h-4 w-4 text-amber-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{account.name}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-semibold text-foreground">
                        {formatCurrency(account.current_balance)}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] px-1.5 py-0 ${
                          typeBadgeColors[account.type] || ""
                        }`}
                      >
                        {typeLabels[account.type] || account.type}
                      </Badge>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results.categories.length > 0 && (
              <CommandGroup heading="Categorias">
                {results.categories.map((cat) => (
                  <CommandItem
                    key={`cat-${cat.id}`}
                    value={`cat-${cat.id}-${cat.name}`}
                    onSelect={() => handleSelect("/app/categories")}
                    className="flex items-center gap-3 px-3 py-2.5 cursor-pointer"
                  >
                    <div
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      style={{
                        backgroundColor: cat.color
                          ? `${cat.color}20`
                          : "rgb(243 244 246)",
                      }}
                    >
                      <Tag
                        className="h-4 w-4"
                        style={{ color: cat.color || "#6b7280" }}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{cat.name}</p>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[10px] px-1.5 py-0 ${
                        typeBadgeColors[cat.type] || ""
                      }`}
                    >
                      {typeLabels[cat.type] || cat.type}
                    </Badge>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </>
        )}
      </CommandList>
    </CommandDialog>
  );
}
