export const DEFAULT_CONCURRENCY = 4

/** 并发数只接受 1–8 的整数；非法值回默认 */
export function clampConcurrency(n: number | undefined | null): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_CONCURRENCY
  return Math.min(8, Math.max(1, Math.trunc(n)))
}
