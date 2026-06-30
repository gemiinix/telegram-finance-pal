import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Upload, FileUp, Check, AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, XCircle, RotateCcw, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { formatCurrency } from "@/lib/mock-data";
import { parseFile, remapRows, type ParsedRow, type ParseResult } from "@/lib/file-parsers";

// ── Types ────────────────────────────────────────────────────────────

type ColumnRole = "date" | "description" | "amount" | "ignore";

type ReviewRow = ParsedRow & {
  index: number;
  selected: boolean;
  isDuplicate: boolean;
};

type ImportResult = {
  imported: number;
  skipped: number;
  errors: number;
};

// ── Stepper ──────────────────────────────────────────────────────────

const steps = [
  { label: "Upload", icon: Upload },
  { label: "Mapeamento", icon: FileSpreadsheet },
  { label: "Revisão", icon: Check },
  { label: "Resultado", icon: CheckCircle2 },
];

function Stepper({ current }: { current: number }) {
  return (
    <div className="flex items-center justify-center gap-1 sm:gap-2 mb-6">
      {steps.map((step, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <div key={i} className="flex items-center gap-1 sm:gap-2">
            <div
              className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition-all ${
                active
                  ? "bg-primary text-primary-foreground shadow-glow"
                  : done
                  ? "bg-green-50 text-green-700 border border-green-200"
                  : "bg-secondary/50 text-muted-foreground"
              }`}
            >
              {done ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <step.icon className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{step.label}</span>
              <span className="sm:hidden">{i + 1}</span>
            </div>
            {i < steps.length - 1 && (
              <div className={`w-4 sm:w-8 h-0.5 rounded-full ${i < current ? "bg-green-400" : "bg-border"}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Format size ──────────────────────────────────────────────────────

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const formatLabels: Record<string, string> = {
  csv: "CSV",
  ofx: "OFX",
  xlsx: "Excel",
};

// ── Main component ───────────────────────────────────────────────────

const Importer = () => {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Global state
  const [stage, setStage] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, ColumnRole>>({});
  const [reviewRows, setReviewRows] = useState<ReviewRow[]>([]);
  const [accountId, setAccountId] = useState<string>("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string; type: string }[]>([]);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [loading, setLoading] = useState(false);

  // Load accounts & categories
  useEffect(() => {
    const load = async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const userId = userData.user.id;

      const [accts, cats] = await Promise.all([
        supabase.from("accounts").select("id, name").eq("user_id", userId).order("name"),
        supabase.from("categories").select("id, name, type").eq("user_id", userId).order("name"),
      ]);
      setAccounts(accts.data || []);
      setCategories(cats.data || []);
    };
    load();
  }, []);

  // ── Stage 0: File selection ──────────────────────────────────────

  const handleFileSelect = useCallback((selectedFile: File) => {
    const ext = selectedFile.name.split(".").pop()?.toLowerCase();
    if (!["csv", "ofx", "xlsx", "xls"].includes(ext || "")) {
      toast.error("Formato não suportado. Use CSV, OFX ou Excel (.xlsx/.xls).");
      return;
    }
    setFile(selectedFile);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile) handleFileSelect(droppedFile);
    },
    [handleFileSelect]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const goToMapping = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const result = await parseFile(file);
      if (result.rows.length === 0) {
        toast.error(result.errors.length > 0 ? result.errors[0] : "Nenhuma linha encontrada no arquivo.");
        setLoading(false);
        return;
      }
      if (result.errors.length > 0) {
        toast.warning(`${result.errors.length} aviso(s) durante a leitura.`);
      }
      setParseResult(result);

      // Build initial mapping from auto-detected columns
      const mapping: Record<string, ColumnRole> = {};
      for (const header of result.headers) {
        const h = header.toLowerCase();
        if (h.includes("data") || h.includes("date") || h === "dtposted") mapping[header] = "date";
        else if (h.includes("descri") || h.includes("memo") || h.includes("name") || h.includes("hist")) mapping[header] = "description";
        else if (h.includes("valor") || h.includes("amount") || h.includes("value") || h === "trnamt") mapping[header] = "amount";
        else mapping[header] = "ignore";
      }
      setColumnMapping(mapping);
      setStage(1);
    } catch (err) {
      toast.error("Erro ao processar o arquivo.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // ── Stage 1: Column mapping ──────────────────────────────────────

  const mappedRows = useMemo(() => {
    if (!parseResult) return [];
    const supaMapping: Record<string, "date" | "description" | "amount" | null> = {};
    for (const [key, role] of Object.entries(columnMapping)) {
      supaMapping[key] = role === "ignore" ? null : role;
    }
    return remapRows(parseResult.rows, supaMapping);
  }, [parseResult, columnMapping]);

  const goToReview = async () => {
    // Validate mapping has at least date and amount
    const roles = Object.values(columnMapping);
    if (!roles.includes("date")) {
      toast.error("Mapeie pelo menos uma coluna como 'Data'.");
      return;
    }
    if (!roles.includes("amount")) {
      toast.error("Mapeie pelo menos uma coluna como 'Valor'.");
      return;
    }

    setLoading(true);
    try {
      // Filter valid rows
      const validRows = mappedRows.filter((r) => r.date && r.amount !== undefined);
      if (validRows.length === 0) {
        toast.error("Nenhuma linha válida encontrada após o mapeamento.");
        setLoading(false);
        return;
      }

      // Duplicate detection — batch query
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        toast.error("Sessão expirada. Faça login novamente.");
        setLoading(false);
        return;
      }
      const userId = userData.user.id;

      const dates = validRows.map((r) => r.date!).filter(Boolean).sort();
      const minDate = dates[0];
      const maxDate = dates[dates.length - 1];

      const { data: existing } = await supabase
        .from("transactions")
        .select("description, transaction_date, amount")
        .eq("user_id", userId)
        .gte("transaction_date", minDate)
        .lte("transaction_date", maxDate);

      const existingSet = new Set(
        (existing || []).map(
          (t) => `${(t.description || "").toLowerCase()}|${t.transaction_date}|${Math.abs(t.amount)}`
        )
      );

      const review: ReviewRow[] = validRows.map((row, i) => {
        const key = `${(row.description || "").toLowerCase()}|${row.date}|${row.amount}`;
        const isDuplicate = existingSet.has(key);
        return {
          ...row,
          index: i,
          selected: !isDuplicate,
          isDuplicate,
        };
      });

      setReviewRows(review);
      setStage(2);
    } catch (err) {
      toast.error("Erro ao verificar duplicatas.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // ── Stage 2: Review ──────────────────────────────────────────────

  const toggleRow = (index: number) => {
    setReviewRows((prev) =>
      prev.map((r) => (r.index === index ? { ...r, selected: !r.selected } : r))
    );
  };

  const selectAll = () => setReviewRows((prev) => prev.map((r) => ({ ...r, selected: true })));
  const deselectDuplicates = () =>
    setReviewRows((prev) => prev.map((r) => (r.isDuplicate ? { ...r, selected: false } : r)));

  const selectedCount = reviewRows.filter((r) => r.selected).length;
  const newCount = reviewRows.filter((r) => !r.isDuplicate).length;
  const duplicateCount = reviewRows.filter((r) => r.isDuplicate).length;

  const doImport = async () => {
    const selected = reviewRows.filter((r) => r.selected);
    if (selected.length === 0) return;

    if (!accountId) {
      toast.error("Selecione uma conta para importar.");
      return;
    }

    setImporting(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        toast.error("Sessão expirada.");
        setImporting(false);
        return;
      }
      const userId = userData.user.id;

      let imported = 0;
      let errors = 0;
      const batchSize = 50;

      for (let i = 0; i < selected.length; i += batchSize) {
        const batch = selected.slice(i, i + batchSize).map((row) => ({
          user_id: userId,
          type: row.type || "expense",
          description: row.description || "Importado",
          amount: row.amount!,
          transaction_date: row.date!,
          purchase_date: row.date!,
          paid: false,
          source: "import",
          account_id: accountId,
          category_id: categoryId || null,
        }));

        const { error } = await supabase.from("transactions").insert(batch);
        if (error) {
          console.error("Batch import error:", error);
          errors += batch.length;
        } else {
          imported += batch.length;
        }
      }

      const skipped = reviewRows.length - selected.length;

      // Save import history
      const format = parseResult?.format || "csv";
      await supabase.from("import_history").insert({
        user_id: userId,
        filename: file?.name || "unknown",
        format,
        total_rows: reviewRows.length,
        imported_rows: imported,
        skipped_rows: skipped,
        status: errors > 0 ? (imported > 0 ? "partial" : "failed") : "completed",
      });

      setImportResult({ imported, skipped, errors });
      setStage(3);
      toast.success(`${imported} transação(ões) importada(s) com sucesso!`);
    } catch (err) {
      toast.error("Erro durante a importação.");
      console.error(err);
    } finally {
      setImporting(false);
    }
  };

  // ── Reset ────────────────────────────────────────────────────────

  const reset = () => {
    setStage(0);
    setFile(null);
    setParseResult(null);
    setColumnMapping({});
    setReviewRows([]);
    setImportResult(null);
    setAccountId("");
    setCategoryId("");
  };

  // ── Render ───────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <Stepper current={stage} />

      {/* ── Stage 0: Upload ─────────────────────────────────────── */}
      {stage === 0 && (
        <Card className="shadow-soft border-border">
          <CardContent className="p-6 sm:p-8">
            <div
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-border rounded-2xl p-8 sm:p-12 text-center cursor-pointer hover:border-primary/50 hover:bg-primary/5 transition-all"
            >
              <FileUp className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-lg font-semibold text-foreground mb-2">
                Arraste um arquivo ou clique para selecionar
              </p>
              <p className="text-sm text-muted-foreground">
                Formatos aceitos: CSV, OFX, Excel (.xlsx, .xls)
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.ofx,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileSelect(f);
                }}
              />
            </div>

            {file && (
              <div className="mt-6 flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                    <FileSpreadsheet className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatSize(file.size)} · {formatLabels[file.name.split(".").pop()?.toLowerCase() === "xls" ? "xlsx" : (file.name.split(".").pop()?.toLowerCase() || "csv")] || "CSV"}
                    </p>
                  </div>
                </div>
                <Button onClick={goToMapping} disabled={loading}>
                  {loading ? "Processando..." : "Próximo"}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Stage 1: Mapping ────────────────────────────────────── */}
      {stage === 1 && parseResult && (
        <Card className="shadow-soft border-border">
          <CardContent className="p-6">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <p className="text-sm text-muted-foreground font-medium">
                {parseResult.rows.length} linhas detectadas · {formatLabels[parseResult.format]}
              </p>
            </div>

            <div className="overflow-x-auto -mx-6 px-6">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    {parseResult.headers.map((header) => (
                      <th key={header} className="text-left pb-2 pr-4 min-w-[140px]">
                        <Select
                          value={columnMapping[header] || "ignore"}
                          onValueChange={(val) =>
                            setColumnMapping((prev) => ({
                              ...prev,
                              [header]: val as ColumnRole,
                            }))
                          }
                        >
                          <SelectTrigger className="h-8 text-xs mb-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="date">Data</SelectItem>
                            <SelectItem value="description">Descrição</SelectItem>
                            <SelectItem value="amount">Valor</SelectItem>
                            <SelectItem value="ignore">Ignorar</SelectItem>
                          </SelectContent>
                        </Select>
                        <span className="text-xs text-muted-foreground font-normal truncate block">
                          {header}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {parseResult.rows.slice(0, 10).map((row, i) => (
                    <tr key={i} className="border-t border-border/50">
                      {parseResult.headers.map((header) => (
                        <td key={header} className="py-2 pr-4 text-xs text-muted-foreground truncate max-w-[200px]">
                          {row.raw[header] || "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {parseResult.rows.length > 10 && (
              <p className="text-xs text-muted-foreground mt-3">
                Mostrando 10 de {parseResult.rows.length} linhas
              </p>
            )}

            <div className="flex items-center justify-between mt-6 gap-3 flex-wrap">
              <Button variant="outline" onClick={() => setStage(0)}>
                <ArrowLeft className="w-4 h-4 mr-2" />
                Voltar
              </Button>
              <Button onClick={goToReview} disabled={loading}>
                {loading ? "Verificando..." : "Próximo"}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Stage 2: Review ─────────────────────────────────────── */}
      {stage === 2 && (
        <div className="space-y-4">
          {/* Controls */}
          <Card className="shadow-soft border-border">
            <CardContent className="p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-end gap-4">
                <div className="flex-1 min-w-[160px]">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">
                    Conta *
                  </label>
                  <Select value={accountId} onValueChange={setAccountId}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="Selecione a conta" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex-1 min-w-[160px]">
                  <label className="text-xs font-medium text-muted-foreground mb-1 block">
                    Categoria padrão
                  </label>
                  <Select value={categoryId} onValueChange={setCategoryId}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="Opcional" />
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={selectAll}>
                    Selecionar todos
                  </Button>
                  <Button variant="outline" size="sm" onClick={deselectDuplicates}>
                    Desmarcar duplicatas
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Summary */}
          <div className="flex flex-wrap gap-3 text-sm">
            <Badge variant="secondary" className="rounded-xl px-3 py-1">
              {newCount} novos
            </Badge>
            <Badge variant="outline" className="rounded-xl px-3 py-1 border-yellow-300 text-yellow-700 bg-yellow-50">
              {duplicateCount} possíveis duplicatas
            </Badge>
            <Badge className="rounded-xl px-3 py-1">
              {selectedCount} selecionados para importar
            </Badge>
          </div>

          {/* Table */}
          <Card className="shadow-soft border-border">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-secondary/30">
                      <th className="w-10 p-3" />
                      <th className="text-left p-3 font-medium text-muted-foreground">Data</th>
                      <th className="text-left p-3 font-medium text-muted-foreground">Descrição</th>
                      <th className="text-right p-3 font-medium text-muted-foreground">Valor</th>
                      <th className="text-center p-3 font-medium text-muted-foreground">Tipo</th>
                      <th className="text-center p-3 font-medium text-muted-foreground">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reviewRows.map((row) => (
                      <tr
                        key={row.index}
                        className={`border-b border-border/50 transition-colors ${
                          row.selected ? "" : "opacity-50"
                        }`}
                      >
                        <td className="p-3">
                          <Checkbox
                            checked={row.selected}
                            onCheckedChange={() => toggleRow(row.index)}
                          />
                        </td>
                        <td className="p-3 whitespace-nowrap">{row.date || "—"}</td>
                        <td className="p-3 max-w-[300px] truncate">{row.description || "—"}</td>
                        <td className="p-3 text-right whitespace-nowrap font-medium">
                          <span className={row.type === "income" ? "text-green-600" : "text-red-600"}>
                            {row.type === "income" ? "+" : "-"}
                            {formatCurrency(row.amount || 0)}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <Badge
                            variant="outline"
                            className={`rounded-lg text-xs ${
                              row.type === "income"
                                ? "border-green-200 text-green-700 bg-green-50"
                                : "border-red-200 text-red-700 bg-red-50"
                            }`}
                          >
                            {row.type === "income" ? "Receita" : "Despesa"}
                          </Badge>
                        </td>
                        <td className="p-3 text-center">
                          {row.isDuplicate ? (
                            <Badge
                              variant="outline"
                              className="rounded-lg text-xs border-yellow-300 text-yellow-700 bg-yellow-50"
                            >
                              <AlertTriangle className="w-3 h-3 mr-1" />
                              Possível duplicata
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="rounded-lg text-xs border-green-200 text-green-700 bg-green-50"
                            >
                              <Check className="w-3 h-3 mr-1" />
                              Novo
                            </Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Actions */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Button variant="outline" onClick={() => setStage(1)}>
              <ArrowLeft className="w-4 h-4 mr-2" />
              Voltar
            </Button>
            <Button onClick={doImport} disabled={selectedCount === 0 || importing}>
              {importing ? "Importando..." : `Importar selecionados (${selectedCount})`}
            </Button>
          </div>
        </div>
      )}

      {/* ── Stage 3: Result ─────────────────────────────────────── */}
      {stage === 3 && importResult && (
        <Card className="shadow-soft border-border">
          <CardContent className="p-8 sm:p-12 text-center">
            <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-green-100 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-green-600" />
            </div>
            <h2 className="text-xl font-bold text-foreground mb-2">Importação concluída!</h2>
            <p className="text-muted-foreground mb-8">
              {file?.name} · {formatLabels[parseResult?.format || "csv"]}
            </p>

            <div className="flex justify-center gap-6 sm:gap-10 mb-8">
              <div className="text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <CheckCircle2 className="w-4 h-4 text-green-600" />
                  <span className="text-2xl font-bold text-green-600">{importResult.imported}</span>
                </div>
                <p className="text-xs text-muted-foreground">Importadas</p>
              </div>
              <div className="text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <ArrowRight className="w-4 h-4 text-muted-foreground" />
                  <span className="text-2xl font-bold text-muted-foreground">{importResult.skipped}</span>
                </div>
                <p className="text-xs text-muted-foreground">Ignoradas</p>
              </div>
              {importResult.errors > 0 && (
                <div className="text-center">
                  <div className="flex items-center justify-center gap-1.5 mb-1">
                    <XCircle className="w-4 h-4 text-red-500" />
                    <span className="text-2xl font-bold text-red-500">{importResult.errors}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">Erros</p>
                </div>
              )}
            </div>

            <div className="flex justify-center gap-3 flex-wrap">
              <Button variant="outline" onClick={() => navigate("/app/transactions")}>
                Ver transações
              </Button>
              <Button onClick={reset}>
                <RotateCcw className="w-4 h-4 mr-2" />
                Nova importação
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default Importer;
