import type { Request } from "express";

export interface ErrorPayload {
  error: string;
  message: string;
  statusCode: number;
  requestId?: string;
  details?: unknown;
}

export function buildErrorPayload(
  req: Request | { id?: string } | undefined,
  statusCode: number,
  error: string,
  message: string,
  details: unknown = null,
): ErrorPayload {
  const payload: ErrorPayload = {
    error,
    message,
    statusCode,
    ...(req && "id" in req && { requestId: req.id }),
  };

  if (details !== undefined && details !== null) {
    payload.details = details;
  }

  return payload;
}

export class AppError extends Error {
  statusCode: number;
  status: number;
  details: unknown;

  constructor(statusCode: number, message: string, details: unknown = null) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.status = statusCode;
    this.details = details;
  }
}
