import winston from 'winston';
import config from '../config.js';

const isDev = config.nodeEnv === 'development';

const metadataFormat = winston.format.printf(({ level, message, timestamp, ...meta }) => {
  const metaKeys = Object.keys(meta).filter((k) => typeof k === 'string' && !k.startsWith('Symbol'));
  const metaObj = metaKeys.length ? metaKeys.reduce((acc, k) => ({ ...acc, [k]: meta[k] }), {}) : null;
  const metaStr = metaObj && Object.keys(metaObj).length > 0 ? ` ${JSON.stringify(metaObj)}` : '';
  return `${timestamp} [${level.toUpperCase()}] ${message}${metaStr}`;
});

const logger = winston.createLogger({
  level: isDev ? 'debug' : 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    metadataFormat,
  ),
  transports: [new winston.transports.Console()],
  exceptionHandlers: [new winston.transports.Console()],
  rejectionHandlers: [new winston.transports.Console()],
  exitOnError: false,
});

function info(message, meta) {
  if (meta != null && typeof meta === 'object' && !Array.isArray(meta)) {
    logger.info(message, meta);
  } else {
    logger.info(typeof message === 'string' ? message : [message, meta].filter(Boolean).map(String).join(' '));
  }
}

function warn(message, meta) {
  if (meta != null && typeof meta === 'object' && !Array.isArray(meta)) {
    logger.warn(message, meta);
  } else {
    logger.warn(typeof message === 'string' ? message : [message, meta].filter(Boolean).map(String).join(' '));
  }
}

function error(message, meta) {
  if (meta != null && typeof meta === 'object' && !Array.isArray(meta)) {
    logger.error(message, meta);
  } else {
    logger.error(typeof message === 'string' ? message : [message, meta].filter(Boolean).map(String).join(' '));
  }
}

function debug(message, meta) {
  if (!isDev) return;
  if (meta != null && typeof meta === 'object' && !Array.isArray(meta)) {
    logger.debug(message, meta);
  } else {
    logger.debug(typeof message === 'string' ? message : [message, meta].filter(Boolean).map(String).join(' '));
  }
}

export default {
  info,
  warn,
  error,
  debug,
};