-- Execute este SQL no Supabase SQL Editor.
-- Ele adiciona suporte a cartões de crédito, fechamento/vencimento de fatura,
-- compras parceladas, data real da compra e status de pagamento.

alter table public.accounts
add column if not exists statement_closing_day integer,
add column if not exists payment_due_day integer;

alter table public.accounts
add constraint accounts_statement_closing_day_check
check (statement_closing_day is null or (statement_closing_day between 1 and 31)) not valid;

alter table public.accounts
add constraint accounts_payment_due_day_check
check (payment_due_day is null or (payment_due_day between 1 and 31)) not valid;

alter table public.transactions
add column if not exists purchase_date date,
add column if not exists due_date date,
add column if not exists paid boolean not null default false,
add column if not exists paid_at timestamptz,
add column if not exists installment_group_id uuid,
add column if not exists installment_number integer,
add column if not exists installment_total integer,
add column if not exists invoice_month date;

alter table public.transactions
add constraint transactions_installment_number_check
check (installment_number is null or installment_number >= 1) not valid;

alter table public.transactions
add constraint transactions_installment_total_check
check (installment_total is null or installment_total >= 1) not valid;

create index if not exists transactions_purchase_date_idx on public.transactions(purchase_date);
create index if not exists transactions_due_date_idx on public.transactions(due_date);
create index if not exists transactions_paid_idx on public.transactions(paid);
create index if not exists transactions_installment_group_id_idx on public.transactions(installment_group_id);
create index if not exists transactions_invoice_month_idx on public.transactions(invoice_month);

update public.transactions
set purchase_date = transaction_date
where purchase_date is null;
