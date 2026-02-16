import winston from "winston";
import config from "../config";

const isDev = config.nodeEnv === "development";

type Info = winston.Logform.TransformableInfo & {
  timestamp?: string;
};

const metadataFormat = winston.format.printf((info: Info) => {
  const { level, message, timestamp, ...meta } = info;

  const metaKeys = Object.keys(meta).filter(
    (k) => typeof k === "string" && !k.startsWith("Symbol"),
  );
  const metaObj =
    metaKeys.length > 0
      ? metaKeys.reduce<Record<string, unknown>>(
          (acc, k) => ({ ...acc, [k]: meta[k] }),
          {},
        )
      : null;
  const metaStr =
    metaObj && Object.keys(metaObj).length > 0
      ? ` ${JSON.stringify(metaObj)}`
      : "";

  const ts = timestamp ?? "";
  return `${ts} [${String(level).toUpperCase()}] ${String(message)}${metaStr}`;
});

const loggerInstance = winston.createLogger({
  level: isDev ? "debug" : "info",
  format: winston.format.combine(
    winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    metadataFormat,
  ),
  transports: [new winston.transports.Console()],
  exceptionHandlers: [new winston.transports.Console()],
  rejectionHandlers: [new winston.transports.Console()],
  exitOnError: false,
});

type MetaObject = Record<string, unknown>;

function toMessageString(message: unknown, meta?: unknown): string {
  if (typeof message === "string") return message;
  return [message, meta].filter(Boolean).map(String).join(" ");
}

function info(message: unknown, meta?: unknown): void {
  const msg = toMessageString(message, meta);

  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    loggerInstance.info(msg, meta as MetaObject);
  } else {
    loggerInstance.info(msg);
  }
}

function warn(message: unknown, meta?: unknown): void {
  const msg = toMessageString(message, meta);

  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    loggerInstance.warn(msg, meta as MetaObject);
  } else {
    loggerInstance.warn(msg);
  }
}

function error(message: unknown, meta?: unknown): void {
  const msg = toMessageString(message, meta);

  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    loggerInstance.error(msg, meta as MetaObject);
  } else {
    loggerInstance.error(msg);
  }
}

function debug(message: unknown, meta?: unknown): void {
  if (!isDev) return;

  const msg = toMessageString(message, meta);

  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    loggerInstance.debug(msg, meta as MetaObject);
  } else {
    loggerInstance.debug(msg);
  }
}

const logger = {
  info,
  warn,
  error,
  debug,
};

export default logger;
