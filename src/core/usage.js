export function summarizeUsage(usageData, nowMs = 0) {
  if (!usageData || !usageData.configured) return null;

  const workers = Math.max(0, Math.round(Number(usageData.workers) || 0));
  const pages = Math.max(0, Math.round(Number(usageData.pages) || 0));
  const errors = Math.max(0, Math.round(Number(usageData.errors) || 0));
  const max = Math.max(1, Math.floor(Number(usageData.max) || 100_000));
  const total = Number.isFinite(Number(usageData.total))
    ? Math.max(0, Math.round(Number(usageData.total)))
    : workers + pages;
  const remaining = Math.max(0, max - total);

  const usedPct = Math.min(100, (total / max) * 100);
  const workersPct = Math.min(100, (workers / max) * 100);
  const pagesPct = Math.min(100 - workersPct, (pages / max) * 100);
  const workersShare = total > 0 ? (workers / total) * 100 : 0;
  const pagesShare = total > 0 ? (pages / total) * 100 : 0;
  const errorRate = workers > 0 ? (errors / workers) * 100 : 0;

  const tier = usedPct >= 90 ? "danger" : usedPct >= 70 ? "warn" : "ok";
  const statusLabel = tier === "danger" ? "Near limit" : tier === "warn" ? "Elevated" : "Healthy";

  let resetTimeMs = null;
  if (usageData.resetAt) {
    const parsed = Date.parse(usageData.resetAt);
    if (Number.isFinite(parsed)) {
      resetTimeMs = parsed;
    }
  }
  if (resetTimeMs === null) {
    const d = new Date(nowMs);
    resetTimeMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  }
  const resetInMs = Math.max(0, resetTimeMs - nowMs);

  return Object.freeze({
    workers,
    pages,
    errors,
    total,
    max,
    remaining,
    usedPct,
    workersPct,
    pagesPct,
    workersShare,
    pagesShare,
    errorRate,
    tier,
    statusLabel,
    resetTimeMs,
    resetInMs
  });
}
