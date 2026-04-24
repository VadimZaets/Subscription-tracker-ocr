import type { Request, Response, NextFunction } from "express";
import Joi from "joi";
import { buildErrorPayload } from "../utils/errorResponse";

const ocrRequestSchema = Joi.object({
  image_url: Joi.string()
    .uri({ scheme: ["http", "https"] })
    .required(),
  language: Joi.string().optional(),
}).required();

const batchOcrRequestSchema = Joi.object({
  image_urls: Joi.array()
    .items(Joi.string().uri({ scheme: ["http", "https"] }))
    .min(1)
    .max(10)
    .required(),
  language: Joi.string().optional(),
}).required();

export interface OcrRequestBody {
  image_url: string;
  language?: string;
}

export interface BatchOcrRequestBody {
  image_urls: string[];
  language?: string;
}

type AnyRequest = Request<Record<string, string>, any, unknown>;

export function validateOcrRequest(
  req: AnyRequest,
  res: Response,
  next: NextFunction,
): void {
  const { error, value } = ocrRequestSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    const payload = buildErrorPayload(
      req,
      400,
      "ValidationError",
      "Validation failed",
      error.details.map((d) => d.message),
    );
    res.status(400).json(payload);
    return;
  }

  req.body = value as OcrRequestBody;
  next();
}

export function validateBatchOcrRequest(
  req: AnyRequest,
  res: Response,
  next: NextFunction,
): void {
  const { error, value } = batchOcrRequestSchema.validate(req.body, {
    abortEarly: false,
    stripUnknown: true,
  });

  if (error) {
    const payload = buildErrorPayload(
      req,
      400,
      "ValidationError",
      "Validation failed",
      error.details.map((d) => d.message),
    );
    res.status(400).json(payload);
    return;
  }

  req.body = value as BatchOcrRequestBody;
  next();
}
