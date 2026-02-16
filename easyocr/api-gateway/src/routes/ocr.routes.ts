import { Router } from "express";
import type { Request, Response, NextFunction } from "express";

import config from "../config";
import {
  validateOcrRequest,
  validateBatchOcrRequest,
} from "../middleware/validator";
import { downloadAndConvert } from "../services/image.service";
import {
  getSupportedLanguages,
  performOcr,
  performOcrBatch,
} from "../services/ocr.service";
import logger from "../utils/logger";

interface RequestWithId<TBody = unknown> extends Request {
  id?: string;
  body: TBody;
}

interface OcrRequestBody {
  image_url: string;
  language?: string;
}

interface BatchOcrRequestBody {
  image_urls: string[];
  language?: string;
}

const router = Router();

const MAX_BATCH_SIZE = 2;

router.post(
  "/ocr",
  validateOcrRequest,
  async (
    req: RequestWithId<OcrRequestBody>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { image_url, language = config.defaultLanguage } = req.body;

      logger.info("OCR request", {
        requestId: req.id,
        image_url,
        language,
      });

      const { buffer, originalSize } = await downloadAndConvert(image_url);

      const ocrResult = await performOcr(buffer, language);

      const response = {
        text: (ocrResult.text || "").trim(),
        language,
        lines: ocrResult.lines || [],
        metadata: {
          image_size: originalSize,
          processing_time: ocrResult.metadata?.processing_time,
          lines_count: (ocrResult.lines || []).length,
          engine: ocrResult.metadata?.engine || "EasyOCR",
          processed_at: new Date().toISOString(),
        },
      };

      logger.info("OCR completed", {
        requestId: req.id,
        textLength: response.text.length,
        linesCount: response.metadata.lines_count,
      });

      res.json(response);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/ocr/batch",
  validateBatchOcrRequest,
  async (
    req: RequestWithId<BatchOcrRequestBody>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const { image_urls, language = config.defaultLanguage } = req.body;

      if (image_urls.length > MAX_BATCH_SIZE) {
        return res.status(400).json({
          error: `Batch size exceeds maximum of ${MAX_BATCH_SIZE} images`,
          max_batch_size: MAX_BATCH_SIZE,
          received: image_urls.length,
        });
      }

      logger.info("Batch OCR request", {
        requestId: req.id,
        count: image_urls.length,
        language,
      });

      const startTime = Date.now();

      const downloadResults = await Promise.allSettled(
        image_urls.map(async (url, index) => {
          try {
            const { buffer, originalSize } = await downloadAndConvert(url);
            return { index, url, buffer, originalSize, success: true as const };
          } catch (err: unknown) {
            const errorMessage =
              err instanceof Error ? err.message : String(err);

            return {
              index,
              url,
              error: errorMessage,
              success: false as const,
            };
          }
        }),
      );

      const successfulDownloads: Array<{
        index: number;
        url: string;
        buffer: Buffer;
        originalSize: number;
        success: true;
      }> = [];
      const failedDownloads: Array<{
        index: number;
        url?: string;
        error: string;
        success: false;
      }> = [];

      downloadResults.forEach((result) => {
        if (result.status === "fulfilled") {
          if (result.value.success) {
            successfulDownloads.push(result.value);
          } else {
            failedDownloads.push(result.value);
          }
        } else {
          failedDownloads.push({
            index: -1,
            error:
              (result.reason && result.reason.message) ||
              "Unknown download error",
            success: false as const,
          });
        }
      });

      type BatchOcrItem = {
        index: number;
        url?: string | undefined;
        success: boolean;
        text?: string;
        lines?: unknown[];
        metadata?: {
          image_size: number;
          processing_time?: number | undefined;
          lines_count?: number | undefined;
        };
        error?: string | undefined;
      };

      let ocrResults: BatchOcrItem[] = [];
      if (successfulDownloads.length > 0) {
        const buffers = successfulDownloads.map((d) => d.buffer);
        const batchResult = await performOcrBatch(buffers, language);

        ocrResults = batchResult.results.map((result, i) => {
          const download = successfulDownloads[i];
          if (!download) {
            return {
              index: i,
              url: undefined,
              success: false,
              error: "Mismatched batch OCR result / download list",
            };
          }

          return {
            index: download.index,
            url: download.url,
            success: result.success,
            ...(result.success
              ? {
                  text: (result.result?.text || "").trim(),
                  lines: result.result?.lines || [],
                  metadata: {
                    image_size: download.originalSize,
                    processing_time: result.result?.metadata?.processing_time,
                    lines_count: (result.result?.lines || []).length,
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

      logger.info("Batch OCR completed", {
        requestId: req.id,
        total: allResults.length,
        successful,
        failed: allResults.length - successful,
        totalTime,
      });

      res.json({
        results: allResults,
        summary: {
          total: allResults.length,
          successful,
          failed: allResults.length - successful,
          total_time_ms: totalTime,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/languages",
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const languages = await getSupportedLanguages();
      res.json(languages);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
