import { createClient as createServerSupabase } from '@/lib/supabase/server';
import { getAppRole } from '@/lib/auth/roles';
import type { DriverBootPayload } from '@/lib/driver/boot';

export interface DriverBootServerResult {
  userId: string;
  boot: DriverBootPayload;
}

/**
 * Loads the signed-in driver's profile, vehicle, and compensation on the server
 * in one Postgres RPC call so `/driver` renders immediately without a client waterfall.
 */
export async function loadDriverBootServer(): Promise<DriverBootServerResult | null> {
  try {
    const supabase = await createServerSupabase();
    const { data: claimsData } = await supabase.auth.getClaims();
    const claims = claimsData?.claims;
    const userId = typeof claims?.sub === 'string' ? claims.sub : null;
    if (!claims || !userId) return null;

    const role = getAppRole({
      app_metadata: (claims.app_metadata ?? {}) as Record<string, unknown>,
    });
    if (role !== 'driver') return null;

    const { data, error } = await supabase.rpc('get_driver_boot_profile');
    if (error || !data) return null;

    const payload = data as Omit<DriverBootPayload, 'email'>;
    return {
      userId,
      boot: {
        driver: payload.driver ?? null,
        vehicle: payload.vehicle ?? null,
        compensation: payload.compensation ?? null,
        email: typeof claims.email === 'string' ? claims.email : null,
      },
    };
  } catch {
    return null;
  }
}
