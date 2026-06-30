import Papa from "papaparse";
import * as XLSX from "xlsx";

export type ParsedRow = {
  date?: string;
  description?: string;
  amount?: number;
  type?: "income" | "expense";
  raw: Record<string, string>;
};

export type ParseResult = {
  rows: ParsedRow[];
  headers: string[];
  format: "csv" | "ofx" | "xlsx";
  errors: string[];
};

// ── helpers ──────────────────────────────────────────────────────────

function detectColumnMeaning(header: string): "date" | "description" | "amount" | null {
  const h = header.toLowerCase().trim();
  if (/^(data|date|dt|dtposted|fecha)$/.test(h) || h.includes("data") || h.includes("date")) return "date";
  if (/^(descri|memo|name|hist[oó]rico|detalhe|obs)/.test(h) || h.includes("descri") || h.includes("memo")) return "description";
  if (/^(valor|amount|value|vl|quantia|trnamt)$/.test(h) || h.includes("valor") || h.includes("amount") || h.includes("value")) return "amount";
  return null;
}

/** Parse a Brazilian-format or standard number string into a float. */
function parseAmount(raw: string): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  let s = raw.trim().replace(/[^\d.,()\-+]/g, "");

  // Handle parentheses as negative: (123,45) → -123,45
  const isParens = /^\(.*\)$/.test(s);
  if (isParens) s = s.replace(/[()]/g, "");

  // Detect Brazilian format: 1.234,56 (dot as thousands, comma as decimal)
  if (/\d\.\d{3}/.test(s) && s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",") && !s.includes(".")) {
    // Simple comma decimal: 123,45
    s = s.replace(",", ".");
  }

  const n = parseFloat(s);
  if (isNaN(n)) return undefined;
  return isParens ? -Math.abs(n) : n;
}

function parseISODate(raw: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const s = raw.trim();

  // OFX format: YYYYMMDD or YYYYMMDDHHMMSS
  if (/^\d{8}/.test(s)) {
    const y = s.slice(0, 4);
    const m = s.slice(4, 6);
    const d = s.slice(6, 8);
    return `${y}-${m}-${d}`;
  }

  // DD/MM/YYYY (Brazilian)
  const brMatch = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (brMatch) {
    const [, dd, mm, yyyy] = brMatch;
    return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
  }

  // YYYY-MM-DD already ISO
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return isoMatch[0];

  // Try native parse as fallback
  const d = new Date(s);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);

  return undefined;
}

function buildParsedRow(
  rawRow: Record<string, string>,
  mapping: Record<string, "date" | "description" | "amount" | null>
): ParsedRow {
  let date: string | undefined;
  let description: string | undefined;
  let amount: number | undefined;

  for (const [key, role] of Object.entries(mapping)) {
    const val = rawRow[key];
    if (!val) continue;
    if (role === "date") date = parseISODate(val);
    else if (role === "description") description = val.trim();
    else if (role === "amount") amount = parseAmount(val);
  }

  const type: "income" | "expense" | undefined =
    amount !== undefined ? (amount >= 0 ? "income" : "expense") : undefined;
  if (amount !== undefined) amount = Math.abs(amount);

  return { date, description, amount, type, raw: rawRow };
}

// ── CSV parser ───────────────────────────────────────────────────────

async function parseCSV(file: File): Promise<ParseResult> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;

      // Detect delimiter
      const firstLine = text.split("\n")[0] || "";
      const delimiter = firstLine.includes(";") ? ";" : ",";

      Papa.parse(text, {
        header: true,
        delimiter,
        skipEmptyLines: true,
        complete: (result) => {
          const headers = result.meta.fields || [];
          const errors: string[] = [];
          const mapping: Record<string, "date" | "description" | "amount" | null> = {};
          headers.forEach((h) => {
            mapping[h] = detectColumnMeaning(h);
          });

          const rows: ParsedRow[] = [];
          for (let i = 0; i < result.data.length; i++) {
            const rawRow = result.data[i] as Record<string, string>;
            try {
              rows.push(buildParsedRow(rawRow, mapping));
            } catch {
              errors.push(`Linha ${i + 1}: erro ao processar`);
            }
          }

          resolve({ rows, headers, format: "csv", errors });
        },
        error: (err: Error) => {
          resolve({ rows: [], headers: [], format: "csv", errors: [err.message] });
        },
      });
    };
    reader.readAsText(file);
  });
}

// ── XLSX parser ──────────────────────────────────────────────────────

async function parseXLSX(file: File): Promise<ParseResult> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: "array" });
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) {
          resolve({ rows: [], headers: [], format: "xlsx", errors: ["Arquivo vazio"] });
          return;
        }
        const sheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

        if (jsonData.length === 0) {
          resolve({ rows: [], headers: [], format: "xlsx", errors: ["Nenhuma linha encontrada"] });
          return;
        }

        const headers = Object.keys(jsonData[0]);
        const mapping: Record<string, "date" | "description" | "amount" | null> = {};
        headers.forEach((h) => {
          mapping[h] = detectColumnMeaning(h);
        });

        const errors: string[] = [];
        const rows: ParsedRow[] = [];
        for (let i = 0; i < jsonData.length; i++) {
          try {
            const rawRow: Record<string, string> = {};
            for (const [k, v] of Object.entries(jsonData[i])) {
              rawRow[k] = String(v ?? "");
            }
            rows.push(buildParsedRow(rawRow, mapping));
          } catch {
            errors.push(`Linha ${i + 1}: erro ao processar`);
          }
        }

        resolve({ rows, headers, format: "xlsx", errors });
      } catch (err) {
        resolve({
          rows: [],
          headers: [],
          format: "xlsx",
          errors: [(err as Error).message || "Erro ao ler arquivo Excel"],
        });
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

// ── OFX parser ───────────────────────────────────────────────────────

async function parseOFX(file: File): Promise<ParseResult> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const errors: string[] = [];
        const rows: ParsedRow[] = [];

        // Extract all STMTTRN blocks
        const txRegex = /<STMTTRN>([\s\S]*?)(<\/STMTTRN>|(?=<STMTTRN>))/gi;
        let match: RegExpExecArray | null;

        while ((match = txRegex.exec(text)) !== null) {
          const block = match[1];

          const getField = (tag: string): string => {
            const fieldRegex = new RegExp(`<${tag}>([^<\\r\\n]+)`, "i");
            const m = block.match(fieldRegex);
            return m ? m[1].trim() : "";
          };

          const dateRaw = getField("DTPOSTED");
          const amountRaw = getField("TRNAMT");
          const memo = getField("MEMO") || getField("NAME");

          const date = parseISODate(dateRaw);
          const amount = parseAmount(amountRaw);
          const type: "income" | "expense" | undefined =
            amount !== undefined ? (amount >= 0 ? "income" : "expense") : undefined;

          rows.push({
            date,
            description: memo || undefined,
            amount: amount !== undefined ? Math.abs(amount) : undefined,
            type,
            raw: {
              DTPOSTED: dateRaw,
              TRNAMT: amountRaw,
              MEMO: memo,
              TRNTYPE: getField("TRNTYPE"),
              FITID: getField("FITID"),
            },
          });
        }

        if (rows.length === 0) {
          errors.push("Nenhuma transação encontrada no arquivo OFX");
        }

        const headers = rows.length > 0 ? Object.keys(rows[0].raw) : [];
        resolve({ rows, headers, format: "ofx", errors });
      } catch (err) {
        resolve({
          rows: [],
          headers: [],
          format: "ofx",
          errors: [(err as Error).message || "Erro ao ler arquivo OFX"],
        });
      }
    };
    reader.readAsText(file);
  });
}

// ── Main entry point ─────────────────────────────────────────────────

function detectFormat(file: File): "csv" | "ofx" | "xlsx" {
  const name = file.name.toLowerCase();
  if (name.endsWith(".ofx")) return "ofx";
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) return "xlsx";
  return "csv";
}

export async function parseFile(file: File): Promise<ParseResult> {
  const format = detectFormat(file);
  switch (format) {
    case "csv":
      return parseCSV(file);
    case "xlsx":
      return parseXLSX(file);
    case "ofx":
      return parseOFX(file);
  }
}

/**
 * Re-map parsed rows using a user-defined column mapping.
 * mapping: header → "date" | "description" | "amount" | null (null = ignore)
 */
export function remapRows(
  rows: ParsedRow[],
  mapping: Record<string, "date" | "description" | "amount" | null>
): ParsedRow[] {
  return rows.map((row) => buildParsedRow(row.raw, mapping));
}
