import { describe, expect, it } from "vitest";
import { buildInvoiceItems } from "../../api/notifications/reminders.js";
import { buildSummaryMessage, getWeekRange, shouldSendOnConfiguredDay } from "../../api/notifications/weekly-summary.js";
import { money } from "../../api/lib/format.js";

describe("Telegram invoice due reminders", () => {
  it("reports only the unpaid remainder after partial allocations", () => {
    const invoices = buildInvoiceItems(
      [
        {
          id: "purchase-1",
          user_id: "user-1",
          account_id: "card-1",
          amount: 100,
          transaction_date: "2026-12-01",
          due_date: "2026-12-25",
          invoice_month: "2026-12-01",
        },
        {
          id: "purchase-2",
          user_id: "user-1",
          account_id: "card-1",
          amount: 80,
          transaction_date: "2026-12-02",
          due_date: "2026-12-25",
          invoice_month: "2026-12-01",
        },
      ],
      [{ id: "card-1", name: "Cartão principal", type: "credit", payment_due_day: 25 }],
      ["2026-12-25"],
      [
        { transaction_id: "purchase-1", amount: 25 },
        { transaction_id: "purchase-1", amount: 15 },
        { transaction_id: "purchase-2", amount: 80 },
      ],
    );

    expect(invoices).toHaveLength(1);
    expect(invoices[0].total).toBe(60);
    expect(invoices[0].count).toBe(1);
  });

  it("uses the stored invoice month and card due date for a generated recurring card purchase", () => {
    const invoices = buildInvoiceItems(
      [{
        id: "recurring-card-purchase",
        user_id: "user-1",
        account_id: "card-1",
        amount: 22,
        transaction_date: "2026-06-05",
        purchase_date: "2026-05-10",
        due_date: "2026-06-05",
        invoice_month: "2026-06-01",
      }],
      [{
        id: "card-1",
        name: "Cartão principal",
        type: "credit",
        payment_due_day: 5,
        statement_closing_day: 20,
      }],
      ["2026-06-05"],
    );

    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({
      invoice_month: "2026-06-01",
      due_date: "2026-06-05",
      total: 22,
      count: 1,
    });
  });

  it("does not send a card invoice reminder when every purchase is fully allocated", () => {
    const invoices = buildInvoiceItems(
      [{
        id: "purchase-1",
        user_id: "user-1",
        account_id: "card-1",
        amount: 100,
        transaction_date: "2026-12-01",
        due_date: "2026-12-25",
        invoice_month: "2026-12-01",
      }],
      [{ id: "card-1", name: "Cartão principal", type: "credit", payment_due_day: 25 }],
      ["2026-12-25"],
      [{ transaction_id: "purchase-1", amount: 100 }],
    );

    expect(invoices).toHaveLength(0);
  });
});

describe("Telegram weekly summary partial payment totals", () => {
  it("counts allocated amounts as paid and subtracts them from pending", () => {
    const message = buildSummaryMessage({
      start: "2026-12-14",
      end: "2026-12-20",
      transactions: [
        {
          id: "income-1",
          type: "income",
          amount: 200,
          description: "Salário",
          source: "manual",
          category_id: null,
          paid: true,
        },
        {
          id: "expense-1",
          type: "expense",
          amount: 120,
          description: "Compra no cartão",
          source: "manual",
          category_id: "category-1",
          paid: false,
        },
        {
          id: "expense-2",
          type: "expense",
          amount: 40,
          description: "Conta quitada",
          source: "manual",
          category_id: "category-2",
          paid: true,
        },
      ],
      categories: [
        { id: "category-1", name: "Mercado" },
        { id: "category-2", name: "Contas" },
      ],
      allocations: [{ transaction_id: "expense-1", amount: 35 }],
    });

    expect(message).toContain(`Despesas pagas: ${money(75)}`);
    expect(message).toContain(`Despesas pendentes: ${money(85)}`);
    expect(message).toContain(`Total de despesas: ${money(160)}`);
    expect(message).toContain(`Resultado: ${money(125)}`);
  });
});


describe("Telegram weekly summary schedule", () => {
  it("uses the last completed Monday-to-Sunday week when sent on Monday", () => {
    expect(getWeekRange(new Date(2026, 11, 21, 9, 0, 0))).toEqual({
      start: "2026-12-14",
      end: "2026-12-20",
    });
  });

  it("keeps the same completed week when the selected delivery day is later", () => {
    expect(getWeekRange(new Date(2026, 11, 24, 9, 0, 0))).toEqual({
      start: "2026-12-14",
      end: "2026-12-20",
    });
  });

  it("honors the selected weekday and ignores legacy hour values unsupported by Hobby scheduling", () => {
    const mondayAtNine = new Date(2026, 11, 21, 9, 0, 0);
    expect(shouldSendOnConfiguredDay({ weekly_summary_day: 1, weekly_summary_hour: 18 }, mondayAtNine)).toBe(true);
    expect(shouldSendOnConfiguredDay({ weekly_summary_day: 2, weekly_summary_hour: 9 }, mondayAtNine)).toBe(false);
  });
});
