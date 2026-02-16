import crypto from "crypto";
import express from "express";
import compression from "compression";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import config from "./config";
import logger from "./utils/logger";
import ocrRoutes from "./routes/ocr.routes";
import { notFoundHandler, globalErrorHandler } from "./middleware/errorHandler";

import type { Request, Response, NextFunction } from "express";

interface RequestWithId extends Request {
  id?: string;
}

const app = express();

app.use(helmet());
app.use(compression());
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.use((req: RequestWithId, res: Response, next: NextFunction) => {
  req.id = req.get("x-request-id") ?? crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
});

const ocrLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
});

app.use((req: RequestWithId, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on("finish", () => {
    const duration = Date.now() - start;
    logger.info("request", {
      requestId: req.id,
      method: req.method,
      path: req.path,
      url: req.originalUrl ?? req.url,
      statusCode: res.statusCode,
      duration,
    });
  });
  next();
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "healthy",
    service: "ocr-api-gateway",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

app.use("/ocr", ocrLimiter);
app.use("/", ocrRoutes);

app.use(notFoundHandler as any);
app.use(globalErrorHandler as any);

app.listen(config.port, "0.0.0.0", () => {
  logger.info(`OCR API Gateway running on port ${config.port}`);
  logger.info(`OCR Engine URL: ${config.ocrEngineUrl}`);
  logger.info(`Max file size: ${config.maxFileSize} bytes`);
  logger.info(`Download timeout: ${config.downloadTimeout}ms`);
});

process.on("SIGTERM", () => {
  logger.info("SIGTERM received, shutting down gracefully");
  process.exit(0);
});

process.on("SIGINT", () => {
  logger.info("SIGINT received, shutting down gracefully");
  process.exit(0);
});
