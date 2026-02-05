import config from '../config.js';
import logger from '../utils/logger.js';
import { buildErrorPayload } from '../utils/errorResponse.js';

export function notFoundHandler(req, res) {
  const payload = buildErrorPayload(
    req,
    404,
    'NotFound',
    'Not found',
    { method: req.method, path: req.path },
  );
  res.status(404).json(payload);
}

export function globalErrorHandler(err, req, res, next) {
  const statusCode = err.status ?? err.statusCode ?? 500;
  const isProduction = config.nodeEnv === 'production';

  logger.error('Unhandled error', {
    requestId: req?.id,
    error: err.message,
    stack: err.stack,
    status: statusCode,
  });

  const message =
    statusCode >= 500 && isProduction
      ? 'Internal server error'
      : (err.message || 'Unexpected error');

  const details = err.details ?? null;

  const errorCode = err.name && err.name !== 'Error' ? err.name : 'InternalServerError';

  const payload = buildErrorPayload(req, statusCode, errorCode, message, details);
  res.status(statusCode).json(payload);
}