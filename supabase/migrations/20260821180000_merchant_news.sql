-- merchant_news: результати AI-гейту над RSS-пошуком (newsIngest.js).
-- source_url унікальний — це і дедуп-пам'ять (той самий article не йде в AI
-- вдруге), і ключ, на який могла б спиратись майбутня upsert-логіка.

create table if not exists merchant_news (
  id uuid primary key default gen_random_uuid(),
  source_url text not null unique,
  merchant_key text,
  merchant_name text,
  direction text check (direction in ('increase', 'decrease', 'promo', 'other')),
  region text,
  summary_uk text,
  is_relevant boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now()
);

alter table merchant_news enable row level security;

drop policy if exists "public read relevant" on merchant_news;
create policy "public read relevant" on merchant_news
  for select using (is_relevant = true);
-- is_relevant=false рядки (шум, відфільтрований AI-гейтом контент) ніколи не
-- йдуть у публічну REST-відповідь — лише service_role їх бачить.
