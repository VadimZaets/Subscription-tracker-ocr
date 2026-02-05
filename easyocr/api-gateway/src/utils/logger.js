import winston from 'winston';
import config from '../config.js';

const logger = winston.createLogger({
  level: config.nodeEnv === 'development' ? 'debug' : 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.printf(({ level, message, timestamp, ...meta }) => {
      const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
      return `${timestamp} [${level.toUpperCase()}] ${message}${metaStr}`;
    }),
  ),
  transports: [new winston.transports.Console()],
});

export default {
  info: (...args) => logger.info(args.map(String).join(' ')),
  warn: (...args) => logger.warn(args.map(String).join(' ')),
  error: (...args) => logger.error(args.map(String).join(' ')),
  debug: (...args) => {
    if (config.nodeEnv === 'development') {
      logger.debug(args.map(String).join(' '));
    }
  },
};