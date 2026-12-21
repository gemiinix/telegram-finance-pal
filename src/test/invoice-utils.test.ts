import { describe, expect, it } from "vitest";
import { getDueDateFromInvoiceMonth, getInvoiceMonth, getInvoicePurchaseAmounts, isValidInvoicePaymentAmount } from "@/lib/invoice-utils";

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

  it("normalizes month-end purchases to the first day of the invoice month", () => {
    expect(getInvoiceMonth("2026-01-31", 31, 10)).toBe("2026-03-01");
    expect(getInvoiceMonth("2026-03-31", 31, 5)).toBe("2026-05-01");
  });

  it("clamps invoice due dates to the last day of shorter months", () => {
    expect(getDueDateFromInvoiceMonth("2026-02-01", 31)).toBe("2026-02-28");
    expect(getDueDateFromInvoiceMonth("2028-02-01", 31)).toBe("2028-02-29");
  });

  it("uses the invoice month when no due day is configured", () => {
    expect(getDueDateFromInvoiceMonth("2026-06-01", null)).toBe("2026-06-01");
  });
});


describe("partial invoice payment validation", () => {
  it("accepts a partial amount smaller than the outstanding balance", () => {
    expect(isValidInvoicePaymentAmount(45.5, 100)).toBe(true);
  });

  it("accepts an exact full settlement", () => {
    expect(isValidInvoicePaymentAmount(100, 100)).toBe(true);
  });

  it("compares currency values in integer cents", () => {
    expect(isValidInvoicePaymentAmount(10.1, 10.10)).toBe(true);
    expect(isValidInvoicePaymentAmount(10.101, 10.10)).toBe(false);
  });

  it("rejects overpayments and invalid values", () => {
    expect(isValidInvoicePaymentAmount(100.01, 100)).toBe(false);
    expect(isValidInvoicePaymentAmount(0, 100)).toBe(false);
    expect(isValidInvoicePaymentAmount(-1, 100)).toBe(false);
    expect(isValidInvoicePaymentAmount(Number.NaN, 100)).toBe(false);
    expect(isValidInvoicePaymentAmount(100, Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("invoice purchase payment allocation totals", () => {
  it("calculates the outstanding balance after one or more partial payments", () => {
    expect(getInvoicePurchaseAmounts(120, 45)).toEqual({
      paidAmount: 45,
      remainingAmount: 75,
      isPaid: false,
    });
    expect(getInvoicePurchaseAmounts(120, 90.5)).toEqual({
      paidAmount: 90.5,
      remainingAmount: 29.5,
      isPaid: false,
    });
  });

  it("marks a purchase paid when allocations cover its original amount", () => {
    expect(getInvoicePurchaseAmounts(120, 120)).toEqual({
      paidAmount: 120,
      remainingAmount: 0,
      isPaid: true,
    });
  });

  it("recognizes old fully paid purchases without an allocation history", () => {
    expect(getInvoicePurchaseAmounts(80, 0, true)).toEqual({
      paidAmount: 80,
      remainingAmount: 0,
      isPaid: true,
    });
  });

  it("never lets allocations exceed the original purchase amount", () => {
    expect(getInvoicePurchaseAmounts(80, 100)).toEqual({
      paidAmount: 80,
      remainingAmount: 0,
      isPaid: true,
    });
  });
});
