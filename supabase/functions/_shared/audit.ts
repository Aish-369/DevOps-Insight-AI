export async function writeAuditBestEffort(
  insert: () => PromiseLike<{ error: { code?: string } | null }>,
  eventType: string,
  log: (
    message: string,
    details: { eventType: string; code?: string },
  ) => void = console.error,
): Promise<void> {
  try {
    const { error } = await insert();
    if (error) log("Audit event write failed", { eventType, code: error.code });
  } catch {
    // Audit storage is intentionally non-blocking after the primary operation
    // has been committed. Never turn an audit outage into a false operation failure.
    log("Audit event write failed", { eventType });
  }
}
