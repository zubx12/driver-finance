/**
 * Shared number and currency formatting helpers.
 *
 * Whole numbers never display trailing `.00` (`0` -> `0`, `500` -> `500`).
 * Real fractional halala amounts keep 2 decimal places (`1250.5` -> `1,250.50`).
 */

function toSafeNumber(value: number | string | null | undefined): number {
  const n = typeof value === 'string' ? Number(value) : value ?? 0;
  if (!Number.isFinite(n)) return 0;
  const rounded = Math.round(n * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Formats an unsigned magnitude (`0`, `500`, `1,250`, or `1,250.50`). */
export function formatAmount(value: number | string | null | undefined): string {
  const n = Math.abs(toSafeNumber(value));
  const decimals = Number.isInteger(n) ? 0 : 2;
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Formats a signed numeric amount (`0`, `1,250`, `−500`, `−12.50`). */
export function formatSignedAmount(value: number | string | null | undefined): string {
  const n = toSafeNumber(value);
  const abs = formatAmount(n);
  return n < 0 ? `−${abs}` : abs;
}

/** Formats currency with `SAR ` prefix (`SAR 0`, `SAR 1,250`, `−SAR 200`). */
export function formatSar(value: number | string | null | undefined): string {
  const n = toSafeNumber(value);
  const abs = formatAmount(n);
  return n < 0 ? `−SAR ${abs}` : `SAR ${abs}`;
}

/** Formats an explicitly signed SAR balance (`+SAR 1,000`, `−SAR 500`, `SAR 0`). */
export function formatSignedSar(value: number | string | null | undefined): string {
  const n = toSafeNumber(value);
  const abs = formatAmount(n);
  if (n > 0) return `+SAR ${abs}`;
  if (n < 0) return `−SAR ${abs}`;
  return 'SAR 0';
}

/** Formats percentages cleanly (`35%`, `32.5%`). */
export function formatPercent(value: number | string | null | undefined): string {
  const n = toSafeNumber(value);
  return `${n}%`;
}
