-- merchants: кеш домену/cancelUrl мерчанта, ключований по нормалізованому
-- (trim+lowercase) імені. Створено спершу вручну через Supabase Studio, тому
-- ця міграція — ретроактивна фіксація фактичної схеми (idempotent, безпечно
-- виконувати на вже існуючій базі): додає лише те, чого може бракувати, і
-- гарантує UNIQUE на `name`, на який покладається .upsert({onConflict:'name'})
-- в ocr-wrapper/index.js — без цього індексу upsert міг би мовчки плодити
-- дублікати замість оновлення існуючого рядка.

create table if not exists merchants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  display_name text,
  domain text,
  cancel_url text,
  category text,
  logo_url text,
  website text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table merchants add column if not exists display_name text;
alter table merchants add column if not exists domain text;
alter table merchants add column if not exists cancel_url text;
alter table merchants add column if not exists updated_at timestamptz not null default now();

create unique index if not exists merchants_name_key on merchants (name);

alter table merchants enable row level security;

drop policy if exists "public read" on merchants;
create policy "public read" on merchants
  for select using (true);
-- insert/update/delete — лише service_role (обходить RLS), апка (anon key)
-- лише читає.
