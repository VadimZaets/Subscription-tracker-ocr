import axios from 'axios';
import config from '../config.js';
import logger from '../utils/logger.js';
import FormData from 'form-data';

export async function performOcr(imageBuffer, language) {
  const formData = new FormData();
  formData.append('file', imageBuffer, {
    filename: 'image.jpg',
    contentType: 'image/jpeg',
  });
  formData.append('lang', language);

  logger.info(`Sending image to OCR engine (${config.ocrEngineUrl}) with lang: ${language}`);

  try {
    const response = await axios.post(
      `${config.ocrEngineUrl}/ocr`,
      formData,
      {
        headers: formData.getHeaders(),
        timeout: config.ocrTimeout,
      },
    );

    logger.info('OCR engine response received');
    logger.debug('OCR response:', JSON.stringify(response.data));

    return response.data;
  } catch (err) {
    logger.error('OCR engine error:', err.message);

    if (err.code === 'ECONNABORTED') {
      const timeoutError = new Error('OCR request timeout: image processing took too long');
      timeoutError.status = 504;
      throw timeoutError;
    }

    if (err.response) {
      const e = new Error('OCR service error');
      e.status = err.response.status || 500;
      e.details = err.response.data;
      throw e;
    }

    if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED') {
      const e = new Error('OCR engine unavailable: cannot reach OCR engine');
      e.status = 503;
      throw e;
    }

    throw err;
  }
}

export function getSupportedLanguages() {
  return {
    languages: [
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
      { code: 'ar', name: 'Arabic' },
    ],
    default: 'en',
    preloaded: ['en', 'uk', 'ru'],
    note: 'Preloaded languages have faster processing',
  };
}

