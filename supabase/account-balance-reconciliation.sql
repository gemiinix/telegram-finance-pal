-- Migration: Account Balance Reconciliation
-- Provides auditable balance reconciliation for non-credit-card accounts.
-- Execute this SQL in the Supabase SQL Editor.

-- =============================================================================
-- 1. TABLE: account_balance_reconciliations
-- =============================================================================

create table if not exists public.account_balance_reconciliations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  previous_balance numeric(14,2) not null,
  reconciled_balance numeric(14,2) not null,
  difference numeric(14,2) not null,
  reconciled_at date not null,
  reason text not null,
  created_at timestamptz not null default now()
);

-- Indexes
create index if not exists reconciliations_user_id_idx
  on public.account_balance_reconciliations(user_id);

create index if not exists reconciliations_account_id_idx
  on public.account_balance_reconciliations(account_id);

create index if not exists reconciliations_reconciled_at_idx
  on public.account_balance_reconciliations(reconciled_at);

-- =============================================================================
-- 2. ROW LEVEL SECURITY
-- =============================================================================

alter table public.account_balance_reconciliations enable row level security;

-- Users can only view their own reconciliations
drop policy if exists "Users can view own reconciliations" on public.account_balance_reconciliations;
create policy "Users can view own reconciliations"
on public.account_balance_reconciliations
for select
to authenticated
using (auth.uid() = user_id);

-- Users can only insert their own reconciliations (via RPC, but policy still enforces)
drop policy if exists "Users can insert own reconciliations" on public.account_balance_reconciliations;
create policy "Users can insert own reconciliations"
on public.account_balance_reconciliations
for insert
to authenticated
with check (auth.uid() = user_id);

-- NO update policy: reconciliation records are immutable (audit trail)
-- NO delete policy: reconciliation records cannot be removed

-- =============================================================================
-- 3. RPC: reconcile_account_balance
-- Transactional function that validates, updates balance, and creates record.
-- =============================================================================

create or replace function public.reconcile_account_balance(
  p_account_id uuid,
  p_reconciled_balance numeric,
  p_reconciled_at date,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_account record;
  v_previous_balance numeric(14,2);
  v_difference numeric(14,2);
  v_reconciliation_id uuid;
begin
  -- 1. Validate authenticated user
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  -- 2. Validate inputs
  if p_account_id is null then
    raise exception 'account_id is required';
  end if;
  if p_reconciled_balance is null then
    raise exception 'reconciled_balance is required';
  end if;
  if p_reconciled_at is null then
    raise exception 'reconciled_at is required';
  end if;
  if p_reason is null or trim(p_reason) = '' then
    raise exception 'reason is required';
  end if;

  -- 3. Lock and fetch account (prevents concurrent updates)
  select id, user_id, type, current_balance
  into v_account
  from public.accounts
  where id = p_account_id
  for update;

  if not found then
    raise exception 'Account not found';
  end if;

  -- 4. Validate ownership
  if v_account.user_id != v_user_id then
    raise exception 'Access denied: account belongs to another user';
  end if;

  -- 5. Reject credit card accounts
  if v_account.type = 'credit' then
    raise exception 'Credit card accounts cannot be reconciled directly';
  end if;

  -- 6. Calculate difference
  v_previous_balance := coalesce(v_account.current_balance, 0)::numeric(14,2);
  v_difference := round(p_reconciled_balance - v_previous_balance, 2);

  -- 7. Update current_balance on the account
  update public.accounts
  set current_balance = round(p_reconciled_balance, 2)
  where id = p_account_id;

  -- 8. Insert reconciliation record
  insert into public.account_balance_reconciliations (
    id, user_id, account_id,
    previous_balance, reconciled_balance, difference,
    reconciled_at, reason
  ) values (
    gen_random_uuid(), v_user_id, p_account_id,
    v_previous_balance, round(p_reconciled_balance, 2), v_difference,
    p_reconciled_at, trim(p_reason)
  )
  returning id into v_reconciliation_id;

  -- 9. Return result
  return jsonb_build_object(
    'id', v_reconciliation_id,
    'account_id', p_account_id,
    'previous_balance', v_previous_balance,
    'reconciled_balance', round(p_reconciled_balance, 2),
    'difference', v_difference,
    'reconciled_at', p_reconciled_at,
    'reason', trim(p_reason)
  );
end;
$$;
