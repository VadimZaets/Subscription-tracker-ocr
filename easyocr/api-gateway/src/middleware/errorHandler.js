import logger from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'Not found',
    message: `Route ${req.method} ${req.path} not found`,
  });
}

export function globalErrorHandler(err, req, res, next) {
  logger.error('Unhandled error', {
    requestId: req?.id,
    error: err.message,
    stack: err.stack,
    status: err.status ?? err.statusCode,
  });

  const status = err.status || err.statusCode || 500;

  res.status(status).json({
    error: err.name || 'Internal server error',
    details: err.message || 'Unexpected error',
  });
}


