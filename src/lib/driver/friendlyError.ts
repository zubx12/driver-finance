/**
 * Translate raw Supabase, network, or Postgres error messages into short,
 * plain-English instructions for drivers on phones.
 */
export function friendlyDriverError(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : (err as { message?: string } | null)?.message ?? '';

  const msg = raw.trim();
  if (!msg) return fallback;

  const lower = msg.toLowerCase();

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('offline')) {
    return 'No internet connection right now. Try again when signal returns.';
  }
  if (lower.includes('same-day') || lower.includes('only edit') || lower.includes('42501') || lower.includes('row-level security')) {
    return 'Old entries are locked. Tap the flag icon to ask the office for a change.';
  }
  if (lower.includes('receipt') && (lower.includes('nonempty') || lower.includes('not-null') || lower.includes('null'))) {
    return 'Take a clear receipt photo before saving this expense.';
  }
  if (lower.includes('outstanding voucher')) {
    return 'This voucher was already marked paid.';
  }
  if (lower.includes('not allowed')) {
    return 'Your account cannot change this item. Contact the office if needed.';
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'Connection timed out. Please try again in a moment.';
  }

  return msg;
}
