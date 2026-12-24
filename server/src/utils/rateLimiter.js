/**
 * In-memory sliding-window rate limiter.
 * `hit(key)` records an attempt only when it is allowed, so rejected attempts don't extend the ban.
 */
export function createSlidingWindowLimiter({ limit, windowMs, now = () => Date.now() }) {
  const hits = new Map();

  function prune(key, timestamp) {
    const entries = hits.get(key);
    if (!entries) return [];
    while (entries.length && entries[0] <= timestamp - windowMs) entries.shift();
    if (!entries.length) hits.delete(key);
    return entries;
  }

  function hit(key) {
    const timestamp = now();
    const entries = prune(key, timestamp);
    if (entries.length >= limit) {
      return { allowed: false, remaining: 0, retryAfterMs: entries[0] + windowMs - timestamp };
    }
    const list = hits.get(key) || [];
    list.push(timestamp);
    hits.set(key, list);
    return { allowed: true, remaining: limit - list.length, retryAfterMs: 0 };
  }

  // Periodic cleanup so idle keys don't accumulate forever.
  const sweeper = setInterval(() => {
    const timestamp = now();
    for (const key of hits.keys()) prune(key, timestamp);
  }, Math.max(windowMs, 10_000));
  sweeper.unref?.();

  return { hit, reset: () => hits.clear() };
}
