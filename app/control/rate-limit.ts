const windows = new Map<string, number[]>();

export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const hits = (windows.get(key) ?? []).filter((time) => now - time < windowMs);
  if (hits.length >= max) {
    windows.set(key, hits);
    return false;
  }
  hits.push(now);
  windows.set(key, hits);
  return true;
}

export function assertRateLimit(key: string, max = 10, windowMs = 60_000): void {
  if (!rateLimit(key, max, windowMs)) {
    throw new Response("Too many requests", { status: 429 });
  }
}
