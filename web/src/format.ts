/**
 * Formatting utilities: amounts, times, durations, and basis points.
 */

export const STROOPS_PER_XLM = 10_000_000n;
export const BPS_TOTAL = 10_000;

/** Convert a stroop count (bigint or string) to a human-readable XLM amount. */
export function stroopsToXlm(stroops: bigint | string | number): string {
  const n = typeof stroops === "bigint" ? stroops : BigInt(String(stroops));
  const whole = n / STROOPS_PER_XLM;
  const frac = n % STROOPS_PER_XLM;
  if (frac === 0n) return `${whole} XLM`;
  const fracStr = frac.toString().padStart(7, "0");
  // Trim trailing zeros
  const trimmed = fracStr.replace(/0+$/, "");
  return `${whole}.${trimmed} XLM`;
}

/** Convert stroops to a decimal XLM number string with up to 7 decimal places. */
export function stroopsToXlmDecimal(stroops: bigint | string | number): string {
  const n = typeof stroops === "bigint" ? stroops : BigInt(String(stroops));
  const whole = n / STROOPS_PER_XLM;
  const frac = n % STROOPS_PER_XLM;
  const fracStr = frac.toString().padStart(7, "0").replace(/0+$/, "");
  if (fracStr.length === 0) return `${whole}`;
  return `${whole}.${fracStr}`;
}

/** Format basis points as a percentage string with one decimal place. */
export function bpsToPercent(bps: number): string {
  return (bps / 100).toFixed(2).replace(/\.?0+$/, "") + "%";
}

/** Convert a percentage string (e.g. "50" or "33.3") to basis points (integer). */
export function percentToBps(percent: string | number): number {
  const p = typeof percent === "number" ? percent : parseFloat(percent);
  if (isNaN(p)) return 0;
  return Math.round(p * 100);
}

/** Format a Unix timestamp (seconds) as a locale datetime string in the user's timezone. */
export function formatLocalDatetime(unixSecs: number): string {
  const d = new Date(unixSecs * 1000);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });
}

/** Format a Unix timestamp (seconds) as a UTC datetime string. */
export function formatUtcDatetime(unixSecs: number): string {
  const d = new Date(unixSecs * 1000);
  return d.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

/**
 * Format a countdown duration from seconds into a human-readable string.
 * Returns "Matured" when secsLeft <= 0.
 */
export function formatCountdown(secsLeft: number): string {
  if (secsLeft <= 0) return "Matured";
  const d = Math.floor(secsLeft / 86400);
  const h = Math.floor((secsLeft % 86400) / 3600);
  const m = Math.floor((secsLeft % 3600) / 60);
  const s = secsLeft % 60;
  if (d > 0) return `${d}d ${h}h ${m}m ${s}s`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/**
 * Compute seconds remaining from a deadline (Unix secs) and the ledger's
 * current time (Unix secs). Returns 0 when past the deadline.
 */
export function secsUntilDeadline(deadline: number, ledgerNow: number): number {
  const diff = deadline - ledgerNow;
  return diff > 0 ? Math.floor(diff) : 0;
}

/** Format a stroop balance as a compact display (e.g. "1,003 stroops" or "0.0001003 XLM"). */
export function formatBalance(stroops: bigint | string | number): string {
  const n = typeof stroops === "bigint" ? stroops : BigInt(String(stroops));
  if (n === 0n) return "0 stroops";
  // Show stroops for values below 1 XLM (10,000,000 stroops)
  if (n < 10_000_000n) return `${n} stroops`;
  return stroopsToXlm(n);
}

/** Format seconds as a human-readable interval (e.g. "75 seconds", "2 days"). */
export function formatInterval(secs: number): string {
  if (secs < 60) return `${secs} second${secs === 1 ? "" : "s"}`;
  if (secs < 3600) {
    const m = Math.floor(secs / 60);
    return `${m} minute${m === 1 ? "" : "s"}`;
  }
  if (secs < 86400) {
    const h = Math.floor(secs / 3600);
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const d = Math.floor(secs / 86400);
  return `${d} day${d === 1 ? "" : "s"}`;
}
