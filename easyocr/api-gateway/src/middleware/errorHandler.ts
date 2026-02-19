import type { Request, Response, NextFunction } from "express";
import config from "../config";
import logger from "../utils/logger";
import { buildErrorPayload } from "../utils/errorResponse";

type AppError = Error & {
  status?: number;
  statusCode?: number;
  details?: unknown;
};

export function notFoundHandler(req: Request, res: Response): void {
  const payload = buildErrorPayload(req, 404, "NotFound", "Not found", {
    method: req.method,
    path: req.path,
  });
  res.status(404).json(payload);
}

export function globalErrorHandler(
  err: AppError,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const statusCode = err.status ?? err.statusCode ?? 500;
  const isProduction = config.nodeEnv === "production";

  logger.error("Unhandled error", {
    requestId: "id" in req ? req.id : undefined,
    error: err.message,
    stack: err.stack,
    status: statusCode,
  });

  const message =
    statusCode >= 500 && isProduction
      ? "Internal server error"
      : err.message || "Unexpected error";

  const details = err.details ?? null;

  const errorCode =
    err.name && err.name !== "Error" ? err.name : "InternalServerError";

  const payload = buildErrorPayload(
    req,
    statusCode,
    errorCode,
    message,
    details,
  );
  res.status(statusCode).json(payload);
}
