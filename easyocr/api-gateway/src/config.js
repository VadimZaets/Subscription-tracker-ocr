import 'dotenv/config';

const config = {
  port: parseInt(process.env.PORT, 10) || 3000,
  ocrEngineUrl: process.env.OCR_ENGINE_URL || 'http://ocr-engine:8000',
  maxFileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 10485760, // 10MB
  downloadTimeout: parseInt(process.env.DOWNLOAD_TIMEOUT, 10) || 30000, // 30 seconds
  ocrTimeout: parseInt(process.env.OCR_TIMEOUT, 10) || 60000, // 60 seconds
  defaultLanguage: process.env.DEFAULT_LANGUAGE || 'en',
  nodeEnv: process.env.NODE_ENV || 'production',
};

export default config;

