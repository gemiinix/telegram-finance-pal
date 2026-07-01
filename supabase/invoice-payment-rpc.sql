-- RPC: pay_invoice
-- Atomically: mark transactions as paid, create payment transaction
CREATE OR REPLACE FUNCTION pay_invoice(
  p_user_id UUID,
  p_transaction_ids UUID[],
  p_payment_account_id UUID,
  p_amount NUMERIC,
  p_payment_date DATE,
  p_description TEXT,
  p_category_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
  v_payment_id UUID;
BEGIN
  -- 1. Mark invoice transactions as paid
  UPDATE transactions
  SET paid = true, paid_at = NOW()
  WHERE id = ANY(p_transaction_ids)
    AND user_id = p_user_id;

  -- 2. Create payment transaction on paying account
  INSERT INTO transactions (user_id, type, amount, description, transaction_date, paid, paid_at, source, account_id, category_id)
  VALUES (p_user_id, 'expense', p_amount, p_description, p_payment_date, true, NOW(), 'manual', p_payment_account_id, p_category_id)
  RETURNING id INTO v_payment_id;

  -- 3. Balance is auto-updated by fn_update_account_balance trigger

  RETURN v_payment_id;
END;
$$;

-- RPC: undo_invoice_payment
-- Atomically: mark transactions as unpaid, delete the payment transaction
CREATE OR REPLACE FUNCTION undo_invoice_payment(
  p_user_id UUID,
  p_transaction_ids UUID[],
  p_payment_description_prefix TEXT
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  -- 1. Mark invoice transactions as unpaid
  UPDATE transactions
  SET paid = false, paid_at = NULL
  WHERE id = ANY(p_transaction_ids)
    AND user_id = p_user_id;

  -- 2. Delete the most recent payment transaction matching the description prefix
  DELETE FROM transactions
  WHERE id = (
    SELECT id FROM transactions
    WHERE user_id = p_user_id
      AND type = 'expense'
      AND source = 'manual'
      AND description ILIKE p_payment_description_prefix || '%'
    ORDER BY created_at DESC
    LIMIT 1
  );

  -- 3. Balance is auto-updated by fn_update_account_balance trigger
END;
$$;
