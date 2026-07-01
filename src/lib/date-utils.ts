export const iso = (date: Date) => date.toISOString().slice(0, 10);

export const startOfMonth = (date = new Date()) =>
  new Date(date.getFullYear(), date.getMonth(), 1);

export const endOfMonth = (date = new Date()) =>
  new Date(date.getFullYear(), date.getMonth() + 1, 0);

export const addMonths = (date: Date, months: number) =>
  new Date(date.getFullYear(), date.getMonth() + months, 1);

export const addMonthsKeepingDay = (date: Date, months: number) =>
  new Date(date.getFullYear(), date.getMonth() + months, date.getDate(), 12, 0, 0);

export const formatDate = (value?: string | null) =>
  value ? new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR") : "-";

export const formatMonth = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

export const monthStart = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);

export type PeriodPreset = "7d" | "month" | "last_month" | "custom";

export const getPresetRange = (preset: PeriodPreset) => {
  const now = new Date();
  if (preset === "7d") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { start: iso(start), end: iso(now), label: "Últimos 7 dias" };
  }
  if (preset === "last_month") {
    const base = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return { start: iso(startOfMonth(base)), end: iso(endOfMonth(base)), label: "Mês anterior" };
  }
  return { start: iso(startOfMonth(now)), end: iso(endOfMonth(now)), label: "Mês atual" };
};
