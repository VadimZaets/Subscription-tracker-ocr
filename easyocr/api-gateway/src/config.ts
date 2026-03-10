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
  enableWorker: process.env.ENABLE_WORKER !== "false",
  redisHost: process.env.REDIS_HOST || "localhost",
  redisPort: Number.parseInt(process.env.REDIS_PORT ?? "", 10) || 6379,
  redisPassword: process.env.REDIS_PASSWORD,
  gcpProjectId: process.env.GCP_PROJECT_ID,
  gcpKeyFile: process.env.GCP_KEY_FILE || "/run/secrets/gcp_credentials",
  gcpCredentialsJson: process.env.GCP_CREDENTIALS_JSON,
  gcsBucket: process.env.GCS_BUCKET_NAME || "vizitka-media",
  webhookUrl: process.env.VIZITKA_WEBHOOK_URL,
  webhookSecret: process.env.WEBHOOK_SECRET,
} as const;

export type OcrGatewayConfig = typeof config;

export default config;
