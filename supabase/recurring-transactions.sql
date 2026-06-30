-- Migration: Create recurring_transactions table
-- Description: Stores recurring (weekly/biweekly/monthly/yearly) charges for the user.

create table if not exists public.recurring_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  amount numeric(12,2) not null,
  category_id uuid references public.categories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  frequency text not null check (frequency in ('weekly', 'biweekly', 'monthly', 'yearly')),
  next_due date not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Indexes
create index if not exists recurring_transactions_user_id_idx on public.recurring_transactions(user_id);
create index if not exists recurring_transactions_next_due_idx on public.recurring_transactions(next_due);
create index if not exists recurring_transactions_active_idx on public.recurring_transactions(active);

-- RLS
alter table public.recurring_transactions enable row level security;

create policy "Users can manage their own recurring transactions"
on public.recurring_transactions
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
