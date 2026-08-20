const express = require('express');
const axios = require('axios');
const sharp = require('sharp');
const FormData = require('form-data');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const Groq = require('groq-sdk');

const app = express();

const PORT = process.env.PORT || 3000;
const TESSERACT_URL = process.env.TESSERACT_URL || 'http://tesseract:5000';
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

// Наш попередній розпізнавач (Tesseract, ~85% точності, лише сирий текст).
// Закоментовано: замінений на /subscription/analyze нижче — той не просто
// повертає текст, а одразу структуровані поля підписки.
// Щоб повернути — розкоментувати, і в docker-compose.yml підняти сервіс `tesseract`.
/*
app.post('/ocr', async (req, res) => {
  try {
    const { image_url, language = 'eng' } = req.body;

    // Cyrillic-only Tesseract models mangle Latin text (email / URL / phone).
    // Pair a Cyrillic language with eng so mixed-content business cards keep
    // both scripts accurate.
    const ocrLang = ['ukr', 'rus'].includes(language)
      ? `${language}+eng`
      : language;

    if (!image_url) {
      return res.status(400).json({
        error: 'Missing required parameter: image_url'
      });
    }

    try {
      new URL(image_url);
    } catch (error) {
      return res.status(400).json({
        error: 'Invalid URL format'
      });
    }

    console.log(`Processing OCR request for URL: ${image_url} (language: ${ocrLang})`);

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

    const imageBuffer = Buffer.from(imageResponse.data);
    console.log(`Downloaded image: ${imageBuffer.length} bytes`);

    let processedBuffer;
    try {
      // Preprocess for Tesseract, which is trained on dark text / light bg:
      // grayscale + contrast-normalize, invert light-on-dark cards, and upscale
      // small images so fine text stays legible.
      const base = sharp(imageBuffer).rotate();
      const meta = await base.clone().metadata();
      const stats = await base.clone().stats();
      const ch = stats.channels;
      const luma =
        ch.length >= 3
          ? (ch[0].mean + ch[1].mean + ch[2].mean) / 3
          : ch[0].mean;
      const isDark = luma < 110;

      let pipeline = base.grayscale().normalize();
      if (isDark) {
        pipeline = pipeline.negate();
      }
      if (meta.width && meta.width < 1500) {
        pipeline = pipeline.resize({ width: Math.round(meta.width * 2) });
      }
      processedBuffer = await pipeline.jpeg({ quality: 95 }).toBuffer();

      console.log(
        `Preprocessed image (luma=${Math.round(luma)}, inverted=${isDark}): ${processedBuffer.length} bytes`
      );
    } catch (conversionError) {
      console.error('Image conversion error:', conversionError.message);
      return res.status(400).json({
        error: 'Failed to process image',
        details: 'Unsupported or corrupted image format'
      });
    }

    const formData = new FormData();
    formData.append('file', processedBuffer, {
      filename: 'image.jpg',
      contentType: 'image/jpeg'
    });
    formData.append('lang', ocrLang);

    const ocrResponse = await axios.post(
      `${TESSERACT_URL}/ocr`,
      formData,
      {
        headers: {
          ...formData.getHeaders()
        },
        timeout: 60000
      }
    );

    console.log('Tesseract response:', JSON.stringify(ocrResponse.data));
    const extractedText = ocrResponse.data.text || ocrResponse.data.result || ocrResponse.data || '';

    res.json({
      text: extractedText.trim(),
      language: language,
      metadata: {
        image_size: imageBuffer.length,
        processed_at: new Date().toISOString()
      }
    });

    console.log(`OCR completed successfully. Text length: ${extractedText.length} characters`);

  } catch (error) {
    console.error('OCR processing error:', error.message);

    if (error.code === 'ECONNABORTED') {
      return res.status(504).json({
        error: 'Request timeout',
        details: 'Image download or OCR processing took too long'
      });
    }

    if (error.response) {
      console.error('Tesseract error response:', error.response.data);
      return res.status(error.response.status || 500).json({
        error: 'OCR service error',
        details: error.response.data || error.message
      });
    }

    if (error.code === 'ENOTFOUND' || error.code === 'ECONNREFUSED') {
      return res.status(503).json({
        error: 'Service unavailable',
        details: 'Cannot reach image URL or OCR engine'
      });
    }

    res.status(500).json({
      error: 'Internal server error',
      details: error.message
    });
  }
});
*/

// Схема відповіді: лише те, що фізично видно на фото. Домен свідомо НЕ входить
// сюди — це не читання, а пригадування з пам'яті моделі, і його варто питати
// тільки після того, як людина підтвердить ім'я мерчанта (може бути неточним
// після OCR/vision), окремим текстовим запитом на /merchant/domain.
const SUBSCRIPTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    merchantName: { type: 'string' },
    amount: { type: 'number' },
    currency: { type: 'string' },
    cycle: { type: 'string', enum: ['weekly', 'monthly', 'yearly', 'once'] },
    chargedAtDate: { type: ['string', 'null'] },
    confidence: { type: 'string', enum: ['high', 'low'] }
  },
  required: ['merchantName', 'amount', 'currency', 'cycle', 'chargedAtDate', 'confidence'],
  additionalProperties: false
};

const SUBSCRIPTION_PROMPT = `You are looking at a screenshot or photo of a paid subscription — an App Store/Play Store subscriptions screen, a receipt, a bank statement line, or an email confirmation.

Extract the subscription's merchant name, price amount, currency, billing cycle, and (if shown) the exact charge/order date, exactly as shown in the image.

If no date is visible or it is ambiguous, return null for chargedAtDate — never guess a date.

Respond with JSON matching the provided schema only, no extra commentary.`;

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
          { type: 'text', text: SUBSCRIPTION_PROMPT },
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
  properties: { domain: { type: ['string', 'null'] } },
  required: ['domain'],
  additionalProperties: false
};

const domainPrompt = (name) =>
  `What is the official website domain for the company or app named "${name}"? Reply with just the bare domain (e.g. netflix.com), no protocol or path. If you are not confident which company this is, or it's too obscure/ambiguous, return null — never guess. Respond with JSON matching the schema only.`;

const lookupDomainWithGroq = async (name) => {
  if (!groq) {
    const err = new Error('Groq is not configured');
    err.statusCode = 503;
    throw err;
  }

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
};

app.post('/merchant/domain', async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || typeof name !== 'string') {
      return res.status(400).json({ error: 'Missing required parameter: name' });
    }

    const parsed = await lookupDomainWithGroq(name);

    console.log(`Domain lookup for "${name}":`, JSON.stringify(parsed));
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
      ...parsed,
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

app.get('/languages', async (req, res) => {
  try {
    // Tesseract supported languages
    const languages = [
      { code: 'eng', name: 'English' },
      { code: 'spa', name: 'Spanish' },
      { code: 'fra', name: 'French' },
      { code: 'deu', name: 'German' },
      { code: 'rus', name: 'Russian' },
      { code: 'chi_sim', name: 'Chinese Simplified' },
      { code: 'chi_tra', name: 'Chinese Traditional' },
      { code: 'jpn', name: 'Japanese' },
      { code: 'kor', name: 'Korean' },
      { code: 'ara', name: 'Arabic' },
      { code: 'hin', name: 'Hindi' },
      { code: 'por', name: 'Portuguese' },
      { code: 'ita', name: 'Italian' },
      { code: 'pol', name: 'Polish' },
      { code: 'tur', name: 'Turkish' },
      { code: 'vie', name: 'Vietnamese' },
      { code: 'tha', name: 'Thai' },
      { code: 'nld', name: 'Dutch' }
    ];

    res.json({
      languages: languages,
      default: 'eng'
    });
  } catch (error) {
    res.status(500).json({
      error: 'Failed to fetch languages',
      details: error.message
    });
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

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});
