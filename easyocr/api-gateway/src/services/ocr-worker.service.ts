import { Worker, type Job } from "bullmq";
import { Storage } from "@google-cloud/storage";
import sharp from "sharp";

import logger from "../utils/logger";
import { performOcr } from "./ocr.service";
import { sendWebhook, type WebhookPayload } from "./worker-webhook.service";

interface OcrJobData {
  mediaId: string;
  gcsObjectName: string;
  bucketName?: string;
  mediaType: string;
  clientRequestId: string;
  language?: string;
}

export interface WorkerConfig {
  redisHost: string;
  redisPort: number;
  redisPassword?: string | undefined;
  gcpProjectId?: string | undefined;
  gcpKeyFile?: string | undefined;
  gcpCredentialsJson?: string | undefined;
  gcsBucket: string;
  webhookUrl?: string | undefined;
  webhookSecret?: string | undefined;
  defaultLanguage: string;
}

class OcrWorkerService {
  private worker: Worker | null = null;
  private storage: Storage;

  constructor(private workerConfig: WorkerConfig) {
    const storageOptions: {
      keyFilename?: string;
      credentials?: object;
      projectId?: string;
    } = {};

    if (workerConfig.gcpCredentialsJson) {
      try {
        storageOptions.credentials = JSON.parse(
          workerConfig.gcpCredentialsJson,
        ) as object;
      } catch {
        throw new Error("Invalid GCP_CREDENTIALS_JSON: must be valid JSON.");
      }
    } else if (workerConfig.gcpKeyFile) {
      storageOptions.keyFilename = workerConfig.gcpKeyFile;
    } else {
      throw new Error(
        "GCP credentials required: set GCP_CREDENTIALS_JSON or GCP_KEY_FILE.",
      );
    }

    if (workerConfig.gcpProjectId) {
      storageOptions.projectId = workerConfig.gcpProjectId;
    }

    this.storage = new Storage(storageOptions);
  }

  async start(): Promise<void> {
    const connection: {
      host: string;
      port: number;
      password?: string;
    } = {
      host: this.workerConfig.redisHost,
      port: this.workerConfig.redisPort,
    };

    if (this.workerConfig.redisPassword) {
      connection.password = this.workerConfig.redisPassword;
    }

    this.worker = new Worker<OcrJobData>(
      "ocr",
      async (job: Job<OcrJobData>) => this.processJob(job),
      {
        connection,
        concurrency: 3,
      },
    );

    this.worker.on("completed", (job: Job<OcrJobData>) => {
      logger.info(`OCR job ${job.id} completed`, {
        clientRequestId: job.data.clientRequestId,
        mediaId: job.data.mediaId,
        mediaType: job.data.mediaType,
      });
    });

    this.worker.on("failed", (job: Job<OcrJobData> | undefined, err: Error) => {
      logger.error(`OCR job ${job?.id} failed`, {
        clientRequestId: job?.data?.clientRequestId,
        mediaId: job?.data?.mediaId,
        mediaType: job?.data?.mediaType,
        error: err.message,
      });
    });

    logger.info("OCR worker started, consuming from 'ocr' queue", {
      redisHost: this.workerConfig.redisHost,
      redisPort: this.workerConfig.redisPort,
      concurrency: 3,
    });
  }

  private async processJob(job: Job<OcrJobData>): Promise<void> {
    const {
      gcsObjectName,
      bucketName,
      clientRequestId,
      mediaType,
      language,
      mediaId,
    } = job.data;

    try {
      logger.info("Processing OCR job", {
        jobId: job.id,
        clientRequestId,
        mediaId,
        gcsObjectName,
        mediaType,
      });

      const bucket = this.storage.bucket(
        bucketName || this.workerConfig.gcsBucket,
      );
      const [imageBuffer] = await bucket.file(gcsObjectName).download();

      logger.debug("Downloaded file from GCS for OCR", {
        size: imageBuffer.length,
        clientRequestId,
        mediaId,
      });

      const processedBuffer = await sharp(imageBuffer)
        .rotate()
        .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();

      logger.debug("Preprocessed image with sharp", {
        originalSize: imageBuffer.length,
        processedSize: processedBuffer.length,
        clientRequestId,
        mediaId,
      });

      const ocrLanguage = language || this.workerConfig.defaultLanguage;

      const ocrResult = await performOcr(processedBuffer, ocrLanguage);

      const text = (ocrResult.text || "").trim();

      logger.info("OCR processing completed", {
        textLength: text.length,
        clientRequestId,
        mediaId,
      });

      const payload: WebhookPayload = {
        clientRequestId,
        status: "COMPLETED",
        mediaType,
        transcript: text,
        language: ocrLanguage,
        gcsObjectName,
      };

      await sendWebhook(payload, {
        webhookUrl: this.workerConfig.webhookUrl,
        webhookSecret: this.workerConfig.webhookSecret,
      });

      logger.info("OCR webhook sent successfully", {
        clientRequestId,
        mediaId,
      });
    } catch (error) {
      const err = error as Error;

      logger.error("OCR job processing failed", {
        clientRequestId,
        mediaId,
        gcsObjectName,
        mediaType,
        error: err.message,
        stack: err.stack,
      });

      const payload: WebhookPayload = {
        clientRequestId,
        status: "FAILED",
        mediaType,
        errorMessage: err.message,
        gcsObjectName,
      };

      await sendWebhook(payload, {
        webhookUrl: this.workerConfig.webhookUrl,
        webhookSecret: this.workerConfig.webhookSecret,
      });

      throw error;
    }
  }

  async stop(): Promise<void> {
    if (this.worker) {
      logger.info("Stopping OCR worker...");
      await this.worker.close();
      logger.info("OCR worker stopped");
    }
  }
}

export default OcrWorkerService;
