-- The reconciliation RPC can run as the authenticated caller because its
-- tables already enforce ownership through RLS. This avoids unnecessary
-- SECURITY DEFINER execution while preserving the explicit auth.uid() checks.
CREATE OR REPLACE FUNCTION public.reconcile_account_balance(
  p_account_id uuid,
  p_reconciled_balance numeric,
  p_reconciled_at date,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO public
AS $function$
DECLARE
  v_user_id uuid;
  v_account record;
  v_previous_balance numeric(14,2);
  v_difference numeric(14,2);
  v_reconciliation_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_account_id IS NULL THEN
    RAISE EXCEPTION 'account_id is required';
  END IF;
  IF p_reconciled_balance IS NULL THEN
    RAISE EXCEPTION 'reconciled_balance is required';
  END IF;
  IF p_reconciled_at IS NULL THEN
    RAISE EXCEPTION 'reconciled_at is required';
  END IF;
  IF p_reason IS NULL OR trim(p_reason) = '' THEN
    RAISE EXCEPTION 'reason is required';
  END IF;

  SELECT id, user_id, type, current_balance
    INTO v_account
    FROM public.accounts
   WHERE id = p_account_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account not found';
  END IF;
  IF v_account.user_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Access denied: account belongs to another user';
  END IF;
  IF v_account.type = 'credit' THEN
    RAISE EXCEPTION 'Credit card accounts cannot be reconciled directly';
  END IF;

  v_previous_balance := COALESCE(v_account.current_balance, 0)::numeric(14,2);
  v_difference := round(p_reconciled_balance - v_previous_balance, 2);

  UPDATE public.accounts
     SET current_balance = round(p_reconciled_balance, 2)
   WHERE id = p_account_id
     AND user_id = v_user_id;

  INSERT INTO public.account_balance_reconciliations (
    id, user_id, account_id, previous_balance, reconciled_balance,
    difference, reconciled_at, reason
  ) VALUES (
    gen_random_uuid(), v_user_id, p_account_id, v_previous_balance,
    round(p_reconciled_balance, 2), v_difference, p_reconciled_at, trim(p_reason)
  )
  RETURNING id INTO v_reconciliation_id;

  RETURN jsonb_build_object(
    'id', v_reconciliation_id,
    'account_id', p_account_id,
    'previous_balance', v_previous_balance,
    'reconciled_balance', round(p_reconciled_balance, 2),
    'difference', v_difference,
    'reconciled_at', p_reconciled_at,
    'reason', trim(p_reason)
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.reconcile_account_balance(uuid, numeric, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_account_balance(uuid, numeric, date, text) TO authenticated;

-- Wrap auth.uid() in a scalar subquery so PostgreSQL can evaluate it once
-- per statement instead of repeatedly for every candidate row.
DO $policy_optimization$
DECLARE
  p record;
  v_expression text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check
      FROM pg_policies
     WHERE schemaname = 'public'
       AND (
         COALESCE(qual, '') LIKE '%auth.uid()%'
         OR COALESCE(with_check, '') LIKE '%auth.uid()%'
       )
  LOOP
    IF p.qual IS NOT NULL AND position('auth.uid()' IN p.qual) > 0 THEN
      v_expression := replace(p.qual, 'auth.uid()', '(select auth.uid())');
      EXECUTE format(
        'ALTER POLICY %I ON %I.%I USING (%s)',
        p.policyname, p.schemaname, p.tablename, v_expression
      );
    END IF;

    IF p.with_check IS NOT NULL AND position('auth.uid()' IN p.with_check) > 0 THEN
      v_expression := replace(p.with_check, 'auth.uid()', '(select auth.uid())');
      EXECUTE format(
        'ALTER POLICY %I ON %I.%I WITH CHECK (%s)',
        p.policyname, p.schemaname, p.tablename, v_expression
      );
    END IF;
  END LOOP;
END;
$policy_optimization$;
