create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  condition_type text not null check (condition_type in ('contains', 'starts_with', 'equals', 'regex')),
  condition_value text not null,
  action_type text not null check (action_type in ('set_category', 'set_description', 'set_account', 'set_installments')),
  action_value text not null,
  enabled boolean not null default true,
  priority integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists automation_rules_user_id_idx on public.automation_rules(user_id);
create index if not exists automation_rules_enabled_idx on public.automation_rules(enabled);

alter table public.automation_rules enable row level security;

create policy "Users can manage their own automation rules"
on public.automation_rules
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
