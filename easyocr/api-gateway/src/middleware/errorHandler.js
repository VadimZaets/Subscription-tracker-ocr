import logger from '../utils/logger.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'Not found',
    message: `Route ${req.method} ${req.path} not found`,
  });
}

// eslint-disable-next-line no-unused-vars
export function globalErrorHandler(err, req, res, next) {
  logger.error('Unhandled error:', err.message, err.stack);

  const status = err.status || err.statusCode || 500;

  res.status(status).json({
    error: err.name || 'Internal server error',
    details: err.message || 'Unexpected error',
  });
}


