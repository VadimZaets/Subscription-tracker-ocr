import { Router } from 'express';
import config from '../config.js';
import { validateOcrRequest, validateBatchOcrRequest } from '../middleware/validator.js';
import { downloadAndConvert } from '../services/image.service.js';
import { getSupportedLanguages, performOcr, performOcrBatch } from '../services/ocr.service.js';
import logger from '../utils/logger.js';

const router = Router();

const MAX_BATCH_SIZE = 2;

router.post('/ocr', validateOcrRequest, async (req, res, next) => {
  try {
    const { image_url, language = config.defaultLanguage } = req.body;

    logger.info('OCR request', {
      requestId: req.id,
      image_url,
      language,
    });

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

    logger.info('OCR completed', {
      requestId: req.id,
      textLength: response.text.length,
      linesCount: response.metadata.lines_count,
    });

    res.json(response);
  } catch (err) {
    next(err);
  }
});

router.post('/ocr/batch', validateBatchOcrRequest, async (req, res, next) => {
  try {
    const { image_urls, language = config.defaultLanguage } = req.body;

    if (image_urls.length > MAX_BATCH_SIZE) {
      return res.status(400).json({
        error: `Batch size exceeds maximum of ${MAX_BATCH_SIZE} images`,
        max_batch_size: MAX_BATCH_SIZE,
        received: image_urls.length,
      });
    }

    logger.info('Batch OCR request', {
      requestId: req.id,
      count: image_urls.length,
      language,
    });

    const startTime = Date.now();

    const downloadResults = await Promise.allSettled(
      image_urls.map(async (url, index) => {
        try {
          const { buffer, originalSize } = await downloadAndConvert(url);
          return { index, url, buffer, originalSize, success: true };
        } catch (err) {
          return { index, url, error: err.message, success: false };
        }
      }),
    );

    const successfulDownloads = [];
    const failedDownloads = [];

    downloadResults.forEach((result) => {
      if (result.status === 'fulfilled') {
        if (result.value.success) {
          successfulDownloads.push(result.value);
        } else {
          failedDownloads.push(result.value);
        }
      } else {
        failedDownloads.push({
          index: -1,
          error: result.reason?.message || 'Unknown download error',
          success: false,
        });
      }
    });

    let ocrResults = [];
    if (successfulDownloads.length > 0) {
      const buffers = successfulDownloads.map((d) => d.buffer);
      const batchResult = await performOcrBatch(buffers, language);

      ocrResults = batchResult.results.map((result, i) => {
        const download = successfulDownloads[i];
        return {
          index: download.index,
          url: download.url,
          success: result.success,
          ...(result.success
            ? {
                text: (result.result.text || '').trim(),
                lines: result.result.lines || [],
                metadata: {
                  image_size: download.originalSize,
                  processing_time: result.result.metadata?.processing_time,
                  lines_count: (result.result.lines || []).length,
                },
              }
            : { error: result.error }),
        };
      });
    }

    const allResults = [
      ...ocrResults,
      ...failedDownloads.map((d) => ({
        index: d.index,
        url: d.url,
        success: false,
        error: d.error,
      })),
    ].sort((a, b) => a.index - b.index);

    const totalTime = Date.now() - startTime;
    const successful = allResults.filter((r) => r.success).length;

    logger.info('Batch OCR completed', {
      requestId: req.id,
      successful,
      total: image_urls.length,
      totalTimeMs: totalTime,
    });

    res.json({
      batch_size: image_urls.length,
      successful,
      failed: image_urls.length - successful,
      total_time_ms: totalTime,
      language,
      results: allResults,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/languages', (req, res) => {
  const languages = getSupportedLanguages();
  res.json(languages);
});

export default router;

