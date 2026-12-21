-- Indexes aligned with the most frequent owner-scoped financial queries.
CREATE INDEX IF NOT EXISTS accounts_user_created_idx
  ON public.accounts (user_id, created_at);

CREATE INDEX IF NOT EXISTS categories_user_name_idx
  ON public.categories (user_id, name);

CREATE INDEX IF NOT EXISTS transactions_user_date_idx
  ON public.transactions (user_id, transaction_date DESC);

-- Invoice screens load allocations for one owner and join them by purchase.
CREATE INDEX IF NOT EXISTS invoice_payment_allocations_user_transaction_idx
  ON public.invoice_payment_allocations (user_id, transaction_id);
