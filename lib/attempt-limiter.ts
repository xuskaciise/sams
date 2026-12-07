// Tiny in-memory failed-attempt limiter for public, unauthenticated forms
// (the /r/[token] marks lookup). Per key: after `max` failures inside
// `windowMs`, the key is locked until the window ends. Single-process
// memory is enough here (one app container); a restart simply forgets.
export interface AttemptLimiter {
  isLocked(key: string, now?: number): number; // ms left, 0 = free
  fail(key: string, now?: number): void;
  reset(key: string): void;
}

export function createAttemptLimiter(max: number, windowMs: number): AttemptLimiter {
  const entries = new Map<string, { count: number; start: number }>();

  function prune(now: number) {
    if (entries.size < 5000) return;
    for (const [k, v] of entries) if (now - v.start > windowMs) entries.delete(k);
  }

  return {
    isLocked(key, now = Date.now()) {
      const e = entries.get(key);
      if (!e) return 0;
      if (now - e.start > windowMs) {
        entries.delete(key);
        return 0;
      }
      return e.count >= max ? windowMs - (now - e.start) : 0;
    },
    fail(key, now = Date.now()) {
      prune(now);
      const e = entries.get(key);
      if (!e || now - e.start > windowMs) entries.set(key, { count: 1, start: now });
      else e.count += 1;
    },
    reset(key) {
      entries.delete(key);
    },
  };
}
