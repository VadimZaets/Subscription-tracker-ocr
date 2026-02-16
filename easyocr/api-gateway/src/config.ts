import "dotenv/config";

const config = {
  port: Number.parseInt(process.env.PORT ?? "", 10) || 3000,
  ocrEngineUrl: process.env.OCR_ENGINE_URL || "http://ocr-engine:8000",
  maxFileSize:
    Number.parseInt(process.env.MAX_FILE_SIZE ?? "", 10) || 10 * 1024 * 1024, // 10MB
  downloadTimeout:
    Number.parseInt(process.env.DOWNLOAD_TIMEOUT ?? "", 10) || 30000, // 30 seconds
  ocrTimeout: Number.parseInt(process.env.OCR_TIMEOUT ?? "", 10) || 60000, // 60 seconds
  defaultLanguage: process.env.DEFAULT_LANGUAGE || "en",
  nodeEnv: process.env.NODE_ENV || "staging",
} as const;

export type OcrGatewayConfig = typeof config;

export default config;
