const Parser = require('rss-parser');

const parser = new Parser();

// English-first + прицільна українська локаль — не по регіону користувача,
// а по мові джерела. Англомовна tech/business преса зазвичай сама називає
// регіон у тексті статті ("Netflix raises prices in Poland"), тож AI-гейт
// нижче сам витягує region з контенту; uk-локаль лише для сервісів, які
// англомовна преса взагалі не покриває (Kyivstar TV, Sweet.tv тощо).
// Розширювати список локалей пізніше — це рядок тут, не переробка пайплайна.
const NEWS_SEARCH_LOCALES = [
  { lang: 'en', hl: 'en', gl: 'US' },
  { lang: 'uk', hl: 'uk', gl: 'UA' }
];

// Топ-N результатів на (мерчант, локаль) — жорсткий кеп, щоб один популярний
// мерчант не з'їв весь денний ліміт запитів.
const RESULTS_PER_QUERY = 5;

// Рівень 1 (безкоштовний) фільтр — заголовок/сніпет має містити хоч одне з
// цих слів, інакше стаття відкидається без жодного виклику AI.
const PRICE_KEYWORDS = [
  'price increase',
  'price change',
  'price hike',
  'subscription price',
  'raises price',
  'raising prices',
  'подорожчання',
  'дорожчає',
  'зростання ціни',
  'знижка',
  'promo',
  'discount'
];

const buildSearchUrl = (merchant, locale) => {
  const q = `"${merchant}" (price OR subscription OR "дорожчання")`;
  const params = new URLSearchParams({ q, hl: locale.hl, gl: locale.gl });
  return `https://news.google.com/rss/search?${params.toString()}`;
};

const matchesPriceKeywords = (text) => {
  const lower = text.toLowerCase();
  return PRICE_KEYWORDS.some((keyword) => lower.includes(keyword));
};

const NEWS_JSON_SCHEMA = {
  type: 'object',
  properties: {
    isSubscriptionPriceNews: { type: 'boolean' },
    // "never guess" — той самий принцип, що й domain/cancelUrl: null, якщо не певен.
    merchantName: { type: ['string', 'null'] },
    direction: { type: ['string', 'null'], enum: ['increase', 'decrease', 'promo', 'other', null] },
    region: { type: ['string', 'null'] },
    summaryUk: { type: ['string', 'null'] }
  },
  required: ['isSubscriptionPriceNews', 'merchantName', 'direction', 'region', 'summaryUk'],
  additionalProperties: false
};

const newsExtractionPrompt = (title, snippet) =>
  `Below is a news article title and snippet. Decide whether it is genuinely about a SPECIFIC subscription service raising/lowering its price, or a promo/discount on a subscription — not general company news, not an unrelated topic.

Title: ${title}
Snippet: ${snippet}

If it IS such news, extract:
- merchantName: the specific subscription service/brand name (e.g. "Netflix", "Spotify Premium"). Null if not clearly a single identifiable service.
- direction: "increase" (price went up), "decrease" (price went down), "promo" (discount/promotional offer), or "other" if it's price-related but doesn't fit. Null if unclear.
- region: the ISO 3166-1 alpha-2 country code this price change applies to (e.g. "US", "PL", "UA"), or "global" if it applies everywhere, or null if the region is not stated or unclear — never guess a region that isn't stated.
- summaryUk: a 1-2 sentence summary in Ukrainian of what changed, for a mobile app user. Null if isSubscriptionPriceNews is false.

If it is NOT such news, set isSubscriptionPriceNews to false and all other fields to null.
Respond with JSON matching the schema only.`;

const extractNewsWithGroq = async (groq, groqTextModel, title, snippet) => {
  const response = await groq.chat.completions.create({
    model: groqTextModel,
    messages: [{ role: 'user', content: newsExtractionPrompt(title, snippet) }],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'merchant_news', strict: true, schema: NEWS_JSON_SCHEMA }
    },
    reasoning_effort: 'none'
  });

  return JSON.parse(response.choices[0].message.content);
};

/**
 * Інжест новин по крону: для кожного відомого мерчанта (з Supabase
 * `merchants`, той самий список, що вже наповнюється AI-lookup доменів) і
 * кожної мовної локалі — пошук у Google News RSS, дворівневий фільтр
 * (keyword → AI), запис у `merchant_news`. Кожен `source_url` записується
 * рівно раз (навіть якщо нерелевантний) — це дедуп-пам'ять для наступних
 * прогонів.
 */
const runNewsIngest = async ({ groq, supabase, groqTextModel }) => {
  if (!supabase) {
    console.warn('News ingest skipped: Supabase not configured');
    return { processed: 0, relevant: 0 };
  }

  const { data: merchants, error: merchantsError } = await supabase
    .from('merchants')
    .select('name, display_name');

  if (merchantsError) {
    console.error('News ingest: failed to load merchants', merchantsError.message);
    return { processed: 0, relevant: 0 };
  }

  let processed = 0;
  let relevant = 0;

  for (const merchant of merchants || []) {
    const merchantLabel = merchant.display_name || merchant.name;

    for (const locale of NEWS_SEARCH_LOCALES) {
      let feed;
      try {
        feed = await parser.parseURL(buildSearchUrl(merchantLabel, locale));
      } catch (fetchError) {
        console.error(`News ingest: feed fetch failed for "${merchantLabel}" (${locale.lang})`, fetchError.message);
        continue;
      }

      const items = (feed.items || []).slice(0, RESULTS_PER_QUERY);

      for (const item of items) {
        const sourceUrl = item.link;
        if (!sourceUrl) continue;

        const title = item.title || '';
        const snippet = item.contentSnippet || item.content || '';

        // Рівень 1: безкоштовний keyword-гейт — не проходить, взагалі не чіпаємо AI.
        if (!matchesPriceKeywords(`${title} ${snippet}`)) continue;

        // Дедуп: цей source_url вже колись оброблений (relevant чи ні) — пропускаємо.
        const { data: seen } = await supabase
          .from('merchant_news')
          .select('id')
          .eq('source_url', sourceUrl)
          .maybeSingle();
        if (seen) continue;

        if (!groq) continue;

        let extracted;
        try {
          extracted = await extractNewsWithGroq(groq, groqTextModel, title, snippet);
        } catch (aiError) {
          console.error(`News ingest: Groq extraction failed for "${sourceUrl}"`, aiError.message);
          continue;
        }

        processed += 1;

        const row = {
          source_url: sourceUrl,
          is_relevant: Boolean(extracted.isSubscriptionPriceNews),
          published_at: item.isoDate || item.pubDate || null
        };

        if (extracted.isSubscriptionPriceNews) {
          relevant += 1;
          row.merchant_name = extracted.merchantName;
          row.merchant_key = extracted.merchantName
            ? extracted.merchantName.trim().toLowerCase()
            : null;
          row.direction = extracted.direction;
          row.region = extracted.region;
          row.summary_uk = extracted.summaryUk;
        }

        const { error: insertError } = await supabase.from('merchant_news').insert(row);
        if (insertError) console.error('News ingest: insert failed', insertError.message);
      }
    }
  }

  console.log(`News ingest done: ${processed} checked with AI, ${relevant} relevant`);
  return { processed, relevant };
};

// Клієнт (src/lib/news.ts, LOOKBACK_DAYS) і так ніколи не показує новину
// старішу за 30 днів — рядок, який не влазить у це вікно, вже нікому не
// потрібен ні для показу, ні для дедупу (той самий article більше не
// з'явиться в майбутньому пошуку). NEWS_RETENTION_DAYS — той самий поріг,
// одна цифра, не дві межі, що можуть розійтись.
const NEWS_RETENTION_DAYS = 30;

/**
 * Видаляє з merchant_news рядки старіші за NEWS_RETENTION_DAYS. Для новин без
 * published_at (Google News іноді не дає дату) — вік рахуємо по created_at.
 */
const runNewsCleanup = async ({ supabase }) => {
  if (!supabase) {
    console.warn('News cleanup skipped: Supabase not configured');
    return { deleted: 0 };
  }

  const cutoff = new Date(Date.now() - NEWS_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const { error, count } = await supabase
    .from('merchant_news')
    .delete({ count: 'exact' })
    .or(`published_at.lt.${cutoff},and(published_at.is.null,created_at.lt.${cutoff})`);

  if (error) {
    console.error('News cleanup failed:', error.message);
    return { deleted: 0 };
  }

  console.log(`News cleanup done: ${count ?? 0} rows deleted (older than ${NEWS_RETENTION_DAYS}d)`);
  return { deleted: count ?? 0 };
};

module.exports = { runNewsIngest, runNewsCleanup };
