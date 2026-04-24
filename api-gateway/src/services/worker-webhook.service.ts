import axios from "axios";

import logger from "../utils/logger";

export interface WebhookPayload {
  clientRequestId: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  mediaType: string;
  transcript?: string;
  language?: string;
  durationMs?: number;
  errorMessage?: string;
  gcsObjectName?: string;
}

export interface WebhookConfig {
  webhookUrl?: string | undefined;
  webhookSecret?: string | undefined;
}

export async function sendWebhook(
  payload: WebhookPayload,
  { webhookUrl, webhookSecret }: WebhookConfig,
): Promise<void> {
  if (!webhookUrl) {
    logger.warn("Webhook URL not configured, skipping webhook", {
      clientRequestId: payload.clientRequestId,
      status: payload.status,
    });
    return;
  }

  try {
    logger.debug("Sending webhook", {
      url: webhookUrl,
      clientRequestId: payload.clientRequestId,
      status: payload.status,
      mediaType: payload.mediaType,
    });

    await axios.post(webhookUrl, payload, {
      headers: {
        "Content-Type": "application/json",
        "x-webhook-secret": webhookSecret || "",
      },
      timeout: 30_000,
    });

    logger.debug("Webhook delivered successfully", {
      clientRequestId: payload.clientRequestId,
    });
  } catch (error) {
    const err = error as Error;
    logger.error("Webhook delivery failed", {
      error: err.message,
      clientRequestId: payload.clientRequestId,
      webhookUrl,
    });
    throw error;
  }
}
