export type RequestSequence = {
  start: () => number;
  isCurrent: (requestId: number) => boolean;
  invalidate: () => void;
};

/**
 * Prevents stale asynchronous requests from committing state after a newer
 * request starts or the owning view changes context/unmounts.
 */
export function createRequestSequence(): RequestSequence {
  let current = 0;

  return {
    start() {
      current += 1;
      return current;
    },
    isCurrent(requestId) {
      return requestId === current;
    },
    invalidate() {
      current += 1;
    },
  };
}
