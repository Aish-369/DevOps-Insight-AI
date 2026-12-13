export type DeliveryPersistenceResult<T> = {
  data: T | null;
  error: unknown | null;
};

/**
 * A provider acknowledgement is not a completed delivery until its queue row
 * is persisted. A zero-row update or persistence exception is an unknown outcome.
 */
export async function persistAlertDelivery<T>(
  persist: () => PromiseLike<DeliveryPersistenceResult<T>>,
  markUnknown: () => PromiseLike<{ error: unknown | null }>,
  onMarkUnknownError: (error: unknown) => void = () => {},
): Promise<"sent" | "delivery_unknown"> {
  try {
    const result = await persist();
    if (!result.error && result.data) return "sent";
  } catch {
    // The provider may have accepted the message even if persistence threw.
  }

  try {
    const fallback = await markUnknown();
    if (fallback.error) onMarkUnknownError(fallback.error);
  } catch (error) {
    onMarkUnknownError(error);
  }
  return "delivery_unknown";
}
