create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null,
  entity_id uuid not null,
  action text not null check (action in ('create', 'update', 'delete', 'pay', 'unpay')),
  before_data jsonb,
  after_data jsonb,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_log_user_id_idx on public.audit_log(user_id);
create index if not exists audit_log_entity_idx on public.audit_log(entity, entity_id);
create index if not exists audit_log_created_at_idx on public.audit_log(created_at desc);

alter table public.audit_log enable row level security;

create policy "Users can read their own audit logs"
on public.audit_log
for select
to authenticated
using (auth.uid() = user_id);

create policy "Users can insert their own audit logs"
on public.audit_log
for insert
to authenticated
with check (auth.uid() = user_id);
