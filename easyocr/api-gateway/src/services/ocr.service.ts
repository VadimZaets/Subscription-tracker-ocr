import axios, { AxiosError } from "axios";
import http from "http";
import https from "https";
import FormData from "form-data";

import config from "../config";
import logger from "../utils/logger";

const httpAgent = new http.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 20,
  maxFreeSockets: 10,
});

const httpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 20,
  maxFreeSockets: 10,
});

const ocrClient = axios.create({
  baseURL: config.ocrEngineUrl,
  timeout: config.ocrTimeout,
  httpAgent,
  httpsAgent,
  decompress: true,
  maxContentLength: 10 * 1024 * 1024,
  maxBodyLength: 10 * 1024 * 1024,
});

export interface OcrEngineResult {
  text?: string;
  lines?: unknown[];
  metadata?: {
    processing_time?: number;
    engine?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface OcrBatchEngineResult {
  batch_size: number;
  successful: number;
  results: Array<{
    success: boolean;
    result?: OcrEngineResult;
    error?: string;
  }>;
  [key: string]: unknown;
}

type OcrError = Error & {
  name: string;
  status?: number;
  details?: unknown;
};

export async function performOcr(
  imageBuffer: Buffer,
  language: string,
): Promise<OcrEngineResult> {
  const formData = new FormData();
  formData.append("file", imageBuffer, {
    filename: "image.jpg",
    contentType: "image/jpeg",
  });
  formData.append("lang", language);

  logger.info(
    `Sending image to OCR engine (${config.ocrEngineUrl}) with lang: ${language}`,
  );

  try {
    const response = await ocrClient.post<OcrEngineResult>("/ocr", formData, {
      headers: formData.getHeaders(),
    });

    logger.info("OCR engine response received");
    logger.debug("OCR response:", JSON.stringify(response.data));

    return response.data;
  } catch (err: unknown) {
    const axErr = err as AxiosError<unknown> & {
      code?: string;
      response?: { status?: number; data?: unknown };
    };

    logger.error("OCR engine error:", axErr.message ?? String(err));

    if (axErr.code === "ECONNABORTED") {
      const timeoutError: OcrError = new Error(
        "OCR request timeout: image processing took too long",
      );
      timeoutError.name = "OcrTimeoutError";
      timeoutError.status = 504;
      throw timeoutError;
    }

    if (axErr.response) {
      const e: OcrError = new Error("OCR service error");
      e.name = "OcrServiceError";
      e.status = axErr.response.status || 500;
      e.details = axErr.response.data;
      throw e;
    }

    if (axErr.code === "ENOTFOUND" || axErr.code === "ECONNREFUSED") {
      const e: OcrError = new Error(
        "OCR engine unavailable: cannot reach OCR engine",
      );
      e.name = "OcrUnavailable";
      e.status = 503;
      throw e;
    }

    throw axErr;
  }
}

export async function performOcrBatch(
  imageBuffers: Buffer[],
  language: string,
): Promise<OcrBatchEngineResult> {
  const formData = new FormData();

  imageBuffers.forEach((buffer, index) => {
    formData.append("files", buffer, {
      filename: `image_${index}.jpg`,
      contentType: "image/jpeg",
    });
  });
  formData.append("lang", language);

  logger.info(
    `Sending batch of ${imageBuffers.length} images to OCR engine with lang: ${language}`,
  );

  try {
    const response = await ocrClient.post<OcrBatchEngineResult>(
      "/ocr/batch",
      formData,
      {
        headers: formData.getHeaders(),
        timeout: config.ocrTimeout * Math.min(imageBuffers.length, 5),
      },
    );

    logger.info(
      `Batch OCR completed: ${response.data.successful}/${response.data.batch_size} successful`,
    );

    return response.data;
  } catch (err: unknown) {
    const axErr = err as AxiosError<unknown> & {
      code?: string;
      response?: { status?: number; data?: unknown };
    };

    logger.error("Batch OCR engine error:", axErr.message ?? String(err));

    if (axErr.code === "ECONNABORTED") {
      const timeoutError: OcrError = new Error("Batch OCR request timeout");
      timeoutError.name = "OcrTimeoutError";
      timeoutError.status = 504;
      throw timeoutError;
    }

    if (axErr.response) {
      const e: OcrError = new Error("Batch OCR service error");
      e.name = "OcrServiceError";
      e.status = axErr.response.status || 500;
      e.details = axErr.response.data;
      throw e;
    }

    if (axErr.code === "ENOTFOUND" || axErr.code === "ECONNREFUSED") {
      const e: OcrError = new Error("OCR engine unavailable");
      e.name = "OcrUnavailable";
      e.status = 503;
      throw e;
    }

    throw axErr;
  }
}

export function getSupportedLanguages() {
  return {
    languages: [
      { code: "en", name: "English" },
      { code: "uk", name: "Ukrainian" },
      { code: "ru", name: "Russian" },
      { code: "ch", name: "Chinese Simplified" },
      { code: "ch_tra", name: "Chinese Traditional" },
      { code: "fr", name: "French" },
      { code: "de", name: "German" },
      { code: "es", name: "Spanish" },
      { code: "it", name: "Italian" },
      { code: "pt", name: "Portuguese" },
      { code: "pl", name: "Polish" },
      { code: "ja", name: "Japanese" },
      { code: "ko", name: "Korean" },
      { code: "ar", name: "Arabic" },
    ],
    default: "en",
    preloaded: ["en", "uk"],
    note: "Preloaded languages have faster processing",
  };
}
