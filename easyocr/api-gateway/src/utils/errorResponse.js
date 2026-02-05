export function buildErrorPayload(req, statusCode, error, message, details = null) {
  const payload = {
    error,
    message,
    statusCode,
    ...(req?.id && { requestId: req.id }),
  };
  if (details !== undefined && details !== null) {
    payload.details = details;
  }
  return payload;
}

export class AppError extends Error {
  constructor(statusCode, message, details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
    this.status = statusCode;
  }
}