import { iso, addMonths } from "./date-utils";

export const getInvoiceMonth = (
  purchaseDate: string,
  closingDay?: number | null,
  dueDay?: number | null,
  offset = 0
) => {
  const purchase = new Date(`${purchaseDate}T12:00:00`);
  const closing = Number(closingDay || 0);
  const due = Number(dueDay || 0);
  const closingMonthOffset = closing > 0 && purchase.getDate() >= closing ? 1 : 0;
  const dueMonthOffset = closing > 0 && due > 0 && due <= closing ? 1 : 0;
  return iso(addMonths(new Date(purchase.getFullYear(), purchase.getMonth(), 1), closingMonthOffset + dueMonthOffset + offset));
};

export const getDueDateFromInvoiceMonth = (
  invoiceMonth: string,
  dueDay?: number | null
) => {
  if (!dueDay) return invoiceMonth;
  const base = new Date(`${invoiceMonth}T12:00:00`);
  const lastDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const day = Math.min(Number(dueDay), lastDay);
  return iso(new Date(base.getFullYear(), base.getMonth(), day, 12, 0, 0));
};

/**
 * Invoice settlement currently supports full payments only.
 * Compare integer cents to avoid floating-point currency mismatches.
 */
export const matchesInvoicePendingAmount = (enteredAmount: number, pendingAmount: number) => {
  if (
    !Number.isFinite(enteredAmount) ||
    !Number.isFinite(pendingAmount) ||
    enteredAmount <= 0 ||
    pendingAmount <= 0
  ) {
    return false;
  }

  return Math.round(enteredAmount * 100) === Math.round(pendingAmount * 100);
};
