import axios from 'axios';
import sharp from 'sharp';
import config from '../config.js';
import logger from '../utils/logger.js';

export async function downloadAndConvert(imageUrl) {
  logger.info(`Downloading image from: ${imageUrl}`);

  const response = await axios.get(imageUrl, {
    responseType: 'arraybuffer',
    timeout: config.downloadTimeout,
    maxContentLength: config.maxFileSize,
    headers: {
      'User-Agent': 'OCR-Service/1.0',
    },
  });

  const originalBuffer = Buffer.from(response.data);
  logger.info(`Downloaded image: ${originalBuffer.length} bytes`);

  try {
    const processedBuffer = await sharp(originalBuffer)
      .rotate()
      .jpeg({ quality: 90 })
      .toBuffer();

    logger.info(`Converted to JPEG: ${processedBuffer.length} bytes`);

    return {
      buffer: processedBuffer,
      originalSize: originalBuffer.length,
    };
  } catch (err) {
    logger.error('Image conversion error:', err.message);
    const error = new Error('Failed to process image: unsupported or corrupted image format');
    error.status = 400;
    throw error;
  }
}


