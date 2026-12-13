export type DeliveryPersistenceResult<T> = {
  data: T | null;
  error: unknown | null;
};

/**
 * A provider acknowledgement is not a completed delivery until its queue row
 * is persisted. A zero-row update is treated as an unknown outcome, not sent.
 */
export async function persistAlertDelivery<T>(
  persist: () => Promise<DeliveryPersistenceResult<T>>,
  markUnknown: () => Promise<{ error: unknown | null }>,
  onMarkUnknownError: (error: unknown) => void = () => {},
): Promise<"sent" | "delivery_unknown"> {
  const result = await persist();
  if (!result.error && result.data) return "sent";

  const fallback = await markUnknown();
  if (fallback.error) onMarkUnknownError(fallback.error);
  return "delivery_unknown";
}
