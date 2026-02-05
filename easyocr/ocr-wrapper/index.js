const express = require('express');
const axios = require('axios');
const sharp = require('sharp');
const FormData = require('form-data');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');

const app = express();

const PORT = process.env.PORT || 3000;
const OCR_ENGINE_URL = process.env.OCR_ENGINE_URL || 'http://ocr-engine:8000';
const MAX_FILE_SIZE = parseInt(process.env.MAX_FILE_SIZE) || 10485760; // 10MB
const DOWNLOAD_TIMEOUT = parseInt(process.env.DOWNLOAD_TIMEOUT) || 30000; // 30 seconds

app.use(compression());
app.use(cors());
app.use(express.json({ limit: '1mb' }));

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
    uptime: process.uptime()
  });
});

app.post('/ocr', async (req, res) => {
  try {
    const { image_url, language = 'eng' } = req.body;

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

    console.log(`Processing OCR request for URL: ${image_url} (language: ${language})`);

    const imageResponse = await axios.get(image_url, {
      responseType: 'arraybuffer',
      timeout: DOWNLOAD_TIMEOUT,
      maxContentLength: MAX_FILE_SIZE,
      headers: {
        'User-Agent': 'OCR-Service/1.0'
      }
    });

    const imageBuffer = Buffer.from(imageResponse.data);
    console.log(`Downloaded image: ${imageBuffer.length} bytes`);

    let processedBuffer;
    try {
      processedBuffer = await sharp(imageBuffer)
        .rotate()
        .jpeg({ quality: 90 })
        .toBuffer();
      
      console.log(`Converted image to JPEG: ${processedBuffer.length} bytes`);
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
    formData.append('lang', language);

    const ocrResponse = await axios.post(
      `${OCR_ENGINE_URL}/ocr`,
      formData,
      {
        headers: {
          ...formData.getHeaders()
        },
        timeout: 60000 
      }
    );

    console.log('OCR Engine response:', JSON.stringify(ocrResponse.data));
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
      console.error('OCR Engine error response:', error.response.data);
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

app.get('/languages', async (req, res) => {
  try {
    // EasyOCR supported languages (preloaded: en, uk, ru)
    const languages = [
      { code: 'en', name: 'English' },
      { code: 'uk', name: 'Ukrainian' },
      { code: 'ru', name: 'Russian' },
      { code: 'ch', name: 'Chinese Simplified' },
      { code: 'ch_tra', name: 'Chinese Traditional' },
      { code: 'fr', name: 'French' },
      { code: 'de', name: 'German' },
      { code: 'es', name: 'Spanish' },
      { code: 'it', name: 'Italian' },
      { code: 'pt', name: 'Portuguese' },
      { code: 'pl', name: 'Polish' },
      { code: 'ja', name: 'Japanese' },
      { code: 'ko', name: 'Korean' },
      { code: 'ar', name: 'Arabic' }
    ];

    res.json({
      languages: languages,
      default: 'en',
      preloaded: ['en', 'uk', 'ru'],
      note: 'Preloaded languages have faster processing'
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
  console.log(`OCR Engine URL: ${OCR_ENGINE_URL}`);
  console.log(`Max file size: ${MAX_FILE_SIZE} bytes`);
  console.log(`Download timeout: ${DOWNLOAD_TIMEOUT}ms`);
  console.log(`Using EasyOCR - 80-90% accuracy for business cards`);
});

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully');
  process.exit(0);
});
