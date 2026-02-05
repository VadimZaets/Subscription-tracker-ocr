import axios from 'axios';
import sharp from 'sharp';
import config from '../config.js';
import logger from '../utils/logger.js';

export async function downloadAndConvert(imageUrl) {
  logger.info(`Downloading image from: ${imageUrl}`);

  let response;
  try {
    response = await axios.get(imageUrl, {
      responseType: 'arraybuffer',
      timeout: config.downloadTimeout,
      maxContentLength: config.maxFileSize,
      headers: {
        'User-Agent': 'OCR-Service/1.0',
      },
    });
  } catch (err) {
    logger.error('Image download error:', err.message);
    const e = new Error(
      err.response?.data
        ? 'Failed to download image'
        : err.code === 'ECONNABORTED'
          ? 'Image download timeout'
          : 'Failed to download image: unable to reach URL',
    );
    e.name = 'ImageDownloadError';
    e.status = err.response?.status ?? (err.code === 'ECONNABORTED' ? 504 : 502);
    const data = err.response?.data;
    e.details =
      data != null && typeof data === 'object' && !Buffer.isBuffer(data) && !ArrayBuffer.isView(data)
        ? data
        : err.response?.status
          ? { statusCode: err.response.status }
          : null;
    throw e;
  }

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
    error.name = 'ImageConversionError';
    error.status = 400;
    throw error;
  }
}