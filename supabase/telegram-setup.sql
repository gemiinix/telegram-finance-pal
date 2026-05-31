-- Execute este SQL no Supabase SQL Editor antes de ativar o bot do Telegram.
-- Ele cria a tabela que vincula o usuário logado do sistema ao usuário do Telegram.

create table if not exists public.telegram_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  link_code text not null unique,
  telegram_user_id text unique,
  telegram_username text,
  telegram_first_name text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  linked_at timestamptz
);

create index if not exists telegram_links_user_id_idx on public.telegram_links(user_id);
create index if not exists telegram_links_link_code_idx on public.telegram_links(link_code);
create index if not exists telegram_links_telegram_user_id_idx on public.telegram_links(telegram_user_id);

alter table public.telegram_links enable row level security;

drop policy if exists "Users can view their own telegram links" on public.telegram_links;
create policy "Users can view their own telegram links"
on public.telegram_links
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can create their own telegram links" on public.telegram_links;
create policy "Users can create their own telegram links"
on public.telegram_links
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update their own telegram links" on public.telegram_links;
create policy "Users can update their own telegram links"
on public.telegram_links
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own telegram links" on public.telegram_links;
create policy "Users can delete their own telegram links"
on public.telegram_links
for delete
to authenticated
using (auth.uid() = user_id);
