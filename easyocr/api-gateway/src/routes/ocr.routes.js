import { Router } from 'express';
import config from '../config.js';
import { validateOcrRequest } from '../middleware/validator.js';
import { downloadAndConvert } from '../services/image.service.js';
import { getSupportedLanguages, performOcr } from '../services/ocr.service.js';
import logger from '../utils/logger.js';

const router = Router();

router.post('/ocr', validateOcrRequest, async (req, res, next) => {
  try {
    const { image_url, language = config.defaultLanguage } = req.body;

    logger.info(`OCR request for URL: ${image_url} (language: ${language})`);

    const { buffer, originalSize } = await downloadAndConvert(image_url);

    const ocrResult = await performOcr(buffer, language);

    const response = {
      text: (ocrResult.text || '').trim(),
      language,
      lines: ocrResult.lines || [],
      metadata: {
        image_size: originalSize,
        processing_time: ocrResult.metadata?.processing_time,
        lines_count: (ocrResult.lines || []).length,
        engine: ocrResult.metadata?.engine || 'EasyOCR',
        processed_at: new Date().toISOString(),
      },
    };

    logger.info(
      `OCR completed. Text length: ${response.text.length} chars, ` +
        `${response.metadata.lines_count} lines`,
    );

    res.json(response);
  } catch (err) {
    next(err);
  }
});

router.get('/languages', (req, res) => {
  const languages = getSupportedLanguages();
  res.json(languages);
});

export default router;

