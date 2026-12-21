import { describe, expect, it } from "vitest";
import { getDueDateFromInvoiceMonth, getInvoiceMonth, matchesInvoicePendingAmount } from "@/lib/invoice-utils";

describe("credit card invoice date calculations", () => {
  it("assigns a purchase before the closing day to the next due month", () => {
    expect(getInvoiceMonth("2026-05-10", 20, 5)).toBe("2026-06-01");
  });

  it("moves a purchase made on or after the closing day by one additional month", () => {
    expect(getInvoiceMonth("2026-05-20", 20, 5)).toBe("2026-07-01");
    expect(getInvoiceMonth("2026-05-21", 20, 5)).toBe("2026-07-01");
  });

  it("does not add a due-month offset when the due day is after closing day", () => {
    expect(getInvoiceMonth("2026-05-10", 20, 25)).toBe("2026-05-01");
  });

  it("clamps invoice due dates to the last day of shorter months", () => {
    expect(getDueDateFromInvoiceMonth("2026-02-01", 31)).toBe("2026-02-28");
    expect(getDueDateFromInvoiceMonth("2028-02-01", 31)).toBe("2028-02-29");
  });

  it("uses the invoice month when no due day is configured", () => {
    expect(getDueDateFromInvoiceMonth("2026-06-01", null)).toBe("2026-06-01");
  });
});


describe("full invoice payment amount validation", () => {
  it("accepts the exact outstanding amount", () => {
    expect(matchesInvoicePendingAmount(125.5, 125.5)).toBe(true);
  });

  it("compares values in cents without floating-point mismatches", () => {
    expect(matchesInvoicePendingAmount(10.1, 10.10)).toBe(true);
  });

  it("rejects partial payments and overpayments", () => {
    expect(matchesInvoicePendingAmount(99.99, 100)).toBe(false);
    expect(matchesInvoicePendingAmount(100.01, 100)).toBe(false);
  });

  it("rejects empty, zero, negative and non-finite amounts", () => {
    expect(matchesInvoicePendingAmount(0, 100)).toBe(false);
    expect(matchesInvoicePendingAmount(-1, 100)).toBe(false);
    expect(matchesInvoicePendingAmount(Number.NaN, 100)).toBe(false);
    expect(matchesInvoicePendingAmount(100, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
