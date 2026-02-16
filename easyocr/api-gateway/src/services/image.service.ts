import axios, { AxiosError } from "axios";
import sharp from "sharp";
import config from "../config";
import logger from "../utils/logger";

export interface DownloadAndConvertResult {
  buffer: Buffer;
  originalSize: number;
}

type ImageDownloadError = Error & {
  name: string;
  status?: number;
  details?: unknown;
};

export async function downloadAndConvert(
  imageUrl: string,
): Promise<DownloadAndConvertResult> {
  logger.info(`Downloading image from: ${imageUrl}`);

  let response: { data: ArrayBuffer };
  try {
    response = await axios.get<ArrayBuffer>(imageUrl, {
      responseType: "arraybuffer",
      timeout: config.downloadTimeout,
      maxContentLength: config.maxFileSize,
      headers: {
        "User-Agent": "OCR-Service/1.0",
      },
    });
  } catch (err: unknown) {
    const axErr = err as AxiosError<unknown> & {
      code?: string;
      response?: { status?: number; data?: unknown };
    };

    logger.error("Image download error:", axErr.message ?? String(err));

    const downloadError: ImageDownloadError = new Error(
      axErr.response?.data != null
        ? "Failed to download image"
        : axErr.code === "ECONNABORTED"
          ? "Image download timeout"
          : "Failed to download image: unable to reach URL",
    );
    downloadError.name = "ImageDownloadError";
    downloadError.status =
      axErr.response?.status ?? (axErr.code === "ECONNABORTED" ? 504 : 502);

    const data = axErr.response?.data;
    downloadError.details =
      data != null &&
      typeof data === "object" &&
      !Buffer.isBuffer(data) &&
      !ArrayBuffer.isView(data)
        ? data
        : axErr.response?.status != null
          ? { statusCode: axErr.response.status }
          : null;

    throw downloadError;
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
  } catch (err: unknown) {
    const convErr = err as Error;
    logger.error("Image conversion error:", convErr.message);

    const error: ImageDownloadError = new Error(
      "Failed to process image: unsupported or corrupted image format",
    );
    error.name = "ImageConversionError";
    error.status = 400;
    throw error;
  }
}
