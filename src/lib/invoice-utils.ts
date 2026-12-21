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

/** Validates a positive payment that does not exceed the outstanding invoice balance. */
export const isValidInvoicePaymentAmount = (enteredAmount: number, pendingAmount: number) => {
  if (
    !Number.isFinite(enteredAmount) ||
    !Number.isFinite(pendingAmount) ||
    enteredAmount <= 0 ||
    pendingAmount <= 0
  ) {
    return false;
  }

  const enteredCents = Math.round(enteredAmount * 100);
  const pendingCents = Math.round(pendingAmount * 100);
  const hasCentPrecision = Math.abs(enteredAmount - enteredCents / 100) < 0.00000001;
  return hasCentPrecision && enteredCents > 0 && enteredCents <= pendingCents;
};

/**
 * Computes the paid and remaining portions of one card purchase.
 * Legacy purchases marked paid before the allocation ledger are treated as settled.
 */
export const getInvoicePurchaseAmounts = (
  totalAmount: number,
  allocatedAmount: number,
  legacyPaid = false,
) => {
  const totalCents = Math.max(0, Math.round(Number(totalAmount || 0) * 100));
  const allocatedCents = Math.max(0, Math.round(Number(allocatedAmount || 0) * 100));
  const paidCents = legacyPaid && allocatedCents === 0
    ? totalCents
    : Math.min(totalCents, allocatedCents);

  return {
    paidAmount: paidCents / 100,
    remainingAmount: (totalCents - paidCents) / 100,
    isPaid: paidCents >= totalCents,
  };
};
