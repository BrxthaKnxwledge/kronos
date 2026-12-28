// Single-flight + bounded-concurrency helpers (audit H3/H5). Concurrent
// callers for the same key join one in-flight promise instead of each
// firing upstream fetches / duplicating DB writes; grading pools cap
// parallel upstream requests so a backlog cannot stampede the feed.
export function singleFlight<K extends object, T>(
  flights: WeakMap<K, Promise<T>>, key: K, run: () => Promise<T>,
): Promise<T> {
  const existing = flights.get(key);
  if (existing) return existing;
  const promise = run().finally(() => {
    if (flights.get(key) === promise) flights.delete(key);
  });
  flights.set(key, promise);
  return promise;
}

export async function mapPool<T, R>(
  items: T[], concurrency: number, fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return results;
}
