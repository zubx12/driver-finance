import { z } from 'zod';

// ─── Public env vars (available on client and server) ─────────────────────────
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z
    .string()
    .url('NEXT_PUBLIC_SUPABASE_URL must be a valid URL (e.g. https://xxx.supabase.co)'),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .min(1, 'NEXT_PUBLIC_SUPABASE_ANON_KEY must not be empty'),
});

// ─── Server-only env vars ─────────────────────────────────────────────────────
const serverSchema = publicSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z
    .string()
    .min(1, 'SUPABASE_SERVICE_ROLE_KEY must not be empty'),
});

// ─── Validated singletons ─────────────────────────────────────────────────────

function validatePublicEnv() {
  const result = publicSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });

  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  ❌ ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `\n\n🔴 Environment variable validation failed:\n${formatted}\n\nCopy .env.example to .env.local and fill in the values.\n`
    );
  }

  return result.data;
}

function validateServerEnv() {
  const result = serverSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });

  if (!result.success) {
    const formatted = result.error.issues
      .map((i) => `  ❌ ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(
      `\n\n🔴 Server environment variable validation failed:\n${formatted}\n\nCopy .env.example to .env.local and fill in the values.\n`
    );
  }

  return result.data;
}

/**
 * Validated public environment variables (safe to use on client and server).
 * Throws at import time if values are missing or malformed.
 */
export const publicEnv = validatePublicEnv();

/**
 * Validated server environment variables (includes service role key).
 * Only import this from server-side code (API routes, server components, middleware).
 * Throws at import time if values are missing or malformed.
 */
export function getServerEnv() {
  return validateServerEnv();
}
