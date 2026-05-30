-- Execute este SQL no Supabase SQL Editor para criar o bucket público de logos.
-- Depois envie os arquivos SVG/PNG para Storage > bank-logos com estes nomes:
-- nubank.svg, santander.svg, itau.svg, bradesco.svg, bb.svg, caixa.svg,
-- inter.svg, c6.svg, picpay.svg, mercadopago.svg, pagbank.svg, btg.svg, xp.svg

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bank-logos',
  'bank-logos',
  true,
  1048576,
  array['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 1048576,
  allowed_mime_types = array['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp'];

create policy if not exists "Public bank logos are readable"
on storage.objects for select
to public
using (bucket_id = 'bank-logos');
