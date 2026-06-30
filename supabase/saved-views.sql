create table if not exists public.saved_views (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  filters_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists saved_views_user_id_idx on public.saved_views(user_id);

-- Impedir nomes duplicados por usuário
create unique index if not exists saved_views_user_name_idx on public.saved_views(user_id, name);

alter table public.saved_views enable row level security;

create policy "Users can manage their own saved views"
on public.saved_views
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
