/** Extracts a clear human-readable message from an unknown thrown value or API body. */
export function extractErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err.trim() || fallback;
  if (err instanceof Error) return err.message.trim() || fallback;
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const candidate = obj.message ?? obj.error ?? obj.detail ?? obj.hint;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return fallback;
}

/** Reads an error message cleanly from a non-OK fetch Response (supports { message } or { error }). */
export async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as Record<string, unknown>;
    return extractErrorMessage(body, fallback);
  } catch {
    return fallback;
  }
}
