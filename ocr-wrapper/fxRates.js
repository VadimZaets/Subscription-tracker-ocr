const axios = require('axios');

// NBU — офіційний, безкоштовний, без ключа курс гривні (публікує напряму
// USD/UAH і EUR/UAH — не синтетика). ECB (Frankfurter) — офіційний курс
// для пар без UAH (тут: EUR/USD), не покриває UAH взагалі, тож для гривні
// непридатний. Разом ці два джерела покривають усі пари серед підтримуваних
// валют без крос-курсів "на око".
const NBU_URL = (valcode) =>
  `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=${valcode}&json`;
const ECB_EUR_USD_URL = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD';

const fetchNbuRate = async (valcode) => {
  const { data } = await axios.get(NBU_URL(valcode), { timeout: 10000 });
  const rate = data?.[0]?.rate;
  if (typeof rate !== 'number') throw new Error(`NBU: no rate for ${valcode}`);
  return rate;
};

const fetchEcbEurUsd = async () => {
  const { data } = await axios.get(ECB_EUR_USD_URL, { timeout: 10000 });
  const rate = data?.rates?.USD;
  if (typeof rate !== 'number') throw new Error('ECB: no EUR/USD rate');
  return rate;
};

/**
 * Раз на добу оновлює курси в Supabase `fx_rates`. Три пари покривають усі
 * конверсії між UAH/USD/EUR без переказу через третю валюту:
 * USD→UAH, EUR→UAH (NBU, прямі офіційні котирування), EUR→USD (ECB).
 */
const runFxRatesSync = async ({ supabase }) => {
  if (!supabase) {
    console.warn('FX rates sync skipped: Supabase not configured');
    return { updated: 0 };
  }

  const results = await Promise.allSettled([
    fetchNbuRate('USD').then((rate) => ({ base: 'USD', quote: 'UAH', rate, source: 'NBU' })),
    fetchNbuRate('EUR').then((rate) => ({ base: 'EUR', quote: 'UAH', rate, source: 'NBU' })),
    fetchEcbEurUsd().then((rate) => ({ base: 'EUR', quote: 'USD', rate, source: 'ECB' })),
  ]);

  let updated = 0;
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('FX rates sync: fetch failed', result.reason?.message ?? result.reason);
      continue;
    }

    const { error } = await supabase.from('fx_rates').upsert(
      {
        ...result.value,
        updated_at: new Date().toISOString()
      },
      { onConflict: 'base,quote' }
    );
    if (error) {
      console.error('FX rates sync: upsert failed', error.message);
      continue;
    }
    updated += 1;
  }

  console.log(`FX rates sync done: ${updated}/3 pairs updated`);
  return { updated };
};

module.exports = { runFxRatesSync };
