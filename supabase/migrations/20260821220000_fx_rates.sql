-- fx_rates: щоденний курс (fxRates.js), два офіційні джерела —
-- NBU (USD/UAH, EUR/UAH — прямі котирування) і ECB (EUR/USD, пара без UAH,
-- яку NBU не публікує). Композитний PK (base, quote) — саме на нього
-- спирається .upsert({onConflict:'base,quote'}) в ocr-wrapper/fxRates.js.

create table if not exists fx_rates (
  base text not null,
  quote text not null,
  rate numeric not null,
  source text not null,
  updated_at timestamptz not null default now(),
  primary key (base, quote)
);

alter table fx_rates enable row level security;

drop policy if exists "public read" on fx_rates;
create policy "public read" on fx_rates
  for select using (true);
