import { describe, expect, it } from "vitest";
import partialInvoicePaymentMigration from "../../supabase/migrations/20261221153038_partial_invoice_payment_ledger.sql?raw";
import allocationLockPermissionsMigration from "../../supabase/migrations/20261221174903_fix_invoice_payment_allocation_lock_permissions.sql?raw";
import partialInvoiceUndoPermissionsMigration from "../../supabase/migrations/20261221175037_fix_partial_invoice_payment_undo_permissions.sql?raw";
import privateInvoiceUndoHelperMigration from "../../supabase/migrations/20261221175156_move_invoice_payment_undo_to_private_helper.sql?raw";
import targetedFinancialIndexesMigration from "../../supabase/migrations/20261221180931_add_targeted_financial_query_indexes.sql?raw";
import recurringGenerationMigration from "../../supabase/migrations/20261221182956_make_recurring_generation_atomic_and_idempotent.sql?raw";
import hardenedRecurringReferenceMigration from "../../supabase/migrations/20261221183224_harden_recurring_reference_and_index.sql?raw";
import recurringAnchorMigration from "../../supabase/migrations/20261221183750_preserve_recurring_schedule_anchor_day_and_month.sql?raw";
import monthEndAndCardRecurrenceMigration from "../../supabase/migrations/20261221183811_preserve_month_end_recurrences_and_card_invoice_dates.sql?raw";

// Static SQL contract checks keep critical safeguards visible in CI.
// They complement, but do not replace, database-backed integration tests.
const sql = partialInvoicePaymentMigration.replace(/\s+/g, " ").toLowerCase();
const allocationLockSql = allocationLockPermissionsMigration.replace(/\s+/g, " ").toLowerCase();
const undoPermissionsSql = partialInvoiceUndoPermissionsMigration.replace(/\s+/g, " ").toLowerCase();
const privateUndoSql = privateInvoiceUndoHelperMigration.replace(/\s+/g, " ").toLowerCase();
const publicUndoFunction =
  privateUndoSql.match(/create or replace function public\.undo_invoice_payment\([\s\S]*?\$function\$;/)?.[0] ?? "";

describe("partial invoice payment SQL contract", () => {
  it("binds payment operations to the authenticated owner", () => {
    expect(sql).toContain("if auth.uid() is null or p_user_id is distinct from auth.uid()");
    expect(sql).toContain("where ip.id = p_payment_id and ip.user_id = p_user_id for update");
  });

  it("rejects invalid and over-balance payment amounts", () => {
    expect(sql).toContain("p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2)");
    expect(sql).toContain("if p_amount > v_pending_total then");
  });

  it("requires the complete purchase set for one card invoice", () => {
    expect(sql).toContain("-- the selected ids must be the complete set of purchases in this card/month.");
    expect(sql).toContain("if v_expected_count <> cardinality(p_transaction_ids)");
  });

  it("records invoice settlement as a transfer between owned accounts", () => {
    expect(sql).toContain("'invoice_payment'");
    expect(sql).toContain("account_id, transfer_account_id, category_id");
    expect(sql).toContain("p_payment_account_id, v_card_account_id, p_category_id");
  });

  it("allocates oldest outstanding purchases first", () => {
    expect(sql).toContain(
      "order by coalesce(t.purchase_date, t.transaction_date), t.transaction_date, t.installment_number nulls first, t.id",
    );
    expect(sql).toContain("v_allocation := least(v_remaining, v_available)");
  });

  it("prevents an allocation from exceeding its purchase or payment", () => {
    expect(sql).toContain("v_purchase_allocated + new.amount > v_purchase.amount");
    expect(sql).toContain("v_payment_allocated + new.amount > v_payment.amount");
    expect(sql).toContain("new.amount <= 0 or new.amount <> round(new.amount, 2)");
  });

  it("derives purchase settlement status from the allocation ledger", () => {
    expect(sql).toContain("set paid = (v_allocated >= v_amount)");
    expect(sql).toContain("where alloc.transaction_id = t.id");
  });

  it("calculates card liability from each purchase's unpaid remainder", () => {
    expect(sql).toContain("sum(greatest(coalesce(t.amount, 0) - coalesce((");
    expect(sql).toContain("from public.invoice_payment_allocations alloc");
  });

  it("keeps payment history tables protected by owner-scoped RLS", () => {
    expect(sql).toContain("alter table public.invoice_payments enable row level security");
    expect(sql).toContain("alter table public.invoice_payment_allocations enable row level security");
    expect(sql).toContain("using ((select auth.uid()) = user_id)");
    expect(sql).toContain("with check ((select auth.uid()) = user_id)");
    expect(sql).toContain("revoke all on table public.invoice_payments from public, anon, authenticated");
    expect(sql).toContain("revoke all on table public.invoice_payment_allocations from public, anon, authenticated");
  });

  it("grants the payment RPCs only to authenticated sessions", () => {
    expect(sql).toContain(
      "revoke all on function public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid, date) from public, anon, authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.pay_invoice(uuid, uuid[], uuid, numeric, date, text, uuid, date) to authenticated",
    );
    expect(sql).toContain(
      "revoke all on function public.undo_invoice_payment(uuid, uuid) from public, anon, authenticated",
    );
    expect(sql).toContain(
      "grant execute on function public.undo_invoice_payment(uuid, uuid) to authenticated",
    );
  });
});

describe("partial invoice payment privilege fixes", () => {
  it("locks an invoice payment header without granting end users update access", () => {
    expect(allocationLockSql).toContain("security definer");
    expect(allocationLockSql).toContain("if auth.uid() is null or new.user_id is distinct from auth.uid()");
    expect(allocationLockSql).toContain(
      "where ip.id = new.payment_id and ip.user_id = new.user_id for update",
    );
    expect(allocationLockSql).toContain(
      "where t.id = new.transaction_id and t.user_id = new.user_id for update",
    );
    expect(allocationLockSql).toContain(
      "revoke all on function public.validate_invoice_payment_allocation() from public, anon, authenticated",
    );
    expect(allocationLockSql).not.toContain(
      "grant update on table public.invoice_payments to authenticated",
    );
  });

  it("restricts an undo operation to the exact payment transfer owned by the caller", () => {
    expect(undoPermissionsSql).toContain("security definer");
    expect(undoPermissionsSql).toContain("if auth.uid() is null or p_user_id is distinct from auth.uid()");
    expect(undoPermissionsSql).toContain(
      "where ip.id = p_payment_id and ip.user_id = p_user_id for update",
    );
    expect(undoPermissionsSql).toContain("and t.amount = v_payment_amount");
    expect(undoPermissionsSql).toContain("and t.account_id is not distinct from v_payment_account_id");
    expect(undoPermissionsSql).toContain("and t.transfer_account_id is not distinct from v_card_account_id");
  });

  it("moves privileged undo work into the private schema", () => {
    expect(privateUndoSql).toContain("create schema if not exists private authorization postgres");
    expect(privateUndoSql).toContain("revoke all on schema private from public, anon");
    expect(privateUndoSql).toContain(
      "create or replace function private.undo_invoice_payment( p_user_id uuid, p_payment_id uuid ) returns void language plpgsql security definer set search_path to public",
    );
    expect(privateUndoSql).toContain("if auth.uid() is null or p_user_id is distinct from auth.uid()");
    expect(privateUndoSql).toContain(
      "grant execute on function private.undo_invoice_payment(uuid, uuid) to authenticated, service_role",
    );
  });

  it("keeps the exposed undo RPC SECURITY INVOKER and owner-checked", () => {
    expect(publicUndoFunction).toContain("security invoker");
    expect(publicUndoFunction).not.toContain("security definer");
    expect(publicUndoFunction).toContain("if auth.uid() is null or p_user_id is distinct from auth.uid()");
    expect(publicUndoFunction).toContain("perform private.undo_invoice_payment(p_user_id, p_payment_id)");
    expect(privateUndoSql).toContain(
      "grant execute on function public.undo_invoice_payment(uuid, uuid) to authenticated, service_role",
    );
    expect(privateUndoSql).toContain(
      "revoke all on function public.undo_invoice_payment(uuid, uuid) from public, anon, authenticated, service_role",
    );
  });
});


describe("targeted financial query indexes", () => {
  const sql = targetedFinancialIndexesMigration.replace(/\s+/g, " ").toLowerCase();

  it("indexes owner-scoped account and category lists in their display order", () => {
    expect(sql).toContain(
      "create index if not exists accounts_user_created_idx on public.accounts (user_id, created_at)",
    );
    expect(sql).toContain(
      "create index if not exists categories_user_name_idx on public.categories (user_id, name)",
    );
  });

  it("indexes owner-scoped transaction history by descending transaction date", () => {
    expect(sql).toContain(
      "create index if not exists transactions_user_date_idx on public.transactions (user_id, transaction_date desc)",
    );
  });

  it("indexes invoice allocations by owner and purchase for dashboard and invoice joins", () => {
    expect(sql).toContain(
      "create index if not exists invoice_payment_allocations_user_transaction_idx on public.invoice_payment_allocations (user_id, transaction_id)",
    );
  });
});


describe("atomic recurring transaction generation SQL contract", () => {
  const recurringSql = recurringGenerationMigration.replace(/\s+/g, " ").toLowerCase();

  it("stores a stable recurrence and occurrence date on generated transactions", () => {
    expect(recurringSql).toContain("add column if not exists recurring_transaction_id uuid");
    expect(recurringSql).toContain("add column if not exists recurrence_due_date date");
    expect(recurringSql).toContain(
      "create unique index if not exists transactions_recurring_occurrence_unique_idx on public.transactions (user_id, recurring_transaction_id, recurrence_due_date)",
    );
  });

  it("serializes generation and keeps insert plus schedule advancement in one invoker RPC", () => {
    expect(recurringSql).toContain("security invoker");
    expect(recurringSql).toContain("where r.id = p_recurring_transaction_id and r.user_id = v_user_id for update");
    expect(recurringSql).toContain("insert into public.transactions");
    expect(recurringSql).toContain("recurring_transaction_id, recurrence_due_date");
    expect(recurringSql).toContain("update public.recurring_transactions r set next_due = v_next_due");
    expect(recurringSql).toContain("grant execute on function public.generate_recurring_transaction(uuid, date) to authenticated");
  });

  it("returns an already generated occurrence on retries instead of inserting another", () => {
    expect(recurringSql).toContain("if v_rec.next_due is distinct from p_expected_due_date");
    expect(recurringSql).toContain("and t.recurring_transaction_id = p_recurring_transaction_id");
    expect(recurringSql).toContain("and t.recurrence_due_date = p_expected_due_date");
    expect(recurringSql).toContain("select v_existing_transaction_id, p_expected_due_date, v_rec.next_due, true");
  });

  it("checks ownership before accepting a recurrence reference", () => {
    expect(recurringSql).toContain("v_owner_id is distinct from new.user_id");
    expect(recurringSql).toContain("revoke all on function public.validate_recurring_transaction_reference() from public, anon, authenticated");
  });
});


describe("recurring transaction reference hardening", () => {
  const hardenedSql = hardenedRecurringReferenceMigration.replace(/\s+/g, " ").toLowerCase();

  it("keeps the occurrence index useful for the recurrence foreign key and due lookup", () => {
    expect(hardenedSql).toContain(
      "create unique index transactions_recurring_occurrence_unique_idx on public.transactions (recurring_transaction_id, recurrence_due_date, user_id)",
    );
  });

  it("only permits expense rows to carry a recurrence reference", () => {
    expect(hardenedSql).toContain("if new.type is distinct from 'expense'");
    expect(hardenedSql).toContain(
      "before insert or update of recurring_transaction_id, recurrence_due_date, user_id, type",
    );
  });

  it("keeps recurrence reference validation owner-scoped and invoker-secured", () => {
    expect(hardenedSql).toContain("security invoker");
    expect(hardenedSql).toContain("v_owner_id is distinct from new.user_id");
    expect(hardenedSql).toContain(
      "revoke all on function public.validate_recurring_transaction_reference() from public, anon, authenticated",
    );
  });
});


describe("recurring schedule calendar anchors", () => {
  const anchorSql = recurringAnchorMigration.replace(/\\s+/g, " ").toLowerCase();

  it("backfills each existing schedule's original day and month", () => {
    expect(anchorSql).toContain("add column if not exists anchor_day smallint");
    expect(anchorSql).toContain("add column if not exists anchor_month smallint");
    expect(anchorSql).toContain("extract(day from next_due)");
    expect(anchorSql).toContain("extract(month from next_due)");
  });

  it("derives missing anchors for newly inserted schedules", () => {
    expect(anchorSql).toContain("create trigger set_recurring_transaction_anchors_before_insert");
    expect(anchorSql).toContain("new.anchor_day := extract(day from new.next_due)");
    expect(anchorSql).toContain("new.anchor_month := extract(month from new.next_due)");
  });
});

describe("month-end and card recurrence date preservation", () => {
  const recurringSql = monthEndAndCardRecurrenceMigration.replace(/\\s+/g, " ").toLowerCase();

  it("uses the saved day anchor when advancing monthly and yearly schedules", () => {
    expect(recurringSql).toContain("least(v_rec.anchor_day, v_days_in_target_month)");
    expect(recurringSql).toContain("v_rec.anchor_month");
    expect(recurringSql).toContain("make_date(");
  });

  it("applies the credit-card closing-day and due-day offsets", () => {
    expect(recurringSql).toContain("a.statement_closing_day, a.payment_due_day");
    expect(recurringSql).toContain("v_payment_due_day <= v_closing_day");
    expect(recurringSql).toContain("v_invoice_month := (");
    expect(recurringSql).toContain("v_due_date := make_date(");
    expect(recurringSql).toContain("purchase_date,");
    expect(recurringSql).toContain("due_date,");
    expect(recurringSql).toContain("invoice_month,");
  });

  it("keeps schedule generation as an authenticated security-invoker RPC", () => {
    expect(recurringSql).toContain("security invoker");
    expect(recurringSql).toContain("revoke all on function public.generate_recurring_transaction(uuid, date)");
    expect(recurringSql).toContain("grant execute on function public.generate_recurring_transaction(uuid, date) to authenticated");
  });
});
