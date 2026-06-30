create table if not exists public.import_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  filename text not null,
  format text not null check (format in ('csv', 'ofx', 'xlsx')),
  total_rows integer not null default 0,
  imported_rows integer not null default 0,
  skipped_rows integer not null default 0,
  status text not null default 'completed' check (status in ('completed', 'partial', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists import_history_user_id_idx on public.import_history(user_id);

alter table public.import_history enable row level security;

create policy "Users can manage their own import history"
on public.import_history
for all
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);
