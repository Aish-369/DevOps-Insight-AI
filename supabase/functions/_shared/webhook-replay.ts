export interface WebhookReplayCandidate {
  status: string;
  last_error: string | null;
  attempts: number | null;
  received_at: string;
  installation_id: number | null;
  dead: boolean;
}

export type WebhookReplayEligibility =
  | { ok: true }
  | { ok: false; code: string };

export function getWebhookReplayEligibility(
  event: WebhookReplayCandidate,
  nowMs: number,
): WebhookReplayEligibility {
  if (event.status === "processed") {
    return { ok: false, code: "DELIVERY_ALREADY_PROCESSED" };
  }
  if (event.dead) return { ok: false, code: "DELIVERY_DEAD_LETTERED" };

  if (
    event.status !== "failed" &&
    !(event.status === "unmatched" &&
      event.last_error === "INSTALLATION_NOT_MAPPED")
  ) {
    return { ok: false, code: "DELIVERY_NOT_RETRYABLE" };
  }

  const receivedAt = Date.parse(event.received_at);
  if (
    !Number.isFinite(receivedAt) ||
    receivedAt > nowMs + 5 * 60 * 1000 ||
    nowMs - receivedAt > 3 * 24 * 60 * 60 * 1000
  ) {
    return { ok: false, code: "DELIVERY_EXPIRED" };
  }

  if (Number(event.attempts ?? 0) >= 8) {
    return { ok: false, code: "MAX_ATTEMPTS_REACHED" };
  }

  if (event.installation_id === null) {
    return { ok: false, code: "INSTALLATION_NOT_MAPPED" };
  }

  return { ok: true };
}
