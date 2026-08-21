const express = require('express');
const axios = require('axios');
const sharp = require('sharp');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const Groq = require('groq-sdk');
const cron = require('node-cron');
const { supabase, normalizeMerchantName } = require('./supabaseClient');
const { runNewsIngest, runNewsCleanup } = require('./newsIngest');
const { runFxRatesSync } = require('./fxRates');

const app = express();

const PORT = process.env.PORT || 3000;
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE) || 10485760; // 10MB
const DOWNLOAD_TIMEOUT = parseInt(process.env.DOWNLOAD_TIMEOUT) || 30000; // 30 seconds

const GROQ_API_KEY = process.env.GROQ_API_KEY;
// Llama 3.3 70B / Llama 4 Scout зникли з Groq (перевірено живим API, не з
// пам'яті) — станом на зараз єдина vision-модель на Groq: qwen/qwen3.6-27b
// (27B, мультимодальна). Той самий контекст обслуговує й текстовий домен-пошук.
const GROQ_VISION_MODEL = process.env.GROQ_VISION_MODEL || 'qwen/qwen3.6-27b';
const GROQ_TEXT_MODEL = process.env.GROQ_TEXT_MODEL || 'qwen/qwen3.6-27b';
const groq = GROQ_API_KEY ? new Groq({ apiKey: GROQ_API_KEY }) : null;

app.use(helmet());
app.use(compression());
app.use(cors());
// 15mb: base64 adds ~33% over raw bytes, MAX_FILE_SIZE is 10MB.
app.use(express.json({ limit: '15mb' }));

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.path} - ${res.statusCode} - ${duration}ms`);
  });
  next();
});

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'ocr-api',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    groqConfigured: Boolean(groq)
  });
});

// Схема відповіді: лише те, що фізично видно на фото. Домен свідомо НЕ входить
// сюди — це не читання, а пригадування з пам'яті моделі, і його варто питати
// тільки після того, як людина підтвердить ім'я мерчанта (може бути неточним
// після OCR/vision), окремим текстовим запитом на /merchant/domain.
// Масив, а не один об'єкт — фото може бути і одиночним чеком (1 елемент), і
// скріншотом "Підписки" App/Play Store з кількома рядками одразу.
const SUBSCRIPTION_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    merchantName: { type: 'string' },
    // На батч-екранах (Підписки App Store) ціна чи валюта деяких рядків іноді не
    // читається (обрізана, закрита іконкою) — null тут чесніше за вигадану цифру.
    amount: { type: ['number', 'null'] },
    currency: { type: ['string', 'null'] },
    cycle: { type: 'string', enum: ['weekly', 'monthly', 'yearly', 'once'] },
    chargedAtDate: { type: ['string', 'null'] },
    // Найближча категорія за родом діяльності мерчанта — client-side каталог
    // (merchants.catalog.ts) покриває лише ~40 відомих брендів, а категорію
    // хочемо мати для будь-якого розпізнаного мерчанта, не тільки для них.
    category: { type: 'string', enum: ['streaming', 'software', 'fitness', 'games', 'cloud', 'other'] },
    confidence: { type: 'string', enum: ['high', 'low'] }
  },
  required: ['merchantName', 'amount', 'currency', 'cycle', 'chargedAtDate', 'category', 'confidence'],
  additionalProperties: false
};

const SUBSCRIPTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    subscriptions: { type: 'array', items: SUBSCRIPTION_ITEM_SCHEMA }
  },
  required: ['subscriptions'],
  additionalProperties: false
};

const SUBSCRIPTION_PROMPT = () => {
  const today = new Date().toISOString().slice(0, 10);
  return `You are looking at a photo that MIGHT show one or more paid subscriptions — this could be a single receipt/bank statement line/email confirmation (one subscription), or an App Store/Play Store "Subscriptions" screen listing several subscriptions at once. Today's date is ${today} — use it only to infer the year when a visible date shows day+month but no year (e.g. a renewal date screen never shows the year); never use it to guess a date that isn't shown at all.

First decide whether the image actually shows a subscription/receipt/invoice/order confirmation at all. If it shows something unrelated (a product, a person, a random object, a screenshot of something else, an unreadable/blank image, etc.), return an EMPTY "subscriptions" array — do not invent a subscription from unrelated content.

For EACH subscription visible in the image, extract:
- merchantName: exactly as shown.
- amount: the plain numeric price, with no currency symbol. If the price for this specific item is not legible or not shown, return null — never guess or reuse another item's price.
- currency: ISO 4217 code (e.g. USD, EUR, UAH) inferred from the visible symbol. If not legible, return null.
- cycle: the billing cycle if stated or clearly implied; "monthly" if not stated but this looks like a recurring subscription.
- chargedAtDate: the charge/renewal/order date, normalized STRICTLY to YYYY-MM-DD (never a localized string like "19 серпня" or "Aug 19"). If no date is visible or it is ambiguous for this item, return null — never guess a date.
- category: pick the single best fit for the merchant from this fixed set: "streaming" (video/music/media subscriptions like Netflix, Spotify, YouTube Premium), "software" (SaaS, productivity, AI tools, developer tools), "fitness" (gyms, workout apps, health), "games" (gaming subscriptions/platforms), "cloud" (cloud storage/hosting), "other" (anything that doesn't clearly fit the above, or if you're unsure). Never leave this out — "other" is always a safe fallback.
- confidence: "high" only if merchantName and amount are both read directly and unambiguously.

Respond with JSON matching the provided schema only (a "subscriptions" array — one entry per subscription found), no extra commentary.`;
};

const analyzeWithGroq = async (imageBase64) => {
  if (!groq) {
    const err = new Error('Groq is not configured');
    err.statusCode = 503;
    err.details = 'Set GROQ_API_KEY in .env (see https://console.groq.com/keys)';
    throw err;
  }

  const response = await groq.chat.completions.create({
    model: GROQ_VISION_MODEL,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: SUBSCRIPTION_PROMPT() },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } }
        ]
      }
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'subscription', strict: true, schema: SUBSCRIPTION_JSON_SCHEMA }
    },
    // qwen3.6-27b — thinking-модель за замовчуванням: пише величезний <think>
    // блок перед відповіддю, і це ламає строгий json_schema-режим повністю
    // (400 json_validate_failed). 'none' вимикає reasoning — лише для цієї моделі.
    reasoning_effort: 'none'
  });

  return { parsed: JSON.parse(response.choices[0].message.content), model: GROQ_VISION_MODEL };
};

// Текстовий (без картинки) пошук домену за назвою мерчанта — окремо від
// /subscription/analyze, бо кодування зображення в токени й є головною причиною
// повільності vision-запитів; текстовий запит на порядок швидший і, на відміну
// від vision-виклику, кешується за іменем мерчанта.
const DOMAIN_JSON_SCHEMA = {
  type: 'object',
  properties: {
    domain: { type: ['string', 'null'] },
    // Пряма сторінка керування/скасування підписки в самого мерчанта (не App
    // Store) — той самий "ніколи не вигадуй" принцип, що й для домену: краще
    // null, ніж неробочий чи вигаданий лінк.
    cancelUrl: { type: ['string', 'null'] }
  },
  required: ['domain', 'cancelUrl'],
  additionalProperties: false
};

const domainPrompt = (name) =>
  `For the company or app named "${name}", provide two things:
1. domain: the official website domain (e.g. netflix.com), no protocol or path. Return null if you are not confident which company this is, or it's too obscure/ambiguous — never guess.
2. cancelUrl: the direct, official URL where a user manages/cancels this specific subscription on the company's OWN website (not an app store, not a generic help article) — e.g. https://www.netflix.com/cancelplan. Return null if you don't know this exact URL with confidence, if the subscription can only be managed inside a mobile app with no web page, or if you're not sure it's still correct — never guess or invent a plausible-looking URL.
Respond with JSON matching the schema only.`;

// qwen3.6-27b іноді ламає навіть strict json_schema-режим і повертає об'єкт
// без обов'язкового поля (напр. лише {"cancelUrl": "..."} без "domain") —
// Groq сам відхиляє це як 400 json_validate_failed. Це рідкісна флакі-помилка
// моделі, не системна — один ретрай зазвичай проходить з тим самим промптом.
const lookupDomainWithGroq = async (name, attempt = 1) => {
  if (!groq) {
    const err = new Error('Groq is not configured');
    err.statusCode = 503;
    throw err;
  }

  try {
    const response = await groq.chat.completions.create({
      model: GROQ_TEXT_MODEL,
      messages: [{ role: 'user', content: domainPrompt(name) }],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'domain', strict: true, schema: DOMAIN_JSON_SCHEMA }
      },
      // Той самий фікс, що й у analyzeWithGroq — див. коментар там.
      reasoning_effort: 'none'
    });

    return JSON.parse(response.choices[0].message.content);
  } catch (error) {
    // Форма помилки в groq-sdk вкладена (error.error.error.code), і не
    // задокументована офіційно — перевіряємо по тексту повідомлення, це
    // стабільніше за припущення про точну глибину вкладеності.
    const isSchemaValidationError = /json_validate_failed/.test(error?.message ?? '');
    if (attempt < 2 && isSchemaValidationError) {
      console.warn(`Domain lookup for "${name}": schema validation failed, retrying`);
      return lookupDomainWithGroq(name, attempt + 1);
    }
    throw error;
  }
};

app.post('/merchant/domain', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || typeof name !== 'string') {
      return res.status(400).json({ error: 'Missing required parameter: name' });
    }

    const key = normalizeMerchantName(name);

    if (supabase) {
      const { data: cached } = await supabase
        .from('merchants')
        .select('domain, cancel_url')
        .eq('name', key)
        .maybeSingle();

      if (cached) {
        console.log(`Domain lookup for "${name}": cache hit`);
        return res.json({ domain: cached.domain, cancelUrl: cached.cancel_url });
      }
    }

    const parsed = await lookupDomainWithGroq(name);
    console.log(`Domain lookup for "${name}":`, JSON.stringify(parsed));

    if (supabase) {
      // Пишемо навіть коли cancelUrl вийшов null — щоб рядок був видимий для
      // ручного дозаповнення (select * where cancel_url is null) і щоб більше
      // не питати AI про той самий мерчант.
      const { error: upsertError } = await supabase
        .from('merchants')
        .upsert(
          {
            name: key,
            display_name: name,
            domain: parsed.domain,
            cancel_url: parsed.cancelUrl,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'name' }
        );
      if (upsertError) console.error('Merchant cache upsert error:', upsertError.message);
    }

    res.json(parsed);
  } catch (error) {
    console.error('Domain lookup error:', error.message);
    res.status(error.statusCode || 500).json({ error: 'Domain lookup failed', details: error.message });
  }
});

app.post('/subscription/analyze', async (req, res) => {
  try {
    const { image_url, image_base64 } = req.body;

    if (!image_url && !image_base64) {
      return res.status(400).json({
        error: 'Missing required parameter: image_url or image_base64'
      });
    }

    let imageBuffer;

    if (image_base64) {
      // Мобільний додаток шле фото напряму — воно локальне, ніде не захостене,
      // і ми свідомо не зберігаємо картинки на диску. base64 обходить це геть.
      imageBuffer = Buffer.from(image_base64, 'base64');
      if (imageBuffer.length > MAX_FILE_SIZE) {
        return res.status(413).json({ error: 'Image too large' });
      }
      console.log(`Received inline image: ${imageBuffer.length} bytes`);
    } else {
      try {
        new URL(image_url);
      } catch (error) {
        return res.status(400).json({
          error: 'Invalid URL format'
        });
      }

      console.log(`Processing subscription analysis for URL: ${image_url}`);

      const imageResponse = await axios.get(image_url, {
        responseType: 'arraybuffer',
        timeout: DOWNLOAD_TIMEOUT,
        maxContentLength: MAX_FILE_SIZE,
        // Без цього axios ловить проксі докера/хоста (напр. Docker Desktop) і
        // отримує від нього 400 замість самого зображення.
        proxy: false,
        headers: {
          'User-Agent': 'OCR-Service/1.0'
        }
      });

      imageBuffer = Buffer.from(imageResponse.data);
      console.log(`Downloaded image: ${imageBuffer.length} bytes`);
    }

    let normalizedBuffer;
    try {
      // Normalize to JPEG regardless of source format (also handles HEIC/HEIF from
      // iPhone). Vision-модель кодує зображення в токени пропорційно роздільності —
      // це головний важіль швидкості інференсу (не лише upload). 1024px — ще
      // читабельно для тексту/лого чека, але помітно менше токенів за 1280px.
      normalizedBuffer = await sharp(imageBuffer)
        .rotate()
        .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
    } catch (conversionError) {
      console.error('Image conversion error:', conversionError.message);
      return res.status(400).json({
        error: 'Failed to process image',
        details: 'Unsupported or corrupted image format'
      });
    }

    const imageBase64 = normalizedBuffer.toString('base64');
    const { parsed, model } = await analyzeWithGroq(imageBase64);

    console.log('groq result:', JSON.stringify(parsed));

    res.json({
      subscriptions: parsed.subscriptions,
      metadata: {
        image_size: imageBuffer.length,
        provider: 'groq',
        model,
        processed_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Subscription analysis error:', error.message);

    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message, details: error.details });
    }

    if (error.code === 'ECONNABORTED') {
      return res.status(504).json({
        error: 'Request timeout',
        details: 'Image download or model processing took too long'
      });
    }

    if (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED') {
      return res.status(503).json({
        error: 'Service unavailable',
        details: 'Cannot reach image URL'
      });
    }

    res.status(500).json({
      error: 'Internal server error',
      details: error.message
    });
  }
});

app.post('/news/ingest', async (req, res) => {
  try {
    const result = await runNewsIngest({ groq, supabase, groqTextModel: GROQ_TEXT_MODEL });
    res.json(result);
  } catch (error) {
    console.error('News ingest error:', error.message);
    res.status(500).json({ error: 'News ingest failed', details: error.message });
  }
});

app.post('/news/cleanup', async (req, res) => {
  try {
    const result = await runNewsCleanup({ supabase });
    res.json(result);
  } catch (error) {
    console.error('News cleanup error:', error.message);
    res.status(500).json({ error: 'News cleanup failed', details: error.message });
  }
});

app.post('/fx/sync', async (req, res) => {
  try {
    const result = await runFxRatesSync({ supabase });
    res.json(result);
  } catch (error) {
    console.error('FX rates sync error:', error.message);
    res.status(500).json({ error: 'FX rates sync failed', details: error.message });
  }
});

app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    message: `Route ${req.method} ${req.path} not found`
  });
});

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    details: err.message
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`OCR API wrapper running on port ${PORT}`);
  console.log(`Max file size: ${MAX_FILE_SIZE} bytes`);
  console.log(`Download timeout: ${DOWNLOAD_TIMEOUT}ms`);
  console.log(
    groq
      ? `Using Groq (${GROQ_VISION_MODEL}) for /subscription/analyze`
      : 'WARNING: GROQ_API_KEY not set — /subscription/analyze will return 503'
  );
});

// Раз на день за замовчуванням — конфігуровано через NEWS_CRON_SCHEDULE.
// Сервіс живе в Docker Compose на Mac розробника (не 24/7 VPS), тож крон
// реально спрацьовує лише поки контейнер запущений — той самий компроміс,
// що й для решти сервісу.
const NEWS_CRON_SCHEDULE = process.env.NEWS_CRON_SCHEDULE || '0 9 * * *';
if (cron.validate(NEWS_CRON_SCHEDULE)) {
  cron.schedule(NEWS_CRON_SCHEDULE, async () => {
    console.log('News ingest: cron tick');
    try {
      await runNewsIngest({ groq, supabase, groqTextModel: GROQ_TEXT_MODEL });
      await runNewsCleanup({ supabase });
    } catch (error) {
      console.error('News ingest/cleanup: cron run failed', error.message);
    }
  });
  console.log(`News ingest scheduled: "${NEWS_CRON_SCHEDULE}"`);
} else {
  console.error(`Invalid NEWS_CRON_SCHEDULE "${NEWS_CRON_SCHEDULE}" — news ingest not scheduled`);
}

const FX_CRON_SCHEDULE = process.env.FX_CRON_SCHEDULE || '0 15 * * *';
if (cron.validate(FX_CRON_SCHEDULE)) {
  cron.schedule(FX_CRON_SCHEDULE, () => {
    console.log('FX rates sync: cron tick');
    runFxRatesSync({ supabase }).catch((error) =>
      console.error('FX rates sync: cron run failed', error.message)
    );
  });
  console.log(`FX rates sync scheduled: "${FX_CRON_SCHEDULE}"`);
} else {
  console.error(`Invalid FX_CRON_SCHEDULE "${FX_CRON_SCHEDULE}" — FX sync not scheduled`);
}

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});
